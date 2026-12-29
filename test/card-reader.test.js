'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

require('../extension/src/core/view-count.js');
require('../extension/src/core/card-reader.js');
const { cardData, openPage, ownData } = require('./fixtures/load.js');
const { createCardReader, normalizeHandle } = globalThis.YTDB;

const id = (number) => `UC${String(number).padStart(22, '0')}`;
const endpoint = (channelId, handle) => ({ browseEndpoint: { browseId: channelId, canonicalBaseUrl: handle && `/@${handle}` } });

// `data` maps a card's position to its own data. `change` edits the page before reading.
function open(surface, { data = {}, change = () => {} } = {}) {
  const { document } = openPage(surface);
  const own = new Map();
  const reader = createCardReader({ getOwnData: (element) => own.get(element) ?? null });
  const cards = reader.find(document);
  for (const [index, value] of Object.entries(data)) own.set(cards[index], value);
  change({ document, cards });
  return { cards, document, reader, read: (index) => reader.read(cards[index]) };
}

const kinds = (page) => page.cards.map((card) => page.reader.read(card).kind);
const setText = (element, text) => { element.textContent = text; };

test('finds each card once', () => {
  assert.deepEqual(open('home').cards.map((card) => card.localName), Array(7).fill('ytd-rich-item-renderer'));
  assert.deepEqual(open('search').cards.map((card) => card.localName), [
    'ytd-video-renderer', 'ytd-video-renderer', 'ytd-video-renderer', 'ytm-shorts-lockup-view-model-v2', 'yt-lockup-view-model',
  ]);
  assert.deepEqual(open('watch').cards.map((card) => card.localName), Array(4).fill('yt-lockup-view-model'));
});

test('finds the card from itself or from anything inside it', () => {
  const { cards, document, reader } = open('home');
  assert.equal(reader.cardOf(cards[0]), cards[0]);
  assert.equal(reader.cardOf(cards[0].querySelector('yt-lockup-view-model')), cards[0]);
  assert.equal(reader.cardOf(cards[0].querySelector('badge-shape').firstChild), cards[0]);
  assert.equal(reader.cardOf(document.querySelector('#contents')), null);
  assert.deepEqual(reader.find(cards[0]), [cards[0]]);
  assert.deepEqual(reader.find(cards[0].querySelector('yt-lockup-view-model')), []);
});

test('reads every field of a home card', () => {
  const { read } = open('home', { data: { 0: ownData('vid00000001', cardData.home.regular) } });
  assert.deepEqual(read(0), {
    videoId: 'vid00000001', viewCount: 2400000, viewText: '2.4M', channelId: id(1), handle: 'example-channel-1',
    channelName: 'Example Channel 1', surface: 'home', severalChannels: false, kind: 'video',
  });
});

test('reads every field of a search card', () => {
  const { read } = open('search', { data: { 1: ownData('vid00000009', cardData.search.regular) },
    change: ({ cards }) => cards[1].querySelectorAll('a[href^="/@"]').forEach((a) => a.setAttribute('href', '/@example-channel-4')) });
  assert.deepEqual(read(1), {
    videoId: 'vid00000009', viewCount: 104, viewText: '104', channelId: id(4), handle: 'example-channel-4',
    channelName: 'Example Channel 9', surface: 'search', severalChannels: false, kind: 'video',
  });
});

test('reads every field of a sidebar card, which has no channel link', () => {
  const { read } = open('watch', { data: { 1: ownData('vid00000014', cardData.watchSidebar.regular) } });
  assert.deepEqual(read(1), {
    videoId: 'vid00000014', viewCount: 187, viewText: '187', channelId: id(5), handle: 'example-channel-5',
    channelName: 'Example text 14', surface: 'watch-sidebar', severalChannels: false, kind: 'video',
  });
});

test('recognizes each kind', () => {
  // The third home card is an ordinary video whose channel is live now.
  assert.deepEqual(kinds(open('home')), ['video', 'video', 'video', 'live', 'video', 'other', 'short']);
  assert.deepEqual(kinds(open('search')), ['video', 'video', 'live', 'short', 'other']);
  assert.deepEqual(kinds(open('watch')), ['video', 'video', 'live', 'other']);
});

test('a watching count is shown as text but is not a view count', () => {
  for (const [surface, index, text] of [['home', 3, '31 watching'], ['search', 2, '9.5K watching'], ['watch', 2, '211 watching']]) {
    const { viewCount, viewText } = open(surface).read(index);
    assert.deepEqual({ viewCount, viewText }, { viewCount: null, viewText: text });
  }
});

test('a sidebar card that links to a Short is a Short', () => {
  const { read } = open('watch', { change: ({ cards }) => cards[0].querySelectorAll('a')
    .forEach((a) => a.setAttribute('href', '/shorts/vid00000013')) });
  assert.equal(read(0).kind, 'short');
  assert.equal(read(0).videoId, 'vid00000013');
});

