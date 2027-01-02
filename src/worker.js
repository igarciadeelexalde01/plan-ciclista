/* Servidor de Plan ciclista en Cloudflare Workers.
   - Los archivos de public/ los sirve Cloudflare; aquí solo llega /api/*.
   - Tus datos viven en un Durable Object con SQLite (plan gratuito).
   Secretos necesarios: APP_PASSWORD (12 caracteres o más). Opcionales: INTERVALS_API_KEY; STRAVA_CLIENT_ID y STRAVA_CLIENT_SECRET (rutas y salidas de Strava); WITHINGS_CLIENT_ID y WITHINGS_CLIENT_SECRET (peso); BREVO_API_KEY y MAIL_FROM (correo del seguimiento en directo). */
import { DurableObject } from 'cloudflare:workers';

const DIAS_SESION = 90, MAX_DOC = 200_000;
const DOC = /^(profile|(race|ov|ck|log|ride|trk|route|rpt|test|meta|gym|act)-[\w-]{1,60})$/, EV = /^plan-ciclista-\d{4}-\d{2}-\d{2}$/, FECHA = /^\d{4}-\d{2}-\d{2}$/;
const json = (o, status = 200, h = {}) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...h } });
const enc = new TextEncoder();
const hmac = async (clave, txt) => {
  const k = await crypto.subtle.importKey('raw', enc.encode(clave), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(txt)))].map(b => b.toString(16).padStart(2, '0')).join('');
};
const igual = (a, b) => { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; };

export class Datos extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS docs (id TEXT PRIMARY KEY, data TEXT NOT NULL); CREATE TABLE IF NOT EXISTS fallos (ip TEXT PRIMARY KEY, n INTEGER NOT NULL, hasta INTEGER NOT NULL);');
  }
  /* una página de datos, sin curvas (trk-), trazados de rutas (rpt-) ni claves internas (sec-, nunca salen del servidor), ya como texto JSON */
  pagina(desde, n) {
    const rows = this.ctx.storage.sql.exec("SELECT id, data FROM docs WHERE id > ? AND id NOT LIKE 'trk-%' AND id NOT LIKE 'rpt-%' AND id NOT LIKE 'sec-%' ORDER BY id LIMIT ?", desde, n).toArray();
    return { t: rows.map(d => JSON.stringify(d.id) + ':' + d.data).join(','), next: rows.length === n ? rows[rows.length - 1].id : null };
  }
  poner(id, data) { this.ctx.storage.sql.exec('INSERT INTO docs (id, data) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data', id, data); }
  ponerVarios(l) { this.ctx.storage.transactionSync(() => l.forEach(([id, data]) => this.poner(id, data))); }
  uno(id) { const r = this.ctx.storage.sql.exec('SELECT data FROM docs WHERE id = ?', id).toArray()[0]; return r ? r.data : null; }
  borrarVarios(ids) { this.ctx.storage.transactionSync(() => ids.forEach(id => this.borrar(id))); }
  borrar(id) { this.ctx.storage.sql.exec('DELETE FROM docs WHERE id = ?', id); }
  /* 8 intentos por IP cada 15 minutos. Se cuenta antes de comprobar la contraseña. */
  intento(ip) {
    const t = Date.now(), s = this.ctx.storage.sql; s.exec('DELETE FROM fallos WHERE hasta < ?', t);
    const f = s.exec('SELECT n FROM fallos WHERE ip = ?', ip).toArray()[0];
    if (f && f.n >= 8) return false;
    s.exec('INSERT INTO fallos (ip, n, hasta) VALUES (?, 1, ?) ON CONFLICT(ip) DO UPDATE SET n = n + 1', ip, t + 9e5); return true;
  }
  acierto(ip) { this.ctx.storage.sql.exec('DELETE FROM fallos WHERE ip = ?', ip); }
}

const sesion = async (req, env) => {
  const c = /(?:^|;\s*)sesion=(\d+)\.([0-9a-f]{64})/.exec(req.headers.get('cookie') || '');
  return !!c && +c[1] > Date.now() && igual(c[2], await hmac(env.APP_PASSWORD, 'sesion:' + c[1]));
};
const intervals = async (env, ruta, o = {}) => {
  const base = env.INTERVALS_URL || 'https://intervals.icu';
  const r = await fetch(base + '/api/v1' + ruta, { ...o, headers: { authorization: 'Basic ' + btoa('API_KEY:' + env.INTERVALS_API_KEY), 'user-agent': 'plan-ciclista/1.0', ...(o.body ? { 'content-type': 'application/json' } : {}) } });
  if (!r.ok) {
    const k = env.INTERVALS_API_KEY, deClave = r.status === 401 || (r.status === 403 && /json/.test(r.headers.get('content-type') || ''));
    const t = deClave ? (/^i?\d+$/.test(k) ? 'En INTERVALS_API_KEY has puesto tu ID de atleta, no la API Key.' : `Intervals no acepta la clave (${r.status}). La guardada tiene ${k.length} caracteres: compárala con la API Key de Intervals.`)
      : r.status === 403 ? 'Intervals ha respondido que bloquea la conexión desde Cloudflare (403). No es por tu clave.' : r.status === 429 ? 'Intervals ha respondido que hay demasiadas peticiones. Espera unos minutos.' : `Intervals ha respondido con un error (${r.status}).`;
    throw Object.assign(new Error(t), { intervals: true });
  }
  return r;
};

/* ---------- seguimiento en directo ----------
   sec-live: { key (identificador de Traccar), s: sesión actual o última { id, tok, route, t0, st: 'esperando'|'activo'|'fin', fin, mailed, n } }
   sec-livp-<id>: puntos [t (s), lat, lon, alt|null] */
