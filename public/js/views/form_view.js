import { listService } from '../services/list_service.js';
import { bookService } from '../services/book_service.js';
import { setMessage, withBusyButton } from './ui_helpers.js';
import { bookSearchService } from '../services/book_search_service.js';
import { renderCoverFile } from './cover_art.js';
import { spineFieldMarkup, setupSpinePicker } from './spine_photo.js';
import { showToast } from './toast_view.js';

// ============================================================
// Funções auxiliares (usadas pelos formulários de livro)
// ============================================================
// Controla o botão de escolher imagem, a prévia e o botão de remover/desfazer.
// initialUrl: capa atual (na edição). Sem ela, a prévia começa vazia.
function setupCoverPicker({ coverInput, coverBtn, clearBtn, preview, initialUrl = null, emptyText: emptyLabel = 'Nenhuma imagem selecionada', onError }) {
  let previewUrl = null;

  function showEmpty() {
    const emptyText = document.createElement('span');
    emptyText.textContent = emptyLabel;
    preview.replaceChildren(emptyText);
  }

  function showImage(src, alt) {
    const img = document.createElement('img');
    img.src = src;
    img.alt = alt;
    preview.replaceChildren(img);
  }

  // Volta ao estado inicial (sem arquivo novo).
  function reset() {
    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
      previewUrl = null;
    }

    coverInput.value = '';
    clearBtn.hidden = true;

    if (initialUrl) {
      showImage(initialUrl, 'Capa atual');
    } else {
      showEmpty();
    }
  }

  coverBtn.addEventListener('click', () => coverInput.click());
  clearBtn.addEventListener('click', () => {
    reset();
    onError('');
  });

  coverInput.addEventListener('change', () => {
    const file = coverInput.files[0];

    if (!file) {
      reset();
      return;
    }

    const coverError = bookService.validateCover(file);

    if (coverError) {
      reset();
      onError(coverError);
      return;
    }

    onError('');

    if (previewUrl) {
      URL.revokeObjectURL(previewUrl);
    }

    previewUrl = URL.createObjectURL(file);
    showImage(previewUrl, 'Prévia da capa');
    clearBtn.hidden = false;
  });

  reset();

  return {
    getFile: () => coverInput.files[0] ?? null,
    reset
  };
}

// Lê e valida título e páginas. Retorna { title, pages } ou { error, field } (o campo a focar).
function readTitleAndPages(titleInput, pagesInput) {
  const title = titleInput.value.trim();

  if (!title) {
    return { error: 'Informe o título do livro.', field: titleInput };
  }

  const rawValue = pagesInput.value.trim();
  let pages = null;

  if (rawValue !== '') {
    const pageNumber = Number(rawValue);

    if (!Number.isInteger(pageNumber) || pageNumber <= 0) {
      return { error: 'A quantidade de páginas deve ser um número inteiro positivo.', field: pagesInput };
    }

    pages = pageNumber;
  }

  return { title, pages };
}


