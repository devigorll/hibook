// Tela "Minha leitura": meta anual, sequência de dias, páginas por mês, ritmo,
// gêneros e autores favoritos, sessões recentes e a retrospectiva do ano.
// Também exporta a faixa compacta da meta que aparece no topo da estante.

import { createDialog } from './modal_view.js';
import { setMessage, withBusyButton } from './ui_helpers.js';
import { createCover } from './gallery_view.js';
import { effectiveStatus, authorsText, formatDate } from './book_meta.js';
import {
  MONTHS_SHORT,
  MONTHS_LONG,
  localIso,
  finishedInYear,
  finishedWithoutDate,
  availableYears,
  monthlyPages,
  monthlyBooks,
  topCategories,
  topAuthors,
  streak,
  activityGrid,
  pace,
  goalProgress,
  yearSummary
} from './reading_stats.js';

const number = new Intl.NumberFormat('pt-BR');
const fmt = (n) => number.format(Math.round(n));
const plural = (n, one, many) => `${fmt(n)} ${n === 1 ? one : many}`;
const QUICK_GOALS = [12, 24, 36, 52];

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

function button(className, label, iconName) {
  const node = el('button', className);
  node.type = 'button';
  if (iconName) node.append(icon(iconName));
  node.append(el('span', '', label));
  return node;
}

function card(title, iconName, extraClass = '') {
  const section = el('section', `stats-card ${extraClass}`.trim());
  const head = el('header', 'stats-card-head');
  const h = el('h3', 'stats-card-title');
  if (iconName) h.append(icon(iconName));
  h.append(el('span', '', title));
  head.append(h);
  section.append(head);
  return { section, head };
}

// Anima um número de 0 até o valor (respeita "reduzir movimento").
function countUp(node, value, { duration = 900, format = fmt } = {}) {
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reduce || !value) {
    node.textContent = format(value);
    return;
  }
  const start = performance.now();
  const step = (now) => {
    const t = Math.min((now - start) / duration, 1);
    const eased = 1 - (1 - t) ** 3;
    node.textContent = format(value * eased);
    if (t < 1 && node.isConnected) requestAnimationFrame(step);
  };
  node.textContent = format(0);
  requestAnimationFrame(step);
}

// Duas passagens de quadro: o navegador desenha o estado inicial antes de animar.
const nextFrame = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn));

// ------------------------------------------------------------
// Anel de progresso da meta
// ------------------------------------------------------------
function goalRing(fraction, label, size = 132) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const wrap = el('div', 'goal-ring');
  wrap.style.setProperty('--ring-size', `${size}px`);
  wrap.innerHTML = `
    <svg viewBox="0 0 120 120" aria-hidden="true">
      <circle class="goal-ring-track" cx="60" cy="60" r="${r}"></circle>
      <circle class="goal-ring-fill" cx="60" cy="60" r="${r}"
        stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${c.toFixed(2)}"></circle>
    </svg>
  `;
  const center = el('div', 'goal-ring-center');
  center.append(label);
  wrap.append(center);
  const fill = wrap.querySelector('.goal-ring-fill');
  if (!(fraction > 0)) fill.style.opacity = '0';
  nextFrame(() => {
    fill.style.strokeDashoffset = String(c * (1 - Math.min(Math.max(fraction, 0), 1)));
  });
  return wrap;
}

function paceText(goal) {
  if (goal.complete) return { tone: 'good', text: goal.done > goal.target ? `Meta batida, com ${plural(goal.done - goal.target, 'livro', 'livros')} a mais!` : 'Meta batida!' };
  if (goal.finished) return { tone: 'muted', text: `O ano terminou ${goal.remaining === 1 ? 'a 1 livro' : `a ${goal.remaining} livros`} da meta.` };
  if (goal.diff > 0) return { tone: 'good', text: `${plural(goal.diff, 'livro', 'livros')} à frente do ritmo.` };
  if (goal.diff < 0) return { tone: 'warn', text: `${plural(-goal.diff, 'livro', 'livros')} atrás do ritmo.` };
  return { tone: 'good', text: 'No ritmo certo para bater a meta.' };
}

