#!/usr/bin/env node
// Gera public/sw-precache.js: a lista de arquivos que o service worker (public/sw.js) guarda
// na instalação, para o app abrir sem internet já na primeira vez, e a versão (hash do conteúdo).
//
// Roda em "npm run build", depois do env.js. Quando qualquer arquivo muda, a versão muda,
// o navegador percebe que há um service worker novo e troca o cache antigo pelo novo.

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = resolve(ROOT, 'public');
const OUTPUT = resolve(PUBLIC, 'sw-precache.js');

const EXTENSIONS = new Set(['.html', '.js', '.css', '.woff2', '.svg', '.png', '.webmanifest']);

// Fora do cache inicial: o próprio service worker, as telas de abertura (o iPhone só usa uma,
// na hora de instalar) e arquivos que não são do app.
export function shouldPrecache(path) {
  if (path === 'sw.js' || path === 'sw-precache.js') return false;
  if (path.startsWith('img/splash/')) return false;
  const dot = path.lastIndexOf('.');
  return dot !== -1 && EXTENSIONS.has(path.slice(dot));
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = resolve(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

export function buildPrecache(publicDir = PUBLIC) {
  const hash = createHash('sha256');
  const files = [];

  for (const full of walk(publicDir).sort()) {
    const path = relative(publicDir, full).split(sep).join('/');
    if (!shouldPrecache(path)) continue;
    hash.update(path).update(readFileSync(full));
    // index.html é servido em "/" (a página inicial do app instalado).
    files.push(path === 'index.html' ? '/' : `/${path}`);
  }

  return { version: hash.digest('hex').slice(0, 12), files };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const precache = buildPrecache();
  writeFileSync(
    OUTPUT,
    `// Gerado por scripts/generate-sw-manifest.mjs (npm run build). Não edite.\nself.HIBOOK_PRECACHE = ${JSON.stringify(precache, null, 2)};\n`
  );
  console.log(`sw-precache.js: ${precache.files.length} arquivos, versão ${precache.version}.`);
}