test('a search video with list=RD in its links is still a video', () => {
  const { read } = open('search', { change: ({ cards }) => cards[0].querySelectorAll('a[href^="/watch"]')
    .forEach((a) => a.setAttribute('href', '/watch?v=vid00000008&list=RDvid00000008&start_radio=1')) });
  assert.equal(read(0).kind, 'video');
  assert.equal(read(0).videoId, 'vid00000008');
});

test('without a duration a card is unknown, because an upcoming video may look like that', () => {
  for (const surface of ['home', 'search', 'watch']) {
    for (const text of ['UPCOMING', 'PREMIERE', '']) {
      const { read } = open(surface, { change: ({ cards }) => cards[0]
        .querySelectorAll('a .ytBadgeShapeText, .ytdThumbnailOverlayTimeStatusRendererText').forEach((badge) => setText(badge, text)) });
      assert.equal(read(0).kind, 'unknown', `${surface} ${text}`);
    }
  }
});

test('a premiere or upcoming badge next to a duration makes the card unknown', () => {
  // Invented: the markup of a real premiere is not verified.
  for (const surface of ['home', 'search', 'watch']) {
    const readWithBadge = (text) => open(surface, { change: ({ cards }) => {
      const badge = cards[0].querySelector('a .ytBadgeShapeText, .ytdThumbnailOverlayTimeStatusRendererText');
      const extra = badge.cloneNode(true);
      setText(extra, text);
      badge.after(extra);
    } }).read(0).kind;
    assert.equal(readWithBadge('4K'), 'video', `${surface}, the duration is still read`);
    for (const text of ['PREMIERE', 'UPCOMING']) assert.equal(readWithBadge(text), 'unknown', `${surface} ${text}`);
  }
});

test('with a duration but waiting, watching or scheduled in the metadata line, a card is unknown', () => {
  for (const text of ['5 waiting', '1.2K watching', 'Premieres 12/30/26, 3:00 PM', 'Scheduled for 12/30/26, 3:00 PM']) {
    const lockup = open('home', { change: ({ cards }) => {
      const part = cards[0].querySelector('[aria-label="2.4 million views"]');
      part.setAttribute('aria-label', text);
      setText(part, text);
    } }).read(0);
    const search = open('search', { change: ({ cards }) => setText(cards[0].querySelector('.inline-metadata-item'), text) }).read(0);
    for (const card of [lockup, search]) assert.deepEqual([card.kind, card.viewCount], ['unknown', null], text);
  }
});

test('titles, descriptions and channel names never supply a count or a kind', () => {
  const { read } = open('home', { change: ({ cards }) => {
    setText(cards[0].querySelector('h3 span'), 'LIVE PREMIERE 5 waiting 12 views');
    setText(cards[0].querySelector('.ytContentMetadataViewModelMetadataText a'), '104');
  } });
  assert.deepEqual([read(0).kind, read(0).viewCount, read(0).channelName], ['video', 2400000, '104']);
  const sidebar = open('watch', { change: ({ cards }) => {
    setText(cards[0].querySelector('.ytContentMetadataViewModelMetadataText'), '12 views');
  } }).read(0);
  assert.deepEqual([sidebar.viewCount, sidebar.channelName], [10000, '12 views']);
  const search = open('search', { change: ({ cards }) => cards[0].querySelectorAll('.metadata-snippet-text, #video-title')
    .forEach((element) => setText(element, 'PREMIERE 12 views')) }).read(0);
  assert.deepEqual([search.kind, search.viewCount], ['video', 59000000]);
});

test('a missing count is null, and the age is not taken for it', () => {
  const lockup = open('home', { change: ({ cards }) => cards[0].querySelector('[aria-label="2.4 million views"]').remove() }).read(0);
  const search = open('search', { change: ({ cards }) => cards[0].querySelector('.inline-metadata-item').remove() }).read(0);
  for (const card of [lockup, search]) assert.deepEqual([card.kind, card.viewCount], ['video', null]);
});

test('a bare number needs its spoken form, and both must agree', () => {
  const readWith = (label) => open('home', { change: ({ cards }) => {
    const part = cards[0].querySelector('[aria-label="2.4 million views"]');
    if (label === null) part.removeAttribute('aria-label'); else part.setAttribute('aria-label', label);
  } }).read(0).viewCount;
  assert.equal(readWith('2.4 million views'), 2400000);
  assert.equal(readWith('830 views'), null);
  assert.equal(readWith(null), null);
});

test('a visible count that says "views" needs no spoken form', () => {
  const { read } = open('home', { change: ({ cards }) => {
    const part = cards[0].querySelector('[aria-label="2.4 million views"]');
    part.removeAttribute('aria-label');
    setText(part, '2.4M views');
  } });
  assert.equal(read(0).viewCount, 2400000);
});

test('the video ID must be the same in the thumbnail and the title', () => {
  const { read } = open('home', { change: ({ cards }) => cards[0].querySelector('h3 a').setAttribute('href', '/watch?v=vid00000099') });
  assert.deepEqual([read(0).videoId, read(0).kind], [null, 'unknown']);
});