// Monta o HTML do formulário de livro (criar e editar usam o mesmo componente).
function bookFormMarkup({ mode, hasBack }) {
  const isCreate = mode === 'create';

  return `
    <div class="form-card book-form">
      <div class="form-head">
        ${hasBack ? '<button type="button" class="icon-btn" id="book-form-back" aria-label="Voltar"><i data-lucide="arrow-left" aria-hidden="true"></i></button>' : ''}
        <div>
          <h3 id="book-form-title"></h3>
          <p class="form-subtitle" id="book-form-subtitle"></p>
        </div>
      </div>

      <form id="book-form" novalidate>
        <div class="book-form-grid">
          <div class="input-group cover-column">
            <span class="field-label">Capa</span>
            <div class="cover-preview" id="cover-preview"></div>
            <div class="cover-actions">
              <button type="button" class="btn btn-outline btn-sm" id="book-cover-btn">
                <i data-lucide="image-plus" aria-hidden="true"></i>
                <span>${isCreate ? 'Escolher imagem' : 'Trocar imagem'}</span>
              </button>
              <button type="button" class="btn btn-ghost btn-sm" id="book-cover-clear" hidden>
                <i data-lucide="${isCreate ? 'x' : 'undo-2'}" aria-hidden="true"></i>
                <span>${isCreate ? 'Remover' : 'Desfazer troca'}</span>
              </button>
              <p class="field-hint">${isCreate ? 'Opcional. Sem imagem, o Hibook gera uma capa com o título.' : 'Opcional.'} JPG, PNG ou WebP, até 5 MB.</p>
            </div>
            <input type="file" id="book-cover" accept="image/jpeg,image/png,image/webp" hidden>
          </div>

          <div class="fields-column">
            <div class="input-group">
              <label for="book-title">Título *</label>
              <input type="text" id="book-title" maxlength="200" autocomplete="off" required>
            </div>

            <div class="input-group">
              <label for="book-authors">Autor(es)</label>
              <input type="text" id="book-authors" maxlength="300" autocomplete="off" placeholder="Separe por vírgula">
            </div>

            ${isCreate ? `
            <div class="input-group">
              <label for="book-status">Situação</label>
              <select id="book-status">
                <option value="want">Quero ler</option>
                <option value="reading">Lendo</option>
                <option value="read">Lido</option>
              </select>
            </div>` : ''}

            <div class="input-group">
              <span class="field-label">Listas</span>
              <div class="check-chips" id="book-lists"></div>
            </div>

            ${isCreate ? `
            <label class="check-item fav-check">
              <input type="checkbox" id="book-favorite">
              <span><i data-lucide="heart" aria-hidden="true"></i> Marcar como favorito</span>
            </label>` : ''}

            <details class="more-fields" id="more-fields"${isCreate ? '' : ' open'}>
              <summary>Mais detalhes <span class="field-hint">descrição, páginas, editora, ISBN…</span></summary>

              <div class="input-group">
                <label for="book-description">Descrição</label>
                <textarea id="book-description" rows="4" maxlength="2000"></textarea>
              </div>

              <div class="bs-fields-grid">
                <div class="input-group"><label for="book-pages">Páginas</label><input type="number" id="book-pages" min="1" step="1" inputmode="numeric"></div>
                <div class="input-group"><label for="book-year">Ano de publicação</label><input type="number" id="book-year" min="1000" max="2100" step="1" inputmode="numeric"></div>
                <div class="input-group"><label for="book-publisher">Editora</label><input type="text" id="book-publisher" maxlength="200"></div>
                <div class="input-group"><label for="book-language">Idioma</label><input type="text" id="book-language" maxlength="20" placeholder="Ex.: pt"></div>
                <div class="input-group"><label for="book-isbn13">ISBN-13</label><input type="text" id="book-isbn13" maxlength="17" inputmode="numeric"></div>
                <div class="input-group"><label for="book-isbn10">ISBN-10</label><input type="text" id="book-isbn10" maxlength="13"></div>
              </div>

              <div class="input-group">
                <label for="book-categories">Categorias</label>
                <input type="text" id="book-categories" maxlength="300" placeholder="Separe por vírgula">
              </div>

              ${spineFieldMarkup()}
            </details>
          </div>
        </div>

        <p class="form-message" id="book-form-message" role="status"></p>

        <div class="form-actions">
          <button type="button" class="btn btn-ghost" id="book-form-cancel">Cancelar</button>
          <button type="submit" class="btn btn-primary" id="book-form-submit">
            <i data-lucide="${isCreate ? 'plus' : 'save'}" aria-hidden="true"></i>
            <span>${isCreate ? 'Adicionar à estante' : 'Salvar alterações'}</span>
          </button>
        </div>
      </form>
    </div>
  `;
}

// Caixas de seleção das listas (como "chips").
function renderListChecks(box, lists, selectedIds) {
  if (lists.length === 0) {
    const hint = document.createElement('p');
    hint.className = 'field-hint';
    hint.textContent = 'Você ainda não criou nenhuma lista.';
    box.appendChild(hint);
    return;
  }

  lists.forEach((list) => {
    const label = document.createElement('label');
    label.className = 'check-chip';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = list.id;
    checkbox.checked = selectedIds.has(list.id);

    const name = document.createElement('span');
    name.textContent = list.name;

    label.append(checkbox, name);
    box.appendChild(label);
  });
}

const cut = (text, max) => (text.length <= max ? text : `${text.slice(0, max - 1).replace(/\s+\S*$/, '')}…`);

