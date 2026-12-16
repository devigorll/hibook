// Importar biblioteca: Goodreads (CSV oficial) e Skoob ou planilha (CSV com colunas em português).
// 1) escolhe o arquivo  2) revisa o que é novo e o que já está na estante  3) importa com progresso.

import { parseLibrary, splitDuplicates } from '../services/import_parser.js';
import { importService } from '../services/import_service.js';
import { STATUS_LABELS } from './book_meta.js';

const MAX_FILE = 10 * 1024 * 1024;
const PREVIEW = 8;

const SOURCES = {
  goodreads: {
    label: 'Goodreads',
    icon: 'book-open',
    steps: [
      'No Goodreads, pelo navegador do computador, abra My Books.',
      'No menu lateral, em Tools, clique em Import and export.',
      'Clique em Export Library, espere o link aparecer e baixe o arquivo .csv.',
      'Escolha esse arquivo aqui embaixo.'
    ],
    link: { href: 'https://www.goodreads.com/review/import', label: 'Abrir a página de exportação do Goodreads' }
  },
  skoob: {
    label: 'Skoob ou planilha',
    icon: 'table',
    steps: [
      'O Skoob não oferece um botão de exportar. Dá para trazer a estante por uma planilha (Excel, Google Planilhas ou uma extensão de navegador que gere CSV).',
      'Use uma linha por livro, com a coluna Título e, se tiver, Autor, ISBN, Editora, Ano, Páginas, Situação, Nota, Data de leitura, Resenha, Favorito e Listas.',
      'Situação aceita os nomes do Skoob: Lido, Lendo, Relendo, Quero ler, Abandonei. Favorito: Sim.',
      'Salve como CSV (separado por vírgula ou ponto e vírgula) e escolha o arquivo aqui embaixo.'
    ]
  }
};

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function icon(name) {
  const i = document.createElement('i');
  i.setAttribute('data-lucide', name);
  i.setAttribute('aria-hidden', 'true');
  return i;
}

function button(cls, iconName, label, onClick) {
  const b = el('button', cls);
  b.type = 'button';
  if (iconName) b.appendChild(icon(iconName));
  b.appendChild(el('span', '', label));
  if (onClick) b.addEventListener('click', onClick);
  return b;
}

function checkbox(label, checked, hint) {
  const wrap = el('label', 'check-item imp-option');
  const input = el('input');
  input.type = 'checkbox';
  input.checked = checked;
  const text = el('span');
  text.append(el('strong', '', label));
  if (hint) text.append(el('small', '', hint));
  wrap.append(input, text);
  return { wrap, input };
}

