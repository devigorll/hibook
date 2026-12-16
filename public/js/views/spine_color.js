// Cor da lombada a partir da capa cadastrada (Modo Estante).
// A imagem da capa é reduzida num <canvas>, as cores são agrupadas e a predominante
// (com leve preferência pelas cores vivas) vira a cor da lombada. Depois ela é ajustada
// para ficar harmoniosa e com contraste suficiente para o título.
// Resultado guardado em memória e no localStorage pelo endereço da capa:
// se a capa mudar (edição), o endereço muda e a cor é recalculada.

import { coverHue } from './book_meta.js';

const CACHE_KEY = 'hibook-spine-colors-v1';
const CACHE_LIMIT = 600;
const SAMPLE_W = 40;
const SAMPLE_H = 60;
const MAX_PARALLEL = 3;

const LIGHT_INK = [247, 244, 238];
const DARK_INK = [22, 22, 26];

// ---------- Cálculos de cor (sem DOM: testáveis no Node) ----------

export function rgbToHsl([r, g, b]) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);

    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;

    h *= 60;
  }

  return [h, s, l];
}

export function hslToRgb([h, s, l]) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

function luminance([r, g, b]) {
  const lin = (c) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const toCss = ([r, g, b]) => `rgb(${r} ${g} ${b})`;

// Cores predominantes de uma lista de pixels RGBA (Uint8ClampedArray).
// Devolve { base, accent } em RGB, ou null se a imagem for vazia/transparente.
export function dominantColors(data) {
  const buckets = new Map();

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;

    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const bucket = buckets.get(key);

    if (bucket) {
      bucket.n += 1;
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
    } else {
      buckets.set(key, { n: 1, r, g, b });
    }
  }

  if (buckets.size === 0) {
    return null;
  }

  const ranked = [...buckets.values()]
    .map((bucket) => {
      const rgb = [bucket.r / bucket.n, bucket.g / bucket.n, bucket.b / bucket.n].map(Math.round);
      const [, s, l] = rgbToHsl(rgb);
      // Área manda; cores vivas ganham um empurrão e brancos/pretos extremos perdem um pouco,
      // para que fundos neutros não escondam a cor que dá identidade à capa.
      const vivid = 1 + 1.4 * s * (1 - Math.abs(l - 0.5) * 1.4);
      const extreme = l > 0.93 || l < 0.05 ? 0.65 : 1;
      return { rgb, hsl: rgbToHsl(rgb), score: bucket.n * vivid * extreme };
    })
    .sort((a, b) => b.score - a.score);

  const base = ranked[0];
  const hueGap = (a, b) => {
    const d = Math.abs(a - b) % 360;
    return d > 180 ? 360 - d : d;
  };

  // Segunda cor: bem diferente da base (outra tonalidade ou outro brilho), usada nos filetes.
  const accent = ranked
    .slice(1, 12)
    .find(
      (item) =>
        item.score > base.score * 0.04 &&
        (hueGap(item.hsl[0], base.hsl[0]) > 28 || Math.abs(item.hsl[2] - base.hsl[2]) > 0.28)
    );

  return { base: base.rgb, accent: accent ? accent.rgb : null };
}

// Ajusta a cor para virar lombada: sem neon, sem branco/preto absolutos,
// com uma pequena variação por livro (seed) e tinta do título sempre legível (≥ 4.5:1).
export function harmonize({ base, accent = null }, seed = 0) {
  let [h, s, l] = rgbToHsl(base);
  const jitter = ((seed % 7) - 3) / 3; // -1 … 1, estável por livro

  h = (h + jitter * 3 + 360) % 360;
  s = Math.min(s, 0.72) * (s < 0.08 ? 1 : 0.94);
  l = Math.min(0.8, Math.max(0.13, l + jitter * 0.025));

  let bg = hslToRgb([h, s, l]);
  let ink = contrast(bg, LIGHT_INK) >= contrast(bg, DARK_INK) ? LIGHT_INK : DARK_INK;

  // Se nenhuma tinta tiver contraste suficiente, afasta o fundo da tinta escolhida.
  for (let step = 0; step < 12 && contrast(bg, ink) < 4.5; step += 1) {
    l = ink === LIGHT_INK ? l - 0.03 : l + 0.03;
    bg = hslToRgb([h, s, Math.min(0.95, Math.max(0.04, l))]);
  }

  let band = null;

  if (accent) {
    const [ah, as, al] = rgbToHsl(accent);
    const candidate = hslToRgb([ah, Math.min(as, 0.75), Math.min(0.85, Math.max(0.15, al))]);

    if (contrast(candidate, bg) >= 1.7) {
      band = candidate;
    }
  }

  const isLight = ink === DARK_INK;

  return {
    bg: toCss(bg),
    // tom um pouco mais escuro, para a capa/verso no livro em 3D
    deep: toCss(hslToRgb([h, s, Math.max(0.06, l - 0.08)])),
    ink: toCss(ink),
    band: band ? toCss(band) : toCss(ink),
    bandSoft: !band,
    isLight
  };
}

