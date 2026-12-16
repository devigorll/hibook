// App instalável (PWA): registra o service worker, avisa quando está sem internet
// e apaga os dados guardados para uso offline quando a pessoa sai da conta.

const DATA_CACHE = 'hibook-data-v1';

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;

  // Só em HTTPS (ou localhost): em outros endereços o navegador recusa.
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((error) => {
      console.warn('Hibook: não foi possível ativar o modo offline.', error);
    });
  });
}

// Faixa discreta no topo enquanto não houver conexão.
function setupOfflineBanner() {
  const banner = document.createElement('div');
  banner.className = 'offline-banner';
  banner.setAttribute('role', 'status');
  banner.hidden = true;
  banner.textContent = 'Sem internet: mostrando sua estante salva. Para alterar algo, conecte-se.';
  document.body.append(banner);

  const update = () => {
    const offline = navigator.onLine === false;
    banner.hidden = !offline;
    document.body.classList.toggle('is-offline', offline);
  };

  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  update();
}

async function clearOfflineData() {
  try {
    if ('caches' in window) {
      await caches.delete(DATA_CACHE);
    }
    navigator.serviceWorker?.controller?.postMessage({ type: 'hibook:clear-data' });
  } catch {
    // sem cache disponível: nada a apagar
  }
}

// Ao sair da conta (ou trocar de usuário no mesmo aparelho), os livros salvos para uso offline são apagados.
async function watchSignOut() {
  try {
    const { supabase } = await import('./config/supabase.js');
    const OWNER_KEY = 'hibook-offline-owner';

    supabase.auth.onAuthStateChange((authEvent, session) => {
      if (authEvent === 'SIGNED_OUT') {
        localStorage.removeItem(OWNER_KEY);
        clearOfflineData();
        return;
      }

      const userId = session?.user?.id;

      if (userId) {
        const owner = localStorage.getItem(OWNER_KEY);

        if (owner && owner !== userId) {
          clearOfflineData();
        }

        localStorage.setItem(OWNER_KEY, userId);
      }
    });
  } catch {
    // Supabase indisponível: o app já mostra a mensagem de erro.
  }
}

registerServiceWorker();

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', setupOfflineBanner);
} else {
  setupOfflineBanner();
}

watchSignOut();
