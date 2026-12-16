import { setMessage, withBusyButton } from './ui_helpers.js';
import { createCover } from './gallery_view.js';
import { authorsText, normalizeText } from './book_meta.js';

// Citações favoritas.
// - createSection: aba "Citações" da janela de detalhes de um livro (criar, editar, copiar, excluir).
// - renderPage: tela "Citações" do menu, com as citações de todos os livros.
// Só desenha a interface: quem fala com o banco são as funções recebidas (veja o app.js).

const MAX_QUOTE = 2000;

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

const refreshIcons = () => window.lucide?.createIcons?.();

function sortByPage(quotes) {
  return [...quotes].sort((a, b) => {
    const pa = a.page ?? Number.POSITIVE_INFINITY;
    const pb = b.page ?? Number.POSITIVE_INFINITY;
    return pa - pb || String(a.created_at).localeCompare(String(b.created_at));
  });
}

// Texto pronto para colar em qualquer lugar: “trecho” — Livro, Autor, p. 42
function quoteAsText(quote, book) {
  const source = [book?.title, authorsText(book ?? {}), quote.page ? `p. ${quote.page}` : null].filter(Boolean).join(', ');
  return source ? `“${quote.content}”\n— ${source}` : `“${quote.content}”`;
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }

  // Navegadores sem a API de área de transferência (ou fora de HTTPS).
  const area = el('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand('copy');
  area.remove();
  if (!ok) throw new Error('copy failed');
}

function actionButton(action, iconName, label, ariaLabel, extraClass = '') {
  const button = el('button', `quote-action ${extraClass}`.trim());
  button.type = 'button';
  button.dataset.action = action;
  button.title = label;
  button.setAttribute('aria-label', ariaLabel);
  button.append(icon(iconName));
  return button;
}

// Cartão de uma citação. options: { book, showBook, onOpenBook }
function createQuoteCard(quote, { book, showBook = false, editing = false } = {}) {
  const item = el('li', 'quote-card');
  item.dataset.quoteId = quote.id;
  if (editing) item.classList.add('is-editing');

  const text = el('blockquote', 'quote-text', quote.content);

  const foot = el('div', 'quote-foot');
  const source = el('p', 'quote-source');

  if (showBook && book) {
    const link = el('button', 'quote-book-link', book.title);
    link.type = 'button';
    link.dataset.action = 'open-book';
    link.setAttribute('aria-label', `Abrir o livro ${book.title}`);
    source.append(link);

    const authors = authorsText(book);
    if (authors) source.append(el('span', 'quote-author', authors));
  }

  if (quote.page) {
    source.append(el('span', 'quote-page', `pág. ${quote.page}`));
  } else if (!showBook) {
    source.append(el('span', 'quote-page is-empty', 'sem página'));
  }

  const actions = el('div', 'quote-actions');
  actions.append(actionButton('copy-quote', 'copy', 'Copiar', 'Copiar citação'));
  if (!showBook) {
    actions.append(actionButton('edit-quote', 'pencil', 'Editar', 'Editar citação'));
  }
  actions.append(actionButton('delete-quote', 'trash-2', 'Excluir', 'Excluir citação', 'is-danger'));

  foot.append(source, actions);

  if (showBook && book) {
    const layout = el('div', 'quote-with-cover');
    const coverButton = el('button', 'quote-cover');
    coverButton.type = 'button';
    coverButton.dataset.action = 'open-book';
    coverButton.tabIndex = -1;
    coverButton.setAttribute('aria-hidden', 'true');
    coverButton.append(createCover(book, { showProgress: false }));
    const body = el('div', 'quote-body');
    body.append(text, foot);
    layout.append(coverButton, body);
    item.append(layout);
  } else {
    item.append(text, foot);
  }

  return item;
}

function loadingBlock(text) {
  const block = el('p', 'note-loading');
  block.setAttribute('role', 'status');
  block.append(el('span', 'note-spinner'), el('span', '', text));
  return block;
}

function errorBlock(message, onRetry) {
  const block = el('div', 'note-empty');
  block.append(el('p', 'error-text', message));
  const retry = el('button', 'btn btn-outline', 'Tentar novamente');
  retry.type = 'button';
  retry.addEventListener('click', onRetry);
  block.append(retry);
  return block;
}

