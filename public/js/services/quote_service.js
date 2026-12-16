import { supabase } from '../config/supabase.js';
import { requireUser } from './session.js';
import { translateDbError } from './errors.js';

// Citações favoritas: trechos de um livro, com página opcional.
// Limites iguais aos do banco (supabase/migrations/20261216100000_book_quotes.sql).
export const MAX_QUOTE = 2000;

function translateQuoteError(error) {
  return translateDbError(error, {
    rule: 'A citação não atende às regras (texto vazio, longo demais ou página inválida).',
    permission: 'Sem permissão para alterar citações. Verifique as políticas (RLS) do banco.',
    missingTable: 'A tabela de citações ainda não existe. Execute o SQL da migração book_quotes no Supabase.',
    notFound: 'Citação não encontrada ou sem permissão para alterá-la.'
  });
}

// Valida e normaliza uma citação para o livro informado.
// Lança um Error com a mensagem para o usuário se algo estiver inválido.
export function validateQuote(book, { content, page }) {
  const cleanContent = (content ?? '').trim();

  if (!cleanContent) {
    throw new Error('Escreva o trecho que você quer guardar.');
  }

  if (cleanContent.length > MAX_QUOTE) {
    throw new Error(`A citação pode ter no máximo ${MAX_QUOTE} caracteres.`);
  }

  const pageText = String(page ?? '').trim();
  let pageNumber = null;

  if (pageText !== '') {
    pageNumber = Number(pageText);

    if (!Number.isInteger(pageNumber) || pageNumber <= 0) {
      throw new Error('Informe um número de página válido (maior que zero) ou deixe em branco.');
    }

    if (book?.pages_count && pageNumber > book.pages_count) {
      throw new Error(`Este livro tem ${book.pages_count} páginas. Informe uma página de 1 a ${book.pages_count}.`);
    }
  }

  return { content: cleanContent, page: pageNumber };
}

export const quoteService = {
  // Citações de UM livro.
  async getQuotes(bookId) {
    const { data, error } = await supabase
      .from('book_quotes')
      .select('*')
      .eq('book_id', bookId)
      .order('page', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true });

    if (error) throw new Error(translateQuoteError(error));
    return data ?? [];
  },

  // Todas as citações da conta, mais recentes primeiro, com o livro de cada uma.
  async getAllQuotes() {
    const { data, error } = await supabase
      .from('book_quotes')
      .select('*, book:books(id, title, authors, cover_url)')
      .order('created_at', { ascending: false });

    if (error) throw new Error(translateQuoteError(error));
    return data ?? [];
  },

  // quoteData: { content, page }
  async createQuote(book, quoteData) {
    const clean = validateQuote(book, quoteData);
    const user = await requireUser('Faça login para salvar citações.');

    const { data, error } = await supabase
      .from('book_quotes')
      .insert({ book_id: book.id, user_id: user.id, ...clean })
      .select()
      .single();

    if (error) throw new Error(translateQuoteError(error));
    return data;
  },

  async updateQuote(book, quote, quoteData) {
    const clean = validateQuote(book, quoteData);

    const { data, error } = await supabase
      .from('book_quotes')
      .update(clean)
      .eq('id', quote.id)
      .select()
      .single();

    if (error) throw new Error(translateQuoteError(error));
    return data;
  },

  async deleteQuote(quoteId) {
    const { data, error } = await supabase.from('book_quotes').delete().eq('id', quoteId).select('id');

    if (error) throw new Error(translateQuoteError(error));

    if (!data || data.length === 0) {
      throw new Error('Citação não encontrada ou sem permissão para excluí-la.');
    }
  }
};