const hexId = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const hav = (a, b) => { const R = 6371e3, r = Math.PI / 180, dl = (b[1] - a[1]) * r, df = (b[2] - a[2]) * r * Math.cos((a[1] + b[1]) * r / 2); return R * Math.sqrt(dl * dl + df * df); };
/* cierra la sesión si lleva 1 h sin moverse (o sin señal) */
const vivoCierre = (L, pts, now) => {
  const s = L && L.s; if (!s || s.st === 'fin') return false;
  const last = pts.length ? pts[pts.length - 1][0] : Math.floor(s.t0 / 1000), ref = pts.length ? pts[pts.length - 1] : null;
  let still = false;
  if (ref && s.st === 'activo') { const h = pts.filter(p => p[0] >= ref[0] - 3600); still = ref[0] - h[0][0] >= 3540 && h.every(p => hav(p, ref) < 150); }
  if (now / 1000 - last > 3600 || still) { s.st = 'fin'; s.fin = still ? (pts.find(p => p[0] >= ref[0] - 3600) || ref)[0] * 1000 : last * 1000; return true; }
  return false;
};
const mailVivo = async (env, db, L, origin) => {
  const p = JSON.parse(await db.uno('profile') || '{}'), to = (Array.isArray(p.liveMails) ? p.liveMails : []).filter(x => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(x)).slice(0, 10);
  if (!env.BREVO_API_KEY || !env.MAIL_FROM || !to.length) return 'sin';
  let rn = ''; if (L.s.route) { const r = JSON.parse(await db.uno('route-' + L.s.route) || 'null'); rn = r ? String(r.name || '') : ''; }
  const nm = String(p.name || 'Tu ciclista').slice(0, 40), link = `${origin}/seguir.html#${L.s.tok}`, e = t => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const html = `<p style="font:16px sans-serif">${e(nm)} ha empezado a rodar${rn ? ' por <b>' + e(rn) + '</b>' : ''}.</p><p style="font:16px sans-serif"><a href="${link}" style="background:#d4102a;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;display:inline-block">Seguir en directo</a></p><p style="font:13px sans-serif;color:#666">El enlace funciona hasta 3 horas después de terminar la salida.</p>`;
  try { const r = await fetch(`${env.BREVO_URL}/v3/smtp/email`, { method: 'POST', headers: { 'api-key': env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ sender: { email: env.MAIL_FROM, name: nm + ' en bici' }, to: to.map(email => ({ email })), subject: `${nm} ha empezado a rodar: síguele en directo`, htmlContent: html, textContent: `${nm} ha empezado a rodar${rn ? ' por ' + rn : ''}. Síguele en directo: ${link}` }) }); return r.ok ? 'ok' : 'error ' + r.status; } catch { return 'sin conexión'; }
};
/* lo que no necesita sesión: posiciones de Traccar y la página pública */
async function vivoPublico(req, env, url, ctx) {
  const db = env.DATOS.get(env.DATOS.idFromName('principal')), ruta = url.pathname, m = req.method, now = Date.now();
  if (ruta === '/api/vivo/pos') {
    if (m === 'HEAD' || m === 'OPTIONS') return new Response(null, { status: 200 });
    let q = Object.fromEntries(url.searchParams), j = null;
    if (m === 'POST') { const ct = req.headers.get('content-type') || '', txt = (await req.text()).slice(0, 20000); if (/json/.test(ct) || /^\s*\{/.test(txt)) { try { j = JSON.parse(txt); } catch { j = null; } } else q = { ...q, ...Object.fromEntries(new URLSearchParams(txt)) }; }
    const loc = j && (j.location || j), co = loc && loc.coords;
    const id = String((j && (j.device_id || j.id)) || q.id || q.deviceid || '');
    const lat = +(co ? co.latitude : q.lat), lon = +(co ? co.longitude : q.lon), alt = co ? co.altitude : q.altitude;
    let ts = co ? Date.parse(loc.timestamp) : q.timestamp ? (/^\d+$/.test(q.timestamp) ? +q.timestamp * (q.timestamp.length > 11 ? 1 : 1000) : Date.parse(q.timestamp)) : now;
    if (!isFinite(ts) || ts > now + 6e5 || ts < now - 864e5) ts = now;
    const L = JSON.parse(await db.uno('sec-live') || 'null');
    if (!L || !L.key || !id || !igual(id, L.key)) return new Response('desconocido', { status: 403 });
    if (!isFinite(lat) || !isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || (!lat && !lon)) return new Response('ok');
    const s = L.s; if (!s || s.st === 'fin') return new Response('ok'); /* sin seguimiento abierto no se guarda nada */
    if (ts < s.t0 - 6e5) return new Response('ok');
    const k = 'sec-livp-' + s.id, pts = JSON.parse(await db.uno(k) || '[]'), p = [Math.round(ts / 1000), Math.round(lat * 1e6) / 1e6, Math.round(lon * 1e6) / 1e6, isFinite(+alt) && alt !== null && alt !== '' ? Math.round(+alt) : null];
    const lastP = pts[pts.length - 1];
    if (!lastP || p[0] > lastP[0]) { pts.push(p); if (pts.length > 6000) pts.splice(1, pts.length - 6000); }
    if (s.st === 'esperando' && pts.length >= 2 && hav(pts[0], p) > 250) { s.st = 'activo'; s.ta = p[0] * 1000; if (!s.mailed) { s.mailed = true; s.mail = await mailVivo(env, db, L, url.origin); } }
    vivoCierre(L, pts, now);
    s.n = pts.length; s.last = p[0] * 1000;
    await db.ponerVarios([[k, JSON.stringify(pts)], ['sec-live', JSON.stringify(L)]]);
    return new Response('ok');
  }
  const v = /^\/api\/vivo\/ver\/([0-9a-f]{32})$/.exec(ruta);
  if (v && m === 'GET') {
    const L = JSON.parse(await db.uno('sec-live') || 'null'), s = L && L.s;
    if (!s || !igual(v[1], s.tok)) return json({ error: 'Este enlace no existe o ya ha caducado.' }, 404);
    const pts = JSON.parse(await db.uno('sec-livp-' + s.id) || '[]');
    if (vivoCierre(L, pts, now)) await db.poner('sec-live', JSON.stringify(L));
    if (s.st === 'fin' && now - s.fin > 3 * 36e5) return json({ error: 'Este seguimiento terminó hace más de 3 horas.' }, 410);
    const p = JSON.parse(await db.uno('profile') || '{}');
    let route = null;
    if (s.route) { const r = JSON.parse(await db.uno('route-' + s.route) || 'null'), t = JSON.parse(await db.uno('rpt-' + s.route) || 'null'); if (r && t && Array.isArray(t.la)) { const n = t.la.length, k = Math.max(1, Math.ceil(n / 2500)), la = [], lo = [], el = []; for (let i = 0; i < n; i += k) { la.push(t.la[i]); lo.push(t.lo[i]); el.push(t.el ? t.el[i] : null); } if ((n - 1) % k) { la.push(t.la[n - 1]); lo.push(t.lo[n - 1]); el.push(t.el ? t.el[n - 1] : null); } route = { name: String(r.name || ''), la, lo, el }; } }
    const k = Math.max(1, Math.ceil(pts.length / 3000));
    return new Response(JSON.stringify({ name: String(p.name || '').slice(0, 40), st: s.st, t0: s.t0, ta: s.ta || null, fin: s.fin || null, now, route, pts: pts.filter((x, i) => i % k === 0 || i === pts.length - 1) }), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
  }
  return json({ error: 'No encontrado.' }, 404);
}

async function api(req, env, url) {
  const ruta = url.pathname, m = req.method;
  if (!env.APP_PASSWORD || env.APP_PASSWORD.length < 12) return json({ error: 'Falta configurar APP_PASSWORD, con 12 caracteres o más.' }, 503);
  if (ruta === '/api/vivo/pos' || ruta.startsWith('/api/vivo/ver/')) return vivoPublico(req, env, url); /* Traccar y la página pública: sin sesión ni cookie */
  if (m !== 'GET' && m !== 'HEAD' && req.headers.get('origin') !== url.origin) return json({ error: 'Origen no permitido.' }, 403);
  const db = env.DATOS.get(env.DATOS.idFromName('principal')), seg = url.protocol === 'https:' ? ' Secure;' : '';

  if (ruta === '/api/login' && m === 'POST') {
    const ip = req.headers.get('cf-connecting-ip') || 'local';
    if (!await db.intento(ip)) return json({ error: 'Demasiados intentos. Espera 15 minutos.' }, 429);
    const b = await req.json().catch(() => null), p = limpio(b && b.password);
    if (!igual(await hmac('cmp', p), await hmac('cmp', env.APP_PASSWORD))) return json({ error: 'Contraseña incorrecta.' }, 401);
    await db.acierto(ip);
    const exp = Date.now() + DIAS_SESION * 864e5;
    return json({ ok: true }, 200, { 'set-cookie': `sesion=${exp}.${await hmac(env.APP_PASSWORD, 'sesion:' + exp)}; Path=/; HttpOnly;${seg} SameSite=Strict; Max-Age=${DIAS_SESION * 86400}` });
  }
  /* vuelta de Strava tras dar permiso. Llega desde strava.com, así que la cookie de sesión (SameSite=Strict) no viaja: se comprueba con el «state» de un solo uso */
  if (ruta === '/api/strava/vuelta' && m === 'GET') {
    const pag = (t, ok) => new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="${ok ? 1 : 30};url=/#rutas"><title>Strava</title><body style="font:18px system-ui;padding:24px"><p>${t}</p><p><a href="/#rutas">Volver a la app</a></p>`, { status: ok ? 200 : 400, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; base-uri 'none'" } });
    const q = url.searchParams.get('state') || '', code = url.searchParams.get('code') || '';
    if (!q && !code && !url.searchParams.get('error')) return new Response('ok', { headers: { 'content-type': 'text/plain' } });
    if (!await stUse(db, 'sec-oauth', q)) { const t = JSON.parse(await db.uno('sec-strava') || 'null'); return t && t.at0 && Date.now() - t.at0 < 3e5 ? pag('Strava conectado. Volviendo a la app…', true) : pag('El enlace ha caducado. Vuelve a la app y pulsa otra vez «Conectar Strava».'); }
    if (url.searchParams.get('error') || !code) return pag('No se ha dado permiso a la app. Puedes volver a intentarlo cuando quieras.');
    if (!/(^|,)read(,|$)/.test(url.searchParams.get('scope') || '')) return pag('Hace falta marcar el permiso de ver tus datos públicos. Vuelve a intentarlo.');
    const r = await stravaToken(env, { grant_type: 'authorization_code', code });
    if (!r.ok) return pag('Strava no ha aceptado la conexión: ' + r.error);
    await db.poner('sec-strava', JSON.stringify({ ...r.tok, act: /activity:read/.test(url.searchParams.get('scope') || ''), at0: Date.now() }));
    return pag('Strava conectado. Volviendo a la app…', true);
  }
  /* vuelta de Withings tras dar permiso (como la de Strava: sin cookie, con «state» de un solo uso) */
  if ((ruta === '/api/withings/vuelta' || ruta === '/api/strava/vuelta') && m === 'HEAD') return new Response(null, { status: 200 });
  if (ruta === '/api/withings/vuelta' && m === 'GET') {
    const pag = (t, ok) => new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="refresh" content="${ok ? 1 : 30};url=/#perfil"><title>Withings</title><body style="font:18px system-ui;padding:24px"><p>${t}</p><p><a href="/#perfil">Volver a la app</a></p>`, { status: ok ? 200 : 400, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; base-uri 'none'" } });
    const q = url.searchParams.get('state') || '', code = url.searchParams.get('code') || '';
    if (!q && !code) return new Response('ok', { headers: { 'content-type': 'text/plain' } }); /* visita de comprobación de Withings */
    if (!await stUse(db, 'sec-oauthw', q)) { const t = JSON.parse(await db.uno('sec-withings') || 'null'); return t && t.at0 && Date.now() - t.at0 < 3e5 ? pag('Withings conectado. Volviendo a la app…', true) : pag('El enlace ha caducado. Vuelve a la app y pulsa otra vez «Conectar Withings».'); }
    if (!code) return pag('No se ha dado permiso a la app. Puedes volver a intentarlo cuando quieras.');
    const r = await withingsToken(env, { grant_type: 'authorization_code', code, redirect_uri: url.origin + '/api/withings/vuelta' });
    if (!r.ok) return pag('Withings no ha aceptado la conexión: ' + r.error);
    await db.poner('sec-withings', JSON.stringify({ ...r.tok, at0: Date.now() }));
    return pag('Withings conectado. Volviendo a la app…', true);
  }
  if (!await sesion(req, env)) return json({ error: 'Hace falta entrar.', login: true }, 401);
  if (ruta === '/api/logout' && m === 'POST') return json({ ok: true }, 200, { 'set-cookie': `sesion=; Path=/; HttpOnly;${seg} SameSite=Strict; Max-Age=0` });

  if (ruta === '/api/docs' && m === 'GET') {
    /* los datos ya son JSON válido: se unen sin volver a interpretarlos, para gastar poca CPU */
    const desde = (url.searchParams.get('desde') || '').slice(0, 80), pg = await db.pagina(desde, 400); // por páginas: con miles de salidas no cabe en una
    return new Response(`{"docs":{${pg.t}},"next":${JSON.stringify(pg.next)},"intervals":${!!env.INTERVALS_API_KEY},"strava":${!!(env.STRAVA_CLIENT_ID && env.STRAVA_CLIENT_SECRET)},"withings":${!!(env.WITHINGS_CLIENT_ID && env.WITHINGS_CLIENT_SECRET)}}`, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
  }
  if (ruta === '/api/docs/borrar' && m === 'POST') { // borrar en bloque, hasta 500 por petición
    const b = await req.json().catch(() => null), ids = b && Array.isArray(b.ids) ? b.ids : [];
    if (!ids.length || ids.length > 500 || !ids.every(i => typeof i === 'string' && DOC.test(i) && i !== 'profile')) return json({ error: 'Datos no válidos.' }, 400);
    await db.borrarVarios(ids); return json({ ok: true, n: ids.length });
  }
  if (ruta === '/api/docs' && m === 'POST') { // recuperar una copia, hasta 100 datos por petición
    const b = await req.json().catch(() => null), l = b && b.docs && typeof b.docs === 'object' ? Object.entries(b.docs).map(([k, v]) => [k, v && typeof v === 'object' && !Array.isArray(v) ? JSON.stringify(v) : '']) : [];
    if (!l.length || l.length > 100 || !l.every(([k, v]) => DOC.test(k) && v && v.length <= MAX_DOC)) return json({ error: 'Copia no válida.' }, 400);
    await db.ponerVarios(l); return json({ ok: true });
  }
  const d = /^\/api\/docs\/([\w-]+)$/.exec(ruta);
  if (d) {
    if (!DOC.test(d[1])) return json({ error: 'Dato no válido.' }, 400);
    if (m === 'GET') { const t = await db.uno(d[1]); return t ? new Response(t, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } }) : json({ error: 'No existe.' }, 404); }
    if (m === 'DELETE') { await db.borrar(d[1]); return json({ ok: true }); }
    if (m === 'PUT') {
      const t = await req.text(); let o = null; try { o = JSON.parse(t); } catch { /* no válido */ }
      if (!o || typeof o !== 'object' || Array.isArray(o) || t.length > MAX_DOC) return json({ error: 'Dato no válido.' }, 400);
      await db.poner(d[1], t); return json({ ok: true });
    }
  }

  /* rutas: BRouter (OpenStreetMap) para ajustar a caminos, Open-Meteo para la altitud */
  if (ruta === '/api/geo/ruta' && m === 'GET') {
    const ll = url.searchParams.get('lonlats') || '', pf = url.searchParams.get('perfil') || '', N = '-?\\d{1,3}\\.\\d{1,7}';
    if (!new RegExp(`^${N},${N}(\\|${N},${N}){1,49}$`).test(ll) || !['fastbike', 'trekking'].includes(pf)) return json({ error: 'Puntos no válidos.' }, 400);
    let r; try { r = await fetch(`${env.GEO_ROUTER_URL}/brouter?lonlats=${ll}&profile=${pf}&alternativeidx=0&format=geojson`, { headers: { 'user-agent': 'plan-ciclista/1.0' } }); } catch { r = null; }
    if (!r || !r.ok) return json({ error: 'No se ha encontrado camino entre esos puntos. Prueba otro punto o desactiva «Ajustar a caminos».' }, 502);
    const g = await r.json().catch(() => null), c = g && g.features && g.features[0] && g.features[0].geometry && g.features[0].geometry.coordinates;
    if (!Array.isArray(c) || c.length < 2) return json({ error: 'El servicio de rutas no ha devuelto un trazado.' }, 502);
    return json({ c: c.map(p => [Math.round(p[1] * 1e6) / 1e6, Math.round(p[0] * 1e6) / 1e6, typeof p[2] === 'number' ? Math.round(p[2] * 10) / 10 : null]) });
  }
  if (ruta === '/api/geo/buscar' && m === 'GET') { // Nominatim (OpenStreetMap): solo al pulsar Buscar
    const q = (url.searchParams.get('q') || '').trim().slice(0, 120); if (q.length < 2) return json({ r: [] });
    let r; try { r = await fetch(`${env.SEARCH_URL}/search?format=jsonv2&limit=5&accept-language=es&q=${encodeURIComponent(q)}`, { headers: { 'user-agent': 'plan-ciclista/1.0 (uso personal)' } }); } catch { r = null; }
    const l = r && r.ok ? await r.json().catch(() => null) : null; if (!Array.isArray(l)) return json({ error: 'No se ha podido buscar.' }, 502);
    return json({ r: l.map(x => ({ n: String(x.display_name || '').slice(0, 200), la: +x.lat, lo: +x.lon })).filter(x => isFinite(x.la) && isFinite(x.lo)) });
  }
  if (ruta === '/api/geo/altitud' && m === 'POST') {
    const b = await req.json().catch(() => null), la = b && b.la, lo = b && b.lo, ok = a => Array.isArray(a) && a.every(x => typeof x === 'number' && isFinite(x) && Math.abs(x) <= 180);
    if (!ok(la) || !ok(lo) || la.length !== lo.length || !la.length || la.length > 400) return json({ error: 'Puntos no válidos.' }, 400);
    const e = [];
    for (let i = 0; i < la.length; i += 100) {
      let r; try { r = await fetch(`${env.ELEV_URL}/v1/elevation?latitude=${la.slice(i, i + 100).map(x => x.toFixed(5)).join(',')}&longitude=${lo.slice(i, i + 100).map(x => x.toFixed(5)).join(',')}`, { headers: { 'user-agent': 'plan-ciclista/1.0' } }); } catch { r = null; }
      const o = r && r.ok ? await r.json().catch(() => null) : null;
      if (!o || !Array.isArray(o.elevation)) return json({ error: 'No se ha podido obtener la altitud. Prueba en un rato.' }, 502);
      e.push(...o.elevation.map(x => typeof x === 'number' ? x : null));
    }
    return json({ e });
  }

  /* previsión del tiempo: Open-Meteo, gratis y sin registro. Se guarda una hora en la caché de Cloudflare */
  if (ruta === '/api/tiempo' && m === 'GET') {
    const la = +url.searchParams.get('la'), lo = +url.searchParams.get('lo');
    if (!isFinite(la) || !isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) return json({ error: 'Lugar no válido.' }, 400);
    const q = `latitude=${la.toFixed(2)}&longitude=${lo.toFixed(2)}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max&hourly=weather_code,temperature_2m,precipitation_probability,wind_speed_10m&timezone=Europe%2FMadrid&forecast_days=14`;
    const key = new Request('https://tiempo.cache/' + q), cache = typeof caches !== 'undefined' ? caches.default : null;
    const hit = cache && await cache.match(key).catch(() => null); if (hit) return json(await hit.json());
    let r; try { r = await fetch(`${env.WX_URL}/v1/forecast?${q}`, { headers: { 'user-agent': 'plan-ciclista/1.0' } }); } catch { r = null; }
    const o = r && r.ok ? await r.json().catch(() => null) : null, dl = o && o.daily, hr = o && o.hourly;
    if (!dl || !Array.isArray(dl.time) || !hr || !Array.isArray(hr.time)) return json({ error: 'No se ha podido leer la previsión del tiempo.' }, 502);
    const n = v => typeof v === 'number' && isFinite(v) ? Math.round(v) : null, mx = a => { const b = a.filter(x => x != null); return b.length ? Math.max(...b) : null; };
    const sev = c => c == null ? -1 : c >= 95 ? 9 : c >= 71 && c <= 77 || c === 85 || c === 86 ? 8 : c >= 51 && c <= 67 || c >= 80 && c <= 82 ? 7 : c === 45 || c === 48 ? 4 : c;
    const days = dl.time.map((d, i) => {
      const hs = hr.time.map((t, k) => [t, k]).filter(([t]) => t.slice(0, 10) === d && +t.slice(11, 13) >= 9 && +t.slice(11, 13) <= 13).map(([, k]) => k);
      const mc = hs.map(k => hr.weather_code[k]).reduce((a, c) => sev(c) > sev(a) ? c : a, null), mt = hs.map(k => n(hr.temperature_2m[k])).filter(x => x != null);
      return { d, c: n(dl.weather_code[i]), tx: n(dl.temperature_2m_max[i]), tn: n(dl.temperature_2m_min[i]), pp: n(dl.precipitation_probability_max[i]), w: n(dl.wind_speed_10m_max[i]),
        m: hs.length ? { c: n(mc), t0: mt.length ? Math.min(...mt) : null, t1: mt.length ? Math.max(...mt) : null, pp: mx(hs.map(k => n(hr.precipitation_probability[k]))), w: mx(hs.map(k => n(hr.wind_speed_10m[k]))) } : null };
    });
    const out = { days, at: Date.now() };
    if (cache) await cache.put(key, new Response(JSON.stringify(out), { headers: { 'content-type': 'application/json', 'cache-control': 'max-age=3600' } })).catch(() => {});
    return json(out);
  }

  /* Strava: conectar, estado, desconectar y traer una ruta en GPX */
  if (ruta.startsWith('/api/strava/')) {
    if (!env.STRAVA_CLIENT_ID || !env.STRAVA_CLIENT_SECRET) return json({ error: 'Falta configurar STRAVA_CLIENT_ID y STRAVA_CLIENT_SECRET en Cloudflare.' }, 503);
    if (ruta === '/api/strava/conectar' && m === 'POST') {
      const st = await stNew(db, 'sec-oauth');
      const back = url.origin + '/api/strava/vuelta';
      return json({ url: `${env.STRAVA_URL}/oauth/authorize?client_id=${encodeURIComponent(env.STRAVA_CLIENT_ID)}&redirect_uri=${encodeURIComponent(back)}&response_type=code&approval_prompt=auto&scope=read,read_all,activity:read_all&state=${st}` });
    }
    if (ruta === '/api/strava/estado' && m === 'GET') { const t = JSON.parse(await db.uno('sec-strava') || 'null'); return json({ conectado: !!t, nombre: t ? t.nombre || '' : '', act: !!(t && t.act) }); }
    if (ruta === '/api/strava/desconectar' && m === 'POST') {
      const t = JSON.parse(await db.uno('sec-strava') || 'null');
      if (t) { await fetch(`${env.STRAVA_URL}/oauth/deauthorize`, { method: 'POST', headers: { authorization: 'Bearer ' + t.at } }).catch(() => null); await db.borrar('sec-strava'); }
      return json({ ok: true });
    }
    /* token válido, renovándolo si hace falta; si no se puede, la respuesta de error */
    const tokOk = async () => {
      let t = JSON.parse(await db.uno('sec-strava') || 'null');
      if (!t) return json({ error: 'Primero conecta Strava.', strava: 'conectar' }, 409);
      if (t.exp - 300 < Date.now() / 1000) { const r = await stravaToken(env, { grant_type: 'refresh_token', refresh_token: t.rt }); if (!r.ok) { if (r.mal) await db.borrar('sec-strava'); return json({ error: r.mal ? 'La conexión con Strava ha caducado. Vuelve a conectarla.' : 'Strava no responde: ' + r.error, strava: r.mal ? 'conectar' : '' }, r.mal ? 409 : 502); } t = { ...r.tok, nombre: r.tok.nombre || t.nombre, act: t.act }; await db.poner('sec-strava', JSON.stringify(t)); }
      return t;
    };
    const sget = async (t, path) => { let r; try { r = await fetch(`${env.STRAVA_URL}/api/v3${path}`, { headers: { authorization: 'Bearer ' + t.at } }); } catch { return { err: json({ error: 'No se ha podido hablar con Strava. Prueba en un rato.' }, 502) }; }
      if (r.status === 429) return { err: json({ error: 'Strava pide esperar unos minutos antes de traer más.' }, 429) };
      if (r.status === 401 || r.status === 403) return { err: json({ error: 'Strava no da permiso para ver tus actividades. Vuelve a conectar Strava y deja marcada la casilla de ver tus actividades.', strava: 'conectar' }, 409) };
      if (!r.ok) return { err: json({ error: 'Strava ha dado un error (' + r.status + ').' }, 502) };
      return { o: await r.json().catch(() => null) }; };
    /* salidas en bici de Strava entre dos fechas */
    if (ruta === '/api/strava/actividades' && m === 'GET') {
      const a = url.searchParams.get('desde') || '', b = url.searchParams.get('hasta') || '';
      if (!FECHA.test(a) || !FECHA.test(b)) return json({ error: 'Fechas no válidas.' }, 400);
      const t = await tokOk(); if (t instanceof Response) return t;
      const after = Math.floor(Date.parse(a + 'T00:00:00Z') / 1000) - 86400, before = Math.floor(Date.parse(b + 'T00:00:00Z') / 1000) + 2 * 86400, out = [];
      for (let pg = 1; pg <= 5; pg++) {
        const g = await sget(t, `/athlete/activities?after=${after}&before=${before}&per_page=100&page=${pg}`); if (g.err) return g.err;
        const l = Array.isArray(g.o) ? g.o : [];
        for (const x of l) if (/ride/i.test(x.sport_type || x.type || '') && !/^e/i.test(x.sport_type || '') && !x.manual) out.push({ id: String(x.id), fecha: String(x.start_date_local || '').slice(0, 10), start: Math.round(Date.parse(x.start_date) / 1000), name: String(x.name || '').slice(0, 80) });
        if (l.length < 100) break;
      }
      return json({ salidas: out.filter(x => x.fecha >= a && x.fecha <= b) });
    }
    /* una salida de Strava con sus datos segundo a segundo */
    const sa = /^\/api\/strava\/actividad\/(\d{1,20})$/.exec(ruta);
    if (sa && m === 'GET') {
      const t = await tokOk(); if (t instanceof Response) return t;
      const [x, st] = await Promise.all([sget(t, `/activities/${sa[1]}`), sget(t, `/activities/${sa[1]}/streams?keys=time,latlng,altitude,heartrate,cadence,watts,distance&key_by_type=true`)]);
      if (x.err) return x.err; if (st.err) return st.err;
      const o = x.o || {}, k = st.o || {}, v = n => k[n] && Array.isArray(k[n].data) ? k[n].data : null;
      if (!v('time')) return json({ error: 'Esa salida no tiene datos segundo a segundo.' }, 422);
      return json({ start: Date.parse(o.start_date), sport: o.sport_type || o.type || 'Ride', name: String(o.name || '').slice(0, 80), time: v('time'), latlng: v('latlng'), alt: v('altitude'), hr: v('heartrate'), cad: v('cadence'), watts: v('watts'), dist: v('distance') });
    }
    const rr = /^\/api\/strava\/ruta$/.exec(ruta);
    if (rr && m === 'GET') {
      let id = await stravaRouteId(env, (url.searchParams.get('u') || '').trim().slice(0, 300));
      if (!id) return json({ error: 'No reconozco ese enlace. Tiene que ser de una ruta de Strava, como strava.com/routes/123…' }, 400);
      const t = await tokOk(); if (t instanceof Response) return t;
      const h = { authorization: 'Bearer ' + t.at };
      let meta, gpx;
      try { [meta, gpx] = await Promise.all([fetch(`${env.STRAVA_URL}/api/v3/routes/${id}`, { headers: h }), fetch(`${env.STRAVA_URL}/api/v3/routes/${id}/export_gpx`, { headers: h })]); } catch { return json({ error: 'No se ha podido hablar con Strava. Prueba en un rato.' }, 502); }
      if (meta.status === 404 || gpx.status === 404) return json({ error: 'Esa ruta no existe o es privada de otra persona.' }, 404);
      if (meta.status === 401 || meta.status === 403) return json({ error: 'Strava no deja ver esa ruta con tu cuenta. Si es privada de otra persona, pídele que la haga pública.' }, 403);
      if (meta.status === 429 || gpx.status === 429) return json({ error: 'Strava pide esperar unos minutos antes de traer más rutas.' }, 429);
      if (!meta.ok || !gpx.ok) return json({ error: 'Strava ha dado un error (' + (meta.ok ? gpx.status : meta.status) + ').' }, 502);
      const o = await meta.json().catch(() => ({})), txt = await gpx.text();
      if (txt.length > 8e6) return json({ error: 'La ruta es demasiado grande.' }, 413);
      return json({ id, name: String(o.name || 'Ruta de Strava').slice(0, 80), kind: o.sub_type === 2 || o.sub_type === 4 ? 'btt' : 'road', gpx: txt });
    }
    return json({ error: 'No encontrado.' }, 404);
  }
  /* Withings: solo el peso. Conectar, estado, desconectar y últimas pesadas */
  if (ruta.startsWith('/api/withings/')) {
    if (!env.WITHINGS_CLIENT_ID || !env.WITHINGS_CLIENT_SECRET) return json({ error: 'Falta configurar WITHINGS_CLIENT_ID y WITHINGS_CLIENT_SECRET en Cloudflare.' }, 503);
    if (ruta === '/api/withings/conectar' && m === 'POST') {
      const st = await stNew(db, 'sec-oauthw');
      return json({ url: `${env.WITHINGS_ACC}/oauth2_user/authorize2?response_type=code&client_id=${encodeURIComponent(env.WITHINGS_CLIENT_ID)}&scope=user.metrics&redirect_uri=${encodeURIComponent(url.origin + '/api/withings/vuelta')}&state=${st}` });
    }
    if (ruta === '/api/withings/estado' && m === 'GET') return json({ conectado: !!await db.uno('sec-withings') });
    if (ruta === '/api/withings/desconectar' && m === 'POST') { await db.borrar('sec-withings'); return json({ ok: true }); }
    if (ruta === '/api/withings/peso' && m === 'GET') {
      let t = JSON.parse(await db.uno('sec-withings') || 'null');
      if (!t) return json({ error: 'Withings no está conectado.', withings: 'conectar' }, 409);
      if (t.exp - 300 < Date.now() / 1000) { const r = await withingsToken(env, { grant_type: 'refresh_token', refresh_token: t.rt }); if (!r.ok) { if (r.mal) await db.borrar('sec-withings'); return json({ error: r.mal ? 'La conexión con Withings ha caducado. Vuelve a conectarla.' : 'Withings no responde: ' + r.error, withings: r.mal ? 'conectar' : '' }, r.mal ? 409 : 502); } t = r.tok; await db.poner('sec-withings', JSON.stringify(t)); }
      let r; try { r = await fetch(`${env.WITHINGS_URL}/measure`, { method: 'POST', headers: { authorization: 'Bearer ' + t.at, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ action: 'getmeas', meastype: '1', category: '1', startdate: String(Math.floor(Date.now() / 1000) - 120 * 86400) }) }); } catch { return json({ error: 'No se ha podido hablar con Withings.' }, 502); }
      const o = await r.json().catch(() => null);
      if (!o || o.status !== 0) return json({ error: 'Withings ha dado un error (' + (o ? o.status : r.status) + ').', withings: o && o.status === 401 ? 'conectar' : '' }, o && o.status === 401 ? 409 : 502);
      const l = [];
      for (const g of (o.body && o.body.measuregrps) || []) for (const x of g.measures || []) if (x.type === 1 && typeof x.value === 'number') { const kg = x.value * Math.pow(10, x.unit || 0); if (kg > 30 && kg < 250) l.push({ t: g.date, kg: Math.round(kg * 10) / 10 }); }
      l.sort((a, b) => a.t - b.t);
      return json({ pesos: l.slice(-200) });
    }
    return json({ error: 'No encontrado.' }, 404);
  }
  /* seguimiento en directo: configuración y sesión (con sesión de la app) */
  if (ruta.startsWith('/api/vivo/')) {
    let L = JSON.parse(await db.uno('sec-live') || 'null');
    if (!L || !L.key) { L = { key: 'pc' + hexId(12), s: (L && L.s) || null }; await db.poner('sec-live', JSON.stringify(L)); }
    const pts = L.s ? JSON.parse(await db.uno('sec-livp-' + L.s.id) || '[]') : [];
    if (vivoCierre(L, pts, Date.now())) await db.poner('sec-live', JSON.stringify(L));
    const out = () => { const s = L.s; return { key: L.key, url: url.origin + '/api/vivo/pos', correo: !!(env.BREVO_API_KEY && env.MAIL_FROM), s: s ? { st: s.st, route: s.route, t0: s.t0, ta: s.ta || null, fin: s.fin || null, last: s.last || null, n: s.n || 0, mail: s.mail || '', link: url.origin + '/seguir.html#' + s.tok } : null }; };
    if (ruta === '/api/vivo/estado' && m === 'GET') return json(out());
    if (ruta === '/api/vivo/empezar' && m === 'POST') {
      const b = await req.json().catch(() => ({})), r = typeof b.route === 'string' && /^[\w-]{1,60}$/.test(b.route) ? b.route : null;
      if (L.s && L.s.st !== 'fin') { L.s.route = r; } else { if (L.s) await db.borrar('sec-livp-' + L.s.id); L.s = { id: hexId(6), tok: hexId(16), route: r, t0: Date.now(), st: 'esperando', mailed: false, n: 0 }; }
      await db.poner('sec-live', JSON.stringify(L)); return json(out());
    }
    if (ruta === '/api/vivo/terminar' && m === 'POST') { if (L.s && L.s.st !== 'fin') { L.s.st = 'fin'; L.s.fin = Date.now(); await db.poner('sec-live', JSON.stringify(L)); } return json(out()); }
    if (ruta === '/api/vivo/clave' && m === 'POST') { L.key = 'pc' + hexId(12); await db.poner('sec-live', JSON.stringify(L)); return json(out()); }
    if (ruta === '/api/vivo/probar' && m === 'POST') { if (!L.s) return json({ error: 'Empieza antes un seguimiento.' }, 400); const r = await mailVivo(env, db, L, url.origin); return r === 'ok' ? json({ ok: true }) : json({ error: r === 'sin' ? 'Falta configurar el correo o no hay contactos.' : 'Brevo: ' + r }, 502); }
    return json({ error: 'No encontrado.' }, 404);
  }
  if (ruta.startsWith('/api/intervals/')) {
    if (!env.INTERVALS_API_KEY) return json({ error: 'Falta configurar INTERVALS_API_KEY.' }, 503);
    if (ruta === '/api/intervals/salidas' && m === 'GET') {
      const a = url.searchParams.get('desde') || '', b = url.searchParams.get('hasta') || '';
      if (!FECHA.test(a) || !FECHA.test(b)) return json({ error: 'Fechas no válidas.' }, 400);
      const l = await (await intervals(env, `/athlete/0/activities?oldest=${a}&newest=${b}&fields=id,start_date_local,type,source,icu_ftp`)).json();
      /* las salidas que llegan por la pulsera (Zepp/Amazfit) no se importan: la bici se cuenta desde el BiNavi, el Garmin o el MyWhoosh, y así no se duplica */
      return json({ salidas: l.filter(x => x.source !== 'STRAVA' && !/zepp|amazfit|huami/i.test(String(x.source || '')) && /ride/i.test(x.type || '')).map(x => ({ id: String(x.id), fecha: String(x.start_date_local || '').slice(0, 10), ftp: +x.icu_ftp || null })), strava: l.filter(x => x.source === 'STRAVA').length });
    }
    /* bienestar: sueño, pulso en reposo y VFC de la pulsera (Amazfit u otra) que llega a Intervals */
    if (ruta === '/api/intervals/bienestar' && m === 'GET') {
      const a = url.searchParams.get('desde') || '', b = url.searchParams.get('hasta') || '';
      if (!FECHA.test(a) || !FECHA.test(b)) return json({ error: 'Fechas no válidas.' }, 400);
      const l = await (await intervals(env, `/athlete/0/wellness?oldest=${a}&newest=${b}`)).json();
      const n = (v, k = 1) => typeof v === 'number' && isFinite(v) && v > 0 ? Math.round(v * k) / k : null;
      /* resto de campos de bienestar que la pulsera (vía Zepp) deje en Intervals: se guardan tal cual llegan, y los que falten quedan vacíos */
      const extra = x => { const e = { fc_sueno: n(x.avgSleepingHR, 0), vfc_sdnn: n(x.hrvSDNN), sueno_calidad: n(x.sleepQuality, 0), spo2: n(x.spO2), resp: n(x.respiration), estres: n(x.stress, 0), listo: n(x.readiness, 0), bateria: n(x.bodyBattery, 0) }; for (const k in e) if (e[k] == null) delete e[k]; return Object.keys(e).length ? e : null; };
      return json({ dias: (Array.isArray(l) ? l : []).map(x => ({ d: String(x.id || '').slice(0, 10), r: n(x.restingHR), h: n(x.hrv), s: x.sleepSecs > 0 ? Math.round(x.sleepSecs / 360) / 10 : null, q: n(x.sleepScore), st: n(x.steps), e: extra(x) })).filter(x => FECHA.test(x.d) && (x.r || x.h || x.s || x.e)) });
    }
    const f = /^\/api\/intervals\/archivo\/(\w+)$/.exec(ruta);
    if (f && m === 'GET') { const r = await intervals(env, `/activity/${f[1]}/${url.searchParams.has('fit') ? 'fit-file' : 'file'}`); /* ?fit: versión .FIT creada por Intervals */ return new Response(r.body, { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } }); }
    if (ruta === '/api/intervals/semana' && m === 'POST') {
      const b = await req.json().catch(() => null), s = (v, n) => String(v == null ? '' : v).slice(0, n);
      if (!b || !Array.isArray(b.events) || !Array.isArray(b.rest) || b.events.length + b.rest.length > 14) return json({ error: 'Semana no válida.' }, 400);
      if (![...b.events.map(e => e && e.external_id), ...b.rest].every(i => EV.test(i))) return json({ error: 'Semana no válida.' }, 400);
      const ev = b.events.map(e => ({ category: 'WORKOUT', type: 'Ride', start_date_local: e.external_id.slice(-10) + 'T00:00:00', name: s(e.name, 120), description: s(e.description, 4000), external_id: e.external_id }));
      if (ev.length) await intervals(env, '/athlete/0/events/bulk?upsert=true', { method: 'POST', body: JSON.stringify(ev) });
      /* solo toca sesiones creadas por esta app: las que han pasado a descanso */
      if (b.rest.length) await intervals(env, '/athlete/0/events/bulk-delete', { method: 'PUT', body: JSON.stringify(b.rest.map(external_id => ({ external_id }))) });
      return json({ enviadas: ev.length });
    }
  }
  return json({ error: 'No existe.' }, 404);
}

