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
  const { window } = new JSDOM(`<!doctype html><html${on ? ' data-ytdb-hide-shorts' : ''}><style>${css}</style><body>${body}`);
  const isHidden = (element) => element !== null
    && (window.getComputedStyle(element).display === 'none' || isHidden(element.parentElement));
  return (selector) => {
    const found = [...window.document.querySelectorAll(selector)];
    assert.ok(found.length > 0, `${selector} is not in the page`);
    return found.map(isHidden);
  };
}

const every = (values, expected) => assert.deepEqual(values, values.map(() => expected));

const SHORT = '<ytm-shorts-lockup-view-model-v2><a class="short" href="/shorts/vid00000001"></a></ytm-shorts-lockup-view-model-v2>';
const VIDEO = '<yt-lockup-view-model class="video"><a class="ytLockupViewModelContentImage" href="/watch?v=vid00000002"></a></yt-lockup-view-model>';
// A Short in the same element as an ordinary video, as seen beside a video and in the history.
const LOCKUP_SHORT = '<yt-lockup-view-model><a class="ytLockupViewModelContentImage short" href="/shorts/vid00000003"></a></yt-lockup-view-model>';
const SHELF = `<ytd-reel-shelf-renderer><h2 class="short">Shorts</h2><yt-horizontal-list-renderer>${SHORT}</yt-horizontal-list-renderer></ytd-reel-shelf-renderer>`;
const browse = (subtype, content) => `<ytd-browse page-subtype="${subtype}">${content}</ytd-browse>`;
const beside = (content) => `<ytd-watch-flexy><div id="related">${content}</div></ytd-watch-flexy>`;

test('home: hides the Shorts sections and keeps every other card and section', () => {
  const other = '<ytd-rich-section-renderer id="other"><ytd-rich-shelf-renderer></ytd-rich-shelf-renderer></ytd-rich-section-renderer>';
  const hidden = open(fixture.html('home') + browse('home', other));
  every(hidden('ytd-rich-shelf-renderer[is-shorts]'), true);
  every(hidden('ytm-shorts-lockup-view-model-v2'), true);
  every(hidden('#other'), false);
  every(hidden('yt-lockup-view-model'), false);
});

test('home: hides a Short that is among the videos', () => {
  const hidden = open(browse('home', `<ytd-rich-item-renderer id="card">${SHORT}</ytd-rich-item-renderer>
    <ytd-rich-item-renderer>${VIDEO}</ytd-rich-item-renderer><ytd-rich-item-renderer id="lockup">${LOCKUP_SHORT}</ytd-rich-item-renderer>`));
  every(hidden('#card, #lockup'), true);
  every(hidden('.video'), false);
});

test('video page: hides Shorts in every known form and keeps the videos', () => {
  const hidden = open(beside(SHELF + LOCKUP_SHORT + SHORT + VIDEO));
  every(hidden('.short'), true);
  every(hidden('.video'), false);
  every(open(fixture.html('watch'))('yt-lockup-view-model'), false);
});

test('left menu: hides the Shorts button, full and collapsed, and nothing else', () => {
  const hidden = open(`
    <ytd-guide-entry-renderer class="shorts"><a id="endpoint" title="Shorts"></a></ytd-guide-entry-renderer>
    <ytd-guide-entry-renderer class="shorts"><a id="endpoint" title="Shorts" href="/shorts/"></a></ytd-guide-entry-renderer>
    <ytd-guide-entry-renderer class="other"><a id="endpoint" title="Home" href="/"></a></ytd-guide-entry-renderer>
    <ytd-guide-entry-renderer class="other"><a id="endpoint" title="Shorts" href="/@example"></a></ytd-guide-entry-renderer>
    <ytd-mini-guide-entry-renderer class="shorts"><a id="endpoint" title="Shorts" href="/shorts/"></a></ytd-mini-guide-entry-renderer>
    <ytd-mini-guide-entry-renderer class="other"><a id="endpoint" title="Home" href="/"></a></ytd-mini-guide-entry-renderer>`);
  every(hidden('.shorts'), true);
  every(hidden('.other'), false);
});

test('Shorts stay visible everywhere else: search, history, subscriptions, playlists, channels, hashtags and /shorts', () => {
  every(open(fixture.html('search'))('ytm-shorts-lockup-view-model-v2'), false);
  every(open(`<ytd-search><grid-shelf-view-model>${SHORT}</grid-shelf-view-model>${SHELF}${LOCKUP_SHORT}</ytd-search>`)('.short'), false);
  const everyForm = `<yt-tab-shape class="short" tab-title="Shorts"></yt-tab-shape>${SHELF}${LOCKUP_SHORT}
    <ytd-rich-grid-renderer is-shorts-grid><ytd-rich-item-renderer>${SHORT}</ytd-rich-item-renderer></ytd-rich-grid-renderer>
    <ytd-rich-section-renderer><ytd-rich-shelf-renderer is-shorts>${SHORT}</ytd-rich-shelf-renderer></ytd-rich-section-renderer>`;
  for (const subtype of ['history', 'subscriptions', 'playlist', 'channels', 'hashtag-landing-page']) {
    every(open(browse(subtype, everyForm))('.short'), false);
  }
  every(open('<ytd-shorts><ytd-reel-video-renderer><ytd-player><a class="short" href="/shorts/vid00000001"></a></ytd-player></ytd-reel-video-renderer></ytd-shorts>')('.short'), false);
});

test('turned off, it hides nothing', () => {
  every(open(fixture.html('home') + beside(SHELF + LOCKUP_SHORT), { on: false })('ytm-shorts-lockup-view-model-v2, .short'), false);
});
