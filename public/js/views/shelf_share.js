// Compartilhar a estante: desenha as prateleiras numa imagem (canvas) para baixar ou
// mandar pelo menu de compartilhamento do aparelho. Não precisa de link público nem de
// mudança no banco: a imagem é gerada no navegador, com os livros que estão na tela.
// Carregado só quando o usuário clica em "Compartilhar".

import { createDialog } from './modal_view.js';
import { authorsText, effectiveStatus } from './book_meta.js';
import { el, icon, bookSeed, spineShape, readingProgress } from './shelf_spine.js';
import { spinePalette } from './spine_color.js';
import { arrangeShelf } from './shelf_layout.js';
import { showToast } from './toast_view.js';

const FORMATS = {
  wide: { label: 'Paisagem', width: 1600, minHeight: 900, maxHeight: 6000, pad: 80, row: 300, scale: 1.25 },
  tall: { label: 'Stories', width: 1080, minHeight: 1920, maxHeight: 1920, pad: 64, row: 250, scale: 1.05 }
};

const css = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

function theme() {
  const light = document.documentElement.dataset.theme === 'light';
  return {
    light,
    bg: css('--bg-primary', light ? '#f7f6f4' : '#0f0f12'),
    text: css('--text-primary', light ? '#141416' : '#f2f2f4'),
    muted: css('--text-muted', light ? '#6b6b73' : '#8b8b94'),
    accent: css('--accent', '#7c6cf0'),
    back: light ? ['#efeeec', '#f7f6f4'] : ['#111114', '#1a1a1f'],
    boardTop: light ? '#e3e1dc' : '#2b2b31',
    boardFront: light ? '#d4d1cb' : '#1e1e23',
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
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function fitText(ctx, text, max) {
  if (ctx.measureText(text).width <= max) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ctx.measureText(`${text.slice(0, mid).trimEnd()}…`).width <= max) low = mid;
    else high = mid - 1;
  }
  return low > 0 ? `${text.slice(0, low).trimEnd()}…` : '';
}

function surname(book) {
  const first = authorsText(book).split(/[,;&]| e /)[0].trim();
  return first.split(/\s+/).pop() || '';
}

