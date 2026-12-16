import { supabase } from '../config/supabase.js';
import { requireUser } from './session.js';
import { translateDbError } from './errors.js';

const BUCKET = 'book-covers';
const MAX_COVER_SIZE = 5 * 1024 * 1024; // 5 MB (igual ao limite do bucket)
const COVER_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp'
};

// ============================================================
// Funções auxiliares
// ============================================================
// Valida a imagem da capa. Retorna o texto do erro ou null se estiver tudo certo.
function validateCover(file) {
  if (!file) {
    return 'Selecione a imagem da capa.';
  }

  if (!COVER_TYPES[file.type]) {
    return 'Formato inválido. Use uma imagem JPG, PNG ou WebP.';
  }

  if (file.size > MAX_COVER_SIZE) {
    return 'A imagem é muito grande. O limite é de 5 MB.';
  }

  return null;
}

// Valida e normaliza título, descrição e páginas. Lança erro se algo estiver inválido.
function validateBookData({ title, description, pagesCount }) {
  const cleanTitle = (title ?? '').trim();

  if (!cleanTitle) {
    throw new Error('Informe o título do livro.');
  }

  if (cleanTitle.length > 200) {
    throw new Error('O título pode ter no máximo 200 caracteres.');
  }

  const cleanDescription = (description ?? '').trim() || null;

  if (cleanDescription && cleanDescription.length > 2000) {
    throw new Error('A descrição pode ter no máximo 2000 caracteres.');
  }

  let totalPages = null;

  if (pagesCount !== null && pagesCount !== undefined && pagesCount !== '') {
    const pageNumber = Number(pagesCount);

    if (!Number.isInteger(pageNumber) || pageNumber <= 0 || pageNumber > 100000) {
      throw new Error('A quantidade de páginas deve ser um número inteiro positivo.');
    }

    totalPages = pageNumber;
  }

  return { cleanTitle, cleanDescription, totalPages };
}

// Traduz erros do Storage para mensagens compreensíveis.
function translateStorageError(error) {
  const msg = (error?.message || '').toLowerCase();

  if (msg.includes('row-level security') || msg.includes('not authorized')) {
    return 'Sem permissão para enviar a imagem. Verifique as políticas do Storage.';
  }
  if (msg.includes('bucket not found')) {
    return 'O bucket "book-covers" não foi encontrado no Supabase.';
  }
  if (msg.includes('mime type') || msg.includes('not supported')) {
    return 'Tipo de arquivo não permitido. Use JPG, PNG ou WebP.';
  }
  if (msg.includes('maximum allowed size') || msg.includes('too large') || msg.includes('payload')) {
    return 'A imagem é muito grande. O limite é de 5 MB.';
  }
  if (msg.includes('failed to fetch') || msg.includes('network')) {
    return 'Sem conexão com o servidor. Verifique sua internet.';
  }

  return error?.message || 'Não foi possível enviar a imagem.';
}

const MIGRATION_HINT = 'Este recurso precisa da migração 20261210000000_hibook_v2.sql aplicada no Supabase.';
const V2_COLUMNS = ['reading_status', 'started_at', 'finished_at', 'is_favorite', 'review'];

// A coluna nova ainda não existe no banco (migração v2 não aplicada).
function isMissingV2Column(error) {
  const text = `${error?.message ?? ''}`.toLowerCase();
  return (error?.code === '42703' || error?.code === 'PGRST204' || text.includes('column')) &&
    V2_COLUMNS.some((column) => text.includes(column));
}

const SPINE_HINT = 'A foto da lombada precisa da migração 20261216000000_spine_image.sql aplicada no Supabase.';

function isMissingSpineColumn(error) {
  const text = `${error?.message ?? ''}`.toLowerCase();
  return (error?.code === '42703' || error?.code === 'PGRST204' || text.includes('column')) && text.includes('spine_');
}

