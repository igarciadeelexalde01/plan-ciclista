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
