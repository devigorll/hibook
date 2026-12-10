// Grade de livros da estante e os estados de carregamento, vazio e erro.
// Não busca dados: quem busca é o app.js, usando o book_service.

import { ratingView } from './rating_view.js';
import { calculateProgress } from './progress_view.js';
import { createCoverElement } from './cover_art.js';
import { effectiveStatus, statusText, authorsText } from './book_meta.js';

function icon(name) {
  const i = document.createElement('i');
  i.setAttribute('data-lucide', name);
  i.setAttribute('aria-hidden', 'true');
  return i;
}

// Capa do livro (imagem ou capa gerada). Reaproveitada pela faixa "Continuar lendo".
export function createCover(book, { showProgress = true } = {}) {
  const cover = document.createElement('span');
  cover.className = 'book-cover';

  const fallback = () => cover.replaceChildren(createCoverElement({ title: book.title, authors: authorsText(book) }));

  if (book.cover_url) {
    const img = document.createElement('img');
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.addEventListener('load', () => img.classList.add('is-loaded'));
    img.addEventListener('error', fallback);
    img.src = book.cover_url;

    if (img.complete && img.naturalWidth > 0) {
      img.classList.add('is-loaded');
    }

    cover.appendChild(img);
  } else {
    fallback();
  }

  const progress = calculateProgress(book.current_page, book.pages_count);

  if (showProgress && progress.hasTotal && progress.current > 0 && progress.current < progress.total) {
    const bar = document.createElement('span');
    bar.className = 'book-progress';
    bar.setAttribute('aria-hidden', 'true');

    const fill = document.createElement('span');
    fill.style.width = `${progress.fraction * 100}%`;
    bar.appendChild(fill);
    cover.appendChild(bar);
  }

  if (book.is_favorite) {
    const fav = document.createElement('span');
    fav.className = 'book-fav';
    fav.title = 'Favorito';
    fav.appendChild(icon('heart'));
    cover.appendChild(fav);
  }

  return cover;
}

export const galleryView = {
  // Esqueletos no formato dos cards.
  renderLoading(container, count = 12) {
    const grid = document.createElement('div');
    grid.className = 'book-grid';
    grid.setAttribute('role', 'status');
    grid.setAttribute('aria-label', 'Carregando livros');

    for (let i = 0; i < count; i += 1) {
      const item = document.createElement('div');
      item.className = 'book-skeleton';
      item.innerHTML = '<span class="sk-cover"></span><span class="sk-line"></span><span class="sk-line short"></span>';
      grid.appendChild(item);
    }

    container.replaceChildren(grid);
  },

  // action (opcional): { label, icon, onClick } — botão do próximo passo.
  renderEmpty(container, { icon: iconName = 'book-open', title, text, action = null }) {
    container.innerHTML = `
      <div class="empty-state">
        <span class="empty-mark" aria-hidden="true"><i data-lucide="${iconName}"></i></span>
        <h3></h3>
        <p></p>
      </div>
    `;

    container.querySelector('h3').textContent = title;
    container.querySelector('p').textContent = text;

    if (action) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'btn btn-primary';
      button.append(icon(action.icon || 'plus'));
      const span = document.createElement('span');
      span.textContent = action.label;
      button.append(span);
      button.addEventListener('click', action.onClick);
      container.querySelector('.empty-state').appendChild(button);
    }
  },

  renderError(container, message, onRetry) {
    container.innerHTML = `
      <div class="empty-state">
        <span class="empty-mark is-error" aria-hidden="true"><i data-lucide="alert-circle"></i></span>
        <h3>Não foi possível carregar os livros</h3>
        <p></p>
        <button type="button" class="btn btn-outline" data-action="retry">
          <i data-lucide="refresh-cw" aria-hidden="true"></i>
          <span>Tentar novamente</span>
        </button>
      </div>
    `;

    container.querySelector('p').textContent = message;

    container.querySelector('[data-action="retry"]').addEventListener('click', () => {
      if (typeof onRetry === 'function') {
        onRetry();
      }
    });
  },

  // Grade uniforme (capas 2:3). onOpen(book) é chamado ao clicar.
  renderBooks(container, books, onOpen) {
    const grid = document.createElement('div');
    grid.className = 'book-grid';

    books.forEach((book, index) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'book-card';
      card.style.setProperty('--i', String(Math.min(index, 14)));

      const authors = authorsText(book);
      card.setAttribute('aria-label', `${book.title}${authors ? `, de ${authors}` : ''}. Abrir detalhes`);

      const info = document.createElement('span');
      info.className = 'book-info';

      const title = document.createElement('span');
      title.className = 'book-title';
      title.textContent = book.title;
      info.appendChild(title);

      if (authors) {
        const author = document.createElement('span');
        author.className = 'book-author';
        author.textContent = authors;
        info.appendChild(author);
      }

      const meta = document.createElement('span');
      meta.className = 'book-meta';

      const status = effectiveStatus(book);
      const chip = document.createElement('span');
      chip.className = `status-chip is-${status}`;
      chip.textContent = statusText(book);
      meta.appendChild(chip);

      if (Number(book.rating) > 0) {
        const stars = ratingView.createReadOnly(book.rating);
        stars.classList.add('book-rating');
        meta.appendChild(stars);
      }

      info.appendChild(meta);
      card.append(createCover(book), info);

      card.addEventListener('click', () => {
        if (typeof onOpen === 'function') {
          onOpen(book);
        }
      });

      grid.appendChild(card);
    });

    container.replaceChildren(grid);
  }
};