// mode: 'create' | 'edit'
// create: prefill (edição da busca), onBack (voltar à busca), onCreated(livro), onCancel
// edit: book, onSaved(livro), onCancel
function renderBookForm(container, { mode, lists = [], book = null, prefill = null, onBack = null, onCreated, onSaved, onCancel }) {
  const isCreate = mode === 'create';
  container.innerHTML = bookFormMarkup({ mode, hasBack: Boolean(onBack) });

  const $ = (selector) => container.querySelector(selector);
  const form = $('#book-form');
  const submitBtn = $('#book-form-submit');
  const showFormMessage = (text, tone) => setMessage($('#book-form-message'), text, tone);

  $('#book-form-title').textContent = isCreate ? (prefill ? 'Revise e adicione' : 'Cadastrar manualmente') : 'Editar livro';
  $('#book-form-subtitle').textContent = isCreate
    ? prefill
      ? 'Os dados vieram do catálogo. Confira, escolha as listas e salve.'
      : 'Só o título é obrigatório. O resto você pode completar depois.'
    : 'Altere os dados, troque a capa ou escolha em quais listas o livro aparece.';

  const fields = {
    title: $('#book-title'),
    authors: $('#book-authors'),
    description: $('#book-description'),
    pages: $('#book-pages'),
    publisher: $('#book-publisher'),
    year: $('#book-year'),
    language: $('#book-language'),
    isbn13: $('#book-isbn13'),
    isbn10: $('#book-isbn10'),
    categories: $('#book-categories')
  };

  const selectedLists = new Set((book?.book_lists ?? []).map((link) => link.list_id));
  renderListChecks($('#book-lists'), lists, selectedLists);

  const picker = setupCoverPicker({
    coverInput: $('#book-cover'),
    coverBtn: $('#book-cover-btn'),
    clearBtn: $('#book-cover-clear'),
    preview: $('#cover-preview'),
    initialUrl: book?.cover_url ?? null,
    emptyText: 'Sem imagem',
    onError: (text) => showFormMessage(text, 'error')
  });

  const spinePicker = setupSpinePicker(container, {
    initialUrl: book?.spine_url ?? null,
    onError: (text) => showFormMessage(text, 'error')
  });

  // Foto da lombada: enviada depois que o livro foi salvo. Se falhar, o livro continua salvo
  // e o usuário recebe um aviso (dá para tentar de novo na edição).
  const saveSpine = async (savedBook) => {
    let change = null;

    try {
      change = await spinePicker.getChange();
      if (!change) return savedBook;
      return await bookService.setSpine(savedBook, change.file ?? null);
    } catch (error) {
      console.error('Erro ao salvar a foto da lombada:', error);
      showToast(`O livro foi salvo, mas a foto da lombada não: ${error?.message || 'tente novamente na edição.'}`, 'error', { duration: 7000 });
      return savedBook;
    }
  };

  // Valores iniciais (sempre por .value, nunca por HTML).
  if (book) {
    fields.title.value = book.title ?? '';
    fields.authors.value = book.authors ?? '';
    fields.description.value = book.description ?? '';
    fields.pages.value = book.pages_count ?? '';
    fields.publisher.value = book.publisher ?? '';
    fields.year.value = book.published_year ?? '';
    fields.language.value = book.language ?? '';
    fields.isbn13.value = book.isbn_13 ?? '';
    fields.isbn10.value = book.isbn_10 ?? '';
    fields.categories.value = (book.categories ?? []).join(', ');
  }

  if (prefill) {
    fields.title.value = cut(prefill.title ?? '', 200);
    fields.authors.value = (prefill.authors ?? []).join(', ');
    fields.description.value = cut(prefill.description ?? '', 2000);
    fields.pages.value = prefill.pages ?? '';
    fields.publisher.value = prefill.publisher ?? '';
    fields.year.value = prefill.year ?? '';
    fields.language.value = prefill.language ?? '';
    fields.isbn13.value = prefill.isbn13 ?? '';
    fields.isbn10.value = prefill.isbn10 ?? '';
    fields.categories.value = (prefill.categories ?? []).join(', ');

    if (prefill.coverUrl) {
      // Baixa a capa pelo servidor e a coloca no seletor: o envio ao Storage segue o fluxo normal.
      submitBtn.disabled = true;
      showFormMessage('Importando a capa…');
      bookSearchService
        .importCover(prefill.coverUrl)
        .then((file) => {
          const transfer = new DataTransfer();
          transfer.items.add(file);
          $('#book-cover').files = transfer.files;
          $('#book-cover').dispatchEvent(new Event('change'));
          showFormMessage('');
        })
        .catch(() => showFormMessage('Não foi possível importar a capa. Escolha uma imagem ou deixe que o Hibook gere uma.', 'error'))
        .finally(() => {
          submitBtn.disabled = false;
        });
    }
  }

  const readMetadata = () => ({
    authors: fields.authors.value,
    publisher: fields.publisher.value,
    published_year: fields.year.value,
    language: fields.language.value,
    isbn_10: fields.isbn10.value,
    isbn_13: fields.isbn13.value,
    categories: fields.categories.value.split(',').map((c) => c.trim()),
    source: prefill?.sources?.[0] ?? null,
    source_id: prefill ? String(prefill.id ?? '').split(':')[1] ?? null : null
  });

  const selectedListIds = () =>
    [...container.querySelectorAll('#book-lists input[type="checkbox"]:checked')].map((checkbox) => checkbox.value);

  if (onBack) $('#book-form-back').addEventListener('click', onBack);
  $('#book-form-cancel').addEventListener('click', () => (onBack || onCancel)?.());

  let duplicateAck = false;
  form.addEventListener('input', () => {
    duplicateAck = false;
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();

    if (submitBtn.disabled) return;

    const parsed = readTitleAndPages(fields.title, fields.pages);

    if (parsed.error) {
      showFormMessage(parsed.error, 'error');
      if (parsed.field === fields.pages) $('#more-fields').open = true;
      parsed.field.focus();
      return;
    }

    let metadata;

    try {
      metadata = bookService.cleanMetadata(readMetadata());
    } catch (error) {
      $('#more-fields').open = true;
      showFormMessage(error.message, 'error');
      return;
    }

    if (isCreate && !duplicateAck) {
      const duplicates = await bookService.findDuplicates({ ...metadata, title: parsed.title });

      if (duplicates.length) {
        duplicateAck = true;
        showFormMessage(
          `Você já tem "${duplicates[0].title}" na estante. Para adicionar mesmo assim, clique em "Adicionar à estante" novamente.`,
          'error'
        );
        return;
      }
    }

    showFormMessage('');

    try {
      await withBusyButton(submitBtn, 'Salvando...', async () => {
        if (isCreate) {
          let coverFile = picker.getFile();

          if (!coverFile) {
            coverFile = await renderCoverFile({ title: parsed.title, authors: metadata.authors ?? '' });
          }

          const created = await bookService.createBook({
            metadata,
            title: parsed.title,
            description: fields.description.value,
            pagesCount: parsed.pages,
            coverFile,
            listIds: selectedListIds(),
            readingStatus: $('#book-status').value || null,
            isFavorite: $('#book-favorite').checked
          });

          await onCreated?.(await saveSpine(created));
        } else {
          const updated = await bookService.updateBook({
            book,
            title: parsed.title,
            description: fields.description.value,
            pagesCount: parsed.pages,
            coverFile: picker.getFile(),
            listIds: selectedListIds(),
            metadata
          });

          await onSaved?.(await saveSpine(updated));
        }
      });
    } catch (error) {
      console.error('Erro ao salvar livro:', error);
      showFormMessage(error?.message || 'Não foi possível salvar o livro.', 'error');
    }
  });

  fields.title.focus();
}