// Erros do banco para as tabelas de livros.
function translateBookError(error) {
  if (isMissingV2Column(error)) {
    return MIGRATION_HINT;
  }

  if (isMissingSpineColumn(error)) {
    return SPINE_HINT;
  }

  return translateDbError(error, {
    rule: 'Algum dado não atende às regras do banco (título, nota ou páginas inválidos).',
    notFound: 'Livro não encontrado ou sem permissão para alterá-lo.'
  });
}

// Envia a capa para user_id/uuid.ext e devolve o caminho e a URL pública.
async function uploadCover(userId, file) {
  const path = `${userId}/${crypto.randomUUID()}.${COVER_TYPES[file.type]}`;

  const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
    contentType: file.type,
    cacheControl: '3600',
    upsert: false
  });

  if (error) {
    throw new Error(translateStorageError(error));
  }

  const url = supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;

  return { path, url };
}

// Remove um arquivo do Storage sem interromper o fluxo se falhar.
async function removeCover(path) {
  try {
    const { error } = await supabase.storage.from(BUCKET).remove([path]);

    if (error) {
      console.error('Não foi possível remover a capa do Storage:', error);
    }
  } catch (error) {
    console.error('Não foi possível remover a capa do Storage:', error);
  }
}

// Remove a foto da lombada somente se nenhum livro ainda a utiliza.
async function removeSpineIfUnused(path) {
  try {
    const { count, error } = await supabase
      .from('books')
      .select('id', { count: 'exact', head: true })
      .eq('spine_path', path);

    if (!error && count === 0) {
      await removeCover(path);
    }
  } catch (error) {
    console.error('Não foi possível verificar o uso da foto da lombada:', error);
  }
}

// Remove a capa somente se nenhum livro ainda a utiliza.
// Na dúvida (erro na consulta), NÃO apaga o arquivo.
async function removeCoverIfUnused(path) {
  try {
    const { count, error } = await supabase
      .from('books')
      .select('id', { count: 'exact', head: true })
      .eq('cover_path', path);

    if (error) {
      console.error('Não foi possível verificar o uso da capa:', error);
      return;
    }

    if (count === 0) {
      await removeCover(path);
    }
  } catch (error) {
    console.error('Não foi possível verificar o uso da capa:', error);
  }
}

// Ajusta os vínculos do livro para que fiquem exatamente iguais a listIds.
async function syncBookLists(bookId, listIds) {
  const { data: currentLinks, error: readError } = await supabase
    .from('book_lists')
    .select('list_id')
    .eq('book_id', bookId);

  if (readError) {
    throw readError;
  }

  const currentSet = new Set((currentLinks ?? []).map((row) => row.list_id));
  const newSet = new Set(listIds);

  const toRemove = [...currentSet].filter((id) => !newSet.has(id));
  const toAdd = [...newSet].filter((id) => !currentSet.has(id));

  if (toRemove.length > 0) {
    const { error } = await supabase
      .from('book_lists')
      .delete()
      .eq('book_id', bookId)
      .in('list_id', toRemove);

    if (error) {
      throw error;
    }
  }

  if (toAdd.length > 0) {
    const { error } = await supabase
      .from('book_lists')
      .insert(toAdd.map((listId) => ({ book_id: bookId, list_id: listId })));

    if (error) {
      throw error;
    }
  }
}

// Atualiza campos de um livro e devolve a linha atualizada.
async function updateFields(bookId, fields) {
  if (!bookId) {
    throw new Error('Livro inválido.');
  }

  const { data, error } = await supabase
    .from('books')
    .update(fields)
    .eq('id', bookId)
    .select()
    .single();

  if (error) {
    throw new Error(translateBookError(error));
  }

  return data;
}

