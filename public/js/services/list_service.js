import { supabase } from '../config/supabase.js';
import { requireUser } from './session.js';
import { translateDbError } from './errors.js';

function toError(error) {
  return new Error(
    translateDbError(error, {
      duplicate: 'Você já tem uma lista com esse nome.',
      notFound: 'Lista não encontrada ou sem permissão.'
    })
  );
}

function cleanName(name) {
  const clean = name.trim();

  if (!clean) {
    throw new Error('Informe o nome da lista.');
  }

  return clean;
}

// Coluna "position" ainda não existe (migração 20261210000000_hibook_v2.sql não aplicada).
function isMissingColumn(error) {
  const text = `${error?.message ?? ''} ${error?.details ?? ''}`.toLowerCase();
  return error?.code === '42703' || error?.code === 'PGRST204' || (text.includes('position') && text.includes('does not exist'));
}

export const listService = {
  // true quando o banco tem a coluna lists.position (a ordem pode ser salva).
  supportsReorder: false,

  // Listas na ordem escolhida pelo usuário (position); sem a coluna, por data de criação.
  async getLists() {
    const user = await requireUser('Faça login para visualizar suas listas.');

    let { data, error } = await supabase
      .from('lists')
      .select('*')
      .eq('user_id', user.id)
      .order('position', { ascending: true, nullsFirst: false })
      .order('created_at', { ascending: true });

    if (error && isMissingColumn(error)) {
      ({ data, error } = await supabase
        .from('lists')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: true }));

      this.supportsReorder = false;
    } else if (!error) {
      this.supportsReorder = true;
    }

    if (error) {
      throw toError(error);
    }

    return data ?? [];
  },

  // Grava a nova ordem (ids na ordem desejada). Só muda a ordem de exibição.
  async reorderLists(orderedIds) {
    await requireUser('Faça login para reorganizar as listas.');

    if (!this.supportsReorder) {
      throw new Error('Para salvar a ordem das listas, aplique a migração 20261210000000_hibook_v2.sql no Supabase.');
    }

    const { error } = await supabase.rpc('reorder_lists', { list_ids: orderedIds });

    if (error) {
      throw toError(error);
    }
  },

  // nextPosition: posição no fim da lista (quando a ordem é suportada).
  async createList(name, nextPosition = null) {
    const listName = cleanName(name);
    const user = await requireUser('Faça login para criar uma lista.');
    const row = { name: listName, user_id: user.id };

    if (this.supportsReorder && Number.isInteger(nextPosition)) {
      row.position = nextPosition;
    }

    const { data, error } = await supabase
      .from('lists')
      .insert(row)
      .select()
      .single();

    if (error) {
      throw toError(error);
    }

    return data;
  },

  async renameList(listId, newName) {
    const listName = cleanName(newName);
    await requireUser('Faça login para renomear a lista.');

    const { data, error } = await supabase
      .from('lists')
      .update({ name: listName })
      .eq('id', listId)
      .select()
      .single();

    if (error) {
      throw toError(error);
    }

    return data;
  },

  // Exclui só a lista: os livros continuam existindo (o vínculo some por CASCADE).
  async deleteList(listId) {
    await requireUser('Faça login para excluir a lista.');

    const { data, error } = await supabase.from('lists').delete().eq('id', listId).select('id');

    if (error) {
      throw toError(error);
    }

    if (!data || data.length === 0) {
      throw new Error('Lista não encontrada ou sem permissão para excluí-la.');
    }
  }
};