// Uma lombada em pé, com a base em (x, bottom). Livros deitados giram o mesmo desenho.
function drawSpine(ctx, t, item, x, bottom, w, h) {
  const { book, palette, photo, variant } = item;
  const top = bottom - h;

  ctx.save();
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(x, top, w, h, [3, 3, 2, 2]);
  else ctx.rect(x, top, w, h);
  ctx.clip();
  ctx.fillStyle = palette.bg;
  ctx.fillRect(x, top, w, h);

  if (photo) {
    const scale = Math.max(w / photo.naturalWidth, h / photo.naturalHeight);
    const pw = photo.naturalWidth * scale;
    const ph = photo.naturalHeight * scale;
    ctx.drawImage(photo, x + (w - pw) / 2, top + (h - ph) / 2, pw, ph);
  } else {
    // filetes e faixas, como na estante
    ctx.fillStyle = palette.band;
    ctx.globalAlpha = palette.bandSoft ? 0.4 : 1;
    const band = (at, size) => ctx.fillRect(x, top + h * at, w, size);
    if (variant === 0) [[0.065, 2], [0.082, 1], [0.918, 1], [0.935, 2]].forEach(([at, size]) => band(at, size));
    if (variant === 1) {
      ctx.globalAlpha = palette.bandSoft ? 0.85 : 1;
      ctx.fillStyle = palette.deep;
      ctx.fillRect(x, top, w, h * 0.12);
      ctx.fillStyle = palette.band;
      band(0.126, 2);
    }
    if (variant === 2) ctx.fillRect(x, top + h * 0.92, w, h * 0.08);
    if (variant === 3) [0.035, 0.048, 0.952, 0.965].forEach((at) => band(at, 1));
    ctx.globalAlpha = 1;

    // título e autor na vertical
    const size = Math.max(10, Math.min(w * 0.26, 18));
    const label = { top: variant === 1 ? 0.17 : variant === 3 ? 0.08 : 0.1, bottom: variant === 2 ? 0.12 : variant === 3 ? 0.07 : 0.09 };
    const start = -h / 2 + h * label.top;
    const end = h / 2 - h * label.bottom;
    const author = surname(book).toUpperCase();

    ctx.save();
    ctx.translate(x + w / 2, top + h / 2);
    ctx.rotate(Math.PI / 2);
    ctx.fillStyle = palette.ink;
    ctx.textBaseline = 'middle';

    let authorWidth = 0;
    if (author) {
      ctx.font = `500 ${Math.round(size * 0.66)}px ${t.body}`;
      const text = fitText(ctx, author, (end - start) * 0.36);
      authorWidth = ctx.measureText(text).width;
      ctx.globalAlpha = 0.78;
      ctx.textAlign = 'right';
      ctx.fillText(text, end, 0);
      ctx.globalAlpha = 1;
    }

    const upper = variant === 1 || variant === 3;
    ctx.font = `600 ${Math.round(upper ? size * 0.84 : size)}px ${t.display}`;
    ctx.textAlign = 'left';
    ctx.fillText(fitText(ctx, upper ? (book.title || '').toUpperCase() : book.title || 'Sem título', end - start - authorWidth - size), start, 0);
    ctx.restore();

    // marcas de uso dos livros lidos
    if (effectiveStatus(book) === 'read') {
      const seed = bookSeed(book);
      ctx.fillStyle = palette.isLight ? 'rgba(0,0,0,0.12)' : 'rgba(255,255,255,0.14)';
      ctx.fillRect(x + w * (0.28 + ((seed >>> 1) % 16) / 100), top + h * (0.1 + ((seed >>> 5) % 22) / 100), 1, h * (0.26 + ((seed >>> 9) % 34) / 100));
      ctx.fillRect(x + w * (0.56 + ((seed >>> 13) % 18) / 100), top + h * (0.38 + ((seed >>> 17) % 26) / 100), 1, h * (0.18 + ((seed >>> 21) % 28) / 100));
    }
  }

  // volume: lombada arredondada
  const shade = ctx.createLinearGradient(x, 0, x + w, 0);
  shade.addColorStop(0, 'rgba(0,0,0,0.34)');
  shade.addColorStop(0.15, 'rgba(255,255,255,0.13)');
  shade.addColorStop(0.32, 'rgba(255,255,255,0.04)');
  shade.addColorStop(0.56, 'rgba(0,0,0,0)');
  shade.addColorStop(0.8, 'rgba(0,0,0,0.1)');
  shade.addColorStop(1, 'rgba(0,0,0,0.36)');
  ctx.globalAlpha = photo ? 0.55 : 1;
  ctx.fillStyle = shade;
  ctx.fillRect(x, top, w, h);
  ctx.restore();

  // fita marcadora (lendo): sai do topo e desce até o progresso
  const progress = readingProgress(book);
  if (progress) {
    const rw = Math.max(5, w * 0.14);
    const rx = x + w * 0.74 - rw / 2;
    const length = 14 + progress.fraction * h;
    ctx.fillStyle = t.accent;
    ctx.beginPath();
    ctx.moveTo(rx, top - 14);
    ctx.lineTo(rx + rw, top - 14);
    ctx.lineTo(rx + rw, top - 14 + length);
    ctx.lineTo(rx + rw / 2, top - 14 + length - 5);
    ctx.lineTo(rx, top - 14 + length);
    ctx.closePath();
    ctx.fill();
  }
}

// Organiza os livros em fileiras da largura da imagem (mesmas pilhas da estante).
function layoutRows(shelves, f) {
  const inner = f.width - f.pad * 2;
  const blocks = [];

  shelves.forEach((shelf) => {
    const items = arrangeShelf(shelf.books.length, {
      seedOf: (i) => bookSeed(shelf.books[i]),
      widthOf: (i) => spineShape(shelf.books[i]).width
    });

    const rows = [[]];
    let used = 0;

    items.forEach((item) => {
      const books = item.type === 'book' ? [shelf.books[item.index]] : item.indices.map((i) => shelf.books[i]);
      const shapes = books.map((book) => spineShape(book));
      const width = item.type === 'book' ? shapes[0].width * f.scale : Math.max(...shapes.map((s) => s.height)) * (f.row - 24) + 12;

      if (used + width > inner && rows[rows.length - 1].length) {
        rows.push([]);
        used = 0;
      }

      rows[rows.length - 1].push({ ...item, books, shapes, width });
      used += width + 3;
    });

    blocks.push({ label: shelf.label, count: shelf.books.length, rows });
  });

  return blocks;
}

