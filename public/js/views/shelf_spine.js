// Lombada de um livro (Modo Estante): forma, cores, título e foto real.
// Usada pela prateleira (shelf_view.js) e pelo livro em 3D (shelf_stage.js).

import { authorsText, effectiveStatus } from './book_meta.js';
import { calculateProgress } from './progress_view.js';
import { cachedPalette, spinePalette, fallbackPalette, seedFrom } from './spine_color.js';
import { spineWidth } from './shelf_layout.js';

export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function icon(name) {
  const i = document.createElement('i');
  i.setAttribute('data-lucide', name);
  i.setAttribute('aria-hidden', 'true');
  return i;
}

export const reduceMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
export const coarsePointer = () => Boolean(window.matchMedia?.('(pointer: coarse)').matches);

export function bookSeed(book) {
  return seedFrom(book.id ?? book.title);
}

// Proporções: a espessura acompanha o número de páginas (shelf_layout.js);
// altura e acabamento variam um pouco por livro (sempre iguais para o mesmo livro).
export function spineShape(book, seed = bookSeed(book)) {
  return {
    width: spineWidth(book.pages_count, seed),
    height: 0.82 + ((seed >>> 8) % 19) / 100,
    variant: (seed >>> 16) % 4
  };
}

function surname(book) {
  const first = authorsText(book).split(/[,;&]| e /)[0].trim();
  return first.split(/\s+/).pop() || '';
}

export function spineLabel(book) {
  const label = el('span', 'spine-label');
  label.setAttribute('aria-hidden', 'true');
  label.append(el('span', 'spine-title', book.title || 'Sem título'));

  const author = surname(book);

  if (author) {
    label.append(el('span', 'spine-author', author));
  }

  return label;
}

// Marcas de uso nos livros lidos: vincos de abertura e bordas gastas, discretos e
// diferentes em cada livro (posições tiradas da seed). Só na lombada gerada.
export function addWear(face, book, seed = bookSeed(book)) {
  if (effectiveStatus(book) !== 'read') return null;

  const wear = el('span', 'spine-wear');
  wear.setAttribute('aria-hidden', 'true');
  const pick = (shift, min, range) => `${min + ((seed >>> shift) % range)}%`;
  wear.style.setProperty('--c1x', pick(1, 28, 16));
  wear.style.setProperty('--c1y', pick(5, 10, 22));
  wear.style.setProperty('--c1h', pick(9, 26, 34));
  wear.style.setProperty('--c2x', pick(13, 56, 18));
  wear.style.setProperty('--c2y', pick(17, 38, 26));
  wear.style.setProperty('--c2h', pick(21, 18, 28));
  face.append(wear);
  return wear;
}

// Fita marcadora dos livros em leitura: sai do topo e desce até a altura do progresso.
export function readingProgress(book) {
  if (effectiveStatus(book) !== 'reading') return null;
  const progress = calculateProgress(book.current_page, book.pages_count);
  return { fraction: progress.hasTotal ? progress.fraction : 0, percent: progress.hasTotal ? progress.percent : null };
}

export function addRibbon(body, book) {
  const progress = readingProgress(book);
  if (!progress) return null;

  const ribbon = el('span', 'spine-ribbon');
  ribbon.setAttribute('aria-hidden', 'true');
  ribbon.style.setProperty('--p', progress.fraction.toFixed(3));
  body.append(ribbon);
  return ribbon;
}

// Paleta aplicada a cada elemento (o livro em 3D reaproveita a da lombada).
const palettes = new WeakMap();

export function paint(node, palette) {
  palettes.set(node, palette);
  node.style.setProperty('--sp-bg', palette.bg);
  node.style.setProperty('--sp-deep', palette.deep);
  node.style.setProperty('--sp-ink', palette.ink);
  node.style.setProperty('--sp-band', palette.band);
  node.classList.toggle('is-light', palette.isLight);
  node.classList.toggle('band-soft', palette.bandSoft);
  node.classList.add('is-painted');
}

export function paletteFor(node, book, seed = bookSeed(book)) {
  return palettes.get(node) || cachedPalette(book, seed) || fallbackPalette(book.title, seed);
}

export function loadPalette(node, book, seed = bookSeed(book)) {
  return spinePalette(book, seed).then((palette) => paint(node, palette));
}

// Foto real da lombada (enviada pelo usuário). Se não abrir, fica a lombada gerada.
// onAspect(largura/altura) permite ajustar a espessura ao formato da foto.
export function addSpinePhoto(face, book, { onAspect = null, eager = false } = {}) {
  if (!book.spine_url) return null;

  const img = el('img', 'spine-photo');
  img.alt = '';
  img.decoding = 'async';
  img.loading = eager ? 'eager' : 'lazy';
  img.draggable = false;

  const host = face.closest('.spine, .book3d') || face;
  host.classList.add('has-photo');

  img.addEventListener('load', () => {
    img.classList.add('is-loaded');
    if (onAspect && img.naturalHeight > 0) onAspect(img.naturalWidth / img.naturalHeight);
  });

  img.addEventListener('error', () => {
    host.classList.remove('has-photo');
    img.remove();
  });

  img.src = book.spine_url;
  face.append(img);
  return img;
}

// Capas pedidas antes do clique: quando o livro sai da estante, a imagem já está decodificada.
const coverCache = new Map();

export function prefetchCover(book) {
  if (!book?.cover_url) return null;

  if (!coverCache.has(book.cover_url)) {
    const img = new Image();
    img.decoding = 'async';
    img.src = book.cover_url;
    coverCache.set(book.cover_url, img.decode ? img.decode().catch(() => {}) : Promise.resolve());
  }

  return coverCache.get(book.cover_url);
}
