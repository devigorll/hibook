// Configurações › Aparência (tema e cor de destaque) e Conta.
// Preferências visuais ficam no navegador (localStorage); nada vai para o banco.

import {
  ACCENTS,
  getAccent,
  setAccent,
  getThemePreference,
  setTheme,
  startThemeSync
} from '../services/theme_service.js';

const THEMES = [
  { value: 'dark', label: 'Escuro', icon: 'moon' },
  { value: 'light', label: 'Claro', icon: 'sun' },
  { value: 'auto', label: 'Automático', icon: 'monitor' }
];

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

function radioGroup(label, className) {
  const group = el('div', className);
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', label);
  return group;
}

// Setas do teclado movem a seleção dentro de um grupo de opções.
function enableArrowKeys(group) {
  group.addEventListener('keydown', (event) => {
    const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'];
    if (!keys.includes(event.key)) return;

    const items = [...group.querySelectorAll('[role="radio"]')];
    const index = items.indexOf(document.activeElement);
    if (index === -1) return;

    event.preventDefault();
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
    const next = items[(index + step + items.length) % items.length];
    next.focus();
    next.click();
  });
}

export const settingsView = {
  // user: usuário logado (mostra o e-mail). onLogout(): sair da conta.
  render(container, { user, onLogout, onImport = null, refreshIcons = () => {} }) {
    startThemeSync();

    const page = el('div', 'settings');

    // --- Aparência ---
    const appearance = el('section', 'settings-card');
    appearance.setAttribute('aria-labelledby', 'settings-appearance');
    const h3 = el('h3', 'settings-title', 'Aparência');
    h3.id = 'settings-appearance';
    appearance.append(h3, el('p', 'settings-text', 'Escolha o tema e a cor de destaque. A cor aparece nos botões, na lista aberta, no progresso, nos favoritos e no próprio logo.'));

    appearance.append(el('p', 'settings-label', 'Tema'));
    const themeGroup = radioGroup('Tema', 'segmented');

    const themeButtons = THEMES.map((theme) => {
      const button = el('button', 'segmented-option');
      button.type = 'button';
      button.setAttribute('role', 'radio');
      button.dataset.value = theme.value;
      button.append(icon(theme.icon), el('span', '', theme.label));
      button.addEventListener('click', () => {
        setTheme(theme.value);
        paintThemes();
      });
      themeGroup.appendChild(button);
      return button;
    });

    function paintThemes() {
      const current = getThemePreference();
      themeButtons.forEach((button) => {
        const active = button.dataset.value === current;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-checked', String(active));
        button.tabIndex = active ? 0 : -1;
      });
    }

    enableArrowKeys(themeGroup);
    appearance.appendChild(themeGroup);

    appearance.append(el('p', 'settings-label', 'Cor de destaque'));
    const accentGroup = radioGroup('Cor de destaque', 'accent-grid');

    const accentButtons = ACCENTS.map((accent) => {
      const button = el('button', 'accent-option');
      button.type = 'button';
      button.setAttribute('role', 'radio');
      button.dataset.value = accent.value;

      const dot = el('span', 'accent-dot');
      dot.style.setProperty('--dot', accent.color);
      dot.appendChild(icon('check'));

      button.append(dot, el('span', '', accent.label));
      button.addEventListener('click', () => {
        setAccent(accent.value);
        paintAccents();
      });
      accentGroup.appendChild(button);
      return button;
    });

    function paintAccents() {
      const current = getAccent();
      accentButtons.forEach((button) => {
        const active = button.dataset.value === current;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-checked', String(active));
        button.tabIndex = active ? 0 : -1;
      });
    }

    enableArrowKeys(accentGroup);
    appearance.appendChild(accentGroup);
    appearance.append(el('p', 'settings-hint', 'Essas preferências ficam salvas neste navegador.'));

    // --- Conta ---
    const account = el('section', 'settings-card');
    account.setAttribute('aria-labelledby', 'settings-account');
    const h3b = el('h3', 'settings-title', 'Conta');
    h3b.id = 'settings-account';
    account.appendChild(h3b);

    const row = el('div', 'settings-row');
    const who = el('div');
    who.append(el('p', 'settings-label', 'Conectado como'), el('p', 'settings-email', user?.email ?? ''));

    const logout = el('button', 'btn btn-outline');
    logout.type = 'button';
    logout.append(icon('log-out'), el('span', '', 'Sair'));
    logout.addEventListener('click', () => onLogout?.());

    row.append(who, logout);
    account.appendChild(row);

    // --- Importar biblioteca ---
    const importCard = el('section', 'settings-card');
    importCard.setAttribute('aria-labelledby', 'settings-import');
    const h3c = el('h3', 'settings-title', 'Importar biblioteca');
    h3c.id = 'settings-import';
    const importRow = el('div', 'settings-row');
    const importBtn = el('button', 'btn btn-outline');
    importBtn.type = 'button';
    importBtn.append(icon('file-up'), el('span', '', 'Importar'));
    importBtn.addEventListener('click', () => onImport?.());
    importRow.append(el('p', 'settings-text', 'Traga seus livros do Goodreads ou do Skoob (arquivo CSV). Os que já estão na estante são ignorados.'), importBtn);
    importCard.append(h3c, importRow);

    page.append(appearance, ...(onImport ? [importCard] : []), account);
    container.replaceChildren(page);

    paintThemes();
    paintAccents();
    refreshIcons();
  }
};
