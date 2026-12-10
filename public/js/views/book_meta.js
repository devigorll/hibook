// Informações derivadas de um livro, usadas pela estante, pelos cards e pelos detalhes.
// Sem rede e sem DOM: só cálculos (fácil de reaproveitar e de testar).

import { calculateProgress } from './progress_view.js';

export const STATUS_LABELS = {
  want: 'Quero ler',
  reading: 'Lendo',
  read: 'Lido',
  abandoned: 'Abandonado'
};

// Situação efetiva: a escolhida pelo usuário ou, se não houver, a deduzida pelo progresso
// (mesma regra que o app usava antes da migração v2).
export function effectiveStatus(book) {
  if (book.reading_status && STATUS_LABELS[book.reading_status]) {
    return book.reading_status;
  }

  const progress = calculateProgress(book.current_page, book.pages_count);

  if (progress.hasTotal && progress.current >= progress.total) {
    return 'read';
  }

  if (progress.current > 0) {
    return 'reading';
  }

  return 'want';
}

// Texto curto para a etiqueta (ex.: "Lendo · 42%").
export function statusText(book) {
  const status = effectiveStatus(book);

  if (status === 'reading') {
    const progress = calculateProgress(book.current_page, book.pages_count);

    if (progress.hasTotal && progress.current > 0) {
      return `Lendo · ${progress.percent}%`;
    }

    if (progress.current > 0) {
      return `Lendo · pág. ${progress.current}`;
    }
  }

  return STATUS_LABELS[status];
}

export function authorsText(book) {
  return String(book.authors ?? '').trim();
}

// Cor estável derivada do título (capas geradas e miniaturas sem imagem).
const COVER_HUES = [222, 8, 150, 38, 262, 330, 24, 188];

export function coverHue(text) {
  let hash = 0;

  for (const char of String(text ?? '')) {
    hash = (hash * 31 + char.codePointAt(0)) >>> 0;
  }

  return COVER_HUES[hash % COVER_HUES.length];
}

// Normaliza texto para busca (sem acento, minúsculo).
export function normalizeText(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

// Datas AAAA-MM-DD em formato brasileiro.
export function formatDate(iso) {
  if (!iso) {
    return '';
  }

  const [year, month, day] = String(iso).slice(0, 10).split('-');
  return `${day}/${month}/${year}`;
}
