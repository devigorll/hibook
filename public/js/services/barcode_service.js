// Leitura do código de barras (ISBN) pela câmera.
// - Usa o BarcodeDetector nativo quando o navegador tem (Chrome no Android, por exemplo).
// - No iPhone (Safari não tem BarcodeDetector) e nos demais, usa o ZXing em WebAssembly,
//   hospedado no próprio site (public/vendor/zxing) e baixado só quando o leitor é aberto.

import { isbnFromBarcode } from './import_parser.js';

const ZXING_SCRIPT = '/vendor/zxing/zxing-reader.js';
const ZXING_WASM = '/vendor/zxing/zxing_reader.wasm';
const ZXING_OPTIONS = { formats: ['EAN13'], tryHarder: true, tryRotate: false, tryInvert: false, maxNumberOfSymbols: 1 };

let detectorPromise = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = resolve;
    script.onerror = () => reject(new Error('Não foi possível carregar o leitor de código de barras.'));
    document.head.appendChild(script);
  });
}

async function nativeDetector() {
  if (!('BarcodeDetector' in window)) return null;

  try {
    const formats = await window.BarcodeDetector.getSupportedFormats();
    if (!formats.includes('ean_13')) return null;
    const detector = new window.BarcodeDetector({ formats: ['ean_13'] });
    return async (source) => (await detector.detect(source)).map((code) => code.rawValue);
  } catch {
    return null;
  }
}

async function zxingDetector() {
  if (!window.ZXingWASM) await loadScript(ZXING_SCRIPT);
  const zxing = window.ZXingWASM;

  // Aponta o .wasm para a cópia do próprio site (sem CDN) e já compila o módulo.
  await zxing.prepareZXingModule({
    overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? ZXING_WASM : prefix + path) },
    fireImmediately: true
  });

  return async (imageData) => (await zxing.readBarcodes(imageData, ZXING_OPTIONS)).filter((r) => r.isValid).map((r) => r.text);
}

// Função que recebe uma imagem e devolve os códigos encontrados.
// kind: 'native' (aceita o próprio <video>/<canvas>/ImageBitmap) ou 'zxing' (precisa de ImageData).
function getDetector() {
  if (!detectorPromise) {
    detectorPromise = (async () => {
      const native = await nativeDetector();
      if (native) return { kind: 'native', detect: native };
      return { kind: 'zxing', detect: await zxingDetector() };
    })().catch((error) => {
      detectorPromise = null;
      throw error;
    });
  }

  return detectorPromise;
}

// Primeiro ISBN válido entre os códigos lidos.
function firstIsbn(codes) {
  for (const code of codes) {
    const isbn = isbnFromBarcode(code);
    if (isbn) return isbn;
  }
  return null;
}

// Mensagens dos erros da câmera.
function cameraError(error) {
  const name = error?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'O acesso à câmera foi negado. Libere a câmera para este site nos ajustes do navegador (no iPhone: Ajustes › Apps › Safari › Câmera) ou use “Tirar foto”.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'Nenhuma câmera foi encontrada neste aparelho.';
  if (name === 'NotReadableError') return 'A câmera está sendo usada por outro app. Feche-o e tente de novo.';
  return error?.message || 'Não foi possível abrir a câmera.';
}

// Desenha a imagem num canvas (reduzida, para ficar rápido) e devolve o ImageData.
function toImageData(source, width, height, canvas, maxSide = 1280) {
  const scale = Math.min(1, maxSide / Math.max(width, height));
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

export const barcodeService = {
  cameraAvailable: () => Boolean(navigator.mediaDevices?.getUserMedia) && window.isSecureContext !== false,

  // Já deixa o leitor carregando (o ZXing tem ~1 MB) enquanto a câmera abre.
  preload: () => getDetector().catch(() => null),

  // Abre a câmera traseira no <video>. Devolve { stop() }.
  async startCamera(video) {
    if (!this.cameraAvailable()) {
      throw new Error('Este navegador não deixa o site usar a câmera. Use “Tirar foto” ou digite o ISBN.');
    }

    let stream;

    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
      });
    } catch (error) {
      throw new Error(cameraError(error));
    }

    video.setAttribute('playsinline', '');
    video.muted = true;
    video.srcObject = stream;
    await video.play().catch(() => {});

    return {
      stop() {
        stream.getTracks().forEach((track) => track.stop());
        video.srcObject = null;
      }
    };
  },

  // Lê quadros do vídeo até achar um ISBN. Devolve { stop() }; onIsbn({ isbn13, isbn10 }) é chamado uma vez.
  // onOther(code): leu um código que não é de livro (ex.: revista, produto), para avisar o usuário.
  async scanVideo(video, { onIsbn, onOther, onError }) {
    let stopped = false;
    let timer = null;
    const canvas = document.createElement('canvas');
    let detector;

    try {
      detector = await getDetector();
    } catch (error) {
      onError?.(error);
      return { stop() {} };
    }

    const tick = async () => {
      if (stopped) return;

      try {
        if (video.readyState >= 2 && video.videoWidth) {
          const source = detector.kind === 'native' ? video : toImageData(video, video.videoWidth, video.videoHeight, canvas);
          const codes = await detector.detect(source);
          const isbn = firstIsbn(codes);

          if (stopped) return;

          if (isbn) {
            stopped = true;
            onIsbn(isbn);
            return;
          }

          if (codes.length) onOther?.(codes[0]);
        }
      } catch (error) {
        console.warn('Falha ao ler o quadro da câmera:', error);
      }

      timer = setTimeout(tick, detector.kind === 'native' ? 120 : 180);
    };

    tick();

    return {
      stop() {
        stopped = true;
        clearTimeout(timer);
      }
    };
  },

  // Lê o ISBN de uma foto (input type=file com capture). Devolve { isbn13, isbn10 } ou null.
  async scanImageFile(file) {
    const detector = await getDetector();
    const bitmap = await createImageBitmap(file);

    try {
      const canvas = document.createElement('canvas');
      const imageData = toImageData(bitmap, bitmap.width, bitmap.height, canvas, 1600);
      const codes = await detector.detect(detector.kind === 'native' ? canvas : imageData);
      return firstIsbn(codes);
    } finally {
      bitmap.close?.();
    }
  }
};
