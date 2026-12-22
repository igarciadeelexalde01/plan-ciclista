/* Servidor de Plan ciclista en Cloudflare Workers.
   - Los archivos de public/ los sirve Cloudflare; aquí solo llega /api/*.
   - Tus datos viven en un Durable Object con SQLite (plan gratuito).
   Secretos necesarios: APP_PASSWORD (12 caracteres o más) e INTERVALS_API_KEY (opcional). */
import { DurableObject } from 'cloudflare:workers';

const DIAS_SESION = 90, MAX_DOC = 200_000;
const DOC = /^(profile|(race|ov|ck|log|ride|trk|route|rpt|test|meta|gym)-[\w-]{1,60})$/, EV = /^plan-ciclista-\d{4}-\d{2}-\d{2}$/, FECHA = /^\d{4}-\d{2}-\d{2}$/;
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
  /* una página de datos, sin curvas (trk-) ni trazados de rutas (rpt-), ya como texto JSON */
  pagina(desde, n) {
    const rows = this.ctx.storage.sql.exec("SELECT id, data FROM docs WHERE id > ? AND id NOT LIKE 'trk-%' AND id NOT LIKE 'rpt-%' ORDER BY id LIMIT ?", desde, n).toArray();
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

async function api(req, env, url) {
  const ruta = url.pathname, m = req.method;
  if (!env.APP_PASSWORD || env.APP_PASSWORD.length < 12) return json({ error: 'Falta configurar APP_PASSWORD, con 12 caracteres o más.' }, 503);
  if (m !== 'GET' && req.headers.get('origin') !== url.origin) return json({ error: 'Origen no permitido.' }, 403);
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
  if (!await sesion(req, env)) return json({ error: 'Hace falta entrar.', login: true }, 401);
  if (ruta === '/api/logout' && m === 'POST') return json({ ok: true }, 200, { 'set-cookie': `sesion=; Path=/; HttpOnly;${seg} SameSite=Strict; Max-Age=0` });

  if (ruta === '/api/docs' && m === 'GET') {
    /* los datos ya son JSON válido: se unen sin volver a interpretarlos, para gastar poca CPU */
    const desde = (url.searchParams.get('desde') || '').slice(0, 80), pg = await db.pagina(desde, 400); // por páginas: con miles de salidas no cabe en una
    return new Response(`{"docs":{${pg.t}},"next":${JSON.stringify(pg.next)},"intervals":${!!env.INTERVALS_API_KEY}}`, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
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

  if (ruta.startsWith('/api/intervals/')) {
    if (!env.INTERVALS_API_KEY) return json({ error: 'Falta configurar INTERVALS_API_KEY.' }, 503);
    if (ruta === '/api/intervals/salidas' && m === 'GET') {
      const a = url.searchParams.get('desde') || '', b = url.searchParams.get('hasta') || '';
      if (!FECHA.test(a) || !FECHA.test(b)) return json({ error: 'Fechas no válidas.' }, 400);
      const l = await (await intervals(env, `/athlete/0/activities?oldest=${a}&newest=${b}&fields=id,start_date_local,type,source,icu_ftp`)).json();
      return json({ salidas: l.filter(x => x.source !== 'STRAVA' && /ride/i.test(x.type || '')).map(x => ({ id: String(x.id), fecha: String(x.start_date_local || '').slice(0, 10), ftp: +x.icu_ftp || null })), strava: l.filter(x => x.source === 'STRAVA').length });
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
const limpiaClave = v => limpio(v).replace(/[^\x21-\x7e]/g, '').replace(/["'`]/g, '').replace(/^(INTERVALS_)?API_KEY[:=]/i, '');
export default {
  async fetch(req, env0) {
    const env = { ASSETS: env0.ASSETS, DATOS: env0.DATOS, INTERVALS_URL: env0.INTERVALS_URL, GEO_ROUTER_URL: env0.GEO_ROUTER_URL || 'https://brouter.de', ELEV_URL: env0.ELEV_URL || 'https://api.open-meteo.com', SEARCH_URL: env0.SEARCH_URL || 'https://nominatim.openstreetmap.org', WX_URL: env0.WX_URL || 'https://api.open-meteo.com', APP_PASSWORD: limpio(env0.APP_PASSWORD), INTERVALS_API_KEY: limpiaClave(env0.INTERVALS_API_KEY) };
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    try { return await api(req, env, url); } catch (e) { return json({ error: e.intervals ? e.message : 'Error del servidor: ' + String(e && e.message || e).slice(0, 160) }, e.intervals ? 502 : 500); }
  }
};