/* los espacios o saltos de línea que se cuelan al pegar un secreto no cuentan */
const limpio = v => typeof v === 'string' ? v.normalize('NFC').trim() : '';
/* admite la clave pegada con comillas, espacios o el nombre delante */
/* Strava: pedir o renovar el token. Devuelve { ok, tok } o { ok: false, error, mal } (mal: hay que volver a conectar) */
const stravaToken = async (env, extra) => {
  let r; try { r = await fetch(`${env.STRAVA_URL}/oauth/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: env.STRAVA_CLIENT_ID, client_secret: env.STRAVA_CLIENT_SECRET, ...extra }) }); } catch { return { ok: false, error: 'sin conexión' }; }
  const o = await r.json().catch(() => null);
  if (!r.ok || !o || !o.access_token) return { ok: false, error: r.status === 401 ? 'revisa STRAVA_CLIENT_ID y STRAVA_CLIENT_SECRET' : 'error ' + r.status, mal: r.status === 400 || r.status === 401 };
  const a = o.athlete || {};
  return { ok: true, tok: { at: o.access_token, rt: o.refresh_token, exp: o.expires_at, nombre: [a.firstname, a.lastname].filter(Boolean).join(' ').slice(0, 60) } };
};
/* número de la ruta a partir del enlace; los enlaces cortos de la app del móvil (strava.app.link) se siguen hasta el largo */
const stravaRouteId = async (env, u) => {
  const pick = t => { const x = /strava\.com\/(?:[a-z-]+\/)?routes\/(\d{1,25})/i.exec(t || ''); return x ? x[1] : null; };
  if (/^\d{6,25}$/.test(u)) return u;
  const id = pick(u); if (id) return id;
  let h; try { h = new URL(u).hostname; } catch { return null; }
  if (!/(^|\.)strava\.app\.link$/.test(h) && h !== 'strava.app.link') return null;
  try { let cur = u; for (let i = 0; i < 4; i++) { const r = await fetch(cur, { redirect: 'manual', headers: { 'user-agent': 'Mozilla/5.0 (plan-ciclista)' } }); const loc = r.headers.get('location'); const f = pick(loc) || pick(cur); if (f) return f; if (loc) { cur = new URL(loc, cur).href; if (!/^https:\/\/([\w-]+\.)*(strava\.app\.link|strava\.com)\//.test(cur)) return null; continue; } return pick(await r.text()); } } catch { return null; }
  return null;
};
/* Withings: pedir o renovar el token (el de renovar cambia en cada uso, hay que guardar el nuevo) */
const withingsToken = async (env, extra) => {
  let r; try { r = await fetch(`${env.WITHINGS_URL}/v2/oauth2`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ action: 'requesttoken', client_id: env.WITHINGS_CLIENT_ID, client_secret: env.WITHINGS_CLIENT_SECRET, ...extra }) }); } catch { return { ok: false, error: 'sin conexión' }; }
  const o = await r.json().catch(() => null), b = o && o.body;
  if (!o || o.status !== 0 || !b || !b.access_token) { const c = o ? o.status : r.status; return { ok: false, error: c === 401 || c === 503 ? 'revisa WITHINGS_CLIENT_ID, WITHINGS_CLIENT_SECRET y la dirección de vuelta (código ' + c + ')' : 'código ' + c, mal: [100, 101, 102, 200, 401].includes(c) }; }
  return { ok: true, tok: { at: b.access_token, rt: b.refresh_token, exp: Math.floor(Date.now() / 1000) + (+b.expires_in || 10800) } };
};
/* «state» de OAuth: se guardan varios (por si pulsas dos veces) y caducan a los 10 minutos */
const stNew = async (db, key) => {
  const st = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, '0')).join('');
  let l = JSON.parse(await db.uno(key) || '[]'); if (!Array.isArray(l)) l = [];
  l = [...l.filter(x => x.t > Date.now()), { s: st, t: Date.now() + 6e5 }].slice(-5);
  await db.poner(key, JSON.stringify(l)); return st;
};
const stUse = async (db, key, q) => {
  let l = JSON.parse(await db.uno(key) || '[]'); if (!Array.isArray(l)) l = [l].filter(Boolean);
  const ok = l.some(x => x && x.t > Date.now() && igual(q, x.s));
  if (ok) { l = l.filter(x => x && x.t > Date.now() && !igual(q, x.s)); await db.poner(key, JSON.stringify(l)); }
  return ok;
};
const limpiaClave = v => limpio(v).replace(/[^\x21-\x7e]/g, '').replace(/["'`]/g, '').replace(/^(INTERVALS_)?API_KEY[:=]/i, '');
export default {
  async fetch(req, env0) {
    const env = { ASSETS: env0.ASSETS, DATOS: env0.DATOS, INTERVALS_URL: env0.INTERVALS_URL, GEO_ROUTER_URL: env0.GEO_ROUTER_URL || 'https://brouter.de', ELEV_URL: env0.ELEV_URL || 'https://api.open-meteo.com', SEARCH_URL: env0.SEARCH_URL || 'https://nominatim.openstreetmap.org', WX_URL: env0.WX_URL || 'https://api.open-meteo.com', APP_PASSWORD: limpio(env0.APP_PASSWORD), STRAVA_CLIENT_ID: limpiaClave(env0.STRAVA_CLIENT_ID), STRAVA_CLIENT_SECRET: limpiaClave(env0.STRAVA_CLIENT_SECRET), STRAVA_URL: env0.STRAVA_URL || 'https://www.strava.com', WITHINGS_CLIENT_ID: limpiaClave(env0.WITHINGS_CLIENT_ID), WITHINGS_CLIENT_SECRET: limpiaClave(env0.WITHINGS_CLIENT_SECRET), WITHINGS_URL: env0.WITHINGS_URL || 'https://wbsapi.withings.net', WITHINGS_ACC: env0.WITHINGS_ACC || 'https://account.withings.com', BREVO_API_KEY: limpiaClave(env0.BREVO_API_KEY), MAIL_FROM: limpio(env0.MAIL_FROM), BREVO_URL: env0.BREVO_URL || 'https://api.brevo.com', INTERVALS_API_KEY: limpiaClave(env0.INTERVALS_API_KEY) };
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try { return await api(req, env, url); } catch (e) { return json({ error: e.intervals ? e.message : 'Error del servidor: ' + String(e && e.message || e).slice(0, 160) }, e.intervals ? 502 : 500); }
  }
};
