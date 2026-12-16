import { supabase } from '../config/supabase.js';
import { translateDbError } from './errors.js';

// Erro de rede (sem internet ou servidor fora do ar), e não "sessão inválida".
export function isNetworkError(error) {
  const text = `${error?.name ?? ''} ${error?.message ?? ''}`.toLowerCase();
  return error?.name === 'AuthRetryableFetchError' || error?.status === 0 || text.includes('failed to fetch') ||
    text.includes('network') || text.includes('load failed');
}

// Usuário da última sessão salva neste aparelho (sem consultar o servidor).
// Serve para o app abrir sem internet: o Supabase só apaga essa sessão quando o servidor
// diz que ela não vale mais (ou ao sair da conta), nunca por falta de conexão.
export function getStoredUser() {
  try {
    const key = supabase.auth.storageKey;
    const raw = key ? window.localStorage.getItem(key) : null;
    const stored = raw ? JSON.parse(raw) : null;
    const user = stored?.user ?? stored?.currentSession?.user ?? null;
    return user?.id ? user : null;
  } catch {
    return null;
  }
}

// Retorna o usuário logado ou lança um erro com a mensagem informada.
// Sem internet, usa a sessão salva no aparelho (as leituras vêm do cache do app).
export async function requireUser(messageWhenLoggedOut) {
  const {
    data: { user },
    error
  } = await supabase.auth.getUser();

  if (error) {
    const offlineUser = isNetworkError(error) ? getStoredUser() : null;

    if (offlineUser) {
      return offlineUser;
    }

    throw new Error(translateDbError(error));
  }

  if (!user) {
    throw new Error(messageWhenLoggedOut);
  }

  return user;
}
