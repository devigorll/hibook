// App instalável: manifesto, ícones, telas de abertura e lista de arquivos do modo offline.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPrecache, shouldPrecache } from '../scripts/generate-sw-manifest.mjs';
import { SPLASH_DEVICES, splashName } from '../scripts/pwa-images.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = resolve(ROOT, 'public');
const html = readFileSync(resolve(PUBLIC, 'index.html'), 'utf8');

test('manifesto: instalável, com ícones 192 e 512 que existem', () => {
  const manifest = JSON.parse(readFileSync(resolve(PUBLIC, 'site.webmanifest'), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, '/');
  const sizes = manifest.icons.map((icon) => icon.sizes);
  assert.ok(sizes.includes('192x192') && sizes.includes('512x512'));
  assert.ok(manifest.icons.some((icon) => icon.purpose === 'maskable'));
  for (const icon of manifest.icons) {
    assert.ok(existsSync(resolve(PUBLIC, icon.src.slice(1))), `ícone ausente: ${icon.src}`);
  }
});

test('index.html: meta tags do iPhone e uma tela de abertura por aparelho e tema', () => {
  assert.match(html, /name="apple-mobile-web-app-capable" content="yes"/);
  assert.match(html, /name="apple-mobile-web-app-title" content="Hibook"/);
  assert.match(html, /rel="apple-touch-icon"/);
  assert.match(html, /src="\.\/js\/pwa\.js"/);

  for (const device of SPLASH_DEVICES) {
    for (const theme of ['dark', 'light']) {
      const name = splashName(device, theme);
      assert.ok(html.includes(`img/splash/${name}`), `link ausente: ${name}`);
      assert.ok(existsSync(resolve(PUBLIC, 'img/splash', name)), `imagem ausente: ${name}`);
    }
  }
});

test('modo offline: guarda o app, mas não as telas de abertura nem o próprio service worker', () => {
  assert.equal(shouldPrecache('app.js'), true);
  assert.equal(shouldPrecache('css/pwa.css'), true);
  assert.equal(shouldPrecache('fonts/inter-latin-wght.woff2'), true);
  assert.equal(shouldPrecache('sw.js'), false);
  assert.equal(shouldPrecache('sw-precache.js'), false);
  assert.equal(shouldPrecache('img/splash/splash-1179x2556-dark.png'), false);
  assert.equal(shouldPrecache('fonts/OFL-Inter.txt'), false);

  const { version, files } = buildPrecache(PUBLIC);
  assert.match(version, /^[0-9a-f]{12}$/);
  assert.ok(files.includes('/'));
  assert.ok(!files.includes('/index.html'));

  // Todo script e estilo que a página carrega precisa estar na lista.
  const local = [...html.matchAll(/(?:href|src)="\.\/([^"]+\.(?:js|css))"/g)].map((m) => `/${m[1]}`);
  for (const path of local) {
    assert.ok(files.includes(path), `fora do cache offline: ${path}`);
  }
});
