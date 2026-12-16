// Importação de biblioteca (Goodreads, Skoob e planilhas): leitura do CSV e conversão para o formato do Hibook.
// Sem rede e sem DOM: só texto entrando e registros saindo (roda no navegador e nos testes do Node).

// ============================================================
// ISBN
// ============================================================
export const cleanIsbn = (s) => String(s ?? '').replace(/[^0-9Xx]/g, '').toUpperCase();

export const isIsbn10 = (s) =>
  /^\d{9}[\dX]$/.test(s) && [...s].reduce((sum, c, i) => sum + (c === 'X' ? 10 : Number(c)) * (10 - i), 0) % 11 === 0;

export const isIsbn13 = (s) =>
  /^97[89]\d{10}$/.test(s) && [...s].reduce((sum, c, i) => sum + Number(c) * (i % 2 ? 3 : 1), 0) % 10 === 0;

export function isbn10to13(isbn10) {
  const core = `978${isbn10.slice(0, 9)}`;
  const sum = [...core].reduce((acc, c, i) => acc + Number(c) * (i % 2 ? 3 : 1), 0);
  return `${core}${(10 - (sum % 10)) % 10}`;
}

export function isbn13to10(isbn13) {
  if (!isbn13.startsWith('978')) return null;
  const core = isbn13.slice(3, 12);
  const sum = [...core].reduce((acc, c, i) => acc + Number(c) * (10 - i), 0);
  const check = (11 - (sum % 11)) % 11;
  return `${core}${check === 10 ? 'X' : check}`;
}

// Código lido pela câmera (EAN-13). Livros usam o prefixo 978/979; 977 é revista (ISSN).
// Devolve { isbn13, isbn10 } ou null.
export function isbnFromBarcode(raw) {
  const code = cleanIsbn(raw);
  if (isIsbn13(code)) return { isbn13: code, isbn10: isbn13to10(code) };
  if (isIsbn10(code)) return { isbn13: isbn10to13(code), isbn10: code };
  return null;
}

// Normaliza um ou dois ISBNs quaisquer: { isbn13, isbn10 } com o que for válido.
export function normalizeIsbns(...values) {
  let isbn13 = null;
  let isbn10 = null;

  values.map(cleanIsbn).forEach((code) => {
    if (!isbn13 && isIsbn13(code)) isbn13 = code;
    if (!isbn10 && isIsbn10(code)) isbn10 = code;
  });

  if (!isbn13 && isbn10) isbn13 = isbn10to13(isbn10);
  if (!isbn10 && isbn13) isbn10 = isbn13to10(isbn13);
  return { isbn13, isbn10 };
}

// ============================================================
// CSV
// ============================================================
// Escolhe o separador pela primeira linha (vírgula, ponto e vírgula ou tabulação).
function detectDelimiter(text) {
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;

  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === '\n') break;
    else if (!quoted && ch in counts) counts[ch] += 1;
  }

  const [best, count] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
  return count > 0 ? best : ',';
}

