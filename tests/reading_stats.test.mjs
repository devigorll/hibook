// Metas e estatísticas de leitura: cálculos puros (sem rede e sem DOM).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  streak,
  monthlyPages,
  finishedInYear,
  goalProgress,
  topAuthors,
  topCategories,
  splitAuthors,
  pace,
  activityGrid,
  availableYears,
  yearSummary
} from '../public/js/views/reading_stats.js';

const s = (read_on, pages, extra = {}) => ({ read_on, pages, book_id: 'b1', ...extra });

test('sequência: conta dias seguidos até hoje e mantém a de ontem viva', () => {
  const sessions = [s('2026-12-13', 10), s('2026-12-14', 5), s('2026-12-15', 20), s('2026-12-15', 3)];
  assert.deepEqual(streak(sessions, '2026-12-15'), { current: 3, longest: 3, readToday: true, alive: true });
  // hoje ainda sem leitura: a sequência até ontem continua valendo
  assert.equal(streak(sessions, '2026-12-16').current, 3);
  assert.equal(streak(sessions, '2026-12-16').readToday, false);
  // dois dias sem ler: zera, mas o recorde fica
  const broken = streak(sessions, '2026-12-17');
  assert.equal(broken.current, 0);
  assert.equal(broken.longest, 3);
  assert.equal(streak([], '2026-12-17').current, 0);
});

test('sequência: atravessa a virada de mês e de ano', () => {
  const sessions = [s('2025-12-30', 1), s('2025-12-31', 1), s('2026-01-01', 1), s('2026-01-02', 1)];
  assert.equal(streak(sessions, '2026-01-02').current, 4);
});

test('lidos no ano: só situação "lido" com data de término no ano', () => {
  const books = [
    { id: 1, reading_status: 'read', finished_at: '2026-03-10' },
    { id: 2, reading_status: 'read', finished_at: '2025-11-01' },
    { id: 3, reading_status: 'reading', finished_at: null, current_page: 10, pages_count: 100 },
    { id: 4, reading_status: 'read', finished_at: '2026-07-01' }
  ];
  assert.deepEqual(finishedInYear(books, 2026).map((b) => b.id), [4, 1]);
  assert.deepEqual(availableYears(books, [], 2026), [2026, 2025]);
});

test('páginas por mês: sessões + livros concluídos sem nenhuma sessão', () => {
  const books = [
    { id: 'a', reading_status: 'read', finished_at: '2026-02-20', pages_count: 300 },
    { id: 'b', reading_status: 'read', finished_at: '2026-03-05', pages_count: 200 }
  ];
  const sessions = [
    { book_id: 'b', read_on: '2026-02-28', pages: 120 },
    { book_id: 'b', read_on: '2026-03-04', pages: 80 },
    { book_id: 'b', read_on: '2025-12-31', pages: 999 }
  ];
  const months = monthlyPages(books, sessions, 2026);
  assert.equal(months[1], 300 + 120); // fevereiro: livro "a" inteiro + sessão do "b"
  assert.equal(months[2], 80); // "b" já tem sessões: não soma o total de novo
  assert.equal(months.reduce((x, y) => x + y, 0), 500);
});

test('meta: quanto falta e se está no ritmo', () => {
  // 1º de julho de 2026 (dia 182 de 365): o ritmo para 24 livros seria ~12
  const ahead = goalProgress(15, 24, 2026, '2026-07-01');
  assert.equal(ahead.remaining, 9);
  assert.equal(ahead.diff, 3);
  assert.equal(ahead.complete, false);
  const behind = goalProgress(8, 24, 2026, '2026-07-01');
  assert.ok(behind.diff < 0);
  assert.ok(behind.daysPerBookNeeded > 0);
  const done = goalProgress(30, 24, 2026, '2026-07-01');
  assert.equal(done.complete, true);
  assert.equal(done.percent, 100);
  assert.equal(done.remaining, 0);
  // ano passado: o ano já terminou
  assert.equal(goalProgress(10, 24, 2025, '2026-07-01').finished, true);
  assert.equal(goalProgress(1, null, 2026), null);
});

test('autores e gêneros favoritos', () => {
  assert.deepEqual(splitAuthors('Neil Gaiman, Terry Pratchett'), ['Neil Gaiman', 'Terry Pratchett']);
  assert.deepEqual(splitAuthors('Machado de Assis'), ['Machado de Assis']);
  assert.deepEqual(splitAuthors('Ana Maria e José'), ['Ana Maria', 'José']);
  const books = [
    { authors: 'Ursula K. Le Guin', categories: ['Fiction / Fantasy / General'], rating: 5 },
    { authors: 'Ursula K. Le Guin', categories: ['Fiction / Science Fiction / General'], rating: 4 },
    { authors: 'Clarice Lispector', categories: ['Ficção'], rating: 5 },
    { authors: 'clarice lispector', categories: ['Fantasy'] }
  ];
  const authors = topAuthors(books);
  assert.equal(authors.length, 2);
  assert.equal(authors[0].count, 2);
  // empate em quantidade: desempata pela nota média
  assert.equal(authors[0].name, 'Clarice Lispector');
  const genres = topCategories(books);
  assert.equal(genres[0].name, 'Fantasy');
  assert.equal(genres[0].count, 2);
});

test('ritmo: páginas por dia, por hora e dias por livro', () => {
  const books = [{ id: 'a', reading_status: 'read', started_at: '2026-03-01', finished_at: '2026-03-10', pages_count: 100 }];
  const sessions = [
    { book_id: 'a', read_on: '2026-03-01', pages: 60, minutes: 60 },
    { book_id: 'a', read_on: '2026-03-10', pages: 40, minutes: 30 }
  ];
  const p = pace(books, sessions, 2026, '2026-12-16');
  assert.equal(p.totalPages, 100);
  assert.equal(p.activeDays, 2);
  assert.equal(p.pagesPerActiveDay, 50);
  assert.equal(p.pagesPerHour, 67);
  assert.equal(p.daysPerBook, 10);
});

test('calendário: semanas completas terminando hoje, com níveis', () => {
  const grid = activityGrid([s('2026-12-16', 30), s('2026-12-15', 5)], '2026-12-16', 4);
  assert.equal(grid.length, 4);
  grid.forEach((week) => assert.equal(week.length, 7));
  const cells = grid.flat();
  assert.equal(cells.find((c) => c.date === '2026-12-16').level, 4);
  assert.ok(cells.find((c) => c.date === '2026-12-15').level >= 1);
  assert.ok(cells.some((c) => c.future)); // 16/12/2026 é quarta: o resto da semana é futuro
});

test('retrospectiva: resumo do ano', () => {
  const books = [
    { id: 'a', title: 'A', reading_status: 'read', finished_at: '2026-02-01', pages_count: 300, rating: 4, categories: ['Fantasy'], authors: 'X' },
    { id: 'b', title: 'B', reading_status: 'read', finished_at: '2026-05-01', pages_count: 500, rating: 5, categories: ['Fantasy'], authors: 'Y' },
    { id: 'c', title: 'C', reading_status: 'want' }
  ];
  const summary = yearSummary(books, [], 2026, { today: '2026-12-16', target: 2 });
  assert.equal(summary.count, 2);
  assert.equal(summary.pages, 800);
  assert.equal(summary.best.id, 'b');
  assert.equal(summary.topMonth, 4);
  assert.equal(summary.genres[0].name, 'Fantasy');
  assert.equal(summary.goal.complete, true);
});
