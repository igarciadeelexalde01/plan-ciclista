import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
const ctx = vm.createContext({ module: {}, URL });
vm.runInContext(fs.readFileSync(new URL('../public/gym.js', import.meta.url), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(new URL('../public/engine.js', import.meta.url), 'utf8'), vm.createContext(Object.assign(ctx, { TextEncoder, DataView, Uint8Array, Date })));
const G = ctx.GymLib, E = ctx.Engine;

test('biblioteca de gimnasio completa y coherente', () => {
  const ids = G.L.map(e => e.id), groups = G.GROUPS.map(g => g[0]);
  assert.equal(new Set(ids).size, ids.length, 'ids repetidos');
  assert.ok(G.L.length >= 45);
  for (const e of G.L) { assert.ok(groups.includes(e.g), e.id); assert.ok(G.POSES.includes(e.pose), e.id + ' sin silueta'); assert.ok(e.n && e.dose && e.tec && e.q, e.id); assert.match(G.svg(e.pose), /^<svg/); }
  for (const g of groups) assert.ok(G.L.some(e => e.g === g), g + ' vacío');
  for (const r of G.ROUTINES) for (const id of r[2]) assert.ok(G.byId[id], id);
  for (const g of E.GYM) assert.ok(G.byId[g[0]], 'falta ' + g[0] + ' del plan');
  assert.ok(G.L.filter(e => e.warn).length >= 10);
});
test('vídeos: enlace propio solo https', () => {
  assert.equal(G.okUrl('https://youtu.be/x'), true);
  assert.equal(G.okUrl('javascript:alert(1)'), false);
  assert.equal(G.okUrl('http://x.com'), false);
  assert.match(G.video(G.byId.copen), /^https:\/\/www\.youtube\.com\/results\?search_query=/);
});
