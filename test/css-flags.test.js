'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

require('../extension/src/core/registry.js');
require('../extension/src/core/css-flags.js');
const { createCssFlags, createRegistry } = globalThis.YTDB;

const feature = (id, type, defaultEnabled) => ({ id, type, name: id, description: id, defaultEnabled });
const registry = createRegistry([
  feature('css-on', 'css', true),
  feature('css-off', 'css', false),
  feature('some-behavior', 'behavior', true),
]);
const KEY = 'ytdb-css-flags';

function setup(mirror) {
  const flags = new Set();
  const store = new Map(mirror === undefined ? [] : [[KEY, mirror]]);
  const window = {
    document: {
      documentElement: {
        toggleAttribute: (name, force) => { if (force) flags.add(name); else flags.delete(name); },
      },
    },
    localStorage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value),
    },
  };
  return { cssFlags: createCssFlags({ registry, window }), flags, store, window };
}

test('applies the mirrored features at once', () => {
  const { cssFlags, flags } = setup('["css-off"]');
  cssFlags.applyMirror();
  assert.deepEqual([...flags], ['data-ytdb-css-off']);
});

test('an empty mirror means that everything is off', () => {
  const { cssFlags, flags } = setup('[]');
  cssFlags.applyMirror();
  assert.deepEqual([...flags], []);
});

test('uses the defaults when the mirror is missing or damaged', () => {
  for (const mirror of [undefined, '', '{', 'null', '{"css-off":true}', '"css-off"']) {
    const { cssFlags, flags } = setup(mirror);
    cssFlags.applyMirror();
    assert.deepEqual([...flags], ['data-ytdb-css-on'], String(mirror));
  }
});

test('ignores mirrored values that are not CSS features', () => {
  const { cssFlags, flags } = setup('["unknown","some-behavior",5,"css-on"]');
  cssFlags.applyMirror();
  assert.deepEqual([...flags], ['data-ytdb-css-on']);
});

test('the stored settings correct the flags and the mirror', () => {
  const { cssFlags, flags, store } = setup('["css-on"]');
  cssFlags.applyMirror();
  cssFlags.apply({ 'css-on': false, 'css-off': true, 'some-behavior': true });
  assert.deepEqual([...flags], ['data-ytdb-css-off']);
  assert.equal(store.get(KEY), '["css-off"]');
});

test('works without localStorage', () => {
  const { cssFlags, flags, window } = setup();
  Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } });
  cssFlags.applyMirror();
  assert.deepEqual([...flags], ['data-ytdb-css-on']);
  cssFlags.apply({ 'css-on': false, 'css-off': true });
  assert.deepEqual([...flags], ['data-ytdb-css-off']);
});
