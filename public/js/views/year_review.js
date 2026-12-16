// Retrospectiva do ano ("seu ano em livros"): uma imagem desenhada no navegador (canvas),
// no formato stories ou post, para baixar ou enviar pelo menu do aparelho.
// Não cria link público e não grava nada no banco. Carregado só quando o usuário abre a retrospectiva.

import { createDialog } from './modal_view.js';
import { coverHue, authorsText } from './book_meta.js';
import { MONTHS_SHORT, MONTHS_LONG } from './reading_stats.js';
import { showToast } from './toast_view.js';

const FORMATS = {
  tall: { label: 'Stories', width: 1080, height: 1920 },
  post: { label: 'Post', width: 1080, height: 1350 }
};

const number = new Intl.NumberFormat('pt-BR');
const fmt = (n) => number.format(Math.round(n));
const css = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function icon(name) {
  const i = document.createElement('i');
  i.setAttribute('data-lucide', name);
  i.setAttribute('aria-hidden', 'true');
  return i;
}

function theme() {
  const light = document.documentElement.dataset.theme === 'light';
  return {
    light,
    bg: css('--bg-primary', light ? '#ffffff' : '#0e0e10'),
    card: light ? '#f4f4f5' : '#17171a',
    line: light ? '#e6e6e9' : '#26262b',
    text: css('--text-strong', light ? '#0e0e10' : '#f4f4f5'),
    soft: css('--text-secondary', light ? '#52525b' : '#a1a1a9'),
    muted: css('--text-muted', light ? '#6b6b73' : '#7d7d86'),
    accent: css('--accent', '#7b9be0'),
    star: css('--star-color', '#e4c06e'),
    display: css('--font-display', 'system-ui, sans-serif'),
    body: css('--font-body', 'system-ui, sans-serif')
  };
}

function loadImage(url) {
  return new Promise((resolve) => {
    if (!url) return resolve(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    const timer = setTimeout(() => resolve(null), 8000);
    img.onload = () => { clearTimeout(timer); resolve(img); };
    img.onerror = () => { clearTimeout(timer); resolve(null); };
    img.src = url;
  });
}

function fitText(ctx, text, max) {
  const value = String(text ?? '');
  if (ctx.measureText(value).width <= max) return value;
  let low = 0;
  let high = value.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ctx.measureText(`${value.slice(0, mid).trimEnd()}…`).width <= max) low = mid;
    else high = mid - 1;
  }
  return low > 0 ? `${value.slice(0, low).trimEnd()}…` : '';
}

// Quebra em até "lines" linhas.
function wrapText(ctx, text, max, lines = 2) {
  const words = String(text ?? '').split(/\s+/).filter(Boolean);
  const out = [];
  let line = '';
  words.forEach((word) => {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width <= max || !line) line = test;
    else {
      out.push(line);
      line = word;
    }
  });
  if (line) out.push(line);
  if (out.length > lines) {
    const rest = out.slice(lines - 1).join(' ');
    return [...out.slice(0, lines - 1), fitText(ctx, rest, max)];
  }
  return out;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

