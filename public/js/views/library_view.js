// Página da estante (geral ou de uma lista): resumo, "Continuar lendo",
// busca, filtros e ordenação. Tudo roda no navegador, sobre os livros já carregados.

import { galleryView, createCover } from './gallery_view.js';
import { shelfView } from './shelf_view.js';
import { effectiveStatus, authorsText, normalizeText } from './book_meta.js';
import { calculateProgress } from './progress_view.js';
import { cachedPalette, spinePalette, colorSortKey, compareColorKeys } from './spine_color.js';
import { bookSeed } from './shelf_spine.js';

const PREFS_KEY = 'hibook-library-prefs';

const FILTERS = [
  { value: 'all', label: 'Todos' },
  { value: 'reading', label: 'Lendo' },
  { value: 'want', label: 'Quero ler' },
  { value: 'read', label: 'Lidos' },
  { value: 'abandoned', label: 'Abandonados' },
  { value: 'favorite', label: 'Favoritos' }
];

const SORTS = [
  { value: 'recent', label: 'Adicionados recentemente' },
  { value: 'title', label: 'Título (A–Z)' },
  { value: 'author', label: 'Autor (A–Z)' },
  { value: 'rating', label: 'Melhor avaliados' },
  { value: 'progress', label: 'Progresso de leitura' },
  { value: 'color', label: 'Cor da lombada' }
];

// Modos de visualização: grade de capas (padrão) ou Modo Estante (lombadas).
const VIEWS = [
  { value: 'grid', label: 'Capas', icon: 'layout-grid' },
  { value: 'shelf', label: 'Estante', icon: 'library' }
];

function readPrefs() {
  try {
    const prefs = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    return {
      filter: FILTERS.some((f) => f.value === prefs.filter) ? prefs.filter : 'all',
      sort: SORTS.some((s) => s.value === prefs.sort) ? prefs.sort : 'recent',
      view: VIEWS.some((v) => v.value === prefs.view) ? prefs.view : 'grid'
    };
  } catch {
    return { filter: 'all', sort: 'recent', view: 'grid' };
  }
}

function savePrefs(prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // preferência visual: sem localStorage, apenas não é lembrada
  }
}

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true });

function sortBooks(books, sort) {
  const list = [...books];
  const byTitle = (a, b) => collator.compare(a.title ?? '', b.title ?? '');

  switch (sort) {
    case 'title':
      return list.sort(byTitle);
    case 'author':
      return list.sort((a, b) => collator.compare(authorsText(a) || '~', authorsText(b) || '~') || byTitle(a, b));
    case 'rating':
      return list.sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1) || byTitle(a, b));
    case 'progress':
      return list.sort(
        (a, b) =>
          calculateProgress(b.current_page, b.pages_count).fraction -
            calculateProgress(a.current_page, a.pages_count).fraction || byTitle(a, b)
      );
    case 'color': {
      // Degradê pela cor da lombada (a mesma tirada da capa). Livros cuja cor ainda
      // não foi lida ficam no fim até a leitura terminar.
      const keys = new Map(
        list.map((book) => {
          const palette = cachedPalette(book, bookSeed(book));
          return [book, palette ? colorSortKey(palette.bg) : [3, 0, 0]];
        })
      );
      return list.sort((a, b) => compareColorKeys(keys.get(a), keys.get(b)) || byTitle(a, b));
    }
    default:
      return list; // já vem do banco do mais recente para o mais antigo
  }
}

