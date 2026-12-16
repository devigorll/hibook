// Modo Estante: os livros viram lombadas em prateleiras que se percorrem na horizontal,
// com um painel que mostra as informações do livro em destaque.
// - Uma prateleira só, ou uma por situação (Lendo, Quero ler, Lidos...), à escolha.
// - De tempos em tempos, alguns livros ficam deitados, empilhados (shelf_layout.js).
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
  prefetchCover,
  addWear,
  addRibbon,
  readingProgress
} from './shelf_spine.js';
import { groupShelves, arrangeShelf } from './shelf_layout.js';
import { cachedPalette } from './spine_color.js';

const PREFS_KEY = 'hibook-shelf-prefs';

function readPrefs() {
  try {
    const prefs = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    return { byStatus: prefs.byStatus !== false };
  } catch {
    return { byStatus: true };
  }
}

function savePrefs(prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // preferência visual: sem localStorage, apenas não é lembrada
  }
}

// Livro em destaque: continua o mesmo quando a estante é redesenhada (ex.: depois de editar).
let selectedId = null;

const lerp = (a, b, t) => a + (b - a) * t;

function createSpine(book, index, { lying = false } = {}) {
  const seed = bookSeed(book);
  const shape = spineShape(book, seed);
  const authors = authorsText(book);
  const progress = readingProgress(book);

  const spine = el('button', `spine v${shape.variant}${lying ? ' is-lying' : ''}`);
  spine.type = 'button';
  spine.tabIndex = -1;
  spine.dataset.index = String(index);
  spine.style.setProperty('--w', String(shape.width));
  spine.style.setProperty('--h', String(shape.height));
  spine.style.setProperty('--i', String(Math.min(index, 24)));

  const reading = progress?.percent != null ? `. Lendo, ${progress.percent}%` : '';
  spine.setAttribute('aria-label', `${book.title}${authors ? `, de ${authors}` : ''}${reading}. Tirar da estante`);

  const body = el('span', 'spine-body');
  const face = el('span', 'spine-face');
  face.append(spineLabel(book));
  addWear(face, book, seed);
  body.append(face);
  addRibbon(body, book);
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

// Posição horizontal de um elemento dentro da área que rola (vale para livros dentro de pilhas).
function leftIn(track, node) {
  return node.getBoundingClientRect().left - track.getBoundingClientRect().left + track.scrollLeft;
}

function segmented(label, options, value, onChange) {
  const group = el('div', 'shelf-switch');
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', label);

  const buttons = options.map((option) => {
    const button = el('button', '', option.label);
    button.type = 'button';
    button.setAttribute('role', 'radio');
    button.addEventListener('click', () => {
      if (option.value !== value) onChange(option.value);
    });
    group.append(button);
    return { button, option };
  });

  buttons.forEach(({ button, option }) => {
    button.classList.toggle('is-active', option.value === value);
    button.setAttribute('aria-checked', String(option.value === value));
  });

  return group;
}

export const shelfView = {
  // books: livros já filtrados e ordenados. onOpen(book): abre os detalhes de sempre.
  render(container, books, options) {
    const { onOpen, refreshIcons = () => {} } = options;
    const prefs = readPrefs();
    const shelves = groupShelves(books, { byStatus: prefs.byStatus, statusOf: effectiveStatus });
    const grouped = prefs.byStatus && shelves.length > 1;
    // Ordem de leitura da estante (de cima para baixo, da esquerda para a direita).
    const ordered = shelves.flatMap((shelf) => shelf.books);

    const root = el('section', 'shelf');
    root.setAttribute('aria-label', 'Estante');

    const main = el('div', 'shelf-main');

    // ---------- Cabeçalho: agrupar e compartilhar ----------
    const head = el('div', 'shelf-head');
    const groupSwitch = segmented(
      'Organização das prateleiras',
      [
        { value: true, label: 'Por situação' },
        { value: false, label: 'Uma prateleira' }
      ],
      prefs.byStatus,
      (value) => {
        savePrefs({ ...prefs, byStatus: value });
        shelfView.render(container, books, options);
        refreshIcons();
      }
    );

    const share = el('button', 'btn btn-outline btn-sm shelf-share');
    share.type = 'button';
    share.setAttribute('aria-label', 'Compartilhar a estante como imagem');
    share.append(icon('share-2'), el('span', '', 'Compartilhar'));
    share.addEventListener('click', async () => {
      share.disabled = true;
      try {
        const { openShelfShare } = await import('./shelf_share.js');
        await openShelfShare({ shelves: grouped ? shelves : [{ ...shelves[0], books: ordered, label: '' }], total: ordered.length, refreshIcons });
      } finally {
        share.disabled = false;
      }
    });

    head.append(groupSwitch, share);

    const bookcase = el('div', `shelf-case${grouped ? ' is-grouped' : ''}`);
    const spines = [];
    const units = [];

    // A espessura segue o formato da foto real da lombada, quando houver.
    const fitPhoto = (spine, row) => (aspect) => {
      if (spine.classList.contains('is-lying')) return;
      const scale = parseFloat(getComputedStyle(spine).getPropertyValue('--spine-scale')) || 1;
      const height = row.clientHeight * (parseFloat(spine.style.getPropertyValue('--h')) || 0.9);
      if (height > 0) spine.style.setProperty('--w', String(clamp(Math.round((height * aspect) / scale), 18, 96)));
    };

    shelves.forEach((shelf, shelfIndex) => {
      const start = spines.length;
      const unit = el('section', 'shelf-unit');
      const frame = el('div', 'shelf-frame');
      const track = el('div', 'shelf-track');
      const count = `${shelf.books.length} ${shelf.books.length === 1 ? 'livro' : 'livros'}`;
      track.setAttribute('role', 'group');
      track.setAttribute('aria-label', grouped ? `${shelf.label}, ${count}` : `Lombadas, ${count}. Use as setas para percorrer`);

      if (grouped) {
        const label = el('h3', 'shelf-label');
        label.append(el('span', '', shelf.label), el('small', '', String(shelf.books.length)));
        unit.append(label);
      }

      const row = el('div', 'shelf-row');
      const board = el('div', 'shelf-board');
      board.setAttribute('aria-hidden', 'true');

      const prev = el('button', 'shelf-nav is-prev');
      prev.type = 'button';
      prev.setAttribute('aria-label', grouped ? `Voltar em ${shelf.label}` : 'Voltar na estante');
      prev.append(icon('chevron-left'));

      const next = el('button', 'shelf-nav is-next');
      next.type = 'button';
      next.setAttribute('aria-label', grouped ? `Avançar em ${shelf.label}` : 'Avançar na estante');
      next.append(icon('chevron-right'));

      const unitSpines = [];

      const colorObserver =
        'IntersectionObserver' in window
          ? new IntersectionObserver(
              (entries) => {
                entries.forEach((entry) => {
                  if (!entry.isIntersecting) return;
                  colorObserver.unobserve(entry.target);
                  loadPalette(entry.target, ordered[Number(entry.target.dataset.index)]);
                });
              },
              { root: track, rootMargin: '0px 480px' }
            )
          : null;

      const addSpine = (book, parent, lying) => {
        const index = spines.length;
        const { spine, face, painted } = createSpine(book, index, { lying });
        spines.push(spine);
        unitSpines.push(spine);
        parent.append(spine);
        addSpinePhoto(face, book, { onAspect: fitPhoto(spine, row) });

        if (!painted) {
          if (colorObserver) colorObserver.observe(spine);
          else loadPalette(spine, book);
        }
      };

      const layout = arrangeShelf(shelf.books.length, {
        seedOf: (i) => bookSeed(shelf.books[i]),
        widthOf: (i) => spineShape(shelf.books[i]).width
      });

      layout.forEach((item) => {
        if (item.type === 'book') {
          addSpine(shelf.books[item.index], row, false);
          return;
        }

        // Pilha: o primeiro livro fica embaixo; cada um um pouco desalinhado, como na vida real.
        const stack = el('span', 'spine-stack');
        item.indices.forEach((i, level) => {
          addSpine(shelf.books[i], stack, true);
          const seed = bookSeed(shelf.books[i]);
          spines[spines.length - 1].style.setProperty('--sx', `${((seed >>> 3) % 13) - 6 + (level % 2 ? 3 : -2)}px`);
        });
        row.append(stack);
      });

      track.append(row);
      frame.append(track, board, prev, next);
      unit.append(frame);
      bookcase.append(unit);
      units.push({ unit, frame, track, prev, next, spines: unitSpines, start, end: spines.length, label: shelf.label, index: shelfIndex });
    });

    const foot = el('div', 'shelf-foot');
    const hint = el('p', 'shelf-hint');
    hint.textContent = coarsePointer()
      ? 'Deslize para percorrer. Toque numa lombada para tirar o livro.'
      : 'Arraste ou use as setas para percorrer. Clique numa lombada para tirar o livro.';
    foot.append(hint);

    // Barra de posição: só com uma prateleira (com várias, cada uma tem suas setas).
    const meter = grouped ? null : el('div', 'shelf-meter');
    const thumb = meter ? el('span', 'shelf-meter-thumb') : null;

    if (meter) {
      meter.setAttribute('aria-hidden', 'true');
      meter.append(thumb);
      foot.append(meter);
    }

    main.append(head, bookcase, foot);

    // Painel do livro em destaque
    const panel = el('aside', 'shelf-panel');
    panel.setAttribute('aria-label', 'Livro em destaque');

    root.append(main, panel);
    container.replaceChildren(root);

    const unitOf = (index) => units.find((u) => index >= u.start && index < u.end) || units[0];

    // ---------- Livro em destaque ----------
    let current = ordered.findIndex((book) => book.id === selectedId);
    if (current < 0) current = Math.max(0, ordered.findIndex((book) => effectiveStatus(book) === 'reading'));

    const drawPanel = (animate) => {
      const book = ordered[current];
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
      index = clamp(index, 0, ordered.length - 1);
      if (index === current && panel.firstChild) return;
      spines[current]?.classList.remove('is-selected');
      current = index;
      selectedId = ordered[index].id;
      spines[index].classList.add('is-selected');
      drawPanel(animate);
    };

    spines[current].classList.add('is-selected');
    drawPanel(false);

    // ---------- Navegação (cada prateleira rola sozinha) ----------
    const behavior = () => (reduceMotion() ? 'auto' : 'smooth');
    let draggingNow = false;

    units.forEach((u) => {
      const { track, frame, prev, next } = u;
      u.stopGlide = enableDrag(track, (dragging) => {
        draggingNow = dragging;
        root.classList.toggle('is-dragging', dragging);
      });
      enableLean(track, u.spines);

      const go = (direction) => {
        u.stopGlide();
        track.scrollBy({ left: direction * Math.max(120, track.clientWidth * 0.8), behavior: behavior() });
      };

      prev.addEventListener('click', () => go(-1));
      next.addEventListener('click', () => go(1));

      u.updateEdges = () => {
        const max = track.scrollWidth - track.clientWidth;
        const atStart = track.scrollLeft <= 2;
        const atEnd = track.scrollLeft >= max - 2;
        frame.classList.toggle('at-start', atStart);
        frame.classList.toggle('at-end', atEnd);
        frame.classList.toggle('fits', max <= 2);
        prev.disabled = atStart;
        next.disabled = atEnd;

        if (thumb) {
          root.classList.toggle('fits', max <= 2);
          const size = Math.max((track.clientWidth / Math.max(track.scrollWidth, 1)) * 100, 8);
          thumb.style.width = `${size}%`;
          thumb.style.transform = `translateX(${max > 0 ? (track.scrollLeft / max) * ((100 - size) / size) * 100 : 0}%)`;
        }
      };

      track.addEventListener('scroll', u.updateEdges, { passive: true });

      if ('ResizeObserver' in window) {
        new ResizeObserver(u.updateEdges).observe(track);
      } else {
        window.addEventListener('resize', u.updateEdges);
      }

      // No toque não há "passar o cursor": o destaque acompanha a lombada no centro da prateleira.
      if (coarsePointer()) {
        let settleTimer = 0;
        track.addEventListener(
          'scroll',
          () => {
            clearTimeout(settleTimer);
            settleTimer = setTimeout(() => {
              if (document.querySelector('.shelf-stage')) return;
              const center = track.getBoundingClientRect().left + track.clientWidth / 2;
              let best = -1;
              let bestDistance = Infinity;
              u.spines.forEach((spine) => {
                const rect = spine.getBoundingClientRect();
                const distance = Math.abs(rect.left + rect.width / 2 - center);
                if (distance < bestDistance) {
                  bestDistance = distance;
                  best = Number(spine.dataset.index);
                }
              });
              if (best >= 0) select(best);
            }, 160);
          },
          { passive: true }
        );
      }
    });

    const stopAll = () => units.forEach((u) => u.stopGlide());

    if (meter) {
      const track = units[0].track;
      meter.addEventListener('pointerdown', (event) => {
        stopAll();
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
    }

    // Teclado: só uma lombada fica na ordem do Tab. ← → percorrem a estante;
    // ↑ ↓ passam para a prateleira de cima ou de baixo, no livro mais próximo.
    let focusIndex = current;

    const scrollToSpine = (spine) => {
      const track = spine.closest('.shelf-track');
      const left = leftIn(track, spine);
      const right = left + spine.offsetWidth;

      if (left < track.scrollLeft + 24 || right > track.scrollLeft + track.clientWidth - 24) {
        track.scrollTo({ left: left - (track.clientWidth - spine.offsetWidth) / 2, behavior: behavior() });
      }
    };

    const setFocus = (index, focus = true) => {
      spines[focusIndex]?.setAttribute('tabindex', '-1');
      focusIndex = clamp(index, 0, spines.length - 1);
      const spine = spines[focusIndex];
      spine.setAttribute('tabindex', '0');

      if (focus) {
        spine.focus({ preventScroll: true });
        scrollToSpine(spine);
        spine.closest('.shelf-unit')?.scrollIntoView({ block: 'nearest', behavior: behavior() });
      }
    };

    setFocus(current, false);

    const nearestIn = (u, x) => {
      let best = u.start;
      let bestDistance = Infinity;
      u.spines.forEach((spine) => {
        const rect = spine.getBoundingClientRect();
        const distance = Math.abs(rect.left + rect.width / 2 - x);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = Number(spine.dataset.index);
        }
      });
      return best;
    };

    bookcase.addEventListener('keydown', (event) => {
      const index = spines.indexOf(event.target);
      if (index < 0) return;

      const u = unitOf(index);
      let target = null;

      if (event.key === 'ArrowRight') target = index + 1;
      else if (event.key === 'ArrowLeft') target = index - 1;
      else if (event.key === 'Home') target = u.start;
      else if (event.key === 'End') target = u.end - 1;
      else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const other = units[u.index + (event.key === 'ArrowDown' ? 1 : -1)];
        if (!other) return;
        const rect = event.target.getBoundingClientRect();
        target = nearestIn(other, rect.left + rect.width / 2);
      }

      if (target !== null) {
        event.preventDefault();
        setFocus(target);
      }
    });

    // Cursor sobre a lombada: o painel mostra aquele livro (com uma pequena espera, sem piscar).
    let hoverTimer = 0;

    bookcase.addEventListener('pointerover', (event) => {
      const spine = event.target.closest?.('.spine');
      if (!spine || event.pointerType !== 'mouse' || draggingNow) return;
      const index = Number(spine.dataset.index);
      prefetchCover(ordered[index]);
      clearTimeout(hoverTimer);
      hoverTimer = setTimeout(() => select(index), 140);
    });

    bookcase.addEventListener('pointerout', () => clearTimeout(hoverTimer));

    bookcase.addEventListener('pointerdown', (event) => {
      const spine = event.target.closest?.('.spine');
      if (spine) prefetchCover(ordered[Number(spine.dataset.index)]);
    });

    bookcase.addEventListener('focusin', (event) => {
      const spine = event.target.closest?.('.spine');
      if (!spine || document.querySelector('.shelf-stage')) return;
      const index = Number(spine.dataset.index);
      focusIndex = index;
      prefetchCover(ordered[index]);
      select(index);
    });

    // ---------- Tirar o livro da estante ----------
    // Deixa a lombada à vista (na horizontal e, com várias prateleiras, na vertical), sem animar:
    // o palco mede a posição logo em seguida.
    const reveal = (index) => {
      const spine = spines[index];
      const u = unitOf(index);
      const track = u.track;
      const left = leftIn(track, spine);
      const right = left + spine.offsetWidth;

      if (left < track.scrollLeft + 24 || right > track.scrollLeft + track.clientWidth - 24) {
        u.stopGlide();
        track.scrollLeft = left - (track.clientWidth - spine.offsetWidth) / 2;
      }

      const rect = u.frame.getBoundingClientRect();
      if (rect.top < 0 || rect.bottom > window.innerHeight) {
        window.scrollTo({ top: window.scrollY + rect.top - Math.max(16, (window.innerHeight - rect.height) / 2), behavior: 'instant' });
      }
    };

    const pull = (index) => {
      if (document.querySelector('.shelf-stage')) return;
      stopAll();
      clearTimeout(hoverTimer);
      select(index, { animate: false });
      setFocus(index, false);
      reveal(index);

      openStage({
        books: ordered,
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

    bookcase.addEventListener('click', (event) => {
      const spine = event.target.closest('.spine');
      if (spine) pull(Number(spine.dataset.index));
    });

    // Volta para o livro em destaque (ex.: depois de editar os detalhes e a estante ser redesenhada).
    requestAnimationFrame(() => {
      const spine = spines[current];
      const u = unitOf(current);
      if (spine && current > u.start) {
        u.track.scrollLeft = leftIn(u.track, spine) - (u.track.clientWidth - spine.offsetWidth) / 2;
      }
      units.forEach((each) => each.updateEdges());
    });
  }
};
