document.addEventListener('DOMContentLoaded', async () => {
  const sidebar = document.getElementById('sidebar');
  const mainContent = document.getElementById('main-content');
  const toggleSidebarBtn = document.getElementById('toggle-sidebar-btn');
  const contentArea = document.getElementById('content-area');
  const pageTitle = document.getElementById('page-title');
  const sidebarListsContainer = document.getElementById('sidebar-lists');
  const sidebarFooter = document.getElementById('sidebar-footer');
  const logoutBtn = document.getElementById('logout-btn');
  const bottomNav = document.getElementById('bottom-nav');
  const newListBtn = document.getElementById('new-list-btn');

  if (!sidebar || !mainContent || !contentArea || !pageTitle || !sidebarListsContainer) {
    console.error('Erro ao iniciar o Hibook: verifique os IDs do HTML.');
    return;
  }

  const mobileQuery = window.matchMedia('(max-width: 768px)');
  const SIDEBAR_KEY = 'hibook-sidebar-collapsed';

  // Módulos (preenchidos depois, quando carregarem).
  let listService = null;
  let bookService = null;
  let authService = null;
  let formView = null;
  let authView = null;
  let modalView = null;
  let galleryView = null;
  let libraryView = null;
  let bookDetailsView = null;
  let noteService = null;
  let quoteService = null;
  let showToast = null;
  let renderSidebarLists = null;
  let modulesReady = false;

  let currentUser = null;

  // Fluxo de recuperação de senha (link enviado por e-mail).
  let recoveryMode = false;      // true enquanto o usuário define a nova senha
  let recoveryExpected = false;  // a URL indica que a página foi aberta por um link de recuperação
  let pendingLinkError = null;   // link inválido/expirado, mostrado na tela de login
  let lastUserId;                // último usuário tratado (evita redesenhar a tela sem necessidade)
  let listsCache = [];           // listas do usuário, já carregadas
  let listCounts = new Map();    // quantidade de livros por lista
  let booksCache = null;         // todos os livros (para "Na sua estante" e contagens)
  let selectedListId = null;     // lista aberta no momento (null = nenhuma)
  let lastView = { type: 'gallery' }; // para onde voltar após editar um livro
  let sidebarListsApi = null;

  // Cada tela nova recebe um número. Se o usuário trocar de tela enquanto
  // algo ainda carrega, o resultado antigo é descartado em vez de desenhar por cima.
  let viewToken = 0;

  function beginView() {
    viewToken += 1;
    return viewToken;
  }

  // Os serviços já devolvem mensagens prontas para o usuário.
  function getErrorMessage(error) {
    return error?.message || 'Ocorreu um erro inesperado.';
  }

  // ============================================================
  // PARTE 1: INTERFACE (não depende de rede)
  // ============================================================
  function refreshIcons() {
    if (window.lucide?.createIcons) {
      window.lucide.createIcons();
    } else if (toggleSidebarBtn && !toggleSidebarBtn.dataset.fallback) {
      // Sem a biblioteca de ícones, mantém o botão visível.
      toggleSidebarBtn.textContent = '☰';
      toggleSidebarBtn.dataset.fallback = 'true';
    }
  }

  // A biblioteca de ícones carrega com "defer": quando chegar, desenha os ícones já na página.
  window.addEventListener('load', refreshIcons);

  function readCollapsed() {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === '1';
    } catch {
      return false;
    }
  }

  function saveCollapsed(value) {
    try {
      localStorage.setItem(SIDEBAR_KEY, value ? '1' : '0');
    } catch {
      // preferência visual: sem localStorage, apenas não é lembrada
    }
  }

  function updateSidebarState() {
    if (mobileQuery.matches) {
      sidebar.classList.remove('collapsed');
      mainContent.classList.remove('expanded');

      const isOpen = sidebar.classList.contains('mobile-open');

      toggleSidebarBtn?.setAttribute('aria-expanded', String(isOpen));
      document.body.classList.toggle('sidebar-open', isOpen);
    } else {
      sidebar.classList.remove('mobile-open');
      document.body.classList.remove('sidebar-open');

      const isCollapsed = sidebar.classList.contains('collapsed');
      mainContent.classList.toggle('expanded', isCollapsed);

      toggleSidebarBtn?.setAttribute('aria-expanded', String(!isCollapsed));
    }
  }

  function closeMobileMenu() {
    if (mobileQuery.matches) {
      sidebar.classList.remove('mobile-open');
      updateSidebarState();
    }
  }

  function openMobileMenu({ focusLists = false } = {}) {
    if (!mobileQuery.matches) return;
    sidebar.classList.add('mobile-open');
    updateSidebarState();

    if (focusLists) {
      sidebarListsContainer.scrollIntoView({ block: 'start' });
      sidebarListsContainer.querySelector('.list-link')?.focus();
    }
  }

  toggleSidebarBtn?.addEventListener('click', () => {
    if (mobileQuery.matches) {
      sidebar.classList.toggle('mobile-open');
    } else {
      sidebar.classList.toggle('collapsed');
      saveCollapsed(sidebar.classList.contains('collapsed'));
    }

    updateSidebarState();
  });

  // Fechar o menu no celular: botão ✕, toque no fundo escuro ou tecla Esc.
  function dismissMobileMenu() {
    if (mobileQuery.matches && sidebar.classList.contains('mobile-open')) {
      sidebar.classList.remove('mobile-open');
      updateSidebarState();
      toggleSidebarBtn?.focus();
    }
  }

  document.getElementById('sidebar-backdrop')?.addEventListener('click', dismissMobileMenu);
  document.getElementById('sidebar-close-btn')?.addEventListener('click', dismissMobileMenu);

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      dismissMobileMenu();
    }
  });

  mobileQuery.addEventListener('change', () => {
    sidebar.classList.remove('mobile-open');
    sidebar.classList.toggle('collapsed', !mobileQuery.matches && readCollapsed());
    updateSidebarState();
  });

  if (!mobileQuery.matches && readCollapsed()) {
    sidebar.classList.add('collapsed');
  }

  // Destaca o item de navegação da tela atual (menu lateral e barra inferior).
  function setActiveNav(viewName) {
    document.querySelectorAll('[data-view]').forEach((item) => {
      const active = item.dataset.view === viewName && item.matches('.menu-item, .bottom-nav-item');
      item.classList.toggle('active', active);

      if (active) {
        item.setAttribute('aria-current', 'page');
      } else {
        item.removeAttribute('aria-current');
      }
    });
  }

  function setTitle(text) {
    pageTitle.textContent = text;
    document.title = text ? `${text} · Hibook` : 'Hibook — Sua biblioteca pessoal';
  }

  // Mensagem simples na área principal (carregando, erro etc.).
  function showMessage(icon, title, text) {
    contentArea.innerHTML = `
      <div class="empty-state">
        <span class="empty-mark" aria-hidden="true"><i data-lucide="${icon}"></i></span>
        <h3></h3>
        <p></p>
      </div>
    `;

    // textContent evita inserir HTML vindo de mensagens de erro.
    contentArea.querySelector('h3').textContent = title;
    contentArea.querySelector('p').textContent = text;
    refreshIcons();
  }

  // Aviso do resultado de uma ação (toast). Sem o módulo, cai num parágrafo no topo da página.
  function showNotice(text, tone = 'error') {
    if (showToast) {
      showToast(text, tone);
      return;
    }

    let noticeElement = contentArea.querySelector('#notice');

    if (!noticeElement) {
      noticeElement = document.createElement('p');
      noticeElement.id = 'notice';
      noticeElement.setAttribute('role', 'status');
      contentArea.prepend(noticeElement);
    }

    noticeElement.textContent = text;
    noticeElement.className = `form-message ${tone === 'error' ? 'error-text' : 'success-text'}`;
  }

  // Avisos para quando um módulo da tela não carregou (o detalhe técnico está no console).
  function showUnavailable(what, file) {
    showMessage('alert-circle', `Não foi possível abrir ${what}`, `Verifique o console (F12) e o arquivo ${file}.`);
  }

  function noticeUnavailable(what) {
    showNotice(`Não foi possível abrir ${what}. Veja o console (F12).`);
  }

  function setSidebarMessage(text, icon = 'folder') {
    const li = document.createElement('li');
    li.className = 'list-empty';

    const i = document.createElement('i');
    i.setAttribute('data-lucide', icon);
    i.setAttribute('aria-hidden', 'true');

    const span = document.createElement('span');
    span.textContent = text;

    li.append(i, span);
    sidebarListsContainer.replaceChildren(li);
    refreshIcons();
  }

  // ============================================================
  // PARTE 2: LISTAS (barra lateral, criar, renomear, excluir, reordenar)
  // ============================================================
  async function loadListCounts() {
    try {
      listCounts = await bookService.getListCounts();
    } catch (error) {
      console.warn('Não foi possível contar os livros das listas:', error);
      listCounts = new Map();
    }
  }

  async function loadSidebarLists() {
    if (!listService) {
      setSidebarMessage('Erro ao carregar listas', 'alert-circle');
      return;
    }

    try {
      const [lists] = await Promise.all([listService.getLists(), loadListCounts()]);
      listsCache = lists;
      drawSidebarLists();
    } catch (error) {
      console.error('Erro ao carregar listas:', error);
      setSidebarMessage(getErrorMessage(error), 'alert-circle');
    }
  }

  function drawSidebarLists() {
    if (listsCache.length === 0) {
      sidebarListsContainer.replaceChildren();
      const li = document.createElement('li');
      li.className = 'list-empty';
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'link-btn';
      button.textContent = 'Criar sua primeira lista';
      button.addEventListener('click', () => createList());
      li.appendChild(button);
      sidebarListsContainer.appendChild(li);
      sidebarListsApi = null;
      return;
    }

    if (!renderSidebarLists) {
      setSidebarMessage('Erro ao carregar listas', 'alert-circle');
      return;
    }

    sidebarListsApi = renderSidebarLists(sidebarListsContainer, {
      lists: listsCache,
      counts: listCounts,
      activeId: selectedListId,
      canReorder: Boolean(listService?.supportsReorder),
      loadBooks: (listId) => bookService.getBooks({ listId }),
      onOpenList: (listId) => {
        if (!canNavigate()) return;
        closeMobileMenu();
        showList(listId);
      },
      onOpenBook: (book) => {
        closeMobileMenu();
        openBookDetails(book);
      },
      onReorder: async (orderedIds) => {
        try {
          await listService.reorderLists(orderedIds);
          const byId = new Map(listsCache.map((list) => [list.id, list]));
          listsCache = orderedIds.map((id) => byId.get(id)).filter(Boolean);
        } catch (error) {
          console.error('Erro ao reordenar listas:', error);
          showNotice(getErrorMessage(error));
          throw error;
        }
      },
      onReorderUnavailable: () =>
        showNotice('Para reordenar as listas, aplique a migração 20261210000000_hibook_v2.sql no Supabase.', 'info'),
      refreshIcons
    });
  }

  async function createList() {
    if (!modalView || !listService || !formView) {
      noticeUnavailable('a criação de lista');
      return;
    }

    closeMobileMenu();

    const nextPosition = listsCache.length;
    let createdList = null;

    const saved = await modalView.editText({
      title: 'Nova lista',
      label: 'Nome da lista',
      initialValue: '',
      placeholder: 'Ex.: Ficção científica',
      confirmText: 'Criar lista',
      maxLength: 60,
      onSubmit: async (name) => {
        try {
          createdList = await listService.createList(name, nextPosition);
        } catch (error) {
          console.error('Erro ao criar lista:', error);
          throw new Error(getErrorMessage(error));
        }
      }
    });

    if (!saved || !createdList) {
      return;
    }

    await loadSidebarLists();
    showNotice(`Lista "${createdList.name}" criada.`, 'success');
  }

  async function renameList(list) {
    if (!modalView || !listService) {
      noticeUnavailable('a janela de edição');
      return;
    }

    const saved = await modalView.editText({
      title: 'Renomear lista',
      label: 'Novo nome',
      initialValue: list.name,
      confirmText: 'Salvar',
      maxLength: 60,
      onSubmit: async (newName) => {
        try {
          await listService.renameList(list.id, newName);
        } catch (error) {
          console.error('Erro ao renomear lista:', error);
          throw new Error(getErrorMessage(error));
        }
      }
    });

    if (!saved) {
      return;
    }

    await loadSidebarLists();
    await showList(list.id);
    showNotice('Lista renomeada.', 'success');
  }

  async function deleteList(list) {
    if (!modalView || !listService) {
      noticeUnavailable('a confirmação');
      return;
    }

    const confirmed = await modalView.confirm({
      title: 'Excluir lista',
      message:
        `A lista "${list.name}" será excluída. ` +
        'Os livros que estão nela não serão apagados: eles apenas deixarão de pertencer a esta lista.',
      confirmText: 'Excluir',
      danger: true
    });

    if (!confirmed) {
      return;
    }

    try {
      await listService.deleteList(list.id);

      selectedListId = null;
      await loadSidebarLists();
      await openView('gallery');
      showNotice(`Lista "${list.name}" excluída.`, 'success');
    } catch (error) {
      console.error('Erro ao excluir lista:', error);
      showNotice(getErrorMessage(error));
    }
  }

  // ============================================================
  // PARTE 3: LIVROS (estante, detalhes, editar, excluir)
  // ============================================================
  // Busca os livros e desenha a estante dentro do container.
  // listId = null traz todos; com listId, só os daquela lista.
  async function loadLibraryInto(container, token, { listId = null, showContinue = false, emptyInfo, actions = null }) {
    if (!bookService || !galleryView || !libraryView) {
      container.textContent = 'Não foi possível carregar a estante. Veja o console (F12).';
      return;
    }

    galleryView.renderLoading(container);

    try {
      const books = await bookService.getBooks({ listId });

      if (!listId) {
        booksCache = books;
      }

      // O usuário já abriu outra tela: descarta este resultado.
      if (token !== viewToken) {
        return;
      }

      libraryView.render(container, {
        books,
        onOpen: openBookDetails,
        refreshIcons,
        showContinue,
        emptyInfo,
        actions
      });
    } catch (error) {
      if (token !== viewToken) {
        return;
      }

      console.error('Erro ao carregar livros:', error);

      galleryView.renderError(container, getErrorMessage(error), () =>
        loadLibraryInto(container, token, { listId, showContinue, emptyInfo, actions })
      );
      refreshIcons();
    }
  }

  function openBookDetails(book, { initialTab } = {}) {
    if (!bookDetailsView || !bookService) {
      noticeUnavailable('os detalhes');
      return;
    }

    const bookListNames = (book.book_lists ?? [])
      .map((link) => listsCache.find((list) => list.id === link.list_id)?.name)
      .filter(Boolean);

    bookDetailsView.open({
      book,
      listNames: bookListNames,
      onRate: (targetBook, rating) => bookService.setRating(targetBook.id, rating),
      onSaveProgress: (targetBook, page) => saveProgress(targetBook, page),
      onSetStatus: (targetBook, state) => bookService.setReadingState(targetBook, state),
      onToggleFavorite: (targetBook, value) => bookService.setFavorite(targetBook.id, value),
      onSaveReview: (targetBook, text) => bookService.setReview(targetBook.id, text),
      notesApi: noteService
        ? {
            list: (targetBook) => noteService.getNotes(targetBook.id),
            create: (targetBook, noteData) => noteService.createNote(targetBook, noteData),
            update: (targetBook, note, noteData) => noteService.updateNote(targetBook, note, noteData),
            remove: (note) => noteService.deleteNote(note.id)
          }
        : null,
      quotesApi: quoteService
        ? {
            list: (targetBook) => quoteService.getQuotes(targetBook.id),
            create: (targetBook, data) => quoteService.createQuote(targetBook, data),
            update: (targetBook, quote, data) => quoteService.updateQuote(targetBook, quote, data),
            remove: (quote) => quoteService.deleteQuote(quote.id)
          }
        : null,
      initialTab,
      confirmDelete: modalView ? (dialogOptions) => modalView.confirm(dialogOptions) : null,
      onEdit: showEditBook,
      onDelete: deleteBook,
      // Se algo mudou, a tela atual é redesenhada com os dados novos.
      onClose: ({ changed }) => {
        if (changed) {
          sidebarListsApi?.invalidate();
          if (lastView.type === 'gallery' || lastView.type === 'list') {
            refreshCurrentView();
          } else if (lastView.type === 'quotes') {
            quotesPage?.reload();
          }
        }
      }
    });
  }

  // Redesenha a tela em que o usuário estava (estante geral, uma lista ou citações).
  function refreshCurrentView() {
    if (lastView.type === 'list' && listsCache.some((list) => list.id === lastView.listId)) {
      return showList(lastView.listId);
    }

    if (lastView.type === 'quotes') {
      return openView('quotes');
    }

    return openView('gallery');
  }

  function showEditBook(book) {
    beginView();
    setTitle('Editar livro');
    setActiveNav(null);

    if (!formView || typeof formView.renderEditBookForm !== 'function') {
      showUnavailable('o formulário', 'js/views/form_view.js');
      return;
    }

    try {
      formView.renderEditBookForm(contentArea, {
        book,
        lists: listsCache,
        onCancel: () => refreshCurrentView(),
        onSaved: async () => {
          await Promise.all([refreshCurrentView(), loadSidebarLists()]);
          showNotice('Livro atualizado.', 'success');
        }
      });

      refreshIcons();
      window.scrollTo({ top: 0 });
    } catch (error) {
      console.error('Erro ao renderizar o formulário de edição:', error);
      showMessage('alert-circle', 'Erro ao abrir o formulário', error?.message || 'Veja o console (F12).');
    }
  }

  async function deleteBook(book) {
    if (!modalView || !bookService) {
      noticeUnavailable('a confirmação');
      return;
    }

    const confirmed = await modalView.confirm({
      title: 'Excluir livro',
      message: `O livro "${book.title}", a capa e as anotações dele serão excluídos permanentemente.`,
      confirmText: 'Excluir',
      danger: true
    });

    if (!confirmed) {
      return;
    }

    try {
      await bookService.deleteBook(book);

      await Promise.all([refreshCurrentView(), loadSidebarLists()]);
      showNotice(`Livro "${book.title}" excluído.`, 'success');
    } catch (error) {
      console.error('Erro ao excluir livro:', error);
      showNotice(getErrorMessage(error));
    }
  }

  // ============================================================
  // PARTE 3B: LEITURA (sessões, meta anual e estatísticas)
  // ============================================================
  // Carregado sob demanda: sem ele (ou sem a migração), o resto do app segue igual.
  let readingServicePromise = null;

  function getReadingService() {
    readingServicePromise ??= import('./js/services/reading_service.js')
      .then((module) => module.readingService)
      .catch((error) => {
        console.error('Falha ao carregar js/services/reading_service.js:', error);
        readingServicePromise = null;
        return null;
      });
    return readingServicePromise;
  }

  // Salva a página atual e, se ela avançou, registra a leitura do dia (sequência e estatísticas).
  // Ao chegar à última página, o livro passa a "Lido" com a data de término (conta na meta do ano).
  async function saveProgress(book, page, { minutes = null, date = null } = {}) {
    const previous = Number(book.current_page) || 0;
    let updated = await bookService.setCurrentPage(book, page);
    const reached = Number(updated.current_page) || 0;
    const readingService = await getReadingService();

    if (readingService) {
      if (minutes || date) {
        if (reached > previous || minutes) {
          await readingService.logSession({
            bookId: book.id,
            pages: Math.max(reached - previous, 0),
            minutes: minutes || null,
            startPage: previous,
            endPage: reached,
            readOn: date || null
          });
        }
      } else {
        await readingService.logProgress(book.id, previous, reached);
      }
    }

    const total = Number(updated.pages_count) || 0;
    if (total > 0 && reached >= total && previous < total && updated.reading_status !== 'read') {
      try {
        updated = await bookService.setReadingState(updated, {
          status: 'read',
          startedAt: updated.started_at ?? '',
          finishedAt: date || ''
        });
      } catch (error) {
        console.warn('Não foi possível marcar o livro como lido:', error);
      }
    }

    booksCache = null;
    return updated;
  }

  async function showReading() {
    const token = beginView();

    lastView = { type: 'reading' };
    selectedListId = null;
    setTitle('Minha leitura');
    markActiveList();

    const readingService = await getReadingService();
    let statsView = null;

    try {
      ({ statsView } = await import('./js/views/stats_view.js'));
    } catch (error) {
      console.error('Falha ao carregar js/views/stats_view.js:', error);
    }

    if (token !== viewToken) return;

    if (!statsView || !readingService) {
      showUnavailable('as estatísticas', 'js/views/stats_view.js');
      return;
    }

    await statsView.render(contentArea, {
      readingService,
      loadBooks: async () => {
        booksCache = await bookService.getBooks();
        return booksCache;
      },
      logReading: async (book, { page, minutes, date }) => {
        const current = Number(book.current_page) || 0;
        const wanted = page === '' ? current : Number(page);
        const minuteCount = minutes === '' ? null : Number(minutes);

        if (!Number.isInteger(wanted) || wanted < 0) {
          throw new Error('Informe um número de página válido.');
        }
        if (wanted < current) {
          throw new Error(`Você já estava na página ${current}. Para voltar, ajuste o progresso nos detalhes do livro.`);
        }
        if (wanted === current && !minuteCount) {
          throw new Error('Informe a página em que parou ou quantos minutos leu.');
        }
        if (minuteCount !== null && (!Number.isInteger(minuteCount) || minuteCount < 1 || minuteCount > 1440)) {
          throw new Error('Os minutos devem ser um número de 1 a 1440.');
        }

        const updated = wanted > current
          ? await saveProgress(book, wanted, { minutes: minuteCount, date: date || localDate() })
          : (await readingService.logSession({ bookId: book.id, pages: 0, minutes: minuteCount, readOn: date || null }), book);

        sidebarListsApi?.invalidate();
        const done = updated.reading_status === 'read' && book.reading_status !== 'read';
        return {
          message: done
            ? `"${book.title}" concluído! Mais um para a meta.`
            : wanted > current
              ? `Leitura registrada: +${wanted - current} ${wanted - current === 1 ? 'página' : 'páginas'}.`
              : `Leitura registrada: ${minuteCount} min.`
        };
      },
      confirm: (options) => (modalView ? modalView.confirm(options) : Promise.resolve(window.confirm(options.message))),
      notify: (text, tone = 'error') => showNotice(text, tone),
      refreshIcons,
      isCurrent: () => token === viewToken
    });
  }

  function localDate() {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  // Faixa da meta anual no topo da estante (só quando a migração de leitura existe).
  async function mountGoalBanner(token) {
    try {
      const [readingService, { createGoalBanner }] = await Promise.all([
        getReadingService(),
        import('./js/views/stats_view.js')
      ]);
      if (!readingService || token !== viewToken || !booksCache) return;

      const data = await readingService.load();
      if (token !== viewToken) return;

      const banner = createGoalBanner({ books: booksCache, data, onOpen: () => openView('reading') });
      const page = contentArea.querySelector('.library');
      if (!banner || !page) return;

      page.prepend(banner);
      refreshIcons();
    } catch (error) {
      console.warn('Faixa da meta indisponível:', error);
    }
  }

  // ============================================================
  // PARTE 4: TELAS E NAVEGAÇÃO
  // ============================================================
  // Telas de autenticação ocupam a tela toda: sem menu lateral e sem cabeçalho.
  function setAuthMode(isActive) {
    document.body.classList.toggle('auth-mode', isActive);
    contentArea.setAttribute('aria-live', isActive ? 'off' : 'polite');

    if (bottomNav) {
      bottomNav.hidden = isActive;
    }
  }

  // Encerra a tela neutra de carregamento inicial (sem menu) quando já se sabe quem está logado.
  function endBoot() {
    document.body.classList.remove('booting');
  }

  // options: { mode, notice, linkError, onRecoveryFinished } (veja js/views/auth_view.js)
  function showAuth(options = {}) {
    beginView();
    setAuthMode(true);
    setTitle('Entrar');
    setActiveNav(null);

    if (!authView) {
      showUnavailable('o login', 'js/views/auth_view.js');
      return;
    }

    authView.renderAuthForm(contentArea, options);
  }

  // Estante geral: todos os livros do usuário.
  async function showGallery() {
    const token = beginView();

    lastView = { type: 'gallery' };
    selectedListId = null;
    setTitle('Minha estante');
    markActiveList();

    await loadLibraryInto(contentArea, token, {
      showContinue: true,
      emptyInfo: {
        icon: 'library-big',
        title: 'Sua estante está vazia',
        text: 'Adicione o primeiro livro: busque pelo título e a capa e os dados vêm prontos.',
        action: { label: 'Adicionar livro', icon: 'plus', onClick: () => openView('create-book') }
      }
    });

    mountGoalBanner(token);
  }

  function markActiveList() {
    sidebarListsContainer.querySelectorAll('.list-row').forEach((row) => {
      const id = row.closest('.list-node')?.dataset.listId;
      const active = Boolean(selectedListId) && id === selectedListId;
      row.classList.toggle('active', active);
      const link = row.querySelector('.list-link');
      if (active) {
        link?.setAttribute('aria-current', 'page');
      } else {
        link?.removeAttribute('aria-current');
      }
    });
  }

  // Menu "⋯" com Renomear e Excluir (ação destrutiva com menos peso).
  function createListActions(list) {
    const wrap = document.createElement('div');
    wrap.className = 'more-menu';
    wrap.innerHTML = `
      <button type="button" class="btn btn-ghost btn-sm" aria-haspopup="true" aria-expanded="false">
        <i data-lucide="ellipsis" aria-hidden="true"></i><span>Opções da lista</span>
      </button>
      <div class="menu-pop" role="menu" hidden>
        <button type="button" class="menu-pop-item" role="menuitem" data-action="rename">
          <i data-lucide="pencil" aria-hidden="true"></i><span>Renomear</span>
        </button>
        <button type="button" class="menu-pop-item is-danger" role="menuitem" data-action="delete">
          <i data-lucide="trash-2" aria-hidden="true"></i><span>Excluir lista</span>
        </button>
      </div>
    `;

    const toggle = wrap.querySelector('button');
    const menu = wrap.querySelector('.menu-pop');

    const close = () => {
      menu.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
      document.removeEventListener('click', onOutside, true);
    };

    const onOutside = (event) => {
      if (!wrap.contains(event.target)) close();
    };

    toggle.addEventListener('click', () => {
      const open = menu.hidden;
      menu.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));

      if (open) {
        document.addEventListener('click', onOutside, true);
        menu.querySelector('button').focus();
      } else {
        close();
      }
    });

    wrap.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !menu.hidden) {
        event.stopPropagation();
        close();
        toggle.focus();
      }
    });

    wrap.querySelector('[data-action="rename"]').addEventListener('click', () => {
      close();
      renameList(list);
    });
    wrap.querySelector('[data-action="delete"]').addEventListener('click', () => {
      close();
      deleteList(list);
    });

    return wrap;
  }

  // Tela de uma lista: título com o nome, ações e os livros dela.
  async function showList(listId) {
    const list = listsCache.find((item) => item.id === listId);

    if (!list) {
      selectedListId = null;
      return openView('gallery');
    }

    const token = beginView();

    lastView = { type: 'list', listId: list.id };
    selectedListId = list.id;
    setTitle(list.name);
    setActiveNav(null);
    markActiveList();

    await loadLibraryInto(contentArea, token, {
      listId: list.id,
      actions: createListActions(list),
      emptyInfo: {
        icon: 'folder-open',
        title: 'Esta lista ainda não tem livros',
        text: 'Ao adicionar ou editar um livro, marque esta lista para ele aparecer aqui.',
        action: { label: 'Adicionar livro', icon: 'plus', onClick: () => openView('create-book') }
      }
    });
  }

  // Livros que já estão na estante (marca "Na sua estante" nos resultados da busca).
  function ownedIndex() {
    const isbns = new Set();
    const titles = new Set();
    const normalize = (text) => String(text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

    (booksCache ?? []).forEach((book) => {
      if (book.isbn_13) isbns.add(book.isbn_13);
      if (book.isbn_10) isbns.add(book.isbn_10);
      titles.add(normalize(book.title));
    });

    return { isbns, titles };
  }

  async function showCreateBook() {
    const token = beginView();

    lastView = { type: 'create' };
    selectedListId = null;
    setTitle('Adicionar livro');
    markActiveList();

    if (!formView || typeof formView.renderCreateBookForm !== 'function') {
      showUnavailable('o formulário', 'js/views/form_view.js');
      return;
    }

    // Garante listas (campo "Listas") e livros (aviso "Na sua estante").
    const pending = [];
    if (listsCache.length === 0) pending.push(loadSidebarLists());
    if (!booksCache) pending.push(bookService.getBooks().then((books) => { booksCache = books; }).catch(() => {}));
    await Promise.all(pending);

    if (token !== viewToken) {
      return;
    }

    const onCreated = async (book) => {
      booksCache = null;
      await loadSidebarLists();
      showNotice(`"${book.title}" foi adicionado à sua estante.`, 'success');
      await openView('gallery');
    };

    // Formulário (vindo da busca ou manual). Se o módulo de busca falhar, o formulário manual abre direto.
    const openForm = (prefill = null, onBack = null) => {
      formView.renderCreateBookForm(contentArea, {
        lists: listsCache,
        prefill,
        onBack,
        onCancel: () => openView('gallery'),
        onCreated
      });
      refreshIcons();
      window.scrollTo({ top: 0 });
    };

    let searchView = null;

    try {
      ({ bookSearchView: searchView } = await import('./js/views/book_search_view.js'));
    } catch (error) {
      console.error('Busca de livros indisponível:', error);
    }

    if (token !== viewToken) {
      return;
    }

    try {
      if (searchView) {
        searchView.render(contentArea, {
          owned: ownedIndex(),
          onImport: () => openView('import'),
          onManual: (back) => openForm(null, back),
          onSelect: (edition, back) => openForm(edition, back)
        });
        refreshIcons();
      } else {
        openForm();
      }
    } catch (error) {
      console.error('Erro ao abrir "Adicionar livro":', error);
      showMessage('alert-circle', 'Erro ao abrir o formulário', error?.message || 'Veja o console (F12).');
    }
  }

  // Importar biblioteca (Goodreads / Skoob). Carrega livros e listas atuais para ignorar duplicados.
  async function showImport() {
    const token = beginView();

    lastView = { type: 'import' };
    selectedListId = null;
    setTitle('Importar biblioteca');
    markActiveList();
    showMessage('loader', 'Carregando...', 'Conferindo a sua estante.');

    try {
      const [{ importView }, books] = await Promise.all([
        import('./js/views/import_view.js'),
        bookService.getBooks(),
        listsCache.length === 0 ? loadSidebarLists() : null
      ]);

      if (token !== viewToken) return;

      importView.render(contentArea, {
        books,
        lists: listsCache,
        refreshIcons,
        onImported: async () => {
          booksCache = null;
          await loadSidebarLists();
        },
        onDone: () => openView('gallery'),
        onRestart: () => openView('import')
      });
    } catch (error) {
      console.error('Erro ao abrir a importação:', error);
      if (token !== viewToken) return;
      showMessage('alert-circle', 'Não foi possível abrir a importação', getErrorMessage(error));
    }
  }

  // Citações favoritas de todos os livros.
  let quotesPage = null;

  async function showQuotes() {
    const token = beginView();

    lastView = { type: 'quotes' };
    selectedListId = null;
    quotesPage = null;
    setTitle('Citações');
    markActiveList();

    if (!quoteService) {
      showUnavailable('as citações', 'js/services/quote_service.js');
      return;
    }

    try {
      const { quotesView } = await import('./js/views/quotes_view.js');

      if (token !== viewToken) return;

      quotesPage = quotesView.renderPage(contentArea, {
        api: {
          listAll: () => quoteService.getAllQuotes(),
          remove: (quote) => quoteService.deleteQuote(quote.id)
        },
        confirmDelete: modalView ? (dialogOptions) => modalView.confirm(dialogOptions) : null,
        onAddBook: () => openView('gallery'),
        onOpenBook: async (bookId) => {
          try {
            const books = await bookService.getBooks();
            const book = books.find((candidate) => candidate.id === bookId);

            if (book) {
              openBookDetails(book, { initialTab: 'quotes' });
            } else {
              showNotice('Não foi possível encontrar este livro.');
            }
          } catch (error) {
            showNotice(getErrorMessage(error));
          }
        }
      });
      refreshIcons();
    } catch (error) {
      console.error('Erro ao abrir citações:', error);
      showUnavailable('as citações', 'js/views/quotes_view.js');
    }
  }

  async function showSettings() {
    const token = beginView();

    lastView = { type: 'settings' };
    selectedListId = null;
    setTitle('Configurações');
    markActiveList();

    try {
      const { settingsView } = await import('./js/views/settings_view.js');

      if (token !== viewToken) return;

      settingsView.render(contentArea, {
        user: currentUser,
        onLogout: () => authService?.signOut().catch((error) => console.error('Erro ao sair:', error)),
        onImport: () => openView('import'),
        refreshIcons
      });
    } catch (error) {
      console.error('Erro ao abrir configurações:', error);
      showUnavailable('as configurações', 'js/views/settings_view.js');
    }
  }

  // Verifica se já dá para navegar; senão mostra o aviso adequado.
  function canNavigate() {
    if (!modulesReady) {
      showMessage('loader', 'Conectando...', 'Aguarde um instante e tente novamente.');
      closeMobileMenu();
      return false;
    }

    if (!currentUser) {
      showAuth();
      closeMobileMenu();
      return false;
    }

    return true;
  }

  const VIEWS = {
    gallery: showGallery,
    'create-book': showCreateBook,
    import: showImport,
    reading: showReading,
    quotes: showQuotes,
    settings: showSettings
  };

  function openView(viewName) {
    if (!canNavigate()) {
      return;
    }

    const show = VIEWS[viewName];

    if (!show) {
      console.warn('Tela não reconhecida:', viewName);
      return;
    }

    setActiveNav(viewName);
    closeMobileMenu();
    window.scrollTo({ top: 0 });
    return show();
  }

  // Navegação: qualquer botão com data-view (menu lateral, barra inferior, logo).
  document.addEventListener('click', (event) => {
    const viewLink = event.target.closest('[data-view-link]');

    if (viewLink) {
      event.preventDefault();
      openView(viewLink.dataset.viewLink);
      return;
    }

    const target = event.target.closest('#sidebar [data-view], #bottom-nav [data-view]');

    if (target) {
      openView(target.dataset.view);
      return;
    }

    const action = event.target.closest('#bottom-nav [data-action]');

    if (action?.dataset.action === 'open-lists') {
      openMobileMenu({ focusLists: true });
    } else if (action?.dataset.action === 'new-list') {
      if (canNavigate()) createList();
    }
  });

  newListBtn?.addEventListener('click', () => {
    if (canNavigate()) createList();
  });

  logoutBtn?.addEventListener('click', async () => {
    try {
      await authService?.signOut();
    } catch (error) {
      console.error('Erro ao sair:', error);
    }
  });

  // Estado inicial da interface: já responde antes de qualquer rede.
  updateSidebarState();
  setSidebarMessage('Carregando...', 'loader');
  showMessage('loader', 'Conectando...', 'Carregando a biblioteca.');

  // ============================================================
  // PARTE 5: MÓDULOS E AUTENTICAÇÃO (rede)
  // ============================================================
  // Falha com mensagem clara se o carregamento demorar demais.
  function withTimeout(promise, ms, name) {
    let timer;

    const timeoutPromise = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`Tempo esgotado ao carregar ${name}`)),
        ms
      );
    });

    return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
  }

  const loadFailures = [];

  async function loadModule(modulePath, exportName) {
    try {
      const loadedModule = await withTimeout(import(modulePath), 10000, modulePath);
      return loadedModule[exportName] ?? null;
    } catch (error) {
      console.error(`Falha ao carregar ${modulePath}:`, error);
      loadFailures.push(`${modulePath} → ${error?.message || error}`);
      return null;
    }
  }

  // Chamado quando o usuário entra ou sai.
  function handleUserChange(user) {
    currentUser = user;

    endBoot();
    setAuthMode(!user);

    if (sidebarFooter) {
      sidebarFooter.hidden = !user;
    }

    if (logoutBtn) {
      logoutBtn.title = user?.email ? `Sair (${user.email})` : 'Sair';
    }

    if (user) {
      loadSidebarLists();
      openView('gallery');
    } else {
      listsCache = [];
      booksCache = null;
      listCounts = new Map();
      selectedListId = null;
      lastView = { type: 'gallery' };
      setSidebarMessage('Faça login para ver suas listas', 'lock');

      // Se a página foi aberta por um link inválido/expirado, mostra o aviso uma única vez.
      showAuth({ linkError: pendingLinkError });
      pendingLinkError = null;
    }
  }

  // Link de recuperação aberto: mostra a tela de nova senha, sem entrar no app.
  function startRecovery() {
    currentUser = null;

    endBoot();

    if (sidebarFooter) {
      sidebarFooter.hidden = true;
    }

    showAuth({
      mode: 'reset',
      onRecoveryFinished: ({ updated }) => {
        recoveryMode = false;
        lastUserId = null; // a sessão temporária foi encerrada: o próximo login deve ser tratado

        showAuth({
          mode: 'login',
          notice: updated ? 'Senha atualizada com sucesso. Entre com a nova senha.' : null
        });
      }
    });
  }

  // Seletor de tema: usa só arquivos locais (sem rede), então aparece
  // mesmo se o Supabase demorar ou falhar.
  async function mountThemeSwitch() {
    const target = document.getElementById('header-actions');
    const themeView = await loadModule('./js/views/theme_view.js', 'themeView');

    if (target && themeView) {
      target.appendChild(themeView.createSwitch());
    }
  }

  mountThemeSwitch();

  // Descobre (antes de o Supabase carregar e limpar a URL) se a página foi aberta
  // por um link de recuperação de senha ou por um link inválido/expirado.
  const readAuthRedirect = await loadModule('./js/services/auth_redirect.js', 'readAuthRedirect');
  const clearAuthErrorFromUrl = await loadModule('./js/services/auth_redirect.js', 'clearAuthErrorFromUrl');
  const decideAuthEvent = await loadModule('./js/services/auth_redirect.js', 'decideAuthEvent');
  const authRedirect = readAuthRedirect ? readAuthRedirect() : { isRecovery: false, hasError: false };

  if (authRedirect.isRecovery) {
    recoveryExpected = true;
  }

  if (authRedirect.hasError) {
    pendingLinkError = { code: authRedirect.errorCode, description: authRedirect.errorDescription };

    // O link com erro não traz sessão: dá para limpar a URL para o aviso não voltar ao atualizar.
    if (typeof clearAuthErrorFromUrl === 'function') {
      clearAuthErrorFromUrl();
    }
  }

  [
    listService,
    bookService,
    noteService,
    quoteService,
    authService,
    formView,
    authView,
    modalView,
    galleryView,
    libraryView,
    bookDetailsView,
    showToast,
    renderSidebarLists
  ] = await Promise.all([
    loadModule('./js/services/list_service.js', 'listService'),
    loadModule('./js/services/book_service.js', 'bookService'),
    loadModule('./js/services/note_service.js', 'noteService'),
    loadModule('./js/services/quote_service.js', 'quoteService'),
    loadModule('./js/services/auth_service.js', 'authService'),
    loadModule('./js/views/form_view.js', 'formView'),
    loadModule('./js/views/auth_view.js', 'authView'),
    loadModule('./js/views/modal_view.js', 'modalView'),
    loadModule('./js/views/gallery_view.js', 'galleryView'),
    loadModule('./js/views/library_view.js', 'libraryView'),
    loadModule('./js/views/book_details_view.js', 'bookDetailsView'),
    loadModule('./js/views/toast_view.js', 'showToast'),
    loadModule('./js/views/sidebar_lists_view.js', 'renderSidebarLists')
  ]);

  modulesReady = true;

  if (!authService) {
    endBoot();
    setAuthMode(false);
    setSidebarMessage('Erro de conexão', 'alert-circle');
    showMessage(
      'alert-circle',
      'Não foi possível conectar ao Supabase',
      loadFailures[0] || 'Veja o console (F12) para mais detalhes.'
    );
    return;
  }

  authService.onAuthChange((user, authEvent) => {
    // A regra de decisão fica em js/services/auth_redirect.js (testada à parte).
    // Sem ela, cai no comportamento simples: tratar todo evento novo de usuário.
    const decision = decideAuthEvent
      ? decideAuthEvent({ recoveryExpected, recoveryMode, lastUserId }, user, authEvent)
      : { action: 'handle', state: { recoveryExpected, recoveryMode, lastUserId: user?.id ?? null } };

    ({ recoveryExpected, recoveryMode, lastUserId } = decision.state);

    // setTimeout evita chamar o Supabase de dentro do callback de autenticação.
    if (decision.action === 'start-recovery') {
      setTimeout(startRecovery, 0);
    } else if (decision.action === 'handle') {
      setTimeout(() => handleUserChange(user), 0);
    }
  });
});