async function renderImage(shelves, total, formatKey) {
  const f = FORMATS[formatKey];
  const t = theme();

  await Promise.allSettled([document.fonts?.load(`600 20px ${t.display}`), document.fonts?.load(`500 14px ${t.body}`)]);

  const all = shelves.flatMap((shelf) => shelf.books);
  const details = new Map();

  await Promise.all(
    all.map(async (book) => {
      const seed = bookSeed(book);
      const [palette, photo] = await Promise.all([spinePalette(book, seed), loadImage(book.spine_url)]);
      details.set(book, { book, palette, photo, variant: spineShape(book, seed).variant });
    })
  );

  const blocks = layoutRows(shelves, f);
  const header = 190;
  const labelH = 54;
  const rowH = f.row + 34;
  const footer = 110;

  // Limite de altura (stories): as últimas fileiras dão lugar a um "+N livros".
  let height = header + footer;
  let content = 0;
  let hidden = 0;
  const shown = [];

  blocks.forEach((block) => {
    const rows = [];
    block.rows.forEach((row) => {
      const extra = (rows.length === 0 && block.label ? labelH : 0) + rowH;
      if (f.maxHeight && height + extra > f.maxHeight) {
        hidden += row.reduce((sum, item) => sum + item.books.length, 0);
        return;
      }
      height += extra;
      content += extra;
      rows.push(row);
    });
    if (rows.length) shown.push({ ...block, rows });
  });

  height = Math.max(f.minHeight, height);

  const canvas = document.createElement('canvas');
  canvas.width = f.width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // Fundo
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, t.back[0]);
  bg.addColorStop(1, t.back[1]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, f.width, height);

  // Cabeçalho
  const read = all.filter((book) => effectiveStatus(book) === 'read').length;
  const reading = all.filter((book) => effectiveStatus(book) === 'reading').length;
  ctx.fillStyle = t.text;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.font = `700 ${formatKey === 'tall' ? 60 : 64}px ${t.display}`;
  ctx.fillText('Minha estante', f.pad, f.pad + 50);
  ctx.fillStyle = t.muted;
  ctx.font = `500 26px ${t.body}`;
  const parts = [`${total} ${total === 1 ? 'livro' : 'livros'}`, `${read} ${read === 1 ? 'lido' : 'lidos'}`];
  if (reading) parts.push(`${reading} lendo agora`);
  ctx.fillText(parts.join('  ·  '), f.pad, f.pad + 96);

  // Prateleiras (no formato alto, centralizadas entre o cabeçalho e o rodapé)
  let y = header + Math.max(0, (height - header - footer - content) / 2);
  const inner = f.width - f.pad * 2;

  shown.forEach((block) => {
    if (block.label) {
      ctx.fillStyle = t.text;
      ctx.font = `600 26px ${t.display}`;
      ctx.fillText(block.label, f.pad, y + 34);
      const labelWidth = ctx.measureText(block.label).width;
      ctx.fillStyle = t.muted;
      ctx.font = `500 20px ${t.body}`;
      ctx.fillText(String(block.count), f.pad + labelWidth + 12, y + 34);
      y += labelH;
    }

    block.rows.forEach((row) => {
      const bottom = y + f.row;
      const area = f.row - 24;
      let x = f.pad + 8;

      row.forEach((item) => {
        if (item.type === 'book') {
          const w = item.shapes[0].width * f.scale;
          drawSpine(ctx, t, details.get(item.books[0]), x, bottom, w, area * item.shapes[0].height);
        } else {
          let base = bottom;
          item.books.forEach((book, level) => {
            const shape = item.shapes[level];
            const thick = shape.width * f.scale;
            const length = area * shape.height;
            const shift = (((bookSeed(book) >>> 3) % 13) - 6 + (level % 2 ? 3 : -2)) * 0.8;
            ctx.save();
            ctx.translate(x + item.width / 2 + shift, base - thick / 2);
            ctx.rotate(-Math.PI / 2);
            drawSpine(ctx, t, details.get(book), -thick / 2, length / 2, thick, length);
            ctx.restore();
            base -= thick;
          });
        }
        x += item.width + 3;
      });

      // tábua
      ctx.fillStyle = t.boardTop;
      ctx.fillRect(f.pad - 16, bottom, inner + 32, 8);
      ctx.fillStyle = t.boardFront;
      ctx.fillRect(f.pad - 16, bottom + 8, inner + 32, 14);
      y += rowH;
    });
  });

  // Rodapé
  ctx.textAlign = 'left';
  ctx.fillStyle = t.muted;
  ctx.font = `500 22px ${t.body}`;
  if (hidden) ctx.fillText(`+ ${hidden} ${hidden === 1 ? 'livro' : 'livros'} na estante`, f.pad, height - 52);
  ctx.textAlign = 'right';
  ctx.fillStyle = t.text;
  ctx.font = `700 28px ${t.display}`;
  ctx.fillText('Hibook', f.width - f.pad, height - 52);

  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('blob'))), 'image/png');
    } catch (error) {
      reject(error);
    }
  });
}

