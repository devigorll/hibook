// Arrumação da estante (sem DOM: só dados, fácil de testar).
// - groupShelves: uma prateleira só, ou uma por situação de leitura.
// - arrangeShelf: decide quais livros ficam deitados, empilhados entre os que estão em pé.
// - spineWidth: espessura da lombada pelo número de páginas.

const STATUS_SHELVES = [
  { key: 'reading', label: 'Lendo' },
  { key: 'want', label: 'Quero ler' },
  { key: 'read', label: 'Lidos' },
  { key: 'abandoned', label: 'Abandonados' }
];

// statusOf(book) devolve a situação efetiva. Prateleiras vazias não aparecem.
// A ordem dos livros dentro de cada prateleira é a mesma da lista recebida.
export function groupShelves(books, { byStatus = false, statusOf = () => 'want' } = {}) {
  if (!byStatus) return [{ key: 'all', label: 'Estante', books: [...books] }];

  const shelves = STATUS_SHELVES.map((shelf) => ({ ...shelf, books: [] }));
  const byKey = new Map(shelves.map((shelf) => [shelf.key, shelf]));

  books.forEach((book) => (byKey.get(statusOf(book)) || byKey.get('want')).books.push(book));
  return shelves.filter((shelf) => shelf.books.length > 0);
}

// Espessura (em unidades de px antes da escala da tela). Cresce mais rápido que a raiz
// quadrada, então a diferença entre um livro fino e um calhamaço fica visível; o mínimo
// garante espaço para o título na vertical.
export const SPINE_MIN = 24;
export const SPINE_MAX = 104;

export function spineWidth(pages, seed = 0) {
  const count = Number(pages) || 0;
  if (count <= 0) return 30 + (seed % 12);
  return Math.min(SPINE_MAX, Math.max(SPINE_MIN, Math.round(20 + 0.36 * count ** 0.75)));
}

// Pilhas de livros deitados: aparecem de tempos em tempos em prateleiras com livros
// suficientes, sempre nos mesmos lugares para os mesmos livros (seed).
// Devolve [{ type: 'book', index } | { type: 'stack', indices: [...] }] (índices na lista).
// widthOf(i) dá a espessura do livro i; a pilha não passa de maxStack de altura.
export function arrangeShelf(count, { seedOf = () => 0, widthOf = () => 30, minBooks = 7, maxStack = 116 } = {}) {
  const items = [];

  if (count < minBooks) {
    for (let index = 0; index < count; index += 1) items.push({ type: 'book', index });
    return items;
  }

  let index = 0;
  let nextStack = 3 + (seedOf(0) % 4);

  while (index < count) {
    if (index >= nextStack && count - index > 3) {
      const wanted = 2 + (seedOf(index) % 2);
      const indices = [];
      let height = 0;

      while (indices.length < wanted && index + indices.length < count - 2) {
        const width = widthOf(index + indices.length);
        if (height + width > maxStack) break;
        height += width;
        indices.push(index + indices.length);
      }

      if (indices.length >= 2) {
        items.push({ type: 'stack', indices });
        index += indices.length;
        nextStack = index + 6 + (seedOf(index) % 7);
        continue;
      }

      nextStack = index + 2;
    }

    items.push({ type: 'book', index });
    index += 1;
  }

  return items;
}
