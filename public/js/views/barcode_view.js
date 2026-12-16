// Janela do leitor de código de barras: mostra a câmera, lê o ISBN e devolve o resultado.
// Sem câmera (permissão negada, navegador antigo) dá para tirar uma foto do código.

import { createDialog } from './modal_view.js';
import { barcodeService } from '../services/barcode_service.js';

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function button(cls, iconName, label) {
  const b = el('button', cls);
  b.type = 'button';
  const i = document.createElement('i');
  i.setAttribute('data-lucide', iconName);
  i.setAttribute('aria-hidden', 'true');
  b.append(i, el('span', '', label));
  return b;
}

export const barcodeView = {
  // Abre o leitor. Resolve com { isbn13, isbn10 } ou null (cancelado).
  open() {
    return new Promise((resolve) => {
      const dialog = createDialog();
      dialog.classList.add('scan-modal');

      const card = el('div', 'modal-card scan-card');
      const title = el('h3', 'modal-title', 'Ler código de barras');
      const text = el('p', 'modal-text', 'Aponte a câmera para o código de barras do livro, que costuma ficar na contracapa.');

      const stage = el('div', 'scan-stage');
      const video = el('video');
      video.setAttribute('playsinline', '');
      video.setAttribute('muted', '');
      video.setAttribute('aria-label', 'Imagem da câmera');
      const frame = el('div', 'scan-frame');
      frame.append(el('span', 'scan-line'));
      stage.append(video, frame);

      const status = el('p', 'scan-status', 'Abrindo a câmera…');
      status.setAttribute('role', 'status');

      const photoInput = el('input');
      photoInput.type = 'file';
      photoInput.accept = 'image/*';
      photoInput.setAttribute('capture', 'environment');
      photoInput.hidden = true;

      const photo = button('btn btn-outline', 'camera', 'Tirar foto');
      const cancel = button('btn btn-ghost', 'x', 'Cancelar');
      const actions = el('div', 'modal-actions');
      actions.append(photo, cancel);

      card.append(title, text, stage, status, actions, photoInput);
      dialog.appendChild(card);
      window.lucide?.createIcons?.();

      let camera = null;
      let scanner = null;
      let result = null;
      let otherWarned = false;

      const setStatus = (message, tone = '') => {
        status.textContent = message;
        status.className = `scan-status${tone ? ` is-${tone}` : ''}`;
      };

      const stopAll = () => {
        scanner?.stop();
        camera?.stop();
        scanner = null;
        camera = null;
      };

      const finish = (isbn) => {
        result = isbn;
        stopAll();
        if (isbn) navigator.vibrate?.(60);
        dialog.close();
      };

      cancel.addEventListener('click', () => finish(null));
      photo.addEventListener('click', () => photoInput.click());

      photoInput.addEventListener('change', async () => {
        const file = photoInput.files[0];
        photoInput.value = '';
        if (!file) return;
        setStatus('Procurando o código na foto…');

        try {
          const isbn = await barcodeService.scanImageFile(file);
          if (isbn) {
            finish(isbn);
          } else {
            setStatus('Não encontrei um ISBN na foto. Chegue mais perto, com o código reto e bem iluminado.', 'error');
          }
        } catch (error) {
          console.error('Erro ao ler a foto:', error);
          setStatus(error?.message || 'Não foi possível ler a foto.', 'error');
        }
      });

      dialog.addEventListener('close', () => {
        stopAll();
        dialog.remove();
        resolve(result);
      });

      dialog.showModal();
      cancel.focus();

      (async () => {
        barcodeService.preload();

        try {
          camera = await barcodeService.startCamera(video);
        } catch (error) {
          stage.classList.add('is-off');
          setStatus(error.message, 'error');
          photo.classList.replace('btn-outline', 'btn-primary');
          return;
        }

        if (!dialog.open) {
          camera.stop();
          return;
        }

        setStatus('Procurando o código de barras…');
        scanner = await barcodeService.scanVideo(video, {
          onIsbn: (isbn) => {
            setStatus(`ISBN ${isbn.isbn13} encontrado.`, 'success');
            stage.classList.add('is-found');
            setTimeout(() => finish(isbn), 250);
          },
          onOther: () => {
            if (otherWarned) return;
            otherWarned = true;
            setStatus('Esse código não é de um livro. Procure o código que começa com 978 ou 979.', 'error');
          },
          onError: (error) => setStatus(`${error.message} Use “Tirar foto” ou digite o ISBN.`, 'error')
        });

        if (!dialog.open) scanner.stop();
      })();
    });
  }
};