// Cor da capa gerada (livros sem imagem): mesma tonalidade usada em cover_art.
export function fallbackPalette(title, seed = 0) {
  const hue = coverHue(title);
  return harmonize({ base: hslToRgb([hue, 0.34, 0.3]), accent: null }, seed);
}

// Número estável a partir de um texto (id do livro), para as variações visuais.
export function seedFrom(text) {
  let hash = 2166136261;

  for (const char of String(text ?? '')) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 16777619) >>> 0;
  }

  return hash;
}

// ---------- Cache ----------

const memory = new Map();
let stored = null;

function readStore() {
  if (stored) return stored;

  try {
    stored = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}') || {};
  } catch {
    stored = {};
  }

  return stored;
}

let saveTimer = null;

function remember(url, colors) {
  const store = readStore();
  store[url] = colors ? [colors.base, colors.accent] : 0;

  const keys = Object.keys(store);

  if (keys.length > CACHE_LIMIT) {
    keys.slice(0, keys.length - CACHE_LIMIT).forEach((key) => delete store[key]);
  }

  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(store));
    } catch {
      // sem espaço ou sem localStorage: a cor só não é lembrada
    }
  }, 400);
}

function cached(url) {
  if (memory.has(url)) return memory.get(url);

  const value = readStore()[url];

  if (value === 0) return null;
  if (Array.isArray(value)) return { base: value[0], accent: value[1] };
  return undefined;
}

// ---------- Leitura da imagem ----------

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

let canvas = null;

function sample(img) {
  canvas ??= document.createElement('canvas');
  canvas.width = SAMPLE_W;
  canvas.height = SAMPLE_H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.clearRect(0, 0, SAMPLE_W, SAMPLE_H);
  ctx.drawImage(img, 0, 0, SAMPLE_W, SAMPLE_H);
  return dominantColors(ctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H).data);
}

async function extract(url) {
  try {
    return sample(await loadImage(url));
  } catch {
    // A imagem pode ter ficado no cache do navegador sem o cabeçalho CORS
    // (carregada pela grade de capas). Um parâmetro extra força uma cópia com CORS.
    try {
      const sep = url.includes('?') ? '&' : '?';
      return sample(await loadImage(`${url}${sep}hb-spine=1`));
    } catch {
      return null;
    }
  }
}

// Fila com poucos downloads simultâneos para não disputar banda com o resto da tela.
const queue = [];
const pending = new Map();
let running = 0;

function pump() {
  while (running < MAX_PARALLEL && queue.length) {
    const { url, resolve } = queue.shift();
    running += 1;

    extract(url)
      .then((colors) => {
        memory.set(url, colors);
        remember(url, colors);
        resolve(colors);
      })
      .finally(() => {
        running -= 1;
        pending.delete(url);
        pump();
      });
  }
}

// Cores da capa: { base, accent } em RGB, ou null quando não foi possível ler a imagem.
export function coverColors(url) {
  const hit = cached(url);

  if (hit !== undefined) {
    return Promise.resolve(hit);
  }

  if (!pending.has(url)) {
    pending.set(
      url,
      new Promise((resolve) => {
        queue.push({ url, resolve });
        pump();
      })
    );
  }

  return pending.get(url);
}

// Paleta pronta da lombada, ou null se ainda não está em cache (sem esperar).
export function cachedPalette(book, seed) {
  if (!book.cover_url) return fallbackPalette(book.title, seed);

  const hit = cached(book.cover_url);

  if (hit === undefined) return null;
  return hit ? harmonize(hit, seed) : fallbackPalette(book.title, seed);
}

export async function spinePalette(book, seed) {
  if (!book.cover_url) return fallbackPalette(book.title, seed);

  const colors = await coverColors(book.cover_url);
  return colors ? harmonize(colors, seed) : fallbackPalette(book.title, seed);
}

// ---------- Ordenar por cor ----------

// Chave de ordenação de uma cor "rgb(r g b)": as cores vivas seguem o círculo cromático
// (vermelho → laranja → amarelo → verde → azul → roxo) e os tons neutros vão para o fim,
// do mais claro ao mais escuro. O resultado é um degradê ao longo da estante.
export function colorSortKey(css) {
  const rgb = String(css ?? '').match(/\d+(\.\d+)?/g)?.slice(0, 3).map(Number);
  if (!rgb || rgb.length < 3) return [2, 0, 0];

  const [h, s, l] = rgbToHsl(rgb);

  if (s < 0.14 || l < 0.1 || l > 0.92) {
    return [1, 1 - l, 0];
  }

  // começa um pouco antes do vermelho puro, para os vermelhos-rosados não irem para o fim
  return [0, (h + 18) % 360, 1 - l];
}

export function compareColorKeys(a, b) {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}