function star(ctx, cx, cy, r, fill) {
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const radius = i % 2 ? r * 0.45 : r;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    ctx.lineTo(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

// Capa (imagem ou capa gerada com o título), com sombra e cantos arredondados.
function drawCover(ctx, t, book, image, x, y, w, h) {
  ctx.save();
  ctx.shadowColor = t.light ? 'rgba(14,14,16,0.22)' : 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = w * 0.18;
  ctx.shadowOffsetY = w * 0.06;
  roundRect(ctx, x, y, w, h, Math.max(4, w * 0.05));
  ctx.fillStyle = t.card;
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRect(ctx, x, y, w, h, Math.max(4, w * 0.05));
  ctx.clip();
  if (image) {
    const scale = Math.max(w / image.naturalWidth, h / image.naturalHeight);
    const iw = image.naturalWidth * scale;
    const ih = image.naturalHeight * scale;
    ctx.drawImage(image, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
  } else {
    const hue = coverHue(book.title);
    const grad = ctx.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, `hsl(${hue} 42% ${t.light ? 62 : 38}%)`);
    grad.addColorStop(1, `hsl(${hue} 46% ${t.light ? 48 : 26}%)`);
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.font = `600 ${Math.round(w * 0.12)}px ${t.display}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    wrapText(ctx, book.title, w * 0.8, 4).forEach((line, i) => ctx.fillText(line, x + w * 0.1, y + h * 0.12 + i * w * 0.15));
  }
  ctx.restore();
}

async function renderImage(summary, formatKey) {
  const f = FORMATS[formatKey];
  const t = theme();
  const tall = formatKey === 'tall';

  if (document.fonts?.load) {
    await Promise.all([
      document.fonts.load(`700 120px ${t.display}`),
      document.fonts.load(`500 32px ${t.body}`)
    ]).catch(() => {});
  }

  const coverCount = tall ? 10 : 6;
  const shown = summary.books.slice(0, coverCount);
  const bestBook = summary.best ?? summary.books[0] ?? null;
  const images = new Map();
  await Promise.all(
    [...new Set([...shown, bestBook].filter(Boolean))].map(async (book) => images.set(book, await loadImage(book.cover_url)))
  );

  const canvas = document.createElement('canvas');
  canvas.width = f.width;
  canvas.height = f.height;
  const ctx = canvas.getContext('2d');
  const W = f.width;
  const H = f.height;
  const pad = 80;

  // Fundo com brilho na cor de destaque
  ctx.fillStyle = t.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.save();
  ctx.globalAlpha = t.light ? 0.16 : 0.22;
  const glow2 = ctx.createRadialGradient(W * 0.88, H * 0.06, 0, W * 0.88, H * 0.06, W * 0.95);
  glow2.addColorStop(0, t.accent);
  glow2.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = t.light ? 0.08 : 0.12;
  const glow3 = ctx.createRadialGradient(0, H, 0, 0, H, W * 0.9);
  glow3.addColorStop(0, t.accent);
  glow3.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow3;
  ctx.fillRect(0, 0, W, H);
  ctx.restore();

  ctx.textBaseline = 'alphabetic';
  let y = tall ? 150 : 120;

  // Marca
  ctx.textAlign = 'left';
  ctx.fillStyle = t.text;
  ctx.font = `700 40px ${t.display}`;
  ctx.fillText('hibook', pad, y);
  const markWidth = ctx.measureText('hibook').width;
  ctx.fillStyle = t.accent;
  roundRect(ctx, pad + markWidth + 10, y - 12, 12, 12, 3);
  ctx.fill();

  ctx.textAlign = 'right';
  ctx.fillStyle = t.muted;
  ctx.font = `600 24px ${t.body}`;
  ctx.fillText('RETROSPECTIVA', W - pad, y - 4);

  // Título
  y += tall ? 150 : 110;
  ctx.textAlign = 'left';
  ctx.fillStyle = t.text;
  ctx.font = `700 ${tall ? 120 : 96}px ${t.display}`;
  ctx.fillText(`Meu ${summary.year}`, pad, y);
  y += tall ? 84 : 70;
  ctx.fillStyle = t.soft;
  ctx.font = `500 ${tall ? 64 : 54}px ${t.display}`;
  ctx.fillText('em livros', pad, y);

  // Número principal
  y += tall ? 240 : 180;
  ctx.fillStyle = t.accent;
  ctx.font = `800 ${tall ? 240 : 190}px ${t.display}`;
  const countText = fmt(summary.count);
  ctx.fillText(countText, pad - 8, y);
  const countWidth = ctx.measureText(countText).width;
  ctx.fillStyle = t.text;
  ctx.font = `600 ${tall ? 52 : 44}px ${t.display}`;
  ctx.fillText(summary.count === 1 ? 'livro lido' : 'livros lidos', pad + countWidth + 24, y - (tall ? 40 : 32));

  if (summary.goal) {
    ctx.fillStyle = t.soft;
    ctx.font = `500 ${tall ? 30 : 26}px ${t.body}`;
    const goalText = summary.goal.complete
      ? `Meta de ${summary.goal.target} batida (${Math.round((summary.goal.done / summary.goal.target) * 100)}%)`
      : `Meta: ${summary.goal.target} livros · ${summary.goal.percent}%`;
    ctx.fillText(goalText, pad + countWidth + 24, y + 4);
  }

  // Barra da meta
  if (summary.goal) {
    y += 44;
    const barW = W - pad * 2;
    roundRect(ctx, pad, y, barW, 14, 7);
    ctx.fillStyle = t.line;
    ctx.fill();
    roundRect(ctx, pad, y, Math.max(14, barW * summary.goal.fraction), 14, 7);
    ctx.fillStyle = t.accent;
    ctx.fill();
    y += 14;
  }

  // Grade de números
  y += tall ? 70 : 56;
  const stats = [
    { label: 'Páginas lidas', value: fmt(summary.pages) },
    { label: 'Maior sequência', value: summary.longestStreak ? `${summary.longestStreak} ${summary.longestStreak === 1 ? 'dia' : 'dias'}` : '—' },
    { label: 'Mês mais lido', value: summary.topMonth === null ? '—' : MONTHS_LONG[summary.topMonth].replace(/^./, (c) => c.toUpperCase()) },
    { label: 'Nota média', value: summary.averageRating ? summary.averageRating.toFixed(1).replace('.', ',') : '—', star: Boolean(summary.averageRating) }
  ];
  const gap = 20;
  const cellW = (W - pad * 2 - gap) / 2;
  const cellH = tall ? 150 : 128;
  stats.forEach((stat, i) => {
    const cx = pad + (i % 2) * (cellW + gap);
    const cy = y + Math.floor(i / 2) * (cellH + gap);
    roundRect(ctx, cx, cy, cellW, cellH, 24);
    ctx.fillStyle = t.card;
    ctx.fill();
    ctx.strokeStyle = t.line;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = t.muted;
    ctx.font = `500 ${tall ? 26 : 24}px ${t.body}`;
    ctx.fillText(stat.label, cx + 30, cy + (tall ? 52 : 46));
    ctx.fillStyle = t.text;
    ctx.font = `700 ${tall ? 54 : 46}px ${t.display}`;
    const value = fitText(ctx, stat.value, cellW - 90);
    ctx.fillText(value, cx + 30, cy + (tall ? 116 : 100));
    if (stat.star) star(ctx, cx + 30 + ctx.measureText(value).width + 30, cy + (tall ? 98 : 84), tall ? 18 : 15, t.star);
  });
  y += cellH * 2 + gap;

  // Gênero e autor favoritos
  const favs = [
    summary.genres[0] && { label: 'Gênero favorito', value: summary.genres[0].name },
    summary.authors[0] && { label: 'Autor favorito', value: summary.authors[0].name }
  ].filter(Boolean);
  if (favs.length) {
    y += tall ? 70 : 54;
    favs.forEach((fav, i) => {
      const cx = pad + i * (cellW + gap);
      ctx.fillStyle = t.muted;
      ctx.font = `500 ${tall ? 26 : 22}px ${t.body}`;
      ctx.fillText(fav.label, cx, y);
      ctx.fillStyle = t.text;
      ctx.font = `600 ${tall ? 40 : 34}px ${t.display}`;
      ctx.fillText(fitText(ctx, fav.value, (favs.length > 1 ? cellW : W - pad * 2) - 10), cx, y + (tall ? 52 : 44));
    });
    y += tall ? 52 : 44;
  }

  // Páginas por mês (só stories)
  if (tall && summary.months.some((n) => n > 0)) {
    y += 76;
    const chartH = 150;
    const max = Math.max(...summary.months, 1);
    const colW = (W - pad * 2) / 12;
    summary.months.forEach((value, i) => {
      const h = value ? Math.max(8, (value / max) * chartH) : 4;
      const x = pad + i * colW + colW * 0.2;
      roundRect(ctx, x, y + chartH - h, colW * 0.6, h, [6, 6, 2, 2]);
      ctx.fillStyle = value ? t.accent : t.line;
      ctx.globalAlpha = value && i !== summary.topMonth ? 0.55 : 1;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = t.muted;
      ctx.font = `500 20px ${t.body}`;
      ctx.textAlign = 'center';
      ctx.fillText(MONTHS_SHORT[i][0].toUpperCase(), x + colW * 0.3, y + chartH + 34);
    });
    ctx.textAlign = 'left';
    y += chartH + 34;
  }

  // Livro do ano (stories) e mosaico de capas
  const footerY = H - (tall ? 110 : 80);
  if (tall && bestBook) {
    y += 80;
    const cw = 150;
    const ch = 225;
    drawCover(ctx, t, bestBook, images.get(bestBook), pad, y, cw, ch);
    const tx = pad + cw + 40;
    ctx.fillStyle = t.muted;
    ctx.font = `600 24px ${t.body}`;
    ctx.fillText(summary.best ? 'LIVRO DO ANO' : 'ÚLTIMO LIDO', tx, y + 36);
    ctx.fillStyle = t.text;
    ctx.font = `700 44px ${t.display}`;
    const lines = wrapText(ctx, bestBook.title, W - tx - pad, 2);
    lines.forEach((line, i) => ctx.fillText(line, tx, y + 92 + i * 52));
    let by = y + 92 + lines.length * 52;
    const author = authorsText(bestBook);
    if (author) {
      ctx.fillStyle = t.soft;
      ctx.font = `500 28px ${t.body}`;
      ctx.fillText(fitText(ctx, author, W - tx - pad), tx, by);
      by += 20;
    }
    if (summary.best?.rating) {
      for (let s = 0; s < 5; s += 1) star(ctx, tx + 18 + s * 44, by + 30, 17, s < summary.best.rating ? t.star : t.line);
    }
    y += ch;
  }

  // Mosaico: ocupa o espaço que sobra até o rodapé
  const mosaic = shown.filter((book) => book !== (tall ? bestBook : null)).slice(0, tall ? 8 : 6);
  if (mosaic.length) {
    const top = y + (tall ? 70 : 60);
    const perRow = tall ? 8 : 6;
    const mgap = 16;
    let cw = (W - pad * 2 - mgap * (perRow - 1)) / perRow;
    let ch = cw * 1.5;
    const room = footerY - 60 - top;
    if (ch > room) {
      ch = Math.max(room, 60);
      cw = ch / 1.5;
    }
    if (room >= 60) {
      mosaic.forEach((book, i) => {
        const x = pad + i * (cw + mgap);
        const tilt = ((i % 3) - 1) * 0.02;
        ctx.save();
        ctx.translate(x + cw / 2, top + ch / 2);
        ctx.rotate(tilt);
        drawCover(ctx, t, book, images.get(book), -cw / 2, -ch / 2, cw, ch);
        ctx.restore();
      });
    }
  }

  // Rodapé
  ctx.fillStyle = t.line;
  ctx.fillRect(pad, footerY - 40, W - pad * 2, 2);
  ctx.fillStyle = t.muted;
  ctx.font = `500 26px ${t.body}`;
  ctx.textAlign = 'left';
  const footBits = [
    summary.activeDays && `${fmt(summary.activeDays)} ${summary.activeDays === 1 ? 'dia' : 'dias'} lendo`,
    summary.favorites && `${summary.favorites} ${summary.favorites === 1 ? 'favorito' : 'favoritos'}`
  ].filter(Boolean);
  ctx.fillText(footBits.join(' · '), pad, footerY + 6);
  ctx.textAlign = 'right';
  ctx.fillStyle = t.text;
  ctx.font = `700 30px ${t.display}`;
  ctx.fillText('Hibook', W - pad, footerY + 6);

  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('blob'))), 'image/png');
    } catch (error) {
      reject(error);
    }
  });
}

export function openYearReview({ summary, refreshIcons = () => {} }) {
  return new Promise((resolve) => {
    const dialog = createDialog();
    dialog.classList.add('share-modal', 'retro-modal');
    dialog.setAttribute('aria-labelledby', 'retro-modal-title');

    const card = el('div', 'modal-card');
    const title = el('h3', 'modal-title', `Seu ${summary.year} em livros`);
    title.id = 'retro-modal-title';
    const text = el('p', 'modal-text', 'Um resumo do seu ano de leitura, pronto para guardar ou postar.');

    const formats = el('div', 'shelf-switch');
    formats.setAttribute('role', 'radiogroup');
    formats.setAttribute('aria-label', 'Formato da imagem');

    const preview = el('div', 'share-preview retro-preview is-busy is-tall');
    const status = el('p', 'share-status', 'Montando a retrospectiva…');
    status.setAttribute('role', 'status');
    preview.append(status);

    const actions = el('div', 'modal-actions');
    const close = el('button', 'btn btn-outline', 'Fechar');
    close.type = 'button';
    const download = el('a', 'btn btn-outline');
    download.append(icon('download'), el('span', '', 'Baixar imagem'));
    download.setAttribute('aria-disabled', 'true');
    const send = el('button', 'btn btn-primary');
    send.type = 'button';
    send.append(icon('share-2'), el('span', '', 'Enviar…'));
    send.hidden = true;
    actions.append(close, download, send);

    card.append(title, text, formats, preview, actions);
    dialog.append(card);

    let url = '';
    let file = null;
    let format = 'tall';
    let token = 0;

    const formatButtons = Object.entries(FORMATS).map(([key, value]) => {
      const b = el('button', '', value.label);
      b.type = 'button';
      b.setAttribute('role', 'radio');
      b.addEventListener('click', () => {
        if (format === key) return;
        format = key;
        draw();
      });
      formats.append(b);
      return { button: b, key };
    });

    const draw = async () => {
      const mine = (token += 1);
      formatButtons.forEach(({ button, key }) => {
        button.classList.toggle('is-active', key === format);
        button.setAttribute('aria-checked', String(key === format));
      });
      preview.classList.add('is-busy');
      preview.classList.toggle('is-post', format === 'post');
      status.textContent = 'Montando a retrospectiva…';
      preview.replaceChildren(status);
      download.setAttribute('aria-disabled', 'true');
      send.disabled = true;

      try {
        const blob = await renderImage(summary, format);
        if (mine !== token || !dialog.open) return;
        if (url) URL.revokeObjectURL(url);
        url = URL.createObjectURL(blob);
        const name = `hibook-retrospectiva-${summary.year}${format === 'tall' ? '-stories' : ''}.png`;
        file = typeof File === 'function' ? new File([blob], name, { type: 'image/png' }) : null;

        const img = el('img');
        img.alt = `Retrospectiva de leitura de ${summary.year}`;
        img.src = url;
        preview.replaceChildren(img);
        preview.classList.remove('is-busy');

        download.href = url;
        download.download = name;
        download.removeAttribute('aria-disabled');
        send.hidden = !(file && navigator.canShare?.({ files: [file] }));
        send.disabled = false;
      } catch (error) {
        if (mine !== token) return;
        console.error('Erro ao montar a retrospectiva:', error);
        status.textContent = 'Não foi possível montar a imagem. Tente de novo.';
        preview.classList.remove('is-busy');
      }
    };

    download.addEventListener('click', (event) => {
      if (download.getAttribute('aria-disabled') === 'true') event.preventDefault();
    });

    send.addEventListener('click', async () => {
      if (!file) return;
      try {
        await navigator.share({ files: [file], title: `Meu ${summary.year} em livros` });
      } catch (error) {
        if (error?.name !== 'AbortError') showToast('Não foi possível abrir o compartilhamento.', 'error');
      }
    });

    close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog) dialog.close();
    });

    dialog.addEventListener('close', () => {
      token += 1;
      if (url) URL.revokeObjectURL(url);
      dialog.remove();
      resolve();
    });

    dialog.showModal();
    refreshIcons();
    close.focus();
    draw();
  });
}