export const formView = {
  // Formulário de nova lista (usado dentro de uma janela). onCreated(lista) atualiza a barra lateral.
  renderCreateListForm(container, onCreated, nextPosition = null) {
    container.innerHTML = `
      <div class="input-group">
        <label for="list-name">Nome da lista</label>
        <input type="text" id="list-name" maxlength="60" placeholder="Ex.: Ficção científica" autocomplete="off" required>
      </div>
      <p class="form-message" id="create-list-message" role="status"></p>
    `;

    return {
      input: container.querySelector('#list-name'),
      async submit() {
        const input = container.querySelector('#list-name');
        const messageEl = container.querySelector('#create-list-message');
        const name = input.value.trim();

        if (!name) {
          setMessage(messageEl, 'Informe o nome da lista.', 'error');
          input.focus();
          return null;
        }

        try {
          const list = await listService.createList(name, nextPosition);
          await onCreated?.(list);
          return list;
        } catch (error) {
          console.error('Erro ao criar lista:', error);
          setMessage(messageEl, error?.message || 'Não foi possível criar a lista.', 'error');
          input.focus();
          return null;
        }
      }
    };
  },

  // lists, prefill (edição da busca), onBack, onCreated(livro), onCancel
  renderCreateBookForm(container, options = {}) {
    renderBookForm(container, { ...options, mode: 'create' });
  },

  // book (com book_lists), lists, onSaved(livro), onCancel
  renderEditBookForm(container, options = {}) {
    renderBookForm(container, { ...options, mode: 'edit' });
  }
};
