// Capa tipográfica gerada para livros sem imagem.
// - createCoverElement: versão em HTML/CSS (usada quando a imagem não abre).
// - renderCoverFile: desenha a mesma capa num <canvas> e devolve um File PNG,
//   enviado ao Storage pelo fluxo normal (o banco não precisa mudar).

import { coverHue } from './book_meta.js';

export function createCoverElement({ title, authors }) {
  const cover = document.createElement('span');
  cover.className = 'cover-art';
  cover.style.setProperty('--hue', String(coverHue(title)));

  const titleEl = document.createElement('span');
  titleEl.className = 'cover-art-title';
  titleEl.textContent = title || 'Sem título';

  const authorEl = document.createElement('span');
  authorEl.className = 'cover-art-author';
  authorEl.textContent = authors || '';

  cover.append(titleEl, authorEl);
  return cover;
}

// Quebra o texto em linhas que caibam na largura.
function wrapLines(ctx, text, maxWidth, maxLines) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';

  for (const word of words) {
    const test = line ? `${line} ${word}` : word;

    if (ctx.measureText(test).width <= maxWidth || !line) {
      line = test;
    } else {
      lines.push(line);
      line = word;
    }
  }

  if (line) {
    lines.push(line);
  }

  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = `${kept[maxLines - 1].replace(/\s+\S*$/, '')}…`;
    return kept;
  }

  return lines;
}

export async function renderCoverFile({ title, authors }) {
  const width = 600;
  const height = 900;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  const hue = coverHue(title);

  try {
    await document.fonts?.load('700 64px Outfit');
  } catch {
    // sem a fonte, o canvas usa a fonte padrão do sistema
  }

  const gradient = ctx.createLinearGradient(0, 0, width * 0.4, height);
  gradient.addColorStop(0, `hsl(${hue} 28% 30%)`);
  gradient.addColorStop(1, `hsl(${hue} 30% 12%)`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  // Lombada sutil à esquerda
  ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.fillRect(0, 0, 22, height);

  ctx.fillStyle = '#f4f4f5';
  ctx.font = '700 64px Outfit, Inter, sans-serif';
  ctx.textBaseline = 'top';

  const titleLines = wrapLines(ctx, title || 'Sem título', width - 120, 6);
  titleLines.forEach((line, index) => ctx.fillText(line, 64, 84 + index * 74));

  if (authors) {
    ctx.fillStyle = 'rgba(244, 244, 245, 0.72)';
    ctx.font = '500 30px Inter, sans-serif';
    ctx.textBaseline = 'alphabetic';
    wrapLines(ctx, authors, width - 120, 2).forEach((line, index, all) =>
      ctx.fillText(line, 64, height - 72 - (all.length - 1 - index) * 40)
    );
  }

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));

  if (!blob) {
    throw new Error('Não foi possível gerar a capa.');
  }

  return new File([blob], 'capa-gerada.png', { type: 'image/png' });
}
