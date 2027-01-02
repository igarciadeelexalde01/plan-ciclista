/* Motor del plan: fechas, zonas, sesiones, ajustes, carga, archivos FIT/ZWO. Sin acceso a la pantalla. */
(function (root) {
'use strict';
const E = { V: 6 }; // app.js comprueba esta versión
/* ---------- fechas (cadenas AAAA-MM-DD) ---------- */
const p2 = n => String(n).padStart(2, '0');
E.local = (d = new Date()) => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
const ms = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
E.add = (s, n) => new Date(ms(s) + n * 864e5).toISOString().slice(0, 10);
E.diff = (a, b) => Math.round((ms(a) - ms(b)) / 864e5);
E.dow = s => (new Date(ms(s)).getUTCDay() + 6) % 7; // 0 = lunes
E.monday = s => E.add(s, -E.dow(s));

/* ---------- zonas ---------- */
E.ZP = [['Z1', 'Recuperación', 0, .55], ['Z2', 'Fondo', .56, .75], ['Z3', 'Tempo', .76, .90], ['Z4', 'Umbral', .91, 1.05], ['Z5', 'VO2máx', 1.06, 1.20], ['Z6', 'Anaeróbico', 1.21, 1.50], ['Z7', 'Esprint', 1.51, null]];
E.ZH = [['Z1', 'Muy suave', .50, .60], ['Z2', 'Fondo', .60, .70], ['Z3', 'Tempo', .70, .80], ['Z4', 'Umbral', .80, .90], ['Z5', 'Máximo', .90, 1]];
E.hrZones = p => E.ZH.map(([z, n, a, b]) => [z, n, Math.round(p.hrRest + a * (p.hrMax - p.hrRest)), Math.round(p.hrRest + b * (p.hrMax - p.hrRest))]);

/* ---------- perfil por defecto (sin datos personales) ---------- */
E.ROLES = { descanso: 'Descanso', dura1: 'Dura 1: subidas', dura2: 'Dura 2: arreones', suave: 'Rodaje suave', gym: 'Gimnasio y bici suave', fondo: 'Fondo', larga: 'Salida larga' };
E.defaults = () => ({
  name: '', age: null, weight: null, height: null, ftp: null, ftpDate: '', ftpOld: true, hrMax: null, hrRest: null,
  rider: 'todo', back: false, gym: 1, prevHours: 8, planStart: '', weightGoal: null, excl: [],
  days: [['descanso', 0], ['dura1', 90], ['suave', 120], ['gym', 60], ['dura2', 90], ['fondo', 150], ['larga', 210]]
});
E.ready = p => !!(p && p.ftp > 0 && p.weight > 0 && p.hrMax > 0 && p.hrRest > 0 && p.planStart);

/* ---------- sesiones ----------
   paso: {d: segundos, lo, hi: fracción del FTP, n: nombre, i: w|a|r|c, ramp, max}   repetición: {r, s:[pasos]} */
const st = (d, lo, hi, n, i = 'a', x = {}) => ({ d, lo, hi, n, i, ...x });
const rep = (r, s) => ({ r, s });
const len = a => a.reduce((t, x) => t + (x.r ? x.r * len(x.s) : x.d), 0);
E.len = len;
E.flat = a => a.flatMap(x => x.r ? Array.from({ length: x.r }, () => x.s).flat() : [x]);
const warm = (m = 15) => [st((m - 5) * 60, .45, .75, 'Calentamiento', 'w', { ramp: 1 }), rep(3, [st(40, .95, 1, 'Activación'), st(60, .5, .55, 'Suave', 'r')])];
const cool = (s = 600) => st(s, .40, .58, 'Vuelta a la calma', 'c', { ramp: -1 });
/* main(n) devuelve los pasos con n series; se quitan series hasta que cabe */
function fit(min, n, main, nMin = 1) {
  const T = min * 60, W = warm();
  let m = main(n);
  while (len(W) + len(m) + 420 > T && n > nMin) m = main(--n);
  let left = T - len(W) - len(m);
  const out = [...W, ...m];
  if (left > 1080) { out.push(st(left - 600, .60, .70, 'Fondo')); left = 600; }
  out.push(cool(Math.max(300, left)));
  return { steps: out, n };
}
const L = (o, n, lo) => o.light ? Math.max(lo, n - 1) : n;
const K = E.K = {
  descanso: { t: 'Descanso', f: 0, b: () => [], why: 'Hoy toca recuperar. Es parte del plan, no un hueco.' },
  solo: { t: 'Solo gimnasio', f: 0, b: () => [], why: 'Hoy solo gimnasio: nada de bici. La lista de ejercicios está abajo.' },
  suave: { t: 'Rodaje suave', f: 0, b: (m) => [st(600, .45, .62, 'Entrar en calor', 'w', { ramp: 1 }), st(m * 60 - 900, .58, .68, 'Rodaje'), cool(300)], why: 'Suma kilómetros sin gastar lo que necesitas para las sesiones duras.' },
  recuperacion: { t: 'Recuperación', f: 0, b: (m) => [st(m * 60, .42, .55, 'Muy suave', 'r')], why: 'Soltar piernas. Si dudas, ve más despacio.' },
  fondo: { t: 'Fondo', f: 0, b: (m) => [st(900, .45, .65, 'Entrar en calor', 'w', { ramp: 1 }), st(m * 60 - 1500, .62, .74, 'Fondo'), cool()], why: 'Base aeróbica: cuanto mejor sea, antes te recuperas de cada arreón.' },
  fondosprint: { t: 'Fondo con esprints', f: 0, b: (m, o) => { const n = L(o, 6, 4); const r = rep(n, [st(10, 1.8, 2.3, 'Esprint', 'a', { max: 1 }), st(290, .58, .66, 'Suave', 'r')]); return [st(900, .45, .65, 'Entrar en calor', 'w', { ramp: 1 }), st(1200, .62, .72, 'Fondo'), r, st(Math.max(600, m * 60 - 2700 - len([r])), .62, .72, 'Fondo'), cool()]; }, why: 'Mantiene tu punta con muy poco coste. Esprints con cadencia alta, no atrancado.' },
  larga: { t: 'Salida larga', f: 0, b: (m) => [st(900, .45, .65, 'Entrar en calor', 'w', { ramp: 1 }), st(m * 60 - 1500, .60, .74, 'Fondo'), cool()], why: 'Resistencia. Come desde la primera media hora y guarda algo para el final.' },
  largafin: { t: 'Larga con final fuerte', f: 1, b: (m, o) => { const n = L(o, o.n || 3, 2), d = (o.d || 10) * 60, r = rep(n, [st(d, .86, .92, 'Ritmo'), st(300, .55, .62, 'Suave', 'r')]); return [st(900, .45, .65, 'Entrar en calor', 'w', { ramp: 1 }), st(m * 60 - 1500 - len([r]), .60, .72, 'Fondo'), r, cool()]; }, why: 'Trabaja el ritmo con las piernas ya cansadas, como al final de una carrera.' },
  test: { t: 'Test de 5 y 20 minutos', f: 1, b: (m) => { const a = [...warm(20), st(300, .55, .6, 'Suave', 'r'), st(300, 1.06, 1.25, '5 min a tope', 'a', { max: 1, e: 1.12 }), st(600, .5, .58, 'Suave', 'r'), st(1200, .95, 1.1, '20 min a tope', 'a', { max: 1, e: 1.02 })]; return [...a, cool(Math.max(600, m * 60 - len(a)))]; }, why: 'Tus zonas dependen de este número. Mejor en rodillo o en un puerto constante, con el modo ERG apagado.' },
  umbral: { t: 'Umbral para subir', f: 1, b: (m, o) => fit(m, L(o, o.n || 3, 2), n => [rep(n, [st((o.d || 10) * 60, .93, .99, 'Umbral'), st(300, .5, .58, 'Suave', 'r')])], 2).steps, why: 'Sube la potencia que puedes sostener en un puerto. Sentado y a más de 80 pedaladas por minuto.' },
  vo2: { t: 'VO2máx', f: 1, b: (m, o) => fit(m, L(o, o.n || 5, 3), n => [rep(n, [st((o.d || 4) * 60, 1.06, 1.14, 'Fuerte'), st((o.d || 4) * 60, .45, .55, 'Suave', 'r')])], 3).steps, why: 'Sube tu techo. Con más techo, el ritmo de subida te cuesta menos.' },
  overunder: { t: 'Por encima y por debajo', f: 1, b: (m, o) => fit(m, L(o, 3, 2), n => Array.from({ length: n }, () => [rep(4, [st(60, 1.05, 1.1, 'Por encima'), st(120, .88, .93, 'Por debajo')]), st(300, .5, .58, 'Suave', 'r')]).flat(), 2).steps, why: 'Aprendes a recuperar sin bajar del ritmo, que es lo que pasa en una subida con cambios.' },
  arreones: { t: 'Aguantar tras el arreón', f: 1, b: (m, o) => fit(m, L(o, o.n || 3, 1), n => Array.from({ length: n }, () => [rep(4, [st(15, 1.6, 1.9, 'Arreón'), st(165, .86, .92, 'Aguantar')]), st(360, .5, .58, 'Suave', 'r')]).flat(), 1).steps, why: 'Tu objetivo número uno: arreón y vuelta directa al ritmo, sin dejar de pedalear.' },
  t3015: { t: '30/15', f: 1, b: (m, o) => fit(m, L(o, 3, 2), n => Array.from({ length: n }, () => [rep(10, [st(30, 1.15, 1.25, 'Fuerte'), st(15, .45, .55, 'Suave', 'r')]), st(300, .5, .58, 'Suave', 'r')]).flat(), 2).steps, why: 'Muchos minutos cerca del máximo con descansos muy cortos, como en XCO.' },
  activacion: { t: 'Activación', f: 0, b: (m) => { const r = rep(3, [st(60, .95, 1.05, 'Alegre'), st(180, .5, .58, 'Suave', 'r')]); return [st(900, .45, .68, 'Entrar en calor', 'w', { ramp: 1 }), r, st(Math.max(300, m * 60 - 1200 - len([r])), .56, .64, 'Rodaje'), cool(300)]; }, why: 'Despierta las piernas sin cansarlas.' }
};
E.make = (kind, min, o = {}) => {
  if (kind === 'largafin' && min < 105) kind = 'larga';
  if (kind === 'fondosprint' && min < 80) kind = 'fondo';
  const d = K[kind], s = min > 0 || kind === 'test' ? d.b(Math.max(min, kind === 'test' ? 85 : 25), o) : [];
  return { kind, title: d.t, hard: !!d.f, why: d.why, steps: s, min: Math.round(len(s) / 60), ...load(s) };
};
const pw = x => x.e || (x.lo + x.hi) / 2;
function load(steps) {
  const a = [];
  for (const x of E.flat(steps)) for (let i = 0; i < x.d; i++) a.push(x.ramp ? (x.ramp > 0 ? x.lo + (x.hi - x.lo) * i / x.d : x.hi - (x.hi - x.lo) * i / x.d) : pw(x));
  const np = E.np(a);
  return { if: np, tss: Math.round(a.length / 3600 * np * np * 100) };
}
E.np = a => {
  if (!a.length) return 0;
  if (a.length < 30) return a.reduce((x, y) => x + y, 0) / a.length;
  let s = 0, q = 0, n = 0;
  for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= 30) s -= a[i - 30]; if (i >= 29) { q += (s / 30) ** 4; n++; } }
  return (q / n) ** .25;
};