// ============================================================
// Metadados da edição (busca na internet) e duplicidade
// ============================================================
const isIsbn10 = (s) => /^\d{9}[\dX]$/.test(s) && [...s].reduce((sum, c, i) => sum + (c === 'X' ? 10 : Number(c)) * (10 - i), 0) % 11 === 0;
const isIsbn13 = (s) => /^\d{13}$/.test(s) && [...s].reduce((sum, c, i) => sum + Number(c) * (i % 2 ? 3 : 1), 0) % 10 === 0;
const cleanIsbn = (s) => String(s ?? '').replace(/[^0-9Xx]/g, '').toUpperCase();
const normText = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Valida e normaliza os campos extras. Campo vazio vira null (nada é inventado).
function cleanMetadata(raw = {}) {
  const text = (v, max, name) => {
    const t = String(v ?? '').trim();
    if (t.length > max) throw new Error(`${name} pode ter no máximo ${max} caracteres.`);
    return t || null;
  };
  const isbn10 = cleanIsbn(raw.isbn_10) || null;
  const isbn13 = cleanIsbn(raw.isbn_13) || null;
  if (isbn10 && !isIsbn10(isbn10)) throw new Error('ISBN-10 inválido. Confira os dígitos ou deixe o campo vazio.');
  if (isbn13 && !isIsbn13(isbn13)) throw new Error('ISBN-13 inválido. Confira os dígitos ou deixe o campo vazio.');
  let year = null;
  if (String(raw.published_year ?? '').trim() !== '') {
    year = Number(raw.published_year);
    if (!Number.isInteger(year) || year < 1000 || year > 2100) throw new Error('Ano de publicação inválido.');
  }
  const categories = [...new Set((Array.isArray(raw.categories) ? raw.categories : []).map((c) => String(c).trim().slice(0, 60)).filter(Boolean))].slice(0, 10);
  return {
    authors: text(raw.authors, 300, 'O campo autor'),
    publisher: text(raw.publisher, 200, 'A editora'),
    published_year: year,
    language: text(raw.language, 20, 'O idioma'),
    isbn_10: isbn10,
    isbn_13: isbn13,
    categories: categories.length ? categories : null,
    source: ['google', 'openlibrary', 'goodreads', 'skoob', 'import'].includes(raw.source) ? raw.source : null,
    source_id: text(raw.source_id, 100, 'O identificador da fonte')
  };
}

// Procura livros do usuário que parecem ser a mesma edição. Nunca bloqueia: a tela só avisa.
// ISBN igual = mesma edição. Sem ISBN dos dois lados: mesmo título e, quando conhecidos, mesma editora e ano.
async function findDuplicates({ title, isbn_10, isbn_13, publisher, published_year }) {
  try {
    const found = new Map();
    const filters = [isbn_13 && `isbn_13.eq.${isbn_13}`, isbn_10 && `isbn_10.eq.${isbn_10}`].filter(Boolean);
    if (filters.length) {
      const { data, error } = await supabase.from('books').select('id,title,publisher,published_year').or(filters.join(','));
      if (error) throw error;
      (data ?? []).forEach((b) => found.set(b.id, b));
    }
    const cleanTitle = String(title ?? '').trim();
    if (cleanTitle) {
      const { data, error } = await supabase.from('books').select('id,title,publisher,published_year,isbn_10,isbn_13').ilike('title', cleanTitle.replace(/[\\%_]/g, (m) => `\\${m}`));
      if (error) throw error;
      (data ?? []).forEach((b) => {
        const bothHaveIsbn = (b.isbn_10 || b.isbn_13) && (isbn_10 || isbn_13);
        const conflict = (publisher && b.publisher && normText(publisher) !== normText(b.publisher)) || (published_year && b.published_year && Number(published_year) !== b.published_year);
        if (!bothHaveIsbn && !conflict) found.set(b.id, b);
      });
    }
    return [...found.values()];
  } catch (error) {
    console.warn('Verificação de duplicidade indisponível (a migration de metadados foi aplicada?):', error);
    return [];
  }
}

// ============================================================
// Situação de leitura
// ============================================================
export const READING_STATUSES = ['want', 'reading', 'read', 'abandoned'];

