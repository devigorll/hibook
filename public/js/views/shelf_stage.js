// Palco do Modo Estante: o livro sai da prateleira em 3D, gira e mostra a capa,
// ao lado das principais informações. Dá para passar para o livro vizinho sem voltar à estante
// (setas, teclado ou deslizando o livro) e devolvê-lo ao lugar com o caminho inverso.

import { createCoverElement } from './cover_art.js';
import { authorsText } from './book_meta.js';
import { bookInfo } from './shelf_info.js';
import {
  clamp,
  el,
  icon,
  reduceMotion,
  bookSeed,
  spineShape,
  spineLabel,
  paint,
  paletteFor,
  addSpinePhoto,
  addWear,
  prefetchCover
} from './shelf_spine.js';
import { flightFrames, flightState, channelsAt, transformOf, restingTransform, swapFrames, OPEN_MS, CLOSE_MS } from './shelf_motion.js';

const PERSPECTIVE = 1700;

// Espera a capa decodificar (no máximo `ms`), para ela não "piscar" no meio do giro.
function settle(promise, ms) {
  return Promise.race([promise || Promise.resolve(), new Promise((resolve) => setTimeout(resolve, ms))]);
}

// Os vizinhos em pé se apoiam no vão deixado pelo livro (pilhas e livros deitados não se mexem).
const standing = (node) => node?.classList.contains('spine') && !node.classList.contains('is-lying');

function leanNeighbors(spine, out) {
  if (!standing(spine)) return;
  const before = spine.previousElementSibling;
  const after = spine.nextElementSibling;
  if (standing(before)) before.classList.toggle('lean-right', out);
  if (standing(after)) after.classList.toggle('lean-left', out);
}

function buildBook(book, spine) {
  const holder = el('div', 'b3-holder');
  holder.style.perspective = `${PERSPECTIVE}px`;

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
    img.draggable = false;
    img.addEventListener('load', () => img.classList.add('is-loaded'));
    img.addEventListener('error', useGenerated);
    img.src = book.cover_url;
    if (img.complete && img.naturalWidth > 0) img.classList.add('is-loaded');
    cover.append(img);
  } else {
    useGenerated();
  }

  const frontShade = el('span', 'b3-shade');
  const glare = el('span', 'b3-glare');
  front.append(cover, frontShade, glare);

  const spineFace = face('spine');
  spineFace.append(spineLabel(book));
  addWear(spineFace, book);
  addSpinePhoto(spineFace, book, { eager: true });
  const spineShade = el('span', 'b3-shade');
  spineFace.append(spineShade);

  face('back');
  face('edge');
  face('top');
  face('bottom');

  const seed = bookSeed(book);
  box.classList.add(`v${spineShape(book, seed).variant}`);
  paint(box, paletteFor(spine, book, seed));

  holder.append(box);
  return { holder, box, frontShade, spineShade, glare, spineFace };
}