// ------------------------------------------------------------
// Diálogo: definir a meta
// ------------------------------------------------------------
function openGoalDialog({ year, current, onSave, onRemove }) {
  return new Promise((resolve) => {
    const dialog = createDialog();
    dialog.setAttribute('aria-labelledby', 'goal-dialog-title');
    const form = el('form', 'modal-card goal-dialog');
    form.noValidate = true;

    const title = el('h3', 'modal-title', `Meta de leitura de ${year}`);
    title.id = 'goal-dialog-title';
    const text = el('p', 'modal-text', 'Quantos livros você quer ler neste ano? Contam os livros marcados como lidos com data de término no ano.');

    const field = el('label', 'input-group');
    const input = el('input');
    input.type = 'number';
    input.min = '1';
    input.max = '1000';
    input.step = '1';
    input.inputMode = 'numeric';
    input.required = true;
    input.value = current ? String(current) : '';
    input.placeholder = 'Ex.: 24';
    field.append(el('span', 'field-label', 'Livros no ano'), input);

    const quick = el('div', 'goal-quick');
    quick.setAttribute('aria-label', 'Sugestões');
    QUICK_GOALS.forEach((value) => {
      const chip = el('button', 'goal-chip', `${value} livros`);
      chip.type = 'button';
      chip.addEventListener('click', () => {
        input.value = String(value);
        input.focus();
        paintHint();
      });
      quick.append(chip);
    });

    const hint = el('p', 'field-hint goal-hint');
    const paintHint = () => {
      const n = Number(input.value);
      hint.textContent = Number.isInteger(n) && n > 0
        ? n >= 52 ? `Cerca de ${fmt(n / 52)} por semana.` : `Cerca de 1 livro a cada ${fmt(365 / n)} dias.`
        : '';
    };
    input.addEventListener('input', paintHint);
    paintHint();

    const message = el('p', 'form-message');
    message.setAttribute('role', 'alert');

    const actions = el('div', 'modal-actions');
    const remove = button('btn btn-ghost btn-sm goal-remove', 'Remover meta', 'trash-2');
    remove.hidden = !current;
    const cancel = el('button', 'btn btn-outline', 'Cancelar');
    cancel.type = 'button';
    const save = el('button', 'btn btn-primary');
    save.type = 'submit';
    save.append(el('span', '', 'Salvar meta'));
    actions.append(remove, cancel, save);

    form.append(title, text, field, quick, hint, message, actions);
    dialog.append(form);

    let result = false;

    cancel.addEventListener('click', () => dialog.close());
    remove.addEventListener('click', async () => {
      try {
        await withBusyButton(remove, 'Removendo...', () => onRemove());
        result = true;
        dialog.close();
      } catch (error) {
        setMessage(message, error?.message || 'Não foi possível remover a meta.', 'error');
      }
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (save.disabled) return;
      try {
        await withBusyButton(save, 'Salvando...', () => onSave(Number(input.value)));
        result = true;
        dialog.close();
      } catch (error) {
        setMessage(message, error?.message || 'Não foi possível salvar a meta.', 'error');
        input.focus();
      }
    });

    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(result);
    });

    dialog.showModal();
    window.lucide?.createIcons?.();
    input.focus();
    input.select();
  });
}

