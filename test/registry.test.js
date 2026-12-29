'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

require('../extension/src/core/registry.js');
const { createRegistry } = globalThis.YTDB;

const entry = (changes = {}) => ({
  id: 'hide-something',
  type: 'css',
  name: 'Hide something',
  description: 'Removes something.',
  defaultEnabled: true,
  ...changes,
});

test('keeps valid entries in order and finds them by type', () => {
  const css = entry();
  const filter = entry({ id: 'low-views', type: 'card-filter', defaultEnabled: false });
  const behavior = entry({ id: 'go2-latest', type: 'behavior' });
  const registry = createRegistry([css, filter, behavior]);
  assert.deepEqual(registry.all(), [css, filter, behavior]);
  assert.deepEqual(registry.byType('css'), [css]);
  assert.deepEqual(registry.byType('card-filter'), [filter]);
  assert.deepEqual(registry.byType('behavior'), [behavior]);
});

test('rejects a repeated ID', () => {
  assert.throws(() => createRegistry([entry(), entry()]), /hide-something.*repeated/);
});

test('rejects an ID that is not kebab-case', () => {
  for (const id of ['', 'Hide', 'hide_x', 'hide x', '-hide', 'hide-', 'hide--x', '2hide', undefined]) {
    assert.throws(() => createRegistry([entry({ id })]), /kebab-case/, `accepted ${id}`);
  }
});

test('rejects an unknown type', () => {
  assert.throws(() => createRegistry([entry({ type: 'script' })]), /hide-something.*type/);
});

test('rejects a missing or blank name or description', () => {
  for (const field of ['name', 'description']) {
    for (const value of [undefined, '', '  ', 5]) {
      assert.throws(() => createRegistry([entry({ [field]: value })]), new RegExp(`hide-something.*${field}`));
    }
  }
});

test('rejects a defaultEnabled that is not a boolean', () => {
  for (const defaultEnabled of [undefined, 'true', 1]) {
    assert.throws(() => createRegistry([entry({ defaultEnabled })]), /hide-something.*defaultEnabled/);
  }
});