/* ---------- gimnasio ---------- */
E.GYM = [
  ['bici', 'Calentar', '8 min de bici suave', 'Espalda cómoda, sin prisa.', 'core'],
  ['birddog', 'Bird dog', '3 × 6 por lado, 8 s cada una', 'Lumbar neutra. Que la cadera no gire.', 'core'],
  ['lateral', 'Plancha lateral', '3 × 20-30 s por lado', 'De rodillas si notas la espalda.', 'core'],
  ['deadbug', 'Dead bug', '3 × 8 por lado', 'Zona lumbar estable contra el suelo. Recorrido corto al principio.', 'core'],
  ['pallof', 'Press Pallof en polea', '3 × 10 por lado', 'Resiste el giro, no lo provoques.', 'core'],
  ['puente', 'Puente de glúteo', '3 × 10', 'Sube con el glúteo, sin arquear la espalda.', 'pierna'],
  ['prensa', 'Prensa de piernas', '3 × 10, dejando 3 en la recámara', 'Recorrido corto: la pelvis no se despega del respaldo.', 'pierna'],
  ['stepup', 'Subida al cajón', '3 × 8 por pierna', 'Cajón bajo, mancuernas ligeras o sin peso.', 'pierna'],
  ['femoral', 'Curl femoral tumbado', '3 × 10', 'Para si tira hacia la pierna.', 'pierna'],
  ['remo', 'Remo con pecho apoyado', '3 × 10', 'Con apoyo, la lumbar descansa.', 'torso'],
  ['jalon', 'Jalón al pecho', '2 × 10', 'Sin echarte hacia atrás.', 'torso']
];
E.gymFor = (mode, p) => E.GYM.filter(g => !(p.excl || []).includes(g[0]) && (mode === 'completo' || g[4] === 'core'));