// ------------------------------------------------------------
// Diálogo: registrar leitura
// ------------------------------------------------------------
function openLogDialog({ books, preselect = null, onSubmit }) {
  return new Promise((resolve) => {
    const dialog = createDialog();
    dialog.setAttribute('aria-labelledby', 'log-dialog-title');
    const form = el('form', 'modal-card log-dialog');
    form.noValidate = true;

    const title = el('h3', 'modal-title', 'Registrar leitura');
    title.id = 'log-dialog-title';
    const text = el('p', 'modal-text', 'Anote até onde você leu. A página atual do livro é atualizada e o dia entra na sua sequência.');

    // Livros em leitura primeiro; depois os demais (menos os já lidos), por título.
    const order = { reading: 0, want: 1, abandoned: 2, read: 3 };
    const options = [...books]
      .sort((a, b) => order[effectiveStatus(a)] - order[effectiveStatus(b)] || String(a.title).localeCompare(String(b.title), 'pt-BR'));

    const bookField = el('label', 'input-group');
    const select = el('select');
    let group = null;
    let lastGroup = null;
    options.forEach((book) => {
      const status = effectiveStatus(book);
      const label = status === 'reading' ? 'Lendo agora' : status === 'read' ? 'Já lidos' : 'Outros livros';
      if (label !== lastGroup) {
        group = el('optgroup');
        group.label = label;
        select.append(group);
        lastGroup = label;
      }
      const option = el('option', '', book.title);
      option.value = book.id;
      group.append(option);
    });
    const first = preselect ?? options[0];
    if (first) select.value = first.id;
    bookField.append(el('span', 'field-label', 'Livro'), select);

    const row = el('div', 'log-row');
    const pageField = el('label', 'input-group');
    const page = el('input');
    page.type = 'number';
    page.min = '0';
    page.step = '1';
    page.inputMode = 'numeric';
    pageField.append(el('span', 'field-label', 'Parei na página'), page);

    const minutesField = el('label', 'input-group');
    const minutes = el('input');
    minutes.type = 'number';
    minutes.min = '1';
    minutes.max = '1440';
    minutes.step = '1';
    minutes.inputMode = 'numeric';
    minutes.placeholder = 'Opcional';
    minutesField.append(el('span', 'field-label', 'Minutos lendo'), minutes);

    const dateField = el('label', 'input-group');
    const date = el('input');
    date.type = 'date';
    date.value = localIso();
    date.max = localIso();
    dateField.append(el('span', 'field-label', 'Dia'), date);
    row.append(pageField, minutesField, dateField);

    const hint = el('p', 'field-hint log-hint');
    const message = el('p', 'form-message');
    message.setAttribute('role', 'alert');

    const actions = el('div', 'modal-actions');
    const cancel = el('button', 'btn btn-outline', 'Cancelar');
    cancel.type = 'button';
    const save = el('button', 'btn btn-primary');
    save.type = 'submit';
    save.append(el('span', '', 'Registrar'));
    actions.append(cancel, save);

    const selected = () => books.find((book) => book.id === select.value) ?? null;

    // Prepara o campo de página para o livro escolhido.
    function paint() {
      const book = selected();
      const current = Number(book?.current_page) || 0;
      page.value = '';
      page.placeholder = current > 0 ? `Estava na ${current}` : 'Ex.: 42';
      page.min = String(current);
      if (book?.pages_count) page.max = String(book.pages_count);
      else page.removeAttribute('max');
      paintHint();
    }

    // Dica embaixo: onde o usuário estava ou quanto avançou.
    function paintHint() {
      const book = selected();
      if (!book) {
        hint.textContent = '';
        return;
      }
      const current = Number(book.current_page) || 0;
      const n = Number(page.value);
      if (page.value !== '' && Number.isInteger(n) && n > current) {
        const done = book.pages_count && n >= book.pages_count;
        hint.textContent = `+${plural(n - current, 'página', 'páginas')} nesta leitura${done ? ' · livro concluído!' : ''}`;
        return;
      }
      hint.textContent = book.pages_count
        ? `Você estava na página ${current} de ${book.pages_count}.`
        : current > 0 ? `Você estava na página ${current}.` : 'Leitura ainda não iniciada.';
    }

    select.addEventListener('change', () => {
      paint();
      setMessage(message, '');
    });
    page.addEventListener('input', () => {
      paintHint();
      setMessage(message, '');
    });
    paint();

    form.append(title, text, bookField, row, hint, message, actions);
    dialog.append(form);

    let result = null;

    cancel.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (save.disabled) return;
      const book = selected();
      try {
        if (!book) throw new Error('Escolha o livro.');
        await withBusyButton(save, 'Salvando...', async () => {
          result = await onSubmit(book, {
            page: page.value.trim(),
            minutes: minutes.value.trim(),
            date: date.value
          });
        });
        dialog.close();
      } catch (error) {
        setMessage(message, error?.message || 'Não foi possível registrar a leitura.', 'error');
      }
    });

    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(result);
    });

    dialog.showModal();
    (books.length ? page : cancel).focus();
  });
}

// ------------------------------------------------------------
// Blocos da tela
// ------------------------------------------------------------
function goalCard(ctx) {
  const { year, goalTarget, read, available, onEditGoal } = ctx;
  const { section, head } = card(`Meta de ${year}`, 'target', 'goal-card');

  if (available) {
    const edit = button('btn btn-ghost btn-sm', goalTarget ? 'Alterar' : 'Definir', goalTarget ? 'pencil' : 'plus');
    edit.addEventListener('click', onEditGoal);
    head.append(edit);
  }

  const body = el('div', 'goal-body');

  if (!goalTarget) {
    const count = el('strong', 'goal-big');
    countUp(count, read.length);
    const label = el('div', 'goal-ring-label');
    label.append(count, el('span', '', read.length === 1 ? 'livro lido' : 'livros lidos'));
    body.append(goalRing(0, label));

    const side = el('div', 'goal-side');
    side.append(
      el('p', 'goal-headline', available ? 'Quantos livros você quer ler este ano?' : `Livros lidos em ${year}`),
      el('p', 'goal-sub', available
        ? 'Escolha um número e o Hibook mostra quanto falta e se você está no ritmo.'
        : 'Para definir uma meta, aplique a migração do banco indicada acima.')
    );
    if (available) {
      const cta = button('btn btn-primary btn-sm', 'Definir meta', 'target');
      cta.addEventListener('click', onEditGoal);
      side.append(cta);
    }
    body.append(side);
    section.append(body);
    return section;
  }

  const goal = goalProgress(read.length, goalTarget, year);
  const count = el('strong', 'goal-big');
  countUp(count, goal.done);
  const label = el('div', 'goal-ring-label');
  label.append(count, el('span', '', `de ${goal.target}`));
  const ring = goalRing(goal.fraction, label);
  ring.classList.toggle('is-complete', goal.complete);
  ring.setAttribute('role', 'img');
  ring.setAttribute('aria-label', `${goal.done} de ${goal.target} livros (${goal.percent}%)`);
  body.append(ring);

  const side = el('div', 'goal-side');
  const status = paceText(goal);
  side.append(
    el('p', 'goal-headline', goal.complete
      ? `${goal.percent}% da meta`
      : `Faltam ${plural(goal.remaining, 'livro', 'livros')}`),
    el('p', `goal-pace is-${status.tone}`, status.text)
  );

  if (!goal.complete && !goal.finished && goal.daysPerBookNeeded) {
    side.append(el('p', 'goal-sub', goal.daysPerBookNeeded > 1
      ? `Para chegar lá: 1 livro a cada ${plural(goal.daysPerBookNeeded, 'dia', 'dias')} até 31/12.`
      : `Para chegar lá: ${plural(goal.remaining, 'livro', 'livros')} em ${plural(goal.daysLeft, 'dia', 'dias')}.`));
  }

  // Marcador do ritmo esperado sobre uma barra linear
  const track = el('div', 'goal-track');
  const fill = el('span', 'goal-track-fill');
  const marker = el('span', 'goal-track-marker');
  marker.title = `Ritmo esperado hoje: ${goal.expected.toFixed(1).replace('.', ',')} livros`;
  marker.style.left = `${Math.min((goal.expected / goal.target) * 100, 100)}%`;
  marker.hidden = goal.finished;
  track.append(fill, marker);
  nextFrame(() => {
    fill.style.width = `${goal.fraction * 100}%`;
  });
  side.append(track);

  body.append(side);
  section.append(body);
  return section;
}