export function openShelfShare({ shelves, total, refreshIcons = () => {} }) {
  return new Promise((resolve) => {
    const dialog = createDialog();
    dialog.classList.add('share-modal');
    dialog.style.setProperty('--modal-width', '720px');

    const card = el('div', 'modal-card');
    const title = el('h3', 'modal-title', 'Compartilhar estante');
    const text = el('p', 'modal-text', 'Uma imagem da sua estante, pronta para enviar ou postar.');

    const formats = el('div', 'shelf-switch');
    formats.setAttribute('role', 'radiogroup');
    formats.setAttribute('aria-label', 'Formato da imagem');

    const preview = el('div', 'share-preview is-busy');
    const status = el('p', 'share-status', 'Montando a imagem…');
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
    let format = window.matchMedia?.('(max-width: 640px)').matches ? 'tall' : 'wide';
    let token = 0;

    const formatButtons = Object.entries(FORMATS).map(([key, value]) => {
      const button = el('button', '', value.label);
      button.type = 'button';
      button.setAttribute('role', 'radio');
      button.addEventListener('click', () => {
        if (format === key) return;
        format = key;
        draw();
      });
      formats.append(button);
      return { button, key };
    });

    const draw = async () => {
      const mine = (token += 1);
      formatButtons.forEach(({ button, key }) => {
        button.classList.toggle('is-active', key === format);
        button.setAttribute('aria-checked', String(key === format));
      });
      preview.classList.add('is-busy');
      preview.classList.toggle('is-tall', format === 'tall');
      status.textContent = 'Montando a imagem…';
      preview.replaceChildren(status);
      download.setAttribute('aria-disabled', 'true');
      send.disabled = true;

      try {
        const blob = await renderImage(shelves, total, format);
        if (mine !== token || !dialog.open) return;
        if (url) URL.revokeObjectURL(url);
        url = URL.createObjectURL(blob);
        const name = `hibook-estante${format === 'tall' ? '-stories' : ''}.png`;
        file = typeof File === 'function' ? new File([blob], name, { type: 'image/png' }) : null;

        const img = el('img');
        img.alt = 'Prévia da imagem da estante';
        img.src = url;
        preview.replaceChildren(img);
        preview.classList.remove('is-busy');

        download.href = url;
        download.download = name;
        download.removeAttribute('aria-disabled');
        send.hidden = !(file && navigator.canShare?.({ files: [file] }));
        send.disabled = false;
      } catch {
        if (mine !== token) return;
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
        await navigator.share({ files: [file], title: 'Minha estante no Hibook' });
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
