'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

require('../extension/src/core/registry.js');
require('../extension/src/core/behaviors.js');
const { createBehaviors, createRegistry } = globalThis.YTDB;

function setup(implementations) {
  const errors = [];
  const registry = createRegistry(Object.keys(implementations).map((id) => (
    { id, type: 'behavior', name: id, description: id, defaultEnabled: true }
  )));
  const behaviors = createBehaviors({
    registry, implementations, onError: (id, error) => errors.push(`${id}: ${error.message}`),
  });
  return { behaviors, errors };
}

function recorder(log, id) {
  return { start(page) { log.push(`${id} start ${page}`); return () => log.push(`${id} clean ${page}`); } };
}

test('starts on each navigation, after cleaning up the previous one', () => {
  const log = [];
  const { behaviors } = setup({ fake: recorder(log, 'fake') });
  behaviors.setEnabled({ fake: true });
  assert.deepEqual(log, []);
  behaviors.navigate('home');
  behaviors.navigate('watch');
  assert.deepEqual(log, ['fake start home', 'fake clean home', 'fake start watch']);
});

test('turning it off cleans up once, and turning it on starts it on the current page', () => {
  const log = [];
  const { behaviors } = setup({ fake: recorder(log, 'fake') });
  behaviors.navigate('home');
  assert.deepEqual(log, []);
  behaviors.setEnabled({ fake: true });
  behaviors.setEnabled({ fake: true });
  behaviors.setEnabled({ fake: false });
  behaviors.setEnabled({ fake: false });
  behaviors.navigate('watch');
  assert.deepEqual(log, ['fake start home', 'fake clean home']);
  behaviors.setEnabled({ fake: true });
  assert.deepEqual(log, ['fake start home', 'fake clean home', 'fake start watch']);
});

test('a behavior without cleanup runs on each navigation', () => {
  const pages = [];
  const { behaviors, errors } = setup({ fake: { start: (page) => { pages.push(page); } } });
  behaviors.setEnabled({ fake: true });
  behaviors.navigate('home');
  behaviors.navigate('watch');
  assert.deepEqual(pages, ['home', 'watch']);
  assert.deepEqual(errors, []);
});

test('a failure is reported and does not stop the others', () => {
  const log = [];
  const { behaviors, errors } = setup({
    'bad-start': { start() { throw new Error('start'); } },
    'bad-clean': { start: () => () => { throw new Error('clean'); } },
    good: recorder(log, 'good'),
  });
  behaviors.setEnabled({ 'bad-start': true, 'bad-clean': true, good: true });
  behaviors.navigate('home');
  behaviors.navigate('watch');
  assert.deepEqual(log, ['good start home', 'good clean home', 'good start watch']);
  assert.deepEqual(errors, ['bad-start: start', 'bad-clean: clean', 'bad-start: start']);
});
