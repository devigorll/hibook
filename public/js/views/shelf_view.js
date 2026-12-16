// Modo Estante: os livros viram lombadas numa prateleira que se percorre na horizontal,
// com um painel que mostra as informações do livro em destaque.
// - A cor de cada lombada vem da capa cadastrada (spine_color.js); se o livro tiver
//   foto da lombada, ela é usada no lugar da lombada gerada.
// - Ao escolher uma lombada, o livro sai da estante em 3D (shelf_stage.js).
// Não busca dados: recebe a mesma lista de livros (já filtrada e ordenada) da grade.

import { authorsText, effectiveStatus } from './book_meta.js';
import { bookInfo } from './shelf_info.js';
import { openStage } from './shelf_stage.js';
import {
  clamp,
  el,
  icon,
  reduceMotion,
  coarsePointer,
  bookSeed,
  spineShape,
  spineLabel,
  paint,
  loadPalette,
  addSpinePhoto,
  prefetchCover
} from './shelf_spine.js';
import { cachedPalette } from './spine_color.js';

// Livro em destaque: continua o mesmo quando a estante é redesenhada (ex.: depois de editar).
let selectedId = null;

const lerp = (a, b, t) => a + (b - a) * t;

function createSpine(book, index) {
  const seed = bookSeed(book);
  const shape = spineShape(book, seed);
  const authors = authorsText(book);

  const spine = el('button', `spine v${shape.variant}`);
  spine.type = 'button';
  spine.tabIndex = -1;
  spine.dataset.index = String(index);
  spine.style.setProperty('--w', String(shape.width));
  spine.style.setProperty('--h', String(shape.height));
  spine.style.setProperty('--i', String(Math.min(index, 24)));
  spine.setAttribute('aria-label', `${book.title}${authors ? `, de ${authors}` : ''}. Tirar da estante`);

  const body = el('span', 'spine-body');

  if (effectiveStatus(book) === 'reading') {
    body.append(el('span', 'spine-bookmark'));
  }

  const face = el('span', 'spine-face');
  face.append(spineLabel(book));
  body.append(face);
  spine.append(body);

  const palette = cachedPalette(book, seed);
  if (palette) paint(spine, palette);

  return { spine, face, painted: Boolean(palette) };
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
      velocity = lerp(velocity, (lastX - event.clientX) / Math.max(1, now - lastT), 0.35);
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

      // Inércia com atrito constante (sem trancos no fim).
      let v = velocity * 16;
      const step = () => {
        if (Math.abs(v) < 0.35) return;
        track.scrollLeft += v;
        v *= 0.94;
        glide = requestAnimationFrame(step);
      };

      if (!reduceMotion()) glide = requestAnimationFrame(step);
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

// Ao rolar, as lombadas visíveis giram de leve no sentido do movimento e voltam ao parar.
// Só as visíveis recebem o giro: o custo não cresce com o tamanho da biblioteca.
function enableLean(track, spines) {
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

  spines.forEach((spine) => seen.observe(spine));

  let last = track.scrollLeft;
  let lastT = performance.now();
  let lean = 0;
  let target = 0;
  let frame = 0;

  const tick = () => {
    target *= 0.85;
    lean = lerp(lean, target, 0.16);

    if (Math.abs(lean) < 0.05 && Math.abs(target) < 0.05) {
      visible.forEach((spine) => spine.style.removeProperty('--lean'));
      frame = 0;
      return;
    }

    const value = `${lean.toFixed(2)}deg`;
    visible.forEach((spine) => spine.style.setProperty('--lean', value));
    frame = requestAnimationFrame(tick);
  };

  track.addEventListener(
    'scroll',
    () => {
      const now = performance.now();
      const v = (track.scrollLeft - last) / Math.max(8, now - lastT);
      last = track.scrollLeft;
      lastT = now;
      target = clamp(-v * 3.5, -6, 6);
      if (!frame) frame = requestAnimationFrame(tick);
    },
    { passive: true }
  );
}

export const shelfView = {
  // books: livros já filtrados e ordenados. onOpen(book): abre os detalhes de sempre.
  render(container, books, { onOpen, refreshIcons = () => {} }) {
    const root = el('section', 'shelf');
    root.setAttribute('aria-label', 'Estante');

    const main = el('div', 'shelf-main');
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

    // A espessura segue o formato da foto real da lombada, quando houver.
    const fitPhoto = (spine) => (aspect) => {
      const scale = parseFloat(getComputedStyle(spine).getPropertyValue('--spine-scale')) || 1;
      const height = row.clientHeight * (parseFloat(spine.style.getPropertyValue('--h')) || 0.9);
      if (height > 0) spine.style.setProperty('--w', String(clamp(Math.round((height * aspect) / scale), 18, 96)));
    };

    const colorObserver =
      'IntersectionObserver' in window
        ? new IntersectionObserver(
            (entries) => {
              entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                colorObserver.unobserve(entry.target);
                loadPalette(entry.target, books[Number(entry.target.dataset.index)]);
              });
            },
            { root: track, rootMargin: '0px 480px' }
          )
        : null;

    books.forEach((book, index) => {
      const { spine, face, painted } = createSpine(book, index);
      spines.push(spine);
      row.append(spine);
      addSpinePhoto(face, book, { onAspect: fitPhoto(spine) });

      if (!painted) {
        if (colorObserver) colorObserver.observe(spine);
        else loadPalette(spine, book);
      }
    });

    track.append(row);
    frame.append(track, board, prev, next);

    const foot = el('div', 'shelf-foot');
    const hint = el('p', 'shelf-hint');
    hint.textContent = coarsePointer()
      ? 'Deslize para percorrer. Toque numa lombada para tirar o livro.'
      : 'Arraste ou use as setas para percorrer. Clique numa lombada para tirar o livro.';

    const meter = el('div', 'shelf-meter');
    meter.setAttribute('aria-hidden', 'true');
    const thumb = el('span', 'shelf-meter-thumb');
    meter.append(thumb);
    foot.append(hint, meter);
    main.append(frame, foot);

    // Painel do livro em destaque
    const panel = el('aside', 'shelf-panel');
    panel.setAttribute('aria-label', 'Livro em destaque');

    root.append(main, panel);
    container.replaceChildren(root);

    // ---------- Livro em destaque ----------
    let current = books.findIndex((book) => book.id === selectedId);
    if (current < 0) current = Math.max(0, books.findIndex((book) => effectiveStatus(book) === 'reading'));

    const drawPanel = (animate) => {
      const book = books[current];
      const info = bookInfo(book, { mode: 'panel' });
      info.querySelector('[data-action="pull"]').addEventListener('click', () => pull(current));
      info.querySelector('[data-action="details"]').addEventListener('click', () => onOpen(book));
      panel.replaceChildren(info);
      refreshIcons();

      if (animate && !reduceMotion()) {
        info.animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], {
          duration: 260,
          easing: 'cubic-bezier(.2,.8,.2,1)'
        });
      }
    };

    const select = (index, { animate = true } = {}) => {
      index = clamp(index, 0, books.length - 1);
      if (index === current && panel.firstChild) return;
      spines[current]?.classList.remove('is-selected');
      current = index;
      selectedId = books[index].id;
      spines[index].classList.add('is-selected');
      drawPanel(animate);
    };

    spines[current].classList.add('is-selected');
    drawPanel(false);

    // ---------- Navegação ----------
    const stopGlide = enableDrag(track, (dragging) => root.classList.toggle('is-dragging', dragging));
    enableLean(track, spines);

    const behavior = () => (reduceMotion() ? 'auto' : 'smooth');
    const go = (direction) => {
      stopGlide();
      track.scrollBy({ left: direction * Math.max(120, track.clientWidth * 0.8), behavior: behavior() });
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

      const size = Math.max((track.clientWidth / Math.max(track.scrollWidth, 1)) * 100, 8);
      thumb.style.width = `${size}%`;
      thumb.style.transform = `translateX(${max > 0 ? (track.scrollLeft / max) * ((100 - size) / size) * 100 : 0}%)`;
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
        track.scrollLeft = clamp((clientX - rect.left) / rect.width, 0, 1) * (track.scrollWidth - track.clientWidth);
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

    // No toque não há "passar o cursor": o destaque acompanha a lombada no centro da estante.
    if (coarsePointer()) {
      let settleTimer = 0;
      track.addEventListener(
        'scroll',
        () => {
          clearTimeout(settleTimer);
          settleTimer = setTimeout(() => {
            if (document.querySelector('.shelf-stage')) return;
            const center = track.getBoundingClientRect().left + track.clientWidth / 2;
            let best = current;
            let bestDistance = Infinity;
            spines.forEach((spine, index) => {
              const rect = spine.getBoundingClientRect();
              const distance = Math.abs(rect.left + rect.width / 2 - center);
              if (distance < bestDistance) {
                bestDistance = distance;
                best = index;
              }
            });
            select(best);
          }, 160);
        },
        { passive: true }
      );
    }

    // Teclado: só uma lombada fica na ordem do Tab; as setas passam de uma para outra.
    let focusIndex = current;

    const setFocus = (index, focus = true) => {
      spines[focusIndex]?.setAttribute('tabindex', '-1');
      focusIndex = clamp(index, 0, spines.length - 1);
      const spine = spines[focusIndex];
      spine.setAttribute('tabindex', '0');

      if (focus) {
        spine.focus({ preventScroll: true });
        spine.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: behavior() });
      }
    };

    setFocus(current, false);

    track.addEventListener('keydown', (event) => {
      const index = spines.indexOf(event.target);
      if (index < 0) return;

      const moves = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: spines.length - 1 };

      if (event.key in moves) {
        event.preventDefault();
        setFocus(moves[event.key]);
      }
    });

    // Cursor sobre a lombada: o painel mostra aquele livro (com uma pequena espera, sem piscar).
    let hoverTimer = 0;

    row.addEventListener('pointerover', (event) => {
      const spine = event.target.closest?.('.spine');
      if (!spine || event.pointerType !== 'mouse' || track.classList.contains('is-dragging')) return;
      const index = Number(spine.dataset.index);
      prefetchCover(books[index]);
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(() => select(index), 140);
    });

    row.addEventListener('pointerout', () => clearTimeout(hoverTimer));

    row.addEventListener('pointerdown', (event) => {
      const spine = event.target.closest?.('.spine');
      if (spine) prefetchCover(books[Number(spine.dataset.index)]);
    });

    row.addEventListener('focusin', (event) => {
      const spine = event.target.closest?.('.spine');
      if (!spine || document.querySelector('.shelf-stage')) return;
      const index = Number(spine.dataset.index);
      focusIndex = index;
      prefetchCover(books[index]);
      select(index);
    });

    // ---------- Tirar o livro da estante ----------
    const reveal = (index) => {
      const spine = spines[index];
      const left = spine.offsetLeft;
      const right = left + spine.offsetWidth;

      if (left < track.scrollLeft + 24 || right > track.scrollLeft + track.clientWidth - 24) {
        stopGlide();
        track.scrollLeft = left - (track.clientWidth - spine.offsetWidth) / 2;
      }
    };

    const pull = (index) => {
      if (document.querySelector('.shelf-stage')) return;
      stopGlide();
      clearTimeout(hoverTimer);
      select(index, { animate: false });
      setFocus(index, false);
      reveal(index);

      openStage({
        books,
        index,
        shelf: {
          root,
          onOpen,
          refreshIcons,
          spineAt: (i) => spines[i],
          reveal,
          select: (i) => {
            select(i, { animate: false });
            setFocus(i, false);
          },
          onClosed: (i) => select(i, { animate: false })
        }
      });
    };

    row.addEventListener('click', (event) => {
      const spine = event.target.closest('.spine');
      if (spine) pull(Number(spine.dataset.index));
    });

    // Volta para o livro em destaque (ex.: depois de editar os detalhes e a estante ser redesenhada).
    requestAnimationFrame(() => {
      const spine = spines[current];
      if (spine && current > 0) {
        track.scrollLeft = spine.offsetLeft - (track.clientWidth - spine.offsetWidth) / 2;
      }
      updateEdges();
    });
  }
};
