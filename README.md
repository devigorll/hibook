# hibook

Minha biblioteca virtual pessoal. O Hibook é um projeto meu, que eu desenvolvo para organizar as minhas leituras: cadastrar os livros que tenho e os que quero ler, separar tudo em listas, acompanhar o progresso e guardar o que achei de cada um.

🔗 **Acesse:** [hibook.vercel.app](https://hibook.vercel.app)

> O Hibook está em desenvolvimento ativo. Novas funções e ajustes entram com frequência.

![Identidade visual do Hibook](docs/identidade-visual.png)

---

## Identidade visual

- **Logotipo:** wordmark `hibook` em sans geométrica arredondada. O "i" virou um livro inclinado na cor de destaque, como um volume encostado na estante.
- **Tipografia:** [Outfit](https://fonts.google.com/specimen/Outfit) nos títulos e [Inter](https://fonts.google.com/specimen/Inter) nos textos. As duas ficam hospedadas no próprio projeto (`public/fonts`), sem depender de serviços externos.
- **Temas:** escuro (quase preto) e claro (branco com preto), além do modo automático, que segue o sistema.
- **Cor de destaque:** escolhida pelo usuário em **Configurações › Aparência**. São oito opções em tons pastel fortes: azul, vermelho, verde, amarelo, roxo, rosa, laranja e ciano.
- **Ícones:** [Lucide](https://lucide.dev).

## Funcionalidades

- **Conta própria:** cadastro, login e recuperação de senha com o Supabase Auth. Cada usuário vê apenas os próprios livros.
- **Estante:** grade de capas com busca, filtros (lendo, quero ler, lidos, abandonados, favoritos) e ordenação. A faixa "Continuar lendo" mostra os livros em andamento.
- **Modo Estante:** alterna a grade de capas por uma prateleira de lombadas (botão **Capas / Estante**, ao lado da ordenação; a escolha fica salva). Busca, filtros e ordenação valem para os dois modos.
  - Cada lombada recebe a cor predominante da capa cadastrada, ajustada para o título ficar legível; a espessura acompanha o número de páginas. Se o livro tiver **foto da lombada** (campo opcional no cadastro e na edição), ela é usada no lugar.
  - Um painel ao lado (ou abaixo, em telas menores) mostra o livro em destaque: situação, nota, progresso, sinopse, editora, ano e categorias. Ele acompanha o cursor, o teclado ou, no celular, a lombada no centro da estante.
  - Ao escolher uma lombada, o livro sai da estante em 3D e gira até mostrar a capa. Dali dá para passar para os livros vizinhos (setas, teclado ou deslizando o livro), abrir os detalhes de sempre ou devolvê-lo ao lugar.
  - Percorre-se arrastando, deslizando no celular, pelas setas ou pelo teclado (← → Home End; ↑ ↓ trocam de prateleira).
  - **Prateleiras por situação** (Lendo, Quero ler, Lidos, Abandonados) ou uma prateleira só, à escolha (fica salvo). De tempos em tempos alguns livros ficam **deitados, empilhados** entre os que estão em pé; eles também saem da estante em 3D.
  - A espessura vai de um livro fino a um calhamaço com diferença bem visível, com um mínimo que garante espaço para o título.
  - Livros em leitura têm uma **fita marcadora** que desce do topo até o ponto da leitura; os lidos ganham **marcas sutis de uso** (vincos e bordas gastas, diferentes em cada livro).
  - Ordenação **Cor da lombada**: organiza os livros num degradê pelo círculo cromático (vale também para a grade).
  - **Compartilhar**: gera uma imagem da estante (paisagem ou formato stories) para baixar ou enviar pelo menu do aparelho. É feita no navegador, sem link público e sem mudança no banco.
- **Adicionar livro:** busca por título, autor ou ISBN, com dados e capa preenchidos automaticamente. Também dá para cadastrar manualmente; sem imagem, o Hibook gera uma capa com o título.
- **Código de barras:** em **Adicionar livro**, o botão **Ler código de barras** abre a câmera, lê o ISBN da contracapa e já busca a edição. Funciona no iPhone (Safari) e no Android. Sem câmera, dá para tirar uma foto do código.
  - Usa o `BarcodeDetector` do navegador quando existe; no Safari, que não tem, usa o [ZXing](https://github.com/Sec-ant/zxing-wasm) em WebAssembly, hospedado no próprio site (`public/vendor/zxing`, licença MIT) e baixado só quando o leitor é aberto.
- **Importar biblioteca** (Configurações › Importar biblioteca, ou em Adicionar livro): traz os livros de um arquivo CSV.
  - **Goodreads:** o arquivo de *My Books › Import and export › Export Library*. Vêm situação (lido, lendo, quero ler), nota, data de leitura, resenha, favoritos e as estantes personalizadas, que viram listas.
  - **Skoob ou planilha:** o Skoob não tem exportação oficial, então a estante vem por uma planilha salva em CSV, com a coluna **Título** e, se tiver, Autor, ISBN, Editora, Ano, Páginas, Situação (Lido, Lendo, Relendo, Quero ler, Abandonei), Nota, Data de leitura, Resenha, Favorito e Listas. Aceita vírgula ou ponto e vírgula e arquivos do Excel (Windows-1252).
  - Antes de importar, mostra o que é novo e o que já está na estante (mesmo ISBN ou mesmo título sem ISBN); os repetidos são ignorados, então dá para importar o mesmo arquivo de novo.
  - Com ISBN, completa capa, sinopse e categorias pela mesma busca do cadastro; sem capa, o Hibook gera uma com o título. Livros lidos guardam a data do arquivo (não a de hoje).
- **Situação de leitura:** quero ler, lendo, lido ou abandonado, com datas de início e fim.
- **Favoritos, avaliação e resenha pessoal** em cada livro.
- **Progresso de leitura** por página, com barra na capa.
- **Minha leitura** (menu lateral e barra inferior):
  - **Meta anual:** escolha quantos livros quer ler no ano e veja quanto falta, se está à frente ou atrás do ritmo e quantos dias por livro precisa para chegar lá. Uma faixa no topo da estante mostra o andamento.
  - **Sessões e sequência:** ao atualizar a página atual de um livro, a leitura do dia é registrada sozinha. Em **Registrar leitura** dá para anotar também os minutos e o dia. A sequência de dias lendo e um calendário das últimas semanas ficam no topo; chegando à última página, o livro passa a "Lido" com a data de término.
  - **Estatísticas:** páginas e livros por mês, páginas por dia de leitura, páginas por hora, dias por livro, nota média, gêneros e autores favoritos, com seleção de ano.
  - **Retrospectiva do ano:** "Seu ano em livros" vira uma imagem (stories ou post) para baixar ou compartilhar, gerada no navegador.
- **Citações favoritas:** guarde trechos marcantes de cada livro, com a página (aba **Citações** nos detalhes do livro; a página atual da leitura já vem sugerida). A tela **Citações** do menu reúne as de todos os livros, com busca por trecho, livro ou autor, e um botão para copiar a citação já com a fonte.
- **Anotações** por livro e referências externas (Wikipédia, vídeos e resenhas).
- **Listas personalizadas** no menu lateral:
  - cada lista abre e fecha com uma seta e mostra os livros dela;
  - a ordem das listas pode ser mudada arrastando (mouse, toque ou teclado com Alt + setas) e fica salva na conta.
- **Responsivo:** no celular o menu vira gaveta e aparece uma barra de navegação inferior.

## Tecnologias

- **Front-end:** HTML, CSS e JavaScript puro (ES modules), sem framework e sem bundler.
- **Back-end:** [Supabase](https://supabase.com) (PostgreSQL, Auth, Storage e políticas RLS).
- **Funções serverless:** pasta `api/` na Vercel (busca de livros, proxy de capas e referências).
- **Hospedagem:** [Vercel](https://vercel.com), com deploy automático a cada push na branch `master`.

## Estrutura

```text
hibook/
├── api/                     # Funções serverless (Vercel)
├── docs/                    # Imagens da documentação
├── public/                  # Site estático
│   ├── app.js               # Navegação e orquestração das telas
│   ├── index.html
│   ├── css/                 # variables.css (tokens), hibook.css (identidade) e demais estilos
│   ├── fonts/               # Outfit e Inter (licença OFL)
│   ├── img/                 # Favicon e ícones
│   ├── vendor/              # Bibliotecas de terceiros (leitor de código de barras ZXing)
│   └── js/
│       ├── config/          # Cliente Supabase (env.js é gerado e não vai para o Git)
│       ├── services/        # Acesso a dados (livros, listas, notas, tema...)
│       └── views/           # Componentes de interface
├── scripts/                 # Geração do env.js e testes
├── supabase/migrations/     # Alterações do banco (todas aditivas)
├── tests/
└── vercel.json              # Build, cabeçalhos de segurança e CSP
```

## Rodando localmente

Requisitos: Node 18 ou superior e um projeto no Supabase.

1. Crie um arquivo `.env` na raiz:

   ```env
   SUPABASE_URL=https://SEU-PROJETO.supabase.co
   SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
   ```

2. Rode:

   ```bash
   npm run start   # gera public/js/config/env.js e serve a pasta public
   npm run local   # alternativa com as funções da pasta api/ (vercel dev)
   npm test        # testes
   ```

Variáveis opcionais, usadas pelas funções da pasta `api/`: `GOOGLE_BOOKS_API_KEY`, `YOUTUBE_API_KEY`, `BRAVE_SEARCH_API_KEY` e `CONTACT_EMAIL`.

## Usar como app no celular

O Hibook pode ser instalado como app (PWA), com ícone, tela de abertura e funcionamento sem internet.

- **iPhone:** abra o site no Safari, toque em **Compartilhar** e depois em **Adicionar à Tela de Início**.
- **Android:** no Chrome, menu **⋮** e **Instalar app**.

Sem internet, o app abre e mostra a estante, as listas e as capas da última vez que você usou com conexão. Alterações (cadastrar, editar, avaliar) precisam de internet.

Como funciona: `public/sw.js` (service worker) guarda os arquivos do app e as leituras do Supabase; o login nunca passa pelo cache, e os dados guardados são apagados ao sair da conta. A lista de arquivos é gerada no build (`scripts/generate-sw-manifest.mjs`). Ícones e telas de abertura são gerados por `scripts/pwa-images.mjs`.

## Banco de dados

As migrações ficam em `supabase/migrations/` e devem ser aplicadas em ordem, no **SQL Editor** do Supabase:

1. `20260110000000_book_metadata.sql`: metadados bibliográficos dos livros.
2. `20261210000000_hibook_v2.sql`: ordem das listas (`lists.position` e a função `reorder_lists`), situação de leitura, datas, favoritos e resenha.
3. `20261216000000_spine_image.sql`: foto da lombada (`books.spine_path` e `books.spine_url`), usada no Modo Estante. Os catálogos do cadastro (Google Books e Open Library) só oferecem a capa da frente, então a lombada real vem de uma foto enviada pelo usuário, guardada no mesmo bucket das capas.

4. `20261217000000_reading_goals_sessions.sql`: meta de leitura anual (`reading_goals`) e sessões de leitura (`reading_sessions`), usadas em **Minha leitura**. Cria só tabelas novas, com RLS para cada usuário ver apenas os próprios dados.

Todas são **aditivas**: só criam colunas, índices e funções, sem apagar nem alterar dados existentes, e podem ser executadas mais de uma vez com segurança. Enquanto uma delas não for aplicada, o app continua funcionando normalmente; só ficam indisponíveis as funções que dependem dela (por exemplo, reordenar listas ou a foto da lombada), com um aviso explicando o motivo.

## Licenças

- Código: ISC.
- Fontes Outfit e Inter: SIL Open Font License (arquivos em `public/fonts`).

---

Feito por [Igor](https://github.com/devigorll).