// CSV no padrão RFC 4180: campos entre aspas podem ter separador, aspas duplicadas e quebras de linha.
export function parseCsv(input) {
  const text = String(input ?? '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const delimiter = detectDelimiter(text);
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === '') {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

// ============================================================
// Colunas
// ============================================================
export const normText = (s) =>
  String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Nomes aceitos para cada campo (já normalizados: sem acento, minúsculas).
// Cobre o CSV do Goodreads e planilhas em português (como as exportadas do Skoob por extensões ou à mão).
const ALIASES = {
  title: ['title', 'titulo', 'livro', 'nome', 'nome do livro', 'obra'],
  authors: ['author', 'authors', 'autor', 'autores', 'autor a', 'autor es', 'escritor', 'escritora'],
  extraAuthors: ['additional authors', 'outros autores', 'coautores'],
  isbn: ['isbn', 'isbn10', 'isbn 10'],
  isbn13: ['isbn13', 'isbn 13', 'ean', 'ean13'],
  publisher: ['publisher', 'editora'],
  year: ['year published', 'ano', 'ano de publicacao', 'ano publicacao', 'ano da edicao', 'year', 'publicacao'],
  originalYear: ['original publication year', 'ano original'],
  pages: ['number of pages', 'paginas', 'numero de paginas', 'n de paginas', 'pages', 'qtd paginas'],
  rating: ['my rating', 'nota', 'minha nota', 'avaliacao', 'minha avaliacao', 'rating', 'estrelas'],
  status: ['exclusive shelf', 'status', 'situacao', 'estante', 'shelf', 'tipo', 'leitura'],
  shelves: ['bookshelves', 'listas', 'tags', 'estantes', 'prateleiras', 'categorias pessoais'],
  finished: ['date read', 'data de leitura', 'data leitura', 'lido em', 'data de termino', 'terminado em', 'termino', 'data fim', 'fim'],
  started: ['date started', 'data de inicio', 'iniciado em', 'inicio', 'comecei em', 'data inicio'],
  review: ['my review', 'resenha', 'review', 'comentario', 'minha resenha', 'opiniao'],
  favorite: ['favorito', 'favorite', 'favoritos'],
  language: ['idioma', 'language', 'lingua'],
  sourceId: ['book id']
};

function mapColumns(header) {
  const normalized = header.map(normText);
  const columns = {};

  Object.entries(ALIASES).forEach(([key, names]) => {
    // Primeiro procura o nome exato; depois um cabeçalho que comece com ele ("Título do livro").
    let index = normalized.findIndex((h) => names.includes(h));
    if (index === -1) index = normalized.findIndex((h) => names.some((n) => n.length > 3 && h.startsWith(`${n} `)));
    if (index !== -1 && !Object.values(columns).includes(index)) columns[key] = index;
  });

  return columns;
}

// 'goodreads' | 'generic' | null (sem coluna de título: não dá para importar).
export function detectFormat(header) {
  const normalized = header.map(normText);
  if (normalized.includes('book id') && normalized.includes('exclusive shelf')) return 'goodreads';
  return mapColumns(header).title !== undefined ? 'generic' : null;
}

// ============================================================
// Valores
// ============================================================
// Goodreads guarda o ISBN como fórmula de planilha: ="9788535910663".
const unformula = (v) => String(v ?? '').trim().replace(/^="?(.*?)"?$/, '$1').trim();

// "Duna (Crônicas de Duna, #1)" -> "Duna". Só remove parênteses de série (com #).
export function cleanTitle(title) {
  return String(title ?? '').replace(/\s*\([^()]*#\s*\d+(\.\d+)?\)\s*$/, '').replace(/\s+/g, ' ').trim();
}

// Data em AAAA/MM/DD, AAAA-MM-DD ou DD/MM/AAAA. Devolve AAAA-MM-DD ou null.
export function parseDate(value) {
  const text = String(value ?? '').trim();
  let y;
  let m;
  let d;
  let match = text.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})/);

  if (match) {
    [, y, m, d] = match;
  } else if ((match = text.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/))) {
    [, d, m, y] = match;
  } else if ((match = text.match(/^(\d{4})[/.-](\d{1,2})$/))) {
    [, y, m] = match;
    d = '1';
  } else {
    return null;
  }

  const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const date = new Date(`${iso}T12:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso) return null;
  if (Number(y) < 1900 || Number(y) > 2100) return null;
  return iso;
}

function parseIntIn(value, min, max) {
  const n = Number(String(value ?? '').trim().replace(/\D+$/, ''));
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

// Nota de 1 a 5 (aceita "4", "4,5" e "4.5"; arredonda). 0 ou vazio = sem nota.
export function parseRating(value) {
  const n = Number(String(value ?? '').trim().replace(',', '.'));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(5, Math.max(1, Math.round(n)));
}

// Situação de leitura a partir do nome da estante (Goodreads em inglês, Skoob e planilhas em português).
const STATUS_WORDS = {
  read: ['read', 'lido', 'lidos', 'li', 'finished', 'concluido', 'concluidos', 'terminado', 'terminei'],
  reading: ['currently reading', 'reading', 'lendo', 'relendo', 'lendo agora', 'em leitura', 're reading'],
  want: ['to read', 'want to read', 'quero ler', 'vou ler', 'desejados', 'desejo', 'para ler', 'a ler', 'tbr', 'pretendo ler', 'tenho'],
  abandoned: ['abandoned', 'abandonei', 'abandonado', 'abandonados', 'did not finish', 'dnf', 'parei', 'desisti']
};

export function parseStatus(value) {
  const text = normText(value);
  if (!text) return null;
  const found = Object.entries(STATUS_WORDS).find(([, words]) => words.includes(text));
  if (found) return found[0];
  if (/\b(dnf|abandon)/.test(text)) return 'abandoned';
  return null;
}

const GOODREADS_SHELVES = new Set(['read', 'currently reading', 'to read', 'favorites', 'favourites']);
const FAVORITE_WORDS = new Set(['favorites', 'favourites', 'favoritos', 'favorito', 'favorite']);
const TRUE_WORDS = new Set(['sim', 's', 'yes', 'y', 'true', '1', 'x', 'favorito']);

const splitList = (value) =>
  String(value ?? '')
    .split(/[,;|]/)
    .map((s) => s.trim())
    .filter(Boolean);

// Resenha do Goodreads vem com <br/> e algumas tags simples.
function cleanReview(value) {
  return String(value ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 5000);
}

// Nome de lista vindo do Goodreads ("science-fiction") fica legível ("Science fiction").
function prettyShelf(name) {
  const text = name.replace(/[-_]+/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ============================================================
// Registros
// ============================================================
// Converte o CSV inteiro. Devolve { format, records, skipped } onde skipped = linhas sem título.
// Cada registro: { title, authors, isbn13, isbn10, publisher, year, pages, rating, status,
//                  startedAt, finishedAt, review, favorite, lists[], language, sourceId, line }
export function parseLibrary(text) {
  const rows = parseCsv(text);
  if (rows.length === 0) return { format: null, records: [], skipped: 0 };

  const header = rows[0];
  const format = detectFormat(header);
  if (!format) return { format: null, records: [], skipped: 0 };

  const col = mapColumns(header);
  const get = (row, key) => (col[key] === undefined ? '' : String(row[col[key]] ?? '').trim());
  const records = [];
  let skipped = 0;

  rows.slice(1).forEach((row, i) => {
    const title = cleanTitle(get(row, 'title')).slice(0, 200);

    if (!title) {
      skipped += 1;
      return;
    }

    const authors = [get(row, 'authors'), ...splitList(get(row, 'extraAuthors'))]
      .map((a) => a.trim())
      .filter(Boolean);
    const { isbn13, isbn10 } = normalizeIsbns(unformula(get(row, 'isbn13')), unformula(get(row, 'isbn')));
    const shelves = splitList(get(row, 'shelves'));
    const statusText = get(row, 'status');
    let status = parseStatus(statusText);

    // Planilhas sem coluna de situação: a estante pode estar entre as listas ("Lidos", "Quero ler").
    if (!status) {
      status = shelves.map(parseStatus).find(Boolean) ?? null;
    }

    const favoriteCell = normText(get(row, 'favorite'));
    const favorite =
      TRUE_WORDS.has(favoriteCell) ||
      FAVORITE_WORDS.has(normText(statusText)) ||
      shelves.some((s) => FAVORITE_WORDS.has(normText(s)));

    const lists = [...new Map(
      shelves
        .filter((s) => {
          const n = normText(s);
          return !GOODREADS_SHELVES.has(n) && !FAVORITE_WORDS.has(n) && !parseStatus(s) && n !== normText(statusText);
        })
        .map((s) => [normText(s), prettyShelf(s).slice(0, 60)])
    ).values()];

    let startedAt = parseDate(get(row, 'started'));
    let finishedAt = status === 'read' || status === 'abandoned' || !status ? parseDate(get(row, 'finished')) : null;
    if (startedAt && finishedAt && finishedAt < startedAt) startedAt = null;

    // Livro com data de leitura e sem estante: foi lido.
    if (!status && finishedAt) status = 'read';

    records.push({
      line: i + 2,
      title,
      authors: authors.join(', ').slice(0, 300),
      isbn13,
      isbn10,
      publisher: get(row, 'publisher').slice(0, 200) || null,
      year: parseIntIn(get(row, 'year'), 1000, 2100) ?? parseIntIn(get(row, 'originalYear'), 1000, 2100),
      pages: parseIntIn(get(row, 'pages'), 1, 100000),
      rating: parseRating(get(row, 'rating')),
      status,
      startedAt,
      finishedAt,
      review: cleanReview(get(row, 'review')) || null,
      favorite,
      lists,
      language: get(row, 'language').slice(0, 20) || null,
      sourceId: format === 'goodreads' ? get(row, 'sourceId').slice(0, 100) || null : null
    });
  });

  return { format, records, skipped };
}

// ============================================================
// Duplicidade
// ============================================================
// Índice dos livros que já estão na estante (linhas da tabela books).
export function buildOwnedIndex(books = []) {
  const isbns = new Set();
  const titles = new Map(); // título normalizado -> tem ISBN?

  books.forEach((book) => {
    const { isbn13 } = normalizeIsbns(book.isbn_13, book.isbn_10);
    if (isbn13) isbns.add(isbn13);
    const key = normText(book.title);
    titles.set(key, Boolean(titles.get(key)) || Boolean(isbn13));
  });

  return { isbns, titles };
}

// Mesma regra do cadastro: ISBN igual é o mesmo livro; sem ISBN de um dos lados, compara o título.
export function isDuplicate(record, owned) {
  if (record.isbn13 && owned.isbns.has(record.isbn13)) return true;
  const key = normText(record.title);
  if (!owned.titles.has(key)) return false;
  return !record.isbn13 || !owned.titles.get(key);
}

// Separa o que é novo do que já está na estante (ou repetido no próprio arquivo).
export function splitDuplicates(records, books = []) {
  const owned = buildOwnedIndex(books);
  const fresh = [];
  const duplicates = [];

  records.forEach((record) => {
    if (isDuplicate(record, owned)) {
      duplicates.push(record);
      return;
    }

    fresh.push(record);
    if (record.isbn13) owned.isbns.add(record.isbn13);
    const key = normText(record.title);
    owned.titles.set(key, Boolean(owned.titles.get(key)) || Boolean(record.isbn13));
  });

  return { fresh, duplicates };
}
