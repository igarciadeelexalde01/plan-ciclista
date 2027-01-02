{
'use strict';
const E = window.Engine, $ = i => document.getElementById(i), esc = v => E.esc(v == null ? '' : v), main = $('main');
const DN = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'], MN = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const fd = (s, long) => { const [, m, d] = s.split('-').map(Number); return (long ? DN[E.dow(s)] : DN[E.dow(s)].slice(0, 3)) + ' ' + d + ' ' + MN[m - 1]; };
const hm = m => m >= 60 ? Math.floor(m / 60) + ' h' + (m % 60 ? ' ' + String(m % 60).padStart(2, '0') : '') : m + ' min';
const dec = (x, n = 1) => x == null || !isFinite(x) ? '–' : x.toFixed(n).replace('.', ',');
const RT = { xco: 'BTT: XCO', xcm: 'BTT: maratón', ruta: 'Carretera en línea', cri: 'Contrarreloj', marcha: 'Marcha' };
const TABS = [['hoy', 'Hoy'], ['plan', 'Plan'], ['forma', 'Forma'], ['ano', 'Año'], ['rutas', 'Rutas'], ['carreras', 'Carreras'], ['perfil', 'Perfil']];

/* ---------- datos ---------- */
let D = {}, col = null, localOnly = false, ready = false, cloud = null; // cloud: servidor propio en Cloudflare
const LS = 'plan-ciclista', chain = {};
const toast = t => { const e = $('toast'); e.textContent = t; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => e.hidden = true, 3800); };
const trks = {}; // curvas ya leídas
let edits = 0, hold = false; // hold: no repintar mientras entra el historial
const put = (id, data) => { // data null = borrar
  if (id.startsWith('ride-') && data && data.trk) { const { trk, ...rest } = data; trk.v = E.AV; data = rest; put('trk-' + id.slice(5), trk); trks[id.slice(5)] = trk; }
  edits++;
  if (data) D[id] = data; else delete D[id];
  if (localOnly) { try { localStorage.setItem(LS, JSON.stringify(D)); } catch (e) { /* sin almacenamiento */ } }
  else if (cloud) chain[id] = (chain[id] || Promise.resolve()).then(() => call('docs/' + id, data ? 'PUT' : 'DELETE', data || undefined)).catch(e => { if (!e.login) toast('Ese cambio no se ha guardado: ' + e.message); });
  else if (col) chain[id] = (chain[id] || Promise.resolve()).then(() => data ? col.doc(id).set(JSON.parse(JSON.stringify(data))) : col.doc(id).delete()).catch(e => toast(e.code === 'unavailable' ? 'Sin conexión: ese cambio no se ha guardado. Repítelo.' : 'No se ha podido guardar el cambio.'));
  if (!hold) draw();
};
const pick = k => Object.keys(D).filter(i => i.startsWith(k + '-')).map(i => ({ id: i, ...D[i] }));
const byDate = k => Object.fromEntries(Object.keys(D).filter(i => i.startsWith(k + '-')).map(i => [i.slice(k.length + 1), D[i]]));
const prof = () => ({ ...E.defaults(), ...(D.profile || {}) });
let today = E.local();
const state = () => {
  const p = prof(), s = { p, today, races: pick('race'), ov: byDate('ov'), checks: byDate('ck'), logs: byDate('log'), rides: pick('ride'), weekDone: {}, ind: (D['meta-rodillo'] || {}).d || {}, well: wellEval() };
  if (!E.ready(p)) return s;
  const rd = {}; s.rides.forEach(r => rd[r.date] = (rd[r.date] || 0) + r.sec / 60);
  for (let m = E.monday(p.planStart); E.add(m, 6) < today; m = E.add(m, 7)) {
    let a = 0, b = 0, any = false;
    for (let i = 0; i < 7; i++) { const d = E.add(m, i), q = E.day(s, d, false); b += q.ses.min; if (s.logs[d] || rd[d]) any = true; a += Math.max(rd[d] || 0, s.logs[d] && s.logs[d].done ? q.ses.min : 0); }
    if (any && b) s.weekDone[m] = a / b;
  }
  const ser = E.series(s, today, 42), t = ser.find(x => x.d === today); s.ser = ser; s.now = t; s.tsb = t && t.tsb;
  return s;
};