function matches(book, filter, query) {
  if (filter === 'favorite' && !book.is_favorite) return false;
  if (filter !== 'all' && filter !== 'favorite' && effectiveStatus(book) !== filter) return false;

  if (query) {
    const haystack = normalizeText(`${book.title} ${book.authors ?? ''} ${(book.categories ?? []).join(' ')}`);
    return query.split(/\s+/).every((term) => haystack.includes(term));
  }

  return true;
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

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export const libraryView = {
  // options:
  //   books, onOpen(book), refreshIcons()
  //   showContinue: mostra a faixa "Continuar lendo"
  //   emptyInfo: { icon, title, text, action } quando não há nenhum livro
  //   actions: elemento opcional com ações da página (ex.: menu da lista)
  render(container, { books, onOpen, refreshIcons = () => {}, showContinue = false, emptyInfo, actions = null, subtitle = '' }) {
    const page = el('div', 'library');

    // --- Resumo ---
    const summary = el('div', 'library-summary');
    const counts = el('p', 'library-count');
    const readCount = books.filter((book) => effectiveStatus(book) === 'read').length;
    counts.textContent = books.length
      ? `${plural(books.length, 'livro', 'livros')} · ${plural(readCount, 'lido', 'lidos')}`
      : subtitle;
    summary.appendChild(counts);

    if (actions) {
      summary.appendChild(actions);
    }

    page.appendChild(summary);

    if (books.length === 0) {
      const emptyBox = el('div');
      galleryView.renderEmpty(emptyBox, emptyInfo);
      page.appendChild(emptyBox);
      container.replaceChildren(page);
      refreshIcons();
      return;
    }

    // --- Continuar lendo ---
    if (showContinue) {
      const reading = books
        .filter((book) => effectiveStatus(book) === 'reading')
        .slice(0, 8);

      if (reading.length) {
        const shelf = el('section', 'continue-shelf');
        shelf.setAttribute('aria-labelledby', 'continue-title');
        const head = el('h3', 'section-heading', 'Continuar lendo');
        head.id = 'continue-title';
        const row = el('div', 'continue-row');

        reading.forEach((book) => {
          const progress = calculateProgress(book.current_page, book.pages_count);
          const item = el('button', 'continue-item');
          item.type = 'button';
          item.setAttribute('aria-label', `Continuar ${book.title}`);

          const info = el('span', 'continue-info');
          info.append(el('span', 'continue-title', book.title));

          if (authorsText(book)) {
            info.append(el('span', 'continue-author', authorsText(book)));
          }

          const bar = el('span', 'continue-bar');
          const fill = el('span');
          fill.style.width = `${progress.hasTotal ? progress.fraction * 100 : 0}%`;
          bar.appendChild(fill);
          info.append(bar, el('span', 'continue-pages', progress.hasTotal
            ? `Página ${progress.current} de ${progress.total} · ${progress.percent}%`
            : `Página ${progress.current}`));

          item.append(createCover(book, { showProgress: false }), info);
          item.addEventListener('click', () => onOpen(book));
          row.appendChild(item);
        });

        shelf.append(head, row);
        page.appendChild(shelf);
      }
    }

    // --- Barra de ferramentas ---
    const prefs = readPrefs();
    let query = '';

    const toolbar = el('div', 'library-toolbar');

    const search = el('label', 'search-field');
    search.append(icon('search'));
    const input = el('input');
    Object.assign(input, { type: 'search', placeholder: 'Buscar por título, autor ou categoria', autocomplete: 'off' });
    input.setAttribute('aria-label', 'Buscar na estante');
    search.appendChild(input);

    const chips = el('div', 'filter-chips');
    chips.setAttribute('role', 'radiogroup');
    chips.setAttribute('aria-label', 'Filtrar por situação');

    const chipButtons = FILTERS.map((filter) => {
      const button = el('button', 'filter-chip', filter.label);
      button.type = 'button';
      button.dataset.value = filter.value;
      button.setAttribute('role', 'radio');
      button.addEventListener('click', () => {
        prefs.filter = filter.value;
        savePrefs(prefs);
        draw();
      });
      chips.appendChild(button);
      return button;
    });

    const sortWrap = el('label', 'sort-field');
    sortWrap.append(icon('arrow-down-up'));
    const select = el('select');
    select.setAttribute('aria-label', 'Ordenar livros');
    SORTS.forEach((sort) => {
      const option = el('option', '', sort.label);
      option.value = sort.value;
      select.appendChild(option);
    });
    select.value = prefs.sort;
    select.addEventListener('change', () => {
      prefs.sort = select.value;
      savePrefs(prefs);
      draw();
    });
    sortWrap.appendChild(select);

    const viewToggle = el('div', 'view-toggle');
    viewToggle.setAttribute('role', 'radiogroup');
    viewToggle.setAttribute('aria-label', 'Modo de visualização');

    const viewButtons = VIEWS.map((view) => {
      const button = el('button');
      button.type = 'button';
      button.dataset.value = view.value;
      button.setAttribute('role', 'radio');
      button.title = view.value === 'shelf' ? 'Modo Estante' : 'Grade de capas';
      button.append(icon(view.icon), el('span', '', view.label));
      button.addEventListener('click', () => {
        if (prefs.view === view.value) return;
        prefs.view = view.value;
        savePrefs(prefs);
        draw({ switching: true });
      });
      viewToggle.appendChild(button);
      return button;
    });

    const toolbarEnd = el('div', 'toolbar-end');
    toolbarEnd.append(sortWrap, viewToggle);

    toolbar.append(search, chips, toolbarEnd);
    page.appendChild(toolbar);

    const result = el('p', 'library-result');
    result.setAttribute('role', 'status');
    const gridHost = el('div');
    page.append(result, gridHost);

    let timer = null;
    input.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        query = normalizeText(input.value.trim());
        draw();
      }, 120);
    });

    // Ordenar por cor precisa da cor de todas as capas. As que faltam são lidas uma vez
    // (ficam guardadas no navegador) e a lista é redesenhada quando terminam.
    let colorJob = null;

    const ensureColors = (list) => {
      const missing = list.filter((book) => !cachedPalette(book, bookSeed(book)));
      if (!missing.length || colorJob) return Boolean(colorJob);

      colorJob = Promise.allSettled(missing.map((book) => spinePalette(book, bookSeed(book)))).then(() => {
        colorJob = null;
        if (prefs.sort === 'color' && page.isConnected) draw();
      });

      return true;
    };

    function draw({ switching = false } = {}) {
      viewButtons.forEach((button) => {
        const active = button.dataset.value === prefs.view;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-checked', String(active));
      });

      gridHost.classList.toggle('is-switching', switching);

      chipButtons.forEach((button) => {
        const active = button.dataset.value === prefs.filter;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-checked', String(active));
      });

      const matching = books.filter((book) => matches(book, prefs.filter, query));
      const visible = sortBooks(matching, prefs.sort);
      const filtered = prefs.filter !== 'all' || query;
      const loadingColors = prefs.sort === 'color' && ensureColors(matching);
      result.textContent = loadingColors
        ? 'Lendo as cores das capas para organizar…'
        : filtered
          ? plural(visible.length, 'livro encontrado', 'livros encontrados')
          : '';

      if (visible.length === 0) {
        galleryView.renderEmpty(gridHost, {
          icon: 'search-x',
          title: 'Nenhum livro encontrado',
          text: 'Tente outro termo de busca ou outro filtro.',
          action: {
            label: 'Limpar filtros',
            icon: 'x',
            onClick: () => {
              input.value = '';
              query = '';
              prefs.filter = 'all';
              savePrefs(prefs);
              draw();
            }
          }
        });
      } else if (prefs.view === 'shelf') {
        shelfView.render(gridHost, visible, { onOpen, refreshIcons });
      } else {
        galleryView.renderBooks(gridHost, visible, onOpen);
      }

      refreshIcons();
    }

    container.replaceChildren(page);
    draw();
  }
};