/* ---------- plan ---------- */
E.PHASE = {
  previa: ['Antes de empezar', 'Rueda suave y llega descansado al lunes.', .8],
  test: ['Test y adaptación', 'Medir de dónde partes y coger ritmo.', .85],
  carga: ['Carga: umbral y subidas', 'Subir la potencia que sostienes en un puerto.', 1],
  descarga: ['Descarga', 'Menos volumen para asimilar lo anterior.', .6],
  especifico: ['Específico: arreones', 'Cambios de ritmo y esfuerzo de carrera.', 1],
  afinar: ['Afinar', 'Baja el volumen, se mantiene la chispa.', .75],
  competicion: ['Competición', 'Mantener la forma y cuidar cada carrera.', 1]
};
const SEQ = ['test', 'carga', 'carga', 'descarga', 'especifico', 'afinar'];
E.phase = (p, date) => {
  const w = Math.floor(E.diff(date, E.monday(p.planStart)) / 7);
  if (w < 0) return { w, key: 'previa', c: 0 };
  if (w < 6) return { w, key: SEQ[w], c: w };
  const c = (w - 6) % 4;
  return { w, key: c === 3 ? 'descarga' : 'competicion', c };
};
const H1 = [['test'], ['umbral', { n: 3, d: 10 }], ['vo2', { n: 5, d: 4 }], ['activacion'], ['t3015'], ['vo2', { n: 4, d: 3 }]];
const H2 = [['arreones', { n: 2 }], ['arreones', { n: 2 }], ['overunder'], ['test'], ['arreones', { n: 3 }], ['arreones', { n: 2 }]];
const C1 = [['umbral', { n: 3, d: 12 }], ['vo2', { n: 5, d: 4 }], ['overunder'], ['activacion']];
const C2 = [['arreones', { n: 3 }], ['t3015'], ['arreones', { n: 3 }], ['test']];
const FIN = { 1: { n: 2, d: 10 }, 2: { n: 3, d: 10 }, 4: { n: 3, d: 12 } };
function base(p, date) {
  const [role, m0] = p.days[E.dow(date)], ph = E.phase(p, date), f = E.PHASE[ph.key][2], w = ph.w;
  const min = Math.round(m0 * f / 5) * 5, comp = w >= 6;
  let r = ['descanso'], mm = min;
  if (m0 > 0) {
    if (role === 'suave') r = ['suave'];
    if (role === 'gym') r = ['recuperacion'];
    if (role === 'fondo') r = [[1, 4].includes(w) || (comp && ph.c < 3 && w % 2 === 1) ? 'fondosprint' : 'fondo'];
    if (role === 'larga') { const o = comp ? (ph.c < 3 ? { n: 2, d: 15 } : null) : FIN[w]; r = o ? ['largafin', o] : ['larga']; }
    if (role === 'dura1') { r = w < 0 ? ['suave'] : comp ? C1[ph.c] : H1[w]; }
    if (role === 'dura2') { r = w < 0 ? ['suave'] : comp ? C2[ph.c] : H2[w]; }
    if (role.startsWith('dura') && K[r[0]].f) mm = Math.max(min, Math.min(m0, 75));
  }
  let gym = null;
  if (w >= 0 && p.gym > 0) { if (role === 'gym') gym = 'completo'; else if (p.gym > 1 && role === 'dura1') gym = 'core'; }
  return { kind: r[0], o: r[1] || {}, min: mm, gym };
}
const PR = { A: 3, B: 2, C: 1 };
E.raceLoad = r => { const h = (r.dur || 90) / 60, i = { xco: .95, xcm: .8, ruta: .85, cri: 1, marcha: .72 }[r.type] || .82; return Math.round(h * i * i * 100); };
/* s = {p, races, ov, checks, logs, tsb} */
E.day = (s, date, adjust = true) => {
  const p = s.p, ph = E.phase(p, date), ov = (s.ov || {})[date], msg = [];
  let b = ov && ov.kind ? { kind: ov.kind, o: {}, min: ov.min || p.days[E.dow(date)][1] || 60, gym: ov.gym || null } : base(p, ov && ov.from ? ov.from : date);
  const races = s.races || [], race = races.filter(r => r.date === date).sort((a, z) => PR[z.pri] - PR[a.pri])[0];
  const out = { date, ph, moved: !!ov, race: null };
  if (race) return { ...out, race, gym: null, ses: { kind: 'carrera', title: race.name, hard: true, why: race.pri === 'A' ? 'Día grande. Nada nuevo: lo que has entrenado.' : race.pri === 'B' ? 'Carrera importante, sin vaciarte si no hace falta.' : 'Carrera como entrenamiento de calidad.', steps: [], min: race.dur || 90, tss: E.raceLoad(race), if: 0 }, msg };
  if (!(ov && ov.kind)) for (const r of races) {
    const d = E.diff(r.date, date), hard = K[b.kind].f;
    if (d === 1) { b = r.pri === 'C' ? { kind: b.kind === 'descanso' ? 'descanso' : 'suave', o: {}, min: Math.min(b.min, 60), gym: null } : { kind: 'activacion', o: {}, min: 45, gym: null }; msg.push(`Mañana corres ${r.name}.`); break; }
    if (d === 2 && r.pri !== 'C' && (hard || b.min > 60 || b.gym)) { b = { kind: 'recuperacion', o: {}, min: 45, gym: null }; msg.push(`Dos días para ${r.name}: se guarda la fuerza.`); break; }
    if (d > 2 && d <= 7 && r.pri === 'A') { b = { ...b, min: Math.round(b.min * .65 / 5) * 5, o: { ...b.o, light: true }, gym: b.gym ? 'core' : null }; if (b.kind === 'largafin' || b.kind === 'test') b.kind = b.kind === 'test' ? 'activacion' : 'larga'; if (K[b.kind].f) b.min = Math.max(b.min, 60); msg.push(`Semana de ${r.name}: menos volumen.`); break; }
    if (d === -1) { if (b.kind !== 'descanso') b = { kind: 'recuperacion', o: {}, min: Math.min(b.min, 60), gym: null }; msg.push(`Ayer corriste ${r.name}.`); break; }
    if (d === -2 && r.pri !== 'C' && hard) { b = { kind: 'suave', o: {}, min: Math.min(b.min, 90), gym: b.gym ? 'core' : null }; msg.push('Todavía recuperando la carrera.'); break; }
  }
  /* semana anterior a medias */
  const mon = E.monday(date), wk = (s.weekDone || {})[E.add(mon, -7)];
  if (ph.w > 0 && wk != null && wk < .6 && b.min > 0) { b = { ...b, min: Math.round(b.min * .85 / 5) * 5 }; if (K[b.kind].f) b.min = Math.max(b.min, 60); msg.push('La semana pasada se quedó a medias: esta va un poco más corta.'); }
  /* estado de hoy */
  let stop = false;
  const c = adjust && (s.checks || {})[date];
  if (c) {
    const v = [c.sleep, c.legs, c.mood].filter(x => x > 0), sc = v.length ? v.reduce((a, z) => a + z, 0) / v.length : 4, pain = c.pain || 0;
    if (c.flag) { b = { kind: 'descanso', o: {}, min: 0, gym: null }; stop = true; }
    else if (pain >= 7) { b = { kind: 'descanso', o: {}, min: 0, gym: null }; msg.push('Dolor alto: hoy descanso. Si mañana sigue igual, habla con tu fisio o tu médico.'); }
    else {
      if (pain >= 4) { if (b.gym) { b.gym = 'core'; msg.push('Por el dolor, en el gimnasio solo core, y solo lo que no moleste.'); } if (K[b.kind].f || b.kind === 'fondosprint') { b = { ...b, kind: 'suave', o: {}, min: Math.min(b.min, 90) }; msg.push('Por el dolor, la sesión dura pasa a rodaje suave.'); } }
      if (sc < 2.5) { if (b.min > 0) { b = { ...b, kind: K[b.kind].f || b.kind === 'fondosprint' ? 'suave' : b.kind, o: {}, min: Math.max(40, Math.round(b.min * .65 / 5) * 5) }; msg.push('Vas muy cargado: hoy suave y más corto.'); } if (b.gym) b.gym = 'core'; }
      else if (sc < 3.3 && (K[b.kind].f || b.kind === 'fondosprint')) { if (b.kind === 'largafin') { b = { ...b, kind: 'larga' }; msg.push('No vas del todo fresco: la larga se queda sin final fuerte.'); } else if (b.kind === 'test') msg.push('Para el test conviene ir fresco. Si puedes, muévelo uno o dos días.'); else { b = { ...b, o: { ...b.o, light: true } }; msg.push('No vas del todo fresco: una serie menos.'); } }
    }
  }
  /* pulsera (sueño, pulso en reposo, VFC): solo hoy, y si no lo has desactivado */
  const w = adjust && date === s.today && !stop && s.well && s.well.lvl && !(c && c.nw) && b.min > 0 ? s.well : null;
  if (w) {
    const why = w.why.join(', ');
    if (w.lvl >= 2 && (K[b.kind].f || b.kind === 'fondosprint')) { b = { ...b, kind: 'suave', o: {}, min: Math.min(b.min, 90) }; msg.push(`La pulsera marca poca recuperación (${why}): la sesión dura pasa a rodaje suave.`); }
    else if (K[b.kind].f && !(b.o && b.o.light)) {
      if (b.kind === 'test') msg.push(`La pulsera marca que no estás del todo recuperado (${why}). Para el test conviene ir fresco: si puedes, muévelo.`);
      else if (b.kind === 'largafin') { b = { ...b, kind: 'larga' }; msg.push(`La pulsera marca que no estás del todo recuperado (${why}): la larga se queda sin final fuerte.`); }
      else { b = { ...b, o: { ...b.o, light: true } }; msg.push(`La pulsera marca que no estás del todo recuperado (${why}): una serie menos.`); }
    }
  }
  if (adjust && s.tsb != null && s.tsb < -35 && date === s.today && K[b.kind].f && b.kind !== 'test') { b = { ...b, o: { ...b.o, light: true } }; msg.push('Acumulas mucha fatiga: una serie menos.'); }
  /* en rodillo casi no se deja de pedalear: lo suave y largo se acorta, lo duro no cambia */
  const ind = !!(s.ind || {})[date] && b.min > 0; let road = 0;
  if (ind && b.min >= 75 && ['suave', 'fondo', 'fondosprint', 'larga', 'largafin'].includes(b.kind)) { road = b.min; b = { ...b, min: Math.max(60, Math.round(b.min * .77 / 5) * 5) }; }
  return { ...out, gym: b.gym, ses: E.make(b.kind, b.min, b.o), msg, stop, ind, road };
};
E.week = (s, mon) => Array.from({ length: 7 }, (_, i) => E.day(s, E.add(mon, i)));

