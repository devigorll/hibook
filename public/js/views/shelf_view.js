// Modo Estante: os livros viram lombadas numa prateleira que se percorre na horizontal.
// - A cor de cada lombada vem da capa cadastrada (spine_color.js).
// - Ao escolher uma lombada, o livro sai da estante em 3D, gira e mostra a capa.
//   Dali o usuário abre os detalhes de sempre (mesma janela da grade de capas).
// Não busca dados: recebe a mesma lista de livros (já filtrada e ordenada) da grade.

import { authorsText, effectiveStatus, statusText } from './book_meta.js';
import { ratingView } from './rating_view.js';
import { createCoverElement } from './cover_art.js';
import { cachedPalette, spinePalette, fallbackPalette, seedFrom } from './spine_color.js';

// Último livro retirado: continua destacado quando a estante é redesenhada.
let selectedId = null;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t) => 1 - (1 - t) ** 3;
const phase = (t, start, length) => clamp((t - start) / length, 0, 1);
const reduceMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function icon(name) {
  const i = document.createElement('i');
  i.setAttribute('data-lucide', name);
  i.setAttribute('aria-hidden', 'true');
  return i;
}

// Proporções da lombada: a espessura acompanha o número de páginas;
// altura e acabamento variam um pouco por livro (sempre iguais para o mesmo livro).
function spineShape(book, seed) {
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

function spineLabel(book) {
  const label = el('span', 'spine-label');
  label.append(el('span', 'spine-title', book.title || 'Sem título'));

  const author = surname(book);

  if (author) {
    label.append(el('span', 'spine-author', author));
  }

  return label;
}

// Paleta aplicada em cada lombada (o livro em 3D usa a mesma).
const palettes = new WeakMap();

function paint(node, palette) {
  palettes.set(node, palette);
  node.style.setProperty('--sp-bg', palette.bg);
  node.style.setProperty('--sp-deep', palette.deep);
  node.style.setProperty('--sp-ink', palette.ink);
  node.style.setProperty('--sp-band', palette.band);
  node.classList.toggle('is-light', palette.isLight);
  node.classList.toggle('band-soft', palette.bandSoft);
  node.classList.add('is-painted');
}

// Capas já pedidas ao passar o cursor: quando o livro sai da estante, a imagem já está pronta.
const coverCache = new Map();

function prefetchCover(book) {
  if (!book.cover_url || coverCache.has(book.cover_url)) return;
  const img = new Image();
  img.decoding = 'async';
  img.src = book.cover_url;
  coverCache.set(book.cover_url, img);
}

// ============================================================
// Estante
// ============================================================

function createSpine(book, index) {
  const seed = seedFrom(book.id ?? book.title);
  const shape = spineShape(book, seed);
  const authors = authorsText(book);

  const spine = el('button', `spine v${shape.variant}`);
  spine.type = 'button';
  spine.tabIndex = -1;
  spine.dataset.id = String(book.id);
  spine.style.setProperty('--w', String(shape.width));
  spine.style.setProperty('--h', String(shape.height));
  spine.style.setProperty('--i', String(Math.min(index, 28)));
  spine.setAttribute('aria-label', `${book.title}${authors ? `, de ${authors}` : ''}. Tirar da estante`);

  const body = el('span', 'spine-body');

  if (effectiveStatus(book) === 'reading') {
    body.append(el('span', 'spine-bookmark'));
    spine.classList.add('is-reading');
  }

  const face = el('span', 'spine-face');
  face.append(spineLabel(book));
  body.append(face);
  spine.append(body);

  const palette = cachedPalette(book, seed);

  if (palette) {
    paint(spine, palette);
  }

  return { spine, seed, palette };
}

// Arrastar com o mouse (o toque usa a rolagem nativa), com inércia ao soltar.
function enableDrag(track, onDragState) {
  let start = null;
  let dragging = false;
  let velocity = 0;
  let lastX = 0;
  let lastT = 0;
  let glide = 0;
  let suppressClick = false;

  const stopGlide = () => cancelAnimationFrame(glide);

  track.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    stopGlide();
    start = { x: event.clientX, scroll: track.scrollLeft, id: event.pointerId };
    lastX = event.clientX;
    lastT = performance.now();
    velocity = 0;
  });

  track.addEventListener('pointermove', (event) => {
    if (!start || event.pointerId !== start.id) return;
    const dx = event.clientX - start.x;

    if (!dragging && Math.abs(dx) > 5) {
      dragging = true;
      track.setPointerCapture(event.pointerId);
      track.classList.add('is-dragging');
      onDragState(true);
    }

    if (dragging) {
      const now = performance.now();
      const dt = Math.max(1, now - lastT);
      velocity = lerp(velocity, (lastX - event.clientX) / dt, 0.35);
      lastX = event.clientX;
      lastT = now;
      track.scrollLeft = start.scroll - dx;
    }
  });

  const end = (event) => {
    if (!start || (event && event.pointerId !== start.id)) return;

    if (dragging) {
      suppressClick = true;
      setTimeout(() => {
        suppressClick = false;
      }, 0);
      track.classList.remove('is-dragging');
      onDragState(false);

      let v = velocity * 16;
      const step = () => {
        if (Math.abs(v) < 0.4) return;
        track.scrollLeft += v;
        v *= 0.94;
        glide = requestAnimationFrame(step);
      };

      if (!reduceMotion()) {
        glide = requestAnimationFrame(step);
      }
    }

    start = null;
    dragging = false;
  };

  track.addEventListener('pointerup', end);
  track.addEventListener('pointercancel', end);
  track.addEventListener('wheel', stopGlide, { passive: true });
  track.addEventListener('touchstart', stopGlide, { passive: true });

  // Soltar depois de arrastar não pode abrir o livro que estava sob o cursor.
  track.addEventListener(
    'click',
    (event) => {
      if (suppressClick) {
        event.preventDefault();
        event.stopPropagation();
      }
    },
    true
  );

  return stopGlide;
}

