// Cor das lombadas do Modo Estante: extração da cor predominante e ajuste de contraste.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dominantColors, harmonize, contrast, rgbToHsl, fallbackPalette, seedFrom } from '../public/js/views/spine_color.js';

// Imagem falsa: lista de [cor RGB, quantidade de pixels].
function pixels(parts) {
  const total = parts.reduce((sum, [, n]) => sum + n, 0);
  const data = new Uint8ClampedArray(total * 4);
  let i = 0;
  for (const [[r, g, b], n] of parts) {
    for (let k = 0; k < n; k += 1, i += 4) {
      data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
    }
  }
  return data;
}

const parseRgb = (css) => css.match(/\d+/g).map(Number);

test('capa predominantemente vermelha gera lombada vermelha', () => {
  const colors = dominantColors(pixels([[[190, 30, 35], 1400], [[245, 235, 220], 600], [[20, 20, 20], 400]]));
  const [h, s] = rgbToHsl(colors.base);
  assert.ok(h < 15 || h > 345, `matiz ${h}`);
  assert.ok(s > 0.5);
  const palette = harmonize(colors, 1);
  const [ph] = rgbToHsl(parseRgb(palette.bg));
  assert.ok(ph < 20 || ph > 340, `matiz da lombada ${ph}`);
});

test('fundo neutro grande não apaga uma cor viva com área parecida', () => {
  const colors = dominantColors(pixels([[[250, 250, 250], 1000], [[30, 90, 200], 800]]));
  const [h] = rgbToHsl(colors.base);
  assert.ok(h > 200 && h < 230, `matiz ${h}`);
});

test('capa quase toda preta continua preta (é a cor dela)', () => {
  const colors = dominantColors(pixels([[[12, 12, 14], 2000], [[200, 40, 40], 150]]));
  const [, , l] = rgbToHsl(colors.base);
  assert.ok(l < 0.15);
  assert.ok(colors.accent, 'o vermelho vira a cor dos filetes');
});

test('o título sempre tem contraste de pelo menos 4.5:1', () => {
  const samples = [[255, 255, 0], [128, 128, 128], [0, 0, 0], [255, 255, 255], [120, 160, 140], [200, 120, 60], [60, 200, 220]];
  for (const base of samples) {
    for (let seed = 0; seed < 7; seed += 1) {
      const palette = harmonize({ base, accent: null }, seed);
      const ratio = contrast(parseRgb(palette.bg), parseRgb(palette.ink));
      assert.ok(ratio >= 4.5, `${base} → ${palette.bg} / ${palette.ink}: ${ratio.toFixed(2)}`);
    }
  }
});

test('mesma capa e mesmo livro dão sempre a mesma cor', () => {
  const colors = { base: [40, 110, 70], accent: [250, 245, 230] };
  assert.deepEqual(harmonize(colors, seedFrom('abc')), harmonize(colors, seedFrom('abc')));
  assert.equal(seedFrom('abc'), seedFrom('abc'));
  assert.notEqual(seedFrom('abc'), seedFrom('abd'));
});

test('imagem transparente não tem cor; livro sem capa usa a cor da capa gerada', () => {
  assert.equal(dominantColors(new Uint8ClampedArray(16)), null);
  const palette = fallbackPalette('Dom Casmurro', 3);
  assert.ok(palette.bg.startsWith('rgb('));
});
