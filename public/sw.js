// Service worker do Hibook: deixa o app abrir e mostrar a estante mesmo sem internet.
//
// Estratégias:
//  - Arquivos do próprio site (HTML, JS, CSS, fontes, ícones): rede primeiro, cópia salva se a rede falhar.
//    Assim, com internet, você sempre recebe a versão mais nova; sem internet, a última que abriu.
//  - Bibliotecas de CDN (Supabase e ícones): usa a cópia salva e atualiza em segundo plano.
//  - Dados do Supabase (só leituras, GET em /rest/v1): rede primeiro; sem internet, a última resposta salva.
//    Esse cache é apagado ao sair da conta (js/pwa.js), para não sobrar nada de um usuário para o outro.
//  - Capas (Storage público do Supabase e /api/cover): cópia salva primeiro, atualiza em segundo plano.
//  - Login (/auth/v1), gravações (POST/PATCH/DELETE) e as demais rotas /api: nunca passam pelo cache.

/* global HIBOOK_PRECACHE */
try {
  // Gerado por "npm run build" (scripts/generate-sw-manifest.mjs): lista de arquivos e versão.
  importScripts('/sw-precache.js');
} catch {
  // Sem o arquivo (ex.: rodando sem build): guarda pelo menos o essencial.
}

const PRECACHE = self.HIBOOK_PRECACHE || { version: 'dev', files: ['/', '/app.js', '/site.webmanifest'] };

const SHELL_CACHE = `hibook-shell-${PRECACHE.version}`;
const CDN_CACHE = 'hibook-cdn-v1';
const DATA_CACHE = 'hibook-data-v1';
const IMAGE_CACHE = 'hibook-images-v1';
const KEEP = [SHELL_CACHE, CDN_CACHE, DATA_CACHE, IMAGE_CACHE];

const CDN_HOSTS = ['cdn.jsdelivr.net', 'unpkg.com'];
const MAX_IMAGES = 400;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL_CACHE);
    // Um arquivo que falhar não impede a instalação (ele entra no cache na próxima visita).
    await Promise.allSettled(PRECACHE.files.map((url) => cache.add(new Request(url, { cache: 'reload' }))));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter((name) => name.startsWith('hibook-') && !KEEP.includes(name)).map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'hibook:clear-data') {
    event.waitUntil(caches.delete(DATA_CACHE));
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    if (request.mode === 'navigate') {
      event.respondWith(networkFirst(request, SHELL_CACHE, { timeoutMs: 4000, fallbackUrl: '/' }));
      return;
    }

    if (url.pathname === '/api/cover') {
      event.respondWith(staleWhileRevalidate(request, IMAGE_CACHE, { limit: MAX_IMAGES }));
      return;
    }

    // Busca de livros e resenhas dependem da internet: não guardamos.
    if (url.pathname.startsWith('/api/')) return;

    event.respondWith(networkFirst(request, SHELL_CACHE, { timeoutMs: 4000 }));
    return;
  }

  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(staleWhileRevalidate(request, CDN_CACHE));
    return;
  }

  if (url.hostname.endsWith('.supabase.co')) {
    if (url.pathname.startsWith('/storage/v1/object/public/')) {
      event.respondWith(staleWhileRevalidate(request, IMAGE_CACHE, { limit: MAX_IMAGES }));
      return;
    }

    if (url.pathname.startsWith('/rest/v1/')) {
      event.respondWith(networkFirst(request, DATA_CACHE, { timeoutMs: 6000 }));
    }
    // /auth/v1 e o restante seguem direto para a rede.
  }
});

// Guarda só respostas válidas: 200 do servidor ou "opaca" de CDN (script sem CORS).
function isCacheable(response) {
  return response && (response.ok || response.type === 'opaque');
}

async function put(cacheName, request, response, limit) {
  const cache = await caches.open(cacheName);
  await cache.put(request, response);

  if (limit) {
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - limit)).map((key) => cache.delete(key)));
  }
}

// Rede primeiro. Se a rede falhar (ou demorar mais que timeoutMs e houver cópia), usa a cópia salva.
async function networkFirst(request, cacheName, { timeoutMs, fallbackUrl } = {}) {
  const network = fetch(request).then((response) => {
    if (isCacheable(response)) {
      const copy = response.clone();
      put(cacheName, request, copy).catch(() => {});
    }
    return response;
  });

  const cached = () => caches.match(request, { cacheName, ignoreVary: true })
    .then((hit) => hit || (fallbackUrl ? caches.match(fallbackUrl, { cacheName }) : undefined));

  let timer;
  const slow = new Promise((resolve) => {
    timer = setTimeout(async () => resolve(await cached()), timeoutMs);
  });

  try {
    const winner = await Promise.race([network.catch(() => null), slow]);
    if (winner) return winner;
    // Tempo esgotado sem cópia salva: espera a rede mesmo.
    return await network;
  } catch (error) {
    const hit = await cached();
    if (hit) return hit;
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

// Cópia salva primeiro; busca a versão nova em segundo plano para a próxima vez.
async function staleWhileRevalidate(request, cacheName, { limit } = {}) {
  const hit = await caches.match(request, { cacheName, ignoreVary: true });

  const refresh = fetch(request).then((response) => {
    if (isCacheable(response)) {
      put(cacheName, request, response.clone(), limit).catch(() => {});
    }
    return response;
  });

  if (hit) {
    refresh.catch(() => {});
    return hit;
  }

  return refresh;
}