// Ao rolar, as lombadas giram de leve no sentido do movimento e voltam ao parar.
// Só as lombadas visíveis recebem o giro: o custo não cresce com o tamanho da biblioteca.
function enableLean(track) {
  if (reduceMotion() || !('IntersectionObserver' in window)) return;

  const visible = new Set();
  const seen = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          visible.add(entry.target);
        } else {
          visible.delete(entry.target);
          entry.target.style.removeProperty('--lean');
        }
      });
    },
    { root: track }
  );

  track.querySelectorAll('.spine').forEach((spine) => seen.observe(spine));

  let last = track.scrollLeft;
  let lastT = performance.now();
  let lean = 0;
  let target = 0;
  let frame = 0;

  const apply = (value) => visible.forEach((spine) => spine.style.setProperty('--lean', value));

  const tick = () => {
    target *= 0.86;
    lean = lerp(lean, target, 0.18);

    if (Math.abs(lean) < 0.05 && Math.abs(target) < 0.05) {
      visible.forEach((spine) => spine.style.removeProperty('--lean'));
      frame = 0;
      return;
    }

    apply(`${lean.toFixed(2)}deg`);
    frame = requestAnimationFrame(tick);
  };

  track.addEventListener(
    'scroll',
    () => {
      const now = performance.now();
      const v = (track.scrollLeft - last) / Math.max(8, now - lastT);
      last = track.scrollLeft;
      lastT = now;
      target = clamp(-v * 4, -7, 7);

      if (!frame) {
        frame = requestAnimationFrame(tick);
      }
    },
    { passive: true }
  );
}

