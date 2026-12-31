/* Página pública del seguimiento en directo. No necesita entrar: el enlace lleva la clave tras la #. */
'use strict';
const tok = (location.hash || '').slice(1).replace(/[^0-9a-f]/g, '');
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const nf = (v, d) => v.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d });
const hhmm = t => new Date(t).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
const dur = s => { const m = Math.round(s / 60); return m >= 60 ? Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') : m + ' min'; };
const hv = (a, b) => { const R = 6371e3, r = Math.PI / 180, dl = (b[0] - a[0]) * r, df = (b[1] - a[1]) * r * Math.cos((a[0] + b[0]) * r / 2); return R * Math.sqrt(dl * dl + df * df); };
let map, lRoute, lDone, me, fitted = false, rt = null, lastIdx = 0, timer;

const prepRoute = r => {
  const p = r.la.map((la, i) => [la, r.lo[i]]), cum = [0], up = [0];
  let e0 = null;
  for (let i = 1; i < p.length; i++) { cum.push(cum[i - 1] + hv(p[i - 1], p[i])); }
  /* subida acumulada desde el inicio, con un umbral de 3 m para no sumar ruido */
  for (let i = 0; i < p.length; i++) { const e = r.el[i]; let u = i ? up[i - 1] : 0; if (e != null) { if (e0 == null) e0 = e; else if (e - e0 >= 3) { u += e - e0; e0 = e; } else if (e < e0) e0 = e; } if (i) up.push(u); }
  return { p, cum, up, km: cum[cum.length - 1] / 1000, upT: up[up.length - 1] };
};
/* punto de la ruta más cercano, buscando primero hacia delante del último para no saltar en las vueltas */
const nearest = pos => {
  const P = rt.p, n = P.length; let best = -1, bd = Infinity;
  const look = (a, b) => { for (let i = Math.max(0, a); i < Math.min(n, b); i++) { const d = hv(pos, P[i]); if (d < bd) { bd = d; best = i; } } };
  look(lastIdx - 20, lastIdx + 400);
  if (bd > 300) look(0, n);
  if (bd > 1000) return null;
  lastIdx = best; return { i: best, d: bd };
};

const render = o => {
  const pts = o.pts || [], name = o.name || 'Tu ciclista', on = o.st !== 'fin', cur = pts.length ? [pts[pts.length - 1][1], pts[pts.length - 1][2]] : null;
  document.title = name + ' · seguimiento en directo';
  $('t').innerHTML = esc(name) + (o.st === 'fin' ? ' ha terminado' : o.st === 'activo' ? ' está rodando' : ' va a salir') + `<span class="live${on && o.st === 'activo' ? ' on' : ''}">${o.st === 'fin' ? 'Terminado' : o.st === 'activo' ? 'En directo' : 'Esperando'}</span>`;
  const lastT = pts.length ? pts[pts.length - 1][0] * 1000 : null, ago = lastT ? Math.max(0, (o.now - lastT) / 1000) : null;
  $('sub').textContent = (o.route ? o.route.name + ' · ' : '') + (lastT ? (ago < 90 ? 'actualizado hace ' + Math.round(ago) + ' s' : 'última posición a las ' + hhmm(lastT)) : 'todavía sin posición');
  if (!map) { map = L.map('map', { zoomControl: true }); L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map); }
  if (o.route && !lRoute) { rt = prepRoute(o.route); lRoute = L.polyline(rt.p, { color: '#8a8a8a', weight: 5, opacity: .8, dashArray: '8 7' }).addTo(map); }
  const done = pts.map(x => [x[1], x[2]]);
  if (lDone) lDone.setLatLngs(done); else lDone = L.polyline(done, { color: '#d4102a', weight: 6 }).addTo(map);
  if (cur) { if (me) me.setLatLng(cur); else me = L.marker(cur, { icon: L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [24, 24], iconAnchor: [12, 12] }), keyboard: false, title: 'Posición actual' }).addTo(map); }
  if (!fitted) { const b = lRoute ? lRoute.getBounds() : done.length ? L.latLngBounds(done) : null; if (b && b.isValid()) { map.fitBounds(b.pad(.08)); fitted = true; } else if (!b) map.setView([40.2, -4], 6); }
  else if (cur && on && !map.getBounds().pad(-.1).contains(cur)) map.panTo(cur);
  /* números */
  let movS = 0, distM = 0, upDone = 0;
  for (let i = 1; i < pts.length; i++) { const a = [pts[i - 1][1], pts[i - 1][2]], b = [pts[i][1], pts[i][2]], d = hv(a, b), dt = pts[i][0] - pts[i - 1][0]; if (dt > 0 && dt < 600 && d / dt > 1.2 && d / dt < 30) { movS += dt; distM += d; } }
  let e0 = null; for (const x of pts) { const e = x[3]; if (e == null) continue; if (e0 == null) e0 = e; else if (e - e0 >= 3) { upDone += e - e0; e0 = e; } else if (e < e0) e0 = e; }
  let html = '';
  if (on && lastT && ago > 600) html += `<p class="warn">Sin señal desde las ${hhmm(lastT)}. Puede ser falta de cobertura; se ve la última posición.</p>`;
  if (o.st === 'esperando') html += '<p>En cuanto empiece a moverse verás aquí su posición.</p>';
  const spd = movS > 120 ? distM / movS * 3.6 : null;
  if (rt && cur) {
    const nr = nearest(cur), doneKm = nr ? rt.cum[nr.i] / 1000 : distM / 1000, remKm = nr ? rt.km - doneKm : null, remUp = nr ? rt.upT - rt.up[nr.i] : null;
    let eta = null;
    if (nr && movS > 300 && o.st !== 'fin') { const eqDone = distM / 1000 + upDone / 100, eqRem = remKm + remUp / 100; if (eqDone > 1) eta = o.now + eqRem / (eqDone / movS) * 1000; }
    html += `<div class="row"><span><b>${nf(doneKm, 1)} km</b> hechos</span><span>${remKm != null ? 'quedan <b>' + nf(Math.max(0, remKm), 1) + ' km</b>' : 'fuera de la ruta prevista'}</span></div><div class="bar"><i style="width:${Math.min(100, doneKm / rt.km * 100).toFixed(1)}%"></i></div>`;
    html += `<div class="k"><div><b>${o.st === 'fin' ? hhmm(o.fin) : eta ? hhmm(eta) : '–'}</b>${o.st === 'fin' ? 'terminó' : 'llegada estimada'}</div><div><b>${remUp != null ? nf(Math.round(remUp), 0) + ' m' : '–'}</b>desnivel que falta</div><div><b>${spd ? nf(spd, 1) : '–'}</b>km/h de media</div><div><b>${movS ? dur(movS) : '–'}</b>en marcha</div></div>`;
  } else if (cur) {
    html += `<div class="k"><div><b>${nf(distM / 1000, 1)} km</b>recorridos</div><div><b>${spd ? nf(spd, 1) : '–'}</b>km/h de media</div><div><b>${movS ? dur(movS) : '–'}</b>en marcha</div><div><b>${nf(Math.round(upDone), 0)} m</b>de subida</div></div>`;
  }
  if (o.st === 'fin') html += `<p style="margin:10px 0 0">El seguimiento terminó a las ${hhmm(o.fin)}. Este enlace deja de funcionar 3 horas después.</p>`;
  $('panel').innerHTML = html;
};
const load = async () => {
  clearTimeout(timer);
  if (!/^[0-9a-f]{32}$/.test(tok)) { $('sub').textContent = ''; $('panel').innerHTML = '<p class="msg">Este enlace no es válido.</p>'; return; }
  try {
    const r = await fetch('api/vivo/ver/' + tok, { cache: 'no-store' }), o = await r.json();
    if (!r.ok) { $('t').textContent = 'Seguimiento en directo'; $('sub').textContent = ''; $('panel').innerHTML = `<p class="msg">${esc(o.error || 'No disponible.')}</p>`; return; }
    render(o);
    if (o.st !== 'fin') timer = setTimeout(load, document.hidden ? 60000 : 15000); else timer = setTimeout(load, 300000);
  } catch (e) { timer = setTimeout(load, 30000); }
};
document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
load();