function streakCard(ctx) {
  const { sessions, available, onLog } = ctx;
  const { section } = card('Sequência de leitura', 'flame', 'streak-card');
  const info = streak(sessions);

  const top = el('div', 'streak-top');
  const flame = el('span', `streak-flame${info.alive ? ' is-alive' : ''}`);
  flame.append(icon('flame'));
  const numbers = el('div', 'streak-numbers');
  const big = el('strong', 'streak-big');
  countUp(big, info.current, { duration: 700 });
  const unit = el('span', 'streak-unit', info.current === 1 ? 'dia seguido' : 'dias seguidos');
  numbers.append(big, unit);
  top.append(flame, numbers);

  const status = el('p', 'streak-status');
  if (!available) {
    status.textContent = 'Disponível depois de aplicar a migração do banco.';
  } else if (info.readToday) {
    status.textContent = 'Você já leu hoje. Volte amanhã para continuar.';
    status.classList.add('is-good');
  } else if (info.alive) {
    status.textContent = 'Leia hoje para não perder a sequência.';
    status.classList.add('is-warn');
  } else {
    status.textContent = 'Registre uma leitura para começar uma sequência.';
  }

  const best = el('p', 'streak-best');
  best.append(icon('trophy'), el('span', '', `Recorde: ${plural(info.longest, 'dia', 'dias')}`));

  // Calendário das últimas semanas
  const columns = activityGrid(sessions, localIso(), window.matchMedia?.('(max-width: 480px)').matches ? 14 : 18);
  const grid = el('div', 'activity-grid');
  grid.setAttribute('role', 'img');
  const activeDays = columns.flat().filter((cell) => cell.read && !cell.future).length;
  grid.setAttribute('aria-label', `Dias com leitura nas últimas ${columns.length} semanas: ${activeDays}`);
  columns.forEach((column, w) => {
    const col = el('div', 'activity-col');
    column.forEach((cell) => {
      const dot = el('span', `activity-cell lv-${cell.level}${cell.future ? ' is-future' : ''}`);
      dot.style.setProperty('--d', `${w * 18}ms`);
      if (!cell.future) dot.title = `${formatDate(cell.date)}: ${cell.read ? (cell.pages ? plural(cell.pages, 'página', 'páginas') : 'leitura registrada') : 'sem leitura'}`;
      col.append(dot);
    });
    grid.append(col);
  });

  const legend = el('div', 'activity-legend');
  legend.append(el('span', '', 'menos'));
  [0, 1, 2, 3, 4].forEach((lv) => legend.append(el('span', `activity-cell lv-${lv}`)));
  legend.append(el('span', '', 'mais'));

  const foot = el('div', 'streak-foot');
  foot.append(best);
  if (available) {
    const log = button('btn btn-outline btn-sm', 'Registrar leitura', 'plus');
    log.addEventListener('click', () => onLog());
    foot.append(log);
  }

  section.append(top, status, grid, legend, foot);
  return section;
}

