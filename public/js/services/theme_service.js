// Tema da interface (claro / escuro).
// - Guarda a escolha do usuário no localStorage (sem banco de dados: é só uma preferência visual).
// - Sem escolha salva, segue o tema do sistema operacional.
// - O index.html aplica o tema ANTES de a página ser desenhada (evita "piscar");
//   este arquivo cuida das trocas depois que a página carregou.
// A chave e a regra de decisão precisam ser iguais às do script do index.html.

const STORAGE_KEY = 'hibook-theme';
const THEME_COLORS = { dark: '#0e0e10', light: '#ffffff' }; // cor da barra do navegador no celular

const systemQuery = window.matchMedia('(prefers-color-scheme: light)');
const listeners = new Set();
let started = false;

// Lê a escolha salva ('light', 'dark' ou null se o usuário nunca escolheu).
function readChoice() {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch (error) {
    // localStorage pode estar bloqueado (modo privado): segue sem persistir.
    return null;
  }
}

function systemTheme() {
  return systemQuery.matches ? 'light' : 'dark';
}

export function getTheme() {
  return readChoice() ?? systemTheme();
}

function hasExplicitChoice() {
  return readChoice() !== null;
}

function apply(theme, { animate }) {
  const root = document.documentElement;

  if (animate) {
    // Suaviza a troca de cores por um instante (desligado se o usuário prefere menos movimento).
    root.classList.add('theme-switching');
    window.setTimeout(() => root.classList.remove('theme-switching'), 350);
  }

  root.setAttribute('data-theme', theme);

  const meta = document.querySelector('meta[name="theme-color"]');

  if (meta) {
    meta.setAttribute('content', THEME_COLORS[theme]);
  }
}

function notify(theme) {
  listeners.forEach((callback) => callback(theme));
}

// theme: 'light' | 'dark' | 'auto' (auto = segue o sistema operacional).
export function setTheme(theme) {
  if (theme !== 'light' && theme !== 'dark' && theme !== 'auto') {
    throw new Error(`Tema inválido: ${theme}`);
  }

  try {
    if (theme === 'auto') {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, theme);
    }
  } catch (error) {
    console.warn('Não foi possível salvar a preferência de tema:', error);
  }

  const applied = theme === 'auto' ? systemTheme() : theme;
  apply(applied, { animate: true });
  notify(applied);
}

// Preferência como o usuário escolheu ('light' | 'dark' | 'auto').
export function getThemePreference() {
  return readChoice() ?? 'auto';
}

// ============================================================
// Cor de destaque (pastéis fortes). Os valores de cor ficam em css/variables.css.
// ============================================================
const ACCENT_KEY = 'hibook-accent';

export const ACCENTS = [
  { value: 'blue', label: 'Azul', color: '#7b9be0' },
  { value: 'red', label: 'Vermelho', color: '#e07f76' },
  { value: 'green', label: 'Verde', color: '#76b593' },
  { value: 'yellow', label: 'Amarelo', color: '#ddba66' },
  { value: 'purple', label: 'Roxo', color: '#a592db' },
  { value: 'pink', label: 'Rosa', color: '#db8aae' },
  { value: 'orange', label: 'Laranja', color: '#e39a6a' },
  { value: 'cyan', label: 'Ciano', color: '#68b4bd' }
];

export function getAccent() {
  try {
    const value = localStorage.getItem(ACCENT_KEY);
    return ACCENTS.some((accent) => accent.value === value) ? value : 'blue';
  } catch (error) {
    return 'blue';
  }
}

export function setAccent(accent) {
  if (!ACCENTS.some((item) => item.value === accent)) {
    throw new Error(`Cor de destaque inválida: ${accent}`);
  }

  try {
    localStorage.setItem(ACCENT_KEY, accent);
  } catch (error) {
    console.warn('Não foi possível salvar a cor de destaque:', error);
  }

  const root = document.documentElement;
  root.classList.add('theme-switching');
  window.setTimeout(() => root.classList.remove('theme-switching'), 350);
  root.setAttribute('data-accent', accent);
}

// Chama callback(tema) sempre que o tema mudar. Retorna a função para cancelar.
export function onThemeChange(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

// Liga os "ouvintes" globais (uma única vez):
// - o sistema operacional mudou de tema e o usuário não escolheu nenhum;
// - o tema foi trocado em outra aba aberta do app.
export function startThemeSync() {
  if (started) {
    return;
  }

  started = true;

  apply(getTheme(), { animate: false });

  systemQuery.addEventListener('change', () => {
    if (!hasExplicitChoice()) {
      const theme = systemTheme();
      apply(theme, { animate: true });
      notify(theme);
    }
  });

  window.addEventListener('storage', (event) => {
    if (event.key === ACCENT_KEY) {
      document.documentElement.setAttribute('data-accent', getAccent());
    }

    if (event.key === STORAGE_KEY) {
      const theme = getTheme();
      apply(theme, { animate: true });
      notify(theme);
    }
  });
}
