// "Minhas listas" na barra lateral:
// - seta para expandir/recolher (mostra os livros da lista; carregados só na primeira vez);
// - arrastar e soltar para reordenar (mouse, toque longo no celular e teclado com Alt + setas).
// Só a ORDEM de exibição muda: livros e vínculos não são tocados.

const OPEN_KEY = 'hibook-open-lists';
const PREVIEW_LIMIT = 8;
const LONG_PRESS_MS = 350;
const DRAG_THRESHOLD = 4;

function readOpen() {
  try {
    return new Set(JSON.parse(localStorage.getItem(OPEN_KEY) || '[]'));
  } catch {
    return new Set();
  }
}

function saveOpen(set) {
  try {
    localStorage.setItem(OPEN_KEY, JSON.stringify([...set]));
  } catch {
    // preferência visual: sem localStorage, apenas não é lembrada
  }
}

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

// options:
//   lists, counts (Map listId -> número de livros), activeId
//   canReorder: a ordem pode ser salva (migração aplicada)
//   loadBooks(listId) -> Promise<livros>
//   onOpenList(listId), onOpenBook(book)
//   onReorder(idsEmOrdem) -> Promise (se falhar, a ordem anterior volta)
//   onReorderUnavailable(): avisado quando o usuário tenta arrastar sem a migração
//   refreshIcons()
export function renderSidebarLists(container, options) {
  const {
    lists,
    counts = new Map(),
    activeId = null,
    canReorder = false,
    loadBooks,
    onOpenList,
    onOpenBook,
    onReorder,
    onReorderUnavailable,
    refreshIcons = () => {}
  } = options;

  const openSet = readOpen();
  const bookCache = new Map();
  const live = el('span', 'sr-only');
  live.setAttribute('aria-live', 'assertive');

  container.replaceChildren();
  container.classList.toggle('can-reorder', canReorder);

  // Cada desenho registra os próprios ouvintes; os do desenho anterior são removidos.
  container.hibookAbort?.abort();
  const controller = new AbortController();
  container.hibookAbort = controller;
  const { signal } = controller;

  // ---------- Itens ----------
  function createNode(list) {
    const li = el('li', 'list-node');
    li.dataset.listId = list.id;

    const row = el('div', 'list-row');
    if (list.id === activeId) row.classList.add('active');

    const panelId = `list-panel-${list.id}`;

    const toggle = el('button', 'list-toggle');
    toggle.type = 'button';
    toggle.setAttribute('aria-controls', panelId);
    toggle.setAttribute('aria-label', `Mostrar livros de ${list.name}`);
    toggle.append(icon('chevron-right'));

    const link = el('button', 'list-link');
    link.type = 'button';
    link.dataset.listId = list.id;
    if (list.id === activeId) link.setAttribute('aria-current', 'page');
    const name = el('span', 'list-name', list.name);
    name.title = list.name;
    link.appendChild(name);

    const count = counts.get(list.id);
    if (count !== undefined) {
      const badge = el('span', 'list-count', String(count));
      badge.setAttribute('aria-label', `${count} ${count === 1 ? 'livro' : 'livros'}`);
      link.appendChild(badge);
    }

    const handle = el('button', 'list-handle');
    handle.type = 'button';
    handle.setAttribute('aria-label', `Reordenar ${list.name}. Use Alt e as setas para mover.`);
    handle.title = 'Arraste para reordenar';
    handle.append(icon('grip-vertical'));

    row.append(toggle, link, handle);

    const panel = el('div', 'list-panel');
    panel.id = panelId;
    const panelInner = el('div', 'list-panel-inner');
    panel.appendChild(panelInner);

    li.append(row, panel);

    toggle.addEventListener('click', () => setOpen(li, !li.classList.contains('is-open')));
    link.addEventListener('click', () => onOpenList(list.id));

    setOpen(li, openSet.has(list.id), { animate: false });
    return li;
  }

  async function fillPanel(li) {
    const listId = li.dataset.listId;
    const inner = li.querySelector('.list-panel-inner');

    if (bookCache.has(listId)) {
      drawBooks(inner, listId, bookCache.get(listId));
      return;
    }

    inner.replaceChildren(el('p', 'list-books-note', 'Carregando…'));

    try {
      const books = await loadBooks(listId);
      bookCache.set(listId, books);
      drawBooks(inner, listId, books);
    } catch (error) {
      console.error('Erro ao carregar livros da lista:', error);
      inner.replaceChildren(el('p', 'list-books-note', 'Não foi possível carregar.'));
    }
  }

  function drawBooks(inner, listId, books) {
    if (!books.length) {
      inner.replaceChildren(el('p', 'list-books-note', 'Nenhum livro nesta lista.'));
      return;
    }

    const ul = el('ul', 'list-books');

    books.slice(0, PREVIEW_LIMIT).forEach((book) => {
      const item = el('li');
      const button = el('button', 'list-book');
      button.type = 'button';

      const thumb = el('span', 'list-book-thumb');
      if (book.cover_url) {
        const img = el('img');
        img.alt = '';
        img.loading = 'lazy';
        img.src = book.cover_url;
        img.addEventListener('error', () => img.remove());
        thumb.appendChild(img);
      }

      button.append(thumb, el('span', 'list-book-title', book.title));
      button.addEventListener('click', () => onOpenBook(book));
      item.appendChild(button);
      ul.appendChild(item);
    });

    inner.replaceChildren(ul);

    if (books.length > PREVIEW_LIMIT) {
      const more = el('button', 'list-more', `Ver todos (${books.length})`);
      more.type = 'button';
      more.addEventListener('click', () => onOpenList(listId));
      inner.appendChild(more);
    }
  }

  function setOpen(li, open, { animate = true } = {}) {
    const listId = li.dataset.listId;
    const toggle = li.querySelector('.list-toggle');
    const name = li.querySelector('.list-name').textContent;

    li.classList.toggle('no-anim', !animate);
    li.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', `${open ? 'Ocultar' : 'Mostrar'} livros de ${name}`);

    if (open) {
      openSet.add(listId);
      fillPanel(li);
    } else {
      openSet.delete(listId);
    }

    saveOpen(openSet);

    if (!animate) {
      requestAnimationFrame(() => li.classList.remove('no-anim'));
    }
  }

  lists.forEach((list) => container.appendChild(createNode(list)));
  container.appendChild(live);
  refreshIcons();

  // ---------- Reordenação ----------
  const nodes = () => [...container.querySelectorAll(':scope > .list-node')];
  const currentOrder = () => nodes().map((node) => node.dataset.listId);
  const nameOf = (li) => li.querySelector('.list-name').textContent;

  async function commit(previousOrder) {
    const order = currentOrder();

    if (order.join() === previousOrder.join()) {
      return;
    }

    try {
      await onReorder(order);
    } catch (error) {
      // Volta a ordem anterior.
      const byId = new Map(nodes().map((node) => [node.dataset.listId, node]));
      previousOrder.forEach((id) => container.insertBefore(byId.get(id), live));
      throw error;
    }
  }

  // Teclado: Alt + ↑/↓ (ou só as setas, com o foco na alça).
  container.addEventListener('keydown', (event) => {
    const handle = event.target.closest('.list-handle');
    if (!handle || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;

    event.preventDefault();

    if (!canReorder) {
      onReorderUnavailable?.();
      return;
    }

    const li = handle.closest('.list-node');
    const all = nodes();
    const index = all.indexOf(li);
    const target = event.key === 'ArrowUp' ? index - 1 : index + 1;

    if (target < 0 || target >= all.length) return;

    const previous = currentOrder();

    if (event.key === 'ArrowUp') {
      container.insertBefore(li, all[target]);
    } else {
      container.insertBefore(li, all[target].nextSibling);
    }

    handle.focus();
    live.textContent = `${nameOf(li)} movida para a posição ${target + 1} de ${all.length}.`;
    commit(previous).catch(() => {
      live.textContent = 'Não foi possível salvar a nova ordem.';
    });
  }, { signal });

  // Ponteiro (mouse, caneta e toque).
  let drag = null;
  let pressTimer = null;
  let suppressClick = false;

  const indicator = el('div', 'list-drop-indicator');
  indicator.setAttribute('aria-hidden', 'true');

  function beginDrag(li, pointerEvent) {
    if (!canReorder) {
      onReorderUnavailable?.();
      return;
    }

    const all = nodes();
    // Recolhe os painéis durante o arraste (alturas uniformes).
    all.forEach((node) => node.classList.add('drag-collapsed'));
    container.classList.add('is-sorting');

    const containerTop = container.getBoundingClientRect().top;
    const metrics = all.map((node) => ({ node, top: node.offsetTop, height: node.offsetHeight }));
    const startIndex = all.indexOf(li);
    const itemTop = li.offsetTop;
    const pointerOffset = pointerEvent.clientY - containerTop - itemTop;

    drag = {
      li,
      metrics,
      startIndex,
      targetIndex: startIndex,
      pointerOffset,
      height: li.offsetHeight,
      previous: currentOrder(),
      lastY: pointerEvent.clientY,
      scrollParent: container.closest('.sidebar'),
      raf: null
    };

    li.classList.add('is-dragging');
    container.appendChild(indicator);
    navigator.vibrate?.(12);
    moveTo(pointerEvent.clientY);
    autoScroll();
  }

  function moveTo(clientY) {
    if (!drag) return;

    drag.lastY = clientY;
    const containerTop = container.getBoundingClientRect().top;
    const y = clientY - containerTop - drag.pointerOffset;
    const { metrics, startIndex, height } = drag;
    const start = metrics[startIndex];

    drag.li.style.transform = `translateY(${y - start.top}px)`;

    // Índice de destino: onde o centro do item arrastado cai.
    const center = y + height / 2;
    let target = metrics.length - 1;

    for (let i = 0; i < metrics.length; i += 1) {
      if (center < metrics[i].top + metrics[i].height / 2) {
        target = i;
        break;
      }
    }

    drag.targetIndex = target;

    metrics.forEach((m, i) => {
      if (i === startIndex) return;
      let shift = 0;
      if (startIndex < target && i > startIndex && i <= target) shift = -height;
      if (startIndex > target && i >= target && i < startIndex) shift = height;
      m.node.style.transform = shift ? `translateY(${shift}px)` : '';
    });

    // Linha indicadora no espaço onde o item vai cair.
    let lineTop;
    if (target <= startIndex) {
      lineTop = metrics[target].top;
    } else {
      lineTop = metrics[target].top + metrics[target].height - height;
    }
    indicator.style.transform = `translateY(${target === startIndex ? start.top : lineTop}px)`;
    indicator.style.height = `${height}px`;
  }

  // Rola a barra lateral quando o ponteiro chega perto das bordas.
  function autoScroll() {
    if (!drag) return;

    const scroller = drag.scrollParent;
    if (scroller) {
      const rect = scroller.getBoundingClientRect();
      const edge = 48;
      let delta = 0;
      if (drag.lastY < rect.top + edge) delta = -8;
      if (drag.lastY > rect.bottom - edge) delta = 8;

      if (delta) {
        scroller.scrollTop += delta;
        moveTo(drag.lastY);
      }
    }

    drag.raf = requestAnimationFrame(autoScroll);
  }

  function endDrag(cancelled = false) {
    if (!drag) return;

    const { li, startIndex, targetIndex, previous, raf, metrics } = drag;
    cancelAnimationFrame(raf);
    drag = null;

    metrics.forEach((m) => {
      m.node.style.transform = '';
    });

    li.classList.remove('is-dragging');
    indicator.remove();
    container.classList.remove('is-sorting');
    nodes().forEach((node) => node.classList.remove('drag-collapsed'));

    if (cancelled || targetIndex === startIndex) return;

    const all = metrics.map((m) => m.node);
    const reference = targetIndex > startIndex ? all[targetIndex].nextSibling : all[targetIndex];
    container.insertBefore(li, reference);

    // Pequena animação de "assentar".
    li.classList.add('just-dropped');
    setTimeout(() => li.classList.remove('just-dropped'), 300);

    live.textContent = `${nameOf(li)} movida para a posição ${targetIndex + 1} de ${all.length}.`;
    commit(previous).catch(() => {
      live.textContent = 'Não foi possível salvar a nova ordem.';
    });
  }

  container.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || drag) return;

    const li = event.target.closest('.list-node');
    if (!li || !container.contains(li)) return;

    const onHandle = Boolean(event.target.closest('.list-handle'));
    const onRow = Boolean(event.target.closest('.list-row'));
    if (!onRow) return;

    const startX = event.clientX;
    const startY = event.clientY;
    const isTouch = event.pointerType !== 'mouse';
    let started = false;

    const cleanup = () => {
      clearTimeout(pressTimer);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      li.removeEventListener('touchmove', blockScroll);
    };

    const start = (e) => {
      started = true;
      suppressClick = true;
      beginDrag(li, e);
      if (!drag) cleanup();
    };

    // Durante o arraste por toque, a página não pode rolar.
    const blockScroll = (e) => {
      if (drag) e.preventDefault();
    };

    const onMove = (e) => {
      const distance = Math.hypot(e.clientX - startX, e.clientY - startY);

      if (!started) {
        if (isTouch && !onHandle) {
          // Toque longo: mexeu antes do tempo = é rolagem, não arraste.
          if (distance > 8) cleanup();
          return;
        }

        if (distance > DRAG_THRESHOLD) start(e);
        return;
      }

      moveTo(e.clientY);
    };

    const onUp = () => {
      cleanup();
      if (started) endDrag(false);
      setTimeout(() => {
        suppressClick = false;
      }, 0);
    };

    const onCancel = () => {
      cleanup();
      if (started) endDrag(true);
      suppressClick = false;
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    li.addEventListener('touchmove', blockScroll, { passive: false });

    if (isTouch && !onHandle) {
      pressTimer = setTimeout(() => start({ clientX: startX, clientY: startY }), LONG_PRESS_MS);
    }
  }, { signal });

  // Depois de arrastar, o "clique" de soltar não abre a lista.
  container.addEventListener(
    'click',
    (event) => {
      if (suppressClick) {
        event.preventDefault();
        event.stopPropagation();
        suppressClick = false;
      }
    },
    { capture: true, signal }
  );

  // Toque longo não deve abrir o menu de contexto do sistema.
  container.addEventListener('contextmenu', (event) => {
    if (drag || event.pointerType === 'touch') event.preventDefault();
  }, { signal });

  return {
    // Limpa o cache de livros (ex.: depois de editar um livro).
    invalidate() {
      bookCache.clear();
      nodes()
        .filter((node) => node.classList.contains('is-open'))
        .forEach((node) => fillPanel(node));
    }
  };
}
