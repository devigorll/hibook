// Importação de biblioteca: leitura do CSV do Goodreads, de planilhas do Skoob e duplicidade.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCsv,
  parseLibrary,
  splitDuplicates,
  isbnFromBarcode,
  cleanTitle,
  parseDate,
  parseStatus
} from '../public/js/services/import_parser.js';

const GOODREADS = [
  'Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies',
  '234225,"Dune (Dune, #1)",Frank Herbert,"Herbert, Frank",,"=""0441013597""","=""9780441013593""",5,4.27,Ace Books,Paperback,688,2005,1965,2023/05/12,2023/01/02,"favorites, science-fiction","favorites (#3), science-fiction (#1)",read,"Obra-prima.<br/><br/>Relerei.",,,1,0',
  '1,"Dom Casmurro",Machado de Assis,"Assis, Machado de","",="",="",0,3.9,Penguin,Paperback,,,1899,,2024/02/01,to-read,to-read (#4),to-read,,,,0,0',
  '2,"O Hobbit",J.R.R. Tolkien,"Tolkien, J.R.R.","Christopher Tolkien","=""8595084742""",="",4,4.3,HarperCollins,,336,2019,1937,,2024/03/01,currently-reading,,currently-reading,,,,0,0'
].join('\n');

test('lê o CSV oficial do Goodreads', () => {
  const { format, records, skipped } = parseLibrary(GOODREADS);
  assert.equal(format, 'goodreads');
  assert.equal(skipped, 0);
  assert.equal(records.length, 3);

  const [dune, dom, hobbit] = records;
  assert.equal(dune.title, 'Dune');
  assert.equal(dune.authors, 'Frank Herbert');
  assert.equal(dune.isbn13, '9780441013593');
  assert.equal(dune.isbn10, '0441013597');
  assert.equal(dune.rating, 5);
  assert.equal(dune.status, 'read');
  assert.equal(dune.finishedAt, '2023-05-12');
  assert.equal(dune.pages, 688);
  assert.equal(dune.year, 2005);
  assert.equal(dune.favorite, true);
  assert.deepEqual(dune.lists, ['Science fiction']);
  assert.equal(dune.review, 'Obra-prima.\n\nRelerei.');
  assert.equal(dune.sourceId, '234225');

  assert.equal(dom.status, 'want');
  assert.equal(dom.rating, null);
  assert.equal(dom.isbn13, null);
  assert.equal(dom.year, 1899);
  assert.equal(dom.finishedAt, null);

  assert.equal(hobbit.status, 'reading');
  assert.equal(hobbit.authors, 'J.R.R. Tolkien, Christopher Tolkien');
  assert.equal(hobbit.isbn13, '9788595084742');
});

test('lê planilha do Skoob em português, com ponto e vírgula e acentos', () => {
  const csv = [
    'Título;Autor;Editora;Ano;Páginas;ISBN;Situação;Nota;Lido em;Favorito;Listas',
    'A Hora da Estrela;Clarice Lispector;Rocco;1998;88;978-85-325-0812-6;Lido;4,5;03/02/2024;Sim;Clássicos brasileiros',
    'Torto Arado;Itamar Vieira Junior;Todavia;2019;264;;Abandonei;;;;',
    'Grande Sertão: Veredas;Guimarães Rosa;;;;;Quero ler;;;;',
    ';;;;;;;;;;'
  ].join('\r\n');

  const { format, records, skipped } = parseLibrary(csv);
  assert.equal(format, 'generic');
  assert.equal(records.length, 3);
  assert.equal(skipped, 0);

  const [hora, torto, sertao] = records;
  assert.equal(hora.isbn13, '9788532508126');
  assert.equal(hora.rating, 5);
  assert.equal(hora.status, 'read');
  assert.equal(hora.finishedAt, '2024-02-03');
  assert.equal(hora.favorite, true);
  assert.deepEqual(hora.lists, ['Clássicos brasileiros']);
  assert.equal(torto.status, 'abandoned');
  assert.equal(sertao.status, 'want');
  assert.equal(sertao.title, 'Grande Sertão: Veredas');
});

test('arquivo sem coluna de título não é aceito', () => {
  assert.equal(parseLibrary('Nome da coluna,Outra\nx,y').format, 'generic'); // "Nome" vale como título
  assert.equal(parseLibrary('foo,bar\n1,2').format, null);
  assert.equal(parseLibrary('').format, null);
});

test('CSV com aspas, vírgulas e quebra de linha dentro do campo', () => {
  const rows = parseCsv('a,b\n"x, y","linha 1\nlinha 2"\n"com ""aspas""",z\n');
  assert.deepEqual(rows, [['a', 'b'], ['x, y', 'linha 1\nlinha 2'], ['com "aspas"', 'z']]);
});

test('duplicados: mesmo ISBN, mesmo título sem ISBN e repetidos no arquivo', () => {
  const { records } = parseLibrary(GOODREADS);
  const books = [
    { title: 'Dune', isbn_13: null, isbn_10: '0441013597' },
    { title: 'Dom Casmurro', isbn_13: '9788563560087', isbn_10: null }
  ];
  const { fresh, duplicates } = splitDuplicates([...records, records[2]], books);
  assert.deepEqual(fresh.map((r) => r.title), ['O Hobbit']);
  assert.deepEqual(duplicates.map((r) => r.title), ['Dune', 'Dom Casmurro', 'O Hobbit']);
});

test('outra edição (ISBN diferente) do mesmo título não é duplicado', () => {
  const records = [{ title: 'Dune', isbn13: '9788576573135' }];
  const { fresh } = splitDuplicates(records, [{ title: 'Dune', isbn_13: '9780441013593' }]);
  assert.equal(fresh.length, 1);
});

test('código de barras: aceita ISBN e recusa revista e produto', () => {
  assert.deepEqual(isbnFromBarcode('9788535910667'), { isbn13: '9788535910667', isbn10: '8535910662' });
  assert.equal(isbnFromBarcode('9791032305690').isbn10, null);
  assert.equal(isbnFromBarcode('9771234567003'), null); // ISSN (revista)
  assert.equal(isbnFromBarcode('7891000315507'), null); // produto comum
  assert.equal(isbnFromBarcode('9788535910663'), null); // dígito errado
});

test('limpezas de título, data e situação', () => {
  assert.equal(cleanTitle('Harry Potter and the Order of the Phoenix (Harry Potter, #5)'), 'Harry Potter and the Order of the Phoenix');
  assert.equal(cleanTitle('1984 (Edição especial)'), '1984 (Edição especial)');
  assert.equal(parseDate('2023/5/1'), '2023-05-01');
  assert.equal(parseDate('31/12/2022'), '2022-12-31');
  assert.equal(parseDate('31/02/2022'), null);
  assert.equal(parseStatus('currently-reading'), 'reading');
  assert.equal(parseStatus('Relendo'), 'reading');
  assert.equal(parseStatus('did-not-finish'), 'abandoned');
  assert.equal(parseStatus('ficção'), null);
});