async function confirmRemoval(confirmDelete, quote) {
  const preview = quote.content.length > 90 ? `${quote.content.slice(0, 90).trimEnd()}…` : quote.content;
  const options = {
    title: 'Excluir citação',
    message: `“${preview}” será excluída permanentemente.`,
    confirmText: 'Excluir',
    danger: true
  };
  return typeof confirmDelete === 'function' ? confirmDelete(options) : window.confirm(options.message);
}

export const quotesView = {
  // api: { list(), create(dados), update(citacao, dados), remove(citacao) }
  // confirmDelete(opcoes): abre a confirmação e retorna true/false
  // onChange(quantidade): avisa quando o total de citações muda
  createSection({ book, api, confirmDelete, onChange }) {
    const total = book.pages_count || null;
    let quotes = [];
    let editingQuote = null;

    const section = el('section', 'detail-section quotes-section');
    section.innerHTML = `
      <div class="notes-header">
        <h4 class="section-title">Citações favoritas <span class="notes-count" data-field="count"></span></h4>
        <button type="button" class="btn btn-outline" data-action="new-quote">
          <i data-lucide="quote" aria-hidden="true"></i><span>Adicionar citação</span>
        </button>
      </div>

      <form class="note-form quote-form" novalidate hidden>
        <h5 class="note-form-title" data-field="form-title">Nova citação</h5>

        <div class="input-group">
          <label for="quote-content">Trecho *</label>
          <textarea id="quote-content" rows="4" maxlength="${MAX_QUOTE}" required
            placeholder="Copie aqui o trecho que marcou você"></textarea>
          <span class="field-hint quote-counter" data-field="counter"></span>
        </div>

        <div class="input-group quote-page-field">
          <label for="quote-page">Página</label>
          <input type="number" id="quote-page" min="1" step="1" inputmode="numeric">
          <span class="field-hint" data-field="page-hint"></span>
        </div>

        <p class="form-message" data-field="form-message" role="alert"></p>

        <div class="note-form-actions">
          <button type="button" class="btn btn-outline" data-action="cancel-quote">Cancelar</button>
          <button type="submit" class="btn btn-primary"><span>Salvar citação</span></button>
        </div>
      </form>

      <p class="form-message" data-field="status" role="status"></p>

      <div data-field="list-area"></div>
    `;

    const $ = (selector) => section.querySelector(selector);
    const newButton = $('[data-action="new-quote"]');
    const counter = $('[data-field="count"]');
    const form = $('form');
    const formTitle = $('[data-field="form-title"]');
    const contentInput = $('#quote-content');
    const pageInput = $('#quote-page');
    const charCounter = $('[data-field="counter"]');
    const formMessage = $('[data-field="form-message"]');
    const status = $('[data-field="status"]');
    const area = $('[data-field="list-area"]');
    const saveButton = form.querySelector('button[type="submit"]');
    const saveLabel = saveButton.querySelector('span');

    // Sugestão de página: onde a leitura está agora.
    if (total) {
      pageInput.max = String(total);
      $('[data-field="page-hint"]').textContent = `Opcional. De 1 a ${total}.`;
    } else {
      $('[data-field="page-hint"]').textContent = 'Opcional.';
    }

    const showStatus = (text, tone = 'success') => setMessage(status, text, tone);
    const showFormError = (text) => setMessage(formMessage, text, 'error');
    const paintCounter = () => {
      charCounter.textContent = `${contentInput.value.length}/${MAX_QUOTE}`;
    };
    contentInput.addEventListener('input', paintCounter);

    function renderList() {
      counter.textContent = quotes.length ? `(${quotes.length})` : '';

      if (quotes.length === 0) {
        const empty = el('div', 'quote-empty');
        empty.append(icon('quote'));
        empty.append(el('p', '', 'Nenhuma citação ainda. Guarde aqui os trechos que marcaram você, com a página para achar depois.'));
        area.replaceChildren(empty);
        refreshIcons();
        return;
      }

      const list = el('ul', 'quote-list');
      quotes.forEach((quote) =>
        list.appendChild(createQuoteCard(quote, { book, editing: editingQuote?.id === quote.id }))
      );
      area.replaceChildren(list);
      refreshIcons();
    }

    async function load() {
      counter.textContent = '';
      area.replaceChildren(loadingBlock('Carregando citações...'));

      try {
        const loaded = await api.list();
        quotes = sortByPage(loaded.filter((quote) => quote.book_id === book.id));
        renderList();
      } catch (error) {
        console.error('Erro ao carregar citações:', error);
        area.replaceChildren(errorBlock(error?.message || 'Não foi possível carregar as citações.', load));
      }
    }

    function openForm(quote = null) {
      editingQuote = quote;
      formTitle.textContent = quote ? 'Editar citação' : 'Nova citação';
      saveLabel.textContent = quote ? 'Salvar alterações' : 'Salvar citação';

      contentInput.value = quote?.content ?? '';
      // Nova citação: sugere a página em que a leitura está.
      pageInput.value = quote ? (quote.page ? String(quote.page) : '') : (book.current_page > 0 ? String(book.current_page) : '');
      paintCounter();

      showFormError('');
      showStatus('');
      form.hidden = false;
      newButton.hidden = true;
      if (quotes.length) renderList();

      form.scrollIntoView({ block: 'nearest' });
      contentInput.focus();
    }

    function closeForm() {
      editingQuote = null;
      form.hidden = true;
      newButton.hidden = false;
      form.reset();
      showFormError('');
      if (quotes.length) renderList();
    }

    newButton.addEventListener('click', () => openForm());
    $('[data-action="cancel-quote"]').addEventListener('click', closeForm);

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (saveButton.disabled) return;

      const data = { content: contentInput.value, page: pageInput.value };
      showFormError('');

      try {
        await withBusyButton(saveButton, 'Salvando...', async () => {
          let message;

          if (editingQuote) {
            const updated = await api.update(editingQuote, data);
            quotes = sortByPage(quotes.map((quote) => (quote.id === updated.id ? updated : quote)));
            message = 'Citação atualizada.';
          } else {
            const created = await api.create(data);
            quotes = sortByPage([...quotes, created]);
            message = 'Citação salva.';
            onChange?.(quotes.length);
          }

          closeForm();
          renderList();
          showStatus(message);
        });
      } catch (error) {
        console.error('Erro ao salvar citação:', error);
        showFormError(error?.message || 'Não foi possível salvar a citação.');
      }
    });

    area.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-action]');
      const item = event.target.closest('.quote-card');
      if (!button || !item) return;

      const quote = quotes.find((candidate) => candidate.id === item.dataset.quoteId);
      if (!quote) return;

      if (button.dataset.action === 'copy-quote') {
        try {
          await copyText(quoteAsText(quote, book));
          showStatus('Citação copiada.');
        } catch {
          showStatus('Não foi possível copiar. Selecione o texto e copie manualmente.', 'error');
        }
        return;
      }

      if (button.dataset.action === 'edit-quote') {
        openForm(quote);
        return;
      }

      if (button.dataset.action === 'delete-quote') {
        if (!(await confirmRemoval(confirmDelete, quote))) return;

        item.classList.add('is-busy');
        showStatus('');

        try {
          await api.remove(quote);
          quotes = quotes.filter((candidate) => candidate.id !== quote.id);
          if (editingQuote?.id === quote.id) closeForm();
          renderList();
          showStatus('Citação excluída.');
          onChange?.(quotes.length);
        } catch (error) {
          console.error('Erro ao excluir citação:', error);
          item.classList.remove('is-busy');
          showStatus(error?.message || 'Não foi possível excluir a citação.', 'error');
        }
      }
    });

    load();
    return { element: section };
  },

  // Tela com as citações de todos os livros.
  // api: { listAll(), remove(citacao) }; onOpenBook(idDoLivro); confirmDelete(opcoes)
  renderPage(container, { api, onOpenBook, confirmDelete, onAddBook }) {
    let quotes = [];
    let query = '';

    const page = el('div', 'quotes-page');

    const toolbar = el('div', 'library-toolbar');
    const search = el('label', 'search-field');
    search.append(icon('search'));
    const input = el('input');
    Object.assign(input, { type: 'search', placeholder: 'Buscar por trecho, livro ou autor', autocomplete: 'off' });
    input.setAttribute('aria-label', 'Buscar nas citações');
    search.append(input);
    const summary = el('p', 'quotes-summary');
    summary.setAttribute('aria-live', 'polite');
    toolbar.append(search, summary);

    const status = el('p', 'form-message');
    status.setAttribute('role', 'status');
    const area = el('div', 'quotes-page-list');

    page.append(toolbar, status, area);
    container.replaceChildren(page);

    const showStatus = (text, tone = 'success') => setMessage(status, text, tone);

    function filtered() {
      const terms = normalizeText(query).split(/\s+/).filter(Boolean);
      if (!terms.length) return quotes;
      return quotes.filter((quote) => {
        const hay = normalizeText([quote.content, quote.book?.title, quote.book?.authors].filter(Boolean).join(' '));
        return terms.every((term) => hay.includes(term));
      });
    }

    function render() {
      if (quotes.length === 0) {
        toolbar.hidden = true;
        const empty = el('div', 'empty-state');
        empty.append(icon('quote'), el('h3', '', 'Nenhuma citação ainda'));
        empty.append(
          el('p', '', 'Abra um livro da estante, vá na aba “Citações” e guarde os trechos que marcaram você, com a página.')
        );
        if (onAddBook) {
          const go = el('button', 'btn btn-primary');
          go.type = 'button';
          go.append(icon('library-big'), el('span', '', 'Ir para a estante'));
          go.addEventListener('click', onAddBook);
          empty.append(go);
        }
        area.replaceChildren(empty);
        refreshIcons();
        return;
      }

      toolbar.hidden = false;
      const visible = filtered();
      const books = new Set(quotes.map((quote) => quote.book_id)).size;
      summary.textContent = query
        ? `${visible.length} de ${quotes.length} ${quotes.length === 1 ? 'citação' : 'citações'}`
        : `${quotes.length} ${quotes.length === 1 ? 'citação' : 'citações'} de ${books} ${books === 1 ? 'livro' : 'livros'}`;

      if (!visible.length) {
        area.replaceChildren(el('p', 'quote-empty', 'Nenhuma citação encontrada para essa busca.'));
        return;
      }

      const list = el('ul', 'quote-list quote-list--page');
      visible.forEach((quote) => list.appendChild(createQuoteCard(quote, { book: quote.book, showBook: true })));
      area.replaceChildren(list);
      refreshIcons();
    }

    async function load() {
      area.replaceChildren(loadingBlock('Carregando citações...'));
      toolbar.hidden = true;

      try {
        quotes = await api.listAll();
        render();
      } catch (error) {
        console.error('Erro ao carregar citações:', error);
        area.replaceChildren(errorBlock(error?.message || 'Não foi possível carregar as citações.', load));
      }
    }

    input.addEventListener('input', () => {
      query = input.value;
      render();
    });

    area.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-action]');
      const item = event.target.closest('.quote-card');
      if (!button || !item) return;

      const quote = quotes.find((candidate) => candidate.id === item.dataset.quoteId);
      if (!quote) return;

      if (button.dataset.action === 'open-book') {
        onOpenBook?.(quote.book_id);
        return;
      }

      if (button.dataset.action === 'copy-quote') {
        try {
          await copyText(quoteAsText(quote, quote.book));
          showStatus('Citação copiada.');
        } catch {
          showStatus('Não foi possível copiar. Selecione o texto e copie manualmente.', 'error');
        }
        return;
      }

      if (button.dataset.action === 'delete-quote') {
        if (!(await confirmRemoval(confirmDelete, quote))) return;
        item.classList.add('is-busy');

        try {
          await api.remove(quote);
          quotes = quotes.filter((candidate) => candidate.id !== quote.id);
          render();
          showStatus('Citação excluída.');
        } catch (error) {
          item.classList.remove('is-busy');
          showStatus(error?.message || 'Não foi possível excluir a citação.', 'error');
        }
      }
    });

    load();
    return { reload: load };
  }
};
