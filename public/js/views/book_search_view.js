// Adicionar livro: busca nos catálogos (Google Books + Open Library) enquanto o usuário digita.
// Resultados compactos; "Adicionar" abre o formulário já preenchido.
// Cadastro manual sempre a um clique, abaixo da busca.

import { bookSearchService } from '../services/book_search_service.js';
import { normalizeText } from './book_meta.js';

const names = (() => {
  try {
    return new Intl.DisplayNames(['pt-BR'], { type: 'language' });
  } catch {
    return null;
  }
})();

const langName = (code) => {
  try {
    return names?.of(code) || code;
  } catch {
    return code;
  }
};

const SOURCE = { google: 'Google Books', openlibrary: 'Open Library' };
const MIN_CHARS = 3;
const DEBOUNCE_MS = 450;

// Estado da última busca (volta preenchida ao retornar do formulário).
let state = { q: '', items: [], keys: new Set(), page: 0, hasMore: false };
let controller = null;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function icon(name) {
  const i = document.createElement('i');
  i.setAttribute('data-lucide', name);
  i.setAttribute('aria-hidden', 'true');
  return i;
}

function button(cls, iconName, label, onClick) {
  const b = el('button', cls);
  b.type = 'button';
  if (iconName) b.appendChild(icon(iconName));
  b.appendChild(el('span', '', label));
  b.addEventListener('click', onClick);
  return b;
}

const refreshIcons = () => window.lucide?.createIcons?.();

// owned: { isbns: Set, titles: Set } — livros que já estão na estante.
function isOwned(item, owned) {
  if (!owned) return false;
  if ((item.isbn13 && owned.isbns.has(item.isbn13)) || (item.isbn10 && owned.isbns.has(item.isbn10))) return true;
  return owned.titles.has(normalizeText(item.title));
}

function resultRow(item, owned, onSelect) {
  const row = el('article', 'sr-row');

  const cover = el('div', 'sr-cover');
  const placeholder = () => cover.replaceChildren(icon('book'));

  if (item.coverUrl) {
    const img = el('img');
    img.loading = 'lazy';
    img.alt = '';
    img.addEventListener('error', placeholder);
    img.src = bookSearchService.coverThumbUrl(item.coverUrl);
    cover.appendChild(img);
  } else {
    placeholder();
  }

  const info = el('div', 'sr-info');
  const title = el('h4', 'sr-title', item.title);
  info.appendChild(title);

  info.appendChild(el('p', 'sr-authors', item.authors.join(', ') || 'Autor não informado'));

  const facts = [item.year, item.publisher, item.pages && `${item.pages} págs.`].filter(Boolean).join(' · ');
  if (facts) info.appendChild(el('p', 'sr-facts', facts));

  const tags = el('div', 'sr-tags');
  if (isOwned(item, owned)) tags.appendChild(el('span', 'sr-owned', 'Na sua estante'));
  if (item.editionLabel) tags.appendChild(el('span', 'sr-tag', item.editionLabel));
  if (tags.childElementCount) info.appendChild(tags);

  // Dados técnicos ficam recolhidos.
  const meta = [
    ['Idioma', item.language && langName(item.language)],
    ['ISBN-13', item.isbn13],
    ['ISBN-10', item.isbn10],
    ['Fonte', item.sources.map((s) => SOURCE[s] || s).join(', ')]
  ].filter(([, v]) => v);

  if (meta.length) {
    const details = el('details', 'sr-details');
    details.appendChild(el('summary', '', 'Detalhes da edição'));
    const dl = el('dl');
    meta.forEach(([k, v]) => dl.append(el('dt', '', k), el('dd', '', String(v))));
    details.appendChild(dl);
    info.appendChild(details);
  }

  const add = button('btn btn-primary sr-add', 'plus', 'Adicionar', () => onSelect(item));
  add.setAttribute('aria-label', `Adicionar ${item.title}`);

  row.append(cover, info, add);
  return row;
}