export function openStage({ books, index, shelf }) {
  const motion = !reduceMotion();

  const dialog = el('dialog', 'shelf-stage');
  dialog.setAttribute('aria-labelledby', 'stage-title');
  dialog.setAttribute('aria-roledescription', 'livro em destaque');

  const veil = el('div', 'stage-veil');
  const layout = el('div', 'stage-layout');
  const bookArea = el('div', 'stage-book');
  const slot = el('div', 'stage-slot');
  slot.append(el('span', 'stage-floor'));

  const prev = el('button', 'stage-nav is-prev');
  prev.type = 'button';
  prev.setAttribute('aria-label', 'Livro anterior');
  prev.append(icon('chevron-left'));

  const next = el('button', 'stage-nav is-next');
  next.type = 'button';
  next.setAttribute('aria-label', 'Próximo livro');
  next.append(icon('chevron-right'));

  const counter = el('p', 'stage-counter');
  bookArea.append(prev, slot, next, counter);

  const infoWrap = el('div', 'stage-info');
  layout.append(bookArea, infoWrap);

  const scene = el('div', 'stage-scene');

  const close = el('button', 'icon-btn stage-close');
  close.type = 'button';
  close.setAttribute('aria-label', 'Devolver à estante');
  close.append(icon('x'));

  dialog.append(veil, layout, scene, close);
  document.body.append(dialog);
  dialog.showModal();

  let current = index;
  let state = 'opening';
  let parts = null;
  let dims = null;
  let to = null;
  let tilt = { x: 0, y: 0, dx: 0 };
  let animations = [];
  let closeAfterSwap = false;

  // ---------- Informações ----------
  const setInfo = (book, animate) => {
    const info = bookInfo(book, { mode: 'stage' });
    info.querySelector('[data-action="details"]').addEventListener('click', () => shelf.onOpen(books[current]));
    info.querySelector('[data-action="return"]').addEventListener('click', () => putBack());

    if (animate && motion) {
      const old = infoWrap.firstElementChild;
      const swap = () => {
        infoWrap.replaceChildren(info);
        infoWrap.scrollTop = 0;
        info.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], {
          duration: 320,
          easing: 'cubic-bezier(.2,.8,.2,1)'
        });
        shelf.refreshIcons();
      };

      if (old) {
        old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: 'ease-in', fill: 'forwards' }).finished.then(swap, swap);
      } else {
        swap();
      }
    } else {
      infoWrap.replaceChildren(info);
      infoWrap.scrollTop = 0;
      shelf.refreshIcons();
    }

    counter.textContent = books.length > 1 ? `${current + 1} de ${books.length}` : '';
    prev.disabled = current <= 0;
    next.disabled = current >= books.length - 1;
  };

  // ---------- Medidas ----------
  const measureSlot = () => {
    const rect = slot.getBoundingClientRect();
    return { W: rect.width, H: rect.height, to: { x: rect.left, y: rect.top } };
  };

  // Ponto de partida: exatamente sobre a lombada (tamanho de layout, sem efeitos de hover).
  const measureSpine = (spine, W, H) => {
    const body = spine.querySelector('.spine-body');
    const rect = body.getBoundingClientRect();
    const height = body.offsetHeight || rect.height;
    const width = body.offsetWidth || rect.width;
    const s0 = height / H;

    // Livro deitado numa pilha: parte girado 90° no plano da tela e se endireita no caminho.
    const rz = spine.classList.contains('is-lying') ? -90 : 0;

    return {
      from: { x: rect.left + rect.width / 2 - W / 2, y: rect.top + rect.height / 2 - H / 2, s: s0, h: rz ? width : height, rz },
      T: width / s0,
      font: parseFloat(getComputedStyle(spine.querySelector('.spine-title')).fontSize) || 12,
      s0
    };
  };

  // A câmera fica de frente para a vaga do livro: em destaque ele aparece reto, sem mostrar
  // o miolo de cima ou de baixo, e o giro tem a mesma profundidade em qualquer tamanho de tela.
  const aimCamera = (p) => {
    p.holder.style.perspectiveOrigin = `${to.x + dims.W / 2}px ${to.y + dims.H / 2}px`;
  };

  const sizeBook = (p, W, H, T, fontPx) => {
    p.box.style.width = `${W}px`;
    p.box.style.height = `${H}px`;
    p.box.style.setProperty('--W', `${W}px`);
    p.box.style.setProperty('--H', `${H}px`);
    p.box.style.setProperty('--T', `${T}px`);
    p.spineFace.style.fontSize = `${fontPx}px`;
  };

  const placeFinal = () => {
    if (!parts) return;
    parts.box.style.transform = restingTransform(to, dims, tilt);
  };

  // ---------- Estante por trás ----------
  const markOut = (i, out) => {
    const spine = shelf.spineAt(i);
    if (!spine) return;
    spine.classList.toggle('is-out', out);
    leanNeighbors(spine, out);
  };

  // ---------- Abrir ----------
  const begin = async () => {
    const book = books[current];
    const spine = shelf.spineAt(current);
    const slotSize = measureSlot();
    const start = measureSpine(spine, slotSize.W, slotSize.H);

    dims = { W: slotSize.W, H: slotSize.H, T: start.T };
    to = slotSize.to;
    parts = buildBook(book, spine);
    sizeBook(parts, dims.W, dims.H, dims.T, start.font / start.s0);
    aimCamera(parts);
    scene.append(parts.holder);

    // Primeiro quadro: o livro em 3D coincide com a lombada; só então a lombada some.
    const first = flightState(channelsAt(0, 'open'), start.from, to, dims);
    parts.box.style.transform = transformOf(first);
    parts.frontShade.style.opacity = String(first.front);
    markOut(current, true);
    setInfo(book, false);

    if (!motion) {
      finishOpen();
      return;
    }

    await settle(prefetchCover(book), 260);
    if (state !== 'opening') return;

    const frames = flightFrames('open', start.from, to, dims);
    const timing = { duration: OPEN_MS, easing: 'linear', fill: 'both' };
    animations = [
      parts.box.animate(frames.box, timing),
      parts.frontShade.animate(frames.front, timing),
      parts.spineShade.animate(frames.side, timing),
      parts.glare.animate(
        [
          { transform: 'translateX(-130%)', opacity: 0 },
          { transform: 'translateX(-50%)', opacity: 1, offset: 0.35 },
          { transform: 'translateX(130%)', opacity: 0 }
        ],
        { duration: 1000, delay: OPEN_MS * 0.58, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'both' }
      )
    ];

    setTimeout(() => dialog.classList.add('is-arriving'), OPEN_MS * 0.5);
    animations[0].finished.then(finishOpen, () => {});
  };

  function finishOpen() {
    if (state !== 'opening') return;
    state = 'open';
    animations.forEach((animation) => animation.cancel());
    animations = [];
    parts.frontShade.style.opacity = '0';
    parts.spineShade.style.opacity = '0.5';
    placeFinal();
    parts.box.classList.add('is-resting');
    dialog.classList.add('is-arriving', 'is-ready');
    infoWrap.querySelector('[data-action="details"]')?.focus({ preventScroll: true });
  }

  // ---------- Trocar de livro ----------
  const swap = (dir) => {
    const target = current + dir;
    if (state !== 'open' || target < 0 || target >= books.length) return;

    state = 'swapping';
    const old = parts;
    old.box.classList.remove('is-resting', 'is-grabbed');

    markOut(current, false);
    current = target;
    shelf.reveal(current);
    shelf.select(current);
    markOut(current, true);

    const book = books[current];
    const spine = shelf.spineAt(current);
    const start = measureSpine(spine, dims.W, dims.H);
    const T = start.T;
    const incoming = buildBook(book, spine);
    sizeBook(incoming, dims.W, dims.H, T, start.font / start.s0);
    aimCamera(incoming);
    incoming.frontShade.style.opacity = '0';
    incoming.spineShade.style.opacity = '0.5';
    prefetchCover(book);
    setInfo(book, true);

    const finish = () => {
      old.holder.remove();
      parts = incoming;
      dims = { ...dims, T };
      tilt = { x: 0, y: 0, dx: 0 };
      placeFinal();
      parts.box.classList.add('is-resting');
      state = 'open';

      if (closeAfterSwap) {
        closeAfterSwap = false;
        putBack();
      }
    };

    if (!motion) {
      scene.append(incoming.holder);
      finish();
      return;
    }

    const outFrames = swapFrames(to, dims, dir, 'out');
    old.box.style.transform = '';
    old.box.animate(outFrames.box, { duration: 300, easing: 'linear', fill: 'forwards' });
    old.holder.animate(outFrames.fade, { duration: 300, easing: 'linear', fill: 'forwards' });

    const inDims = { ...dims, T };
    const inFrames = swapFrames(to, inDims, dir, 'in');
    incoming.box.style.transform = inFrames.box[0].transform;
    incoming.holder.style.opacity = '0';
    scene.append(incoming.holder);

    const timing = { duration: 560, delay: 110, easing: 'linear', fill: 'backwards' };
    incoming.box.animate(inFrames.box, timing);
    incoming.holder.animate(inFrames.fade, timing).finished.then(() => {
      incoming.holder.style.opacity = '';
      finish();
    }, finish);
    incoming.box.style.transform = inFrames.box[inFrames.box.length - 1].transform;
  };

  prev.addEventListener('click', () => swap(-1));
  next.addEventListener('click', () => swap(1));

  dialog.addEventListener('keydown', (event) => {
    if (event.target.closest?.('input, textarea, select')) return;
    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      swap(-1);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      swap(1);
    }
  });

  // ---------- Cursor e gestos ----------
  let drag = null;

  dialog.addEventListener('pointermove', (event) => {
    if (state !== 'open') return;

    if (drag && event.pointerId === drag.id) {
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      drag.last = { x: event.clientX, t: performance.now() };
      tilt = { x: clamp(-dy * 0.08, -10, 10), y: clamp(dx * 0.22, -32, 32), dx: dx * 0.35 };
      placeFinal();
      return;
    }

    if (event.pointerType !== 'mouse') return;
    const rect = slot.getBoundingClientRect();
    const nx = clamp((event.clientX - (rect.left + rect.width / 2)) / (window.innerWidth / 2), -1, 1);
    const ny = clamp((event.clientY - (rect.top + rect.height / 2)) / (window.innerHeight / 2), -1, 1);
    tilt = { x: -ny * 8, y: nx * 12, dx: 0 };
    placeFinal();
  });

  scene.addEventListener('pointerdown', (event) => {
    if (state !== 'open' || !event.target.closest('.book3d')) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, t: performance.now(), last: null };
    parts.box.setPointerCapture(event.pointerId);
    parts.box.classList.add('is-grabbed');
  });

  const release = (event) => {
    if (!drag || (event && event.pointerId !== drag.id)) return;
    const dx = (drag.last?.x ?? drag.x) - drag.x;
    const speed = Math.abs(dx) / Math.max(1, (drag.last?.t ?? drag.t) - drag.t);
    drag = null;
    parts?.box.classList.remove('is-grabbed');

    // Deslizar o livro para o lado troca para o vizinho.
    if (state === 'open' && (Math.abs(dx) > 90 || (Math.abs(dx) > 36 && speed > 0.55))) {
      const dir = dx < 0 ? 1 : -1;
      if (current + dir >= 0 && current + dir < books.length) {
        swap(dir);
        return;
      }
    }

    tilt = { x: 0, y: 0, dx: 0 };
    placeFinal();
  };

  scene.addEventListener('pointerup', release);
  scene.addEventListener('pointercancel', release);

  dialog.addEventListener('pointerleave', () => {
    if (state !== 'open' || drag) return;
    tilt = { x: 0, y: 0, dx: 0 };
    placeFinal();
  });

  const onResize = () => {
    if (state !== 'open') return;
    const size = measureSlot();
    const ratio = size.H / dims.H;
    dims = { W: size.W, H: size.H, T: dims.T * ratio };
    to = size.to;
    sizeBook(parts, dims.W, dims.H, dims.T, parseFloat(parts.spineFace.style.fontSize) * ratio);
    aimCamera(parts);
    placeFinal();
  };

  window.addEventListener('resize', onResize);

  // ---------- Devolver ----------
  const cleanup = () => {
    window.removeEventListener('resize', onResize);
    watcher.disconnect();
    document.removeEventListener('close', onOtherDialogClose, true);
    markOut(current, false);
    if (dialog.open) dialog.close();
    dialog.remove();
    shelf.onClosed?.(current);
  };

  function putBack() {
    if (state === 'closing' || state === 'gone') return;

    if (state === 'opening') {
      animations.forEach((animation) => animation.finish());
      finishOpen();
    }

    // Pediu para devolver no meio da troca: devolve assim que o novo livro chegar.
    if (state === 'swapping') {
      closeAfterSwap = true;
      return;
    }

    state = 'closing';
    dialog.classList.remove('is-ready', 'is-arriving');
    dialog.classList.add('is-leaving');
    parts.box.classList.remove('is-resting', 'is-grabbed');

    const spine = shelf.spineAt(current);

    if (!motion || !spine?.isConnected) {
      dialog.classList.add('is-fading');
      setTimeout(() => {
        state = 'gone';
        cleanup();
        spine?.focus({ preventScroll: true });
      }, motion ? 220 : 0);
      return;
    }

    // A lombada pode ter saído da vista (troca de livros): a estante rola até ela antes da volta.
    shelf.reveal(current);
    leanNeighbors(spine, false);

    const start = measureSpine(spine, dims.W, dims.H);
    const frames = flightFrames('close', start.from, to, dims);
    const timing = { duration: CLOSE_MS, easing: 'linear', fill: 'both' };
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
  }

  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    putBack();
  });

  close.addEventListener('click', putBack);
  veil.addEventListener('click', putBack);
  layout.addEventListener('click', (event) => {
    if (event.target === layout || event.target === bookArea) putBack();
  });

  // Ao fechar os detalhes, o foco volta para o livro em destaque.
  const onOtherDialogClose = (event) => {
    if (event.target !== dialog && state === 'open') {
      requestAnimationFrame(() => {
        if (dialog.isConnected) infoWrap.querySelector('[data-action="details"]')?.focus({ preventScroll: true });
      });
    }
  };

  document.addEventListener('close', onOtherDialogClose, true);

  // Se a estante for redesenhada por baixo (livro editado ou excluído), o palco sai de cena.
  const watcher = new MutationObserver(() => {
    if (!shelf.root.isConnected && state !== 'gone') {
      state = 'gone';
      dialog.classList.add('is-leaving', 'is-fading');
      setTimeout(() => {
        watcher.disconnect();
        window.removeEventListener('resize', onResize);
        document.removeEventListener('close', onOtherDialogClose, true);
        if (dialog.open) dialog.close();
        dialog.remove();
      }, 220);
    }
  });

  watcher.observe(document.body, { childList: true, subtree: true });

  begin();
}
