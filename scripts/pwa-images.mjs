#!/usr/bin/env node
// Gera os ícones do app instalável e as telas de abertura do iPhone (public/img/icons e public/img/splash).
// Não faz parte do build: rode só quando mudar a marca. Precisa do Playwright com o Chromium:
//   npx -y playwright@1 install chromium   (uma vez)
//   node scripts/pwa-images.mjs
//
// Depois, se quiser arquivos menores, reduza as cores dos PNGs (ex.: pngquant ou Pillow quantize(64)).
//
// A arte é a mesma do site: o "h" com o livro inclinado (img/favicon.svg) e o wordmark "hibook" na fonte Outfit.

import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = resolve(ROOT, 'public');
const require = createRequire(import.meta.url);

// Telas de iPhone em retrato: largura x altura em pontos e densidade da tela.
export const SPLASH_DEVICES = [
  { w: 440, h: 956, dpr: 3 }, // 16 Pro Max, 17 Pro Max
  { w: 430, h: 932, dpr: 3 }, // 14 Pro Max, 15 Plus/Pro Max, 16 Plus
  { w: 428, h: 926, dpr: 3 }, // 12/13 Pro Max, 14 Plus
  { w: 420, h: 912, dpr: 3 }, // iPhone Air
  { w: 414, h: 896, dpr: 3 }, // XS Max, 11 Pro Max
  { w: 414, h: 896, dpr: 2 }, // XR, 11
  { w: 414, h: 736, dpr: 3 }, // 6/7/8 Plus
  { w: 402, h: 874, dpr: 3 }, // 16 Pro, 17, 17 Pro
  { w: 393, h: 852, dpr: 3 }, // 14 Pro, 15, 15 Pro, 16
  { w: 390, h: 844, dpr: 3 }, // 12, 13, 14, 16e
  { w: 375, h: 812, dpr: 3 }, // X, XS, 11 Pro, 12/13 mini
  { w: 375, h: 667, dpr: 2 }, // 6/7/8, SE (2ª e 3ª geração)
  { w: 320, h: 568, dpr: 2 }  // SE (1ª geração)
];

const THEMES = {
  dark: { bg: '#0e0e10', text: '#f4f4f5', accent: '#7b9be0' },
  light: { bg: '#ffffff', text: '#111113', accent: '#4f6fb8' }
};

const fontUrl = pathToFileURL(resolve(PUBLIC, 'fonts/outfit-latin-wght.woff2')).href;

// Ícone quadrado, sem cantos arredondados (o iPhone e o Android arredondam sozinhos).
// pad = margem extra para ícones "maskable" (o Android recorta em círculo/forma livre).
function iconSvg(pad = 0) {
  const s = 64 + pad * 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${s} ${s}">
  <rect x="${-pad}" y="${-pad}" width="${s}" height="${s}" fill="#F2F2F2"/>
  <path d="M17 12V52M17 37C17 30 21.5 26 27 26S37 30 37 37V52" fill="none" stroke="#111113" stroke-width="8.5"/>
  <rect x="42" y="14" width="8.5" height="38.5" rx="1.4" fill="#5B7BC4" transform="rotate(8 42 52.5)"/>
</svg>`;
}

function splashHtml(theme, w) {
  const t = THEMES[theme];
  const size = Math.round(w * 0.16);
  return `<!DOCTYPE html><html><head><style>
  @font-face { font-family: Outfit; src: url(${fontUrl}) format('woff2'); font-weight: 100 900; }
  html, body { margin: 0; height: 100%; background: ${t.bg}; }
  body { display: flex; align-items: center; justify-content: center; }
  .wm { font: 700 ${size}px/1 Outfit, sans-serif; letter-spacing: -0.035em; color: ${t.text};
        display: inline-flex; align-items: baseline; margin-top: -6%; }
  .b { display: inline-block; width: .2em; height: .74em; margin: 0 .09em 0 .07em; border-radius: .045em;
       background: ${t.accent}; transform: rotate(8deg); transform-origin: 50% 100%; }
  </style></head><body><span class="wm">h<span class="b"></span>book</span></body></html>`;
}

export function splashName(d, theme) {
  return `splash-${d.w * d.dpr}x${d.h * d.dpr}-${theme}.png`;
}

async function main() {
  const { chromium } = require('playwright');
  mkdirSync(resolve(PUBLIC, 'img/icons'), { recursive: true });
  mkdirSync(resolve(PUBLIC, 'img/splash'), { recursive: true });

  const browser = await chromium.launch();

  const icons = [
    { file: 'img/apple-touch-icon.png', size: 180, pad: 0 },
    { file: 'img/icons/icon-192.png', size: 192, pad: 0 },
    { file: 'img/icons/icon-512.png', size: 512, pad: 0 },
    { file: 'img/icons/icon-maskable-512.png', size: 512, pad: 10 }
  ];

  for (const icon of icons) {
    const page = await browser.newPage({ viewport: { width: icon.size, height: icon.size } });
    await page.setContent(`<style>html,body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${iconSvg(icon.pad)}`);
    await page.screenshot({ path: resolve(PUBLIC, icon.file), omitBackground: false });
    await page.close();
  }

  for (const d of SPLASH_DEVICES) {
    for (const theme of Object.keys(THEMES)) {
      const page = await browser.newPage({ viewport: { width: d.w, height: d.h }, deviceScaleFactor: d.dpr });
      await page.setContent(splashHtml(theme, d.w));
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: resolve(PUBLIC, 'img/splash', splashName(d, theme)) });
      await page.close();
    }
  }

  await browser.close();
  console.log('Ícones e telas de abertura gerados.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
