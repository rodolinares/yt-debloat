'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

require('../extension/src/core/view-count.js');
const { parseViewCount } = globalThis.YTDB;

const check = (cases) => {
  for (const [text, expected] of cases) assert.equal(parseViewCount(text), expected, JSON.stringify(text));
};

test('reads bare numbers', () => {
  check([['0', 0], ['104', 104], ['999', 999], ['1,234', 1234], ['1K', 1000], ['9.9K', 9900], ['22M', 22e6], ['1.1B', 11e8]]);
});

test('reads numbers followed by "views"', () => {
  check([
    ['No views', 0], ['1 view', 1], ['724 views', 724], ['999 views', 999], ['1K views', 1000], ['1.2K views', 1200],
    ['1,234 views', 1234], ['12,345,678 views', 12345678], ['2.5M views', 25e5],
  ]);
});

test('reads spoken numbers', () => {
  check([['10 thousand views', 1e4], ['2.4 million views', 24e5], ['11 million views', 11e6], ['1 billion views', 1e9]]);
});

test('is exact where decimal arithmetic is not', () => {
  check([['4.6K', 4600], ['1.15M', 115e4], ['8.2 thousand views', 8200]]);
});

test('ignores the kind of space and the letter case', () => {
  check([['\n  724\u00a0views  ', 724], ['1.2k VIEWS', 1200], ['no views', 0]]);
});

test('watching and waiting are not views', () => {
  check([['12 watching', null], ['9.5K watching', null], ['31 watching now', null], ['5 waiting', null]]);
});

test('text that is not certainly a count gives null', () => {
  check([
    ['', null], ['   ', null], [null, null], [undefined, null], ['views', null], ['K views', null],
    ['Premieres 12/30/26, 3:00 PM', null], ['5y ago', null], ['43 min ago', null], ['18:51', null], ['38 videos', null],
    ['104 views · 2 days ago', null], ['over 104 views', null], ['-5', null],
  ]);
});

test('numbers in other formats or languages give null', () => {
  check([
    ['1.234', null], ['1.2', null], ['1.234 views', null], ['1,2K', null], ['1,23', null], ['12,34 views', null], ['1.2345M', null],
    ['724 vistas', null], ['1.234 visualizaciones', null], ['2 mil vistas', null], ['11 Mio. Aufrufe', null],
    ['1.2万 回視聴', null], ['٧٢٤', null], ['Sin vistas', null],
  ]);
});