function monthChart(ctx) {
  const { books, sessions, year } = ctx;
  const { section, head } = card('Leitura por mês', 'chart-column', 'month-card');

  const switcher = el('div', 'segmented segmented-sm');
  switcher.setAttribute('role', 'radiogroup');
  switcher.setAttribute('aria-label', 'Medida do gráfico');
  const modes = [
    { value: 'pages', label: 'Páginas' },
    { value: 'books', label: 'Livros' }
  ];
  const modeButtons = modes.map((mode) => {
    const b = el('button', 'segmented-option', mode.label);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.dataset.value = mode.value;
    switcher.append(b);
    return b;
  });
  head.append(switcher);

  const total = el('p', 'month-total');
  const chart = el('div', 'month-chart');
  const tip = el('div', 'chart-tip');
  tip.hidden = true;
  chart.append(tip);
  const bars = el('div', 'month-bars');
  chart.append(bars);
  section.append(total, chart);

  const today = localIso();
  const isCurrentYear = Number(today.slice(0, 4)) === year;
  const currentMonth = Number(today.slice(5, 7)) - 1;
  const data = { pages: monthlyPages(books, sessions, year), books: monthlyBooks(books, year) };
  let mode = 'pages';

  function draw() {
    modeButtons.forEach((b) => {
      const active = b.dataset.value === mode;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-checked', String(active));
    });

    const values = data[mode];
    const sum = values.reduce((a, b) => a + b, 0);
    const max = Math.max(...values, 1);
    const peak = values.indexOf(Math.max(...values));
    const unit = mode === 'pages' ? ['página', 'páginas'] : ['livro', 'livros'];
    total.textContent = sum
      ? `${plural(sum, unit[0], unit[1])} em ${year}${peak >= 0 && values[peak] ? ` · mês mais forte: ${MONTHS_LONG[peak]}` : ''}`
      : `Nenhum registro em ${year} ainda.`;

    bars.replaceChildren();
    values.forEach((value, i) => {
      const future = isCurrentYear && i > currentMonth;
      const col = el('div', `month-col${future ? ' is-future' : ''}${isCurrentYear && i === currentMonth ? ' is-current' : ''}`);
      col.tabIndex = future ? -1 : 0;
      const label = `${MONTHS_LONG[i]}: ${plural(value, unit[0], unit[1])}`;
      col.setAttribute('aria-label', label);
      col.dataset.tip = label;
      const slot = el('div', 'month-slot');
      const bar = el('span', 'month-bar');
      bar.style.setProperty('--h', `${(value / max) * 100}%`);
      bar.style.setProperty('--d', `${i * 35}ms`);
      if (!value) bar.classList.add('is-empty');
      // rótulo só no pico (os demais aparecem ao passar o mouse)
      if (i === peak && value) slot.append(el('span', 'month-peak', fmt(value)));
      slot.append(bar);
      col.append(slot, el('span', 'month-label', MONTHS_SHORT[i]));
      bars.append(col);
    });

    bars.classList.remove('is-in');
    nextFrame(() => bars.classList.add('is-in'));
  }

  const showTip = (col) => {
    if (!col?.dataset.tip) {
      tip.hidden = true;
      return;
    }
    tip.textContent = col.dataset.tip.replace(/^./, (c) => c.toUpperCase());
    tip.hidden = false;
    const box = chart.getBoundingClientRect();
    const r = col.getBoundingClientRect();
    const x = Math.min(Math.max(r.left - box.left + r.width / 2, 60), box.width - 60);
    tip.style.left = `${x}px`;
  };

  bars.addEventListener('pointerover', (event) => showTip(event.target.closest('.month-col:not(.is-future)')));
  bars.addEventListener('pointerleave', () => { tip.hidden = true; });
  bars.addEventListener('focusin', (event) => showTip(event.target.closest('.month-col')));
  bars.addEventListener('focusout', () => { tip.hidden = true; });

  switcher.addEventListener('click', (event) => {
    const b = event.target.closest('[data-value]');
    if (!b || b.dataset.value === mode) return;
    mode = b.dataset.value;
    draw();
  });

  draw();
  return section;
}

function paceTiles(ctx) {
  const { books, sessions, year, read } = ctx;
  const p = pace(books, sessions, year);
  const rated = read.filter((b) => Number.isInteger(b.rating) && b.rating > 0);
  const avgRating = rated.length ? rated.reduce((s, b) => s + b.rating, 0) / rated.length : null;

  const tiles = [
    { icon: 'book-open-check', label: 'Livros lidos', value: read.length, text: fmt(read.length) },
    { icon: 'file-text', label: 'Páginas lidas', value: p.totalPages, text: fmt(p.totalPages) },
    { icon: 'gauge', label: 'Páginas por dia de leitura', value: p.pagesPerActiveDay, text: p.pagesPerActiveDay === null ? '—' : fmt(p.pagesPerActiveDay), sub: p.activeDays ? plural(p.activeDays, 'dia com leitura', 'dias com leitura') : 'Registre leituras para calcular' },
    { icon: 'calendar-range', label: 'Dias por livro', value: p.daysPerBook, text: p.daysPerBook === null ? '—' : fmt(p.daysPerBook), sub: p.daysPerBook === null ? 'Precisa das datas de início e fim' : 'em média, do início ao fim' },
    { icon: 'timer', label: 'Páginas por hora', value: p.pagesPerHour, text: p.pagesPerHour === null ? '—' : fmt(p.pagesPerHour), sub: p.pagesPerHour === null ? 'Anote os minutos ao registrar' : `${fmt(p.minutesTotal / 60)} h lendo no ano` },
    { icon: 'star', label: 'Nota média', value: avgRating, text: avgRating === null ? '—' : avgRating.toFixed(1).replace('.', ','), sub: rated.length ? `de ${plural(rated.length, 'livro avaliado', 'livros avaliados')}` : 'Avalie os livros lidos' }
  ];

  if (p.last30 !== null) {
    tiles.splice(3, 0, { icon: 'activity', label: 'Últimos 30 dias', value: p.last30, text: fmt(p.last30), sub: 'páginas' });
  }

  const section = el('section', 'stats-tiles');
  section.setAttribute('aria-label', 'Ritmo de leitura');
  tiles.forEach((tile, i) => {
    const box = el('div', 'stat-tile');
    box.style.setProperty('--d', `${i * 40}ms`);
    const top = el('div', 'stat-tile-label');
    top.append(icon(tile.icon), el('span', '', tile.label));
    const value = el('strong', 'stat-tile-value');
    if (typeof tile.value === 'number' && Number.isInteger(tile.value)) countUp(value, tile.value);
    else value.textContent = tile.text;
    box.append(top, value);
    if (tile.sub) box.append(el('span', 'stat-tile-sub', tile.sub));
    section.append(box);
  });
  return section;
}