function todayIso() {
  const now = new Date();
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function cleanDate(value, name) {
  const text = String(value ?? '').trim();

  if (!text) {
    return null;
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(text))) {
    throw new Error(`${name} inválida.`);
  }

  return text;
}

// ============================================================
// Serviço
// ============================================================
export const bookService = {
  cleanMetadata,
  findDuplicates,
  validateCover,

  // Quantidade de livros em cada lista: Map(listId -> número).
  async getListCounts() {
    const { data, error } = await supabase.from('book_lists').select('list_id');

    if (error) {
      throw error;
    }

    const counts = new Map();
    (data ?? []).forEach((row) => counts.set(row.list_id, (counts.get(row.list_id) ?? 0) + 1));
    return counts;
  },

  // Busca os livros do usuário (mais recentes primeiro).
  // Com listId, traz só os livros daquela lista.
  // Cada livro vem com book_lists: [{ list_id }] (todas as listas dele).
  async getBooks({ listId = null } = {}) {
    let ids = null;

    if (listId) {
      const { data: links, error: linksError } = await supabase
        .from('book_lists')
        .select('book_id')
        .eq('list_id', listId);

      if (linksError) {
        throw linksError;
      }

      ids = (links ?? []).map((link) => link.book_id);

      if (ids.length === 0) {
        return [];
      }
    }

    let query = supabase
      .from('books')
      .select('*, book_lists(list_id)')
      .order('created_at', { ascending: false });

    if (ids) {
      query = query.in('id', ids);
    }

    const { data, error } = await query;

    if (error) {
      throw error;
    }

    return data ?? [];
  },

  // Cadastra um livro em 3 passos: envia a capa, salva o livro e vincula à lista.
  // Se um passo falhar, desfaz os anteriores para não deixar sobras.
  // listIds: várias listas (listId continua aceito por compatibilidade).
  // readingStatus / isFavorite: opcionais; se a migração v2 não foi aplicada, o livro é salvo sem eles.
  // Importação: startedAt/finishedAt (AAAA-MM-DD) trazem as datas do arquivo; fillDates=false não usa "hoje"
  // quando faltam (um livro lido há anos não deve contar como lido hoje). rating (1 a 5) e review também.
  async createBook({ title, description, pagesCount, coverFile, listId = null, listIds = null, metadata = null, readingStatus = null, isFavorite = false, startedAt = null, finishedAt = null, fillDates = true, rating = null, review = null }) {
    const targetLists = [...new Set((listIds ?? (listId ? [listId] : [])).filter(Boolean))];
    const extra = {};

    if (readingStatus) {
      if (!READING_STATUSES.includes(readingStatus)) {
        throw new Error('Situação de leitura inválida.');
      }

      extra.reading_status = readingStatus;
      const today = todayIso();
      if (fillDates && readingStatus === 'reading') extra.started_at = today;
      if (fillDates && readingStatus === 'read') extra.finished_at = today;
    }

    const started = cleanDate(startedAt, 'Data de início');
    const finished = cleanDate(finishedAt, 'Data de término');
    if (started) extra.started_at = started;
    if (finished) extra.finished_at = finished;

    if (extra.started_at && extra.finished_at && extra.finished_at < extra.started_at) {
      delete extra.started_at;
    }

    if (isFavorite) {
      extra.is_favorite = true;
    }

    const cleanReview = String(review ?? '').trim().slice(0, 5000);
    if (cleanReview) {
      extra.review = cleanReview;
    }

    if (rating !== null && (!Number.isInteger(rating) || rating < 0 || rating > 5)) {
      throw new Error('A nota deve ser um número inteiro de 0 a 5.');
    }

    const { cleanTitle, cleanDescription, totalPages } = validateBookData({ title, description, pagesCount });

    const coverError = validateCover(coverFile);

    if (coverError) {
      throw new Error(coverError);
    }

    const user = await requireUser('Faça login para cadastrar um livro.');

    const cover = await uploadCover(user.id, coverFile);

    const baseRow = {
      user_id: user.id,
      title: cleanTitle,
      description: cleanDescription,
      pages_count: totalPages,
      cover_path: cover.path,
      cover_url: cover.url,
      ...(rating !== null ? { rating } : {}),
      ...(metadata ? cleanMetadata(metadata) : {})
    };

    let { data: book, error: bookError } = await supabase
      .from('books')
      .insert({ ...baseRow, ...extra })
      .select()
      .single();

    // Banco sem a migração v2: salva o livro sem situação/favorito em vez de falhar.
    if (bookError && Object.keys(extra).length > 0 && isMissingV2Column(bookError)) {
      console.warn(MIGRATION_HINT);
      ({ data: book, error: bookError } = await supabase.from('books').insert(baseRow).select().single());
    }

    if (bookError) {
      await removeCover(cover.path);
      throw new Error(translateBookError(bookError));
    }

    if (targetLists.length > 0) {
      const { error: linkError } = await supabase
        .from('book_lists')
        .insert(targetLists.map((id) => ({ book_id: book.id, list_id: id })));

      if (linkError) {
        // Desfaz tudo: o livro não pode ficar sem a lista que o usuário escolheu.
        await supabase.from('books').delete().eq('id', book.id);
        await removeCover(cover.path);
        throw new Error(translateBookError(linkError));
      }
    }

    return book;
  },

  // Atualiza os dados do livro, troca a capa (se enviada) e ajusta as listas.
  // metadata (opcional): autor, editora, ano, idioma, ISBN e categorias.
  async updateBook({ book, title, description, pagesCount, coverFile, listIds = [], metadata = null }) {
    const cleanExtra = metadata ? cleanMetadata({ ...metadata, source: book.source, source_id: book.source_id }) : null;

    const { cleanTitle, cleanDescription, totalPages } = validateBookData({ title, description, pagesCount });

    if (coverFile) {
      const coverError = validateCover(coverFile);

      if (coverError) {
        throw new Error(coverError);
      }
    }

    const user = await requireUser('Faça login para editar o livro.');

    // 1) Envia a nova capa (se houver). A antiga só é apagada depois que tudo der certo.
    let newCover = null;

    if (coverFile) {
      newCover = await uploadCover(user.id, coverFile);
    }

    // 2) Atualiza o registro.
    const fields = {
      title: cleanTitle,
      description: cleanDescription,
      pages_count: totalPages,
      ...(cleanExtra ?? {})
    };

    // O banco não aceita página atual maior que o total: se o total diminuiu, ajusta.
    if (totalPages !== null && Number(book.current_page ?? 0) > totalPages) {
      fields.current_page = totalPages;
    }

    if (newCover) {
      fields.cover_path = newCover.path;
      fields.cover_url = newCover.url;
    }

    const { data: updatedBook, error: updateError } = await supabase
      .from('books')
      .update(fields)
      .eq('id', book.id)
      .select()
      .single();

    if (updateError) {
      if (newCover) {
        await removeCover(newCover.path);
      }

      throw new Error(translateBookError(updateError));
    }

    // 3) O registro já aponta para a nova capa: a antiga pode sair do Storage.
    if (newCover && book.cover_path && book.cover_path !== newCover.path) {
      await removeCoverIfUnused(book.cover_path);
    }

    // 4) Ajusta as listas.
    try {
      await syncBookLists(book.id, listIds);
    } catch (error) {
      console.error('Erro ao atualizar as listas do livro:', error);
      throw new Error(
        `Os dados do livro foram salvos, mas não foi possível atualizar as listas: ${translateBookError(error)}`
      );
    }

    return updatedBook;
  },

  // Foto da lombada (opcional, Modo Estante). file = File para enviar/trocar, null para remover.
  // Fica separada do cadastro e da edição: se falhar, o livro continua salvo.
  async setSpine(book, file) {
    if (file) {
      const error = validateCover(file);

      if (error) {
        throw new Error(error.replace('da capa', 'da lombada'));
      }
    }

    if (!file && !book.spine_path) {
      return book;
    }

    const user = await requireUser('Faça login para alterar o livro.');
    const upload = file ? await uploadCover(user.id, file) : null;

    let updated;

    try {
      updated = await updateFields(book.id, {
        spine_path: upload?.path ?? null,
        spine_url: upload?.url ?? null
      });
    } catch (error) {
      if (upload) await removeCover(upload.path);
      throw error;
    }

    if (book.spine_path && book.spine_path !== upload?.path) {
      await removeSpineIfUnused(book.spine_path);
    }

    return updated;
  },

  // Situação de leitura: 'want' | 'reading' | 'read' | 'abandoned' | null (automática).
  // As datas são opcionais (texto AAAA-MM-DD ou vazio). Ao marcar Lendo/Lido sem data, usa hoje.
  async setReadingState(book, { status, startedAt, finishedAt }) {
    if (status !== null && !READING_STATUSES.includes(status)) {
      throw new Error('Situação de leitura inválida.');
    }

    const started = cleanDate(startedAt, 'Data de início');
    const finished = cleanDate(finishedAt, 'Data de término');

    if (started && finished && finished < started) {
      throw new Error('A data de término não pode ser anterior à de início.');
    }

    const fields = { reading_status: status, started_at: started, finished_at: finished };

    if (status === 'reading' && !fields.started_at) fields.started_at = todayIso();
    if (status === 'read' && !fields.finished_at) fields.finished_at = todayIso();

    return updateFields(book.id, fields);
  },

  async setFavorite(bookId, isFavorite) {
    return updateFields(bookId, { is_favorite: Boolean(isFavorite) });
  },

  // Resenha pessoal (texto livre, até 5000 caracteres). Vazio remove.
  async setReview(bookId, text) {
    const clean = String(text ?? '').trim();

    if (clean.length > 5000) {
      throw new Error('A resenha pode ter no máximo 5000 caracteres.');
    }

    return updateFields(bookId, { review: clean || null });
  },

  // Avaliação de 0 a 5 (null = remove a avaliação).
  async setRating(bookId, rating) {
    if (rating !== null && (!Number.isInteger(rating) || rating < 0 || rating > 5)) {
      throw new Error('A nota deve ser um número inteiro de 0 a 5.');
    }

    return updateFields(bookId, { rating });
  },

  // Página em que o usuário parou (0 = ainda não começou).
  async setCurrentPage(book, page) {
    const rawText = String(page ?? '').trim();
    const pageNumber = Number(rawText);

    if (rawText === '' || !Number.isInteger(pageNumber) || pageNumber < 0) {
      throw new Error('Informe um número de página válido (0 ou maior).');
    }

    if (book.pages_count && pageNumber > book.pages_count) {
      throw new Error(`A página atual não pode ser maior que o total de páginas (${book.pages_count}).`);
    }

    return updateFields(book.id, { current_page: pageNumber });
  },

  // Exclui o livro e sua capa (se nenhum outro livro usar o mesmo arquivo).
  async deleteBook(book) {
    let result = await supabase.from('books').delete().eq('id', book.id).select('id');

    // 23503 = ainda existem vínculos em book_lists: remove os vínculos e tenta de novo.
    if (result.error?.code === '23503') {
      const { error: linksError } = await supabase.from('book_lists').delete().eq('book_id', book.id);

      if (linksError) {
        throw new Error(translateBookError(linksError));
      }

      result = await supabase.from('books').delete().eq('id', book.id).select('id');
    }

    if (result.error) {
      throw new Error(translateBookError(result.error));
    }

    if (!result.data || result.data.length === 0) {
      throw new Error('Livro não encontrado ou sem permissão para excluí-lo.');
    }

    if (book.cover_path) {
      await removeCoverIfUnused(book.cover_path);
    }

    if (book.spine_path) {
      await removeSpineIfUnused(book.spine_path);
    }
  }
};