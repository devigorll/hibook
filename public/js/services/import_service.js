// Importação de biblioteca: cadastra os registros lidos do CSV usando o mesmo fluxo do "Adicionar livro"
// (capa no Storage, livro, listas). Nada novo no banco: usa as colunas que já existem.

import { bookService } from './book_service.js';
import { listService } from './list_service.js';
import { bookSearchService } from './book_search_service.js';
import { renderCoverFile } from '../views/cover_art.js';
import { normText } from './import_parser.js';

const CONCURRENCY = 2;

// Procura a edição pelo ISBN nos catálogos (mesma busca do "Adicionar livro") para completar
// capa, sinopse, páginas e categorias. Só aceita resultado com o mesmo ISBN.
async function lookupEdition(record, signal) {
  if (!record.isbn13) return null;

  try {
    const data = await bookSearchService.search(record.isbn13, { signal });
    return (data.items ?? []).find((item) =>
      [item.isbn13, item.isbn10].filter(Boolean).some((code) => code === record.isbn13 || code === record.isbn10)
    ) ?? null;
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    return null;
  }
}

// Capa: a do catálogo; se não houver, a da Open Library pelo ISBN; por fim, a capa gerada com o título.
async function coverFor(record, edition) {
  const urls = [
    edition?.coverUrl,
    record.isbn13 && `https://covers.openlibrary.org/b/isbn/${record.isbn13}-L.jpg?default=false`
  ].filter(Boolean);

  for (const url of urls) {
    try {
      return await bookSearchService.importCover(url);
    } catch {
      // tenta a próxima
    }
  }

  return renderCoverFile({ title: record.title, authors: record.authors ?? '' });
}

// Garante as listas pelo nome (reaproveita as que já existem, sem diferenciar maiúsculas e acentos).
async function ensureLists(names, existing) {
  const byName = new Map(existing.map((list) => [normText(list.name), list.id]));
  let nextPosition = existing.length;

  for (const name of names) {
    const key = normText(name);
    if (!key || byName.has(key)) continue;

    try {
      const list = await listService.createList(name, nextPosition);
      nextPosition += 1;
      byName.set(key, list.id);
    } catch (error) {
      console.warn(`Não foi possível criar a lista "${name}":`, error);
    }
  }

  return byName;
}

async function importOne(record, { enrich, listIdsByName, source, signal }) {
  const edition = enrich ? await lookupEdition(record, signal) : null;
  const coverFile = await coverFor(record, enrich ? edition : null);

  const metadata = {
    authors: (record.authors || edition?.authors?.join(', ') || '').slice(0, 300),
    publisher: (record.publisher || edition?.publisher || '').slice(0, 200),
    published_year: record.year ?? edition?.year ?? '',
    language: (record.language || edition?.language || '').slice(0, 20),
    isbn_13: record.isbn13 ?? '',
    isbn_10: record.isbn10 ?? '',
    categories: edition?.categories ?? [],
    source,
    source_id: record.sourceId ?? null
  };

  let cleanMeta;

  try {
    cleanMeta = bookService.cleanMetadata(metadata);
  } catch {
    // Algum dado do catálogo não passou na validação: fica só o que veio do arquivo.
    cleanMeta = bookService.cleanMetadata({ ...metadata, categories: [], language: record.language ?? '', published_year: record.year ?? '' });
  }

  const description = String(edition?.description ?? '').slice(0, 2000);
  const listIds = (record.lists ?? []).map((name) => listIdsByName.get(normText(name))).filter(Boolean);

  return bookService.createBook({
    title: record.title,
    description,
    pagesCount: record.pages ?? edition?.pages ?? null,
    coverFile,
    metadata: cleanMeta,
    listIds,
    readingStatus: record.status,
    isFavorite: record.favorite,
    startedAt: record.startedAt,
    finishedAt: record.finishedAt,
    fillDates: false,
    rating: record.rating,
    review: record.review
  });
}

export const importService = {
  // records: registros novos (já sem duplicados). options:
  //   source: 'goodreads' | 'skoob' | 'import'; enrich: completar pelos catálogos; createLists: criar listas;
  //   existingLists: listas do usuário; onProgress({ done, total, ok, failed, current }); signal: AbortSignal.
  // Devolve { ok, failed: [{ record, message }], cancelled }.
  async run(records, { source = 'import', enrich = true, createLists = true, existingLists = [], onProgress, signal } = {}) {
    const names = createLists ? [...new Set(records.flatMap((r) => r.lists ?? []))] : [];
    const listIdsByName = createLists ? await ensureLists(names, existingLists) : new Map();
    const failed = [];
    let ok = 0;
    let done = 0;
    let next = 0;

    const report = (current) => onProgress?.({ done, total: records.length, ok, failed: failed.length, current });

    async function worker() {
      while (next < records.length && !signal?.aborted) {
        const record = records[next];
        next += 1;
        report(record);

        try {
          await importOne(record, { enrich, listIdsByName, source, signal });
          ok += 1;
        } catch (error) {
          if (error?.name === 'AbortError') break;
          console.error(`Erro ao importar "${record.title}" (linha ${record.line}):`, error);
          failed.push({ record, message: error?.message || 'Erro desconhecido.' });
        }

        done += 1;
        report(null);
      }
    }

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, records.length) }, worker));
    return { ok, failed, cancelled: Boolean(signal?.aborted) };
  }
};
