// Informações do livro no Modo Estante: o painel ao lado da prateleira e o texto do palco 3D.
// Mostra só o que estiver cadastrado; o resto continua na janela "Ver detalhes".

import { authorsText, effectiveStatus, statusText, formatDate } from './book_meta.js';
import { calculateProgress } from './progress_view.js';
import { ratingView } from './rating_view.js';
import { el, icon } from './shelf_spine.js';

const LANGUAGES = { pt: 'Português', en: 'Inglês', es: 'Espanhol', fr: 'Francês', it: 'Italiano', de: 'Alemão' };

function button(className, iconName, text, action) {
  const node = el('button', className);
  node.type = 'button';
  node.dataset.action = action;
  node.append(icon(iconName), el('span', '', text));
  return node;
}

function progressBlock(book) {
  const status = effectiveStatus(book);
  const progress = calculateProgress(book.current_page, book.pages_count);

  if (!progress.hasTotal && progress.current === 0) {
    return null;
  }

  const box = el('div', 'si-progress');
  const head = el('div', 'si-progress-head');
  const done = status === 'read';

  if (progress.hasTotal) {
    const current = done ? progress.total : progress.current;
    head.append(
      el('span', 'si-progress-pages', current > 0 ? `Página ${current} de ${progress.total}` : `${progress.total} páginas`),
      el('strong', 'si-progress-percent', `${done ? 100 : progress.percent}%`)
    );
  } else {
    head.append(el('span', 'si-progress-pages', `Página ${progress.current}`));
  }

  box.append(head);

  if (progress.hasTotal) {
    const bar = el('div', `si-bar${done ? ' is-done' : ''}`);
    bar.setAttribute('role', 'progressbar');
    bar.setAttribute('aria-label', 'Progresso de leitura');
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', '100');
    bar.setAttribute('aria-valuenow', String(done ? 100 : progress.percent));
    const fill = el('span');
    fill.style.setProperty('--p', String(done ? 1 : progress.fraction));
    bar.append(fill);
    box.append(bar);
  }

  return box;
}

function factsLine(book) {
  const facts = [];
  if (book.publisher) facts.push(book.publisher);
  if (book.published_year) facts.push(String(book.published_year));
  if (book.language) facts.push(LANGUAGES[String(book.language).slice(0, 2).toLowerCase()] || book.language);
  return facts.length ? el('p', 'si-facts', facts.join(' · ')) : null;
}

function datesLine(book) {
  const parts = [];
  if (book.started_at) parts.push(`Começou em ${formatDate(book.started_at)}`);
  if (book.finished_at) parts.push(`terminou em ${formatDate(book.finished_at)}`);
  if (!parts.length) return null;
  const text = parts.join(', ');
  return el('p', 'si-dates', text.charAt(0).toUpperCase() + text.slice(1));
}

// mode: 'panel' (ao lado da prateleira) ou 'stage' (com o livro em 3D)
export function bookInfo(book, { mode = 'panel' } = {}) {
  const root = el('div', `shelf-info is-${mode}`);
  const status = effectiveStatus(book);

  const badges = el('div', 'si-badges');
  badges.append(el('span', `status-chip is-${status}`, statusText(book)));

  if (book.is_favorite) {
    const fav = el('span', 'si-fav');
    fav.append(icon('heart'), el('span', '', 'Favorito'));
    badges.append(fav);
  }

  root.append(badges);

  const title = el(mode === 'stage' ? 'h2' : 'h3', 'si-title', book.title || 'Sem título');
  if (mode === 'stage') title.id = 'stage-title';
  root.append(title);

  const authors = authorsText(book);
  if (authors) root.append(el('p', 'si-author', authors));

  if (Number(book.rating) > 0) {
    const rating = el('div', 'si-rating');
    rating.append(ratingView.createReadOnly(book.rating), el('span', '', `${book.rating} de 5`));
    root.append(rating);
  }

  const progress = progressBlock(book);
  if (progress) root.append(progress);

  const description = String(book.description ?? '').trim();

  if (description) {
    const synopsis = el('div', 'si-synopsis');
    const text = el('p', 'si-synopsis-text', description);
    synopsis.append(el('span', 'si-label', 'Sinopse'), text);

    if (mode === 'stage' && description.length > 260) {
      const more = el('button', 'si-more', 'Ler mais');
      more.type = 'button';
      more.setAttribute('aria-expanded', 'false');
      more.addEventListener('click', () => {
        const open = synopsis.classList.toggle('is-open');
        more.textContent = open ? 'Ler menos' : 'Ler mais';
        more.setAttribute('aria-expanded', String(open));
      });
      synopsis.append(more);
    }

    root.append(synopsis);
  } else if (mode === 'stage' && book.review) {
    const review = el('div', 'si-synopsis');
    review.append(el('span', 'si-label', 'Minha resenha'), el('p', 'si-synopsis-text', String(book.review)));
    root.append(review);
  }

  const facts = factsLine(book);
  if (facts) root.append(facts);

  const categories = (book.categories ?? []).filter(Boolean).slice(0, mode === 'stage' ? 4 : 3);

  if (categories.length) {
    const tags = el('div', 'si-tags');
    categories.forEach((category) => tags.append(el('span', 'si-tag', category)));
    root.append(tags);
  }

  if (mode === 'stage') {
    const dates = datesLine(book);
    if (dates) root.append(dates);
  }

  const actions = el('div', 'si-actions');

  if (mode === 'stage') {
    actions.append(
      button('btn btn-primary', 'book-open', 'Ver detalhes', 'details'),
      button('btn btn-outline', 'undo-2', 'Devolver', 'return')
    );
  } else {
    actions.append(
      button('btn btn-primary', 'rotate-3d', 'Tirar da estante', 'pull'),
      button('btn btn-outline', 'book-open', 'Ver detalhes', 'details')
    );
  }

  root.append(actions);
  return root;
}
