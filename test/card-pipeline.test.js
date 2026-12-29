'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

require('../extension/src/core/registry.js');
require('../extension/src/core/card-pipeline.js');
const { cardLabel, createCardPipeline, createRegistry } = globalThis.YTDB;

const CARD = {
  videoId: 'vid00000001', viewCount: 2400000, viewText: '2.4M', channelId: 'UC1', handle: 'example', channelName: 'Example',
  surface: 'home', severalChannels: false, kind: 'video',
};

// Everything the pipeline does to a card is recorded here.
function fakeElement() {
  const attributes = {};
  return {
    attributes,
    setAttribute: (name, value) => { attributes[name] = value; },
    removeAttribute: (name) => { delete attributes[name]; },
  };
}

function setup(implementations = {}) {
  const errors = [];
  const registry = createRegistry(Object.keys(implementations).map((id) => (
    { id, type: 'card-filter', name: id, description: id, defaultEnabled: true })));
  const pipeline = createCardPipeline({ registry, implementations, onError: (id, error) => errors.push([id, error.message]) });
  const configure = (dryRun, features = Object.fromEntries(Object.keys(implementations).map((id) => [id, true]))) => (
    pipeline.configure({ dryRun, features }));
  configure(true);
  return { configure, element: fakeElement(), errors, pipeline };
}

test('passes the card to the enabled filters only', () => {
  const calls = [];
  const filter = (id, decision) => ({ evaluate: (card, context) => { calls.push([id, card, context]); return decision; } });
  const { configure, element, pipeline } = setup({
    a: filter('a', { action: 'hide', reason: 'few' }), b: filter('b', { action: 'keep', reason: 'fine' }),
  });
  assert.deepEqual(pipeline.apply(element, CARD, { list: 1 }), [
    { id: 'a', action: 'hide', reason: 'few' }, { id: 'b', action: 'keep', reason: 'fine' },
  ]);
  assert.deepEqual(calls, [['a', CARD, { list: 1 }], ['b', CARD, { list: 1 }]]);
  configure(true, { a: false, b: true });
  assert.deepEqual(pipeline.apply(element, CARD).map(({ id }) => id), ['b']);
  configure(true, {});
  assert.deepEqual(pipeline.apply(element, CARD), []);
});

test('a filter that fails or answers nonsense keeps the card, and the others still run', () => {
  const { element, errors, pipeline } = setup({
    a: { evaluate: () => { throw new Error('broken'); } },
    b: { evaluate: () => undefined },
    c: { evaluate: () => ({ action: 'keep', reason: 'fine' }) },
  });
  assert.deepEqual(pipeline.apply(element, CARD), [
    { id: 'a', action: 'keep', reason: 'error' }, { id: 'b', action: 'keep', reason: 'error' }, { id: 'c', action: 'keep', reason: 'fine' },
  ]);
  assert.deepEqual(errors.map(([id]) => id), ['a', 'b']);
});

test('a hide decision changes nothing on the card but the label', () => {
  const { configure, element, pipeline } = setup({ a: { evaluate: () => ({ action: 'hide', reason: 'few' }) } });
  const decisions = pipeline.apply(element, CARD);
  assert.deepEqual(element.attributes, { 'data-ytdb-label': cardLabel(CARD, decisions) });
  assert.match(element.attributes['data-ytdb-label'], /\na: WOULD HIDE · few$/);
  configure(false);
  pipeline.apply(element, CARD);
  assert.deepEqual(element.attributes, {});
});

test('clearing a card removes its label', () => {
  const { element, pipeline } = setup();
  pipeline.apply(element, CARD);
  pipeline.clear(element);
  assert.deepEqual(element.attributes, {});
});

test('nothing is written before the settings are known', () => {
  const element = fakeElement();
  createCardPipeline({ registry: createRegistry([]), implementations: {}, onError: assert.fail }).apply(element, CARD);
  assert.deepEqual(element.attributes, {});
});

test('the label shows what was read, and what was not', () => {
  const label = (changes) => cardLabel({ ...CARD, ...changes });
  assert.equal(label({}), 'video · home\n2.4M = 2,400,000 views\n@example · Example · ID read');
  assert.equal(label({ viewCount: 0, viewText: 'No views' }), 'video · home\nNo views = 0 views\n@example · Example · ID read');
  assert.equal(
    label({ kind: 'live', viewCount: null, viewText: '31 watching', channelId: null }),
    'live · home\n31 watching = views unknown\n@example · Example · no ID',
  );
  assert.equal(
    label({ kind: 'unknown', viewCount: null, viewText: null, channelId: null, handle: null, channelName: null }),
    'unknown · home\nviews unknown\nchannel unknown',
  );
  assert.equal(
    label({ channelId: null, handle: null, channelName: null, severalChannels: true }),
    'video · home\n2.4M = 2,400,000 views\nseveral channels',
  );
  assert.equal(label({ kind: 'short', surface: 'search' }), 'short · search');
  assert.equal(label({ kind: 'other', surface: 'watch-sidebar' }), 'other · watch-sidebar');
});

test('the label ends with the decision and the reason of each filter', () => {
  const decisions = [{ id: 'low-views', action: 'hide', reason: 'few' }, { id: 'b', action: 'keep', reason: 'fine' }];
  assert.equal(cardLabel({ ...CARD, kind: 'short' }, decisions), 'short · home\nlow-views: WOULD HIDE · few\nb: keep · fine');
});