/* ---------- servidor propio (solo en Cloudflare) ---------- */
const call = async (ruta, method = 'GET', body, raw) => {
  let r; try { r = await fetch('api/' + ruta, { method, credentials: 'same-origin', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }); } catch (e) { throw Error('no hay conexión.'); }
  if (r.ok && raw) return r.arrayBuffer();
  const o = await r.json().catch(() => ({}));
  if (!r.ok) { if (o.login) login(); throw Object.assign(Error(o.error || 'error del servidor.'), { login: o.login, strava: o.strava, withings: o.withings }); }
  return o;
};
const login = msg => {
  ready = false; document.querySelector('nav').innerHTML = '<b>Plan ciclista</b>';
  main.innerHTML = `<div class="w"><form id="lf" class="sec" style="max-width:380px"><h1 style="font-size:44px;margin-bottom:16px">Plan ciclista</h1><label for="lp">Contraseña</label><input id="lp" type="password" autocomplete="current-password" autocapitalize="none" spellcheck="false" required><label class="ck" style="margin-top:12px"><input type="checkbox" id="lv"><span>Ver la contraseña</span></label><p id="le" role="alert" style="margin:10px 0">${esc(msg || '')}</p><button class="b p">Entrar</button></form></div>`;
};
const refresh = async () => { if (hold) return; const v = edits, o = await call('docs'); for (let nx = o.next; nx; ) { const q = await call('docs?desde=' + encodeURIComponent(nx)); Object.assign(o.docs, q.docs); nx = q.next; } /* por páginas */ if (hold || (ready && v !== edits)) return; cloud = { intervals: o.intervals, strava: o.strava, withings: o.withings }; const same = ready && JSON.stringify(o.docs) === JSON.stringify(D); D = o.docs; if (!ready) { ready = true; draw(); } else if (!same && !(document.activeElement && main.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) draw(); };
/* trae las salidas que falten entre dos fechas */
const bring = async (from, to, c) => {
  const seen = new Set([...pick('ride').filter(r => r.v === E.AV).map(r => r.iid), ...((D['meta-skip'] || {}).ids || [])]), l = await call(`intervals/salidas?desde=${from}&hasta=${to}`);
  c.strava += l.strava; c.found = l.salidas.length + l.strava;
  for (const x of l.salidas.filter(x => !seen.has(x.id) && !skipY(x.fecha))) {
    if (c.stop) return;
    const ftp = x.fecha < E.add(today, -42) && x.ftp >= 80 && x.ftp <= 600 ? x.ftp : 0, get = q => call('intervals/archivo/' + x.id + q, 'GET', undefined, true); // las antiguas, con el FTP que tenías entonces
    const net = e => e.login || (/conexión|respondido|clave/.test(e.message) && !/error \(4(04|22)\)/.test(e.message));
    try { let is; try { is = await addRide(await get(''), x.id, ftp); } catch (e) { if (net(e)) throw e; is = await addRide(await get('?fit'), x.id, ftp); } if (is) c.n++; }
    catch (e) { if (net(e)) throw e; c.bad++; put('meta-skip', { ids: [...((D['meta-skip'] || {}).ids || []), x.id].slice(-3000) }); }
    if (c.tick) c.tick(x.fecha);
  }
};
const pull = async quiet => {
  if (!cloud || !(cloud.intervals || cloud.strava) || pull.on || !E.ready(prof())) return; pull.on = true;
  const c = { n: 0, bad: 0, strava: 0 };
  try {
    const rs = pick('ride'), last = rs.map(r => r.date).filter(x => x && x <= today).sort().pop(), d = last ? E.add(last, -14) : '', min = E.add(today, -42), redo = rs.some(r => r.iid && r.v !== E.AV && r.date >= min); // una salida con fecha futura (reloj del GPS mal) no debe cortar la búsqueda
    const from = !last || redo || d < min || d > today ? min : d; c.from = from;
    if (cloud.intervals) await bring(from, today, c);
    if (cloud.strava && (c.strava || !cloud.intervals)) {
      if (!sv || sv === 'x' || sv.err) { try { sv = await call('strava/estado'); } catch (e) { sv = null; } }
      if (sv && sv.conectado && sv.act) { try { await bringStrava(from, today, c); c.strava = 0; } catch (e) { if (e.login) throw e; if (e.strava) sv = null; c.serr = e.message; } }
      else c.shint = sv && sv.conectado ? 'Para traerlas, en la pestaña Forma pulsa «Dar permiso a mis actividades de Strava» y deja marcado el permiso de ver tus actividades.' : 'Para traerlas, conecta Strava en la pestaña Rutas.';
    }
    if (c.n || !quiet || c.strava) toast((c.n ? c.n + (c.n === 1 ? ' salida nueva.' : ' salidas nuevas.') : `No hay salidas nuevas desde el ${fd(c.from)}.`) + (c.bad ? ` ${c.bad} no se han podido leer.` : '') + (c.strava ? ` ${c.strava} llegan a Intervals por Strava. ${c.serr ? 'Strava: ' + c.serr : c.shint || ''}` : ''));
  } catch (e) { if (!e.login) toast(e.message); } finally { pull.on = false; }
};
/* historial: de 30 en 30 días hacia atrás. Se puede parar y repetir; nunca duplica */
let hist = null;
const loadHistory = async months => {
  if (pull.on) return toast('Espera a que termine la búsqueda actual.');
  pull.on = true;
  const c = hist = { on: true, n: 0, bad: 0, strava: 0, text: 'Empezando…' }, show = () => { const e = $('hs'); if (e) e.textContent = c.text; };
  c.tick = d => { c.text = `${c.n} salidas añadidas. Voy por ${fd(d).slice(4)} de ${d.slice(0, 4)}. No cierres la app.`; show(); };
  draw(); hold = true;
  let err = '';
  try {
    let to = today, empty = 0; const end = E.add(today, -Math.round((months || 240) * 30.5));
    while (to > end && !c.stop && empty < 18) { // 18 tramos vacíos seguidos: no hay más
      let from = E.add(to, -29); if (from < end) from = end;
      await bring(from, to, c); empty = c.found ? 0 : empty + 1; if (!c.stop) c.tick(from); to = E.add(from, -1);
    }
  } catch (e) { err = e.login ? 'la sesión ha caducado.' : e.message; }
  await Promise.all(Object.values(chain));
  c.on = false; pull.on = false; hold = false;
  c.text = (err ? 'Se ha interrumpido: ' + err + ' ' : c.stop ? 'Parado. ' : 'Terminado. ') + `${c.n} ${c.n === 1 ? 'salida añadida' : 'salidas añadidas'}.` + (c.bad ? ` ${c.bad} no se han podido leer.` : '') + (c.strava ? ` ${c.strava} llegaron por Strava y hay que subirlas en .FIT.` : '') + (err || c.stop ? ' Si lo repites, sigue con las que faltan.' : '');
  if (ready) draw();
};

/* ---------- vista ---------- */
let ui = { tab: 'hoy', date: today, week: null, draft: {}, open: {} };
const opt = (o, v) => Object.entries(o).map(([k, n]) => `<option value="${k}"${k === String(v) ? ' selected' : ''}>${esc(n)}</option>`).join('');
const HT = x => Math.min(1.5, x) / 1.5 * 100;
const alpha = x => x < .56 ? .34 : x < .76 ? .5 : x < .91 ? .7 : x < 1.06 ? .88 : 1;
const svg = (steps, fill) => { const T = E.len(steps); let t = 0; return `<svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">` + E.flat(steps).map(x => { const a = t / T * 1000, b = (t += x.d) / T * 1000, p = x.e || (x.lo + x.hi) / 2, [l, r] = x.ramp ? x.ramp > 0 ? [x.lo, x.hi] : [x.hi, x.lo] : [p, p], g = b - a > 5 ? 1 : 0; return `<polygon points="${a.toFixed(1)},100 ${a.toFixed(1)},${100 - HT(l)} ${(b - g).toFixed(1)},${100 - HT(r)} ${(b - g).toFixed(1)},100" fill="${fill}" opacity="${alpha(p)}"/>`; }).join('') + '</svg>'; };
const W = (p, a) => Math.round(a * p.ftp / 5) * 5;
const stepRow = (x, p) => `<td>${esc(x.n)}</td><td class="n">${E.dur(x.d)}</td><td class="n">${x.max && x.e ? 'a tope' : W(p, x.lo) + '–' + W(p, x.hi) + ' W'}</td>`;
const steps = (a, p) => `<table><thead><tr><th>Bloque</th><th class="n">Tiempo</th><th class="n">Potencia</th></tr></thead><tbody>` + a.map(x => x.r ? `<tr><td colspan="3"><b>${x.r} veces:</b></td></tr>` + x.s.map(y => `<tr>${stepRow(y, p).replace('<td>', '<td style="padding-left:18px">')}</tr>`).join('') : `<tr>${stepRow(x, p)}</tr>`).join('') + '</tbody></table>';
const rowRide = (r, del) => `<tr><td>${fd(r.date)}${r.date.slice(0, 4) !== today.slice(0, 4) ? ' ' + r.date.slice(0, 4) : ''}<br><span class="mut">${dec(r.km, 0)} km · ${r.up} m</span></td><td class="n">${hm(Math.round(r.sec / 60))}<br><span class="mut">carga ${r.tss}</span></td><td class="n">${r.np ? r.np + ' W' : '–'}<br><span class="mut">${r.hr ? r.hr + ' ppm' : ''}</span></td><td class="n"><button class="b s" data-a="ride" data-v="${esc(r.id)}" aria-label="Analizar la salida del ${fd(r.date)}">Analizar</button></td></tr>`;
const det = (id, t, h) => `<details id="${id}"${ui.open[id] ? ' open' : ''}><summary>${t}</summary>${h}</details>`;

/* ---------- pulsera: sueño, pulso en reposo y VFC que llegan a Intervals (Amazfit Helio u otra) ---------- */
const WELL = () => (D['meta-well'] || {}).d || {};
const wellLoad = async () => {
  if (!cloud || !cloud.intervals || wellLoad.busy || (wellLoad.t && Date.now() - wellLoad.t < 18e5)) return;
  wellLoad.busy = true; wellLoad.t = Date.now();
  try {
    const old = WELL(), have = Object.keys(old).length, hasE = Object.values(old).some(v => v.e), o = await call(`intervals/bienestar?desde=${E.add(today, have && hasE ? -10 : -90)}&hasta=${today}`), d = { ...old };
    for (const x of o.dias || []) d[x.d] = { r: x.r, h: x.h, s: x.s, q: x.q, st: x.st, ...(x.e ? { e: x.e } : {}) };
    for (const k in d) if (k < E.add(today, -120)) delete d[k];
    if (JSON.stringify(d) !== JSON.stringify(old)) put('meta-well', { d });
  } catch (e) { /* sin pulsera o Intervals sin datos: no pasa nada */ }
  wellLoad.busy = false;
};
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
/* hoy comparado con los 14 días anteriores. lvl 0 bien, 1 algo justo, 2 poca recuperación */
const wellEval = () => {
  const W = WELL(), t = W[today]; if (!t) return null;
  const prev = k => Array.from({ length: 14 }, (_, i) => W[E.add(today, -1 - i)]).filter(x => x && x[k] > 0).map(x => x[k]);
  const b = { r: prev('r'), h: prev('h') }, o = { t, base: {}, why: [], warn: [], lvl: 0 };
  let strong = 0, mild = 0;
  if (t.h && b.h.length >= 5) { const m = o.base.h = mean(b.h), f = t.h / m; if (f < .85) { strong++; o.why.push('VFC baja'); } else if (f < .93) { mild++; o.why.push('VFC algo baja'); } }
  if (t.r && b.r.length >= 5) { const m = o.base.r = mean(b.r), dd = t.r - m; if (dd >= 7) { strong++; o.why.push('pulso en reposo alto'); } else if (dd >= 4) { mild++; o.why.push('pulso en reposo algo alto'); } }
  if (t.s) { if (t.s < 5) { strong++; o.why.push('has dormido menos de 5 h'); } else if (t.s < 6) { mild++; o.why.push('has dormido menos de 6 h'); } }
  o.lvl = strong || mild >= 2 ? 2 : mild ? 1 : 0;
  o.learning = b.h.length < 5 && b.r.length < 5;
  return o;
};
const wellCard = ck => {
  const w = wellEval(), any = Object.keys(WELL()).length;
  if (!any) return '';
  if (!w) return `<div class="wl"><b>Pulsera</b><p class="mut" style="margin:4px 0 0">Todavía no han llegado los datos de anoche. Abre Zepp en el móvil para que sincronice; Intervals los recoge en un rato.</p></div>`;
  const t = w.t, sg = (v, m, d) => m == null ? '' : ` <span class="mut">(media ${Math.round(m)}${d ? ', ' + (v - m >= 0 ? '+' : '−') + Math.abs(Math.round(v - m)) : ''})</span>`;
  const rows = [t.s ? `<li>Sueño: <b>${dec(t.s, 1)} h</b>${t.q ? ` <span class="mut">(puntuación ${t.q})</span>` : ''}</li>` : '', t.r ? `<li>Pulso en reposo: <b>${t.r}</b>${sg(t.r, w.base.r, 1)}</li>` : '', t.h ? `<li>VFC: <b>${t.h} ms</b>${w.base.h ? ` <span class="mut">(media ${Math.round(w.base.h)}, ${Math.round((t.h / w.base.h - 1) * 100) >= 0 ? '+' : '−'}${Math.abs(Math.round((t.h / w.base.h - 1) * 100))} %)</span>` : ''}</li>` : ''].join('');
  const st = w.lvl === 2 ? ['wa', 'Poca recuperación: ' + w.why.join(', ') + '.'] : w.lvl === 1 ? ['md', 'Recuperación justa: ' + w.why.join(', ') + '.'] : ['ok', w.learning ? 'La app está aprendiendo tus valores normales: en unos días podrá comparar.' : 'Recuperado: valores dentro de lo normal.'];
  return `<div class="wl"><b>Pulsera</b><ul>${rows}</ul>${pulsFull(today) ? det('wfull', 'Todos los datos de hoy', `<p>${esc(pulsFull(today))}</p>`) : ''}<p class="tg ${st[0]}" style="white-space:normal;display:block;margin:6px 0 0">${esc(st[1])}</p>${w.lvl ? `<label class="ck" style="margin-top:8px"><input type="checkbox" id="nw"${ck.nw ? ' checked' : ''}><span>Hoy no tener en cuenta la pulsera</span></label>` : ''}</div>`;
};
/* sesiones de gimnasio de los últimos 60 días con la pulsera de esa mañana y de la siguiente (solo lectura) */
/* todos los datos de la pulsera de un día, en una línea */
const ACT_T = { gym: 'Gimnasio', bici: 'Bici', otro: 'Otra' }, ACT_H = { mañana: 'Mañana', tarde: 'Tarde', '': 'Sin hora' };
const pulsFull = d => {
  const w = WELL()[d]; if (!w) return '';
  const e = w.e || {}, v = [w.r && `reposo ${w.r} ppm`, w.h && `VFC ${w.h} ms`, e.vfc_sdnn && `VFC SDNN ${e.vfc_sdnn} ms`, w.s && `sueño ${dec(w.s, 1)} h`, w.q && `puntuación sueño ${w.q}`, e.sueno_calidad && `calidad sueño ${e.sueno_calidad}`, e.fc_sueno && `FC media al dormir ${e.fc_sueno} ppm`, e.spo2 && `SpO₂ ${e.spo2} %`, e.resp && `respiración ${e.resp} rpm`, e.estres && `estrés ${e.estres}`, e.listo && `readiness ${e.listo}`, e.bateria && `batería ${e.bateria}`, w.st && `${w.st} pasos`].filter(Boolean);
  return v.join(' · ');
};
/* actividades extra del día (gimnasio, bici u otra), además del plan */
const actSec = dt => {
  const acts = Object.keys(D).filter(k => k.startsWith('act-' + dt + '-') && D[k]).map(k => ({ id: k, ...D[k] })).sort((a, b) => ['mañana', 'tarde', ''].indexOf(a.h || '') - ['mañana', 'tarde', ''].indexOf(b.h || ''));
  const open = ui.addact === dt;
  return `<section class="sec" id="acts"><h2>Actividades del día</h2>${acts.length ? `<ul class="acts">${acts.map(a => `<li><b>${a.h ? ACT_H[a.h] + ': ' : ''}${esc(a.n)}</b> <span class="mut">${ACT_T[a.t] || 'Otra'}${a.m ? ' · ' + hm(a.m) : ''}</span> <button class="b${a.done ? ' p' : ''}" data-a="actdone" data-v="${a.id}" aria-pressed="${!!a.done}">${a.done ? 'Hecha' : 'Marcar hecha'}</button> <button class="b s" data-a="actdel" data-v="${a.id}" aria-label="Quitar ${esc(a.n)}">Quitar</button></li>`).join('')}</ul>` : '<p>Solo el plan de hoy. Si haces algo más, añádelo aquí: otro entreno por la mañana o por la tarde.</p>'}
  <p><button class="b" data-a="addact" aria-expanded="${open}">${open ? 'Cerrar' : '+ Añadir actividad'}</button></p>
  ${open ? `<div class="gf"><div><label for="ac-t">Tipo</label><select id="ac-t">${opt(ACT_T, 'gym')}</select></div><div><label for="ac-h">Cuándo</label><select id="ac-h">${opt(ACT_H, '')}</select></div><div><label for="ac-n">Nombre</label><input id="ac-n" maxlength="80" placeholder="Fuerza de tren superior"></div><div><label for="ac-m">Minutos <small>opcional</small></label><input id="ac-m" type="number" inputmode="numeric" min="1" max="600"></div><div style="align-self:end"><button class="b p" data-a="actsave">Guardar actividad</button></div></div>` : ''}</section>`;
};
/* gimnasio de los últimos 60 días: sesiones del plan y actividades extra, hecho o no hecho, con la pulsera de esa mañana y la siguiente */
const gymForma = () => {
  const W = WELL(), f = d => W[d] ? `<span class="mut">${[W[d].h && 'VFC ' + W[d].h, W[d].r && 'reposo ' + W[d].r].filter(Boolean).join(' · ') || 'sin datos'}</span>` : '<span class="mut">sin datos</span>';
  const ses = [...Object.keys(D).filter(k => k.startsWith('gym-') && D[k] && Array.isArray(D[k].ex) && D[k].ex.length).map(k => { const g = D[k], d = k.slice(4), n = (g.done || []).filter(i => g.ex.includes(i)).length; return { d, name: 'Plan', res: `${n} de ${g.ex.length} ejercicios`, ok: n === g.ex.length }; }), ...Object.keys(D).filter(k => /^act-\d{4}-\d{2}-\d{2}-/.test(k) && D[k] && D[k].t === 'gym').map(k => ({ d: k.slice(4, 14), name: esc(D[k].n), res: D[k].done ? 'Hecha' : 'Sin marcar', ok: !!D[k].done, m: D[k].m }))].filter(x => x.d <= today && x.d >= E.add(today, -60)).sort((a, b) => b.d.localeCompare(a.d)).slice(0, 15);
  if (!ses.length) return '';
  const hechas = ses.filter(x => x.ok).length;
  return `<section class="sec"><h2>Gimnasio y recuperación</h2><p>Últimos 60 días: ${ses.length} sesiones de gimnasio, ${hechas} hechas.</p><table><thead><tr><th>Día</th><th>Sesión</th><th>Resultado</th><th>Esa mañana</th><th>Al día siguiente</th></tr></thead><tbody>${ses.map(x => `<tr><td>${fd(x.d)}</td><td>${x.name}${x.m ? ' · ' + hm(x.m) : ''}</td><td>${x.res}</td><td>${f(x.d)}</td><td>${f(E.add(x.d, 1))}</td></tr>`).join('')}</tbody></table><details style="margin-top:10px"><summary>Todos los datos de la pulsera, por día</summary>${ses.map(x => `<p><b>${fd(x.d)}</b>: ${pulsFull(x.d) || 'sin datos'}<br><span class="mut">Al día siguiente: ${pulsFull(E.add(x.d, 1)) || 'sin datos'}</span></p>`).join('')}</details></section>`;
};
/* gráfica sencilla de los últimos 30 días para Forma */
const wellChart = () => {
  const W = WELL(), days = Array.from({ length: 30 }, (_, i) => E.add(today, i - 29)), have = days.filter(d => W[d]);
  if (have.length < 2) return '';
  const line = (k, name, unit, inv) => {
    const v = days.map(d => W[d] && W[d][k] > 0 ? W[d][k] : null), n = v.filter(x => x != null); if (n.length < 2) return '';
    const lo = Math.min(...n), hi = Math.max(...n), pad = Math.max(1, (hi - lo) * .15), y0 = lo - pad, y1 = hi + pad, X = i => 8 + i * (284 / 29), Y = x => 70 - (x - y0) / (y1 - y0) * 60;
    let dp = '', pen = false; v.forEach((x, i) => { if (x == null) { pen = false; return; } dp += (pen ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(x).toFixed(1); pen = true; });
    const m = mean(n), last = n[n.length - 1];
    return `<div><p style="margin:10px 0 2px"><b>${name}</b> <span class="mut">últimos 30 días · media ${dec(m, k === 's' ? 1 : 0)} ${unit} · último ${dec(last, k === 's' ? 1 : 0)} ${unit}${inv ? ' · más bajo es mejor' : ''}</span></p><svg viewBox="0 0 300 78" class="wch" role="img" aria-label="${name}: media ${dec(m, 1)} ${unit}, último ${dec(last, 1)} ${unit}"><line x1="8" x2="292" y1="${Y(m).toFixed(1)}" y2="${Y(m).toFixed(1)}" class="wm"/><path d="${dp}" class="wp"/>${v.map((x, i) => x == null ? '' : `<circle cx="${X(i).toFixed(1)}" cy="${Y(x).toFixed(1)}" r="2.2"><title>${fd(days[i])}: ${dec(x, 1)} ${unit}</title></circle>`).join('')}</svg></div>`;
  };
  return `<section class="sec"><h2>Recuperación</h2><p class="mut">Datos de tu pulsera a través de Intervals. La línea gris es tu media.</p>${line('h', 'VFC', 'ms')}${line('r', 'Pulso en reposo', 'ppm', true)}${line('s', 'Sueño', 'h')}</section>`;
};
/* ---------- Withings: el peso se actualiza solo cada vez que te pesas ---------- */
let wi = null; // estado de la conexión: null sin preguntar, { conectado, ultimo }
const wiLoad = async force => {
  if (!cloud || !cloud.withings || wiLoad.busy || (!force && wiLoad.t && Date.now() - wiLoad.t < 18e5)) return;
  wiLoad.busy = true; wiLoad.t = Date.now();
  try {
    const l = (await call('withings/peso')).pesos || [], u = l[l.length - 1], p = prof();
    wi = { conectado: true, ultimo: u || null };
    if (u && u.t > (p.wT || 0) && u.t !== wiLoad.done) { wiLoad.done = u.t; setP({ weight: u.kg, wT: u.t }); if (p.wT) toast(`Peso actualizado desde Withings: ${dec(u.kg, 1)} kg.`); else toast(`Withings conectado. Peso: ${dec(u.kg, 1)} kg.`); }
    else if (ui.tab === 'perfil' && !$('f-weight')?.matches(':focus')) draw();
  } catch (e) { wi = { conectado: false, err: e.withings ? '' : e.message }; if (ui.tab === 'perfil') draw(); }
  wiLoad.busy = false;
};
const wiSec = () => {
  if (!cloud) return '';
  if (!cloud.withings) return det('wih', 'Conectar la báscula Withings', `<p>Para que el peso se actualice solo cada vez que te pesas, hay que activarlo una vez. Es gratis.</p><p>1. Entra en <b>developer.withings.com</b>, abre el panel de desarrollador y crea una aplicación de tipo «Public API integration». En «Callback URL» pon exactamente <code>${esc(location.origin)}/api/withings/vuelta</code>.</p><p>2. En Cloudflare, en tu worker, Configuración, Variables y secretos, añade dos secretos: <code>WITHINGS_CLIENT_ID</code> con el «Client ID» y <code>WITHINGS_CLIENT_SECRET</code> con el «Secret».</p><p>3. Recarga la app y pulsa «Conectar Withings» aquí mismo.</p>`);
  if (!wi) { setTimeout(wiLoad); return '<p class="mut">Comprobando Withings…</p>'; }
  if (!wi.conectado) return `<p><b>Báscula Withings</b></p><p>Conéctala y el peso se actualizará solo cada vez que te peses.</p><button class="b p" data-a="wicon">Conectar Withings</button>${wi.err ? `<p class="mut">${esc(wi.err)}</p>` : ''}`;
  return `<p><b>Báscula Withings</b> <span class="tg ok">Conectada</span></p><p>${wi.ultimo ? `Última pesada: <b>${dec(wi.ultimo.kg, 1)} kg</b>, ${fd(new Date(wi.ultimo.t * 1000).toISOString().slice(0, 10)).toLowerCase()}. ` : 'Todavía no hay pesadas en los últimos 4 meses. '}El peso de tu perfil se actualiza solo cuando te pesas.</p><p><button class="b s" data-a="wiupd">Comprobar ahora</button> <button class="b s" data-a="wioff">Desconectar</button></p>`;
};
/* ---------- seguimiento en directo (Traccar Client en el móvil → servidor → enlace público) ---------- */
let lv = null; // estado del servidor
const lvLoad = async force => {
  if (!cloud || lvLoad.busy || (!force && lvLoad.t && Date.now() - lvLoad.t < 3e4)) return;
  lvLoad.busy = true; lvLoad.t = Date.now();
  try { lv = await call('vivo/estado'); } catch (e) { lv = { err: e.message }; }
  lvLoad.busy = false;
  const f = document.activeElement; if ((ui.tab === 'hoy' || ui.tab === 'perfil') && !(f && main.contains(f) && /INPUT|TEXTAREA|SELECT/.test(f.tagName))) draw();
};
const lvShare = async () => {
  const s = lv && lv.s; if (!s) return;
  const txt = `${prof().name || 'Estoy'} en bici: sígueme en directo`;
  if (navigator.share) { try { await navigator.share({ title: 'Seguimiento en directo', text: txt, url: s.link }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(s.link); toast('Enlace copiado. Pégalo en WhatsApp o en un correo.'); } catch (e) { prompt('Copia este enlace:', s.link); }
};
const lvSec = () => {
  if (!cloud) return '';
  if (!lv) { setTimeout(lvLoad); return ''; }
  if (lv.err) return `<section class="sec"><h2>Seguimiento en directo</h2><p class="mut">${esc(lv.err)}</p></section>`;
  const s = lv.s, open = s && s.st !== 'fin', routes = pick('route').sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const sel = `<label for="lvr">Ruta que vas a seguir <small>opcional: así ven lo que te queda</small></label><select id="lvr"><option value="">Sin ruta</option>${routes.map(r => `<option value="${esc(r.id.slice(6))}"${s && open && s.route === r.id.slice(6) ? ' selected' : ''}>${esc(r.name)} · ${dec(r.km || 0, 0)} km</option>`).join('')}</select>`;
  const mails = (prof().liveMails || []).length;
  if (!open) return `<section class="sec" id="vivo"><h2>Seguimiento en directo</h2><p>Comparte tu posición mientras ruedas. ${lv.correo && mails ? `Al empezar a moverte se avisa por correo a ${mails === 1 ? 'tu contacto' : 'tus ' + mails + ' contactos'}.` : 'Configúralo en Perfil.'}</p><div style="max-width:420px">${sel}</div><p style="margin-top:12px"><button class="b p" data-a="lvgo">Empezar seguimiento</button></p><p class="mut">Ten Traccar Client enviando en el móvil.</p></section>`;
  const last = s.last ? Math.round((Date.now() - s.last) / 1000) : null, rn = s.route && D['route-' + s.route] ? D['route-' + s.route].name : '';
  const state = s.st === 'esperando' ? (s.n ? 'Recibiendo tu posición. Cuando empieces a moverte se avisa a tus contactos.' : 'Esperando la primera posición de Traccar Client…') : `En directo${last != null ? ` · última posición hace ${last < 90 ? last + ' s' : Math.round(last / 60) + ' min'}` : ''}.${s.mail === 'ok' ? ' Correo enviado.' : s.mail && s.mail !== 'sin' ? ' El correo no se pudo enviar (' + esc(s.mail) + ').' : ''}`;
  return `<section class="sec" id="vivo"><h2>Seguimiento en directo <span class="tg ok">${s.st === 'activo' ? 'En directo' : 'Preparado'}</span></h2><p>${state}</p>${rn ? `<p>Ruta: <b>${esc(rn)}</b></p>` : ''}<div style="max-width:420px">${sel}</div><div class="row" style="margin-top:12px"><button class="b p" data-a="lvshare">Enviar enlace</button><a class="b s" href="${esc(s.link)}" target="_blank" rel="noopener">Ver la página</a><button class="b s" data-a="lvend">Terminar seguimiento</button></div><p class="mut">Se cierra solo si pasas una hora parado. El enlace caduca 3 horas después.</p></section>`;
};
const lvSetup = () => {
  if (!cloud) return '';
  if (!lv) { setTimeout(lvLoad); return ''; }
  if (lv.err) return '';
  const p = prof();
  return `<section class="sec"><h2>Seguimiento en directo</h2>
  <p><b>1. En el móvil.</b> Instala <b>Traccar Client</b> (gratis, de Google Play). En sus ajustes pon:</p>
  <table><tbody><tr><td>Dirección del servidor</td><td><code style="word-break:break-all">${esc(lv.url)}</code></td></tr><tr><td>Identificador del dispositivo</td><td><code>${esc(lv.key)}</code></td></tr><tr><td>Frecuencia</td><td>30 segundos</td></tr><tr><td>Precisión</td><td>Alta</td></tr></tbody></table>
  <p class="mut">Puedes dejarlo enviando siempre: solo se publica algo mientras tienes un seguimiento empezado. En Android, quita a Traccar Client el ahorro de batería para que no se pare con la pantalla apagada.</p>
  <p><button class="b s" data-a="lvcopy">Copiar la dirección</button> <button class="b s" data-a="lvkey">Cambiar el identificador</button></p>
  <p style="margin-top:14px"><b>2. A quién avisar por correo</b> al empezar a moverte:</p><div style="max-width:520px"><label for="lvm">Correos <small>separados por comas</small></label><input id="lvm" type="text" inputmode="email" autocomplete="off" value="${esc((p.liveMails || []).join(', '))}" placeholder="marta@ejemplo.com, javi@ejemplo.com"></div>
  ${lv.correo ? `<p class="mut">Correo activado. <button class="b s" data-a="lvtest" style="min-height:32px;padding:2px 10px">Enviar un correo de prueba</button></p>` : det('lvmh', 'Activar el envío de correos (una vez, gratis)', `<p>1. Crea una cuenta gratuita en <b>brevo.com</b> (300 correos al día). En Remitentes, añade y verifica tu correo, el que quieres que aparezca como remitente.</p><p>2. En Brevo, SMTP y API, crea una clave de API.</p><p>3. En Cloudflare, en tu worker, añade dos secretos: <code>BREVO_API_KEY</code> con la clave y <code>MAIL_FROM</code> con tu correo verificado.</p><p>4. Recarga la app. Mientras tanto puedes usar el botón «Enviar enlace».</p><p class="mut">Algunos correos pueden llegar a la carpeta de spam la primera vez: que lo marquen como «no es spam».</p>`)}
  </section>`;
};
const V = {};
V.hoy = s => {
  const p = s.p, dt = ui.date, q = E.day(s, dt), ses = q.ses, log = s.logs[dt], ck = s.checks[dt] || {}, rides = s.rides.filter(r => r.date === dt), ph = E.PHASE[q.ph.key];
  const rel = { '-1': 'Ayer', 0: 'Hoy', 1: 'Mañana' }[E.diff(dt, today)], mon = E.monday(dt), has = ses.steps.length > 0;
  const seg = (k, t, a, z) => `<div role="group" aria-label="${t}"><div class="row" style="justify-content:space-between"><b>${t}</b><span class="mut">1 ${a} · 5 ${z}</span></div><div class="seg">${[1, 2, 3, 4, 5].map(i => `<button id="${k}${i}" data-a="ck" data-k="${k}" data-v="${i}" aria-pressed="${ck[k] === i}">${i}</button>`).join('')}</div></div>`;
  return `<section class="hero"><div class="w"><div class="row day"><button class="b" data-a="go" data-v="${E.add(dt, -1)}" aria-label="Día anterior">←</button><span>${rel ? rel + ', ' : ''}${fd(dt, 1).toLowerCase()}<br><small>${ph[0]}</small></span><button class="b" data-a="go" data-v="${E.add(dt, 1)}" aria-label="Día siguiente">→</button></div>
  <h1>${esc(ses.title)}</h1><p>${esc(q.stop ? 'Sesión suspendida por los síntomas que has marcado.' : ses.why)}</p>
  ${wxHoy(dt)}
  ${ses.min ? `<div class="k"><div><span class="big">${hm(ses.min)}</span>duración</div><div><span class="big">${ses.tss}</span>carga (TSS)</div>${has ? `<div><span class="big">${Math.round(ses.if * p.ftp)} W</span>potencia normalizada</div>` : ''}${q.gym ? `<div><span class="big">${q.gym === 'core' ? 'Core' : 'Gimnasio'}</span>además de la bici</div>` : ''}</div>` : ''}
  <div class="row">${log ? `<b>${log.done ? 'Hecha' : 'No hecha'}${log.rpe ? ', esfuerzo ' + log.rpe + ' de 10' : ''}</b><button class="b" data-a="unlog">Deshacer</button>` : dt <= today && (ses.min || q.gym) ? `<button class="b p" data-a="done">La he hecho</button><button class="b" data-a="skip">No la hice</button>` : ''}${has ? `<button class="b" data-a="jump" data-v="gps">${q.ind ? 'Llevar al rodillo' : 'Llevar al GPS'}</button><button class="b" data-a="ind" aria-pressed="${q.ind}">${q.ind ? 'Volver a carretera' : 'Hacer en rodillo'}</button>` : ''}<button class="b" data-a="jump" data-v="cambiar">Cambiar</button></div></div>
  ${has ? `<div class="prof" role="img" aria-label="Perfil de potencia de la sesión"><i style="bottom:${HT(1)}%">FTP ${p.ftp} W</i>${svg(ses.steps, '#fff')}</div><div class="tm"><span>0</span><span>${hm(Math.round(ses.min / 2))}</span><span>${hm(ses.min)}</span></div>` : '<div style="height:20px"></div>'}</section>
  <div class="w"><div class="sec g2"><div>
  ${q.stop ? '<div class="note"><p><b>Hoy no entrenes.</b> Dolor que baja por la pierna, hormigueo o pérdida de fuerza son motivo para consultar con tu médico antes de volver.</p></div>' : ''}
  ${q.msg.length ? `<div class="note">${q.msg.map(m => `<p>${esc(m)}</p>`).join('')}</div>` : ''}
  ${wxWarn(dt, q, has)}
  ${has ? `<h2>${q.ind ? 'La sesión, en rodillo' : 'La sesión'}</h2>${q.ind ? `<p>${q.road ? `Acortada de ${hm(q.road)} a ${hm(ses.min)}, porque en rodillo casi no dejas de pedalear. ` : 'Dura lo mismo que en carretera. '}${E.flat(ses.steps).some(x => x.max) ? '<b>Quita el modo ERG</b> en los tramos a tope.' : 'Puedes usar el modo ERG.'} Ventilador, agua y levántate del sillín cada 10 o 15 minutos.</p>` : ''}${steps(ses.steps, p)}${q.ind ? '' : '<p class="mut" style="margin-top:10px">En BTT manda el esfuerzo: usa los vatios como guía y respeta los tiempos.</p>'}` : `<h2>${q.race ? 'La carrera' : ses.kind === 'solo' ? 'Hoy, gimnasio' : 'Descanso'}</h2><p>${q.race ?esc(RT[q.race.type]) + ', prioridad ' + q.race.pri + '.' + (q.race.km ? ' ' + esc(q.race.km) + ' km.' : '') + (q.race.up ? ' ' + esc(q.race.up) + ' m de desnivel.' : '') : 'Paseo corto o movilidad suave si te apetece.'}</p>`}
  ${rides.length ? `<h3 style="margin-top:18px">Lo que hiciste</h3><table>${rides.map(r => rowRide(r)).join('')}</table>` : ''}
  </div><div${dt === today ? ' class="first"' : ''}>${dt === today ? `<h2>¿Cómo estás hoy?</h2>${wellCard(ck)}${seg('sleep', 'Sueño', 'fatal', 'muy bien')}${seg('legs', 'Piernas', 'pesadas', 'frescas')}${seg('mood', 'Ánimo', 'bajo', 'alto')}
  ${p.back ? `<label for="pain">Dolor de espalda o glúteo: <output id="pv">${ck.pain || 0}</output> de 10</label><input type="range" id="pain" min="0" max="10" value="${ck.pain || 0}">
  <label class="ck"><input type="checkbox" id="flag"${ck.flag ? ' checked' : ''}><span>Me baja por la pierna, tengo hormigueo o he perdido fuerza</span></label><p class="mut" style="margin-top:10px">Si pierdes sensibilidad en la zona genital o el control de la orina, ve a urgencias.</p>` : ''}<p class="mut">El plan de hoy se ajusta al momento.</p>` : `<h2>${esc(ph[0])}</h2><p>${esc(ph[1])}</p>`}
  ${log ? `<h3>Tus notas</h3><label for="rpe">Esfuerzo percibido</label><select id="rpe">${opt(Object.fromEntries([['', 'Sin indicar'], ...Array.from({ length: 10 }, (_, i) => [i + 1, (i + 1) + (i === 0 ? ', muy suave' : i === 9 ? ', máximo' : '')])].map(([a, b]) => [' ' + a, b])), ' ' + (log.rpe || ''))}</select><label for="lnote" style="margin-top:10px">Nota</label><textarea id="lnote" rows="2" maxlength="600">${esc(log.note)}</textarea>` : ''}</div></div>
  ${gymSec(s, q, dt)}
  ${actSec(dt)}
  ${dt === today ? lvSec() : ''}
  ${has ? `<section class="sec" id="gps"><h2>Llevar al GPS o al rodillo</h2><div class="g2"><div${q.ind ? ' style="order:1"' : ''}><h3>Edge 1030 y BiNavi, por Intervals</h3><p>Copia el texto y pégalo en la descripción de un entrenamiento de bici nuevo en el calendario de Intervals, el ${fd(dt, 1).toLowerCase()}.</p><pre id="itext">${esc(E.text(ses))}</pre><button class="b p" data-a="copy">Copiar sesión</button></div><div><h3>Archivos para MyWhoosh y otros</h3><p>Un .zip con la sesión en .ZWO y en .FIT. El .FIT lleva los vatios ya calculados con tu FTP.</p><button class="b p" data-a="zip">Descargar .zip</button><p class="mut" style="margin-top:14px">Para el 1030 por cable, copia el .FIT en la carpeta Garmin/NewFiles. El BiNavi no admite cargar el archivo suelto.</p></div></div></section>` : ''}
  <section class="sec" id="cambiar"><h2>Cambiar este día</h2><div class="g2"><div><label for="mv">Intercambiar con otro día de la semana</label><div class="row" style="flex-wrap:nowrap;margin-top:6px"><select id="mv">${Array.from({ length: 7 }, (_, i) => E.add(mon, i)).filter(d => d !== dt).map(d => { const x = E.day(s, d, false); return `<option value="${d}">${fd(d)}: ${esc(x.ses.title)}</option>`; }).join('')}</select><button class="b" data-a="swap">Cambiar</button></div></div>
  <div><label for="kd">Poner otra sesión</label><div class="row" style="flex-wrap:nowrap;margin-top:6px"><select id="kd">${opt(Object.fromEntries(Object.entries(E.K).map(([k, v]) => [k, v.t])), ses.kind)}</select><select id="km" aria-label="Duración" style="max-width:110px">${opt(Object.fromEntries([30, 45, 60, 75, 90, 120, 150, 180, 210, 240].map(m => [m, hm(m)])), 90)}</select><button class="b" data-a="setk">Poner</button></div></div></div><p style="margin-top:14px"><button class="b s" data-a="solo">Este día, solo gimnasio</button></p>${s.ov[dt] ? '<p style="margin-top:14px"><button class="b s" data-a="reset">Volver al plan original</button></p>' : ''}</section></div>`;
};
V.plan = s => {
  const p = s.p, w0 = E.monday(p.planStart), mon = ui.week || E.monday(ui.date), wk = E.week(s, mon), min = wk.reduce((a, x) => a + x.ses.min, 0), tss = wk.reduce((a, x) => a + x.ses.tss, 0), ph = E.PHASE[wk[0].ph.key];
  let first = E.monday(today) < w0 ? E.add(w0, -7) : E.monday(today); if (E.diff(mon, first) < 0 || E.diff(mon, first) > 77) first = mon;
  const sea = Array.from({ length: 12 }, (_, i) => { const m = E.add(first, i * 7), x = E.week(s, m); return { m, h: x.reduce((a, y) => a + y.ses.min, 0) / 60, r: x.some(y => y.race) }; }), mx = Math.max(...sea.map(x => x.h), 1);
  const hard = wk.filter((x, i) => i && x.ses.hard && wk[i - 1].ses.hard);
  return `<div class="w"><section class="sec"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><button class="b" data-a="wk" data-v="${E.add(mon, -7)}" aria-label="Semana anterior">←</button><h1 style="font-size:clamp(28px,5vw,44px);text-align:center">${ph[0]}</h1><button class="b" data-a="wk" data-v="${E.add(mon, 7)}" aria-label="Semana siguiente">→</button></div>
  <p style="text-align:center;margin:8px auto 16px">${fd(mon)} a ${fd(E.add(mon, 6))}. ${ph[1]}<br><b>${hm(min)} de bici, carga ${tss}</b>${(() => { const g = goals().week; if (!g) return ''; const k = s.rides.filter(r => r.date >= mon && r.date <= E.add(mon, 6)).reduce((a, r) => a + (r.km || 0), 0); return `<br>Hechos ${dec(k, 0)} de ${g} km de tu objetivo semanal`; })()}${cloud && wk.some(x => wxDay(x.date)) ? `<br><span class="mut">Tiempo en ${esc(wxLoc().n)}: cámbialo en Hoy</span>` : ''}</p>
  ${hard.length ? `<div class="note"><p>Tienes sesiones duras en días seguidos (${hard.map(x => fd(x.date)).join(', ')}). Mejor deja un día suave entre ellas.</p></div>` : ''}
  ${wk.map(x => { const l = s.logs[x.date], r = s.rides.some(y => y.date === x.date); return `<button class="d${x.date === today ? ' now' : ''}" data-a="open" data-v="${x.date}"><span class="big">${fd(x.date).replace(' ', '<br>')}</span><span class="sv" style="color:var(--c1)">${x.ses.steps.length ? svg(x.ses.steps, 'currentColor') : ''}</span><span class="x"><b>${esc(x.ses.title)}</b>${x.race ? ' · prioridad ' + x.race.pri : ''}${x.gym || (D['gym-' + x.date] && (D['gym-' + x.date].ex || []).length) ? `<br><span class="mut">${x.gym === 'core' && !D['gym-' + x.date] ? 'Más core' : 'Más gimnasio'}</span>` : ''}${x.ind ? '<br><span class="mut">En rodillo</span>' : ''}${x.moved ? '<br><span class="mut">Cambiada por ti</span>' : ''}</span><span class="n">${wxPlan(x.date)}${x.ses.min ? hm(x.ses.min) : ''}<br><span class="mut">${r || l && l.done ? 'Hecha' : l ? 'No hecha' : ''}</span></span></button>`; }).join('')}
  <div class="row" style="margin-top:16px">${cloud && cloud.intervals ? '<button class="b p" data-a="send">Enviar a Intervals</button>' : '<button class="b p" data-a="jsonw">Semana para Intervals</button>'}<button class="b" data-a="zipw">Archivos .ZWO y .FIT (.zip)</button><button class="b s" data-a="wk" data-v="">Volver a la semana actual</button></div></section>
  <section class="sec"><h2>Próximas 12 semanas</h2><div class="scroll"><div class="sea">${sea.map(x => `<button data-a="wk" data-v="${x.m}" aria-pressed="${x.m === mon}" aria-label="Semana del ${fd(x.m)}, ${dec(x.h)} horas">${x.r ? '<b>Carrera</b>' : ''}<span>${dec(x.h, 0)} h</span><i style="height:${x.h / mx * 62}%"></i><span>${fd(x.m).slice(4)}</span></button>`).join('')}</div></div></section></div>`;
};
V.forma = s => {
  const p = s.p, n = s.now, from = E.add(today, -42), rs = [...s.rides].sort((a, b) => b.start - a.start), rec = rs.filter(r => r.date >= from), bst = k => Math.max(0, ...rec.map(r => r[k] || 0)), b5 = bst('b300'), b20 = bst('b1200'), top = k => rs.reduce((a, r) => (r[k] || 0) > (a[k] || 0) ? r : a, {}), my = r => fd(r.date).slice(4) + ' ' + r.date.slice(0, 4);
  const tsb = Math.round(n.c1) - Math.round(n.a1), est = tsb < -25 ? 'Muy cargado: cuida el descanso' : tsb < -8 ? 'Asimilando trabajo' : tsb < 8 ? 'Equilibrado' : 'Fresco, listo para rendir';
  const sg = rs.filter(r => r.sw).slice(0, 8).reverse(), fe = E.ftpEst(rs, p, today);
  return `<div class="w"><section class="sec"><h1 style="font-size:clamp(34px,6vw,52px)">${est}</h1><div class="k" style="margin:14px 0"><div><span class="big">${Math.round(n.c1)}</span>forma</div><div><span class="big">${Math.round(n.a1)}</span>fatiga</div><div><span class="big">${tsb > 0 ? '+' : ''}${tsb}</span>frescura</div><div><span class="big">${dec(p.ftp / p.weight, 2)}</span>W/kg</div></div>
  <p class="lg mut"><span><i style="background:var(--c1)"></i>Forma</span><span><i style="background:var(--c2)"></i>Fatiga</span><span>A la derecha de «hoy», lo que pasaría si cumples el plan</span></p><div class="ch" id="ch"><svg id="cv" role="img" aria-label="Evolución de forma y fatiga"></svg><div class="tip" id="tip" hidden></div></div>
  ${rs.length < 10 ? `<p class="mut">El punto de partida es una estimación con las ${p.prevHours} horas semanales que hacías. Con 4 a 6 semanas de salidas importadas será fiable.</p>` : ''}
  ${det('dtab', 'Ver los datos por semana', `<table><thead><tr><th>Semana</th><th class="n">Forma</th><th class="n">Fatiga</th><th class="n">Frescura</th></tr></thead><tbody>${s.ser.filter(x => E.dow(x.d) === 0).map(x => `<tr><td>${fd(x.d)}${x.d > today ? ' (previsto)' : ''}</td><td class="n">${Math.round(x.ctl)}</td><td class="n">${Math.round(x.atl)}</td><td class="n">${Math.round(x.tsb)}</td></tr>`).join('')}</tbody></table>`)}</section>
  ${wellChart()}
  ${gymForma()}
  <section class="sec"><div class="g2"><div><h2>Añadir salidas</h2>${cloud && cloud.intervals ? '<p>Tus salidas de Intervals entran solas al abrir la app.</p>' + stravaLine() + '<p><button class="b p" data-a="pull">Buscar ahora</button></p>' + `<label for="hm">Traer mi historial</label><div class="row" style="flex-wrap:nowrap;margin:6px 0 8px"><select id="hm">${opt({ 3: 'Últimos 3 meses', 6: 'Últimos 6 meses', 12: 'Último año', 24: 'Últimos 2 años', 0: 'Todo' }, ui.hm == null ? 12 : ui.hm)}</select>${hist && hist.on ? '<button class="b" data-a="hstop">Parar</button>' : '<button class="b" data-a="hist">Traer</button>'}</div><p class="mut" id="hs" role="status">${esc(hist ? hist.text : 'El último año puede tardar unos minutos.')}</p>` : ''}<p>Sube los .FIT del BiNavi, el 1030 o MyWhoosh. Puedes elegir varios a la vez. También vale .FIT.GZ.</p><div class="row"><label class="b p" for="ff" style="display:inline-flex;align-items:center;cursor:pointer">Elegir archivos</label><input type="file" id="ff" multiple accept=".fit,.gpx,.tcx,.gz,.csv" style="position:absolute;width:1px;height:1px;min-height:0;padding:0;opacity:0"><label class="b" for="fd" style="display:inline-flex;align-items:center;cursor:pointer">Elegir carpeta</label><input type="file" id="fd" webkitdirectory multiple style="position:absolute;width:1px;height:1px;min-height:0;padding:0;opacity:0">${imp && imp.on ? '<button class="b s" data-a="istop">Parar</button>' : ''}</div><p id="fs" role="status" style="margin-top:10px">${imp ? esc(imp.text) : '<span class="mut">.FIT, .GPX o .TCX, también comprimidos en .gz.</span>'}</p>${det('stv', 'Traer todo tu historial de Strava', '<p>1. En strava.com: Ajustes, Mi cuenta, «Descarga o elimina tu cuenta», y pide el archivo. Llega un enlace por correo.</p><p>2. En el ordenador, descomprime el .zip.</p><p>3. Aquí, pulsa <b>Elegir carpeta</b> y elige la carpeta descomprimida entera. La app usa <code>activities.csv</code> para quedarse solo con las salidas en bici y ponerles su nombre.</p><p class="mut">Miles de actividades pueden tardar un buen rato: deja la app abierta. Se puede parar y repetir; nunca duplica salidas. Las que ya estaban por Intervals se respetan.</p>')}</div>
  <div><h2>Tu objetivo, en números</h2>${fe ? `<p style="margin-bottom:4px"><span class="big" style="font-size:44px">${fe.ftp} W</span> de FTP estimado, ${dec(fe.ftp / p.weight, 2)} W/kg</p><p>Entre ${fe.low} y ${fe.top} W, confianza <b>${fe.conf}</b>. Sale de tus mejores 20 minutos${fe.old ? ' de los últimos 3 meses' : ''}: ${fe.b1200} W${fe.h ? ` a ${fe.h} ppm` : ''}, el ${fd(fe.date)}. ${fe.conf === 'alta' ? 'Por el pulso, fue un esfuerzo casi a tope.' : fe.h ? 'Por el pulso, no ibas a tope: el margen es mayor.' : 'Sin pulso no se sabe si ibas a tope.'}</p>${fe.ftp < p.ftp - 2 && fe.conf !== 'alta' ? `<p>El plan usa ${p.ftp} W. La estimación sale más baja, probablemente porque no ha habido un esfuerzo a tope, así que no lo cambies todavía: espera al test.</p>` : Math.abs(fe.ftp - p.ftp) > 2 ? `<p>Ahora el plan usa ${p.ftp} W.${fe.conf === 'baja' ? ' Con esta confianza, mejor espera al test.' : ''}</p><p><button class="b" data-a="ftp" data-v="${fe.ftp}" data-k="${fe.conf}">Usar ${fe.ftp} W</button></p>` : '<p>Coincide con el que usa el plan.</p>'}` : '<p>Para estimar tu FTP hace falta una salida reciente con potenciómetro y 20 minutos seguidos exigentes.</p>'}<table><thead><tr><th>Mejor de 6 semanas</th><th class="n">Vatios</th><th class="n">W/kg</th></tr></thead><tbody><tr><td>5 minutos</td><td class="n">${b5 || '–'}</td><td class="n">${b5 ? dec(b5 / p.weight, 2) : '–'}</td></tr><tr><td>20 minutos</td><td class="n">${b20 || '–'}</td><td class="n">${b20 ? dec(b20 / p.weight, 2) : '–'}</td></tr></tbody></table>${top('b1200').b1200 ? `<p class="mut" style="margin-top:10px">Lo mejor de todo lo guardado: ${top('b300').b300} W en 5 minutos (${my(top('b300'))}) y ${top('b1200').b1200} W en 20 (${my(top('b1200'))}).</p>` : ''}</div></div></section>
  <section class="sec"><h2>Cuánto aguantas tras los arreones</h2>${sg.length ? `<p>Potencia media en los dos minutos y medio después de cada arreón. La segunda cifra compara la última mitad de arreones con la primera: cerca de 100 % es que no te hundes.</p><table><thead><tr><th>Salida</th><th class="n">Arreones</th><th class="n">Después</th><th class="n">Aguante</th></tr></thead><tbody>${sg.map(r => `<tr><td>${fd(r.date)}</td><td class="n">${r.sn}</td><td class="n">${r.sw} W</td><td class="n">${r.sk} %</td></tr>`).join('')}</tbody></table>` : '<p>Aparecerá cuando importes una salida con al menos 4 arreones. La sesión «Aguantar tras el arreón» es la mejor para compararte, porque siempre es igual.</p>'}</section>
  <section class="sec g2"><div><h2>Apuntar un test</h2><p>FTP estimado: 95 % de los 20 minutos, hechos después de los 5 a tope.</p><div class="gf"><div><label for="t5">5 min <small>vatios</small></label><input id="t5" type="number" inputmode="numeric" min="80" max="700"></div><div><label for="t20">20 min <small>vatios</small></label><input id="t20" type="number" inputmode="numeric" min="80" max="600"></div></div><p style="margin-top:12px"><button class="b" data-a="test">Guardar y actualizar zonas</button></p>${pick('test').length ? `<table><tbody>${pick('test').sort((a, b) => b.date < a.date ? -1 : 1).map(t => `<tr><td>${fd(t.date)}</td><td class="n">${t.b5 ? t.b5 + ' W en 5 min' : ''}</td><td class="n">FTP ${t.ftp} W</td></tr>`).join('')}</tbody></table>` : ''}</div>
  <div><h2>Salidas</h2>${rs.length ? `<table><tbody>${rs.slice(0, ui.all ? 999 : 10).map(r => rowRide(r, 1)).join('')}</tbody></table>${rs.length > 10 && !ui.all ? '<button class="b s" data-a="all" style="margin-top:10px">Ver todas</button>' : ''}` : '<p>Todavía no hay ninguna. Empieza por las de las últimas semanas.</p>'}</div></section></div>`;
};
/* ---------- tus datos: borrar años ---------- */
const dataSec = s => {
  const by = {}; s.rides.forEach(r => { const y = r.date.slice(0, 4); (by[y] = by[y] || { n: 0, km: 0 }); by[y].n++; by[y].km += r.km || 0; });
  const ys = Object.keys(by).sort(), sk = s.p.skipYears || [], sel = ui.delY || [];
  return `<section class="sec"><h2>Tus datos</h2>${ys.length ? `<p>Marca los años que quieras borrar. Se borran sus salidas con sus mapas y análisis. El plan, las rutas y las carreras no se tocan.</p>
  <div class="scroll"><table><thead><tr><th>Año</th><th class="n">Salidas</th><th class="n">Km</th><th class="n">Borrar</th></tr></thead><tbody>${ys.map(y => `<tr><td>${y}</td><td class="n">${by[y].n}</td><td class="n">${Math.round(by[y].km).toLocaleString('es-ES')}</td><td class="n"><input type="checkbox" class="dy" id="dy${y}" value="${y}"${sel.includes(y) ? ' checked' : ''} aria-label="Borrar ${y}" style="width:24px;height:24px;accent-color:var(--c1)"></td></tr>`).join('')}</tbody></table></div>
  <div class="row" style="margin-top:12px"><button class="b s" data-a="dyold">Marcar todo hasta…</button><select id="dyto" aria-label="Último año que se marca" style="max-width:120px">${ys.map(y => `<option${y === ys[0] ? ' selected' : ''}>${y}</option>`).join('')}</select></div>
  <label class="ck" style="margin-top:14px"><input type="checkbox" id="dyskip" checked><span>No volver a importar salidas de esos años, ni desde Intervals ni desde Strava</span></label>
  <p style="margin-top:14px"><button class="b" data-a="dydel"${sel.length ? '' : ' disabled'}>${sel.length ? `Borrar ${sel.map(y => by[y] ? by[y].n : 0).reduce((a, b) => a + b, 0).toLocaleString('es-ES')} salidas de ${sel.join(', ')}` : 'Borrar los años marcados'}</button></p>
  <p class="mut">No se puede deshacer. Si quieres conservarlas en algún sitio, descarga antes una copia de seguridad.</p>${del ? `<p role="status"><b>${esc(del)}</b></p>` : ''}` : '<p>Todavía no hay salidas guardadas.</p>'}
  ${sk.length ? `<p style="margin-top:10px">No se importan salidas de: ${sk.join(', ')}. <button class="b s" data-a="dyunskip">Volver a permitirlas</button></p>` : ''}</section>`;
};
let del = '';
const delYears = async (years, skip) => {
  const ids = Object.keys(D).filter(k => k.startsWith('ride-') && years.includes(D[k].date.slice(0, 4))), all = [...ids, ...ids.map(k => 'trk-' + k.slice(5))];
  hold = true; del = 'Borrando…'; let done = 0;
  try {
    if (cloud) for (let i = 0; i < all.length; i += 400) { await call('docs/borrar', 'POST', { ids: all.slice(i, i + 400) }); done = i + 400; del = `Borrando… ${Math.min(done, all.length) / 2 | 0} de ${ids.length}`; const e = document.querySelector('[role=status] b'); if (e) e.textContent = del; }
    ids.forEach(k => { delete D[k]; delete trks[k.slice(5)]; }); all.forEach(k => delete D[k]); edits++;
    if (localOnly) try { localStorage.setItem(LS, JSON.stringify(D)); } catch (e) { /* sin espacio */ }
    del = `Borradas ${ids.length.toLocaleString('es-ES')} salidas de ${years.join(', ')}.`;
  } catch (e) { del = 'Se ha interrumpido: ' + e.message + ' Vuelve a pulsar para terminar.'; }
  hold = false; ui.delY = [];
  if (skip) setP({ skipYears: [...new Set([...(prof().skipYears || []), ...years])].sort() }); else draw();
};
const skipY = d => (prof().skipYears || []).includes(String(d).slice(0, 4));

/* ---------- resumen anual ---------- */
const goals = () => ({ week: 0, years: {}, ...(D['meta-goals'] || {}) });
const MES = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const doy = d => E.diff(d, d.slice(0, 4) + '-01-01');
/* forma (CTL a 42 días) de todo el historial: máximo de cada año */
const ctlPeaks = rides => {
  const t = {}; rides.forEach(r => t[r.date] = (t[r.date] || 0) + (r.tss || 0)); const ds = Object.keys(t).sort(), out = {};
  if (!ds.length) return out; let c = 0;
  for (let d = ds[0]; d <= today; d = E.add(d, 1)) { c += ((t[d] || 0) - c) / 42; const y = d.slice(0, 4); if (!out[y] || c > out[y].v) out[y] = { v: c, d }; }
  return out;
};
const yearAgg = (rides, y, cut) => {
  const r = rides.filter(x => x.date.startsWith(y) && (!cut || x.date.slice(5) <= cut)), S0 = k => r.reduce((a, x) => a + (x[k] || 0), 0), mx = k => r.reduce((a, x) => (x[k] || 0) > (a ? a[k] || 0 : 0) ? x : a, null);
  const tests = pick('test').filter(t => t.date.startsWith(y) && (!cut || t.date.slice(5) <= cut)), b20 = mx('b1200'), b60 = mx('b3600');
  const fe = Math.max(b20 ? Math.round(b20.b1200 * .95) : 0, b60 ? b60.b3600 : 0, ...tests.map(t => t.ftp || 0));
  const cl = r.flatMap(x => (x.climbs || []).filter(c => c.t >= 180).map(c => ({ ...c, date: x.date })));
  const vam = cl.reduce((a, c) => c.vam > (a ? a.vam : 0) ? c : a, null);
  const months = MES.map((_, i) => r.filter(x => +x.date.slice(5, 7) === i + 1).reduce((a, x) => a + (x.km || 0), 0));
  return { y, n: r.length, km: S0('km'), h: S0('sec') / 3600, up: S0('up'), tss: S0('tss'), kj: S0('kj'), months, fe: fe || null, best: Object.fromEntries(['b15', 'b60', 'b300', 'b1200', 'b3600'].map(k => [k, mx(k)])), climbs: cl.length, vam, longest: mx('km') };
};
const cumKm = (rides, y, stop) => { const a = new Array(366).fill(0); rides.filter(x => x.date.startsWith(y)).forEach(x => { const i = doy(x.date); if (i >= 0 && i < 366) a[i] += x.km || 0; }); let c = 0; const n = stop != null ? stop + 1 : 366; return a.slice(0, n).map(v => c += v); };
const pct = (a, b) => b ? Math.round((a - b) / b * 100) : null;
const delta = (a, b, inv) => { const p = pct(a, b); if (p == null || !isFinite(p)) return '<span class="mut">–</span>'; const good = inv ? p < 0 : p > 0; return `<span class="${p === 0 ? 'mut' : good ? 'up' : 'dn'}">${p > 0 ? '+' : ''}${p} %</span>`; };
V.ano = s => {
  const p = s.p, rs = s.rides, years = [...new Set([...rs.map(r => r.date.slice(0, 4)), today.slice(0, 4)])].sort().reverse();
  const y = ui.year && years.includes(ui.year) ? ui.year : years[0], prev = String(+y - 1), cy = ui.cmp === '' ? '' : ui.cmp && years.includes(ui.cmp) && ui.cmp !== y ? ui.cmp : years.includes(prev) ? prev : '';
  const isNow = y === today.slice(0, 4), cut = isNow ? today.slice(5) : null, A = yearAgg(rs, y), Bf = cy && yearAgg(rs, cy), B = cy && (cut ? yearAgg(rs, cy, cut) : Bf), pk = ctlPeaks(rs), g = goals(), gy = g.years[y] || 0;
  const days = isNow ? doy(today) + 1 : 365 + (+y % 4 === 0 ? 1 : 0), proj = isNow && days > 14 ? A.km / days * (365 + (+y % 4 === 0 ? 1 : 0)) : null, left = isNow ? 365 - doy(today) : 0, need = gy && isNow ? Math.max(0, gy - A.km) / Math.max(1, left / 7) : null;
  const nf = v => Math.round(v).toLocaleString('es-ES'), first = yy => rs.filter(r => r.date.startsWith(yy)).map(r => r.date).sort()[0], part = yy => { const f0 = first(yy); return f0 && f0.slice(5) > '01-31' ? f0 : null; };
  const fig = [[nf(A.km) + ' km', 'distancia', A.km, B && B.km], [dec(A.h, 0) + ' h', 'tiempo', A.h, B && B.h], [dec(A.up / 1000, 1).replace(',0', '') + ' km', 'de desnivel', A.up, B && B.up], [A.n, 'salidas', A.n, B && B.n], [Math.round(A.tss).toLocaleString('es-ES'), 'carga total (TSS)', A.tss, B && B.tss]];
  const wk = Array.from({ length: 12 }, (_, i) => { const m = E.add(E.monday(today), -7 * (11 - i)); return { m, km: rs.filter(r => r.date >= m && r.date <= E.add(m, 6)).reduce((a, r) => a + (r.km || 0), 0) }; }), wmax = Math.max(g.week * 1.25 || 0, ...wk.map(x => x.km), 1);
  const mmax = Math.max(1, ...A.months, ...(Bf ? Bf.months : [])), K = [['b15', '15 s'], ['b60', '1 min'], ['b300', '5 min'], ['b1200', '20 min'], ['b3600', '60 min']];
  const perf = [['FTP estimado', A.fe, B && B.fe, ' W'], ...K.map(([k, n]) => [`Mejor ${n}`, A.best[k] && A.best[k][k], B && B.best[k] && B.best[k][k], ' W', A.best[k] && A.best[k].date]), ['Forma máxima (CTL)', pk[y] && Math.round(pk[y].v), cy && pk[cy] && Math.round(pk[cy].v), '', pk[y] && pk[y].d], ['Mejor VAM en subida', A.vam && A.vam.vam, B && B.vam && B.vam.vam, ' m/h', A.vam && A.vam.date], ['Subidas de más de 1 km al 5 %', A.climbs, B && B.climbs, ''], ['Salida más larga', A.longest && Math.round(A.longest.km), B && B.longest && Math.round(B.longest.km), ' km', A.longest && A.longest.date]];
  const wkg = (v, u) => u === ' W' && v ? `<br><span class="mut">${dec(v / p.weight, 2)} W/kg</span>` : '';
  return `<div class="w"><section class="sec"><div class="row" style="justify-content:space-between;align-items:end">
  <h1 style="font-size:clamp(34px,6vw,52px)">${isNow ? 'Tu año' : 'Tu ' + y}</h1>
  <div class="row" style="flex-wrap:nowrap"><div><label for="ay">Año</label><select id="ay">${years.map(v => `<option${v === y ? ' selected' : ''}>${v}</option>`).join('')}</select></div><div><label for="ac">Comparar con</label><select id="ac"><option value="">Ninguno</option>${years.filter(v => v !== y).map(v => `<option${v === cy ? ' selected' : ''}>${v}</option>`).join('')}</select></div></div></div>
  ${B && cut ? `<p class="mut" style="margin-top:10px">Comparado con ${cy} hasta el mismo día, ${fd(today).slice(4)}.</p>` : ''}${[y, cy].filter(v => v && part(v)).map(v => `<p class="mut" style="margin-top:6px">En ${v} solo hay salidas desde el ${fd(part(v)).slice(4)}: la comparación no es completa. Trae tu historial desde Forma.</p>`).join('')}
  <div class="k yk" style="margin:16px 0">${fig.map(f => `<div><span class="big">${f[0]}</span>${f[1]}${B ? `<br>${delta(f[2], f[3])} <span class="mut">vs ${cy}</span>` : ''}</div>`).join('')}</div>
  ${gy ? `<div class="gbar"><div class="row" style="justify-content:space-between"><b>Objetivo ${y}: ${gy.toLocaleString('es-ES')} km</b><span>${Math.round(A.km / gy * 100)} %</span></div><div class="zt" style="height:18px;margin:6px 0"><i style="width:${Math.min(100, A.km / gy * 100).toFixed(1)}%;opacity:1"></i></div>${isNow ? `<p>${proj ? `A este ritmo acabarás el año con unos <b>${Math.round(proj).toLocaleString('es-ES')} km</b>. ` : ''}${A.km >= gy ? '<b>Objetivo cumplido.</b>' : `Te faltan ${Math.round(gy - A.km).toLocaleString('es-ES')} km: unos <b>${Math.round(need)} km por semana</b> hasta el 31 de diciembre.`}</p>` : `<p>${A.km >= gy ? '<b>Objetivo cumplido.</b>' : `Te quedaste a ${Math.round(gy - A.km).toLocaleString('es-ES')} km.`}</p>`}</div>` : ''}
  <h2 style="margin-top:22px">Kilómetros acumulados</h2><p class="lg mut"><span><i style="background:var(--c1)"></i>${y}</span>${cy ? `<span><i style="background:var(--c2)"></i>${cy}</span>` : ''}${gy ? `<span><i style="background:var(--mut)"></i>Ritmo del objetivo</span>` : ''}</p>
  <div class="ch" id="ych"><svg role="img" aria-label="Kilómetros acumulados a lo largo del año"></svg><div class="tip" id="ytip" hidden></div></div></section>
  <section class="sec g2"><div><h2>Por meses</h2><div class="mb">${MES.map((m, i) => `<div class="mr"><span>${m}</span><span class="mt"><i style="width:${(A.months[i] / mmax * 100).toFixed(1)}%;background:var(--c1)"></i>${Bf ? `<i style="width:${(Bf.months[i] / mmax * 100).toFixed(1)}%;background:var(--c2)"></i>` : ''}</span><span class="n">${A.months[i] ? dec(A.months[i], 0) : '–'}${Bf ? `<br><span class="mut">${Bf.months[i] ? dec(Bf.months[i], 0) : '–'}</span>` : ''}</span></div>`).join('')}</div></div>
  <div><h2>Últimas 12 semanas</h2>${g.week ? `<p>Objetivo: <b>${g.week} km por semana</b>. Cumplido ${wk.filter(x => x.km >= g.week).length} de 12.</p>` : '<p class="mut">Pon un objetivo semanal más abajo para ver si lo cumples.</p>'}<div class="mb">${wk.map(x => `<div class="mr"><span>${fd(x.m).slice(4)}</span><span class="mt"><i style="width:${(x.km / wmax * 100).toFixed(1)}%;background:var(--c1);opacity:${g.week && x.km < g.week ? .45 : 1}"></i>${g.week ? `<b class="glst" style="left:${(g.week / wmax * 100).toFixed(1)}%"></b>` : ''}</span><span class="n">${dec(x.km, 0)}</span></div>`).join('')}</div></div></section>
  <section class="sec"><h2>Rendimiento</h2><div class="scroll"><table><thead><tr><th>Parámetro</th><th class="n">${y}</th>${cy ? `<th class="n">${cy}${cut ? ', a esta fecha' : ''}</th><th class="n">Cambio</th>` : ''}</tr></thead><tbody>${perf.map(f => `<tr><td>${f[0]}${f[4] ? `<br><span class="mut">${fd(f[4])}</span>` : ''}</td><td class="n">${f[1] ? f[1] + f[3] + wkg(f[1], f[3]) : '–'}</td>${cy ? `<td class="n">${f[2] ? f[2] + f[3] + wkg(f[2], f[3]) : '–'}</td><td class="n">${delta(f[1] || 0, f[2] || 0)}</td>` : ''}</tr>`).join('')}</tbody></table></div>
  <p class="mut" style="margin-top:10px">Solo cuentan las salidas guardadas en la app. Para comparar años, trae tu historial desde Forma. Los W/kg usan tu peso actual.</p></section>
  <section class="sec"><h2>Objetivos</h2><div class="gf"><div><label for="gyk">Kilómetros en ${y}</label><input id="gyk" type="number" inputmode="numeric" min="0" max="100000" step="100" value="${gy || ''}" placeholder="Por ejemplo, 12000"></div><div><label for="gwk">Kilómetros por semana</label><input id="gwk" type="number" inputmode="numeric" min="0" max="3000" step="10" value="${g.week || ''}" placeholder="Por ejemplo, 300"></div></div>
  ${isNow && !gy && A.km ? `<p class="mut" style="margin-top:10px">A tu ritmo actual harías unos ${Math.round((proj || 0) / 500) * 500 || '–'} km este año.</p>` : ''}<p class="mut" style="margin-top:10px">Se guardan al salir de cada casilla. Déjala vacía para quitar el objetivo.</p></section></div>`;
};
let ypts = null;
const yearChart = () => {
  const el = $('ych'); if (!el || !S) return; const svg = el.querySelector('svg'), w = svg.clientWidth, h = 260, L = 52, R = 14, T = 16, B = 26;
  const years = [...new Set([...S.rides.map(r => r.date.slice(0, 4)), today.slice(0, 4)])].sort().reverse(), y = ui.year && years.includes(ui.year) ? ui.year : years[0], prev = String(+y - 1), cy = ui.cmp === '' ? '' : ui.cmp && years.includes(ui.cmp) && ui.cmp !== y ? ui.cmp : years.includes(prev) ? prev : '';
  const isNow = y === today.slice(0, 4), a = cumKm(S.rides, y, isNow ? doy(today) : null), b = cy ? cumKm(S.rides, cy) : null, gy = goals().years[y] || 0;
  const mx = Math.max(gy, a[a.length - 1] || 0, b ? b[b.length - 1] : 0, 100), st = [500, 1000, 2000, 2500, 5000, 10000].find(x => mx / x <= 5) || 10000, top = Math.ceil(mx / st) * st;
  const X = i => L + i / 365 * (w - L - R), Y = v => T + (1 - v / top) * (h - T - B), line = (arr, c, dash) => `<path d="${arr.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1)).join('')}" fill="none" stroke="${c}" stroke-width="2" ${dash ? 'stroke-dasharray="6 5"' : ''}/>`;
  let g = ''; for (let v = 0; v <= top; v += st) g += `<line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${v.toLocaleString('es-ES')}</text>`;
  MES.forEach((m, i) => { const d = doy(`${y}-${String(i + 1).padStart(2, '0')}-01`); if (w > 500 || i % 2 === 0) g += `<text x="${X(d + 15)}" y="${h - 6}" text-anchor="middle">${m}</text>`; });
  const lab = (arr, c, t) => arr.length ? `<text x="${Math.min(X(arr.length - 1) + 6, w - R - 30)}" y="${Math.max(14, Y(arr[arr.length - 1]) - 6)}" fill="${c}" font-weight="700">${t}</text>` : '';
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.style.height = h + 'px';
  svg.innerHTML = `<g font-size="13" fill="var(--mut)">${g}</g>${gy ? `<line x1="${X(0)}" y1="${Y(0)}" x2="${X(365)}" y2="${Y(gy)}" stroke="var(--mut)" stroke-width="1.5" stroke-dasharray="6 5"/>` : ''}${b ? line(b, 'var(--c2)') : ''}${line(a, 'var(--c1)')}<g font-size="13">${b ? lab(b, 'var(--c2)', cy) : ''}${lab(a, 'var(--c1)', y)}</g><line id="ycx" y1="${T}" y2="${h - B}" stroke="var(--ink)" visibility="hidden"/>`;
  ypts = { a, b, y, cy, gy, X, L, R, w };
};
const yearHover = e => {
  const t = $('ytip'), c = e.target.closest && e.target.closest('#ych'), x = $('ycx'); if (!t) return;
  if (!c || !ypts) { t.hidden = true; x && x.setAttribute('visibility', 'hidden'); return; }
  const rc = c.getBoundingClientRect(), i = Math.max(0, Math.min(365, Math.round((e.clientX - rc.left - ypts.L) / (ypts.w - ypts.L - ypts.R) * 365))), d = E.add(ypts.y + '-01-01', i);
  t.textContent = `${fd(d).slice(4)}: ${i < ypts.a.length ? dec(ypts.a[i], 0) + ' km' : '–'}${ypts.b ? ` · ${ypts.cy}: ${dec(ypts.b[Math.min(i, ypts.b.length - 1)], 0)} km` : ''}${ypts.gy ? ` · objetivo ${dec(ypts.gy * (i + 1) / 365, 0)} km` : ''}`;
  t.hidden = false; t.style.left = Math.max(0, Math.min(ypts.X(i) - t.offsetWidth / 2, ypts.w - t.offsetWidth)) + 'px'; x.setAttribute('x1', ypts.X(i)); x.setAttribute('x2', ypts.X(i)); x.setAttribute('visibility', 'visible');
};
addEventListener('pointermove', yearHover); addEventListener('pointerdown', yearHover);

V.carreras = s => {
  const rs = s.races.sort((a, b) => a.date < b.date ? -1 : 1), up = rs.filter(r => r.date >= today), old = rs.filter(r => r.date < today), e = ui.edit && D[ui.edit] || {};
  const li = r => { const n = E.diff(r.date, today); return `<tr><td><b>${esc(r.name)}</b><br><span class="mut">${fd(r.date)} · ${RT[r.type] || ''}${r.km ? ' · ' + esc(r.km) + ' km' : ''}</span></td><td class="n"><b>${r.pri}</b><br><span class="mut">${n > 0 ? 'en ' + n + (n === 1 ? ' día' : ' días') : n === 0 ? 'hoy' : ''}</span></td><td class="n"><button class="b s" data-a="edit" data-v="${esc(r.id)}">Editar</button></td></tr>`; };
  return `<div class="w"><section class="sec g2"><div><h1 style="font-size:clamp(34px,6vw,52px);margin-bottom:12px">${up.length ? (E.diff(up[0].date, today) === 0 ? '¡Hoy corres!' : `${E.diff(up[0].date, today)} días para ${esc(up[0].name)}`) : 'Sin carreras todavía'}</h1>${up.length ? `<table><tbody>${up.map(li).join('')}</tbody></table>` : '<p>Mientras no haya calendario, el plan te lleva en forma a febrero. En cuanto añadas una carrera, se recolocan los días de antes y de después.</p>'}${old.length ? det('oldr', 'Carreras pasadas', `<table><tbody>${old.reverse().map(li).join('')}</tbody></table>`) : ''}
  <p class="mut" style="margin-top:16px"><b>A</b>: objetivo, con la semana de antes más corta. <b>B</b>: importante, con dos días suaves antes. <b>C</b>: cuenta como entrenamiento duro.</p></div>
  <form id="rf" class="soft"><h2>${ui.edit ? 'Editar carrera' : 'Añadir carrera'}</h2><div class="gf"><div><label for="rn">Nombre</label><input id="rn" required maxlength="80" value="${esc(e.name)}"></div><div><label for="rd">Fecha</label><input id="rd" type="date" required value="${esc(e.date)}"></div><div><label for="rt">Tipo</label><select id="rt">${opt(RT, e.type || 'xco')}</select></div><div><label for="rp">Prioridad</label><select id="rp">${opt({ A: 'A, objetivo', B: 'B, importante', C: 'C, entrenamiento' }, e.pri || 'B')}</select></div><div><label for="rm">Duración prevista <small>minutos</small></label><input id="rm" type="number" inputmode="numeric" min="10" max="900" value="${esc(e.dur || 90)}"></div><div><label for="rk">Distancia <small>km</small></label><input id="rk" type="number" inputmode="decimal" step="any" min="0" value="${esc(e.km)}"></div><div><label for="ru">Desnivel <small>m</small></label><input id="ru" type="number" inputmode="numeric" min="0" value="${esc(e.up)}"></div></div><div class="row" style="margin-top:16px"><button class="b p">${ui.edit ? 'Guardar' : 'Añadir'}</button>${ui.edit ? '<button type="button" class="b s" data-a="cancel">Cancelar</button><button type="button" class="b s" data-a="delrace">Borrar</button>' : ''}</div></form></section></div>`;
};
const num = (id, t, u, v, a = '') => `<div><label for="${id}">${t} <small>${u}</small></label><input id="${id}" type="number" inputmode="decimal" step="any" value="${esc(v)}" ${a}></div>`;
V.perfil = s => {
  const p = s.p, ok = E.ready(p), go = p.planStart || E.add(E.monday(today), 7);
  return `<div class="w"><section class="sec"><h1 style="font-size:clamp(34px,6vw,52px);margin-bottom:14px">${ok ? 'Tu perfil' : 'Empecemos por ti'}</h1>${ok ? '' : '<p>Rellena tu FTP, peso, pulsos y fecha de inicio. Con eso se crea el plan.</p>'}<div class="gf"><div><label for="f-name">Nombre</label><input id="f-name" type="text" maxlength="40" autocomplete="given-name" value="${esc(p.name || '')}"></div>${num('f-ftp', 'FTP', 'W', p.ftp, 'min="80" max="600"')}${num('f-weight', wi && wi.conectado ? 'Peso (Withings)' : 'Peso', 'kg', p.weight, 'min="35" max="200"')}${num('f-height', 'Altura', 'cm', p.height)}${num('f-age', 'Edad', 'años', p.age)}${num('f-hrMax', 'Pulso máximo', 'ppm', p.hrMax, 'min="100" max="230"')}${num('f-hrRest', 'Pulso en reposo', 'ppm', p.hrRest, 'min="25" max="110"')}${num('f-prevHours', 'Horas semanales previas', 'h', p.prevHours)}<div><label for="f-rider">Tipo de ciclista</label><select id="f-rider">${opt({ todo: 'Todoterreno', sprinter: 'Esprínter', escalador: 'Escalador', rodador: 'Rodador' }, p.rider)}</select></div><div><label for="f-planStart">Inicio del plan <small>lunes</small></label><input id="f-planStart" type="date" value="${esc(go)}"></div><div><label for="f-gym">Gimnasio por semana</label><select id="f-gym">${opt({ 0: 'Ninguno', 1: '1 día', 2: '1 día y 1 de core' }, p.gym)}</select></div></div>
  <label class="ck" style="margin-top:16px"><input type="checkbox" id="f-back"${p.back ? ' checked' : ''}><span>Tengo una lesión de espalda: preguntar por el dolor cada día</span></label>${ok ? '' : '<p style="margin-top:16px"><button class="b p" data-a="start">Crear mi plan</button></p>'}${ok && p.ftpOld ? '<p class="mut" style="margin-top:12px">El FTP es provisional hasta que hagas el test de la primera semana.</p>' : ''}</section>
  ${ok ? `<section class="sec g2"><div><h2>Zonas de potencia</h2><table><tbody>${E.ZP.map(z => `<tr><td><b>${z[0]}</b> ${z[1]}</td><td class="n">${z[3] ? (z[2] ? Math.round(z[2] * p.ftp) + '–' : 'hasta ') + Math.round(z[3] * p.ftp) : 'más de ' + Math.round(1.5 * p.ftp)} W</td></tr>`).join('')}</tbody></table></div><div><h2>Zonas de pulso</h2><table><tbody>${E.hrZones(p).map(z => `<tr><td><b>${z[0]}</b> ${z[1]}</td><td class="n">${z[2]}–${z[3]} ppm</td></tr>`).join('')}</tbody></table><p class="mut" style="margin-top:8px">Calculadas con tu pulso de reserva. Son orientativas.</p></div></section>` : ''}
  <section class="sec"><h2>Tu semana</h2><p>Qué toca cada día y cuánto tiempo tienes en una semana normal. Las semanas de descarga se recortan solas.</p><div class="g2" style="gap:12px 44px">${p.days.map((d, i) => `<div style="display:grid;grid-template-columns:88px minmax(0,1fr) 104px;gap:8px;align-items:center"><b>${DN[i]}</b><select id="dr${i}" aria-label="${DN[i]}, sesión">${opt(E.ROLES, d[0])}</select><select id="dm${i}" aria-label="${DN[i]}, duración">${opt(Object.fromEntries([...new Set([0, 30, 45, 60, 75, 90, 120, 150, 180, 210, 240, 300, d[1]])].sort((a, b) => a - b).map(m => [m, m ? hm(m) : '–'])), d[1])}</select></div>`).join('')}</div></section>
  ${cloud && cloud.withings !== undefined ? `<section class="sec">${wiSec()}</section>` : ''}
  ${ok ? lvSetup() : ''}
  <section class="sec g2"><div><h2>Peso objetivo, si quieres</h2><p>Opcional y desactivado mientras esté vacío. No recortes comida los días duros.</p><div class="gf">${num('f-weightGoal', 'Objetivo', 'kg', p.weightGoal)}</div>${p.weightGoal && ok ? `<p style="margin-top:10px">Con ${dec(p.weightGoal)} kg y los mismos vatios: <b>${dec(p.ftp / p.weightGoal, 2)} W/kg</b>. Hoy: ${dec(p.ftp / p.weight, 2)}.</p>` : ''}</div>
  <div><h2>Ejercicios quitados</h2>${p.excl.length ? `<div class="row">${p.excl.map(x => { const g = E.GYM.find(y => y[0] === x); return g ? `<button class="b s" data-a="incl" data-v="${x}">Recuperar ${g[1].toLowerCase()}</button>` : ''; }).join('')}</div>` : '<p>Ninguno. Los ejercicios de cada día se eligen en Hoy, en la sección Gimnasio.</p>'}</div></section>
  ${ok ? dataSec(s) : ''}
  <section class="sec">${det('con', 'Cómo conectar tus dispositivos', `${cloud && cloud.intervals ? '<p><b>Intervals.</b> Conectado. Tus salidas entran solas y la semana se envía desde Plan.</p>' : '<p><b>Con el programa Sincronizar, en el ordenador.</b> En Plan, pulsa «Semana para Intervals» y abre el programa: pone la semana en tu calendario de Intervals y baja tus salidas.</p>'}<p><b>Edge 1030.</b> En Intervals, Ajustes, Conexiones, Garmin: marca «Upload planned workouts». Los próximos 7 días del calendario llegan al 1030.</p><p><b>BiNavi Air.</b> Tus salidas ya entran en Intervals. Para mandar sesiones hace falta la herramienta gratuita «Intervals.icu Sync Tools», que no es oficial, o copiarlas a mano en la app de iGPSPORT.</p><p><b>MyWhoosh.</b> Descarga el .zip y usa el archivo .ZWO.</p><p><b>Pulsera Amazfit Helio Strap.</b> En Intervals, Ajustes, Conexiones, Amazfit (Zepp): marca los datos de bienestar. Cada mañana abre Zepp para que sincronice. La app leerá de Intervals tu sueño, el pulso en reposo y la VFC, los mostrará en Hoy y suavizará la sesión si no te has recuperado. También puede enviar el pulso al BiNavi, aunque para los arreones es mejor la banda de pecho.</p><p><b>Salidas hechas.</b> Se suben desde la pestaña Forma.</p>`)}${cloud ? '<p><button class="b s" data-a="logout">Cerrar sesión</button></p>' : ''}${det('bak', 'Copia de seguridad', `<p>Guarda todos tus datos en un archivo o recupéralos. Sirve para pasar de una instalación de la app a otra.</p><div class="row"><button class="b" data-a="bak">Descargar copia</button><label class="b" for="rest" style="display:inline-flex;align-items:center;cursor:pointer">Recuperar copia</label><input type="file" id="rest" style="position:absolute;width:1px;height:1px;min-height:0;padding:0;opacity:0"></div>`)}<p class="mut" style="margin-top:14px">Esta app orienta tu entrenamiento, no sustituye a tu médico ni a tu fisio. Con 35 años o más, una prueba de esfuerzo antes de competir es buena idea.</p></section></div>`;
};

/* ---------- análisis de una salida ---------- */
const GR = [[3, 'hasta 3 %'], [6, '3 a 6 %'], [9, '6 a 9 %'], [12, '9 a 12 %'], [99, 'más de 12 %']], gi = g => GR.findIndex(x => g < x[0]), GO = [.25, .45, .65, .82, 1];
const climbSec = (r, tk, s) => {
  const cl = r.climbs || []; if (!cl.length) return r.v === E.AV && tk && tk.el ? '<section class="sec"><h2>Subidas</h2><p>Ninguna de más de 1 km al 5 % de media.</p></section>' : '';
  const prev = c => s.rides.filter(x => x.date !== r.date || x.start !== r.start).flatMap(x => (x.climbs || []).filter(d => E.same(c, d)).map(d => ({ ...d, date: x.date }))).sort((a, b) => a.t - b.t);
  return `<section class="sec"><h2>Subidas</h2><p class="lg mut">Pendiente de cada tramo: ${GR.map((g, i) => `<span><i style="background:var(--c1);opacity:${GO[i]};height:12px;width:14px"></i>${g[1]}</span>`).join('')}</p>${cl.map((c, i) => { const pv = prev(c), b = pv[0];
    return `<div class="cl" id="cl${i}"><h3>${i + 1}. Del km ${dec(c.k0)} al ${dec(c.k1)}</h3><div class="k" style="margin:8px 0">${[[dec(c.len / 1000, 1) + ' km', 'longitud'], ['+' + c.gain + ' m', 'desnivel'], [dec(c.g) + ' %', 'media'], [dec(c.gm) + ' %', 'máx. en 200 m'], [E.dur(c.t).replace('m', ' min ').replace('s', ' s'), 'tiempo'], c.w && [c.w + ' W', dec(c.w / s.p.weight, 2) + ' W/kg'], [c.vam + ' m/h', 'VAM'], c.hr && [c.hr + ' ppm', 'pulso medio']].filter(Boolean).map(f => `<div><span class="big" style="font-size:22px">${f[0]}</span>${f[1]}</div>`).join('')}</div>
    <div class="ch cpf" data-i="${i}"><svg role="img" aria-label="Perfil de la subida ${i + 1}"></svg></div>
    ${c.w && c.ftp !== 0 ? `<p>${Math.round(c.w / (r.ftp || s.p.ftp) * 100)} % de tu FTP${c.w1 && c.w2 ? `. Primera mitad ${c.w1} W, segunda ${c.w2} W` : ''}.</p>` : ''}
    ${pv.length ? `<p>La has subido ${pv.length + 1} veces. ${c.t <= b.t ? '<b>Este es tu mejor tiempo.</b>' : `Tu mejor: ${E.dur(b.t).replace('m', ' min ').replace('s', ' s')} el ${fd(b.date)} ${b.date.slice(0, 4)}${b.w ? `, a ${b.w} W` : ''}.`}</p>` : ''}</div>`; }).join('')}</section>`;
};
let lmap = null;
const leaflet = () => window.L ? Promise.resolve() : (leaflet.p = leaflet.p || new Promise((ok, ko) => { const c = document.createElement('link'); c.rel = 'stylesheet'; c.href = 'vendor/leaflet/leaflet.css'; document.head.append(c); const x = document.createElement('script'); x.src = 'vendor/leaflet/leaflet.js'; x.onload = ok; x.onerror = () => { leaflet.p = null; ko(); }; document.head.append(x); }));
const cssColor = v => { const e = document.createElement('i'); e.style.color = `var(${v})`; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; };
const rideMap = async () => {
  const el = $('map'), r = D[ui.ride], tk = trks[(ui.ride || '').slice(5)]; if (!el || !tk || !tk.rt) return;
  try { await leaflet(); } catch (e) { el.textContent = 'No se ha podido cargar el mapa.'; return; }
  if (!document.body.contains(el)) return;
  const L = window.L, rt = tk.rt, ll = rt.la.map((x, i) => [x, rt.lo[i]]);
  lmap = L.map(el, { scrollWheelZoom: false });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(lmap);
  const line = L.polyline(ll, { color: cssColor('--c2'), weight: 4, opacity: .9 }).addTo(lmap), red = cssColor('--c1');
  (r.climbs || []).forEach((c, i) => { const seg = ll.filter((_, k) => rt.t[k] >= c.t0 && rt.t[k] <= c.t1); if (seg.length < 2) return; L.polyline(seg, { color: red, weight: 6 }).addTo(lmap); L.marker(seg[0], { icon: L.divIcon({ className: 'cn', html: String(i + 1), iconSize: [26, 26] }), title: 'Subida ' + (i + 1) }).addTo(lmap).on('click', () => $('cl' + i).scrollIntoView({ behavior: 'smooth' })); });
  L.circleMarker(ll[0], { radius: 6, color: '#fff', weight: 2, fillColor: '#1d7a3a', fillOpacity: 1 }).bindTooltip('Salida').addTo(lmap);
  L.circleMarker(ll[ll.length - 1], { radius: 6, color: '#fff', weight: 2, fillColor: '#18171b', fillOpacity: 1 }).bindTooltip('Llegada').addTo(lmap);
  lmap.fitBounds(line.getBounds(), { padding: [16, 16] });
};
/* perfil de altitud y perfil de una subida, para salidas y rutas */
const drawProfile = (svg, el, climbs) => {
  const w = svg.clientWidth, h = 180, L = 46, R = 10, T = 22, B = 22, a = el.a, n = a.length, km = (n - 1) * el.s / 1000;
  if (n < 2 || !w) return;
  const lo = Math.floor((Math.min(...a) - 20) / 50) * 50, hi = Math.ceil((Math.max(...a) + 20) / 50) * 50, X = d => L + d / (km || 1) * (w - L - R), Y = v => T + (1 - (v - lo) / (hi - lo)) * (h - T - B), xs = i => i * el.s / 1000;
  let g = ''; const st = hi - lo > 600 ? 200 : hi - lo > 250 ? 100 : 50;
  for (let v = lo; v <= hi; v += st) g += `<line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`;
  const ks = [1, 2, 5, 10, 20, 25, 50, 100].find(x => km / x <= 7) || 100; for (let d = ks; d < km - ks / 3; d += ks) g += `<text x="${X(d)}" y="${h - 5}" text-anchor="middle">${d} km</text>`;
  const p = a.map((v, i) => (i ? 'L' : 'M') + X(xs(i)).toFixed(1) + ' ' + Y(v).toFixed(1)).join('');
  let c = ''; (climbs || []).forEach((q, i) => { const k0 = Math.round(q.k0 * 1000 / el.s), k1 = Math.round(q.k1 * 1000 / el.s), seg = a.slice(k0, k1 + 1); if (seg.length < 2) return; c += `<path d="M${X(xs(k0))} ${Y(lo)}${seg.map((v, j) => 'L' + X(xs(k0 + j)).toFixed(1) + ' ' + Y(v).toFixed(1)).join('')}L${X(xs(k0 + seg.length - 1))} ${Y(lo)}Z" fill="var(--c1)" opacity=".55"/><text x="${X(xs((k0 + k1) / 2))}" y="${Y(Math.max(...seg)) - 6}" text-anchor="middle" font-weight="700" fill="var(--ink)">${i + 1}</text>`; });
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.style.height = h + 'px';
  svg.innerHTML = `<g font-size="13" fill="var(--mut)">${g}</g><path d="${p}L${X(km)} ${Y(lo)}L${X(0)} ${Y(lo)}Z" fill="var(--mut)" opacity=".18"/><path d="${p}" fill="none" stroke="var(--mut)" stroke-width="1.5"/>${c}`;
};
const drawClimb = (svg, pr, c) => {
  const w = svg.clientWidth, h = 170, L = 42, R = 8, T = 22, B = 22, len = c.len / 1000, step = len > 6 ? 5 : len > 2.5 ? 2 : 1; // tramos de 500, 200 o 100 m
  if (!w || !pr || pr.length < 2) return;
  const lo = Math.floor((Math.min(...pr) - 10) / 20) * 20, hi = Math.ceil((Math.max(...pr) + 5) / 20) * 20, X = d => L + d / len * (w - L - R), Y = v => T + (1 - (v - lo) / (hi - lo)) * (h - T - B), dx = q => Math.min(len, q * .1);
  let g = '', s = ''; const yst = hi - lo > 300 ? 100 : hi - lo > 120 ? 50 : 20;
  for (let v = lo; v <= hi; v += yst) g += `<line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`;
  for (let q = 0; q < pr.length - 1; q += step) {
    const e = Math.min(pr.length - 1, q + step), d0 = dx(q), d1 = dx(e), gr = (pr[e] - pr[q]) / ((d1 - d0) * 10 || 1);
    s += `<path d="M${X(d0).toFixed(1)} ${Y(lo)}L${X(d0).toFixed(1)} ${Y(pr[q]).toFixed(1)}L${X(d1).toFixed(1)} ${Y(pr[e]).toFixed(1)}L${X(d1).toFixed(1)} ${Y(lo)}Z" fill="var(--c1)" opacity="${GO[Math.max(0, gi(gr))]}" stroke="var(--bg)" stroke-width="1"/>`;
    if (X(d1) - X(d0) >= 30) s += `<text x="${((X(d0) + X(d1)) / 2).toFixed(1)}" y="${(Math.min(Y(pr[q]), Y(pr[e])) - 5).toFixed(1)}" text-anchor="middle" font-size="12" fill="var(--ink)">${Math.round(gr)}</text>`;
  }
  const ks = len > 8 ? 2 : len > 3 ? 1 : .5; for (let d = ks; d < len - ks / 3; d += ks) g += `<text x="${X(d)}" y="${h - 5}" text-anchor="middle">${String(d).replace('.', ',')} km</text>`;
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.style.height = h + 'px';
  svg.innerHTML = `<g font-size="13" fill="var(--mut)">${g}</g>${s}`;
};
const elChart = () => { const tk = trks[(ui.ride || '').slice(5)], el = $('elp'); if (el && tk && tk.el) drawProfile(el.querySelector('svg'), tk.el, (D[ui.ride] || {}).climbs); };
const climbCharts = () => { const tk = trks[(ui.ride || '').slice(5)], r = D[ui.ride]; if (!tk || !tk.cp || !r) return; document.querySelectorAll('.cpf').forEach(el => drawClimb(el.querySelector('svg'), tk.cp[+el.dataset.i], (r.climbs || [])[+el.dataset.i])); };

/* ---------- rutas: dibujar, medir y exportar ---------- */
let ed = null, emap = null, editing = false;
const hv = (a, b) => { const R = 6371e3, k = Math.PI / 180, x = Math.sin((b[0] - a[0]) * k / 2) ** 2 + Math.cos(a[0] * k) * Math.cos(b[0] * k) * Math.sin((b[1] - a[1]) * k / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const lonlats = a => a.map(p => p[1].toFixed(6) + ',' + p[0].toFixed(6)).join('|');
const gRoute = async (a, pf) => { // a: [[lat, lon]] → [[lat, lon, alt]]
  const out = [];
  for (let i = 0; i < a.length - 1; i += 39) {
    const part = a.slice(i, i + 40); let c;
    if (cloud) c = (await call('geo/ruta?perfil=' + pf + '&lonlats=' + encodeURIComponent(lonlats(part)))).c;
    else { const r = await fetch(`https://brouter.de/brouter?lonlats=${lonlats(part)}&profile=${pf}&alternativeidx=0&format=geojson`).catch(() => null); const g = r && r.ok ? await r.json().catch(() => null) : null; const k = g && g.features && g.features[0].geometry.coordinates; if (!k) throw Error('No se ha encontrado camino entre esos puntos.'); c = k.map(p => [p[1], p[0], typeof p[2] === 'number' ? p[2] : null]); }
    out.push(...(out.length ? c.slice(1) : c));
  }
  return out;
};
const gAlt = async pts => { // rellena las altitudes que falten
  const idx = pts.map((p, i) => p[2] == null ? i : -1).filter(i => i >= 0); if (!idx.length) return;
  for (let i = 0; i < idx.length; i += 400) {
    const part = idx.slice(i, i + 400), la = part.map(k => +pts[k][0].toFixed(5)), lo = part.map(k => +pts[k][1].toFixed(5)); let e;
    if (cloud) e = (await call('geo/altitud', 'POST', { la, lo })).e;
    else { e = []; for (let j = 0; j < la.length; j += 100) { const r = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${la.slice(j, j + 100).join(',')}&longitude=${lo.slice(j, j + 100).join(',')}`).catch(() => null); const o = r && r.ok ? await r.json() : null; if (!o) throw Error('No se ha podido obtener la altitud.'); e.push(...o.elevation); } }
    part.forEach((k, j) => pts[k][2] = e[j]);
  }
};
const straight = (a, b) => { const d = hv(a, b), n = Math.max(1, Math.ceil(d / 50)), o = []; for (let i = 1; i <= n; i++) o.push([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n, null]); return o; };
/* la ruta son puntos de paso (ed.w) y, entre cada dos, un tramo calculado (ed.legs[i].p, con su principio y su final) */
const rPts = () => ed.legs.length ? ed.legs.flatMap((l, i) => i ? l.p.slice(1) : l.p) : ed.w.slice(0, 1);
const prof2 = () => ed.kind === 'btt' ? 'trekking' : 'fastbike';
/* tiempo estimado: física sencilla, a un ritmo de fondo */
const speedAt = (P, g, m, cda, crr) => { let lo = .3, hi = 25; const th = Math.atan(g); for (let k = 0; k < 40; k++) { const v = (lo + hi) / 2, f = m * 9.81 * (Math.sin(th) + crr * Math.cos(th)) + .6 * cda * v * v; if (f * v / .97 > P) hi = v; else lo = v; } return lo; };
const routeStats = all => {
  if (all.length < 2) return null;
  const D0 = [0]; for (let i = 1; i < all.length; i++) D0.push(D0[i - 1] + hv(all[i - 1], all[i]));
  const tot = D0[D0.length - 1], hasE = all.every(p => p[2] != null); if (!(tot > 0)) return null;
  const rd = [], re = [], rla = [], rlo = []; let k = 0;
  for (let d = 0; d <= tot; d += 10) { while (k < all.length - 2 && D0[k + 1] < d) k++; const f = D0[k + 1] > D0[k] ? (d - D0[k]) / (D0[k + 1] - D0[k]) : 0, A = all[k], Bp = all[k + 1]; rd.push(d); rla.push(A[0] + (Bp[0] - A[0]) * f); rlo.push(A[1] + (Bp[1] - A[1]) * f); re.push(hasE ? A[2] + (Bp[2] - A[2]) * f : null); }
  const o = { km: tot / 1000, n: all.length };
  if (!hasE) return o;
  const sm = re.map((_, j) => { let s = 0, c = 0; for (let q = Math.max(0, j - 3); q <= Math.min(re.length - 1, j + 3); q++) { s += re[q]; c++; } return s / c; });
  let up = 0, down = 0, ref = sm[0];
  for (const v of sm) { if (v > ref + 3) { up += v - ref; ref = v; } else if (v < ref - 3) { down += ref - v; ref = v; } }
  const g = E.geo(rd, re, rla, rlo, rd.map(() => 0), rd.map(() => 0), true), p = S.p, btt = ed.kind === 'btt', P = (p.ftp || 250) * (btt ? .62 : .68), m = (p.weight || 75) + (btt ? 12 : 9);
  let t = 0; for (let j = 10; j < sm.length; j += 10) { const gr = (sm[j] - sm[j - 10]) / 100; t += 100 / Math.min(speedAt(P, gr, m, btt ? .45 : .32, btt ? .012 : .005), btt ? 9 : 16); }
  return { ...o, up: Math.round(up), down: Math.round(down), max: Math.round(Math.max(...sm)), min: Math.round(Math.min(...sm)), climbs: g.climbs, el: g.trk.el, cp: g.trk.cp || [], min_: Math.round(t / 60) };
};
const renderRoute = () => {
  if (!ed || !$('emap')) return;
  const all = rPts(), st = routeStats(all); ed.st = st;
  if (emap) {
    ed.line.setLatLngs(all.map(p => [p[0], p[1]]));
    ed.marks.clearLayers();
    const n = ed.w.length;
    ed.w.forEach((q, i) => { // en cada punto se ve donde cae de verdad el tramo, ajustado a la carretera
      const at = i === 0 ? (ed.legs[0] ? ed.legs[0].p[0] : q) : ed.legs[i - 1] ? ed.legs[i - 1].p[ed.legs[i - 1].p.length - 1] : q, end = i === n - 1 && n > 1, t = i === 0 ? 'wps' : end ? 'wpe' : 'wpm';
      const mk = window.L.marker([at[0], at[1]], { draggable: true, icon: window.L.divIcon({ className: 'wp ' + t, iconSize: t === 'wpm' ? [16, 16] : [22, 22] }), title: i === 0 ? 'Salida' : end ? 'Final' : 'Punto de paso ' + i, zIndexOffset: t === 'wpm' ? 0 : 500 }).addTo(ed.marks);
      mk.on('dragend', ev => { const ll = ev.target.getLatLng(); job(() => moveWp(i, [ll.lat, ll.lng])); });
      mk.on('click', () => mk.bindPopup(`<b>${i === 0 ? 'Salida' : end ? 'Final' : 'Punto de paso'}</b><br>Arrástralo para cambiar la ruta.<br><button class="b s" data-a="rdelwp" data-v="${i}" style="margin-top:8px">Quitar este punto</button>`).openPopup());
    });
    ed.bindLine && ed.bindLine();
    if (st && st.climbs) st.climbs.forEach((c, i) => { const seg = []; let d = 0; for (let j = 0; j < all.length; j++) { if (j) d += hv(all[j - 1], all[j]); if (d >= c.k0 * 1000 && d <= c.k1 * 1000) seg.push([all[j][0], all[j][1]]); } if (seg.length > 1) { window.L.polyline(seg, { color: cssColor('--c1'), weight: 6, interactive: false }).addTo(ed.marks); window.L.marker(seg[Math.floor(seg.length / 2)], { icon: window.L.divIcon({ className: 'cn', html: String(i + 1), iconSize: [26, 26] }), interactive: false, zIndexOffset: -1000 }).addTo(ed.marks); } });
  }
  $('rst').innerHTML = st ? [[dec(st.km, 1) + ' km', 'distancia'], st.up != null && ['+' + st.up + ' m', 'desnivel'], st.down != null && [(st.down ? '−' : '') + st.down + ' m', 'bajada'], st.max != null && [st.max + ' m', 'altura máx.'], st.min_ && [hm(st.min_), 'tiempo estimado'], st.min_ && [dec(st.km / st.min_ * 60, 1) + ' km/h', 'media estimada']].filter(Boolean).map(f => `<div><span class="big" style="font-size:28px">${f[0]}</span>${f[1]}</div>`).join('') : `<p>${ed.kind === 'btt' ? '' : ''}Toca el mapa para poner la salida y después cada punto por donde quieras pasar. O pulsa «Dibujar» y traza la ruta con el dedo.</p>`;
  const pf = $('rpf'); pf.hidden = !(st && st.el); if (st && st.el) drawProfile(pf.querySelector('svg'), st.el, st.climbs);
  const cl = st && st.climbs || [];
  $('rcl').innerHTML = st && st.el ? (cl.length ? `<h2 style="margin-top:18px">Subidas</h2><p class="lg mut">Pendiente de cada tramo: ${GR.map((g, i) => `<span><i style="background:var(--c1);opacity:${GO[i]};height:12px;width:14px"></i>${g[1]}</span>`).join('')}</p>` + cl.map((c, i) => `<div class="cl"><h3>${i + 1}. Del km ${dec(c.k0)} al ${dec(c.k1)}</h3><div class="k" style="margin:8px 0">${[[dec(c.len / 1000, 1) + ' km', 'longitud'], ['+' + c.gain + ' m', 'desnivel'], [dec(c.g) + ' %', 'media'], [dec(c.gm) + ' %', 'máx. en 200 m']].map(f => `<div><span class="big" style="font-size:22px">${f[0]}</span>${f[1]}</div>`).join('')}</div><div class="ch rcp" data-i="${i}"><svg role="img" aria-label="Perfil de la subida ${i + 1}"></svg></div></div>`).join('') : '<p style="margin-top:14px">Sin subidas de más de 1 km al 5 %.</p>') : '';
  document.querySelectorAll('.rcp').forEach(e => drawClimb(e.querySelector('svg'), st.cp[+e.dataset.i], cl[+e.dataset.i]));
  $('rundo').disabled = !ed.hist.length; $('rclose').disabled = ed.w.length < 2; $('rclear').disabled = !ed.w.length; $('rsave').disabled = $('rgpx').disabled = !(st && st.km > 0);
};
const busy = (t) => { const m = $('rmsg'); if (m) m.textContent = t || ''; document.querySelectorAll('.etb button,#rsave').forEach(b => b.dataset.busy = t ? 1 : ''); };
const job = fn => { ed.q = ed.q.then(async () => { busy('Calculando…'); try { await fn(); ed.dirty = true; } catch (e) { if (!e.login) toast(e.message || 'No se ha podido calcular.'); } busy(''); renderRoute(); }); };
const leg = async (a, b, snap) => { // un tramo entre dos puntos
  const p = snap ? despur(await gRoute([a, b], prof2())) : [[a[0], a[1], null], ...straight(a, b)];
  await gAlt(p); return { p, s: snap };
};
const snapshot = () => { ed.hist.push({ w: ed.w.slice(), legs: ed.legs.slice() }); if (ed.hist.length > 60) ed.hist.shift(); };
const addTo = async ll => { // tocar el mapa: tramo desde el último punto hasta aquí
  snapshot(); if (!ed.w.length) { ed.w = [ll]; return; }
  const l = await leg(ed.w[ed.w.length - 1], ll, ed.snap); ed.w = [...ed.w, ll]; ed.legs = [...ed.legs, l];
};
const moveWp = async (i, ll) => { // arrastrar un punto: se recalculan los tramos que lo tocan
  snapshot(); const w = ed.w.slice(); w[i] = ll; const legs = ed.legs.slice();
  if (i > 0) legs[i - 1] = await leg(w[i - 1], ll, legs[i - 1].s);
  if (i < w.length - 1) legs[i] = await leg(ll, w[i + 1], legs[i].s);
  ed.w = w; ed.legs = legs;
};
const insertWp = async (k, ll) => { // estirar la línea: punto nuevo dentro del tramo k
  snapshot(); const s0 = ed.legs[k].s, a = await leg(ed.w[k], ll, s0), b = await leg(ll, ed.w[k + 1], s0);
  const w = ed.w.slice(); w.splice(k + 1, 0, ll); const legs = ed.legs.slice(); legs.splice(k, 1, a, b); ed.w = w; ed.legs = legs;
};
const removeWp = async i => {
  snapshot(); const w = ed.w.slice(), legs = ed.legs.slice();
  if (i === 0) { w.shift(); legs.shift(); } else if (i === w.length - 1) { w.pop(); legs.pop(); }
  else { const n = await leg(w[i - 1], w[i + 1], legs[i - 1].s); w.splice(i, 1); legs.splice(i - 1, 2, n); }
  ed.w = w; ed.legs = legs;
};
/* simplifica el trazo: deja solo los puntos donde cambia de dirección (Douglas-Peucker en metros) */
const simplify = (l, tol) => {
  if (l.length < 3) return l.slice();
  const k = Math.cos(l[0][0] * Math.PI / 180) * 111320, xy = l.map(p => [p[1] * k, p[0] * 110540]), keep = new Uint8Array(l.length); keep[0] = keep[l.length - 1] = 1;
  const st = [[0, l.length - 1]];
  while (st.length) { const [a, b] = st.pop(); let m = -1, md = tol; const [x1, y1] = xy[a], [x2, y2] = xy[b], L2 = (x2 - x1) ** 2 + (y2 - y1) ** 2 || 1;
    for (let i = a + 1; i < b; i++) { const t = Math.max(0, Math.min(1, ((xy[i][0] - x1) * (x2 - x1) + (xy[i][1] - y1) * (y2 - y1)) / L2)), d = Math.hypot(xy[i][0] - x1 - t * (x2 - x1), xy[i][1] - y1 - t * (y2 - y1)); if (d > md) { md = d; m = i; } }
    if (m > 0) { keep[m] = 1; st.push([a, m], [m, b]); } }
  return l.filter((_, i) => keep[i]);
};
/* quita los «ida y vuelta»: tramos que salen y vuelven al mismo punto en menos de 3 km */
const despur = c => {
  const out = []; let i = 0;
  while (i < c.length) {
    out.push(c[i]); let d = 0, cut = -1;
    for (let j = i + 1; j < c.length && d < 3000; j++) { d += hv(c[j - 1], c[j]); if (j > i + 2 && d > 80 && hv(c[i], c[j]) < 25) cut = j; }
    i = cut > 0 ? cut : i + 1;
  }
  return out;
};
/* reparte una ruta calculada de una vez entre sus puntos de paso, y quita los «ida y vuelta» en cada unión */
const splitLegs = (c, W) => {
  const idx = [0]; let k = 0;
  for (let v = 1; v < W.length - 1; v++) { let best = k, bd = Infinity, run = 0; const lim = hv(W[v - 1], W[v]) * 4 + 2000;
    for (let j = k; j < c.length && run < lim; j++) { if (j > k) run += hv(c[j - 1], c[j]); const d = hv(c[j], W[v]); if (d < bd) { bd = d; best = j; } }
    idx.push(best); k = best; }
  idx.push(c.length - 1);
  const legs = []; for (let v = 0; v < idx.length - 1; v++) legs.push(c.slice(idx[v], Math.max(idx[v] + 1, idx[v + 1]) + 1));
  for (let v = 0; v < legs.length - 1; v++) { const a = legs[v], b = legs[v + 1]; let n = 0;
    while (n < a.length - 2 && n < b.length - 2 && hv(a[a.length - 2 - n], b[n + 1]) < 30) n++;
    if (n) { legs[v] = a.slice(0, a.length - n); legs[v + 1] = b.slice(n); } }
  return legs.map(despur);
};
const addStroke = async (line, mpp) => { // trazo a mano: puntos de paso en las curvas del dibujo
  let wp;
  if (ed.snap) {
    const s = simplify(line, Math.max(30, 18 * mpp)); wp = [s[0]];
    for (let i = 1; i < s.length; i++) { const d = hv(s[i - 1], s[i]), n = Math.ceil(d / 3000); for (let k = 1; k < n; k++) wp.push([s[i - 1][0] + (s[i][0] - s[i - 1][0]) * k / n, s[i - 1][1] + (s[i][1] - s[i - 1][1]) * k / n]); wp.push(s[i]); }
  } else { wp = [line[0]]; let acc = 0; for (let i = 1; i < line.length; i++) { acc += hv(line[i - 1], line[i]); if (acc >= 150) { wp.push(line[i]); acc = 0; } } if (hv(wp[wp.length - 1], line[line.length - 1]) > 20) wp.push(line[line.length - 1]); }
  snapshot();
  const W = ed.w.length ? [ed.w[ed.w.length - 1], ...wp] : wp; if (W.length < 2) { ed.w = [W[0]]; return; }
  let legs;
  if (ed.snap) { const c = await gRoute(W, prof2()); legs = splitLegs(c, W).map(p => ({ p, s: true })); }
  else legs = W.slice(1).map((b, i) => ({ p: [[W[i][0], W[i][1], null], ...straight(W[i], b)], s: false }));
  for (const l of legs) await gAlt(l.p);
  ed.w = ed.w.length ? [...ed.w, ...W.slice(1)] : W; ed.legs = [...ed.legs, ...legs];
};
const openEditor = async id => {
  editing = true; ed = { id: id || null, name: '', kind: 'road', snap: true, w: [], legs: [], hist: [], q: Promise.resolve(), draw: false, dirty: false };
  if (id) {
    const m = D['route-' + id] || {}; Object.assign(ed, { name: m.name || '', kind: m.kind || 'road', snap: m.snap !== false });
    let p = D['rpt-' + id]; if (!p && cloud) try { p = await call('docs/rpt-' + id); } catch (e) { p = null; }
    if (p && p.la) { const all = p.la.map((x, i) => [x, p.lo[i], p.el ? p.el[i] : null]), b = p.b || [all.length];
      if (p.w) { ed.w = p.w.map(x => [x[0], x[1]]); ed.legs = b.map((e, i) => ({ p: all.slice(i ? b[i - 1] - 1 : 0, e), s: p.s ? !!p.s[i] : ed.snap })); }
      else { ed.w = [all[0]]; let a = 0, prev = all[0]; for (const e of b) { const sl = all.slice(a, e); a = e; if (!sl.length || (ed.w.length === 1 && !ed.legs.length && sl.length === 1 && sl[0] === all[0])) continue; const q = sl[0] === prev ? sl : [prev, ...sl]; ed.legs.push({ p: q, s: ed.snap }); prev = q[q.length - 1]; ed.w.push([prev[0], prev[1]]); } } } // rutas antiguas
  }
  ui.tab = 'rutas'; draw(); ed.mounted = true; scrollTo(0, 0);
  try { await leaflet(); } catch (e) { $('emap').textContent = 'No se ha podido cargar el mapa.'; return; }
  const L = window.L, el = $('emap'); if (!el) return;
  emap = L.map(el, { scrollWheelZoom: true, doubleClickZoom: false, zoomSnap: .25, wheelPxPerZoomLevel: 90 });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: 'Mapa &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Rutas BRouter · Altitud Open-Meteo' }).addTo(emap);
  ed.line = L.polyline([], { color: cssColor('--c2'), weight: 6, opacity: .9, bubblingMouseEvents: false }).addTo(emap); ed.marks = L.layerGroup().addTo(emap); ed.tmp = L.polyline([], { color: cssColor('--c1'), weight: 4, dashArray: '6 6' }).addTo(emap);
  const all = rPts();
  if (all.length > 1) emap.fitBounds(L.latLngBounds(all.map(p => [p[0], p[1]])), { padding: [20, 20] });
  else { const c = (S.rides.slice().sort((a, b) => b.start - a.start).flatMap(x => x.climbs || []).find(x => x.la0 != null)); if (c) emap.setView([c.la0, c.lo0], 11); else emap.setView([40.42, -3.7], 6); }
  emap.on('click', e => { if (!ed.draw && !ed.noclick) job(() => addTo([e.latlng.lat, e.latlng.lng])); ed.noclick = false; });
  /* estirar la línea: se crea un punto de paso nuevo donde la sueltes */
  ed.line.on('add', () => {}); ed.ghost = L.circleMarker([0, 0], { radius: 8, color: cssColor('--c2'), weight: 3, fillColor: '#fff', fillOpacity: 1, interactive: false });
  const linePath = () => ed.line.getElement();
  const onLine = e => {
    if (e.button > 0 || !ed.legs.length) return; e.stopPropagation(); e.preventDefault();
    const all = rPts(), ll0 = emap.mouseEventToLatLng(e); let bi = 0, bd = Infinity; all.forEach((q, i) => { const d = hv(q, [ll0.lat, ll0.lng]); if (d < bd) { bd = d; bi = i; } });
    let k = 0, n = ed.legs[0].p.length; while (k < ed.legs.length - 1 && bi >= n - 1) { k++; n += ed.legs[k].p.length - 1; }
    const x0 = e.clientX, y0 = e.clientY; let moved = false; emap.dragging.disable(); ed.ghost.setLatLng(ll0).addTo(emap); ed.tmp.setLatLngs([]);
    const mv = ev => { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) moved = true; const ll = emap.mouseEventToLatLng(ev); ed.ghost.setLatLng(ll); ed.tmp.setLatLngs([ed.w[k], ll, ed.w[k + 1]]); };
    const up = ev => { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); document.removeEventListener('pointercancel', up); ed.ghost.remove(); ed.tmp.setLatLngs([]); if (!ed.draw) emap.dragging.enable(); ed.noclick = true; setTimeout(() => ed.noclick = false, 400);
      if (moved && ev.type === 'pointerup') { const ll = emap.mouseEventToLatLng(ev); job(() => insertWp(k, [ll.lat, ll.lng])); } };
    document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up); document.addEventListener('pointercancel', up);
  };
  ed.bindLine = () => { const p = linePath(); if (p && !p.dataset.b) { p.dataset.b = 1; p.addEventListener('pointerdown', onLine); p.style.cursor = 'grab'; } };
  /* modo dibujo: un dedo o el botón izquierdo dibujan; dos dedos, el botón derecho o la rueda mueven y acercan */
  let line = null, pan = null, gest = null, lock = false; const ptr = new Map();
  const cp = e => { const b = el.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  const two = () => { const [a, b] = [...ptr.values()]; return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1 }; };
  const stop = () => { line = null; ed.tmp.setLatLngs([]); };
  el.addEventListener('contextmenu', e => { if (ed.draw) e.preventDefault(); });
  el.addEventListener('pointerdown', e => {
    if (!ed.draw || e.target.closest('.leaflet-control,.leaflet-marker-icon,.leaflet-popup')) return;
    e.preventDefault(); try { el.setPointerCapture(e.pointerId); } catch (x) { /* sin captura */ }
    ptr.set(e.pointerId, cp(e));
    if (e.pointerType === 'mouse' && e.button !== 0) { pan = cp(e); return; }
    if (ptr.size === 1 && !lock) { const ll = emap.mouseEventToLatLng(e); line = [[ll.lat, ll.lng]]; ed.tmp.setLatLngs(line); }
    else if (ptr.size === 2) { stop(); lock = true; gest = two(); } // el segundo dedo cancela el trazo y mueve el mapa
  });
  el.addEventListener('pointermove', e => {
    if (!ed.draw || !ptr.has(e.pointerId)) return; const p = cp(e); ptr.set(e.pointerId, p);
    if (pan) { emap.panBy([pan[0] - p[0], pan[1] - p[1]], { animate: false }); pan = p; return; }
    if (gest && ptr.size >= 2) { const g = two(); emap.panBy([gest.x - g.x, gest.y - g.y], { animate: false }); const dz = Math.log2(g.d / gest.d);
      if (Math.abs(dz) >= .25) { emap.setZoomAround(window.L.point(g.x, g.y), emap.getZoom() + Math.round(dz * 4) / 4, { animate: false }); gest = g; } else gest = { ...g, d: gest.d }; return; }
    if (line) { const ll = emap.mouseEventToLatLng(e), q = [ll.lat, ll.lng]; if (hv(line[line.length - 1], q) > 15) { line.push(q); ed.tmp.addLatLng(q); } }
  });
  const end = e => {
    ptr.delete(e.pointerId);
    if (pan && e.pointerType === 'mouse') { pan = null; return; }
    if (gest && ptr.size < 2) gest = null;
    if (lock) { if (!ptr.size) lock = false; return; } // hasta levantar todos los dedos no se vuelve a dibujar
    if (!line || ptr.size) return; const l = line; stop();
    const z = emap.getZoom(), mpp = 156543 * Math.cos(l[0][0] * Math.PI / 180) / 2 ** z;
    const len = l.reduce((a, q, i) => a + (i ? hv(l[i - 1], q) : 0), 0);
    if (len > 50 && l.length > 1) job(() => addStroke(l, mpp)); else job(() => addTo(l[l.length - 1])); // un toque sin trazo: ruta hasta ahí
  };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  renderRoute();
};
const setDraw = on => { ed.draw = on; const el = $('emap'); if (!emap || !el) return; if (on) { emap.dragging.disable(); emap.touchZoom.disable(); el.style.touchAction = 'none'; el.classList.add('drawing'); } else { emap.dragging.enable(); emap.touchZoom.enable(); el.style.touchAction = ''; el.classList.remove('drawing'); } $('rmode').textContent = on ? 'Dejar de dibujar' : 'Dibujar'; $('rmode').setAttribute('aria-pressed', on); $('rhint').textContent = on ? 'Dibuja con un dedo o el botón izquierdo. Mueve el mapa con dos dedos o el botón derecho, y acerca con los dedos o la rueda.' : 'Toca el mapa para llevar la ruta hasta ahí. Arrastra un punto para moverlo, o la línea para cambiar un tramo.'; };
const gpx = (name, all) => `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Plan ciclista" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata><name>${E.esc(name)}</name></metadata>\n<trk><name>${E.esc(name)}</name><type>cycling</type><trkseg>\n${all.map(p => `<trkpt lat="${p[0].toFixed(6)}" lon="${p[1].toFixed(6)}">${p[2] != null ? `<ele>${p[2].toFixed(1)}</ele>` : ''}</trkpt>`).join('\n')}\n</trkseg></trk>\n</gpx>\n`;
const slug2 = t => (t || 'ruta').normalize('NFD').replace(/[^\w ]/g, '').trim().replace(/ +/g, '-').toLowerCase() || 'ruta';
const routeData = () => {
  let legs = ed.legs.map(l => l.p); const n = legs.reduce((a, p) => a + p.length, 0);
  if (n > 4000) { const k = Math.ceil(n / 4000); legs = legs.map(p => p.filter((_, i) => i % k === 0 || i === p.length - 1)); }
  const all = legs.length ? legs.flatMap((p, i) => i ? p.slice(1) : p) : ed.w.slice(0, 1).map(p => [p[0], p[1], null]), b = []; let c = 0; legs.forEach((p, i) => { c += i ? p.length - 1 : p.length; b.push(c); });
  return { la: all.map(p => +p[0].toFixed(6)), lo: all.map(p => +p[1].toFixed(6)), el: all.map(p => p[2] == null ? null : Math.round(p[2] * 10) / 10), b, w: ed.w.map(p => [+p[0].toFixed(6), +p[1].toFixed(6)]), s: ed.legs.map(l => l.s ? 1 : 0) };
};
/* ---------- traer rutas: enlace de Strava o archivo GPX, TCX o FIT ---------- */
const ent = t => String(t || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&').trim();
const routeText = (t, base) => {
  const f = x => { const v = parseFloat(x); return isFinite(v) ? v : null; }, pts = [];
  for (const tg of ['trkpt', 'rtept']) { const re = new RegExp(`<${tg}\\b([^>]*?)(?:\\/>|>([\\s\\S]*?)<\\/${tg}>)`, 'g'); let m;
    while ((m = re.exec(t))) pts.push([f((/lat\s*=\s*["']([^"']+)/.exec(m[1]) || [])[1]), f((/lon\s*=\s*["']([^"']+)/.exec(m[1]) || [])[1]), f((/<ele>([^<]+)</.exec(m[2] || '') || [])[1])]);
    if (pts.length) break; }
  if (!pts.length) { const re = /<Trackpoint>([\s\S]*?)<\/Trackpoint>/g; let m; while ((m = re.exec(t))) pts.push([f((/<LatitudeDegrees>([^<]+)</.exec(m[1]) || [])[1]), f((/<LongitudeDegrees>([^<]+)</.exec(m[1]) || [])[1]), f((/<AltitudeMeters>([^<]+)</.exec(m[1]) || [])[1])]); }
  const nm = (/<(?:trk|rte|metadata)>[\s\S]*?<name>([\s\S]*?)<\/name>/.exec(t) || /<Name>([\s\S]*?)<\/Name>/.exec(t) || [])[1];
  return { name: ent(nm).slice(0, 80) || base, pts };
};
const routeFile = async f => {
  let b = await f.arrayBuffer(); const u = new Uint8Array(b, 0, Math.min(2, b.byteLength)); if (u[0] === 31 && u[1] === 139) b = await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const n = f.name.toLowerCase().replace(/\.gz$/, ''), base = f.name.replace(/\.gz$/i, '').replace(/\.(gpx|tcx|fit)$/i, '').slice(0, 80);
  if (n.endsWith('.fit')) { const o = E.parse(b), s = 180 / 2147483648; return { name: base, pts: o.rec.filter(r => r[0] != null && r[1] != null).map(r => [r[0] * s, r[1] * s, r[78] != null ? r[78] / 5 - 500 : r[2] != null ? r[2] / 5 - 500 : null]) }; }
  if (!/\.(gpx|tcx)$/.test(n)) throw Error('Ese archivo no es GPX, TCX ni FIT.');
  return routeText(new TextDecoder().decode(b), base);
};
const importRoute = async (name, kind, raw, src) => {
  let a = raw.filter(p => p[0] != null && p[1] != null && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180 && (p[0] || p[1]));
  a = a.filter((p, i) => !i || hv(a[i - 1], p) > .5);
  if (a.length < 2) throw Error('No tiene un trazado con coordenadas.');
  a = simplify(a, 3); if (a.length > 3800) a = simplify(a, 8);
  if (a.length > 3800) { const k = Math.ceil(a.length / 3800); a = a.filter((_, i) => i % k === 0 || i === a.length - 1); }
  a = a.map(p => [p[0], p[1], p[2] == null ? null : p[2]]);
  if (a.some(p => p[2] == null)) { if (cloud) try { await gAlt(a); } catch (e) { /* sin altitud */ } }
  const idx = [0]; let d = 0;
  for (let i = 1; i < a.length; i++) { d += hv(a[i - 1], a[i]); if (d >= 4000 && i < a.length - 1) { idx.push(i); d = 0; } }
  idx.push(a.length - 1);
  const legs = idx.slice(1).map((e, k) => a.slice(idx[k], e + 1)), b = []; let c = 0; legs.forEach((p, i) => { c += i ? p.length - 1 : p.length; b.push(c); });
  const old = ed; ed = { kind }; let st; try { st = routeStats(a); } finally { ed = old; }
  const id = Date.now().toString(36), nm = (name || 'Ruta importada').slice(0, 80);
  put('rpt-' + id, { la: a.map(p => +p[0].toFixed(6)), lo: a.map(p => +p[1].toFixed(6)), el: a.map(p => p[2] == null ? null : Math.round(p[2] * 10) / 10), b, w: idx.map(i => [+a[i][0].toFixed(6), +a[i][1].toFixed(6)]), s: legs.map(() => 1) });
  put('route-' + id, { name: nm, kind, snap: true, km: st ? Math.round(st.km * 10) / 10 : 0, up: st && st.up || 0, date: today, src });
  return id;
};
let sv = null;
const stravaLine = () => { if (!cloud || !cloud.strava) return '<p class="mut">Las que llegan a Intervals por Strava no se pueden traer desde Intervals. Si activas Strava (en Rutas), la app las trae directamente de Strava.</p>'; if (!sv) setTimeout(svState); if (!sv || sv === 'x') return ''; return sv.conectado && sv.act ? '<p class="mut">Si alguna llega a Intervals por Strava, se trae directamente de Strava.</p>' : `<p class="mut">Las que llegan a Intervals por Strava se pueden traer directamente de Strava si das permiso.</p><p><button class="b" data-a="svcon">${sv.conectado ? 'Dar permiso a mis actividades de Strava' : 'Conectar Strava'}</button></p>`; }; // estado de la conexión con Strava: null sin preguntar, 'x' preguntando, u { conectado, nombre }
const svState = async () => { if (!cloud || !cloud.strava || sv) return; sv = 'x'; try { sv = await call('strava/estado'); } catch (e) { sv = { conectado: false, err: e.message }; } if ((ui.tab === 'rutas' && !editing) || ui.tab === 'forma') draw(); };
const rimpMsg = (t, bad) => { const el = $('rims'); if (el) { el.textContent = t; el.style.color = bad ? 'var(--c1)' : ''; } };
const importSec = () => {
  let strava;
  if (!cloud) strava = '';
  else if (!cloud.strava) strava = det('svh', 'Traer rutas con un enlace de Strava', `<p>Para pegar enlaces de Strava hay que activarlo una vez. Son unos 5 minutos y es gratis.</p><p>1. En <b>strava.com/settings/api</b> crea una aplicación. En «Dominio de devolución de llamada de autorización» pon <code>${esc(location.host)}</code>. El resto de campos, lo que quieras.</p><p>2. En Cloudflare, en tu worker, Configuración, Variables y secretos, añade dos secretos: <code>STRAVA_CLIENT_ID</code> con el «ID de cliente» y <code>STRAVA_CLIENT_SECRET</code> con el «Secreto de cliente».</p><p>3. Recarga la app y pulsa «Conectar Strava».</p>`);
  else if (!sv || sv === 'x') strava = '<p class="mut">Comprobando Strava…</p>';
  else if (!sv.conectado) strava = `<p><b>Desde un enlace de Strava</b></p><p>Conecta tu cuenta una vez y luego pega el enlace de cualquier ruta tuya o pública.</p><button class="b p" data-a="svcon">Conectar Strava</button>${sv.err ? `<p class="mut">${esc(sv.err)}</p>` : ''}`;
  else strava = `<p><b>Desde un enlace de Strava</b> <span class="tg ok">Conectado${sv.nombre ? ': ' + esc(sv.nombre) : ''}</span></p>${sv.act ? '' : '<div class="note"><p>Falta un permiso para traer también tus salidas de Strava cuando no llegan por Intervals.</p><button class="b" data-a="svcon" style="border-color:#18171b">Dar permiso a mis actividades</button></div>'}<form id="svf" class="row" style="flex-wrap:nowrap;margin:6px 0"><label for="svu" class="sr">Enlace de la ruta de Strava</label><input id="svu" type="url" inputmode="url" placeholder="https://www.strava.com/routes/…" autocomplete="off" enterkeyhint="go"><button class="b p">Traer</button></form><p class="mut">Funciona con tus rutas y con las públicas de otros. En el móvil: en la ruta de Strava, Compartir, Copiar enlace, y lo pegas aquí. <button class="b s" data-a="svoff" style="min-height:32px;padding:2px 10px;margin-left:4px">Desconectar Strava</button></p>`;
  return `<section class="sec"><h2>Traer una ruta</h2>${strava}<div style="margin-top:14px"><p><b>Desde un archivo</b></p><label class="b" for="rimp" style="display:inline-flex;align-items:center;cursor:pointer">Importar GPX, TCX o FIT</label><input type="file" id="rimp" accept=".gpx,.tcx,.fit,.gz,application/gpx+xml" style="position:absolute;width:1px;height:1px;min-height:0;padding:0;opacity:0"><p class="mut" style="margin-top:8px">Sirve para rutas de Strava, Garmin, Komoot, Wikiloc o tu BiNavi. Se guarda como una ruta tuya, que puedes editar y descargar en GPX.</p></div><p id="rims" role="status" style="font-weight:600;min-height:1.5em;margin-top:6px"></p></section>`;
};
V.rutas = s => {
  if (editing && ed) return `<div class="w"><section class="sec" style="padding-bottom:14px"><div class="row" style="justify-content:space-between"><button class="b s" data-a="rback">← Rutas</button><h1 style="font-size:30px">${ed.id ? 'Editar ruta' : 'Nueva ruta'}</h1></div>
  <div class="gf" style="margin-top:14px"><div><label for="rnm">Nombre</label><input id="rnm" maxlength="80" value="${esc(ed.name)}" placeholder="Por ejemplo, Navacerrada y Cotos"></div><div><label for="rkd">Tipo</label><select id="rkd">${opt({ road: 'Carretera', btt: 'BTT' }, ed.kind)}</select></div></div>
  <label class="ck" style="margin-top:12px"><input type="checkbox" id="rsn"${ed.snap ? ' checked' : ''}><span>Ajustar a ${ed.kind === 'btt' ? 'caminos y pistas' : 'carreteras'}. Si lo quitas, va en línea recta entre los puntos.</span></label></section></div>
  <form id="rsf" class="w row" style="flex-wrap:nowrap;margin-bottom:10px"><label for="rsq" class="sr">Buscar un pueblo o lugar</label><input id="rsq" type="search" placeholder="Buscar un pueblo o lugar" autocomplete="off" enterkeyhint="search"><button class="b">Buscar</button></form><div id="rsr" class="w"></div>
  <div class="emw"><div id="emap" aria-label="Mapa para dibujar la ruta"></div><div class="etb w"><button class="b" id="rmode" data-a="rmode" aria-pressed="false">Dibujar</button><button class="b" id="rundo" data-a="rundo">Deshacer</button><button class="b" id="rclose" data-a="rclose">Volver a la salida</button><button class="b s" id="rclear" data-a="rclear">Borrar todo</button><button class="b s" data-a="rloc">Mi ubicación</button></div></div>
  <div class="w"><p class="mut" id="rhint" style="margin-top:10px">Toca el mapa para llevar la ruta hasta ahí. Arrastra un punto para moverlo, o la línea para cambiar un tramo.</p><p id="rmsg" role="status" style="font-weight:600;min-height:1.5em"></p><div class="k" id="rst" style="margin:6px 0 14px"></div><div class="ch" id="rpf" hidden><svg role="img" aria-label="Perfil de altitud de la ruta"></svg></div><div id="rcl"></div>
  <div class="row" style="margin:20px 0"><button class="b p" id="rsave" data-a="rsave">Guardar ruta</button><button class="b" id="rgpx" data-a="rgpx">Descargar GPX</button>${ed.id ? '<button class="b s" data-a="rdel">Borrar ruta</button>' : ''}</div>
  <p class="mut">El tiempo es una estimación a ritmo de fondo, con tu FTP y tu peso. La altitud viene de un modelo del terreno de 90 m, así que el desnivel real puede variar un poco.</p></div>`;
  if (cloud && cloud.strava && !sv) setTimeout(svState);
  const rs = pick('route').sort((a, b) => (b.date || '') < (a.date || '') ? -1 : 1);
  return `<div class="w"><section class="sec"><div class="row" style="justify-content:space-between"><h1 style="font-size:clamp(34px,6vw,52px)">Rutas</h1><button class="b p" data-a="rnew">Nueva ruta</button></div>
  ${rs.length ? `<table style="margin-top:16px"><tbody>${rs.map(x => `<tr><td><b>${esc(x.name || 'Sin nombre')}</b><br><span class="mut">${x.kind === 'btt' ? 'BTT' : 'Carretera'} · ${x.date ? fd(x.date) : ''}${x.src === 'strava' ? ' · de Strava' : x.src === 'archivo' ? ' · importada' : ''}</span></td><td class="n">${dec(x.km, 1)} km<br><span class="mut">+${x.up || 0} m</span></td><td class="n"><button class="b s" data-a="ropen" data-v="${esc(x.id.slice(6))}">Abrir</button></td></tr>`).join('')}</tbody></table>` : '<p style="margin-top:12px">Todavía no tienes rutas. Pulsa «Nueva ruta», toca el mapa para marcar por dónde quieres ir o dibuja con el dedo, y verás la distancia, el desnivel y las subidas al momento.</p>'}
  <p class="mut" style="margin-top:18px">Cada ruta se descarga en GPX. En la app de iGPSPORT se importa desde Rutas para navegar con el BiNavi, y en Garmin Connect, desde Recorridos para el 1030.</p></section>${importSec()}</div>`;
};
const getTrk = async id => {
  const k = id.slice(5); if (trks[k] !== undefined) return;
  if (D['trk-' + k]) { trks[k] = D['trk-' + k]; return; }
  if (!cloud) { trks[k] = null; return; }
  trks[k] = 'cargando';
  try { trks[k] = await call('docs/trk-' + k); } catch (e) { trks[k] = null; }
  if (ui.tab === 'salida' && ui.ride === id) draw();
};
const mmss = s => s >= 3600 ? Math.floor(s / 3600) + ' h ' + String(Math.floor(s % 3600 / 60)).padStart(2, '0') : Math.round(s / 60) + ' min';
const zbars = (z, names, unit) => { const t = z.reduce((a, x) => a + x, 0) || 1; return `<div class="zb">${z.map((x, i) => `<div class="zr"><span><b>${names[i][0]}</b> ${names[i][1]}<br><span class="mut">${unit[i]}</span></span><span class="zt"><i style="width:${(x / t * 100).toFixed(1)}%;opacity:${(.3 + .7 * i / (z.length - 1)).toFixed(2)}"></i></span><span class="n">${x >= 60 ? mmss(x) : x ? '<1 min' : '–'}<br><span class="mut">${Math.round(x / t * 100)} %</span></span></div>`).join('')}</div>`; };
V.salida = s => {
  const r = D[ui.ride]; if (!r) { ui.tab = 'forma'; return V.forma(s); }
  const p = s.p, q = E.day(s, r.date, false), rv = E.review(r, q, s.rides, p), k = r.ftp || p.ftp, IF = r.np ? r.np / k : null, tk = trks[ui.ride.slice(5)];
  const old = r.v !== E.AV, LB = { bien: 'Bien', ojo: 'Ojo', dato: 'Dato' };
  const fig = [[mmss(r.sec), 'tiempo'], [dec(r.km, 1) + ' km', 'distancia'], [(r.up || 0) + ' m', 'desnivel'], r.np && [r.np + ' W', 'normalizada'], r.avg && [r.avg + ' W', 'media'], IF && [dec(IF, 2), 'IF'], [r.tss, 'carga (TSS)'], r.kj && [r.kj + ' kJ', 'trabajo'], r.hr && [r.hr + ' ppm', 'pulso medio'], r.cad && [r.cad + ' rpm', 'cadencia']].filter(Boolean);
  const bests = [['b15', '15 s'], ['b60', '1 min'], ['b300', '5 min'], ['b1200', '20 min'], ['b3600', '60 min']].filter(([x]) => r[x]);
  const p90 = x => Math.max(0, ...s.rides.filter(y => y.date < r.date && y.date >= E.add(r.date, -90)).map(y => y[x] || 0));
  return `<div class="w"><section class="sec"><button class="b s" data-a="back">← Volver</button>
  <h1 style="font-size:clamp(32px,6vw,50px);margin:16px 0 6px">${r.name ? esc(r.name) : 'Salida del ' + fd(r.date, 1).toLowerCase()}${r.date.slice(0, 4) !== today.slice(0, 4) && !r.name ? ' de ' + r.date.slice(0, 4) : ''}</h1>${r.name ? `<p>${fd(r.date, 1)} de ${r.date.slice(0, 4)}</p>` : ''}
  <p class="mut">${q.race ? 'Carrera: ' + esc(q.race.name) : 'Plan del día: ' + esc(q.ses.title)}${r.ftp ? ` · Calculada con FTP ${r.ftp} W` : ''}</p>
  <div class="k" style="margin:14px 0 6px">${fig.map(f => `<div><span class="big" style="font-size:26px">${f[0]}</span>${f[1]}</div>`).join('')}</div></section>
  <section class="sec"><h2>Qué dice esta salida</h2>${old ? `<div class="note"><p>${r.iid ? 'Esta salida se analizó con una versión anterior. Pulsa «Buscar ahora» o vuelve a traer el historial en Forma para el análisis completo.' : 'Esta salida se analizó con una versión anterior. Vuelve a subir su .FIT en Forma para el análisis completo.'}</p></div>` : ''}<div class="rv">${rv.map(([t, x]) => `<p><b class="${t}">${LB[t]}</b><span>${esc(x)}</span></p>`).join('')}</div></section>
  ${tk && tk.p || tk && tk.h ? `<section class="sec" style="position:relative"><h2>Cómo fue</h2>${tk.p ? `<p class="lg mut"><span><i style="background:var(--c1)"></i>Potencia, W</span></p><div class="ch" id="cp"><svg role="img" aria-label="Potencia a lo largo de la salida"></svg></div>` : ''}${tk.h ? `<p class="lg mut" style="margin-top:12px"><span><i style="background:var(--c2)"></i>Pulso, ppm</span></p><div class="ch" id="chr"><svg role="img" aria-label="Pulso a lo largo de la salida"></svg></div>` : ''}<div class="tip" id="tip2" hidden></div></section>` : tk === 'cargando' ? '<section class="sec"><p class="mut">Cargando la curva…</p></section>' : ''}
  ${tk && tk.rt && !r.virt ? `<section class="sec"><h2>Ruta</h2><div id="map" role="img" aria-label="Mapa de la ruta"></div><p class="mut" style="margin-top:8px">${(r.climbs || []).length ? 'En rojo, las subidas; toca un número para ver su perfil.' : ''}</p></section>` : ''}
  ${tk && tk.el ? `<section class="sec"><h2>Perfil</h2><div class="ch" id="elp"><svg role="img" aria-label="Perfil de altitud de la salida"></svg></div></section>` : ''}
  ${climbSec(r, tk, s)}
  <section class="sec g2">${r.zp ? `<div><h2>Tiempo en zonas de potencia</h2>${zbars(r.zp, E.ZP, E.ZP.map(z => z[3] ? (z[2] ? Math.round(z[2] * k) + '–' : '<') + Math.round(z[3] * k) + ' W' : '>' + Math.round(1.5 * k) + ' W'))}<p class="mut">Sin pedalear: ${r.coast} % del tiempo.</p></div>` : ''}${r.zh ? `<div><h2>Tiempo en zonas de pulso</h2>${zbars(r.zh, E.ZH, E.hrZones(p).map(z => z[2] + '–' + z[3] + ' ppm'))}</div>` : ''}</section>
  ${bests.length ? `<section class="sec"><h2>Mejores potencias</h2><table><thead><tr><th>Duración</th><th class="n">Vatios</th><th class="n">W/kg</th><th class="n">Mejor en 90 días</th></tr></thead><tbody>${bests.map(([x, n]) => { const b = p90(x); return `<tr><td>${n}</td><td class="n">${r[x]}</td><td class="n">${dec(r[x] / p.weight, 2)}</td><td class="n">${r[x] > b && b ? '<b>Nueva marca</b>' : b ? b + ' W' : '–'}</td></tr>`; }).join('')}</tbody></table>${r.sn ? `<p style="margin-top:12px">Arreones detectados: <b>${r.sn}</b>${r.sw ? `. Potencia media los 2 min 30 s siguientes: <b>${r.sw} W</b>, aguante ${r.sk} %` : ''}.</p>` : ''}</section>` : ''}
  <section class="sec"><button class="b s" data-a="delride" data-v="${esc(ui.ride)}">Borrar esta salida</button></section></div>`;
};
let tpts = [];
const rideChart = () => {
  const tk = trks[(ui.ride || '').slice(5)]; tpts = [];
  if (!tk || typeof tk !== 'object') return;
  for (const [id, a, col, lab] of [['cp', tk.p, 'var(--c1)', 'W'], ['chr', tk.h, 'var(--c2)', 'ppm']]) {
    const el = $(id); if (!el || !a) continue; const svg = el.querySelector('svg'), w = svg.clientWidth, h = 170, L = 40, R = 10, T = 8, B = 22, n = a.length;
    const lo = lab === 'ppm' ? Math.max(0, Math.floor((Math.min(...a.filter(x => x > 0)) - 10) / 20) * 20) : 0, hi = Math.ceil(Math.max(...a, 1) / (lab === 'W' ? 100 : 20)) * (lab === 'W' ? 100 : 20), X = i => L + i / Math.max(1, n - 1) * (w - L - R), Y = v => T + (1 - (Math.max(lo, v) - lo) / (hi - lo || 1)) * (h - T - B);
    let g = '', st = lab === 'W' ? (hi > 600 ? 200 : 100) : 20;
    for (let v = lo; v <= hi; v += st) g += `<line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`;
    const tot = n * tk.bin, stp = [600, 900, 1800, 3600, 7200].find(x => tot / x <= 6) || 7200;
    for (let t = stp; t < tot && X(t / tk.bin) < w - R - 28; t += stp) g += `<text x="${X(t / tk.bin)}" y="${h - 5}" text-anchor="middle">${mmss(t).replace(' min', "'")}</text>`;
    if (lab === 'W' && S.p.ftp) g += `<line x1="${L}" x2="${w - R}" y1="${Y(S.p.ftp)}" y2="${Y(S.p.ftp)}" stroke="var(--ink)" stroke-dasharray="4 4"/><text x="${w - R}" y="${Y(S.p.ftp) - 4}" text-anchor="end" fill="var(--ink)">FTP</text>`;
    const d = a.map((v, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1)).join('');
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`); svg.style.height = h + 'px';
    svg.innerHTML = `<g font-size="13" fill="var(--mut)">${g}</g>${lab === 'W' ? `<path d="${d}L${X(n - 1)} ${Y(lo)}L${X(0)} ${Y(lo)}Z" fill="${col}" opacity=".18"/>` : ''}<path d="${d}" fill="none" stroke="${col}" stroke-width="${lab === 'W' ? 1.5 : 2}"/><line class="cx" y1="${T}" y2="${h - B}" stroke="var(--ink)" visibility="hidden"/>`;
    tpts.push({ el, X, L, R, w, n });
  }
};
const rideHover = e => {
  const t = $('tip2'); if (!t) return; const c = e.target.closest && e.target.closest('#cp,#chr'), tk = trks[(ui.ride || '').slice(5)];
  if (!c || !tpts.length) { t.hidden = true; document.querySelectorAll('.cx').forEach(x => x.setAttribute('visibility', 'hidden')); return; }
  const P0 = tpts[0], rc = c.getBoundingClientRect(), i = Math.max(0, Math.min(P0.n - 1, Math.round((e.clientX - rc.left - P0.L) / (P0.w - P0.L - P0.R) * (P0.n - 1))));
  t.textContent = `${mmss(i * tk.bin)}${tk.p ? ' · ' + tk.p[i] + ' W' : ''}${tk.h ? ' · ' + tk.h[i] + ' ppm' : ''}`; t.hidden = false;
  const sec = t.parentElement.getBoundingClientRect(); t.style.top = (rc.top - sec.top - 4) + 'px';
  t.style.left = Math.max(0, Math.min(rc.left - sec.left + P0.X(i) - t.offsetWidth / 2, sec.width - t.offsetWidth)) + 'px';
  for (const q of tpts) { const x = q.el.querySelector('.cx'); x.setAttribute('x1', q.X(i)); x.setAttribute('x2', q.X(i)); x.setAttribute('visibility', 'visible'); }
};
addEventListener('pointermove', rideHover); addEventListener('pointerdown', rideHover);
const ro2 = new ResizeObserver(() => { rideChart(); elChart(); climbCharts(); yearChart(); });

/* ---------- gráfica de forma ---------- */
let pts = null;
const chart = () => {
  const el = $('cv'); if (!el || !S || !S.ser) return; const w = el.clientWidth, h = 280, a = S.ser.filter(x => x.d >= E.add(today, -60)), L = 34, R = 14, T = 22, B = 26;
  const mx = Math.ceil((Math.max(...a.map(x => Math.max(x.ctl, x.atl))) + 8) / 25) * 25, X = i => L + i / (a.length - 1) * (w - L - R), Y = v => T + (1 - v / mx) * (h - T - B), ti = a.findIndex(x => x.d === today);
  const ln = (k, c) => [a.slice(0, ti + 1), a.slice(ti)].map((g, j) => g.length > 1 ? `<path d="${g.map((x, i) => (i ? 'L' : 'M') + X(i + j * ti).toFixed(1) + ' ' + Y(x[k]).toFixed(1)).join('')}" fill="none" stroke="${c}" stroke-width="2" ${j ? 'stroke-dasharray="5 4"' : ''}/>` : '').join('');
  let g = ''; for (let v = 0; v <= mx; v += 25) g += `<line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`;
  let lx = -99; a.forEach((x, i) => { if (E.dow(x.d) === 0 && X(i) - lx > 62 && X(i) < w - 24) { lx = X(i); g += `<text x="${X(i)}" y="${h - 6}" text-anchor="middle">${fd(x.d).slice(4)}</text>`; } });
  g += `<line x1="${X(ti)}" x2="${X(ti)}" y1="${T}" y2="${h - B}" stroke="var(--mut)"/><text x="${X(ti) + (ti < 4 ? 5 : 0)}" y="14" text-anchor="${ti < 4 ? 'start' : 'middle'}">hoy</text>`;
  S.races.forEach(r => { const i = a.findIndex(x => x.d === r.date); if (i > ti) g += `<circle cx="${X(i)}" cy="${h - B}" r="5" fill="var(--ink)"><title>${esc(r.name)}</title></circle>`; });
  el.innerHTML = `<g font-size="13" fill="var(--mut)">${g}</g>${ln('atl', 'var(--c2)')}${ln('ctl', 'var(--c1)')}<line id="cx" y1="${T}" y2="${h - B}" stroke="var(--ink)" visibility="hidden"/>`; pts = { a, X, w, L, R };
};
const ro = new ResizeObserver(chart);
const hover = e => { const t = $('tip'), x = $('cx'); if (!t || !pts) return; const ch = e.target.closest && e.target.closest('#ch'); if (!ch) { t.hidden = true; x && x.setAttribute('visibility', 'hidden'); return; } const r = ch.getBoundingClientRect(), i = Math.max(0, Math.min(pts.a.length - 1, Math.round((e.clientX - r.left - pts.L) / (pts.w - pts.L - pts.R) * (pts.a.length - 1)))), q = pts.a[i], px = pts.X(i); t.textContent = `${fd(q.d)}${q.d > today ? ' (previsto)' : ''}: forma ${Math.round(q.ctl)}, fatiga ${Math.round(q.atl)}`; t.hidden = false; t.style.left = Math.max(0, Math.min(px - t.offsetWidth / 2, pts.w - t.offsetWidth)) + 'px'; x.setAttribute('x1', px); x.setAttribute('x2', px); x.setAttribute('visibility', 'visible'); };
addEventListener('pointermove', hover); addEventListener('pointerdown', hover);

/* ---------- pintar ---------- */
/* ---------- tiempo: Open-Meteo, a través del servidor ---------- */
const WXDEF = { n: 'Badajoz', la: 38.88, lo: -6.97 }, WXFIX = [WXDEF, { n: 'Hervás', la: 40.27, lo: -5.86 }];
let WX = null;
const wxLoc = () => { const w = prof().wx; return w && isFinite(w.la) && isFinite(w.lo) && w.n ? w : WXDEF; };
const wxKey = l => (+l.la).toFixed(2) + ',' + (+l.lo).toFixed(2);
const wxDay = d => WX && WX.k === wxKey(wxLoc()) ? WX.days.find(x => x.d === d) || null : null;
const wxLoad = async () => {
  if (!cloud || wxLoad.busy) return; const l = wxLoc(), k = wxKey(l);
  if (WX && WX.k === k && Date.now() - WX.t < 36e5) return;
  if (wxLoad.f && wxLoad.f.k === k && Date.now() - wxLoad.f.t < 6e5) return;
  wxLoad.busy = true;
  try { const o = await call(`tiempo?la=${l.la}&lo=${l.lo}`); WX = { k, t: Date.now(), days: Array.isArray(o.days) ? o.days : [] }; wxLoad.f = null; }
  catch (e) { wxLoad.f = { k, t: Date.now() }; }
  wxLoad.busy = false;
  const f = document.activeElement; if (ready && (ui.tab === 'hoy' || ui.tab === 'plan') && !(f && main.contains(f) && /INPUT|TEXTAREA|SELECT/.test(f.tagName))) draw();
};
const CUP = '<path d="M7 15h10.5a4 4 0 0 0 .4-8A5.5 5.5 0 0 0 7.3 6 4.5 4.5 0 0 0 7 15z"/>';
const WXI = {
  sun: ['Despejado', '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M2.5 12h2M19.5 12h2M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>'],
  partly: ['Sol y nubes', '<path d="M8 2.5v1.5M2.5 8H4M4.1 4.1l1 1M11.9 4.1l-1 1"/><path d="M5.2 10.8a3.5 3.5 0 0 1 6.3-4.3"/><path d="M9 21h9a3.5 3.5 0 0 0 .3-7 5 5 0 0 0-9.6-.9A3.9 3.9 0 0 0 9 21z"/>'],
  cloud: ['Nublado', '<path d="M7 19h10.5a4 4 0 0 0 .4-8A5.5 5.5 0 0 0 7.3 10 4.5 4.5 0 0 0 7 19z"/>'],
  rain: ['Lluvia', CUP + '<path d="M8.5 18l-1 3M12.5 18l-1 3M16.5 18l-1 3"/>'],
  storm: ['Tormenta', CUP + '<path d="M13 15.5l-2.5 3.5h3.5l-2.5 3.5"/>'],
  snow: ['Nieve', CUP + '<path d="M8 18.5v.01M12 20v.01M16 18.5v.01M10 22v.01M14 22v.01" stroke-width="2.6"/>'],
  fog: ['Niebla', '<path d="M4 8h16M3 12h18M5 16h14M8 20h8"/>'],
  wind: ['Viento fuerte', '<path d="M3 8h10a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7"/>']
};
const wxKind = (c, w) => { if (c == null) return null; const k = c >= 95 ? 'storm' : c >= 71 && c <= 77 || c === 85 || c === 86 ? 'snow' : c >= 51 && c <= 67 || c >= 80 && c <= 82 ? 'rain' : c === 45 || c === 48 ? 'fog' : c === 3 ? 'cloud' : c >= 1 ? 'partly' : 'sun'; return w >= 30 && ['sun', 'partly', 'cloud'].includes(k) ? 'wind' : k; };
const wxIcon = (c, w, cls) => { const k = wxKind(c, w); return k ? `<svg class="wxi${cls ? ' ' + cls : ''}" viewBox="0 0 24 24" role="img" aria-label="${WXI[k][0]}"><title>${WXI[k][0]}</title>${WXI[k][1]}</svg>` : ''; };
const PIN = '<svg class="wxi sm" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg>';
const wxM = x => { const m = x.m || {}; return { c: m.c != null ? m.c : x.c, w: m.w != null ? m.w : x.w, pp: m.pp != null ? m.pp : x.pp, t0: m.t0 != null ? m.t0 : x.tn }; };
const wxPicker = () => { const l = wxLoc(), rec = (prof().wxRecent || []).filter(r => r && r.n && !WXFIX.some(f => wxKey(f) === wxKey(r))); return `<div class="wxp"><p style="margin:0 0 8px">Localidad para la previsión</p><div class="row">${[...WXFIX, ...rec].map(r => `<button class="b" data-a="wxset" data-v="${esc(JSON.stringify({ n: r.n, la: r.la, lo: r.lo }))}" aria-pressed="${wxKey(r) === wxKey(l)}">${esc(r.n)}</button>`).join('')}</div><form id="wxf" class="row" style="flex-wrap:nowrap;margin-top:10px"><label for="wxq" class="sr">Buscar otro pueblo</label><input id="wxq" type="search" placeholder="Buscar otro pueblo" autocomplete="off" enterkeyhint="search"><button class="b">Buscar</button></form><div id="wxr" aria-live="polite"></div></div>`; };
const wxHoy = dt => {
  if (!cloud || E.diff(dt, today) < 0) return '';
  const l = wxLoc(), x = wxDay(dt), far = E.diff(dt, today), failed = wxLoad.f && wxLoad.f.k === wxKey(l);
  let body;
  if (x) { const m = wxM(x); body = `${wxIcon(m.c, m.w, 'big')}<span><b class="wxt">${x.tx}° / ${x.tn}°</b><br>Por la mañana: viento ${m.w} km/h · lluvia ${m.pp == null ? '–' : m.pp} %${far > 6 ? '<br><small>A más de una semana vista: poco fiable</small>' : ''}</span>`; }
  else body = `<span>${failed ? 'No se ha podido cargar el tiempo. Prueba en un rato.' : WX && WX.k === wxKey(l) ? 'Todavía no hay previsión para ese día.' : 'Cargando el tiempo…'}</span>`;
  return `<div class="wx">${body}<button class="b wxl" data-a="wxp" aria-expanded="${!!ui.wxp}" aria-label="Cambiar la localidad del tiempo, ahora ${esc(l.n)}">${PIN}${esc(l.n)} ▾</button></div>${ui.wxp ? wxPicker() : ''}`;
};
const wxWarn = (dt, q, has) => {
  const x = cloud && has && !q.ind && dt >= today ? wxDay(dt) : null; if (!x) return '';
  const m = wxM(x), why = [];
  if (m.pp >= 60 || ['rain', 'storm', 'snow'].includes(wxKind(m.c, 0)) && m.pp >= 40) why.push(`lluvia por la mañana (${m.pp} %)`);
  if (m.w >= 35) why.push(`viento fuerte (${m.w} km/h)`);
  if (m.t0 != null && m.t0 < 3) why.push(`frío (${m.t0} °C)`);
  return why.length ? `<div class="note"><p>En ${esc(wxLoc().n)}: ${why.join(', ')}. ¿La haces en rodillo?</p><button class="b" data-a="ind" style="border-color:#18171b">Hacer en rodillo</button></div>` : '';
};
const wxPlan = d => { const x = wxDay(d); return x ? `<span class="wxs">${wxIcon(x.c, x.w)}${x.tx}°</span>` : ''; };

/* ---------- gimnasio: biblioteca de gym.js ---------- */
const GL = () => window.GymLib;
const gymOwn = () => (D['meta-gymex'] || {}).l || [];
const gymVid = () => (D['meta-gymvid'] || {}).u || {};
const gx = id => GL().byId[id] || (gymOwn().find(x => x.id === id) ? { ...gymOwn().find(x => x.id === id), own: true } : null);
const gymDay = (q, dt, p) => { const g = D['gym-' + dt]; if (g && Array.isArray(g.ex)) return { ex: g.ex.filter(gx), done: (g.done || []).filter(i => g.ex.includes(i)), own: true }; return { ex: q.gym ? E.gymFor(q.gym, p).map(x => x[0]).filter(gx) : [], done: [], own: false }; };
const gymRow = (e, p, mode, on) => {
  const G = GL(), own = gymVid()[e.id] || e.url, did = `gd${mode[0]}-${e.id}`;
  const tag = e.own ? '<span class="tg">Tuyo</span>' : e.warn ? `<span class="tg wa">${p.back ? 'Cuidado con tu espalda' : 'Con precaución'}</span>` : p.back ? '<span class="tg ok">Apto con tu hernia</span>' : '';
  const tec = `<details id="${did}"${ui.open[did] ? ' open' : ''} class="gd"><summary>Cómo se hace</summary><p>${esc(e.tec || 'Sin explicación.')}</p>${e.warn ? `<p><b>Aviso:</b> ${esc(e.warn)}</p>` : ''}${e.own ? '' : `<label for="gv${mode[0]}-${e.id}">Tu vídeo preferido <small>enlace https, opcional</small></label><input id="gv${mode[0]}-${e.id}" type="url" inputmode="url" placeholder="https://www.youtube.com/watch?v=…" value="${esc(gymVid()[e.id] || '')}">`}</details>`;
  const act = mode === 'day' ? `<button class="b s" data-a="gdel" data-v="${e.id}" aria-label="Quitar ${esc(e.n)} de este día">Quitar</button>` : `<button class="b${on ? ' p' : ''}" data-a="gadd" data-v="${e.id}" aria-pressed="${on}">${on ? 'Añadido' : 'Añadir'}</button>${e.own ? `<button class="b s" data-a="gdelown" data-v="${e.id}">Borrar</button>` : ''}`;
  return `<div class="gx${mode === 'day' && on ? ' done' : ''}">${mode === 'day' ? `<button class="gck" data-a="gdone" data-v="${e.id}" aria-pressed="${on}" aria-label="Hecho: ${esc(e.n)}">${on ? '✓' : ''}</button>` : ''}<div class="gs">${e.own ? '' : G.svg(e.pose, 116)}</div><div class="gt"><b>${esc(e.n)}</b><br><span class="mut">${esc(e.dose || '')}</span> ${tag}${tec}<div class="row" style="margin-top:6px"><a class="b s" href="${esc(G.video(e, own))}" target="_blank" rel="noopener noreferrer">Vídeo</a>${act}</div></div></div>`;
};
const gymLib = (p, g) => {
  const G = GL(), sel = ui.gg || [], all = [...G.L, ...gymOwn().map(o => ({ ...o, own: true }))];
  return `<div class="glib" id="glib"><h3 style="margin:22px 0 6px">Biblioteca de ejercicios</h3><p class="mut">Toca uno o varios grupos. Sin ninguno marcado se ven todos. Los vídeos abren YouTube.</p>
  <div class="row" style="gap:8px;margin:8px 0 4px">${G.GROUPS.map(x => `<button class="b s gc" data-a="ggrp" data-v="${x[0]}" aria-pressed="${sel.includes(x[0])}">${x[1]}</button>`).join('')}</div>
  ${G.GROUPS.filter(x => !sel.length || sel.includes(x[0])).map(x => { const l = all.filter(e => e.g === x[0]); return l.length ? `<h3 class="gh">${x[1]}</h3><div class="glst">${l.map(e => gymRow(e, p, 'lib', g.ex.includes(e.id))).join('')}</div>` : ''; }).join('')}
  <div style="margin-top:18px">${det('gnew', 'Añadir un ejercicio propio', `<form id="gnf" class="gf" style="align-items:start"><div style="grid-column:1/-1"><label for="gn-n">Nombre</label><input id="gn-n" maxlength="80" required></div><div><label for="gn-g">Grupo</label><select id="gn-g">${opt(Object.fromEntries(G.GROUPS), sel[0] || 'core')}</select></div><div><label for="gn-d">Cuánto</label><input id="gn-d" maxlength="60" placeholder="3 × 10"></div><div style="grid-column:1/-1"><label for="gn-t">Cómo se hace <small>opcional</small></label><textarea id="gn-t" rows="2" maxlength="600"></textarea></div><div style="grid-column:1/-1"><label for="gn-u">Vídeo <small>enlace https, opcional</small></label><input id="gn-u" type="url" inputmode="url" maxlength="400"></div><div><button class="b p">Guardar ejercicio</button></div></form>`)}</div></div>`;
};
/* aviso de la pulsera en Gimnasio: solo informa, no cambia la rutina guardada */
const gymWell = (s, dt) => {
  const w = s.well; if (!w || !w.lvl || dt !== today || (s.checks[today] || {}).nw) return '';
  const txt = w.lvl === 2 ? 'Poca recuperación (' + w.why.join(', ') + '). Hoy, rutina suave: la mitad de series y nada al límite.' : 'Recuperación justa (' + w.why.join(', ') + '). Hoy, una serie menos en cada ejercicio.';
  return `<p class="tg ${w.lvl === 2 ? 'wa' : 'md'}" style="white-space:normal;display:block">Pulsera: ${esc(txt)} Puedes ignorarlo en Hoy, con «Hoy no tener en cuenta la pulsera».</p>`;
};
const gymSec = (s, q, dt) => {
  if (!GL()) return '';
  const p = s.p, G = GL(), g = gymDay(q, dt, p), lib = ui.gl === dt;
  if (!g.ex.length && !q.gym && !lib) return `<section class="sec" id="gym"><h2>Gimnasio</h2><p>Este día no toca gimnasio en el plan. Si vas, elige los ejercicios.</p><button class="b" data-a="glib">Elegir ejercicios</button></section>`;
  const min = g.ex.reduce((a, id) => a + G.min(gx(id)), 0), nd = g.done.length;
  return `<section class="sec" id="gym"><h2>${q.gym === 'core' && !g.own ? 'Core después de la bici' : 'Gimnasio'}</h2><p>Nada debe doler. Si un ejercicio molesta en la espalda o la pierna, para y quítalo.${p.back ? ' Enséñale la lista a tu fisio antes de empezar.' : ''}</p>${gymWell(s, dt)}
  ${g.ex.length ? `<p><b>${g.ex.length} ejercicios, unos ${min} min</b>${nd ? ` · hechos ${nd} de ${g.ex.length}` : ''}</p><div class="glst">${g.ex.map(id => gymRow(gx(id), p, 'day', g.done.includes(id))).join('')}</div>` : '<p>Todavía no has elegido ejercicios para este día.</p>'}
  <div class="row" style="margin-top:14px"><button class="b${lib ? ' p' : ''}" data-a="glib" aria-expanded="${lib}">${lib ? 'Cerrar la biblioteca' : 'Elegir ejercicios'}</button>${G.ROUTINES.map(r => `<button class="b s" data-a="grut" data-v="${r[0]}">Rutina: ${r[1]}</button>`).join('')}${g.own ? `<button class="b s" data-a="greset">${q.gym ? 'Volver a la lista del plan' : 'Quitar el gimnasio de este día'}</button>` : ''}</div>
  ${lib ? gymLib(p, g) : ''}</section>`;
};
const gymSet = (fn) => { const q = E.day(S, ui.date), g = gymDay(q, ui.date, S.p), o = fn({ ex: [...g.ex], done: [...g.done] }); if (o) put('gym-' + ui.date, o); };

let S = null, late = false;
const draw = () => {
  if (!ready) return; S = state(); if (editing && ed && ed.mounted && $('emap')) return; // el editor de rutas no se repinta entero
  if (!editing && (emap || ed)) { if (emap) emap.remove(); emap = null; ed = null; }
  if (!E.ready(S.p)) ui.tab = 'perfil';
  const f = document.activeElement, id = f && main.contains(f) ? f.id : '';
  document.querySelector('nav').innerHTML = '<b>Plan ciclista</b>' + TABS.map(t => `<button data-a="tab" data-v="${t[0]}"${ui.tab === t[0] || (ui.tab === 'salida' && t[0] === (ui.back || 'forma')) ? ' aria-current="page"' : ''}>${t[1]}</button>`).join('');
  if (lmap) { lmap.remove(); lmap = null; }
  main.innerHTML = V[ui.tab](S);
  for (const k in ui.draft) if ($(k)) $(k).value = ui.draft[k];
  if (id && $(id)) $(id).focus({ preventScroll: true });
  if ($('ch')) { ro.disconnect(); ro.observe($('ch')); chart(); }
  ro2.disconnect(); if ($('ych')) { ro2.observe($('ych')); yearChart(); }
  if ($('cp') || $('chr') || $('elp') || document.querySelector('.cpf')) { ro2.observe($('cp') || $('chr') || $('elp') || document.querySelector('.cpf')); rideChart(); elChart(); climbCharts(); }
  if ($('map')) rideMap();
  if (cloud && (ui.tab === 'hoy' || ui.tab === 'plan')) wxLoad();
  if (cloud && cloud.intervals && ready) wellLoad();
  if (cloud && cloud.withings && ready) wiLoad();
  if (cloud && ready && (ui.tab === 'hoy' || ui.tab === 'perfil')) lvLoad();
};
const go = (t, top = true) => { ui.tab = t; draw(); if (top) scrollTo(0, 0); };
const setP = o => { const was = E.ready(prof()); put('profile', { ...prof(), ...o }); if (!was && E.ready(prof())) { toast('Plan creado. Míralo en Hoy.'); pull(true); } };
const DRAFT = ['rn', 'rd', 'rt', 'rp', 'rm', 'rk', 'ru', 't5', 't20', 'lnote'];
const clear = a => a.forEach(k => delete ui.draft[k]);

/* ---------- guardar archivos ---------- */
let dl = null;
const saveFile = async (name, data) => {
  try {
    if (dl) { await dl.save({ filename: name, data }); toast('Archivo guardado.'); }
    else if (localOnly || cloud) { const a = document.createElement('a'), u = URL.createObjectURL(new Blob([data], { type: name.endsWith('.zip') ? 'application/zip' : name.endsWith('.gpx') ? 'application/gpx+xml' : 'application/json' })); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); toast('Descargado: ' + name); }
    else toast('Aquí no se pueden guardar archivos. Abre la app en el navegador.');
  } catch (e) { if (e.code !== 'declined') toast(e.code === 'host_unavailable' ? 'Esta aplicación no guarda archivos. Abre la página en el navegador.' : 'No se ha podido guardar. Prueba otra vez.'); }
};
const slug = t => t.normalize('NFD').replace(/[^\w ]/g, '').trim().replace(/ +/g, '-').toLowerCase();
const files = (q, p) => { const n = q.date + '-' + slug(q.ses.title); return [[n + '.zwo', E.zwo(q.ses, fd(q.date) + ' ' + q.ses.title)], [n + '.fit', E.fit(q.ses, fd(q.date) + ' ' + q.ses.title, p.ftp)]]; };

/* ---------- acciones ---------- */
const A = {
  tab: v => { if (editing && ed && ed.dirty && !ed.warned) { ed.warned = true; return toast('La ruta no está guardada. Pulsa otra vez para salir sin guardar.'); } editing = false; if (v === 'hoy') ui.date = today; if (v === 'plan') ui.week = null; go(v); },
  go: v => { ui.date = v; clear(['lnote']); draw(); }, open: v => { ui.date = v; clear(['lnote']); go('hoy'); },
  wk: v => { ui.week = v || E.monday(today); draw(); }, jump: v => $(v).scrollIntoView({ behavior: 'smooth' }), all: () => { ui.all = 1; draw(); },
  ck: (v, b) => put('ck-' + today, { ...(D['ck-' + today] || {}), [b.dataset.k]: +v }),
  done: () => { const q = E.day(S, ui.date); put('log-' + ui.date, { done: true, tss: q.ses.tss, kind: q.ses.kind }); },
  skip: () => { const q = E.day(S, ui.date); put('log-' + ui.date, { done: false, tss: 0 }); toast(q.ses.hard ? 'Apuntado. No la recuperes mañana sin más: si quieres moverla, deja un día suave entre sesiones duras.' : 'Apuntado. No hace falta recuperarla.'); },
  unlog: () => { clear(['lnote']); put('log-' + ui.date, null); },
  ind: () => { const d = { ...S.ind }, t = ui.date, on = !d[t]; if (on) d[t] = true; else delete d[t]; for (const k in d) if (k < E.add(today, -180)) delete d[k]; put('meta-rodillo', { d }); toast((on ? 'Marcada para rodillo.' : 'Vuelve a ser de carretera.') + (cloud && cloud.intervals && t >= today ? ' Si ya habías enviado la semana a Intervals, envíala otra vez.' : '')); },
  swap: () => { const a = ui.date, b = $('mv').value, oa = S.ov[a] || { from: a }, ob = S.ov[b] || { from: b }, set = (d, o) => put('ov-' + d, o.from === d ? null : o); set(a, ob); set(b, oa); toast(`Cambiado con el ${fd(b, 1).toLowerCase()}.`); },
  setk: () => { const k = $('kd').value; put('ov-' + ui.date, { kind: k, min: k === 'descanso' || k === 'solo' ? 1 : +$('km').value, gym: k === 'solo' ? 'completo' : null }); scrollTo(0, 0); },
  solo: () => { put('ov-' + ui.date, { kind: 'solo', min: 1, gym: 'completo' }); toast('Hoy solo gimnasio: la lista de ejercicios está abajo.'); scrollTo(0, 0); },
  addact: () => { ui.addact = ui.addact === ui.date ? null : ui.date; draw(); },
  actsave: () => { const t = $('ac-t').value, h = $('ac-h').value, n = ($('ac-n').value || '').trim().slice(0, 80), m = Math.round(+$('ac-m').value || 0); put('act-' + ui.date + '-' + Date.now().toString(36), { t, h, n: n || ACT_T[t] || 'Otra', m: m > 0 && m <= 600 ? m : 0, done: false }); ui.addact = null; toast('Actividad añadida.'); },
  actdone: v => { const a = D[v]; if (a) put(v, { ...a, done: !a.done }); },
  actdel: v => { put(v, null); toast('Actividad quitada.'); },
  reset: () => { const d = ui.date, o = S.ov[d], x = o.from; if (x && S.ov[x] && S.ov[x].from === d) put('ov-' + x, null); put('ov-' + d, null); },
  copy: async () => { try { await navigator.clipboard.writeText($('itext').textContent); toast('Copiado. Pégalo en Intervals.'); } catch (e) { const r = document.createRange(); r.selectNodeContents($('itext')); getSelection().removeAllRanges(); getSelection().addRange(r); toast('Texto seleccionado: cópialo a mano.'); } },
  zip: () => { const q = E.day(S, ui.date); saveFile(q.date + '-' + slug(q.ses.title) + '.zip', E.zip(files(q, S.p))); },
  zipw: () => { const m = ui.week || E.monday(ui.date), f = E.week(S, m).filter(q => q.ses.steps.length).flatMap(q => files(q, S.p)); f.length ? saveFile('semana-' + m + '.zip', E.zip(f)) : toast('Esta semana no hay sesiones que exportar.'); },
  dyold: () => { const to = $('dyto').value; ui.delY = [...new Set(S.rides.map(r => r.date.slice(0, 4)))].filter(y => y <= to).sort(); draw(); },
  dydel: (v, b) => { const ys = ui.delY || []; if (!ys.length) return; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = `¿Seguro? Pulsa otra vez para borrar ${ys.join(', ')}`; b.classList.add('p'); return; } delYears(ys, $('dyskip').checked); },
  dyunskip: () => setP({ skipYears: [] }),
  istop: () => { if (imp) { imp.stop = true; $('fs').textContent = 'Parando…'; } }, pull: () => pull(false), hist: () => { ui.hm = $('hm').value; loadHistory(+ui.hm); }, hstop: () => { hist.stop = true; $('hs').textContent = 'Parando…'; }, logout: async () => { try { await call('logout', 'POST', {}); } catch (e) { /* ya fuera */ } login(); },
  send: async (v, b) => { const j = E.weekJson(E.week(S, ui.week || E.monday(ui.date))), f = i => i.slice(-10) >= today, o = { events: j.events.filter(e => f(e.external_id)), rest: j.rest.filter(f) }; if (!o.events.length && !o.rest.length) return toast('Esa semana ya ha pasado.'); b.disabled = true; try { const r = await call('intervals/semana', 'POST', o); toast(`Enviadas a Intervals: ${r.enviadas} ${r.enviadas === 1 ? 'sesión' : 'sesiones'}.`); } catch (e) { if (!e.login) toast(e.message); } b.disabled = false; },
  jsonw: () => { const m = ui.week || E.monday(ui.date); saveFile('semana-' + m + '.json', JSON.stringify(E.weekJson(E.week(S, m)), null, 1)); },
  excl: v => { setP({ excl: [...S.p.excl, v] }); toast('Quitado. Puedes recuperarlo en Perfil.'); }, incl: v => setP({ excl: S.p.excl.filter(x => x !== v) }),
  ftp: (v, b) => { setP({ ftp: +v, ftpOld: b.dataset.k !== 'alta', ftpDate: today }); toast('FTP actualizado. Las sesiones ya usan el nuevo valor.'); },
  test: () => { const a = +$('t5').value, b = +$('t20').value; if (!(b >= 80 && b <= 600)) return toast('Escribe los vatios de los 20 minutos.'); const f = Math.round(b * .95); clear(['t5', 't20']); put('test-' + today, { date: today, b5: a || null, b20: b, ftp: f }); setP({ ftp: f, ftpOld: false, ftpDate: today }); toast(`FTP nuevo: ${f} W.`); },
  delride: (v, b) => { if (b.dataset.sure) { put('trk-' + v.slice(5), null); put(v, null); ui.tab = 'forma'; draw(); } else { b.dataset.sure = 1; b.textContent = '¿Seguro? Pulsa otra vez'; } },
  ride: v => { ui.ride = v; ui.back = ui.tab; go('salida'); getTrk(v); },
  back: () => go(ui.back || 'forma'),
  edit: v => { clear(DRAFT); ui.edit = v; draw(); $('rf').scrollIntoView({ behavior: 'smooth', block: 'center' }); }, cancel: () => { clear(DRAFT); ui.edit = null; draw(); },
  delrace: (v, b) => { if (b.dataset.sure) { const i = ui.edit; ui.edit = null; clear(DRAFT); put(i, null); } else { b.dataset.sure = 1; b.textContent = '¿Borrar del todo?'; } },
  start: () => { const g = i => +$('f-' + i).value, o = { ...prof(), ftp: g('ftp'), weight: g('weight'), hrMax: g('hrMax'), hrRest: g('hrRest'), planStart: E.monday($('f-planStart').value || E.add(today, 7)) }; if (!E.ready(o)) return toast('Faltan datos: FTP, peso, pulso máximo y en reposo.'); ui.date = today; ui.tab = 'hoy'; setP(o); scrollTo(0, 0); },
  bak: async () => { const o = { ...D }; if (cloud) for (const k of Object.keys(D).filter(x => x.startsWith('route-'))) try { o['rpt-' + k.slice(6)] = await call('docs/rpt-' + k.slice(6)); } catch (e) { /* sin puntos */ } saveFile('plan-ciclista-' + today + '.json', JSON.stringify(o)); },
  wxp: () => { ui.wxp = !ui.wxp; draw(); if (ui.wxp && $('wxq')) $('wxq').focus(); },
  wxset: v => { let r; try { r = JSON.parse(v); } catch (e) { return; } r = { n: String(r.n || '').slice(0, 60), la: Math.round(+r.la * 1e4) / 1e4, lo: Math.round(+r.lo * 1e4) / 1e4 }; if (!r.n || !isFinite(r.la) || !isFinite(r.lo)) return; ui.wxp = false; setP({ wx: r, wxRecent: [r, ...(prof().wxRecent || []).filter(x => x && wxKey(x) !== wxKey(r))].slice(0, 4) }); toast('Previsión de ' + r.n + '.'); },
  glib: () => { const op = ui.gl !== ui.date; ui.gl = op ? ui.date : null; draw(); const el = $(op ? 'glib' : 'gym'); if (el) el.scrollIntoView({ behavior: 'smooth' }); },
  ggrp: v => { const a = new Set(ui.gg || []); a.has(v) ? a.delete(v) : a.add(v); ui.gg = [...a]; draw(); },
  gadd: v => gymSet(g => { if (g.ex.includes(v)) { g.ex = g.ex.filter(x => x !== v); g.done = g.done.filter(x => x !== v); } else g.ex.push(v); return g; }),
  gdel: v => gymSet(g => ({ ex: g.ex.filter(x => x !== v), done: g.done.filter(x => x !== v) })),
  gdone: v => gymSet(g => { g.done = g.done.includes(v) ? g.done.filter(x => x !== v) : [...g.done, v]; return g; }),
  grut: v => { const r = GL().ROUTINES.find(x => x[0] === v); if (!r) return; put('gym-' + ui.date, { ex: r[2].slice(), done: [] }); toast('Rutina cargada: ' + r[1].toLowerCase() + '.'); },
  greset: () => { put('gym-' + ui.date, null); ui.gl = null; },
  gdelown: (v, b) => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '¿Borrar? Pulsa otra vez'; return; } put('meta-gymex', { l: gymOwn().filter(x => x.id !== v) }); toast('Ejercicio borrado de la biblioteca.'); },
  rgo: v => { const x = ed.found && ed.found[+v]; if (x && emap) { emap.setView([x.la, x.lo], 13); $('rsr').innerHTML = ''; $('emap').scrollIntoView({ behavior: 'smooth', block: 'center' }); } },
  svcon: async () => { toast('Abriendo Strava…'); try { const o = await call('strava/conectar', 'POST'); location.href = o.url; } catch (e) { if (!e.login) toast('No se ha podido conectar con Strava: ' + e.message); } },
  svoff: async (v, b) => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '¿Desconectar? Pulsa otra vez'; return; } try { await call('strava/desconectar', 'POST'); } catch (e) { /* da igual */ } sv = null; toast('Strava desconectado.'); draw(); },
  wicon: async () => { toast('Abriendo Withings…'); try { const o = await call('withings/conectar', 'POST'); location.href = o.url; } catch (e) { if (!e.login) toast('No se ha podido conectar con Withings: ' + e.message); } },
  wiupd: () => { toast('Comprobando Withings…'); wiLoad(true); },
  wioff: async (v, b) => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '¿Desconectar? Pulsa otra vez'; return; } try { await call('withings/desconectar', 'POST'); } catch (e) { /* da igual */ } wi = { conectado: false }; toast('Withings desconectado. El peso ya no se actualizará solo.'); draw(); },
  lvgo: async () => { try { lv = await call('vivo/empezar', 'POST', { route: ($('lvr') || {}).value || null }); toast('Seguimiento preparado. En cuanto te muevas, se avisa a tus contactos.'); draw(); } catch (e) { if (!e.login) toast(e.message); } },
  lvend: async (v, b) => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '¿Terminar? Pulsa otra vez'; return; } try { lv = await call('vivo/terminar', 'POST'); toast('Seguimiento terminado.'); draw(); } catch (e) { if (!e.login) toast(e.message); } },
  lvshare: () => lvShare(),
  lvcopy: async () => { try { await navigator.clipboard.writeText(lv.url); toast('Dirección copiada.'); } catch (e) { prompt('Copia la dirección:', lv.url); } },
  lvkey: async (v, b) => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '¿Cambiar? Tendrás que ponerlo en Traccar'; return; } try { lv = await call('vivo/clave', 'POST'); toast('Identificador nuevo: ponlo en Traccar Client.'); draw(); } catch (e) { if (!e.login) toast(e.message); } },
  lvtest: async () => { toast('Enviando correo de prueba…'); try { await call('vivo/probar', 'POST'); toast('Correo de prueba enviado. Si no llega, mira en spam.'); } catch (e) { if (!e.login) toast(e.message); } },
  rnew: () => openEditor(null), ropen: v => openEditor(v),
  rback: () => A.tab('rutas'),
  rmode: () => setDraw(!ed.draw),
  rundo: () => job(async () => { const h = ed.hist.pop(); if (h) { ed.w = h.w; ed.legs = h.legs; } }), rdelwp: v => { emap && emap.closePopup(); job(() => removeWp(+v)); }, rclear: (v, b) => { if (b.dataset.sure) { snapshot(); ed.w = []; ed.legs = []; ed.dirty = true; renderRoute(); b.textContent = 'Borrar todo'; delete b.dataset.sure; } else { b.dataset.sure = 1; b.textContent = '¿Seguro?'; } },
  rclose: () => { if (ed.w.length > 1) job(() => addTo(ed.w[0])); },
  rloc: () => { if (!navigator.geolocation) return toast('Este navegador no da la ubicación.'); navigator.geolocation.getCurrentPosition(p => emap && emap.setView([p.coords.latitude, p.coords.longitude], 13), () => toast('No se ha podido obtener tu ubicación.'), { timeout: 10000 }); },
  rgpx: () => { const all = rPts(); if (all.length > 1) saveFile(slug2(ed.name) + '.gpx', gpx(ed.name || 'Ruta', all)); },
  rsave: async () => { await ed.q; const st = ed.st; if (!st) return; ed.name = $('rnm').value.trim(); if (!ed.name) { $('rnm').focus(); return toast('Ponle un nombre a la ruta.'); } const id = ed.id || Date.now().toString(36), d = routeData(); if (JSON.stringify(d).length > 190000) return toast('La ruta es demasiado larga para guardarla.'); put('rpt-' + id, d); put('route-' + id, { name: ed.name, kind: ed.kind, snap: ed.snap, km: Math.round(st.km * 10) / 10, up: st.up || 0, date: today }); ed.id = id; ed.dirty = false; ed.warned = false; toast('Ruta guardada.'); },
  rdel: (v, b) => { if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = '¿Borrar la ruta? Pulsa otra vez'; return; } put('rpt-' + ed.id, null); put('route-' + ed.id, null); editing = false; ed = null; go('rutas'); },
};
document.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) A[b.dataset.a](b.dataset.v, b); });
document.addEventListener('toggle', e => { if (e.target.id) ui.open[e.target.id] = e.target.open; }, true);
main.addEventListener('input', e => { const t = e.target; if (t.id === 'pain') $('pv').textContent = t.value; if (DRAFT.includes(t.id)) ui.draft[t.id] = t.value; });
const LIM = { ftp: [80, 600], weight: [35, 200], height: [120, 230], age: [12, 99], hrMax: [100, 230], hrRest: [25, 110], prevHours: [0, 40], weightGoal: [40, 180] };
main.addEventListener('change', async e => {
  const t = e.target, i = t.id, k = i.slice(2);
  if (i === 'lv') $('lp').type = t.checked ? 'text' : 'password';
  else if (i === 'pain') put('ck-' + today, { ...(D['ck-' + today] || {}), pain: +t.value });
  else if (t.classList.contains('dy')) { const y = t.value, a = new Set(ui.delY || []); t.checked ? a.add(y) : a.delete(y); ui.delY = [...a].sort(); draw(); }
  else if (i === 'ay') { ui.year = t.value; ui.cmp = null; draw(); }
  else if (i === 'ac') { ui.cmp = t.value; draw(); }
  else if (i === 'gyk' || i === 'gwk') { const v = Math.round(+t.value) || 0, g = goals(), y = $('ay').value; if (v < 0 || v > 100000) return toast('Ese valor no parece correcto.'); if (i === 'gwk') g.week = v; else { g.years = { ...g.years }; if (v) g.years[y] = v; else delete g.years[y]; } put('meta-goals', g); toast(v ? 'Objetivo guardado.' : 'Objetivo quitado.'); }
  else if (i === 'lvm') { const l = t.value.split(/[,;\s]+/).map(x => x.trim()).filter(Boolean), bad = l.filter(x => !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(x)); if (bad.length) return toast('Revisa este correo: ' + bad[0]); setP({ liveMails: [...new Set(l)].slice(0, 10) }); toast(l.length ? 'Contactos guardados.' : 'Sin contactos: no se enviará correo.'); }
  else if (i === 'lvr' && lv && lv.s && lv.s.st !== 'fin') { (async () => { try { lv = await call('vivo/empezar', 'POST', { route: t.value || null }); toast('Ruta del seguimiento cambiada.'); draw(); } catch (e) { if (!e.login) toast(e.message); } })(); }
  else if (/^gv[dl]-/.test(i)) { const id = i.slice(4), u = t.value.trim(), o = { ...gymVid() }; if (u && !GL().okUrl(u)) return toast('Pega un enlace que empiece por https://'); if (u) o[id] = u; else delete o[id]; put('meta-gymvid', { u: o }); toast(u ? 'Vídeo guardado para este ejercicio.' : 'Vuelve a abrir la búsqueda de YouTube.'); }
  else if (i === 'rnm' && ed) { ed.name = t.value; ed.dirty = true; }
  else if (i === 'rkd' && ed) { ed.kind = t.value; ed.dirty = true; t.closest('section').querySelector('#rsn + span').textContent = `Ajustar a ${ed.kind === 'btt' ? 'caminos y pistas' : 'carreteras'}. Si lo quitas, va en línea recta entre los puntos.`; renderRoute(); }
  else if (i === 'rsn' && ed) { ed.snap = t.checked; }
  else if (i === 'flag') put('ck-' + today, { ...(D['ck-' + today] || {}), flag: t.checked });
  else if (i === 'nw') put('ck-' + today, { ...(D['ck-' + today] || {}), nw: t.checked });
  else if (i === 'rpe') put('log-' + ui.date, { ...D['log-' + ui.date], rpe: +t.value || null });
  else if (i === 'lnote') { clear(['lnote']); put('log-' + ui.date, { ...D['log-' + ui.date], note: t.value }); }
  else if (/^d[rm]\d$/.test(i)) { const d = prof().days.map(x => [...x]), n = +i[2]; d[n][i[1] === 'r' ? 0 : 1] = i[1] === 'r' ? t.value : +t.value; if (i[1] === 'r') { if (t.value === 'descanso') d[n][1] = 0; else if (!d[n][1]) d[n][1] = 60; } setP({ days: d }); }
  else if (i.startsWith('f-')) {
    if (k === 'name') setP({ name: t.value.trim().slice(0, 40) });
    else if (k === 'back') setP({ back: t.checked }); else if (k === 'rider') setP({ rider: t.value }); else if (k === 'gym') setP({ gym: +t.value });
    else if (k === 'planStart') { if (t.value) setP({ planStart: E.monday(t.value) }); }
    else { const v = parseFloat(t.value), [a, b] = LIM[k]; if (k === 'weightGoal' && !t.value) setP({ weightGoal: null }); else if (v >= a && v <= b) setP({ [k]: v, ...(k === 'ftp' ? { ftpDate: today } : {}) }); else toast(`Ese valor no parece correcto (entre ${a} y ${b}).`); }
  }
  else if (i === 'rimp') { const f = t.files[0]; t.value = ''; if (!f) return; rimpMsg('Leyendo ' + f.name + '…'); try { const r = await routeFile(f); const id = await importRoute(r.name, 'road', r.pts, 'archivo'); toast('Ruta importada: ' + r.name + '.'); openEditor(id); } catch (e) { rimpMsg('No se ha podido importar: ' + (e.message || 'archivo no válido').replace(/\.?$/, '.'), true); } }
  else if (i === 'ff' || i === 'fd') { const f = [...t.files]; t.value = ''; await importFiles(f); }
  else if (i === 'rest') { try { const o = JSON.parse(await t.files[0].text()), ks = Object.keys(o).filter(x => /^(profile|(race|ov|ck|log|ride|route|rpt|test|meta|gym)-[\w-]+)$/.test(x) && o[x] && typeof o[x] === 'object'); if (!ks.length) throw 0; await restore(o, ks); } catch (x) { if (!x || !x.login) toast(x && x.message && !(x instanceof SyntaxError) ? 'No se ha completado: ' + x.message + ' Vuelve a intentarlo.' : 'Ese archivo no es una copia de esta app.'); } }
});
main.addEventListener('submit', async e => { e.preventDefault();
  if (e.target.id === 'svf') { const u = $('svu').value.trim(); if (!u) return $('svu').focus(); const bt = e.target.querySelector('button'); bt.disabled = true; rimpMsg('Trayendo la ruta de Strava…');
    try { const o = await call('strava/ruta?u=' + encodeURIComponent(u)), r = routeText(o.gpx, o.name); const id = await importRoute(o.name || r.name, o.kind === 'btt' ? 'btt' : 'road', r.pts, 'strava'); toast('Ruta traída de Strava: ' + (o.name || r.name) + '.'); openEditor(id); }
    catch (x) { bt.disabled = false; if (x.login) return; if (x.strava === 'conectar') { sv = null; draw(); } rimpMsg(x.message, true); } return; }
  if (e.target.id === 'wxf') { const q = $('wxq').value.trim(), o = $('wxr'); if (q.length < 2) return; o.textContent = 'Buscando…';
    try { const l = (await call('geo/buscar?q=' + encodeURIComponent(q))).r; o.innerHTML = l.length ? '<div class="row" style="margin-top:8px">' + l.map(x => { const nm = x.n.split(',')[0].trim(); return `<button class="b s" data-a="wxset" data-v="${esc(JSON.stringify({ n: nm, la: x.la, lo: x.lo }))}" style="text-align:left;font-weight:500">${esc(x.n.split(',').slice(0, 3).join(','))}</button>`; }).join('') + '</div>' : '<p style="margin-top:8px">No se ha encontrado ese lugar.</p>'; }
    catch (x) { if (!x.login) o.textContent = 'No se ha podido buscar. Prueba en un rato.'; } return; }
  if (e.target.id === 'gnf') { const g = i => $(i).value.trim(), n = g('gn-n'), u = g('gn-u'); if (!n) return $('gn-n').focus(); if (u && !GL().okUrl(u)) return toast('El vídeo tiene que ser un enlace que empiece por https://'); const l = gymOwn(); if (l.length >= 100) return toast('Has llegado a 100 ejercicios propios.'); put('meta-gymex', { l: [...l, { id: 'u' + Date.now().toString(36), n: n.slice(0, 80), g: g('gn-g'), dose: g('gn-d').slice(0, 60), tec: g('gn-t').slice(0, 600), url: u }] }); ui.open.gnew = false; toast('Guardado en la biblioteca. Pulsa Añadir para ponerlo en este día.'); return; }
  if (e.target.id === 'rsf') { const q = $('rsq').value.trim(), o = $('rsr'); if (q.length < 2 || !emap) return; o.textContent = 'Buscando…';
    try { const l = cloud ? (await call('geo/buscar?q=' + encodeURIComponent(q))).r : (await (await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&accept-language=es&q=' + encodeURIComponent(q))).json()).map(x => ({ n: x.display_name, la: +x.lat, lo: +x.lon }));
      o.innerHTML = l.length ? '<div class="row" style="margin-bottom:10px">' + l.map((x, i) => `<button class="b s" data-a="rgo" data-v="${i}" style="text-align:left;font-weight:500">${esc(x.n.split(',').slice(0, 3).join(','))}</button>`).join('') + '</div>' : '<p>No se ha encontrado ese lugar.</p>'; ed.found = l;
    } catch (x) { o.textContent = 'No se ha podido buscar. Prueba en un rato.'; } return; }
  if (e.target.id === 'lf') { try { await call('login', 'POST', { password: $('lp').value }); main.innerHTML = '<div class="w sec"><p>Cargando tu plan…</p></div>'; await refresh(); pull(true); } catch (x) { if ($('le')) $('le').textContent = x.message; else login(x.message); } return; } if (e.target.id !== 'rf') return; const g = i => $(i).value.trim(), id = ui.edit || 'race-' + Date.now().toString(36); const o = { name: g('rn'), date: g('rd'), type: g('rt'), pri: g('rp'), dur: +g('rm') || 90, km: +g('rk') || null, up: +g('ru') || null }; ui.edit = null; clear(DRAFT); put(id, o); toast('Guardada. El plan ya la tiene en cuenta.'); });
/* copia de seguridad: en bloques, para que quepan años de salidas */
const restore = async (o, ks) => {
  if (hold) return toast('Espera a que termine el historial.');
  hold = true;
  try {
    if (cloud) for (let i = 0; i < ks.length; i += 100) { const b = ks.slice(i, i + 100); toast(`Recuperando ${Math.min(i + 100, ks.length)} de ${ks.length}…`); await call('docs', 'POST', { docs: Object.fromEntries(b.map(k => [k, o[k]])) }); b.forEach(k => D[k] = o[k]); edits++; }
    else { ks.forEach(k => put(k, o[k])); await Promise.all(Object.values(chain)); }
    const n = ks.filter(k => k.startsWith('ride-')).length; toast(`Copia recuperada${n ? `, con ${n} ${n === 1 ? 'salida' : 'salidas'}` : ''}.`);
  } finally { hold = false; if (ready) draw(); }
  pull(true);
};
const addRide = async (b, iid, ftp) => { // true si es nueva
  const u = new Uint8Array(b); if (u[0] === 31 && u[1] === 139) b = await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  return addRideO(E.parse(b), iid, ftp);
};
const addRideO = (o0, iid, ftp, sid) => {
  const r = E.analyse(o0, ftp ? { ...prof(), ftp } : prof()), old = Object.keys(D).find(i => i.startsWith('ride-') && Math.abs(D[i].start - r.start) < 600), tag = { ...(iid ? { iid } : {}), ...(sid ? { sid } : {}) };
  if (old) { const o = D[old], id = o.iid || iid; if (o.v !== E.AV) put(old, id ? { ...r, ...tag, iid: id } : { ...r, ...tag }); else if (iid && !o.iid) put(old, { ...o, iid }); return false; }
  put('ride-' + r.start, { ...r, ...tag }); return true;
};
/* salida de Strava (datos segundo a segundo) al mismo formato que un .FIT */
const stravaRec = j => {
  const t0 = Math.round(j.start / 1000), rec = [], s = 2147483648 / 180;
  for (let i = 0; i < j.time.length; i++) {
    const r = { 253: t0 + j.time[i] - 631065600 }, ll = j.latlng && j.latlng[i];
    if (j.dist && j.dist[i] != null) r[5] = Math.round(j.dist[i] * 100);
    if (ll && ll.length === 2) { r[0] = Math.round(ll[0] * s); r[1] = Math.round(ll[1] * s); }
    if (j.alt && j.alt[i] != null) r[78] = Math.round((j.alt[i] + 500) * 5);
    if (j.watts && j.watts[i] != null) r[7] = Math.round(j.watts[i]);
    if (j.hr && j.hr[i] != null) r[3] = Math.round(j.hr[i]);
    if (j.cad && j.cad[i] != null) r[4] = Math.round(j.cad[i]);
    rec.push(r);
  }
  if (rec.length < 10) throw Error('Esa salida no tiene datos');
  return { rec, ses: [], sport: j.sport };
};
/* las salidas que Intervals no puede dar (llegaron por Strava), directamente de Strava */
const bringStrava = async (from, to, c) => {
  const l = (await call(`strava/actividades?desde=${from}&hasta=${to}`)).salidas, skip = new Set((D['meta-skip'] || {}).ids || []), have = pick('ride').map(r => r.start);
  for (const x of l) {
    if (c.stop) return;
    if (skip.has('s' + x.id) || skipY(x.fecha) || have.some(st => Math.abs(st - (x.start - 631065600)) < 600)) continue;
    try { if (addRideO(stravaRec(await call('strava/actividad/' + x.id)), null, 0, 's' + x.id)) c.n++; }
    catch (e) { if (e.login || e.strava || /conexión|esperar|responde|hablar/.test(e.message)) throw e; c.bad++; put('meta-skip', { ids: [...((D['meta-skip'] || {}).ids || []), 's' + x.id].slice(-3000) }); }
  }
  c.viaS = true;
};
/* importación masiva (exportación de Strava y otros): por tandas, sin repintar en cada salida */
let imp = null;
const csvRows = txt => { const rows = []; let row = [], f = '', q = false; for (let i = 0; i < txt.length; i++) { const c = txt[i]; if (q) { if (c === '"') { if (txt[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; } else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && txt[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; } else f += c; } if (f || row.length) { row.push(f); rows.push(row); } return rows; };
const stravaCsv = txt => { // nombre de archivo → { tipo, nombre }
  const rows = csvRows(txt.replace(/^\uFEFF/, '')), h = (rows[0] || []).map(x => x.trim().toLowerCase()), ft = h.findIndex(x => /^(filename|nombre (del )?archivo)$/.test(x)), ty = h.findIndex(x => /^(activity type|tipo de actividad)$/.test(x)), nm = h.findIndex(x => /^(activity name|nombre de la actividad)$/.test(x));
  const m = new Map(); if (ft < 0 || ty < 0) return m;
  for (const r of rows.slice(1)) if (r[ft]) m.set(r[ft].split('/').pop().toLowerCase(), { bike: /ride|bici|cicl|mtb|gravel|velo/i.test(r[ty]), name: nm >= 0 ? r[nm].slice(0, 120) : '' });
  return m;
};
const readFile = async f => {
  let b = await f.arrayBuffer(); const u = new Uint8Array(b, 0, 2); if (u[0] === 31 && u[1] === 139) b = await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const n = f.name.toLowerCase().replace(/\.gz$/, '');
  if (n.endsWith('.gpx')) return E.parseGPX(new TextDecoder().decode(b));
  if (n.endsWith('.tcx')) return E.parseTCX(new TextDecoder().decode(b).trim());
  return E.parse(b);
};
const importFiles = async list => {
  if (imp && imp.on) return toast('Ya hay una importación en marcha.');
  const csv = list.find(f => /(^|\/)activities\.csv$/i.test(f.webkitRelativePath || f.name)), meta = csv ? stravaCsv(await csv.text()) : new Map();
  const files = list.filter(f => /\.(fit|gpx|tcx)(\.gz)?$/i.test(f.name)); if (!files.length) return toast('No hay archivos .FIT, .GPX ni .TCX en lo elegido.');
  const c = imp = { on: true, i: 0, n: files.length, ok: 0, dup: 0, skip: 0, bad: 0, text: '' }, show = () => { c.text = `${c.on ? `Leyendo ${c.i} de ${c.n}. ` : c.stop ? 'Parado. ' : 'Terminado. '}${c.ok} ${c.ok === 1 ? 'salida añadida' : 'salidas añadidas'}${c.dup ? `, ${c.dup} ya estaban` : ''}${c.skip ? `, ${c.skip} no son de bici` : ''}${c.yr ? `, ${c.yr} de años que no quieres` : ''}${c.bad ? `, ${c.bad} no se han podido leer` : ''}.${c.on ? ' Deja la app abierta.' : ''}`; const e = $('fs'); if (e) e.textContent = c.text; };
  draw(); hold = true;
  const starts = new Map(); for (const k of Object.keys(D)) if (k.startsWith('ride-')) starts.set(Math.round(D[k].start / 600), k);
  const near = s0 => [-1, 0, 1].map(d => starts.get(Math.round(s0 / 600) + d)).find(k => k && Math.abs(D[k].start - s0) < 600);
  let buf = {}, nb = 0; const fresh = [], saved = new Set();
  const flush = async () => { const b = buf; buf = {}; nb = 0; if (!Object.keys(b).length) return; if (cloud) { const ks = Object.keys(b); for (let i = 0; i < ks.length; i += 40) await call('docs', 'POST', { docs: Object.fromEntries(ks.slice(i, i + 40).map(k => [k, b[k]])) }); } Object.assign(D, b); Object.keys(b).forEach(k => saved.add(k)); edits++; if (localOnly) try { localStorage.setItem(LS, JSON.stringify(D)); } catch (e) { throw Error('No queda espacio en este navegador. Usa la versión con servidor para importar tanto.'); } };
  let err = '';
  try {
    for (const f of files) {
      if (c.stop) break; c.i++; if (c.i % 5 === 0) { show(); await new Promise(z => setTimeout(z, 0)); }
      const mt = meta.get(f.name.toLowerCase()); if (mt && !mt.bike) { c.skip++; continue; }
      let o; try { o = await readFile(f); } catch (x) { c.bad++; continue; }
      if (!mt && E.isBike(o) === false) { c.skip++; continue; }
      let r; try { r = E.analyse(o, prof()); } catch (x) { c.bad++; continue; }
      if (skipY(r.date)) { c.yr = (c.yr || 0) + 1; continue; }
      if (near(r.start)) { c.dup++; continue; }
      const { trk, ...sum } = r; if (mt && mt.name) sum.name = mt.name; sum.src = 'archivo';
      const id = 'ride-' + r.start; starts.set(Math.round(r.start / 600), id); D[id] = sum; fresh.push(id); c.ok++;
      if (cloud && trk) { trk.v = E.AV; buf['trk-' + r.start] = trk; nb++; }
      if (nb >= 25) await flush();
    }
    /* las salidas antiguas se recalculan con el FTP que tenías entonces (95 % de tus mejores 20 min de los 3 meses anteriores) */
    const all = Object.keys(D).filter(k => k.startsWith('ride-')).map(k => D[k]).filter(x => x.b1200 || x.b3600).sort((a, b) => a.date < b.date ? -1 : 1);
    for (const id of fresh) { const r = D[id];
      if (r.power && r.date < E.add(today, -42) && r.np) { const from = E.add(r.date, -90), era = all.filter(x => x.date >= from && x.date <= r.date).reduce((a, x) => Math.max(a, Math.round((x.b1200 || 0) * .95), x.b3600 || 0), 0);
        if (era >= 100 && era !== r.ftp) { const k = (r.ftp / era) ** 2; r.tss = Math.round(r.tss * k); r.ftp = era; } }
      buf[id] = r; if (Object.keys(buf).length >= 100) await flush(); }
    await flush();
  } catch (x) { err = x.login ? 'la sesión ha caducado.' : x.message; for (const id of fresh) if (!saved.has(id)) { delete D[id]; c.ok--; } } // lo que no llegó a guardarse no se queda a medias
  c.on = false; hold = false; show(); if (err) c.text = 'Se ha interrumpido: ' + err + ' ' + c.text + ' Si lo repites, sigue donde se quedó.';
  draw();
};
const load = async fs => {
  let ok = 0, dup = 0; const bad = [];
  for (const f of fs) try { if (await addRide(await f.arrayBuffer())) ok++; else dup++; } catch (x) { bad.push(f.name + ': ' + (x.message && /^[A-ZÉ][a-zé]/.test(x.message) && !/Error|offset|bounds/i.test(x.message) ? x.message : 'no se puede leer')); }
  const el = $('fs'); if (el) el.textContent = [ok ? ok + (ok === 1 ? ' salida añadida.' : ' salidas añadidas.') : '', dup ? dup + ' ya estaban.' : '', ...bad].filter(Boolean).join(' ');
};

/* ---------- arranque ---------- */
const note = t => { $('msg').innerHTML = t ? `<div class="note" style="margin-top:12px"><p>${t}</p></div>` : ''; };
const useLocal = () => { localOnly = true; try { D = JSON.parse(localStorage.getItem(LS) || '{}'); } catch (e) { D = {}; } ready = true; note('Los datos se guardan solo en este navegador.'); draw(); };
const boot = async saved => {
  if (saved && saved.ui) ui = { ...ui, ...saved.ui };
  setInterval(() => { if (ui.tab === 'hoy' && lv && lv.s && lv.s.st !== 'fin' && !document.hidden) lvLoad(true); }, 3e4);
  if (location.hash === '#perfil') { ui.tab = 'perfil'; history.replaceState(null, '', location.pathname + location.search); }
  if (location.hash === '#rutas') { ui.tab = 'rutas'; history.replaceState(null, '', location.pathname + location.search); }
  if (!window.claude || !window.claude.use) {
    let r = null; try { r = await fetch('api/docs', { credentials: 'same-origin' }); } catch (e) { /* sin servidor */ }
    if (!r || !/json/.test(r.headers.get('content-type') || '')) return useLocal(); // GitHub Pages o archivo local
    cloud = {}; if (r.status === 401) return login();
    try { await refresh(); if (E.ready(prof()) && !prof().name) setP({ name: 'Íñigo' }); pull(true); } catch (e) { note(esc(e.message)); }
    return;
  }
  claude.use('downloads').then(x => dl = x);
  const tm = setTimeout(() => note(ready ? 'Puede que estos datos no estén al día: no hay conexión.' : 'Está tardando en cargar tus datos. Sigo intentándolo.'), 10000);
  const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]), id = user && await user.id();
  if (!db || !id) { clearTimeout(tm); return useLocal(); }
  col = db.collection('data/users/' + id);
  col.onSnapshot(sn => {
    if (sn.metadata.fromCache && !ready && sn.empty) return;
    if (!sn.metadata.fromCache) { clearTimeout(tm); note(''); }
    const n = {}; sn.docs.forEach(d => n[d.id] = d.data());
    const srt = o => JSON.stringify(Object.keys(o).sort().map(k => [k, Object.entries(o[k]).sort((a, b) => a[0] < b[0] ? -1 : 1)]));
    if (ready && srt(n) === srt(D)) return;
    D = JSON.parse(JSON.stringify(n)); ready = true;
    const f = document.activeElement; if (f && main.contains(f) && /INPUT|TEXTAREA|SELECT/.test(f.tagName) && f.type !== 'checkbox') { late = true; S = state(); } else draw();
  }, () => { clearTimeout(tm); note('Se ha perdido la conexión con tus datos. Vuelve a abrir la app.'); });
};
main.addEventListener('focusout', () => setTimeout(() => { if (late && !main.contains(document.activeElement)) { late = false; draw(); } }, 200));
document.addEventListener('visibilitychange', () => { const t = E.local(); if (!document.hidden && t !== today) { if (ui.date === today) ui.date = t; today = t; draw(); } if (!document.hidden && cloud && ready) Promise.all(Object.values(chain)).then(refresh).then(() => pull(true)).catch(() => {}); });
const hot = window.claude && window.claude.hot;
if (hot && hot.snapshot) hot.snapshot(() => ({ ui }));
if (E.V === 6 && !window.GymLib) main.innerHTML = '<div class="w sec"><h2>Falta un archivo por actualizar</h2><p>Falta gym.js o index.html es antiguo. Sube los dos a la carpeta public de GitHub, espera un par de minutos y recarga. Tus datos están a salvo.</p></div>';
else if (E.V !== 6) main.innerHTML = '<div class="w sec"><h2>Falta un archivo por actualizar</h2><p>app.js y engine.js son de versiones distintas. Sube los dos a la carpeta public de GitHub, espera un par de minutos y recarga. Tus datos están a salvo.</p></div>';
else if (hot && hot.ready) hot.ready(boot); else boot(hot && hot.data);
}
