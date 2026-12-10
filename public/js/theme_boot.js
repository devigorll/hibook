// Aplica tema e cor de destaque ANTES de a página ser desenhada (evita "piscar").
// Script clássico e externo (não inline) para funcionar com a CSP sem 'unsafe-inline'.
// Mesmas regras de js/services/theme_service.js: escolha salva > tema do sistema; destaque padrão = azul.
(function () {
  var theme = null;
  var accent = null;

  try {
    theme = localStorage.getItem('hibook-theme');
    accent = localStorage.getItem('hibook-accent');
  } catch (error) {
    theme = null;
  }

  if (theme !== 'light' && theme !== 'dark') {
    var prefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
    theme = prefersLight ? 'light' : 'dark';
  }

  var accents = ['blue', 'red', 'green', 'yellow', 'purple', 'pink', 'orange', 'cyan'];

  if (accents.indexOf(accent) === -1) {
    accent = 'blue';
  }

  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.setAttribute('data-accent', accent);

  var meta = document.querySelector('meta[name="theme-color"]');

  if (meta) {
    meta.setAttribute('content', theme === 'light' ? '#ffffff' : '#0e0e10');
  }
})();
