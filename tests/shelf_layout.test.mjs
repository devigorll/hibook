// Arrumação da estante: prateleiras por situação, pilhas de livros deitados e espessura.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupShelves, arrangeShelf, spineWidth, SPINE_MIN, SPINE_MAX } from '../public/js/views/shelf_layout.js';
import { colorSortKey, compareColorKeys } from '../public/js/views/spine_color.js';

test('espessura: cresce com as páginas, com mínimo para o título e máximo', () => {
  assert.equal(spineWidth(20), SPINE_MIN);
  assert.equal(spineWidth(5000), SPINE_MAX);
  const thin = spineWidth(120);
  const mid = spineWidth(400);
  const thick = spineWidth(1000);
  assert.ok(thin < mid && mid < thick);
  // um calhamaço tem pelo menos o dobro da espessura de um livro fino
  assert.ok(thick >= thin * 2.4, `${thin} → ${thick}`);
  // sem páginas cadastradas: espessura média e estável por livro
  assert.equal(spineWidth(null, 7), spineWidth(0, 7));
});

test('prateleiras por situação: na ordem certa, sem prateleiras vazias e sem perder livros', () => {
  const books = [
    { id: 1, s: 'read' },
    { id: 2, s: 'reading' },
    { id: 3, s: 'want' },
    { id: 4, s: 'read' },
    { id: 5, s: 'weird' }
  ];
  const shelves = groupShelves(books, { byStatus: true, statusOf: (b) => b.s });
  assert.deepEqual(shelves.map((s) => s.key), ['reading', 'want', 'read']);
  assert.deepEqual(shelves[2].books.map((b) => b.id), [1, 4]);
  assert.equal(shelves.flatMap((s) => s.books).length, books.length);

  const single = groupShelves(books, { byStatus: false });
  assert.equal(single.length, 1);
  assert.equal(single[0].books.length, 5);
});

test('pilhas: cada livro aparece uma vez, na ordem, e as pilhas respeitam a altura', () => {
  for (const count of [0, 3, 6, 7, 12, 40, 200]) {
    const widths = Array.from({ length: count }, (_, i) => 24 + ((i * 37) % 70));
    const items = arrangeShelf(count, { seedOf: (i) => i * 2654435761, widthOf: (i) => widths[i] });
    const order = items.flatMap((item) => (item.type === 'book' ? [item.index] : item.indices));
    assert.deepEqual(order, Array.from({ length: count }, (_, i) => i), `count=${count}`);

    const stacks = items.filter((item) => item.type === 'stack');
    stacks.forEach((stack) => {
      assert.ok(stack.indices.length >= 2 && stack.indices.length <= 3);
      assert.ok(stack.indices.reduce((sum, i) => sum + widths[i], 0) <= 116);
    });

    if (count < 7) assert.equal(stacks.length, 0);
    if (count >= 40) assert.ok(stacks.length >= 2, `count=${count}`);
    // nunca termina a prateleira com uma pilha
    if (items.length) assert.equal(items[items.length - 1].type, 'book');
  }
});

test('ordenar por cor: círculo cromático e neutros no fim', () => {
  const names = {
    red: 'rgb(180 40 40)',
    orange: 'rgb(200 120 30)',
    green: 'rgb(40 140 70)',
    blue: 'rgb(40 70 170)',
    purple: 'rgb(110 50 160)',
    gray: 'rgb(120 120 122)',
    black: 'rgb(30 30 30)'
  };
  const sorted = Object.entries(names)
    .reverse()
    .sort((a, b) => compareColorKeys(colorSortKey(a[1]), colorSortKey(b[1])))
    .map(([name]) => name);
  assert.deepEqual(sorted, ['red', 'orange', 'green', 'blue', 'purple', 'gray', 'black']);
});