function rankingCard(title, iconName, items, emptyText) {
  const { section } = card(title, iconName, 'rank-card');
  if (!items.length) {
    section.append(el('p', 'stats-empty', emptyText));
    return section;
  }
  const max = items[0].count;
  const list = el('ol', 'rank-list');
  items.forEach((item, i) => {
    const li = el('li', 'rank-item');
    li.style.setProperty('--d', `${i * 60}ms`);
    const name = el('span', 'rank-name', item.name);
    name.title = item.name;
    const count = el('span', 'rank-count', plural(item.count, 'livro', 'livros'));
    const bar = el('span', 'rank-bar');
    const fill = el('span', 'rank-fill');
    fill.style.setProperty('--w', `${(item.count / max) * 100}%`);
    bar.append(fill);
    li.append(el('span', 'rank-pos', String(i + 1)), name, count, bar);
    list.append(li);
  });
  section.append(list);
  nextFrame(() => list.classList.add('is-in'));
  return section;
}

function retroCard(ctx) {
  const { year, books, sessions, goalTarget, onOpenRetro } = ctx;
  const summary = yearSummary(books, sessions, year, { target: goalTarget });
  const section = el('section', 'stats-card retro-card');
  const text = el('div', 'retro-text');
  text.append(
    el('p', 'retro-kicker', 'Retrospectiva'),
    el('h3', 'retro-title', `Seu ${year} em livros`),
    el('p', 'retro-sub', summary.count
      ? `${plural(summary.count, 'livro', 'livros')}, ${plural(summary.pages, 'página', 'páginas')}${summary.genres[0] ? ` e muito ${summary.genres[0].name}` : ''}. Gere uma imagem para guardar ou compartilhar.`
      : 'Quando você terminar livros este ano, eles aparecem aqui num resumo para compartilhar.')
  );
  const open = button('btn btn-primary', 'Ver retrospectiva', 'sparkles');
  open.disabled = !summary.count;
  open.addEventListener('click', () => onOpenRetro(summary));

  // Mini mosaico de capas
  const covers = el('div', 'retro-covers');
  covers.setAttribute('aria-hidden', 'true');
  summary.books.slice(0, 5).forEach((book, i) => {
    const cover = createCover(book, { showProgress: false });
    cover.style.setProperty('--i', String(i));
    covers.append(cover);
  });

  text.append(open);
  section.append(text, covers);
  return section;
}

function sessionsCard(ctx) {
  const { sessions, booksById, year, onDeleteSession } = ctx;
  const { section } = card('Sessões recentes', 'history', 'sessions-card');
  const recent = sessions.filter((s) => Number(String(s.read_on).slice(0, 4)) === year).slice(0, 8);

  if (!recent.length) {
    section.append(el('p', 'stats-empty', 'Nenhuma sessão registrada neste ano. Ao atualizar a página atual de um livro, a leitura do dia entra aqui.'));
    return section;
  }

  const list = el('ul', 'session-list');
  recent.forEach((session) => {
    const book = booksById.get(session.book_id);
    const li = el('li', 'session-item');
    const date = el('span', 'session-date', formatDate(session.read_on).slice(0, 5));
    const info = el('span', 'session-info');
    info.append(el('span', 'session-book', book?.title ?? 'Livro removido'));
    const bits = [
      session.pages ? `+${plural(session.pages, 'página', 'páginas')}` : null,
      session.end_page ? `até a pág. ${session.end_page}` : null,
      session.minutes ? `${session.minutes} min` : null
    ].filter(Boolean);
    info.append(el('span', 'session-meta', bits.join(' · ')));
    const del = el('button', 'icon-btn icon-btn-sm session-del');
    del.type = 'button';
    del.setAttribute('aria-label', `Apagar sessão de ${formatDate(session.read_on)}`);
    del.title = 'Apagar sessão';
    del.append(icon('x'));
    del.addEventListener('click', () => onDeleteSession(session, li));
    li.append(date, info, del);
    list.append(li);
  });
  section.append(list);
  return section;
}