export const bookSearchView = {
  // onSelect(edição, voltar) / onManual(voltar) / onImport() / owned: livros já na estante
  render(container, { onManual, onSelect, onImport = null, owned = null }) {
    const page = el('div', 'add-book');

    const head = el('div', 'add-head');
    head.append(
      el('h3', 'add-title', 'Encontre o livro'),
      el('p', 'add-text', 'Digite o título, o autor ou o ISBN, ou leia o código de barras com a câmera. Os dados e a capa são preenchidos para você.')
    );

    const form = el('form', 'add-search');
    form.noValidate = true;
    form.setAttribute('role', 'search');

    const label = el('label', 'sr-only', 'Título, autor ou ISBN');
    label.htmlFor = 'bs-query';

    const field = el('div', 'search-field is-large');
    const input = el('input');
    Object.assign(input, {
      id: 'bs-query',
      type: 'search',
      maxLength: 120,
      autocomplete: 'off',
      placeholder: 'Ex.: Dom Casmurro, Machado de Assis ou 9788535910663',
      value: state.q
    });
    field.append(icon('search'), input);

    // Código de barras: lê o ISBN pela câmera e busca na hora.
    const scan = button('btn btn-outline add-scan', 'scan-barcode', 'Ler código de barras', async () => {
      controller?.abort();
      clearTimeout(timer);
      scan.disabled = true;

      try {
        const { barcodeView } = await import('./barcode_view.js');
        const isbn = await barcodeView.open();
        if (!isbn) return;
        input.value = isbn.isbn13;
        await run(isbn.isbn13, 0, { scanned: true });
      } catch (error) {
        console.error('Leitor de código de barras indisponível:', error);
        draw('Não foi possível abrir o leitor de código de barras. Digite o ISBN.', true);
      } finally {
        scan.disabled = false;
      }
    });
    scan.setAttribute('aria-label', 'Ler o código de barras com a câmera');

    const searchRow = el('div', 'add-search-row');
    searchRow.append(field, scan);
    form.append(label, searchRow);

    const status = el('p', 'add-status');
    status.setAttribute('role', 'status');

    const results = el('div', 'sr-list');
    const more = button('btn btn-outline sr-more', 'chevrons-down', 'Mostrar mais resultados', () => run(state.q, state.page + 1));
    more.hidden = true;

    const back = () => this.render(container, { onManual, onSelect, onImport, owned });

    const manual = el('div', 'add-manual');
    manual.append(
      el('span', '', 'Não encontrou o livro?'),
      button('btn btn-outline', 'pencil', 'Cadastrar manualmente', () => {
        controller?.abort();
        onManual(back);
      })
    );

    page.append(head, form, status, results, more, manual);

    if (onImport) {
      const imp = el('div', 'add-manual add-import');
      imp.append(
        el('span', '', 'Já tem uma estante no Goodreads ou no Skoob?'),
        button('btn btn-outline', 'file-up', 'Importar biblioteca', () => {
          controller?.abort();
          onImport();
        })
      );
      page.append(imp);
    }
    container.replaceChildren(page);

    const select = (item) => {
      controller?.abort();
      onSelect(item, back);
    };

    function draw(message = '', isError = false) {
      results.replaceChildren(...state.items.map((item) => resultRow(item, owned, select)));
      more.hidden = !state.hasMore;
      status.className = `add-status${isError ? ' error-text' : ''}`;
      status.textContent =
        message || (state.items.length ? `${state.items.length} edições encontradas.` : '');
      refreshIcons();
    }

    // scanned: a busca veio do código de barras (avisa se o livro já está na estante).
    async function run(q, page, { scanned = false } = {}) {
      controller?.abort();
      controller = new AbortController();
      const mine = controller;
      more.disabled = true;
      status.className = 'add-status';
      status.textContent = 'Buscando nos catálogos…';

      if (page === 0) {
        results.replaceChildren(...Array.from({ length: 4 }, () => el('div', 'sr-row sr-skeleton')));
        more.hidden = true;
      }

      try {
        const data = await bookSearchService.search(q, { page, signal: mine.signal });
        if (page === 0) state = { q, items: [], keys: new Set(), page: 0, hasMore: false };

        data.items
          .filter((item) => !state.keys.has(item.key))
          .forEach((item) => {
            state.keys.add(item.key);
            state.items.push(item);
          });

        Object.assign(state, { page, hasMore: data.hasMore });
        const partial = Object.values(data.sources || {}).includes('error');
        const ownedHit = scanned && state.items.some((item) => isOwned(item, owned));
        draw(
          !state.items.length
            ? scanned
              ? `Nenhum livro com o ISBN ${q} nos catálogos. Cadastre manualmente (o ISBN vai em “Mais detalhes”).`
              : 'Nenhum livro encontrado. Tente outro título, o nome do autor ou o ISBN, ou cadastre manualmente.'
            : ownedHit
              ? 'Este livro já está na sua estante.'
            : partial
              ? 'Uma das fontes não respondeu; os resultados podem estar incompletos.'
              : ''
        );
      } catch (error) {
        if (error?.name === 'AbortError') return;
        state.items = [];
        draw(error?.message || 'Não foi possível buscar agora.', true);
      } finally {
        if (controller === mine) more.disabled = false;
      }
    }

    let timer = null;

    input.addEventListener('input', () => {
      clearTimeout(timer);
      const q = input.value.trim();

      if (q.length < MIN_CHARS) {
        controller?.abort();
        if (!q) {
          state = { q: '', items: [], keys: new Set(), page: 0, hasMore: false };
          draw();
        }
        return;
      }

      timer = setTimeout(() => run(q, 0), DEBOUNCE_MS);
    });

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      clearTimeout(timer);
      const q = input.value.trim();

      if (q.length < 2) {
        draw('Digite pelo menos 2 caracteres.', true);
        return;
      }

      run(q, 0);
    });

    draw();
    input.focus();
  },

  // Compatibilidade com o nome antigo.
  renderChooser(container, options) {
    this.render(container, options);
  }
};
