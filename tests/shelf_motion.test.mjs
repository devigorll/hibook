// Movimento do livro no Modo Estante: o caminho começa na lombada, termina na vaga de destaque
// e não tem saltos entre quadros.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spring, channelsAt, flightState, flightFrames, OPEN_MS, CLOSE_MS } from '../public/js/views/shelf_motion.js';

const from = { x: 100, y: 500, s: 0.6, h: 240 };
const to = { x: 600, y: 200 };
const dims = { W: 300, H: 450, T: 50 };

test('mola começa parada em 0 e assenta em 1 sem passar do ponto', () => {
  assert.equal(spring(0, 0, 1), 0);
  assert.equal(spring(1.2, 0, 1), 1);
  let last = 0;
  for (let t = 0; t <= 1.2; t += 0.01) {
    const v = spring(t, 0.1, 1);
    assert.ok(v >= last && v <= 1, `t=${t}`);
    last = v;
  }
});

test('ida: começa exatamente sobre a lombada e termina de frente na vaga', () => {
  const start = flightState(channelsAt(0, 'open'), from, to, dims);
  assert.equal(start.x, from.x);
  assert.equal(start.y, from.y);
  assert.equal(start.ry, 90);
  assert.equal(start.s, from.s);
  // a lombada fica no plano da tela (sem aumento de perspectiva no primeiro quadro)
  assert.ok(Math.abs(start.z + (dims.W / 2) * from.s) < 1e-6);

  const end = flightState(channelsAt(OPEN_MS / 1000, 'open'), from, to, dims);
  assert.ok(Math.abs(end.x - to.x) < 0.5 && Math.abs(end.y - to.y) < 0.5);
  assert.ok(Math.abs(end.ry) < 0.1 && Math.abs(end.s - 1) < 0.001);
  assert.ok(Math.abs(end.z + dims.T / 2) < 0.5);
  assert.ok(end.front < 0.001);
});

test('volta: começa onde a ida termina e termina sobre a lombada', () => {
  const start = flightState(channelsAt(0, 'close'), from, to, dims);
  const openEnd = flightState(channelsAt(OPEN_MS / 1000, 'open'), from, to, dims);
  assert.ok(Math.abs(start.x - openEnd.x) < 0.5 && Math.abs(start.ry - openEnd.ry) < 0.1);
  const end = flightState(channelsAt(CLOSE_MS / 1000, 'close'), from, to, dims);
  assert.ok(Math.abs(end.x - from.x) < 0.5 && Math.abs(end.y - from.y) < 0.5 && Math.abs(end.ry - 90) < 0.1);
});

test('sem saltos: nenhum quadro se afasta demais do anterior', () => {
  for (const direction of ['open', 'close']) {
    const total = direction === 'open' ? OPEN_MS : CLOSE_MS;
    let prev = null;
    for (let ms = 0; ms <= total; ms += 16) {
      const s = flightState(channelsAt(ms / 1000, direction), from, to, dims);
      Object.values(s).forEach((v) => assert.ok(Number.isFinite(v)));
      if (prev) {
        assert.ok(Math.hypot(s.x - prev.x, s.y - prev.y) < 40, `${direction} ${ms}ms: deslocamento`);
        assert.ok(Math.abs(s.ry - prev.ry) < 6, `${direction} ${ms}ms: giro`);
      }
      prev = s;
    }
  }
  const frames = flightFrames('open', from, to, dims);
  assert.equal(frames.box.length, frames.front.length);
  assert.ok(frames.box.length >= 60);
});

test('livro deitado: parte girado 90° e chega reto, sem saltos no giro', () => {
  const lying = { ...from, rz: -90 };
  for (const direction of ['open', 'close']) {
    const total = direction === 'open' ? OPEN_MS : CLOSE_MS;
    let prev = null;
    for (let ms = 0; ms <= total; ms += 16) {
      const s = flightState(channelsAt(ms / 1000, direction), lying, to, dims);
      if (prev) assert.ok(Math.abs(s.rz - prev.rz) < 6, `${direction} ${ms}ms: rz`);
      prev = s;
    }
  }
  assert.equal(flightState(channelsAt(0, 'open'), lying, to, dims).rz, -90);
  assert.ok(Math.abs(flightState(channelsAt(OPEN_MS / 1000, 'open'), lying, to, dims).rz) < 0.1);
  assert.ok(Math.abs(flightState(channelsAt(CLOSE_MS / 1000, 'close'), lying, to, dims).rz + 90) < 0.1);
});