/* ---------- carga: forma (42 días), fatiga (7 días) ---------- */
E.series = (s, today, ahead = 42) => {
  const c0 = (s.p.prevHours || 8) * 46 / 7, act = {}, log = s.logs || {};
  for (const r of s.rides || []) act[r.date] = (act[r.date] || 0) + (r.tss || 0);
  const ds = [...Object.keys(act), ...Object.keys(log)].filter(d => d <= today).sort();
  let d = ds[0] && ds[0] < today ? ds[0] : today, ctl = c0, atl = c0; const lim = E.add(today, -180); if (d < lim) d = lim;
  const out = [], end = E.add(today, ahead);
  for (; d <= end; d = E.add(d, 1)) {
    const tsb = ctl - atl, c1 = ctl, a1 = atl; let t, real = d < today || act[d] != null;
    if (act[d] != null) t = act[d];
    else if (log[d]) t = log[d].done ? (log[d].tss != null ? log[d].tss : 0) : 0;
    else if (d >= today) t = E.day(s, d).ses.tss; else t = 0;
    ctl += (t - ctl) / 42; atl += (t - atl) / 7;
    out.push({ d, t, ctl, atl, tsb, c1, a1, real });
  }
  return out;
};

/* ---------- exportar ---------- */
const asc = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '');
const pc = x => Math.round(x * 100);
const dur = s => (s >= 60 ? Math.floor(s / 60) + 'm' : '') + (s % 60 ? s % 60 + 's' : '');
E.dur = dur;
E.text = ses => {
  const line = x => '- ' + (x.max && x.e ? dur(x.d) + ' freeride' : dur(x.d) + (x.ramp ? ` ramp ${x.ramp > 0 ? pc(x.lo) + '-' + pc(x.hi) : pc(x.hi) + '-' + pc(x.lo)}%` : ` ${pc(x.lo)}-${pc(x.hi)}%`));
  const out = []; let prev = null;
  for (const x of ses.steps) { if (x.r) { out.push('', x.r + 'x', ...x.s.map(line), ''); prev = 'r'; } else { out.push(line(x)); prev = 's'; } }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
};
/* semana para el calendario de Intervals */
E.weekJson = days => {
  const id = d => 'plan-ciclista-' + d, w = days.filter(q => q.ses.steps.length);
  return { app: 'plan-ciclista', events: w.map(q => ({ category: 'WORKOUT', type: 'Ride', start_date_local: q.date + 'T00:00:00', name: (q.ind ? 'Rodillo: ' : '') + q.ses.title, description: E.text(q.ses), external_id: id(q.date) })), rest: days.filter(q => !q.ses.steps.length).map(q => id(q.date)) };
};
const xe = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
E.esc = xe;
E.zwo = (ses, name) => {
  const f = x => x.toFixed(2), one = x => x.max && x.e ? `<FreeRide Duration="${x.d}" FlatRoad="1"/>` : x.ramp ? `<${x.i === 'c' ? 'Cooldown' : 'Warmup'} Duration="${x.d}" PowerLow="${f(x.ramp > 0 ? x.lo : x.hi)}" PowerHigh="${f(x.ramp > 0 ? x.hi : x.lo)}"/>` : `<SteadyState Duration="${x.d}" Power="${f(pw(x))}"/>`;
  const body = ses.steps.map(x => x.r ? (x.s.length === 2 ? `<IntervalsT Repeat="${x.r}" OnDuration="${x.s[0].d}" OffDuration="${x.s[1].d}" OnPower="${f(pw(x.s[0]))}" OffPower="${f(pw(x.s[1]))}"/>` : Array(x.r).fill(x.s.map(one).join('')).join('')) : one(x));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<workout_file>\n<author>Plan de entrenamiento</author>\n<name>${xe(name)}</name>\n<description>${xe(ses.why)}</description>\n<sportType>bike</sportType>\n<workout>\n${body.join('\n')}\n</workout>\n</workout_file>\n`;
};
const CRC = [0, 0xCC01, 0xD801, 0x1400, 0xF001, 0x3C00, 0x2800, 0xE401, 0xA001, 0x6C00, 0x7800, 0xB401, 0x5000, 0x9C01, 0x8801, 0x4400];
const crc16 = (b, n = b.length) => { let c = 0; for (let i = 0; i < n; i++) { let t = CRC[c & 15]; c = (c >> 4) & 0xfff; c ^= t ^ CRC[b[i] & 15]; t = CRC[c & 15]; c = (c >> 4) & 0xfff; c ^= t ^ CRC[(b[i] >> 4) & 15]; } return c; };
/* archivo FIT de entrenamiento: objetivos en vatios */
E.fit = (ses, name, ftp, now = Date.now()) => {
  const o = [], u8 = v => o.push(v & 255), u16 = v => { u8(v); u8(v >> 8); }, u32 = v => { u16(v & 65535); u16(Math.floor(v / 65536)); };
  const str = (s, n) => { const a = asc(s).slice(0, n - 1); for (let i = 0; i < n; i++) u8(i < a.length ? a.charCodeAt(i) : 0); };
  const def = (l, g, fs) => { u8(0x40 | l); u8(0); u8(0); u16(g); u8(fs.length); fs.forEach(f => f.forEach(u8)); };
  const steps = []; // [nombre, durTipo, durValor, objTipo, objValor, bajo, alto, intensidad]
  const I = { w: 2, a: 0, r: 4, c: 3 }, W = x => Math.round(x * ftp) + 1000;
  const push = x => steps.push(x.max && x.e ? [x.n, 0, x.d * 1000, 2, 0, 0, 0, I[x.i]] : [x.n, 0, x.d * 1000, 4, 0, W(x.lo), W(x.hi), I[x.i]]);
  for (const x of ses.steps) { if (x.r) { const a = steps.length; x.s.forEach(push); steps.push(['', 6, a, 2, x.r, 0, 0, 0xFF]); } else push(x); }
  const t = Math.floor(now / 1000) - 631065600;
  def(0, 0, [[0, 1, 0], [1, 2, 0x84], [2, 2, 0x84], [3, 4, 0x8C], [4, 4, 0x86]]);
  u8(0); u8(5); u16(255); u16(1); u32(t & 0x7fffffff); u32(t);
  def(1, 26, [[4, 1, 0], [5, 4, 0x8C], [6, 2, 0x84], [8, 32, 7]]);
  u8(1); u8(2); u32(32); u16(steps.length); str(name, 32);
  def(2, 27, [[254, 2, 0x84], [0, 24, 7], [1, 1, 0], [2, 4, 0x86], [3, 1, 0], [4, 4, 0x86], [5, 4, 0x86], [6, 4, 0x86], [7, 1, 0]]);
  steps.forEach((x, i) => { u8(2); u16(i); str(x[0], 24); u8(x[1]); u32(x[2]); u8(x[3]); u32(x[4]); u32(x[5]); u32(x[6]); u8(x[7]); });
  const h = [14, 0x20, 0x5c, 0x08, o.length & 255, o.length >> 8 & 255, o.length >> 16 & 255, 0, 46, 70, 73, 84], hc = crc16(h);
  const b = [...h, hc & 255, hc >> 8, ...o], c = crc16(b);
  return new Uint8Array([...b, c & 255, c >> 8]);
};
/* zip sin compresión */
E.zip = files => {
  const te = new TextEncoder(), T = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const c32 = b => { let c = -1; for (const x of b) c = T[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const n2 = v => [v & 255, v >> 8 & 255], n4 = v => [...n2(v & 65535), ...n2(v >>> 16)], D = new Date(), dt = [...n2(D.getHours() << 11 | D.getMinutes() << 5 | D.getSeconds() >> 1), ...n2((D.getFullYear() - 1980) << 9 | (D.getMonth() + 1) << 5 | D.getDate())];
  const out = [], cen = [];
  for (const [n, data] of files) { const nm = te.encode(n), b = typeof data === 'string' ? te.encode(data) : data, h = [...n2(20), ...n2(0x800), 0, 0, ...dt, ...n4(c32(b)), ...n4(b.length), ...n4(b.length), ...n2(nm.length), 0, 0]; cen.push([0x50, 0x4b, 1, 2, ...n2(20), ...h, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...n4(out.length), ...nm]); for (const x of [0x50, 0x4b, 3, 4, ...h, ...nm]) out.push(x); for (const x of b) out.push(x); }
  const off = out.length, cd = cen.flat();
  return new Uint8Array([...out, ...cd, 0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...n2(cen.length), ...n2(cen.length), ...n4(cd.length), ...n4(off), 0, 0]);
};

/* ---------- leer un FIT de salida ---------- */
E.parse = buf => {
  const b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 14 || String.fromCharCode(b[8], b[9], b[10], b[11]) !== '.FIT') throw Error('No es un archivo .FIT');
  const end = Math.min(b.length, b[0] + v.getUint32(4, true)), defs = {}, rec = [], ses = []; let i = b[0], last = 0, type = null;
  const rd = (o, sz, t, le) => {
    const k = t & 31;
    if (k === 0 || k === 2 || k === 10 || k === 13) { const x = b[o]; return x === (k === 10 ? 0 : 255) ? null : x; }
    if (k === 1) { const x = v.getInt8(o); return x === 127 ? null : x; }
    if ((k === 3) && sz >= 2) { const x = v.getInt16(o, le); return x === 32767 ? null : x; }
    if ((k === 4 || k === 11) && sz >= 2) { const x = v.getUint16(o, le); return x === (k === 11 ? 0 : 65535) ? null : x; }
    if (k === 5 && sz >= 4) { const x = v.getInt32(o, le); return x === 0x7fffffff ? null : x; }
    if ((k === 6 || k === 12) && sz >= 4) { const x = v.getUint32(o, le); return x === (k === 12 ? 0 : 0xffffffff) ? null : x; }
    if (k === 8 && sz >= 4) { const x = v.getFloat32(o, le); return isFinite(x) ? x : null; }
    return null;
  };
  while (i < end) {
    const h = b[i++]; let l, ts = null;
    if (h & 0x80) { l = h >> 5 & 3; const off = h & 31; last += (off - (last & 31) + 32) % 32; ts = last; }
    else l = h & 15;
    if (!(h & 0x80) && h & 0x40) { const le = b[i + 1] === 0, g = v.getUint16(i + 2, le), n = b[i + 4]; i += 5; const f = []; let sz = 0; for (let k = 0; k < n; k++, i += 3) { f.push([b[i], b[i + 1], b[i + 2], sz]); sz += b[i + 1]; } if (h & 0x20) { const m = b[i++]; for (let k = 0; k < m; k++, i += 3) sz += b[i + 1]; } defs[l] = { g, le, f, sz }; continue; }
    const d = defs[l]; if (!d) throw Error('Archivo .FIT dañado'); if (i + d.sz > end) break;
    if (d.g === 20 || d.g === 18 || d.g === 0) { const m = {}; for (const [n, sz, t, o] of d.f) m[n] = rd(i + o, sz, t, d.le); if (m[253] != null && d.g === 20) last = m[253]; if (ts != null) m[253] = ts; if (d.g === 20) rec.push(m); else if (d.g === 18) ses.push(m); else type = m[0]; }
    i += d.sz;
  }
  if (type != null && type !== 4) throw Error('Es un .FIT, pero no de una salida');
  if (!rec.length) throw Error('El archivo no tiene datos de recorrido');
  return { rec, ses };
};
const best = (a, n) => { if (a.length < n) return null; let s = 0, m = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1 && s > m) m = s; } return Math.round(m / n); };
E.best = best;
/* pulso medio durante los mejores n segundos de potencia */
const bestHr = (a, h, n) => { if (a.length < n) return null; let s = 0, m = -1, e = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1 && s > m) { m = s; e = i; } } const w = h.slice(e - n + 1, e + 1).filter(x => x > 0); return w.length > n * .8 ? Math.round(w.reduce((x, y) => x + y, 0) / w.length) : null; };
E.AV = 4; // versión del análisis: las salidas con otra se vuelven a analizar
/* FTP estimado con las salidas recientes. Suelo: 95 % de los mejores 20 min, o la mejor hora.
   El pulso dice si fue un esfuerzo a tope; si no lo fue, se calcula cuánto faltaba. */
E.ftpEst = (rides, p, today) => {
  for (const win of [42, 90]) {
    const c = rides.filter(r => r.b1200 && r.date <= today && r.date > E.add(today, -win)).map(r => {
      const low = Math.max(.95 * r.b1200, r.b3600 || 0), hf = r.h1200 && p.hrMax > p.hrRest ? (r.h1200 - p.hrRest) / (p.hrMax - p.hrRest) : null;
      return { r, low, hf };
    }).filter(x => x.hf == null || x.hf >= .7).sort((a, b) => b.low - a.low);
    if (!c.length) continue;
    const { r, low, hf } = c[0], full = hf != null && hf >= .85;
    const top = hf == null ? low * 1.1 : full ? low * 1.03 : low * Math.min(1.15, Math.max(1.03, .88 / hf));
    return { ftp: Math.round(hf == null || full ? low : (low + top) / 2), low: Math.round(full ? low * .97 : low), top: Math.round(top), conf: full && win === 42 ? 'alta' : hf != null && hf >= .78 ? 'media' : 'baja', hf, date: r.date, b1200: r.b1200, h: r.h1200 || null, old: win === 90 };
  }
  return null;
};
E.analyse = ({ rec, ses }, p) => {
  const t0 = (ses[0] && ses[0][2]) || rec[0][253], P = [], H = [], C = [], LA = [], LO = [], AL = [], DS = []; let any = false, prev = null, dist = 0, up = 0, ref = null, cla = null, clo = null, cal = null, cds = null;
  for (const r of rec) {
    const t = r[253]; if (t == null) continue;
    let gap = prev == null ? 1 : t - prev; if (gap <= 0) continue; if (gap > 6) gap = 1; prev = t;
    if (r[7] != null) any = true;
    if (r[5] != null) { dist = Math.max(dist, r[5] / 100); cds = dist; }
    const al = r[78] != null ? r[78] / 5 - 500 : r[2] != null ? r[2] / 5 - 500 : null;
    if (al != null) cal = al;
    if (r[0] != null && r[1] != null && r[0] !== 0) { cla = r[0] * 180 / 2147483648; clo = r[1] * 180 / 2147483648; }
    for (let k = 0; k < gap; k++) { P.push(r[7] || 0); H.push(r[3] || 0); C.push(r[4] || 0); LA.push(cla); LO.push(clo); AL.push(cal); DS.push(cds); }
    if (al != null) { if (ref == null || al < ref - 2) ref = al; else if (al > ref + 2) { up += al - ref; ref = al; } }
  }
  const sum = k => ses.reduce((a, s) => a + (s[k] || 0), 0), sec = sum(8) / 1000 || P.length, hs = H.filter(x => x > 0), hr = hs.length ? hs.reduce((a, x) => a + x, 0) / hs.length : null;
  const o = { date: E.local(new Date((t0 + 631065600) * 1000)), start: t0, sec: Math.round(sec), km: Math.round((sum(9) / 100 || dist) / 100) / 10, up: Math.round(sum(22) || up), hr: hr && Math.round(hr), hrMax: hs.length ? hs.reduce((a, x) => Math.max(a, x), 0) : null, power: any, ftp: p.ftp, v: E.AV };
  if (any) {
    const np = E.np(P); Object.assign(o, { avg: Math.round(P.reduce((a, x) => a + x, 0) / P.length), np: Math.round(np), b15: best(P, 15), b60: best(P, 60), b300: best(P, 300), b1200: best(P, 1200), b3600: best(P, 3600), h1200: bestHr(P, H, 1200), tss: Math.round(sec / 3600 * (np / p.ftp) ** 2 * 100), ...E.surges(P, p.ftp) });
    if (P.length > 9000) { o.f300 = best(P.slice(-3600), 300); }
  } else if (hr) { const th = p.hrRest + .85 * (p.hrMax - p.hrRest), f = Math.max(0, (hr - p.hrRest) / (th - p.hrRest)); o.tss = Math.round(sec / 3600 * f * f * 100); }
  else o.tss = Math.round(sec / 3600 * 45);
  /* zonas, deriva, curva resumida */
  const zt = (a, lim) => { const z = lim.map(() => 0); for (const x of a) { if (!(x > 0)) continue; let i = 0; while (i < lim.length - 1 && x > lim[i]) i++; z[i]++; } return z; };
  if (any) {
    o.zp = zt(P, E.ZP.map(z => (z[3] || 99) * p.ftp));
    o.kj = Math.round(P.reduce((a, x) => a + x, 0) / 1000);
    const mv = P.filter(x => x > 0).length; o.coast = Math.round((1 - mv / P.length) * 100);
    if (hs.length > P.length * .7 && P.length >= 3600 && E.np(P) / (P.reduce((x, y) => x + y, 0) / P.length) <= 1.1) { // solo en salidas constantes // deriva: potencia/pulso, 1.ª mitad frente a 2.ª (sin los 10 primeros minutos)
      const i0 = Math.min(600, Math.floor(P.length / 6)), h = Math.floor((P.length - i0) / 2), q = (a, b) => { let s = 0, t = 0; for (let i = a; i < b; i++) if (P[i] > 0 && H[i] > 0) { s += P[i]; t += H[i]; } return t ? s / t : 0; };
      const r1 = q(i0, i0 + h), r2 = q(i0 + h, P.length); if (r1 && r2) o.dec = Math.round((r1 - r2) / r1 * 1000) / 10;
    }
  }
  if (hs.length) o.zh = zt(H, E.hrZones(p).map((z, i, a) => i === a.length - 1 ? 999 : z[3]));
  const cs = C.filter(x => x > 0); if (cs.length > C.length * .3) o.cad = Math.round(cs.reduce((a, x) => a + x, 0) / cs.length);
  const bin = Math.max(5, Math.ceil(P.length / 400)), avgB = a => { const out = []; for (let i = 0; i < a.length; i += bin) { const w = a.slice(i, i + bin), f = w.filter(x => x > 0); out.push(f.length ? Math.round(w.reduce((x, y) => x + y, 0) / (a === H ? f.length : w.length)) : 0); } return out; };
  const virt = !!(ses[0] && [6, 58].includes(ses[0][6])), g = E.geo(DS, AL, LA, LO, P, H, virt);
  o.climbs = g.climbs; if (virt) o.virt = true;
  o.trk = { bin, p: any ? avgB(P) : null, h: hs.length ? avgB(H) : null, ...g.trk };
  return o;
};
/* arreón: 8 s o más por encima del 140 % del FTP; después, media de los 2 min 30 s siguientes */
E.surges = (P, ftp) => {
  const v = []; let i = 0;
  while (i < P.length) {
    if (P[i] > ftp * 1.4) { let j = i, g = 0; while (j < P.length && g < 4) { g = P[j] > ftp * 1.4 ? 0 : g + 1; j++; } const e = j - g;
      if (e - i >= 8 && e - i <= 60 && e + 155 <= P.length) { const w = P.slice(e + 5, e + 155), z = w.filter(x => x < ftp * .2).length; if (z < 30) v.push(w.reduce((a, x) => a + x, 0) / w.length); }
      i = e + 1; } else i++;
  }
  if (v.length < 4) return { sn: v.length };
  const m = a => a.reduce((x, y) => x + y, 0) / a.length, h = Math.floor(v.length / 2);
  return { sn: v.length, sw: Math.round(m(v)), sk: Math.round(m(v.slice(-h)) / m(v.slice(0, h)) * 100) };
};
/* ruta, perfil y subidas (más de 1 km al 5 % de media) */
E.CL = { len: 1000, g: .05 };
E.geo = (DS, AL, LA, LO, P, H, virt) => {
  const n = DS.length, out = { climbs: [], trk: {} };
  const pts = []; for (let i = 0; i < n; i++) if (LA[i] != null) pts.push(i);
  if (!virt && pts.length > 30) {
    const st = Math.ceil(pts.length / 700), t = [], la = [], lo = [], put = i => { t.push(i); la.push(+LA[i].toFixed(5)); lo.push(+LO[i].toFixed(5)); };
    for (let k = 0; k < pts.length; k += st) put(pts[k]); if (t[t.length - 1] !== pts[pts.length - 1]) put(pts[pts.length - 1]);
    out.trk.rt = { t, la, lo };
  }
  const dmax = DS[n - 1] || 0; if (!(dmax > 1000) || AL.filter(x => x != null).length < n * .5) return out;
  const S = 20, m = Math.floor(dmax / S) + 1, A = [], T = [], a0 = AL.find(x => x != null); let k = 0;
  for (let j = 0; j < m; j++) { while (k < n - 1 && !(DS[k] >= j * S)) k++; T.push(k); const v = AL[k]; A.push(v != null ? v : A.length ? A[A.length - 1] : a0); }
  const a = A.map((_, j) => { let s = 0, c = 0; for (let q = Math.max(0, j - 3); q <= Math.min(m - 1, j + 3); q++) { s += A[q]; c++; } return s / c; }); // suavizado de 140 m
  const es = Math.max(100, Math.ceil(dmax / 500 / 100) * 100); out.trk.el = { s: es, a: [] }; for (let j = 0; j < m; j += es / S) out.trk.el.a.push(Math.round(a[j]));
  const avg = (x, i0, i1, z) => { let s = 0, c = 0; for (let q = i0; q < i1; q++) if (z || x[q] > 0) { s += x[q] || 0; c++; } return c ? Math.round(s / c) : null; }, f5 = x => x == null ? null : +x.toFixed(5);
  let i = 0; const cp = [];
  while (i < m - 1) {
    while (i < m - 1 && a[i + 1] <= a[i]) i++;
    let s = i, pk = i;
    for (let j = i + 1; j < m; j++) { if (a[j] > a[pk]) pk = j; else if (a[pk] - a[j] > 15 || (j - pk) * S > 600) break; } // un descanso de 15 m o 600 m sin subir la corta
    let e = pk;
    for (const lim of [.02, .04]) { // primero se quitan llanos; si no llega al 5 %, también los accesos suaves
      if (lim > .02 && (a[e] - a[s]) / ((e - s) * S || 1) >= E.CL.g) break;
      while (e - s > 10 && (a[s + 10] - a[s]) / 200 < lim) s++;
      while (e - s > 10 && (a[e] - a[e - 10]) / 200 < lim) e--;
    }
    const len = (e - s) * S, gain = a[e] - a[s], t0 = T[s], t1 = T[e], t = t1 - t0;
    if (len >= E.CL.len && gain / len >= E.CL.g && t >= 60) {
      let gm = 0; for (let q = s; q + 10 <= e; q++) gm = Math.max(gm, (a[q + 10] - a[q]) / 200);
      const mid = T[Math.round((s + e) / 2)], w = P.some(x => x > 0);
      out.climbs.push({ k0: Math.round(s * S / 100) / 10, k1: Math.round(e * S / 100) / 10, len, gain: Math.round(gain), g: Math.round(gain / len * 1000) / 10, gm: Math.round(gm * 1000) / 10, t, w: w ? avg(P, t0, t1, 1) : null, w1: w ? avg(P, t0, mid, 1) : null, w2: w ? avg(P, mid, t1, 1) : null, hr: avg(H, t0, t1), vam: Math.round(gain / t * 3600), t0, t1, la0: f5(LA[t0]), lo0: f5(LO[t0]), la1: f5(LA[t1]), lo1: f5(LO[t1]) });
      const pr = []; for (let q = s; q <= e; q += 5) pr.push(Math.round(a[q] * 10) / 10); if ((e - s) % 5) pr.push(Math.round(a[e] * 10) / 10); cp.push(pr);
    }
    i = pk > i ? pk : i + 1;
  }
  if (cp.length) out.trk.cp = cp;
  return out;
};
const hav = (a, b, c, d) => { const R = 6371e3, r = Math.PI / 180, x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
E.same = (c, d) => c.la0 != null && d.la0 != null && hav(c.la0, c.lo0, d.la0, d.lo0) < 250 && hav(c.la1, c.lo1, d.la1, d.lo1) < 250;
/* análisis de una salida: frases con su tipo (bien, ojo, dato) */
E.KZ = { umbral: [3, 'Z4'], overunder: [3, 'Z4'], vo2: [4, 'Z5'], t3015: [4, 'Z5'], test: [3, 'Z4'], largafin: [2, 'Z3'] };
E.review = (r, q, rides, p) => {
  const out = [], add = (k, t) => out.push([k, t]), m = Math.round(r.sec / 60), IF = r.np && r.ftp ? r.np / r.ftp : null, ses = q && q.ses;
  /* frente al plan */
  if (ses) {
    if (q.race) add('dato', `Día de carrera: ${q.race.name}.`);
    else if (!ses.min) add('ojo', 'Era día de descanso. Si te notas cargado, recupéralo otro día de la semana.');
    else {
      const dm = Math.round((m - ses.min) / ses.min * 100);
      add(Math.abs(dm) <= 15 ? 'bien' : 'dato', `Plan: ${ses.title}, ${ses.min} min y carga ${ses.tss}. Hecho: ${m} min y carga ${r.tss}${Math.abs(dm) > 15 ? ` (${dm > 0 ? '+' : ''}${dm} % de tiempo)` : ''}.`);
      const z = E.KZ[ses.kind];
      if (z && r.zp) { const tgt = E.flat(ses.steps).filter(x => x.i === 'a' && !x.max && x.lo >= .76).reduce((a, x) => a + x.d, 0), got = r.zp.slice(z[0]).reduce((a, x) => a + x, 0);
        if (tgt) add(got >= tgt * .7 ? 'bien' : 'ojo', got >= tgt * .7 ? `Objetivo cumplido: ${Math.round(got / 60)} min en ${z[1]} o más, de ${Math.round(tgt / 60)} previstos.` : `Te quedaste corto de intensidad: ${Math.round(got / 60)} min en ${z[1]} o más, de ${Math.round(tgt / 60)} previstos. Si fue por cansancio, no lo fuerces el próximo día.`); }
      if (ses.kind === 'arreones' && r.sn != null) add(r.sn >= 8 ? 'bien' : 'ojo', r.sn >= 8 ? `Detectados ${r.sn} arreones, como pedía la sesión.` : `Solo se detectan ${r.sn} arreones: la sesión pedía más. Cada uno, por encima de ${Math.round(r.ftp * 1.4)} W.`);
      if (!ses.hard && IF) { const hi = r.zp ? r.zp.slice(3).reduce((a, x) => a + x, 0) : 0; if (IF > .8 || hi > 900) add('ojo', `Para un día suave has ido fuerte: IF ${IF.toFixed(2).replace('.', ',')} y ${Math.round(hi / 60)} min por encima de Z3. Así llegas peor a la próxima sesión dura.`); else add('bien', 'Intensidad controlada, como tocaba.'); }
    }
  }
  /* intensidad y forma de rodar */
  if (IF) {
    const t = IF < .6 ? 'recuperación' : IF < .75 ? 'fondo' : IF < .85 ? 'tempo' : IF < .95 ? 'cerca del umbral' : 'carrera o test';
    add('dato', `Intensidad global (IF) ${IF.toFixed(2).replace('.', ',')}: salida de ${t}.`);
    const vi = r.avg ? r.np / r.avg : 0;
    if (vi) add('dato', vi > 1.2 ? `Muy irregular (VI ${vi.toFixed(2).replace('.', ',')}): muchos cambios de ritmo, típico de BTT o grupeta.` : vi < 1.06 ? `Muy constante (VI ${vi.toFixed(2).replace('.', ',')}).` : `Ritmo con cambios moderados (VI ${vi.toFixed(2).replace('.', ',')}).`);
  }
  if (r.dec != null) add(r.dec < 5 ? 'bien' : r.dec < 10 ? 'dato' : 'ojo', r.dec < 5 ? `Deriva cardiaca del ${String(r.dec).replace('.', ',')} %: el pulso aguantó estable. Buena base aeróbica para esta duración.` : r.dec < 10 ? `Deriva cardiaca del ${String(r.dec).replace('.', ',')} %: aceptable. Por debajo del 5 % indicaría fondo sólido.` : `Deriva cardiaca del ${String(r.dec).replace('.', ',')} %: el pulso subió mucho para la misma potencia. Suele ser falta de fondo, calor, poca hidratación o ir cargado.`);
  /* arreones */
  if (r.sk) add(r.sk >= 95 ? 'bien' : r.sk >= 88 ? 'dato' : 'ojo', r.sk >= 95 ? `Tras los arreones aguantas: mantienes el ${r.sk} % de potencia al final frente al principio.` : r.sk >= 88 ? `Tras los arreones bajas algo: ${r.sk} % al final frente al principio.` : `Te hundes tras los arreones: solo ${r.sk} % al final. Es justo lo que entrena «Aguantar tras el arreón».`);
  /* marcas */
  const prev = rides.filter(x => x.date < r.date && x.date >= E.add(r.date, -90)), K = [['b15', '15 s'], ['b60', '1 min'], ['b300', '5 min'], ['b1200', '20 min'], ['b3600', '60 min']];
  const pr = K.filter(([k]) => r[k] && prev.length >= 3 && r[k] > Math.max(0, ...prev.map(x => x[k] || 0)));
  if (pr.length) add('bien', `Mejor marca de los últimos 90 días en ${pr.map(x => x[1]).join(', ')}.`);
  if (r.b1200 && r.ftp && r.b1200 * .95 > r.ftp + 3) add('bien', `Tus 20 minutos (${r.b1200} W) apuntan a un FTP de unos ${Math.round(r.b1200 * .95)} W. Mira la estimación en Forma.`);
  /* recuperación */
  if (r.tss >= 200 || (r.tss >= 140 && IF >= .85)) add('ojo', 'Carga alta: los próximos 1 o 2 días, suave. Come e hidrátate bien hoy.');
  if (r.cad) add(r.cad < 78 ? 'ojo' : 'dato', r.cad < 78 ? `Cadencia media ${r.cad} rpm: baja. Con tu espalda, mejor por encima de 80 en los tramos de fuerza.` : `Cadencia media ${r.cad} rpm.`);
  if (!r.power) add('dato', 'Salida sin potencia: el análisis se basa en el pulso.');
  /* subidas */
  const cl = r.climbs || [];
  if (cl.length) {
    const top = cl.reduce((x, y) => y.gain * y.g > x.gain * x.g ? y : x), ix = cl.indexOf(top) + 1;
    add('dato', `${cl.length === 1 ? '1 subida' : cl.length + ' subidas'} de más de 1 km al 5 %. La más dura, la ${ix}: ${String(Math.round(top.len / 100) / 10).replace('.', ',')} km al ${String(top.g).replace('.', ',')} %${top.w ? `, a ${top.w} W (${(top.w / p.weight).toFixed(2).replace('.', ',')} W/kg)` : ''}.`);
    cl.forEach((c, i) => {
      if (c.w1 && c.w2 && c.t >= 240 && c.w2 / c.w1 < .9) add('ojo', `Subida ${i + 1}: empezaste fuerte y caíste un ${Math.round((1 - c.w2 / c.w1) * 100)} % en la segunda mitad. Sal un poco más contenido y acaba fuerte.`);
      else if (c.w1 && c.w2 && c.t >= 240 && c.w2 / c.w1 > 1.03) add('bien', `Subida ${i + 1}: bien dosificada, acabaste más fuerte de lo que empezaste.`);
      const best = (rides || []).filter(x => x.date < r.date).flatMap(x => (x.climbs || []).filter(d => E.same(c, d)).map(d => d.t)).reduce((x, y) => Math.min(x, y), Infinity);
      if (isFinite(best)) add(c.t < best ? 'bien' : 'dato', c.t < best ? `Subida ${i + 1}: tu mejor tiempo hasta ahora en esta subida.` : `Subida ${i + 1}: a ${E.dur(c.t - best)} de tu mejor tiempo en ella.`);
    });
  }
  return out;
};
/* GPX y TCX (exportaciones de Strava, Garmin y otros): se pasan al mismo formato que un .FIT */
const tag = (s, re) => { const m = re.exec(s); return m ? m[1] : null; };
const toRec = (pts) => { // pts: {t, la, lo, al, d, p, h, c}
  const out = []; let dist = 0, prev = null;
  for (const q of pts) {
    if (!isFinite(q.t)) continue;
    if (q.d == null && prev && q.la != null && prev.la != null) dist += hav(prev.la, prev.lo, q.la, q.lo); else if (q.d != null) dist = q.d;
    if (q.la != null) prev = q;
    const r = { 253: Math.round(q.t / 1000) - 631065600, 5: Math.round(dist * 100) };
    if (q.la != null) { r[0] = Math.round(q.la * 2147483648 / 180); r[1] = Math.round(q.lo * 2147483648 / 180); }
    if (q.al != null) r[78] = Math.round((q.al + 500) * 5);
    if (q.p != null) r[7] = Math.round(q.p); if (q.h != null) r[3] = Math.round(q.h); if (q.c != null) r[4] = Math.round(q.c);
    out.push(r);
  }
  if (out.length < 10) throw Error('El archivo no tiene datos de recorrido con hora');
  return { rec: out, ses: [] };
};
const num = v => v == null || v === '' ? null : +v;
E.parseGPX = s => {
  const pts = []; const re = /<trkpt\b([^>]*?)(?:\/>|>([\s\S]*?)<\/trkpt>)/g; let m;
  while ((m = re.exec(s))) { const a = m[1], b = m[2] || '', t = tag(b, /<time>([^<]+)<\/time>/);
    pts.push({ t: t ? Date.parse(t) : NaN, la: num(tag(a, /lat="([^"]+)"/)), lo: num(tag(a, /lon="([^"]+)"/)), al: num(tag(b, /<ele>([^<]+)<\/ele>/)), p: num(tag(b, /<(?:\w+:)?(?:power|PowerInWatts)>([\d.]+)</)), h: num(tag(b, /<(?:\w+:)?hr>([\d.]+)</)), c: num(tag(b, /<(?:\w+:)?cad>([\d.]+)</)) }); }
  const o = toRec(pts); o.sport = tag(s, /<trk>[\s\S]*?<type>([^<]*)<\/type>/) || ''; return o;
};
E.parseTCX = s => {
  const pts = []; const re = /<Trackpoint>([\s\S]*?)<\/Trackpoint>/g; let m;
  while ((m = re.exec(s))) { const b = m[1], t = tag(b, /<Time>([^<]+)<\/Time>/);
    pts.push({ t: t ? Date.parse(t) : NaN, la: num(tag(b, /<LatitudeDegrees>([^<]+)</)), lo: num(tag(b, /<LongitudeDegrees>([^<]+)</)), al: num(tag(b, /<AltitudeMeters>([^<]+)</)), d: num(tag(b, /<DistanceMeters>([^<]+)</)), p: num(tag(b, /<(?:\w+:)?Watts>([\d.]+)</)), h: num(tag(b, /<HeartRateBpm[^>]*>\s*<Value>([\d.]+)</)), c: num(tag(b, /<Cadence>([\d.]+)</)) }); }
  const o = toRec(pts); o.sport = tag(s, /<Activity Sport="([^"]+)"/) || ''; return o;
};
/* ¿es de bici? FIT: deporte 2. GPX/TCX: texto o número de tipo de Strava (1 bici, 9 correr, 10 andar...) */
E.isBike = (o) => {
  if (o.ses && o.ses[0] && o.ses[0][5] != null) return o.ses[0][5] === 2;
  const t = String(o.sport || '').trim().toLowerCase(); if (!t) return null;
  if (/^\d+$/.test(t)) return t === '1' || t === '17' ? true : null;
  return /bik|cycl|ride|bici|cicl|mtb|gravel/.test(t) ? true : /run|walk|hik|swim|corr|cami|nada|sender/.test(t) ? false : null;
};
root.Engine = E;
if (typeof module !== 'undefined') module.exports = E;
})(typeof window !== 'undefined' ? window : globalThis);
