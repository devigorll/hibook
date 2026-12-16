// Janela de detalhes do livro.
// Topo: capa, título, autor, dados da edição, listas, situação e favorito.
// Abas: Minha leitura (situação, datas, avaliação, progresso, resenha) · Sobre · Citações · Anotações · Referências.
// Quem salva no banco são as funções recebidas; esta view só cuida da interface.

import { createDialog } from './modal_view.js';
import { ratingView } from './rating_view.js';
import { progressView } from './progress_view.js';
import { setMessage, withBusyButton } from './ui_helpers.js';
import { createCover } from './gallery_view.js';
import { effectiveStatus, statusText, authorsText, STATUS_LABELS, formatDate } from './book_meta.js';

const ICON_CLOSE =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';

const DESCRIPTION_COLLAPSE_LIMIT = 420;
const TABS = [
  { id: 'reading', label: 'Minha leitura' },
  { id: 'about', label: 'Sobre' },
  { id: 'quotes', label: 'Citações' },
  { id: 'notes', label: 'Anotações' },
  { id: 'refs', label: 'Referências' }
];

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

export const bookDetailsView = {
  // Callbacks (todos retornam Promise com o livro atualizado, exceto onEdit/onDelete/onClose):
  //   onRate(livro, nota), onSaveProgress(livro, pagina)
  //   onSetStatus(livro, { status, startedAt, finishedAt }), onToggleFavorite(livro, bool), onSaveReview(livro, texto)
  //   notesApi e quotesApi: { list, create, update, remove }, confirmDelete(opcoes)
  //   onEdit(livro), onDelete(livro), onClose({ changed })
  open({
    book,
    listNames = [],
    onRate,
    onSaveProgress,
    onSetStatus,
    onToggleFavorite,
    onSaveReview,
    notesApi,
    quotesApi,
    initialTab = 'reading',
    confirmDelete,
    onEdit,
    onDelete,
    onClose
  }) {
    const dialog = createDialog();
    let hasChanges = false;
    let isLeaving = false;

    dialog.classList.add('modal--wide');
    dialog.setAttribute('aria-labelledby', 'bd-title');

    dialog.innerHTML = `
      <div class="modal-card book-details">
        <button type="button" class="bd-close" data-action="close" aria-label="Fechar detalhes">${ICON_CLOSE}</button>

        <div class="bd-scroll">
          <header class="bd-top">
            <div class="bd-cover" data-slot="cover"></div>
            <div class="bd-heading">
              <h2 class="bd-title" id="bd-title"></h2>
              <p class="bd-author" data-field="author" hidden></p>
              <p class="bd-facts" data-field="facts" hidden></p>
              <div class="bd-badges">
                <span class="status-chip" data-field="status"></span>
                <button type="button" class="fav-toggle" data-action="favorite" aria-pressed="false">
                  <i data-lucide="heart" aria-hidden="true"></i><span>Favorito</span>
                </button>
              </div>
              <div class="chip-list" data-field="lists" aria-label="Listas do livro" hidden></div>
            </div>
          </header>

          <div class="tabs" role="tablist" aria-label="Seções do livro" data-slot="tabs"></div>
          <div data-slot="panels"></div>

          <p class="form-message bd-feedback" data-field="feedback" role="status"></p>
        </div>

        <footer class="bd-actions">
          <div class="more-menu">
            <button type="button" class="icon-btn" data-action="more" aria-haspopup="true" aria-expanded="false" aria-label="Mais ações">
              <i data-lucide="ellipsis" aria-hidden="true"></i>
            </button>
            <div class="menu-pop" role="menu" hidden>
              <button type="button" class="menu-pop-item is-danger" role="menuitem" data-action="delete">
                <i data-lucide="trash-2" aria-hidden="true"></i><span>Excluir livro</span>
              </button>
            </div>
          </div>

          <button type="button" class="btn btn-primary" data-action="edit">
            <i data-lucide="pencil" aria-hidden="true"></i>
            <span>Editar</span>
          </button>
        </footer>
      </div>
    `;

    const $ = (selector) => dialog.querySelector(selector);
    const feedback = $('[data-field="feedback"]');
    const showFeedback = (text, tone) => setMessage(feedback, text, tone);

    // ---------- Topo ----------
    $('[data-slot="cover"]').appendChild(createCover(book, { showProgress: false }));
    $('.bd-title').textContent = book.title;

    const authors = authorsText(book);
    if (authors) {
      $('[data-field="author"]').textContent = authors;
      $('[data-field="author"]').hidden = false;
    }

    const facts = [
      book.published_year,
      book.publisher,
      book.pages_count && `${book.pages_count} ${book.pages_count === 1 ? 'página' : 'páginas'}`
    ].filter(Boolean);

    if (facts.length) {
      $('[data-field="facts"]').textContent = facts.join(' · ');
      $('[data-field="facts"]').hidden = false;
    }

    if (listNames.length) {
      const box = $('[data-field="lists"]');
      listNames.forEach((name) => box.appendChild(el('span', 'chip', name)));
      box.hidden = false;
    }

    function renderStatusChip() {
      const chip = $('[data-field="status"]');
      chip.className = `status-chip is-${effectiveStatus(book)}`;
      chip.textContent = statusText(book);
    }

    const favButton = $('[data-action="favorite"]');

    function renderFavorite() {
      const on = Boolean(book.is_favorite);
      favButton.classList.toggle('is-on', on);
      favButton.setAttribute('aria-pressed', String(on));
      favButton.querySelector('span').textContent = on ? 'Favorito' : 'Favoritar';
    }

    favButton.addEventListener('click', async () => {
      if (favButton.disabled) return;
      favButton.disabled = true;

      try {
        Object.assign(book, await onToggleFavorite(book, !book.is_favorite));
        hasChanges = true;
        renderFavorite();
        showFeedback(book.is_favorite ? 'Adicionado aos favoritos.' : 'Removido dos favoritos.', 'success');
      } catch (error) {
        showFeedback(error?.message || 'Não foi possível atualizar o favorito.', 'error');
      } finally {
        favButton.disabled = false;
      }
    });

    renderStatusChip();
    renderFavorite();

    // ---------- Abas ----------
    const tablist = $('[data-slot="tabs"]');
    const panelsHost = $('[data-slot="panels"]');
    const panels = new Map();
    const builders = new Map();

    TABS.forEach((tab, index) => {
      const button = el('button', 'tab', tab.label);
      button.type = 'button';
      button.id = `bd-tab-${tab.id}`;
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-controls', `bd-panel-${tab.id}`);
      button.dataset.tab = tab.id;
      button.tabIndex = index === 0 ? 0 : -1;
      tablist.appendChild(button);

      const panel = el('div', 'tab-panel');
      panel.id = `bd-panel-${tab.id}`;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', button.id);
      panel.hidden = true;
      panelsHost.appendChild(panel);
      panels.set(tab.id, panel);
    });

    function selectTab(id, focus = false) {
      tablist.querySelectorAll('[role="tab"]').forEach((button) => {
        const active = button.dataset.tab === id;
        button.setAttribute('aria-selected', String(active));
        button.tabIndex = active ? 0 : -1;
        if (active && focus) button.focus();
      });

      panels.forEach((panel, key) => {
        panel.hidden = key !== id;
      });

      // Conteúdo de cada aba é montado só na primeira vez que ela abre.
      const build = builders.get(id);
      if (build) {
        builders.delete(id);
        build(panels.get(id));
        refreshIcons();
      }
    }

    tablist.addEventListener('click', (event) => {
      const button = event.target.closest('[role="tab"]');
      if (button) selectTab(button.dataset.tab);
    });

    tablist.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const ids = TABS.map((tab) => tab.id);
      const current = ids.indexOf(document.activeElement?.dataset.tab);
      let next = current;
      if (event.key === 'ArrowRight') next = (current + 1) % ids.length;
      if (event.key === 'ArrowLeft') next = (current - 1 + ids.length) % ids.length;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = ids.length - 1;
      selectTab(ids[next], true);
    });

    // ---------- Minha leitura ----------
    builders.set('reading', (panel) => {
      // Situação
      const statusSection = el('section', 'detail-section');
      statusSection.append(el('h3', 'section-title', 'Situação'));

      const group = el('div', 'segmented status-segmented');
      group.setAttribute('role', 'radiogroup');
      group.setAttribute('aria-label', 'Situação da leitura');

      const statusButtons = Object.entries(STATUS_LABELS).map(([value, label]) => {
        const button = el('button', 'segmented-option', label);
        button.type = 'button';
        button.setAttribute('role', 'radio');
        button.dataset.value = value;
        group.appendChild(button);
        return button;
      });

      const dates = el('div', 'date-row');
      const startField = el('label', 'input-group');
      const startInput = el('input');
      startInput.type = 'date';
      startField.append(el('span', 'field-label', 'Comecei em'), startInput);
      const endField = el('label', 'input-group');
      const endInput = el('input');
      endInput.type = 'date';
      endField.append(el('span', 'field-label', 'Terminei em'), endInput);
      const saveDates = el('button', 'btn btn-outline btn-sm');
      saveDates.type = 'button';
      saveDates.append(el('span', '', 'Salvar datas'));
      dates.append(startField, endField, saveDates);

      const autoHint = el('p', 'field-hint');

      function paintStatus() {
        const current = effectiveStatus(book);
        statusButtons.forEach((button) => {
          const active = button.dataset.value === current;
          button.classList.toggle('is-active', active);
          button.setAttribute('aria-checked', String(active));
        });
        startInput.value = book.started_at ?? '';
        endInput.value = book.finished_at ?? '';
        autoHint.textContent = book.reading_status
          ? [book.started_at && `Início: ${formatDate(book.started_at)}`, book.finished_at && `Fim: ${formatDate(book.finished_at)}`].filter(Boolean).join(' · ')
          : 'Situação calculada pelo progresso. Escolha uma opção para fixá-la.';
      }

      async function saveStatus(status, busyButton) {
        try {
          const run = async () => {
            Object.assign(
              book,
              await onSetStatus(book, { status, startedAt: startInput.value, finishedAt: endInput.value })
            );
          };
          await (busyButton ? withBusyButton(busyButton, null, run) : run());
          hasChanges = true;
          paintStatus();
          renderStatusChip();
          showFeedback(`Situação: ${STATUS_LABELS[effectiveStatus(book)]}.`, 'success');
        } catch (error) {
          showFeedback(error?.message || 'Não foi possível salvar a situação.', 'error');
          paintStatus();
        }
      }

      statusButtons.forEach((button) =>
        button.addEventListener('click', () => {
          saveStatus(button.dataset.value, null);
        })
      );

      saveDates.addEventListener('click', () => saveStatus(effectiveStatus(book), saveDates));

      statusSection.append(group, dates, autoHint);
      paintStatus();

      // Avaliação
      const ratingSection = el('section', 'detail-section');
      ratingSection.append(el('h3', 'section-title', 'Avaliação'));
      const ratingInput = ratingView.createInput({
        value: book.rating ?? null,
        onChange: async (newRating) => {
          Object.assign(book, await onRate(book, newRating));
          hasChanges = true;
          showFeedback(newRating === null ? 'Avaliação removida.' : `Avaliação salva: ${newRating} de 5.`, 'success');
        },
        onError: (error) => showFeedback(error?.message || 'Não foi possível salvar a avaliação.', 'error')
      });
      ratingSection.appendChild(ratingInput.element);

      // Progresso
      const progressSection = progressView.createSection({
        book,
        onSave: async (page) => {
          Object.assign(book, await onSaveProgress(book, page));
          hasChanges = true;
          renderStatusChip();
          paintStatus();
          showFeedback('Página atual atualizada.', 'success');
        }
      });

      // Resenha
      const reviewSection = el('section', 'detail-section');
      reviewSection.append(el('h3', 'section-title', 'Minha resenha'));
      const textarea = el('textarea', 'review-input');
      textarea.rows = 5;
      textarea.maxLength = 5000;
      textarea.placeholder = 'O que você achou do livro? (só você vê)';
      textarea.setAttribute('aria-label', 'Minha resenha');
      textarea.value = book.review ?? '';
      const reviewFoot = el('div', 'review-foot');
      const counter = el('span', 'field-hint');
      const saveReview = el('button', 'btn btn-outline btn-sm');
      saveReview.type = 'button';
      saveReview.append(el('span', '', 'Salvar resenha'));
      reviewFoot.append(counter, saveReview);

      const paintCounter = () => {
        counter.textContent = `${textarea.value.length}/5000`;
        saveReview.disabled = textarea.value.trim() === (book.review ?? '').trim();
      };
      textarea.addEventListener('input', paintCounter);
      paintCounter();

      saveReview.addEventListener('click', async () => {
        try {
          await withBusyButton(saveReview, 'Salvando...', async () => {
            Object.assign(book, await onSaveReview(book, textarea.value));
          });
          hasChanges = true;
          paintCounter();
          showFeedback(book.review ? 'Resenha salva.' : 'Resenha removida.', 'success');
        } catch (error) {
          showFeedback(error?.message || 'Não foi possível salvar a resenha.', 'error');
          paintCounter();
        }
      });

      reviewSection.append(textarea, reviewFoot);

      const grid = el('div', 'reading-grid');
      grid.append(statusSection, ratingSection, progressSection.element);
      panel.append(grid, reviewSection);
    });

    // ---------- Sobre ----------
    builders.set('about', (panel) => {
      if (book.description) {
        const about = el('section', 'detail-section');
        about.append(el('h3', 'section-title', 'Sinopse'));
        const description = el('p', 'book-description', book.description);
        about.appendChild(description);

        const lineBreaks = (book.description.match(/\n/g) || []).length;
        if (book.description.length > DESCRIPTION_COLLAPSE_LIMIT || lineBreaks > 6) {
          description.classList.add('is-clamped');
          const toggle = el('button', 'link-btn', 'Ver mais');
          toggle.type = 'button';
          toggle.addEventListener('click', () => {
            const collapsed = description.classList.toggle('is-clamped');
            toggle.textContent = collapsed ? 'Ver mais' : 'Ver menos';
          });
          about.appendChild(toggle);
        }

        panel.appendChild(about);
      }

      const rows = [
        ['Autor(es)', book.authors],
        ['Editora', book.publisher],
        ['Ano', book.published_year],
        ['Páginas', book.pages_count],
        ['Idioma', book.language],
        ['ISBN-13', book.isbn_13],
        ['ISBN-10', book.isbn_10],
        ['Categorias', (book.categories ?? []).join(', ')]
      ].filter(([, value]) => value);

      if (rows.length) {
        const section = el('section', 'detail-section');
        section.append(el('h3', 'section-title', 'Dados da edição'));
        const dl = el('dl', 'edition-data');
        rows.forEach(([key, value]) => dl.append(el('dt', '', key), el('dd', '', String(value))));
        section.appendChild(dl);
        panel.appendChild(section);
      }

      if (!panel.childElementCount) {
        panel.appendChild(el('p', 'field-hint', 'Sem descrição ou dados da edição. Use "Editar" para completar.'));
      }
    });

    // ---------- Citações ----------
    builders.set('quotes', (panel) => {
      if (!quotesApi) {
        panel.appendChild(el('p', 'field-hint', 'Citações indisponíveis no momento.'));
        return;
      }

      panel.appendChild(el('p', 'field-hint', 'Carregando…'));

      import('./quotes_view.js')
        .then(({ quotesView }) => {
          const section = quotesView.createSection({
            book,
            confirmDelete,
            onChange: () => {
              hasChanges = true;
            },
            api: {
              list: () => quotesApi.list(book),
              create: (data) => quotesApi.create(book, data),
              update: (quote, data) => quotesApi.update(book, quote, data),
              remove: (quote) => quotesApi.remove(quote)
            }
          });
          panel.replaceChildren(section.element);
          refreshIcons();
        })
        .catch((error) => {
          console.error('Não foi possível carregar as citações:', error);
          panel.replaceChildren(el('p', 'field-hint', 'Não foi possível carregar as citações.'));
        });
    });

    // ---------- Anotações ----------
    builders.set('notes', (panel) => {
      if (!notesApi) {
        panel.appendChild(el('p', 'field-hint', 'Anotações indisponíveis no momento.'));
        return;
      }

      panel.appendChild(el('p', 'field-hint', 'Carregando…'));

      import('./notes_view.js')
        .then(({ notesView }) => {
          const section = notesView.createSection({
            book,
            confirmDelete,
            api: {
              list: () => notesApi.list(book),
              create: (noteData) => notesApi.create(book, noteData),
              update: (note, noteData) => notesApi.update(book, note, noteData),
              remove: (note) => notesApi.remove(note)
            }
          });
          panel.replaceChildren(section.element);
          refreshIcons();
        })
        .catch((error) => {
          console.error('Não foi possível carregar as anotações:', error);
          panel.replaceChildren(el('p', 'field-hint', 'Não foi possível carregar as anotações.'));
        });
    });

    // ---------- Referências ----------
    builders.set('refs', (panel) => {
      import('./reviews_view.js')
        .then(({ reviewsView }) => {
          panel.appendChild(reviewsView.createSection({ book }).element);
          refreshIcons();
        })
        .catch((error) => console.error('Não foi possível carregar as referências:', error));
    });

    // ---------- Ações ----------
    const moreButton = $('[data-action="more"]');
    const menu = $('.menu-pop');

    const closeMenu = () => {
      menu.hidden = true;
      moreButton.setAttribute('aria-expanded', 'false');
    };

    moreButton.addEventListener('click', () => {
      const open = menu.hidden;
      menu.hidden = !open;
      moreButton.setAttribute('aria-expanded', String(open));
      if (open) menu.querySelector('button')?.focus();
    });

    dialog.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !menu.hidden) {
        event.preventDefault();
        closeMenu();
        moreButton.focus();
      }
    });

    $('[data-action="close"]').addEventListener('click', () => dialog.close());

    $('[data-action="edit"]').addEventListener('click', () => {
      isLeaving = true;
      dialog.close();
      onEdit?.(book);
    });

    $('[data-action="delete"]').addEventListener('click', () => {
      closeMenu();
      isLeaving = true;
      dialog.close();
      onDelete?.(book);
    });

    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) {
        dialog.close();
        return;
      }

      if (!menu.hidden && !event.target.closest('.more-menu')) {
        closeMenu();
      }
    });

    dialog.addEventListener('close', () => {
      dialog.remove();

      if (!isLeaving && typeof onClose === 'function') {
        onClose({ changed: hasChanges });
      }
    });

    selectTab(TABS.some((tab) => tab.id === initialTab) ? initialTab : 'reading');
    dialog.showModal();
    refreshIcons();
    $('[data-action="close"]').focus();
  }
};
