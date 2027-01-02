import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import { Decoder, Stream } from '@garmin/fitsdk';
const ctx = vm.createContext({ module: {}, TextEncoder, DataView, Uint8Array, Date });
vm.runInContext(fs.readFileSync(new URL('../public/engine.js', import.meta.url), 'utf8'), ctx);
const E = ctx.Engine, p = { ...E.defaults(), ftp: 250, weight: 70, hrMax: 180, hrRest: 50, gym: 2, planStart: '2026-12-21' };

test('un año de plan sin pasos imposibles', () => {
  for (let i = 0; i < 365; i++) for (const x of E.flat(E.day({ p }, E.add(p.planStart, i)).ses.steps)) assert.ok(x.d > 0 && x.lo > 0 && x.hi >= x.lo);
});
test('los .FIT de entrenamiento son válidos para Garmin y caben en 50 pasos', () => {
  for (const k in E.K) for (const m of [45, 60, 90, 150, 210]) {
    const s = E.make(k, m); if (!s.steps.length) continue;
    const b = [...E.fit(s, s.title, p.ftp)]; assert.ok(new Decoder(Stream.fromByteArray(b)).checkIntegrity());
    const { messages, errors } = new Decoder(Stream.fromByteArray(b)).read(); assert.equal(errors.length, 0); assert.ok(messages.workoutStepMesgs.length <= 50);
  }
});
test('una carrera A deja activación el día antes y recuperación después', () => {
  const s = { p, races: [{ date: '2027-02-14', name: 'A', pri: 'A', type: 'xco', dur: 90 }] };
  assert.equal(E.day(s, '2027-02-14').ses.kind, 'carrera'); assert.equal(E.day(s, '2027-02-13').ses.kind, 'activacion'); assert.ok(!E.day(s, '2027-02-15').ses.hard);
});
test('los síntomas de alarma suspenden el día', () => {
  const d = E.day({ p, checks: { '2026-12-29': { sleep: 5, legs: 5, mood: 5, flag: true } } }, '2026-12-29'); assert.ok(d.stop); assert.equal(d.ses.min, 0); assert.equal(d.gym, null);
});
test('FTP estimado: usa el pulso para saber si el esfuerzo fue a tope', () => {
  const q = { ...p, hrMax: 175, hrRest: 48 }, hoy = '2027-01-22', f = (h, date = '2027-01-20') => E.ftpEst([{ date, b1200: 316, h1200: h }], q, hoy);
  assert.equal(f(163).ftp, 300); assert.equal(f(163).conf, 'alta');
  const m = f(150); assert.equal(m.conf, 'media'); assert.ok(m.ftp > 300 && m.top > m.ftp && m.low === 300);
  assert.equal(f(120), null); assert.equal(f(null).conf, 'baja'); assert.equal(f(163, '2026-11-15').conf, 'media'); assert.equal(f(163, '2026-06-01'), null);
});
test('en rodillo se acorta lo suave y largo, y lo duro no cambia', () => {
  const d = '2027-01-03', t = '2026-12-29', g = '2026-12-31', s = { p, ind: { [d]: true, [t]: true, [g]: true } };
  assert.ok(E.day(s, d).ses.min < E.day({ p }, d).ses.min * .85); assert.equal(E.day(s, t).ses.min, E.day({ p }, t).ses.min); assert.equal(E.day(s, g).gym, 'completo');
  assert.match(E.weekJson([E.day(s, t)]).events[0].name, /^Rodillo: /);
});
test('análisis de una salida: frente al plan y señales', () => {
  const r = { date: '2026-12-22', sec: 5400, np: 250, avg: 200, ftp: 300, tss: 90, power: true, zp: [600, 1200, 1500, 300, 1500, 200, 100], dec: 12, sk: 85, sn: 6, b1200: 330, cad: 75 };
  const q = E.day({ p }, '2026-12-29'), t = E.review(r, q, [], p).map(x => x.join(' ')).join('\n');
  assert.match(t, /Plan: /); assert.match(t, /Deriva cardiaca del 12/); assert.match(t, /hundes/); assert.match(t, /FTP de unos 314/); assert.match(t, /Cadencia media 75/);
});
test('detecta subidas de más de 1 km al 5 %', () => {
  const D = [], A = [], N = []; let d = 0, h = 600;
  const seg = (km, g, v) => { for (let x = 0; x < km * 1000; x += v) { d += v; h += v * g; D.push(d); A.push(h + Math.sin(d / 37) * .3); N.push(41 + d / 111000); } };
  seg(5, 0, 9); seg(3, .07, 4); seg(3, -.07, 12); seg(.8, .08, 4); seg(2, 0, 9); seg(1.5, .03, 6); seg(2, .06, 4); seg(3, 0, 9);
  const g = E.geo(D, A, N, N.map(() => -4), D.map(() => 250), D.map(() => 150), false);
  assert.equal(g.climbs.length, 2); assert.ok(Math.abs(g.climbs[0].g - 7) < .5 && Math.abs(g.climbs[0].len - 3000) < 300); assert.ok(g.trk.rt.t.length <= 701 && g.trk.cp.length === 2);
  assert.ok(E.same(g.climbs[0], g.climbs[0]) && !E.same(g.climbs[0], g.climbs[1]));
});
test('lee GPX y TCX con potencia, pulso y altitud', () => {
  const t0 = Date.UTC(2019, 4, 10, 8), pt = (i, f) => f(new Date(t0 + i * 1000).toISOString(), 40.7 + i * 0.0001, -4, 600 + i * .05);
  const gpx = `<gpx><trk><type>cycling</type><trkseg>${Array.from({ length: 1300 }, (_, i) => pt(i, (t, la, lo, al) => `<trkpt lat="${la}" lon="${lo}"><ele>${al}</ele><time>${t}</time><extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>140</gpxtpx:hr><gpxtpx:cad>88</gpxtpx:cad></gpxtpx:TrackPointExtension><power>250</power></extensions></trkpt>`)).join('')}</trkseg></trk></gpx>`;
  const g = E.parseGPX(gpx), r = E.analyse(g, p); assert.equal(E.isBike(g), true); assert.equal(r.date, '2019-05-10'); assert.ok(Math.abs(r.km - 14.4) < .3); assert.equal(r.avg, 250); assert.equal(r.hr, 140); assert.equal(r.cad, 88); assert.ok(r.up > 50);
  const tcx = `<TrainingCenterDatabase><Activities><Activity Sport="Running"><Lap><Track>${Array.from({ length: 50 }, (_, i) => pt(i, (t, la, lo, al) => `<Trackpoint><Time>${t}</Time><Position><LatitudeDegrees>${la}</LatitudeDegrees><LongitudeDegrees>${lo}</LongitudeDegrees></Position><AltitudeMeters>${al}</AltitudeMeters><DistanceMeters>${i * 3}</DistanceMeters><HeartRateBpm><Value>150</Value></HeartRateBpm></Trackpoint>`)).join('')}</Track></Lap></Activity></Activities></TrainingCenterDatabase>`;
  const c = E.parseTCX(tcx); assert.equal(E.isBike(c), false); assert.equal(E.analyse(c, p).hr, 150);
});
test('la pulsera suaviza la sesión dura solo hoy y se puede desactivar', () => {
  let hard = null; for (let i = 0; i < 14 && !hard; i++) { const d = E.add(p.planStart, i); if (E.day({ p }, d).ses.hard) hard = d; }
  assert.ok(hard);
  const base = E.day({ p }, hard).ses, well2 = { lvl: 2, why: ['VFC baja'] }, well1 = { lvl: 1, why: ['VFC algo baja'] };
  assert.equal(E.day({ p, today: hard, well: well2 }, hard).ses.kind, 'suave');
  assert.equal(E.day({ p, today: E.add(hard, -1), well: well2 }, hard).ses.kind, base.kind);
  assert.equal(E.day({ p, today: hard, well: well2, checks: { [hard]: { nw: true } } }, hard).ses.kind, base.kind);
  const d1 = E.day({ p, today: hard, well: well1 }, hard); assert.ok(d1.msg.some(m => /pulsera/.test(m)));
  assert.equal(E.day({ p, today: hard, well: { lvl: 0, why: [] } }, hard).msg.length, E.day({ p }, hard).msg.length);
});
test('día solo de gimnasio: sin bici, con la lista completa de gimnasio', () => {
  const d = E.day({ p, ov: { '2027-01-05': { kind: 'solo', min: 1, gym: 'completo' } } }, '2027-01-05');
  assert.equal(d.ses.kind, 'solo'); assert.equal(d.ses.min, 0); assert.equal(d.gym, 'completo');
});