export const shelfView = {
  // books: livros já filtrados e ordenados. onOpen(book): abre os detalhes de sempre.
  render(container, books, { onOpen, refreshIcons = () => {} }) {
    const root = el('section', 'shelf');
    root.setAttribute('aria-label', 'Estante');

    const frame = el('div', 'shelf-frame');
    const track = el('div', 'shelf-track');
    track.setAttribute('role', 'group');
    track.setAttribute('aria-label', `Lombadas, ${books.length} ${books.length === 1 ? 'livro' : 'livros'}. Use as setas para percorrer`);

    const row = el('div', 'shelf-row');
    const board = el('div', 'shelf-board');
    board.setAttribute('aria-hidden', 'true');

    const prev = el('button', 'shelf-nav is-prev');
    prev.type = 'button';
    prev.setAttribute('aria-label', 'Voltar na estante');
    prev.append(icon('chevron-left'));

    const next = el('button', 'shelf-nav is-next');
    next.type = 'button';
    next.setAttribute('aria-label', 'Avançar na estante');
    next.append(icon('chevron-right'));

    const spines = [];
    const byNode = new Map();

    const observer =
      'IntersectionObserver' in window
        ? new IntersectionObserver(
            (entries) => {
              entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                observer.unobserve(entry.target);
                const item = byNode.get(entry.target);
                spinePalette(item.book, item.seed).then((palette) => paint(item.spine, palette));
              });
            },
            { root: track, rootMargin: '0px 480px' }
          )
        : null;

    books.forEach((book, index) => {
      const { spine, seed, palette } = createSpine(book, index);
      const item = { book, spine, seed };
      spines.push(spine);
      byNode.set(spine, item);
      row.append(spine);

      if (!palette) {
        if (observer) observer.observe(spine);
        else spinePalette(book, seed).then((p) => paint(spine, p));
      }

      if (book.id === selectedId) {
        spine.classList.add('is-selected');
      }
    });

    track.append(row);
    frame.append(track, board, prev, next);

    // Rodapé: dica e indicador de posição (também serve para arrastar até um ponto)
    const foot = el('div', 'shelf-foot');
    const hint = el('p', 'shelf-hint');
    hint.textContent = window.matchMedia?.('(pointer: coarse)').matches
      ? 'Deslize para percorrer. Toque numa lombada para tirar o livro.'
      : 'Arraste ou use as setas para percorrer. Clique numa lombada para tirar o livro.';

    const meter = el('div', 'shelf-meter');
    meter.setAttribute('aria-hidden', 'true');
    const thumb = el('span', 'shelf-meter-thumb');
    meter.append(thumb);
    foot.append(hint, meter);

    root.append(frame, foot);
    container.replaceChildren(root);
    refreshIcons();

    // --- Navegação ---
    const stopGlide = enableDrag(track, (dragging) => root.classList.toggle('is-dragging', dragging));
    enableLean(track);

    const page = () => Math.max(120, track.clientWidth * 0.8);
    const go = (direction) => {
      stopGlide();
      track.scrollBy({ left: direction * page(), behavior: reduceMotion() ? 'auto' : 'smooth' });
    };

    prev.addEventListener('click', () => go(-1));
    next.addEventListener('click', () => go(1));

    const updateEdges = () => {
      const max = track.scrollWidth - track.clientWidth;
      const atStart = track.scrollLeft <= 2;
      const atEnd = track.scrollLeft >= max - 2;
      frame.classList.toggle('at-start', atStart);
      frame.classList.toggle('at-end', atEnd);
      prev.disabled = atStart;
      next.disabled = atEnd;
      root.classList.toggle('fits', max <= 2);

      const ratio = track.clientWidth / Math.max(track.scrollWidth, 1);
      thumb.style.width = `${Math.max(ratio * 100, 8)}%`;
      thumb.style.left = `${max > 0 ? (track.scrollLeft / max) * (100 - Math.max(ratio * 100, 8)) : 0}%`;
    };

    track.addEventListener('scroll', updateEdges, { passive: true });

    if ('ResizeObserver' in window) {
      new ResizeObserver(updateEdges).observe(track);
    } else {
      window.addEventListener('resize', updateEdges);
    }

    meter.addEventListener('pointerdown', (event) => {
      stopGlide();
      const seek = (clientX) => {
        const rect = meter.getBoundingClientRect();
        const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
        track.scrollLeft = ratio * (track.scrollWidth - track.clientWidth);
      };
      meter.setPointerCapture(event.pointerId);
      seek(event.clientX);
      const move = (e) => seek(e.clientX);
      const up = () => {
        meter.removeEventListener('pointermove', move);
        meter.removeEventListener('pointerup', up);
        meter.removeEventListener('pointercancel', up);
      };
      meter.addEventListener('pointermove', move);
      meter.addEventListener('pointerup', up);
      meter.addEventListener('pointercancel', up);
    });

    // Teclado: só uma lombada fica na ordem do Tab; as setas passam de uma para outra.
    let current = Math.max(0, spines.findIndex((spine) => spine.classList.contains('is-selected')));

    const setCurrent = (index, focus = true) => {
      spines[current]?.setAttribute('tabindex', '-1');
      current = clamp(index, 0, spines.length - 1);
      const spine = spines[current];
      spine.setAttribute('tabindex', '0');

      if (focus) {
        spine.focus({ preventScroll: true });
        spine.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduceMotion() ? 'auto' : 'smooth' });
      }
    };

    setCurrent(current, false);

    track.addEventListener('keydown', (event) => {
      const index = spines.indexOf(event.target);
      if (index < 0) return;

      const moves = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: spines.length - 1 };

      if (event.key in moves) {
        event.preventDefault();
        setCurrent(moves[event.key]);
      }
    });

    // --- Abrir um livro ---
    row.addEventListener('pointerover', (event) => {
      const spine = event.target.closest?.('.spine');
      if (spine) prefetchCover(byNode.get(spine).book);
    });

    row.addEventListener('focusin', (event) => {
      const spine = event.target.closest?.('.spine');
      if (!spine) return;
      prefetchCover(byNode.get(spine).book);
      current = spines.indexOf(spine);
    });

    row.addEventListener('click', (event) => {
      const spine = event.target.closest('.spine');
      if (!spine || document.querySelector('.shelf-stage')) return;

      const item = byNode.get(spine);
      setCurrent(spines.indexOf(spine), false);
      spines.forEach((node) => node.classList.toggle('is-selected', node === spine));
      selectedId = item.book.id;

      openStage({ spine, book: item.book, seed: item.seed, root, onOpen, refreshIcons });
    });

    // Volta para o livro destacado (ex.: depois de editar os detalhes e a estante ser redesenhada).
    requestAnimationFrame(() => {
      const selected = spines.find((spine) => spine.classList.contains('is-selected'));

      if (selected) {
        track.scrollLeft = selected.offsetLeft - (track.clientWidth - selected.offsetWidth) / 2;
      }

      updateEdges();
    });
  }
};

