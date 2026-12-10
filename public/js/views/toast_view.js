// Avisos flutuantes (toasts) para o resultado de uma ação: aparecem no canto e somem sozinhos.
// Ficam fora da área de conteúdo, então continuam visíveis ao trocar de tela ou rolar a página.

let region = null;

function getRegion() {
  if (region && region.isConnected) {
    return region;
  }

  region = document.createElement('div');
  region.className = 'toast-region';
  region.setAttribute('role', 'status');
  region.setAttribute('aria-live', 'polite');
  document.body.appendChild(region);
  return region;
}

// tone: 'success' | 'error' | 'info'
export function showToast(text, tone = 'success', { duration = 4200 } = {}) {
  if (!text) {
    return;
  }

  const toast = document.createElement('div');
  toast.className = `toast is-${tone}`;

  const message = document.createElement('span');
  message.textContent = text;

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'toast-close';
  close.setAttribute('aria-label', 'Fechar aviso');
  close.textContent = '×';

  toast.append(message, close);
  getRegion().appendChild(toast);

  const remove = () => {
    toast.classList.add('is-leaving');
    setTimeout(() => toast.remove(), 200);
  };

  close.addEventListener('click', remove);
  setTimeout(remove, tone === 'error' ? duration + 2500 : duration);
}