// ------------------------------------------------------------
// Tela
// ------------------------------------------------------------
export const statsView = {
  // api: {
  //   loadBooks(): Promise<livros>, readingService,
  //   saveProgress(livro, pagina, { date }): Promise<livro>  (atualiza página e situação)
  //   confirm(opcoes), notify(texto, tom), refreshIcons(), isCurrent(): bool
  // }
  async render(container, api) {
    const { readingService, refreshIcons = () => {}, isCurrent = () => true, notify = () => {} } = api;
    const today = localIso();
    const currentYear = Number(today.slice(0, 4));
    let year = currentYear;
    let books = [];
    let data = { available: false, goals: new Map(), sessions: [] };

    container.replaceChildren(el('div', 'stats is-loading'));
    container.firstChild.append(...Array.from({ length: 4 }, () => el('div', 'stats-skeleton')));

    async function load() {
      const [loadedBooks, loadedData] = await Promise.all([
        api.loadBooks(),
        readingService.load().catch((error) => {
          console.error('Erro ao carregar metas e sessões:', error);
          notify(error?.message || 'Não foi possível carregar as sessões de leitura.');
          return { available: false, goals: new Map(), sessions: [], failed: true };
        })
      ]);
      books = loadedBooks;
      data = loadedData;
    }

    try {
      await load();
    } catch (error) {
      if (!isCurrent()) return;
      console.error('Erro ao carregar estatísticas:', error);
      const box = el('div', 'empty-state');
      box.append(el('h3', '', 'Não foi possível carregar suas leituras'), el('p', '', error?.message || 'Tente de novo.'));
      container.replaceChildren(box);
      return;
    }

    if (!isCurrent()) return;

    async function reload() {
      await load();
      if (isCurrent()) draw();
    }

    const onEditGoal = async () => {
      const saved = await openGoalDialog({
        year,
        current: data.goals.get(year) ?? null,
        onSave: async (target) => {
          await readingService.setGoal(year, target);
        },
        onRemove: () => readingService.removeGoal(year)
      });
      if (saved) {
        await reload();
        notify(data.goals.get(year) ? `Meta de ${year}: ${plural(data.goals.get(year), 'livro', 'livros')}.` : 'Meta removida.', 'success');
      }
    };

    const onLog = async (preselect = null) => {
      const candidates = books.filter((b) => effectiveStatus(b) !== 'read' || !b.pages_count || Number(b.current_page) < b.pages_count);
      if (!candidates.length) {
        notify('Adicione um livro à estante para registrar a leitura.', 'info');
        return;
      }
      const result = await openLogDialog({
        books: candidates,
        preselect,
        onSubmit: (book, form) => api.logReading(book, form)
      });
      if (result) {
        await reload();
        notify(result.message, 'success');
      }
    };

    const onDeleteSession = async (session, row) => {
      const ok = await api.confirm({
        title: 'Apagar sessão',
        message: `A sessão de ${formatDate(session.read_on)} será apagada das estatísticas. A página atual do livro não muda.`,
        confirmText: 'Apagar',
        danger: true
      });
      if (!ok) return;
      try {
        await readingService.deleteSession(session.id);
        row.classList.add('is-leaving');
        await new Promise((r) => setTimeout(r, 200));
        await reload();
        notify('Sessão apagada.', 'success');
      } catch (error) {
        notify(error?.message || 'Não foi possível apagar a sessão.');
      }
    };

    const onOpenRetro = async (summary) => {
      try {
        const { openYearReview } = await import('./year_review.js');
        await openYearReview({ summary, refreshIcons });
      } catch (error) {
        console.error('Retrospectiva indisponível:', error);
        notify('Não foi possível abrir a retrospectiva.');
      }
    };

    function draw() {
      const read = finishedInYear(books, year);
      const ctx = {
        year,
        books,
        read,
        sessions: data.sessions,
        available: data.available,
        goalTarget: data.goals.get(year) ?? null,
        booksById: new Map(books.map((b) => [b.id, b])),
        onEditGoal,
        onLog,
        onDeleteSession,
        onOpenRetro
      };

      const page = el('div', 'stats');

      // Barra: ano + ações
      const toolbar = el('div', 'stats-toolbar');
      const years = availableYears(books, data.sessions, currentYear);
      const yearGroup = el('div', 'segmented stats-years');
      yearGroup.setAttribute('role', 'radiogroup');
      yearGroup.setAttribute('aria-label', 'Ano');
      years.slice(0, 6).forEach((y) => {
        const b = el('button', 'segmented-option', String(y));
        b.type = 'button';
        b.setAttribute('role', 'radio');
        const active = y === year;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-checked', String(active));
        b.tabIndex = active ? 0 : -1;
        b.addEventListener('click', () => {
          if (y === year) return;
          year = y;
          draw();
          page.isConnected && container.querySelector(`.stats-years [aria-checked="true"]`)?.focus();
        });
        yearGroup.append(b);
      });
      yearGroup.addEventListener('keydown', (event) => {
        if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        const i = years.indexOf(year) + (event.key === 'ArrowRight' ? 1 : -1);
        if (years[i]) {
          year = years[i];
          draw();
          container.querySelector('.stats-years [aria-checked="true"]')?.focus();
        }
      });

      const actions = el('div', 'stats-actions');
      if (data.available) {
        const log = button('btn btn-primary', 'Registrar leitura', 'plus');
        log.addEventListener('click', () => onLog());
        actions.append(log);
      }
      toolbar.append(yearGroup, actions);
      page.append(toolbar);

      if (!data.available && !data.failed) {
        const notice = el('div', 'stats-notice');
        notice.append(icon('database'));
        const text = el('div');
        text.append(
          el('strong', '', 'Falta um passo no banco de dados'),
          el('p', '', `Para salvar a meta e registrar sessões de leitura (sequência de dias, ritmo), aplique a migração ${readingService.HINT.match(/\S+\.sql/)?.[0] ?? ''} no SQL Editor do Supabase. As estatísticas abaixo já usam os livros que você tem.`)
        );
        notice.append(text);
        page.append(notice);
      }

      const undated = finishedWithoutDate(books);
      if (undated.length && year === currentYear) {
        const tip = el('p', 'stats-tip');
        tip.append(icon('info'), el('span', '', `${plural(undated.length, 'livro lido não tem', 'livros lidos não têm')} data de término e não ${undated.length === 1 ? 'entra' : 'entram'} nas estatísticas. Preencha "Terminei em" nos detalhes do livro.`));
        page.append(tip);
      }

      const top = el('div', 'stats-grid stats-grid-top');
      top.append(goalCard(ctx), streakCard(ctx));
      page.append(top, monthChart(ctx), paceTiles(ctx));

      const ranks = el('div', 'stats-grid');
      ranks.append(
        rankingCard('Gêneros favoritos', 'tags', topCategories(read), 'Os gêneros aparecem quando os livros lidos têm categorias (vêm da busca ao cadastrar).'),
        rankingCard('Autores favoritos', 'feather', topAuthors(read), 'Os autores aparecem quando você termina livros com autor cadastrado.')
      );
      page.append(ranks, retroCard(ctx));
      if (data.available) page.append(sessionsCard(ctx));

      container.replaceChildren(page);
      refreshIcons();
    }

    draw();
  }
};