// ============================================================
// Livro em 3D: sai da estante, gira e mostra a capa
// ============================================================

function buildBook(book, palette) {
  const box = el('div', 'book3d');
  const face = (name) => {
    const node = el('div', `b3-face b3-${name}`);
    box.append(node);
    return node;
  };

  // Frente: a capa cadastrada (ou a capa gerada, como na grade)
  const front = face('front');
  const cover = el('div', 'b3-cover');
  const useGenerated = () => cover.replaceChildren(createCoverElement({ title: book.title, authors: authorsText(book) }));

  if (book.cover_url) {
    const img = el('img');
    img.alt = '';
    img.decoding = 'async';
    img.addEventListener('load', () => img.classList.add('is-loaded'));
    img.addEventListener('error', useGenerated);
    img.src = book.cover_url;

    if (img.complete && img.naturalWidth > 0) {
      img.classList.add('is-loaded');
    }

    cover.append(img);
  } else {
    useGenerated();
  }

  const frontShade = el('span', 'b3-shade');
  const glare = el('span', 'b3-glare');
  front.append(cover, frontShade, glare);

  const spineFace = face('spine');
  spineFace.append(spineLabel(book));
  const spineShade = el('span', 'b3-shade');
  spineFace.append(spineShade);

  face('back');
  face('edge');
  face('top');
  face('bottom');

  paint(box, palette);
  return { box, frontShade, spineShade, glare, spineFace };
}

function setBoxSize(parts, { W, H, T, fontScale, variant }) {
  const { box } = parts;
  box.style.width = `${W}px`;
  box.style.height = `${H}px`;
  box.style.setProperty('--T', `${T}px`);
  box.style.setProperty('--W', `${W}px`);
  box.style.setProperty('--H', `${H}px`);
  box.classList.add(`v${variant}`);
  parts.spineFace.style.fontSize = `${fontScale}px`;
}

function transformAt(state) {
  const { x, y, z, ry, rx, s } = state;
  return `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, ${z.toFixed(2)}px) rotateY(${ry.toFixed(2)}deg) rotateX(${rx.toFixed(2)}deg) scale(${s.toFixed(4)})`;
}