// CSV do Excel em português costuma vir em Windows-1252; o do Goodreads, em UTF-8.
async function readText(file) {
  const buffer = await file.arrayBuffer();

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

const plural = (n, one, many) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;

function recordRow(record, duplicate = false) {
  const row = el('li', 'imp-row');
  const info = el('div', 'imp-row-info');
  info.append(el('strong', '', record.title));
  const facts = [record.authors, record.year, record.isbn13 && `ISBN ${record.isbn13}`].filter(Boolean).join(' · ');
  if (facts) info.append(el('span', '', facts));

  const tags = el('div', 'imp-tags');
  if (duplicate) tags.append(el('span', 'sr-owned', 'Na sua estante'));
  if (record.status) tags.append(el('span', 'sr-tag', STATUS_LABELS[record.status]));
  if (record.rating) tags.append(el('span', 'sr-tag', `${'★'.repeat(record.rating)}`));
  if (record.favorite) tags.append(el('span', 'sr-tag', 'Favorito'));

  row.append(info, tags);
  return row;
}

export const importView = {
  // books: livros atuais (para achar duplicados). lists: listas do usuário.
  // onImported(): livros novos entraram (atualizar estante e listas). onDone(): ir para a estante.
  // onRestart(): abrir a tela de novo (com a estante atualizada). refreshIcons(): redesenha os ícones.
  render(container, { books = [], lists = [], onImported, onDone, onRestart, refreshIcons = () => {} }) {
    let source = 'goodreads';
    let running = null;

    const page = el('div', 'add-book imp');
    const head = el('div', 'add-head');
    head.append(
      el('h3', 'add-title', 'Importar biblioteca'),
      el('p', 'add-text', 'Traga os livros que você já tem no Goodreads ou no Skoob. Livros que já estão na sua estante são ignorados.')
    );

    // --- Origem ---
    const tabs = el('div', 'segmented imp-sources');
    tabs.setAttribute('role', 'tablist');
    const steps = el('div', 'imp-steps');

    const tabButtons = Object.entries(SOURCES).map(([key, info]) => {
      const tab = button('segmented-option', info.icon, info.label, () => {
        source = key;
        paintSource();
      });
      tab.setAttribute('role', 'tab');
      tab.dataset.value = key;
      tabs.appendChild(tab);
      return tab;
    });

    function paintSource() {
      tabButtons.forEach((tab) => {
        const active = tab.dataset.value === source;
        tab.classList.toggle('is-active', active);
        tab.setAttribute('aria-selected', String(active));
      });

      const info = SOURCES[source];
      const list = el('ol', 'imp-step-list');
      info.steps.forEach((text) => list.append(el('li', '', text)));
      steps.replaceChildren(list);

      if (info.link) {
        const a = el('a', 'imp-link', info.link.label);
        a.href = info.link.href;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        steps.append(a);
      }
    }

    // --- Arquivo ---
    const fileInput = el('input');
    fileInput.type = 'file';
    fileInput.accept = '.csv,text/csv,text/plain';
    fileInput.hidden = true;

    const drop = el('div', 'imp-drop');
    drop.append(
      icon('file-up'),
      el('strong', '', 'Escolha o arquivo .csv'),
      el('span', '', 'ou arraste para cá'),
      button('btn btn-primary', 'upload', 'Escolher arquivo', () => fileInput.click()),
      fileInput
    );

    const status = el('p', 'add-status');
    status.setAttribute('role', 'status');
    const review = el('div', 'imp-review');

    page.append(head, tabs, steps, drop, status, review);
    container.replaceChildren(page);
    paintSource();
    refreshIcons();

    const setStatus = (text, isError = false) => {
      status.className = `add-status${isError ? ' error-text' : ''}`;
      status.textContent = text;
    };

    async function handleFile(file) {
      if (!file || running) return;
      review.replaceChildren();

      if (file.size > MAX_FILE) {
        setStatus('O arquivo passa de 10 MB. Confira se é mesmo o CSV da biblioteca.', true);
        return;
      }

      setStatus('Lendo o arquivo…');

      let parsed;

      try {
        parsed = parseLibrary(await readText(file));
      } catch (error) {
        console.error('Erro ao ler o CSV:', error);
        setStatus('Não foi possível ler o arquivo. Ele precisa ser um CSV (texto separado por vírgulas).', true);
        return;
      }

      if (!parsed.format) {
        setStatus('Não encontrei a coluna de título. A primeira linha do arquivo precisa ter os nomes das colunas, como Título e Autor.', true);
        return;
      }

      if (parsed.records.length === 0) {
        setStatus('O arquivo não tem nenhum livro com título.', true);
        return;
      }

      if (parsed.format === 'goodreads') source = 'goodreads';
      paintSource();
      setStatus('');
      showReview(parsed, file.name);
    }

    fileInput.addEventListener('change', () => handleFile(fileInput.files[0]));
    drop.addEventListener('dragover', (event) => {
      event.preventDefault();
      drop.classList.add('is-over');
    });
    drop.addEventListener('dragleave', () => drop.classList.remove('is-over'));
    drop.addEventListener('drop', (event) => {
      event.preventDefault();
      drop.classList.remove('is-over');
      handleFile(event.dataTransfer?.files?.[0]);
    });

    function showReview(parsed, fileName) {
      const { fresh, duplicates } = splitDuplicates(parsed.records, books);
      const card = el('section', 'settings-card imp-card');

      card.append(
        el('h4', 'imp-card-title', fileName),
        el(
          'p',
          'imp-summary',
          [
            plural(parsed.records.length, 'livro no arquivo', 'livros no arquivo'),
            plural(fresh.length, 'novo', 'novos'),
            duplicates.length ? `${plural(duplicates.length, 'já está', 'já estão')} na estante (ou repetido no arquivo)` : null,
            parsed.skipped ? plural(parsed.skipped, 'linha sem título ignorada', 'linhas sem título ignoradas') : null
          ].filter(Boolean).join(' · ')
        )
      );

      if (fresh.length === 0) {
        card.append(el('p', 'settings-text', 'Todos os livros deste arquivo já estão na sua estante. Nada a importar.'));
        review.replaceChildren(card);
        return;
      }

      const list = el('ul', 'imp-list');
      fresh.slice(0, PREVIEW).forEach((record) => list.append(recordRow(record)));
      card.append(list);

      if (fresh.length > PREVIEW) {
        card.append(el('p', 'imp-more', `e mais ${plural(fresh.length - PREVIEW, 'livro', 'livros')}.`));
      }

      if (duplicates.length) {
        const details = el('details', 'sr-details imp-dupes');
        details.append(el('summary', '', `Ver os ${plural(duplicates.length, 'ignorado', 'ignorados')}`));
        const dl = el('ul', 'imp-list');
        duplicates.slice(0, 50).forEach((record) => dl.append(recordRow(record, true)));
        details.append(dl);
        card.append(details);
      }

      const withIsbn = fresh.filter((r) => r.isbn13).length;
      const enrich = checkbox(
        'Completar capa e dados pelo ISBN',
        withIsbn > 0,
        withIsbn
          ? `${plural(withIsbn, 'livro tem', 'livros têm')} ISBN. Busca capa, sinopse e categorias nos catálogos. Deixa a importação mais lenta.`
          : 'Nenhum livro do arquivo tem ISBN; todos ganham a capa gerada com o título.'
      );
      enrich.input.disabled = withIsbn === 0;

      const listNames = [...new Set(fresh.flatMap((r) => r.lists))];
      const existing = new Set(lists.map((l) => l.name.toLowerCase()));
      const newLists = listNames.filter((n) => !existing.has(n.toLowerCase()));
      const listOption = checkbox(
        'Colocar os livros nas listas do arquivo',
        listNames.length > 0,
        listNames.length
          ? `${listNames.slice(0, 6).join(', ')}${listNames.length > 6 ? '…' : ''}${newLists.length ? ` (${plural(newLists.length, 'lista nova', 'listas novas')})` : ''}`
          : 'O arquivo não tem estantes personalizadas.'
      );
      listOption.input.disabled = listNames.length === 0;

      const options = el('div', 'imp-options');
      options.append(enrich.wrap, listOption.wrap);

      const actions = el('div', 'form-actions');
      const start = button('btn btn-primary', 'download', `Importar ${plural(fresh.length, 'livro', 'livros')}`);
      actions.append(start);

      card.append(options, actions);
      review.replaceChildren(card);
      refreshIcons();

      start.addEventListener('click', () =>
        runImport(fresh, { enrich: enrich.input.checked, createLists: listOption.input.checked })
      );
    }

    async function runImport(records, { enrich, createLists }) {
      const controller = new AbortController();
      running = controller;
      drop.hidden = true;
      tabs.hidden = true;
      steps.hidden = true;
      setStatus('');

      const card = el('section', 'settings-card imp-card');
      const title = el('h4', 'imp-card-title', 'Importando…');
      const bar = el('div', 'progress-bar imp-bar');
      const fill = el('div', 'progress-fill');
      bar.appendChild(fill);
      bar.setAttribute('role', 'progressbar');
      bar.setAttribute('aria-valuemin', '0');
      bar.setAttribute('aria-valuemax', String(records.length));
      const line = el('p', 'imp-summary');
      line.setAttribute('aria-live', 'polite');
      const current = el('p', 'imp-current');
      const hint = el('p', 'settings-hint', 'Deixe esta tela aberta até terminar. Se parar no meio, os livros já importados continuam na estante.');
      const cancel = button('btn btn-outline', 'square', 'Parar', () => {
        controller.abort();
        cancel.disabled = true;
        current.textContent = 'Parando depois dos livros em andamento…';
      });
      const actions = el('div', 'form-actions');
      actions.append(cancel);
      card.append(title, bar, line, current, hint, actions);
      review.replaceChildren(card);
      refreshIcons();

      const warnLeave = (event) => {
        event.preventDefault();
        event.returnValue = '';
      };
      window.addEventListener('beforeunload', warnLeave);

      let result;

      try {
        result = await importService.run(records, {
          source: source === 'goodreads' ? 'goodreads' : 'skoob',
          enrich,
          createLists,
          existingLists: lists,
          signal: controller.signal,
          onProgress: ({ done, total, ok, failed, current: record }) => {
            fill.style.width = `${Math.round((done / total) * 100)}%`;
            bar.setAttribute('aria-valuenow', String(done));
            line.textContent = `${done.toLocaleString('pt-BR')} de ${total.toLocaleString('pt-BR')}${failed ? ` · ${plural(failed, 'erro', 'erros')}` : ''}`;
            if (record && !controller.signal.aborted) current.textContent = `“${record.title}”`;
          }
        });
      } catch (error) {
        console.error('Erro na importação:', error);
        result = { ok: 0, failed: [], cancelled: false, error };
      } finally {
        window.removeEventListener('beforeunload', warnLeave);
        running = null;
      }

      showResult(result, records.length);
    }

    function showResult({ ok, failed, cancelled, error }, total) {
      const card = el('section', 'settings-card imp-card');
      const titleText = error
        ? 'A importação não começou'
        : cancelled
          ? 'Importação interrompida'
          : failed.length
            ? 'Importação concluída com avisos'
            : 'Importação concluída';
      card.append(el('h4', 'imp-card-title', titleText));

      if (error) {
        card.append(el('p', 'settings-text error-text', error.message || 'Erro desconhecido.'));
      } else {
        card.append(
          el(
            'p',
            'imp-summary',
            [
              `${plural(ok, 'livro importado', 'livros importados')} de ${total.toLocaleString('pt-BR')}`,
              failed.length ? plural(failed.length, 'com erro', 'com erro') : null
            ].filter(Boolean).join(' · ')
          )
        );
      }

      if (failed.length) {
        const details = el('details', 'sr-details imp-dupes');
        details.open = failed.length <= 5;
        details.append(el('summary', '', 'Livros que não entraram'));
        const list = el('ul', 'imp-list');
        failed.slice(0, 100).forEach(({ record, message }) => {
          const row = el('li', 'imp-row');
          const info = el('div', 'imp-row-info');
          info.append(el('strong', '', `${record.title} (linha ${record.line})`), el('span', 'error-text', message));
          row.append(info);
          list.append(row);
        });
        details.append(list);
        card.append(details, el('p', 'settings-hint', 'Você pode importar o mesmo arquivo de novo: os livros que já entraram são ignorados.'));
      }

      const actions = el('div', 'form-actions');
      actions.append(
        button('btn btn-outline', 'file-up', 'Importar outro arquivo', () => onRestart?.()),
        button('btn btn-primary', 'library', 'Ver a estante', () => onDone?.())
      );
      card.append(actions);
      review.replaceChildren(card);
      refreshIcons();

      // Os livros novos precisam aparecer na estante e nos contadores.
      if (ok > 0) onImported?.();
    }
  }
};