// ------------------------------------------------------------
// Faixa da meta no topo da estante
// ------------------------------------------------------------
// Devolve o elemento (ou null quando não há o que mostrar).
export function createGoalBanner({ books, data, onOpen }) {
  if (!data?.available) return null;

  const today = localIso();
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const target = data.goals.get(year) ?? null;
  const read = finishedInYear(books, year);
  const info = streak(data.sessions);

  // Em dezembro (e na primeira quinzena de janeiro, para o ano anterior) a faixa convida para a retrospectiva.
  const retroYear = month === 12 ? year : month === 1 && Number(today.slice(8, 10)) <= 15 ? year - 1 : null;
  const retroCount = retroYear ? finishedInYear(books, retroYear).length : 0;

  const banner = el('button', 'goal-banner');
  banner.type = 'button';

  const goal = target ? goalProgress(read.length, target, year) : null;
  const ring = el('span', 'goal-banner-ring');
  ring.style.setProperty('--p', String(goal ? goal.fraction : 0));
  ring.append(icon(goal?.complete ? 'trophy' : 'target'));

  const text = el('span', 'goal-banner-text');
  if (goal) {
    text.append(
      el('strong', '', `${goal.done} de ${goal.target} livros em ${year}`),
      el('span', '', goal.complete ? 'Meta batida! Veja suas estatísticas.' : `Faltam ${plural(goal.remaining, 'livro', 'livros')} · ${paceText(goal).text}`)
    );
  } else {
    text.append(
      el('strong', '', `Qual é a sua meta para ${year}?`),
      el('span', '', 'Defina quantos livros quer ler e acompanhe o ritmo.')
    );
  }

  banner.append(ring, text);

  if (info.current > 0) {
    const flame = el('span', `goal-banner-streak${info.readToday ? ' is-today' : ''}`);
    flame.title = info.readToday ? 'Sequência de dias lendo' : 'Leia hoje para manter a sequência';
    flame.append(icon('flame'), el('span', '', String(info.current)));
    banner.append(flame);
  }

  if (retroYear && retroCount > 0) {
    const retro = el('span', 'goal-banner-retro');
    retro.append(icon('sparkles'), el('span', '', `Retrospectiva ${retroYear}`));
    banner.append(retro);
  }

  banner.append(icon('chevron-right'));
  banner.setAttribute('aria-label', `${text.textContent}. Abrir Minha leitura.`);
  banner.addEventListener('click', onOpen);
  return banner;
}
