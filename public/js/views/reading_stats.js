// Cálculos de metas e estatísticas de leitura. Sem rede e sem DOM: recebe os livros e as
// sessões já carregados e devolve números prontos para a tela (e para os testes).
//
// Datas são sempre texto AAAA-MM-DD no fuso do usuário (o mesmo formato de started_at,
// finished_at e reading_sessions.read_on).

import { effectiveStatus, authorsText } from './book_meta.js';

export const MONTHS_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
export const MONTHS_LONG = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'
];

const DAY_MS = 86400000;

// Data local de hoje (ou de "date") em AAAA-MM-DD.
export function localIso(date = new Date()) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

// Dias entre duas datas AAAA-MM-DD (b - a). Usa UTC para não sofrer com horário de verão.
export function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);
}

export function addDays(iso, days) {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

const yearOf = (iso) => Number(String(iso ?? '').slice(0, 4)) || null;
const monthOf = (iso) => Number(String(iso ?? '').slice(5, 7)) - 1;

function isLeap(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInYear(year) {
  return isLeap(year) ? 366 : 365;
}

// Livros concluídos no ano (situação "lido" com data de término naquele ano),
// do mais recente para o mais antigo.
export function finishedInYear(books, year) {
  return (books ?? [])
    .filter((book) => effectiveStatus(book) === 'read' && yearOf(book.finished_at) === year)
    .sort((a, b) => String(b.finished_at).localeCompare(String(a.finished_at)));
}

// Lidos sem data de término: não entram em nenhum ano (a tela avisa).
export function finishedWithoutDate(books) {
  return (books ?? []).filter((book) => effectiveStatus(book) === 'read' && !book.finished_at);
}

// Anos que têm alguma leitura registrada, mais o ano atual. Do mais recente ao mais antigo.
export function availableYears(books, sessions, currentYear) {
  const years = new Set([currentYear]);
  (books ?? []).forEach((book) => {
    const y = yearOf(book.finished_at);
    if (y && effectiveStatus(book) === 'read') years.add(y);
  });
  (sessions ?? []).forEach((session) => {
    const y = yearOf(session.read_on);
    if (y) years.add(y);
  });
  return [...years].filter((y) => y <= currentYear).sort((a, b) => b - a);
}

// Páginas por mês no ano (12 números).
// Fonte principal: as sessões de leitura. Livros concluídos no ano que não têm nenhuma
// sessão registrada (lidos antes desta função existir) contam o total de páginas no mês
// em que terminaram, para o gráfico não nascer vazio.
export function monthlyPages(books, sessions, year) {
  const months = Array(12).fill(0);
  const withSessions = new Set();

  (sessions ?? []).forEach((session) => {
    if (session.book_id) withSessions.add(session.book_id);
    if (yearOf(session.read_on) !== year) return;
    months[monthOf(session.read_on)] += Math.max(Number(session.pages) || 0, 0);
  });

  finishedInYear(books, year).forEach((book) => {
    if (!withSessions.has(book.id) && Number(book.pages_count) > 0) {
      months[monthOf(book.finished_at)] += Number(book.pages_count);
    }
  });

  return months;
}

// Livros concluídos por mês no ano (12 números).
export function monthlyBooks(books, year) {
  const months = Array(12).fill(0);
  finishedInYear(books, year).forEach((book) => {
    months[monthOf(book.finished_at)] += 1;
  });
  return months;
}

// Separa "Autor A, Autor B & Autor C" em nomes.
export function splitAuthors(text) {
  return String(text ?? '')
    .split(/\s*(?:[,;&]|\se\s|\sand\s)\s*/i)
    .map((name) => name.trim())
    .filter((name) => name.length > 1);
}

// Normaliza gêneros vindos dos catálogos ("Fiction / Fantasy / Epic" → "Fantasy").
// Partes genéricas ("Fiction", "General") só ficam quando não há nada mais específico.
const GENERIC = /^(fiction|ficção|ficcao|general|geral|literatura|literature)$/i;

function cleanCategory(name) {
  const parts = String(name ?? '').split('/').map((part) => part.trim()).filter(Boolean);
  const specific = parts.filter((part) => !GENERIC.test(part));
  const pick = specific.length ? specific[0] : parts[0] ?? '';
  return pick.replace(/\s+/g, ' ').slice(0, 40);
}

// Ranking (contagem por nome, desempate pela nota média). Retorna [{ name, count, rating }].
function rank(books, namesOf, limit) {
  const map = new Map();

  books.forEach((book) => {
    const seen = new Set();
    namesOf(book).forEach((raw) => {
      const key = raw.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
      if (!key || seen.has(key)) return;
      seen.add(key);
      const entry = map.get(key) ?? { name: raw, count: 0, ratingSum: 0, rated: 0 };
      entry.count += 1;
      if (Number.isInteger(book.rating) && book.rating > 0) {
        entry.ratingSum += book.rating;
        entry.rated += 1;
      }
      map.set(key, entry);
    });
  });

  return [...map.values()]
    .map(({ name, count, ratingSum, rated }) => ({ name, count, rating: rated ? ratingSum / rated : null }))
    .sort((a, b) => b.count - a.count || (b.rating ?? 0) - (a.rating ?? 0) || a.name.localeCompare(b.name, 'pt-BR'))
    .slice(0, limit);
}

export function topCategories(books, limit = 5) {
  return rank(books, (book) => (Array.isArray(book.categories) ? book.categories : []).map(cleanCategory), limit);
}

export function topAuthors(books, limit = 5) {
  return rank(books, (book) => splitAuthors(authorsText(book)), limit);
}

// Dias com leitura (Set de AAAA-MM-DD) e páginas por dia (Map).
export function readingDays(sessions) {
  const pages = new Map();
  (sessions ?? []).forEach((session) => {
    if (!session.read_on) return;
    pages.set(session.read_on, (pages.get(session.read_on) ?? 0) + Math.max(Number(session.pages) || 0, 0));
  });
  return pages;
}

// Sequência de dias lendo.
// current: dias seguidos até hoje. Se hoje ainda não teve leitura, a sequência que terminou
// ontem continua valendo (o usuário ainda pode ler hoje); readToday diz qual é o caso.
// longest: a maior sequência já registrada.
export function streak(sessions, today = localIso()) {
  const days = [...readingDays(sessions).keys()].filter((day) => day <= today).sort();

  let longest = 0;
  let run = 0;
  let previous = null;

  days.forEach((day) => {
    run = previous && daysBetween(previous, day) === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
    previous = day;
  });

  const set = new Set(days);
  const readToday = set.has(today);
  let current = 0;
  let cursor = readToday ? today : addDays(today, -1);

  while (set.has(cursor)) {
    current += 1;
    cursor = addDays(cursor, -1);
  }

  return { current, longest, readToday, alive: current > 0 };
}

// Grade de calendário (semanas × 7 dias) terminando na semana de "today".
// Cada célula: { date, pages, level 0–4, future }.
export function activityGrid(sessions, today = localIso(), weeks = 18) {
  const pages = readingDays(sessions);
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 = domingo
  const start = addDays(today, -(weeks - 1) * 7 - dow);
  const max = Math.max(...pages.values(), 1);

  const columns = [];
  for (let w = 0; w < weeks; w += 1) {
    const column = [];
    for (let d = 0; d < 7; d += 1) {
      const date = addDays(start, w * 7 + d);
      const value = pages.get(date) ?? 0;
      const read = pages.has(date);
      const level = !read ? 0 : value <= 0 ? 1 : Math.min(4, 1 + Math.floor((value / max) * 3.999));
      column.push({ date, pages: value, read, level, future: date > today });
    }
    columns.push(column);
  }
  return columns;
}

// Ritmo de leitura no ano.
export function pace(books, sessions, year, today = localIso()) {
  const inYear = (sessions ?? []).filter((session) => yearOf(session.read_on) === year);
  const days = readingDays(inYear);
  const totalPages = monthlyPages(books, sessions, year).reduce((sum, n) => sum + n, 0);
  const sessionPages = inYear.reduce((sum, s) => sum + Math.max(Number(s.pages) || 0, 0), 0);

  // páginas por hora: só sessões que têm minutos e páginas
  const timed = inYear.filter((s) => Number(s.minutes) > 0 && Number(s.pages) > 0);
  const timedPages = timed.reduce((sum, s) => sum + Number(s.pages), 0);
  const timedMinutes = timed.reduce((sum, s) => sum + Number(s.minutes), 0);

  // dias para terminar um livro: entre início e término (livros do ano com as duas datas)
  const durations = finishedInYear(books, year)
    .filter((book) => book.started_at && book.finished_at >= book.started_at)
    .map((book) => daysBetween(book.started_at, book.finished_at) + 1);

  // últimos 30 dias (só no ano atual)
  const isCurrent = yearOf(today) === year;
  const from30 = addDays(today, -29);
  const last30 = isCurrent
    ? inYear.filter((s) => s.read_on >= from30 && s.read_on <= today).reduce((sum, s) => sum + Math.max(Number(s.pages) || 0, 0), 0)
    : null;

  const elapsed = isCurrent ? daysBetween(`${year}-01-01`, today) + 1 : daysInYear(year);

  return {
    totalPages,
    activeDays: days.size,
    pagesPerActiveDay: days.size ? Math.round(sessionPages / days.size) : null,
    pagesPerDay: elapsed > 0 ? totalPages / elapsed : 0,
    pagesPerHour: timedMinutes >= 10 ? Math.round((timedPages / timedMinutes) * 60) : null,
    minutesTotal: inYear.reduce((sum, s) => sum + (Number(s.minutes) || 0), 0),
    daysPerBook: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null,
    last30
  };
}

// Meta anual: quanto falta e se o usuário está no ritmo.
// expected = quantos livros "deveriam" estar lidos hoje para bater a meta no fim do ano.
export function goalProgress(done, target, year, today = localIso()) {
  if (!target) {
    return null;
  }

  const currentYear = yearOf(today);
  const total = daysInYear(year);
  const elapsed = year < currentYear ? total : year > currentYear ? 0 : daysBetween(`${year}-01-01`, today) + 1;
  const expected = (target * elapsed) / total;
  const remaining = Math.max(target - done, 0);
  const daysLeft = total - elapsed;
  const diff = Math.trunc(done - expected); // livros à frente (+) ou atrás (−) do ritmo

  return {
    done,
    target,
    remaining,
    percent: Math.min(Math.round((done / target) * 100), 100),
    fraction: Math.min(done / target, 1),
    expected,
    diff,
    daysLeft,
    complete: done >= target,
    finished: year < currentYear,
    // ritmo necessário daqui até o fim do ano
    daysPerBookNeeded: remaining > 0 && daysLeft > 0 ? Math.max(1, Math.floor(daysLeft / remaining)) : null
  };
}

// Resumo do ano para a retrospectiva.
export function yearSummary(books, sessions, year, { today = localIso(), target = null } = {}) {
  const read = finishedInYear(books, year);
  const months = monthlyPages(books, sessions, year);
  const booksPerMonth = monthlyBooks(books, year);
  const inYear = (sessions ?? []).filter((s) => yearOf(s.read_on) === year);
  const rated = read.filter((book) => Number.isInteger(book.rating) && book.rating > 0);
  const best = [...rated].sort((a, b) => b.rating - a.rating || (Number(b.is_favorite) - Number(a.is_favorite)))[0] ?? null;
  const biggest = [...read].filter((b) => Number(b.pages_count) > 0).sort((a, b) => b.pages_count - a.pages_count)[0] ?? null;
  const topMonth = months.some((n) => n > 0) ? months.indexOf(Math.max(...months)) : null;
  const yearStreak = streak(inYear, year < yearOf(today) ? `${year}-12-31` : today);

  return {
    year,
    books: read,
    count: read.length,
    pages: months.reduce((a, b) => a + b, 0),
    months,
    booksPerMonth,
    topMonth,
    genres: topCategories(read, 3),
    authors: topAuthors(read, 3),
    best,
    biggest,
    averageRating: rated.length ? rated.reduce((sum, b) => sum + b.rating, 0) / rated.length : null,
    favorites: read.filter((b) => b.is_favorite).length,
    longestStreak: yearStreak.longest,
    activeDays: readingDays(inYear).size,
    goal: target ? goalProgress(read.length, target, year, today) : null
  };
}