test('the surface comes from the container, in any document', () => {
  const surfaceWith = (surface, change) => open(surface, { change }).read(0).surface;
  assert.equal(surfaceWith('home', ({ document }) => document.querySelector('ytd-browse').setAttribute('page-subtype', 'channels')), 'other');
  assert.equal(surfaceWith('watch', ({ document }) => document.querySelector('#related').removeAttribute('id')), 'other');
  assert.equal(surfaceWith('search', ({ document, cards }) => document.body.append(cards[0])), 'other');
});

test('own data of another video is not used, and the link still is', () => {
  const { read } = open('home', { data: { 0: ownData('vid00000099', cardData.home.regular) } });
  assert.deepEqual([read(0).channelId, read(0).handle], [null, 'example-channel-1']);
  const sidebar = open('watch', { data: { 0: ownData('vid00000099', cardData.watchSidebar.regular) } }).read(0);
  assert.deepEqual([sidebar.channelId, sidebar.handle], [null, null]);
});

test('without own data, the link gives a handle or an ID', () => {
  assert.deepEqual([open('home').read(0).channelId, open('home').read(0).handle], [null, 'example-channel-1']);
  assert.deepEqual([open('search').read(0).channelId, open('search').read(0).handle], [id(8), null]);
});

test('own data that fails or never ends does not stop the reading', () => {
  const { document } = openPage('home');
  const failing = createCardReader({ getOwnData: () => { throw new Error('denied'); } });
  assert.equal(failing.read(failing.find(document)[0]).handle, 'example-channel-1');
  const loop = ownData('vid00000001', cardData.home.regular);
  loop.self = loop;
  Object.defineProperty(loop, 'broken', { enumerable: true, get() { throw new Error('denied'); } });
  assert.equal(open('home', { data: { 0: loop } }).read(0).channelId, id(1));
});

test('an ID without a handle is kept', () => {
  const { read } = open('watch', { data: { 0: ownData('vid00000013', cardData.watchSidebar.regularWithoutHandle) } });
  assert.deepEqual([read(0).channelId, read(0).handle], [id(6), null]);
});

test('if own data and link name different channels, neither is used', () => {
  const { read } = open('home', { data: { 1: ownData('vid00000002', cardData.home.regular) } });
  assert.deepEqual([read(1).channelId, read(1).handle], [null, null]);
});

test('several channels give no single channel', () => {
  const none = { channelId: null, handle: null, channelName: null, severalChannels: true };
  const pick = ({ channelId, handle, channelName, severalChannels }) => ({ channelId, handle, channelName, severalChannels });
  assert.deepEqual(pick(open('home').read(4)), none);
  assert.equal(open('home').read(4).viewCount, 15000000);
  const data = ownData('vid00000001', { a: endpoint(id(1), 'example-channel-1'), b: endpoint(id(2), 'other') });
  assert.deepEqual(pick(open('home', { data: { 0: data } }).read(0)), none);
});

test('own data too large to read completely gives no channel, because there could be more', () => {
  const data = ownData('vid00000001', {
    first: endpoint(id(1), 'example-channel-1'),
    filler: Array.from({ length: 6000 }, () => ({})),
    last: { deeper: endpoint(id(2), 'other') },
  });
  const { channelId, handle } = open('home', { data: { 0: data } }).read(0);
  assert.deepEqual([channelId, handle], [null, null]);
});

test('mixes, playlists and Shorts report no channel or count', () => {
  for (const [surface, index] of [['home', 5], ['home', 6], ['search', 3], ['search', 4], ['watch', 3]]) {
    const { viewCount, viewText, channelId, handle, channelName, severalChannels } = open(surface).read(index);
    assert.deepEqual([viewCount, viewText, channelId, handle, channelName, severalChannels], [null, null, null, null, null, false]);
  }
});

test('an empty card and an advertisement are not videos', () => {
  const empty = open('home', { change: ({ cards }) => cards[0].replaceChildren() }).read(0);
  assert.deepEqual([empty.kind, empty.videoId, empty.surface], ['unknown', null, 'home']);
  const ad = open('home', { change: ({ cards, document }) => {
    const slot = document.createElement('ytd-ad-slot-renderer');
    slot.append(...cards[0].childNodes);
    cards[0].append(slot);
  } });
  assert.equal(ad.read(0).kind, 'other');
});

test('handles are decoded, composed, in lower case and without @', () => {
  const cases = [
    ['/@Example-Channel', 'example-channel'], ['/@Example/videos', 'example'], ['@Example', 'example'],
    ['/@%E3%81%82%E3%81%84', 'あい'], ['/@Cafe%CC%81', 'café'], ['/@%E3%8', null], ['/channel/UCx', null], ['', null], [null, null],
  ];
  for (const [value, expected] of cases) assert.equal(normalizeHandle(value), expected, value);
});
