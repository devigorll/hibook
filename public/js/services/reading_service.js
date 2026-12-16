// Meta anual e sessões de leitura (tabelas reading_goals e reading_sessions).
// Precisa da migração 20261217000000_reading_goals_sessions.sql. Sem ela, as leituras
// devolvem "unavailable" e a tela continua funcionando só com os dados dos livros.

import { supabase } from '../config/supabase.js';
import { requireUser } from './session.js';
import { translateDbError } from './errors.js';

export const READING_MIGRATION = '20261217000000_reading_goals_sessions.sql';
const HINT = `Metas e sessões de leitura precisam da migração ${READING_MIGRATION} aplicada no Supabase.`;

function isMissingTable(error) {
  const text = `${error?.message ?? ''}`.toLowerCase();
  return error?.code === '42P01' || error?.code === 'PGRST205' ||
    ((text.includes('reading_goals') || text.includes('reading_sessions')) &&
      (text.includes('schema cache') || text.includes('does not exist')));
}

function translate(error) {
  if (isMissingTable(error)) return HINT;
  return translateDbError(error, {
    rule: 'Algum dado da leitura não atende às regras (páginas, minutos ou meta inválidos).'
  });
}

function fail(error) {
  const wrapped = new Error(translate(error));
  wrapped.missingMigration = isMissingTable(error);
  return wrapped;
}

function todayIso() {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

const toInt = (value) => (value === null || value === undefined || value === '' ? null : Number(value));

export const readingService = {
  HINT,
  isMissingTable,

  // Tudo o que a tela de estatísticas precisa de uma vez.
  // { available, goals: Map(ano -> meta), sessions: [...] }
  async load() {
    const [goals, sessions] = await Promise.all([
      supabase.from('reading_goals').select('year, target_books'),
      supabase
        .from('reading_sessions')
        .select('id, book_id, read_on, pages, minutes, start_page, end_page, created_at')
        .order('read_on', { ascending: false })
        .order('created_at', { ascending: false })
    ]);

    const error = goals.error || sessions.error;

    if (error) {
      if (isMissingTable(error)) {
        return { available: false, goals: new Map(), sessions: [] };
      }
      throw fail(error);
    }

    return {
      available: true,
      goals: new Map((goals.data ?? []).map((row) => [row.year, row.target_books])),
      sessions: sessions.data ?? []
    };
  },

  async setGoal(year, target) {
    const value = Number(target);

    if (!Number.isInteger(value) || value < 1 || value > 1000) {
      throw new Error('A meta deve ser um número inteiro de 1 a 1000 livros.');
    }

    const user = await requireUser('Faça login para definir sua meta.');
    const { data, error } = await supabase
      .from('reading_goals')
      .upsert({ user_id: user.id, year, target_books: value, updated_at: new Date().toISOString() }, { onConflict: 'user_id,year' })
      .select('year, target_books')
      .single();

    if (error) throw fail(error);
    return data;
  },

  async removeGoal(year) {
    const { error } = await supabase.from('reading_goals').delete().eq('year', year);
    if (error) throw fail(error);
  },

  // Registra uma sessão. pages = páginas lidas; minutes opcional; readOn = AAAA-MM-DD (padrão hoje).
  async logSession({ bookId, pages = 0, minutes = null, startPage = null, endPage = null, readOn = null }) {
    const pageCount = Number(pages) || 0;
    const minuteCount = toInt(minutes);

    if (!bookId) throw new Error('Escolha o livro.');
    if (!Number.isInteger(pageCount) || pageCount < 0 || pageCount > 5000) {
      throw new Error('Informe as páginas lidas (de 0 a 5000).');
    }
    if (minuteCount !== null && (!Number.isInteger(minuteCount) || minuteCount < 1 || minuteCount > 1440)) {
      throw new Error('Os minutos devem ser um número de 1 a 1440.');
    }
    if (pageCount === 0 && minuteCount === null) {
      throw new Error('Informe as páginas lidas ou o tempo de leitura.');
    }

    const day = readOn || todayIso();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > todayIso()) {
      throw new Error('Data inválida: escolha hoje ou um dia anterior.');
    }

    const user = await requireUser('Faça login para registrar a leitura.');
    const { data, error } = await supabase
      .from('reading_sessions')
      .insert({
        user_id: user.id,
        book_id: bookId,
        read_on: day,
        pages: pageCount,
        minutes: minuteCount,
        start_page: toInt(startPage),
        end_page: toInt(endPage)
      })
      .select('id, book_id, read_on, pages, minutes, start_page, end_page, created_at')
      .single();

    if (error) throw fail(error);
    return data;
  },

  // Chamado quando a página atual de um livro muda: se avançou, vira uma sessão de hoje.
  // Nunca lança erro (o progresso já foi salvo; a sessão é um extra).
  async logProgress(bookId, previousPage, newPage) {
    const from = Math.max(Number(previousPage) || 0, 0);
    const to = Math.max(Number(newPage) || 0, 0);

    if (!bookId || to <= from) return null;

    try {
      return await this.logSession({ bookId, pages: Math.min(to - from, 5000), startPage: from, endPage: to });
    } catch (error) {
      if (!error?.missingMigration) console.warn('Sessão de leitura não registrada:', error);
      return null;
    }
  },

  async deleteSession(id) {
    const { error } = await supabase.from('reading_sessions').delete().eq('id', id);
    if (error) throw fail(error);
  }
};
