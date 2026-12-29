'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const fixture = require('./fixtures/load.js');

const css = fs.readFileSync(path.join(__dirname, '..', 'extension/src/features/features.css'), 'utf8');

// Opens a page with the real stylesheet. `hidden(selector)` tells, for each match, whether it or a container is hidden.
function open(body, { on = true } = {}) {
  const { window } = new JSDOM(`<!doctype html><html${on ? ' data-ytdb-hide-mixes' : ''}><style>${css}</style><body>${body}`);
  const isHidden = (element) => element !== null
    && (window.getComputedStyle(element).display === 'none' || isHidden(element.parentElement));
  const hidden = (selector) => {
    const found = [...window.document.querySelectorAll(selector)];
    assert.ok(found.length > 0, `${selector} is not in the page`);
    return found.map(isHidden);
  };
  return { document: window.document, hidden };
}

const every = (values, expected) => assert.deepEqual(values, values.map(() => expected));

const STACK = '<yt-collection-thumbnail-view-model></yt-collection-thumbnail-view-model>';
const lockup = (name, address, thumbnail = '') => `<yt-lockup-view-model class="${name}">
  <a class="ytLockupViewModelContentImage" href="${address}">${thumbnail}</a>
  <a class="ytLockupMetadataViewModelTitle" href="${address}"></a></yt-lockup-view-model>`;
const mix = (list) => lockup('mix', `/watch?v=vid00000001&list=${list}&start_radio=1`, STACK);
// The prefixes seen on real Mixes, signed in and signed out.
const MIXES = ['RDexample', 'RDMMexample', 'RDEMexample', 'RDGMEMexample'].map(mix).join('');
const OTHERS = [
  lockup('other', '/watch?v=vid00000002&list=PLexample', STACK),
  lockup('other', '/watch?v=vid00000003&list=OLAK5uy_example', STACK),
  // Playlists made by YouTube's editors. In search they have the same parameters as a Mix.
  lockup('other', '/watch?v=vid00000004&list=RDCLAK5uy_example&start_radio=1', STACK),
  lockup('other', '/playlist?list=RDCLAK5uy_example', STACK),
  // A stack without a list, such as a radio station of a channel.
  lockup('other', '/watch?v=vid00000005', STACK),
  // Ordinary videos.
  lockup('other', '/watch?v=vid00000006'),
  lockup('other', '/watch?v=vid00000007&list=RDvid00000007&start_radio=1'),
].join('');

test('home: hides the whole cell of a Mix, so no gap is left, and nothing else', () => {
  const { document, hidden } = open(fixture.html('home'));
  const cells = [...document.querySelectorAll('ytd-rich-item-renderer')];
  const isMix = (cell) => cell.querySelector('.ytBadgeShapeText')?.textContent.trim() === 'Mix';
  assert.equal(cells.filter(isMix).length, 1);
  assert.deepEqual(hidden('ytd-rich-item-renderer'), cells.map(isMix));
});

test('search: hides the Mix and nothing else, also when videos have list=RD in their links', () => {
  const { document, hidden } = open(fixture.html('search'));
  for (const link of document.querySelectorAll('ytd-video-renderer a[href*="/watch"]')) {
    link.setAttribute('href', '/watch?v=vid00000008&list=RDvid00000008&start_radio=1');
  }
  every(hidden('ytd-video-renderer, ytm-shorts-lockup-view-model-v2'), false);
  const cards = [...document.querySelectorAll('yt-lockup-view-model')];
  const isMix = (card) => card.querySelector('.ytBadgeShapeText')?.textContent.trim() === 'Mix';
  assert.equal(cards.filter(isMix).length, 1);
  assert.deepEqual(hidden('yt-lockup-view-model'), cards.map(isMix));
});

test('beside a video: keeps the videos and the playlist of the fixture', () => {
  every(open(fixture.html('watch')).hidden('yt-lockup-view-model'), false);
});

test('any page: hides every known kind of Mix and keeps playlists, stations and videos', () => {
  const pages = [
    (content) => `<ytd-watch-flexy><div id="related">${content}</div></ytd-watch-flexy>`,
    (content) => `<ytd-search>${content}</ytd-search>`,
    (content) => `<ytd-browse page-subtype="channels"><yt-horizontal-list-renderer>${content}</yt-horizontal-list-renderer></ytd-browse>`,
    (content) => `<ytd-browse page-subtype="playlist">${content}</ytd-browse>`,
  ];
  for (const page of pages) {
    const { hidden } = open(page(MIXES + OTHERS));
    every(hidden('.mix'), true);
    every(hidden('.other'), false);
  }
});

test('a card that YouTube reuses for a video is shown again', () => {
  const { document, hidden } = open(mix('RDexample'));
  every(hidden('.mix'), true);
  document.querySelector('yt-collection-thumbnail-view-model').remove();
  every(hidden('.mix'), false);
});

test('end screen: hides the Mixes, and keeps videos and playlists', () => {
  const tile = (name, kind, isMix, isList) => `<a class="${kind} ytp-suggestion-set ${name}" data-is-mix="${isMix}" data-is-list="${isList}" href="/watch?v=vid00000009&list=RDvid00000009"></a>`;
  const { hidden } = open(`<div id="movie_player">${['ytp-modern-videowall-still', 'ytp-videowall-still', 'ytp-autonav-suggestion-card'].map((kind) => (
    tile('mix', kind, true, true) + tile('other', kind, false, true) + tile('other', kind, false, false))).join('')}</div>`);
  every(hidden('.mix'), true);
  every(hidden('.other'), false);
});

test('keeps the panel of a Mix that is playing, its videos and the Mix button of an artist', () => {
  const { hidden } = open(`<ytd-watch-flexy><ytd-playlist-panel-renderer class="other"><ytd-playlist-panel-video-renderer>
      <a id="wc-endpoint" class="other" href="/watch?v=vid00000010&list=RDexample&index=2"></a></ytd-playlist-panel-video-renderer></ytd-playlist-panel-renderer></ytd-watch-flexy>
    <yt-official-card-view-model class="other"><button-view-model><a class="other" href="/watch?v=vid00000011&list=RDEMexample&start_radio=1"></a></button-view-model></yt-official-card-view-model>`);
  every(hidden('.other'), false);
});

test('turned off, it hides nothing', () => {
  every(open(fixture.html('home') + fixture.html('search') + MIXES, { on: false }).hidden('yt-lockup-view-model'), false);
});
