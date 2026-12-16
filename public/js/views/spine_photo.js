// Foto da lombada (opcional) no formulário do livro.
// Os catálogos usados no cadastro (Google Books e Open Library) só têm a capa da frente,
// então a lombada real vem de uma foto tirada pelo usuário. Aqui a foto é girada para ficar
// em pé, reduzida e convertida em JPEG antes do envio (arquivo leve, carrega rápido na estante).
// Sem foto, a estante usa a lombada gerada com as cores da capa.

import { bookService } from '../services/book_service.js';

const MAX_HEIGHT = 1400;

async function loadBitmap(file) {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      // alguns navegadores não aceitam a opção: tenta pelo <img>
    }
  }

  const url = URL.createObjectURL(file);

  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Gira a foto em quartos de volta (0 a 3) e devolve um File JPEG em pé.
export async function renderSpineFile(file, quarterTurns = 0) {
  const source = await loadBitmap(file);
  const sw = source.width;
  const sh = source.height;
  const turned = quarterTurns % 2 === 1;
  const outW0 = turned ? sh : sw;
  const outH0 = turned ? sw : sh;
  const scale = Math.min(1, MAX_HEIGHT / outH0);
  const outW = Math.max(1, Math.round(outW0 * scale));
  const outH = Math.max(1, Math.round(outH0 * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate((quarterTurns * Math.PI) / 2);
  ctx.drawImage(source, (-sw * scale) / 2, (-sh * scale) / 2, sw * scale, sh * scale);
  source.close?.();

  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));

  if (!blob) {
    throw new Error('Não foi possível preparar a foto da lombada.');
  }

  return new File([blob], 'lombada.jpg', { type: 'image/jpeg' });
}

export function spineFieldMarkup() {
  return `
    <div class="input-group spine-field">
      <span class="field-label">Foto da lombada <span class="field-hint">opcional, usada no Modo Estante</span></span>
      <div class="spine-picker">
        <div class="spine-preview" id="spine-preview" aria-live="polite"></div>
        <div class="spine-picker-side">
          <p class="field-hint">Fotografe a lateral do livro em pé, com boa luz, enquadrando só a lombada. Sem foto, a lombada é criada com as cores da capa.</p>
          <div class="cover-actions">
            <button type="button" class="btn btn-outline btn-sm" id="spine-btn">
              <i data-lucide="camera" aria-hidden="true"></i><span>Escolher foto</span>
            </button>
            <button type="button" class="btn btn-ghost btn-sm" id="spine-rotate" hidden>
              <i data-lucide="rotate-cw" aria-hidden="true"></i><span>Girar</span>
            </button>
            <button type="button" class="btn btn-ghost btn-sm" id="spine-clear" hidden>
              <i data-lucide="x" aria-hidden="true"></i><span>Remover</span>
            </button>
          </div>
        </div>
      </div>
      <input type="file" id="spine-file" accept="image/jpeg,image/png,image/webp" hidden>
    </div>
  `;
}

// Liga o campo. getChange() devolve:
//   null                → nada mudou
//   { remove: true }    → tirar a foto atual
//   { file }            → enviar esta foto (já girada e reduzida)
export function setupSpinePicker(root, { initialUrl = null, onError = () => {} } = {}) {
  const $ = (selector) => root.querySelector(selector);
  const input = $('#spine-file');
  const preview = $('#spine-preview');
  const chooseBtn = $('#spine-btn');
  const rotateBtn = $('#spine-rotate');
  const clearBtn = $('#spine-clear');

  let file = null;
  let turns = 0;
  let removed = false;
  let rendered = null;
  let renderedTurns = -1;
  let previewUrl = null;
  let job = 0;

  const showImage = (src) => {
    const img = document.createElement('img');
    img.alt = 'Prévia da foto da lombada';
    img.src = src;
    preview.replaceChildren(img);
  };

  const showEmpty = () => {
    const span = document.createElement('span');
    span.textContent = 'Sem foto';
    preview.replaceChildren(span);
  };

  const sync = () => {
    rotateBtn.hidden = !file;
    clearBtn.hidden = !file && !initialUrl;
    clearBtn.querySelector('span').textContent = file || removed ? 'Desfazer' : 'Remover';
  };

  const render = async () => {
    const id = ++job;
    preview.classList.add('is-busy');

    try {
      const out = await renderSpineFile(file, turns);
      if (id !== job) return;
      rendered = out;
      renderedTurns = turns;
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      previewUrl = URL.createObjectURL(out);
      showImage(previewUrl);
    } catch (error) {
      if (id !== job) return;
      file = null;
      rendered = null;
      onError(error?.message || 'Não foi possível abrir a foto.');
      reset();
    } finally {
      if (id === job) preview.classList.remove('is-busy');
    }
  };

  function reset() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = null;
    file = null;
    rendered = null;
    turns = 0;
    input.value = '';

    if (initialUrl && !removed) showImage(initialUrl);
    else showEmpty();

    sync();
  }

  chooseBtn.addEventListener('click', () => input.click());

  input.addEventListener('change', async () => {
    const chosen = input.files[0];
    if (!chosen) return;

    const error = bookService.validateCover(chosen);

    if (error) {
      onError(error);
      input.value = '';
      return;
    }

    onError('');
    file = chosen;
    removed = false;

    // Foto deitada: provavelmente o livro estava na horizontal. Começa em pé; "Girar" corrige o lado.
    try {
      const probe = await loadBitmap(chosen);
      turns = probe.width > probe.height ? 1 : 0;
      probe.close?.();
    } catch {
      turns = 0;
    }

    sync();
    render();
  });

  rotateBtn.addEventListener('click', () => {
    if (!file) return;
    turns = (turns + 1) % 4;
    render();
  });

  clearBtn.addEventListener('click', () => {
    if (!file) removed = !removed;
    reset();
  });

  reset();

  return {
    async getChange() {
      if (file) {
        if (!rendered || renderedTurns !== turns) {
          rendered = await renderSpineFile(file, turns);
          renderedTurns = turns;
        }
        return { file: rendered };
      }

      return removed && initialUrl ? { remove: true } : null;
    }
  };
}
