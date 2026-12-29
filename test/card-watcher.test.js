'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

require('../extension/src/core/view-count.js');
require('../extension/src/core/card-reader.js');
require('../extension/src/core/card-watcher.js');
const { openPage } = require('./fixtures/load.js');
const { createCardReader, createCardWatcher } = globalThis.YTDB;

// Mutation observers report in a microtask, before the browser paints.
const reported = () => new Promise((resolve) => { setImmediate(resolve); });

function start(surface = 'home', { onCard = () => {}, reader: changes = {} } = {}) {
  const window = openPage(surface);
  const { document } = window;
  const reader = { ...createCardReader({ getOwnData: () => null }), ...changes };
  const events = [];
  const errors = [];
  const watcher = createCardWatcher({
    reader,
    window,
    onCard: (element, card, isCurrent) => {
      events.push(['read', element, card.videoId]);
      onCard(element, card, isCurrent);
    },
    onClear: (element) => events.push(['clear', element]),
    onError: (where, error) => errors.push(error.message),
  });
  const cards = reader.find(document);
  watcher.start();
  return { cards, document, errors, events, take: () => events.splice(0), watcher };
}

function showVideo(card, videoId, count, spoken) {
  for (const link of card.querySelectorAll('a[href^="/watch"]')) link.setAttribute('href', `/watch?v=${videoId}`);
  const part = card.querySelector('.ytContentMetadataViewModelMetadataText[aria-label]');
  part.setAttribute('aria-label', spoken);
  part.firstChild.data = count;
}

test('reads the cards that are already there, once each', () => {
  const { cards, events } = start();
  assert.deepEqual(events.map(([type, element]) => [type, element]), cards.map((card) => ['read', card]));
});

test('reads new cards, added alone or inside a container', async () => {
  const { cards, document, take } = start();
  take();
  const alone = cards[0].cloneNode(true);
  const container = document.createElement('div');
  container.append(cards[1].cloneNode(true), cards[2].cloneNode(true));
  document.querySelector('#contents').append(alone, 'text', container);
  await reported();
  assert.deepEqual(take(), [
    ['read', alone, 'vid00000001'], ['read', container.children[0], 'vid00000002'], ['read', container.children[1], 'vid00000003'],
  ]);
});

test('a reused card is cleared and read again, every time its content changes', async () => {
  const seen = [];
  const { cards: [card], take } = start('home', { onCard: (element, { videoId, viewCount }) => seen.push([videoId, viewCount]) });
  take();
  seen.length = 0;
  showVideo(card, 'vid00000050', '12', '12 views');
  await reported();
  assert.deepEqual(take(), [['clear', card], ['read', card, 'vid00000050']]);
  showVideo(card, 'vid00000001', '2.4M', '2.4 million views');
  await reported();
  assert.deepEqual(take(), [['clear', card], ['read', card, 'vid00000001']]);
  assert.deepEqual(seen, [['vid00000050', 12], ['vid00000001', 2400000]]);
});

test('a change of text alone is enough', async () => {
  const { cards: [card], take } = start('search');
  take();
  card.querySelector('.inline-metadata-item').firstChild.data = '60M';
  await reported();
  assert.deepEqual(take(), [['clear', card], ['read', card, 'vid00000008']]);
});

test('a card that is filled after it was added is read again', async () => {
  const { cards: [card], document, take } = start();
  take();
  const late = document.createElement('ytd-rich-item-renderer');
  document.querySelector('#contents').append(late);
  await reported();
  assert.deepEqual(take(), [['read', late, null]]);
  late.append(card.firstElementChild.cloneNode(true));
  await reported();
  assert.deepEqual(take(), [['clear', late], ['read', late, 'vid00000001']]);
});

test('changes that do not alter what is read, and our own attributes, do nothing', async () => {
  const { cards: [card], take } = start();
  take();
  card.setAttribute('data-ytdb-label', 'x');
  card.classList.add('hovered');
  card.append(card.ownerDocument.createElement('div'));
  await reported();
  assert.deepEqual(take(), []);
});

test('a card that comes back unchanged is not read as new', async () => {
  const { cards: [card], take } = start();
  take();
  const parent = card.parentElement;
  card.remove();
  await reported();
  parent.append(card);
  await reported();
  assert.deepEqual(take(), []);
});

test('a change of the page around the cards reads them again', async () => {
  const { cards, document, take } = start();
  take();
  document.querySelector('ytd-browse').setAttribute('page-subtype', 'channels');
  await reported();
  assert.equal(take().filter(([type]) => type === 'read').length, cards.length);
});

test('a late result for the old content is discarded', async () => {
  const applied = [];
  const answers = new Map();
  const { cards: [card] } = start('home', { onCard: async (element, { videoId }, isCurrent) => {
    const result = await new Promise((resolve) => { answers.set(videoId, resolve); });
    if (isCurrent()) applied.push(result);
  } });
  showVideo(card, 'vid00000050', '12', '12 views');
  await reported();
  answers.get('vid00000001')('old');
  answers.get('vid00000050')('new');
  answers.get('vid00000002')('untouched card');
  await reported();
  assert.deepEqual(applied, ['new', 'untouched card']);
});

test('a result is also late when the change has not been reported yet', () => {
  let isCurrent;
  const { cards: [card] } = start('home', { onCard: (element, { videoId }, current) => {
    if (videoId === 'vid00000001') isCurrent = current;
  } });
  assert.equal(isCurrent(), true);
  showVideo(card, 'vid00000050', '12', '12 views');
  assert.equal(isCurrent(), false);
});

test('refresh delivers every card again, also one that is out of the page at that moment', async () => {
  const { cards, take, watcher } = start();
  const [card] = cards;
  const parent = card.parentElement;
  card.remove();
  await reported();
  take();
  watcher.refresh();
  assert.deepEqual(take().map(([type, element]) => [type, element]), cards.slice(1).map((element) => ['read', element]));
  parent.append(card);
  await reported();
  assert.deepEqual(take(), [['read', card, 'vid00000001']]);
});

test('a card that cannot be read is reported and does not stop the others', () => {
  const { read } = createCardReader({ getOwnData: () => null });
  let calls = 0;
  const { cards, errors, events } = start('home', { reader: { read: (card) => {
    calls += 1;
    if (calls === 1) throw new Error('broken');
    return read(card);
  } } });
  assert.deepEqual(errors, ['broken']);
  assert.deepEqual(events.filter(([type]) => type === 'read').map(([, element]) => element), cards.slice(1));
});

test('a card that can no longer be read is cleared, also in a refresh, and is read again when it can', async () => {
  // Otherwise a hidden card would stay hidden with content that nobody evaluated.
  let broken = false;
  const own = createCardReader({ getOwnData: () => null });
  const read = (element) => { if (broken) throw new Error('unreadable'); return own.read(element); };
  const { cards, errors, take, watcher } = start('home', { reader: { read } });
  const [card] = cards;
  take();
  broken = true;
  showVideo(card, 'vid00000050', '12', '12 views');
  await reported();
  assert.deepEqual([take(), errors.splice(0)], [[['clear', card]], ['unreadable']]);
  watcher.refresh();
  assert.deepEqual(take(), cards.map((element) => ['clear', element]));
  broken = false;
  card.querySelector('a[href^="/watch"]').setAttribute('aria-label', 'x');
  await reported();
  assert.deepEqual(take(), [['read', card, 'vid00000050']]);
});