// Trajeto do livro em função do tempo (0 → na estante, 1 → em destaque).
// Cada movimento tem o seu próprio tempo e eles se sobrepõem, como um gesto de verdade:
// primeiro o livro desliza para fora, depois atravessa a tela girando até mostrar a capa.
function flightAt(t, from, to, dims) {
  const pull = easeOut(phase(t, 0, 0.3));
  const move = easeInOut(phase(t, 0.16, 0.74));
  const turn = easeInOut(phase(t, 0.24, 0.76));
  const grow = easeInOut(phase(t, 0.14, 0.78));

  const s = lerp(from.s, 1, grow);
  const ry = 90 * (1 - turn);
  const rad = (ry * Math.PI) / 180;
  // Mantém a face voltada para o usuário no plano da tela (sem "pular" de tamanho).
  const faceDepth = ((dims.W / 2) * Math.sin(rad) + (dims.T / 2) * Math.cos(rad)) * s;
  const out = Math.sin(Math.PI * Math.min(1, pull * 0.5 + move * 0.5)) * Math.min(170, dims.W * 0.6);
  const lift = pull * (1 - move) * Math.min(34, from.h * 0.12);

  return {
    x: lerp(from.x, to.x, move),
    y: lerp(from.y, to.y, move) - lift,
    z: -faceDepth + out,
    ry,
    rx: -7 * Math.sin(Math.PI * phase(t, 0, 0.55)) + 3 * Math.sin(Math.PI * turn),
    s,
    front: 0.85 * (1 - turn) ** 1.5,
    side: 0.55 * turn
  };
}

function buildFlight(from, to, dims, steps = 48) {
  const frames = { box: [], front: [], side: [] };

  for (let i = 0; i <= steps; i += 1) {
    const state = flightAt(i / steps, from, to, dims);
    frames.box.push({ transform: transformAt(state) });
    frames.front.push({ opacity: state.front });
    frames.side.push({ opacity: state.side });
  }

  return frames;
}

function buildInfo(book) {
  const info = el('div', 'stage-info');

  const status = effectiveStatus(book);
  const chip = el('span', `status-chip is-${status}`, statusText(book));

  const title = el('h2', 'stage-title', book.title || 'Sem título');
  title.id = 'stage-title';
  info.append(chip, title);

  const authors = authorsText(book);
  if (authors) info.append(el('p', 'stage-author', authors));

  const facts = [];
  if (Number(book.pages_count) > 0) facts.push(`${book.pages_count} páginas`);
  if (book.published_date) facts.push(String(book.published_date).slice(0, 4));
  if (book.publisher) facts.push(book.publisher);

  if (facts.length) info.append(el('p', 'stage-facts', facts.join(' · ')));

  if (Number(book.rating) > 0) {
    info.append(ratingView.createReadOnly(book.rating));
  }

  const actions = el('div', 'stage-actions');
  const details = el('button', 'btn btn-primary');
  details.type = 'button';
  details.dataset.action = 'details';
  details.append(icon('book-open'), el('span', '', 'Ver detalhes'));

  const back = el('button', 'btn btn-outline');
  back.type = 'button';
  back.dataset.action = 'return';
  const backLabel = el('span', '', 'Devolver');
  backLabel.append(el('span', 'stage-long', ' à estante'));
  back.append(icon('undo-2'), backLabel);

  actions.append(details, back);
  info.append(actions);

  return info;
}

