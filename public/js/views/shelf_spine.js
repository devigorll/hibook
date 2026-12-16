// Lombada de um livro (Modo Estante): forma, cores, título e foto real.
// Usada pela prateleira (shelf_view.js) e pelo livro em 3D (shelf_stage.js).

import { authorsText } from './book_meta.js';
import { cachedPalette, spinePalette, fallbackPalette, seedFrom } from './spine_color.js';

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

// Proporções: a espessura acompanha o número de páginas;
// altura e acabamento variam um pouco por livro (sempre iguais para o mesmo livro).
export function spineShape(book, seed = bookSeed(book)) {
  const pages = Number(book.pages_count) || 0;
  const width = pages > 0 ? clamp(Math.round(18 + Math.sqrt(pages) * 1.6), 26, 66) : 30 + (seed % 12);

  return {
    width,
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