function openStage({ spine, book, seed, root, onOpen, refreshIcons }) {
  const motion = !reduceMotion();
  const palette = palettes.get(spine) || cachedPalette(book, seed) || fallbackPalette(book.title, seed);

  const dialog = el('dialog', 'shelf-stage');
  dialog.setAttribute('aria-labelledby', 'stage-title');

  const veil = el('div', 'stage-veil');
  const layout = el('div', 'stage-layout');
  const slot = el('div', 'stage-slot');
  slot.append(el('span', 'stage-floor'));
  const info = buildInfo(book);
  layout.append(slot, info);

  const scene = el('div', 'stage-scene');
  const parts = buildBook(book, palette);
  scene.append(parts.box);

  const close = el('button', 'icon-btn stage-close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Devolver à estante');
  close.append(icon('x'));

  dialog.append(veil, layout, scene, close);
  document.body.append(dialog);
  dialog.showModal();
  refreshIcons();

  const body = spine.querySelector('.spine-body');
  const variant = Number((spine.className.match(/\bv(\d)\b/) || [])[1] || 0);
  const spineFontPx = parseFloat(getComputedStyle(spine.querySelector('.spine-title')).fontSize) || 12;

  let dims = null;
  let to = null;

  const measure = () => {
    const slotRect = slot.getBoundingClientRect();
    const rect = body.getBoundingClientRect();
    const W = slotRect.width;
    const H = slotRect.height;
    const s0 = rect.height / H;
    const T = rect.width / s0;

    dims = { W, H, T, s0 };
    to = { x: slotRect.left, y: slotRect.top };
    setBoxSize(parts, { W, H, T, fontScale: spineFontPx / s0, variant });

    return {
      x: rect.left + rect.width / 2 - W / 2,
      y: rect.top + rect.height / 2 - H / 2,
      s: s0,
      h: rect.height
    };
  };

  const finalState = () => ({ ...flightAt(1, { x: 0, y: 0, s: 1, h: 0 }, to, dims) });

  // Livro parado em destaque: segue o cursor de leve (e o dedo, ao arrastar sobre ele).
  let tilt = { x: 0, y: 0 };

  const placeFinal = () => {
    const state = finalState();
    parts.box.style.setProperty('--tilt-x', `${tilt.x}deg`);
    parts.box.style.setProperty('--tilt-y', `${tilt.y}deg`);
    parts.box.style.transform = `translate3d(${state.x}px, ${state.y}px, ${state.z}px) rotateY(var(--tilt-y)) rotateX(var(--tilt-x))`;
  };

  let from = measure();
  let state = 'opening';
  let animations = [];

  const finishOpen = () => {
    if (state !== 'opening') return;
    state = 'open';
    animations.forEach((animation) => animation.cancel());
    animations = [];
    parts.frontShade.style.opacity = '0';
    parts.spineShade.style.opacity = '0.55';
    placeFinal();
    parts.box.classList.add('is-resting');
    dialog.classList.add('is-ready');
  };

  spine.classList.add('is-out');
  spine.previousElementSibling?.classList.add('lean-right');
  spine.nextElementSibling?.classList.add('lean-left');

  if (motion) {
    const frames = buildFlight(from, to, dims);
    const timing = { duration: 1150, easing: 'linear', fill: 'both' };
    animations = [
      parts.box.animate(frames.box, timing),
      parts.frontShade.animate(frames.front, timing),
      parts.spineShade.animate(frames.side, timing),
      parts.glare.animate(
        [
          { transform: 'translateX(-130%)', opacity: 0 },
          { transform: 'translateX(-60%)', opacity: 1, offset: 0.3 },
          { transform: 'translateX(130%)', opacity: 0 }
        ],
        { duration: 900, delay: 780, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both' }
      )
    ];
    // as informações entram quando a capa já está quase de frente
    setTimeout(() => dialog.classList.add('is-arriving'), 700);
    animations[0].finished.then(finishOpen, () => {});
  } else {
    dialog.classList.add('is-arriving');
    finishOpen();
  }

  const detailsBtn = info.querySelector('[data-action="details"]');
  setTimeout(() => detailsBtn.focus({ preventScroll: true }), motion ? 720 : 0);

  // --- Inclinação com o cursor / dedo ---
  let drag = null;

  dialog.addEventListener('pointermove', (event) => {
    if (state !== 'open') return;

    if (drag && event.pointerId === drag.id) {
      tilt = { x: clamp(-(event.clientY - drag.y) * 0.15, -16, 16), y: clamp((event.clientX - drag.x) * 0.35, -42, 42) };
      placeFinal();
      return;
    }

    if (event.pointerType !== 'mouse') return;
    const rect = slot.getBoundingClientRect();
    const nx = clamp((event.clientX - (rect.left + rect.width / 2)) / (window.innerWidth / 2), -1, 1);
    const ny = clamp((event.clientY - (rect.top + rect.height / 2)) / (window.innerHeight / 2), -1, 1);
    tilt = { x: -ny * 9, y: nx * 14 };
    placeFinal();
  });

  parts.box.addEventListener('pointerdown', (event) => {
    if (state !== 'open') return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    parts.box.setPointerCapture(event.pointerId);
    parts.box.classList.add('is-grabbed');
  });

  const release = () => {
    if (!drag) return;
    drag = null;
    tilt = { x: 0, y: 0 };
    parts.box.classList.remove('is-grabbed');
    placeFinal();
  };

  parts.box.addEventListener('pointerup', release);
  parts.box.addEventListener('pointercancel', release);

  dialog.addEventListener('pointerleave', () => {
    if (state !== 'open' || drag) return;
    tilt = { x: 0, y: 0 };
    placeFinal();
  });

  const onResize = () => {
    if (state !== 'open') return;
    from = measure();
    placeFinal();
  };

  window.addEventListener('resize', onResize);

  // --- Fechar ---
  const cleanup = () => {
    window.removeEventListener('resize', onResize);
    watcher.disconnect();
    document.removeEventListener('close', onOtherDialogClose, true);
    spine.classList.remove('is-out');
    spine.previousElementSibling?.classList.remove('lean-right');
    spine.nextElementSibling?.classList.remove('lean-left');
    if (dialog.open) dialog.close();
    dialog.remove();
  };

  // Devolve o livro: o mesmo trajeto, ao contrário, até o vão que ficou na estante.
  const putBack = () => {
    if (state === 'closing' || state === 'gone') return;

    if (state === 'opening') {
      animations.forEach((animation) => animation.finish());
      finishOpen();
    }

    state = 'closing';
    dialog.classList.remove('is-ready', 'is-arriving');
    dialog.classList.add('is-leaving');
    parts.box.classList.remove('is-resting');
    spine.previousElementSibling?.classList.remove('lean-right');
    spine.nextElementSibling?.classList.remove('lean-left');

    if (!motion || !spine.isConnected) {
      dialog.classList.add('is-fading');
      setTimeout(() => {
        state = 'gone';
        cleanup();
        spine.focus({ preventScroll: true });
      }, motion ? 220 : 0);
      return;
    }

    from = measure();
    const frames = buildFlight(from, to, dims);
    const timing = { duration: 950, easing: 'linear', fill: 'both', direction: 'reverse' };
    parts.box.style.transform = '';
    const back = [
      parts.box.animate(frames.box, timing),
      parts.frontShade.animate(frames.front, timing),
      parts.spineShade.animate(frames.side, timing)
    ];

    back[0].finished.then(() => {
      state = 'gone';
      spine.classList.add('is-returning');
      cleanup();
      spine.focus({ preventScroll: true });
      setTimeout(() => spine.classList.remove('is-returning'), 500);
    }, () => {});
  };

  // Esc devolve o livro com a animação (em vez de fechar de uma vez)
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    putBack();
  });

  close.addEventListener('click', putBack);
  info.querySelector('[data-action="return"]').addEventListener('click', putBack);
  veil.addEventListener('click', putBack);
  layout.addEventListener('click', (event) => {
    if (event.target === layout) putBack();
  });

  // Ver detalhes: abre a janela de sempre por cima do livro em destaque.
  detailsBtn.addEventListener('click', () => onOpen(book));

  // Ao fechar os detalhes, o foco volta para o livro em destaque.
  const onOtherDialogClose = (event) => {
    if (event.target !== dialog && state === 'open') {
      requestAnimationFrame(() => {
        if (dialog.isConnected) detailsBtn.focus({ preventScroll: true });
      });
    }
  };

  document.addEventListener('close', onOtherDialogClose, true);

  // Se a estante for redesenhada por baixo (livro editado, excluído...), o palco sai de cena.
  const watcher = new MutationObserver(() => {
    if (!root.isConnected && state !== 'gone') {
      state = 'closing';
      dialog.classList.add('is-leaving', 'is-fading');
      setTimeout(() => {
        state = 'gone';
        cleanup();
      }, 220);
    }
  });

  watcher.observe(document.body, { childList: true, subtree: true });
}
