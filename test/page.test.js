'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

require('../extension/src/core/page.js');
const { createPage, detectPage } = globalThis.YTDB;

const URLS = {
  home: ['/', '/?bp=x', '/#x'],
  search: ['/results?search_query=x', '/results'],
  watch: ['/watch?v=vid00000001', '/watch?v=vid00000001&list=RDx'],
  channel: [
    '/@example', '/@example/', '/@example/videos', '/@example/shorts', '/@%E3%81%82',
    '/channel/UCexample', '/channel/UCexample/playlists', '/c/example', '/user/example/about',
  ],
  playlist: ['/playlist?list=PLx'],
  history: ['/feed/history', '/feed/history?q=x'],
  subscriptions: ['/feed/subscriptions', '/feed/subscriptions/'],
  shorts: ['/shorts/vid00000001', '/shorts'],
  other: ['/feed/channels', '/feed/you', '/live/vid00000001', '/channel', '/@', '/watchlater', '/shortsx', '/feed/historyx'],
};

test('finds the page from the URL', () => {
  for (const [page, paths] of Object.entries(URLS)) {
    for (const path of paths) {
      assert.equal(detectPage(`https://www.youtube.com${path}`), page, path);
    }
  }
});

function setup(path) {
  const attributes = {};
  const window = new EventTarget();
  window.document = new EventTarget();
  window.document.documentElement = { setAttribute: (name, value) => { attributes[name] = value; } };
  window.location = {};
  const go = (to) => { window.location.href = `https://www.youtube.com${to}`; };
  const fire = (name) => window.document.dispatchEvent(new Event(name));
  go(path);
  const page = createPage({ window });
  const visits = [];
  page.onNavigate((name) => visits.push(name));
  page.start();
  return { attributes, fire, go, page, visits, window };
}

test('writes the page and reports the first visit on start', () => {
  const { attributes, page, visits } = setup('/');
  assert.deepEqual(attributes, { 'data-ytdb-page': 'home' });
  assert.equal(page.current(), 'home');
  assert.deepEqual(visits, ['home']);
});

test('updates the attribute as soon as the URL has changed, before navigation finishes', () => {
  for (const name of ['yt-navigate-start', 'yt-page-data-updated', 'yt-navigate-finish']) {
    const { attributes, fire, go } = setup('/watch?v=a');
    go('/');
    fire(name);
    assert.equal(attributes['data-ytdb-page'], 'home', name);
  }
  const { attributes, go, window } = setup('/watch?v=a');
  go('/');
  window.dispatchEvent(new Event('popstate'));
  assert.equal(attributes['data-ytdb-page'], 'home');
});

test('reports a visit once per URL, when navigation finishes', () => {
  const { fire, go, visits } = setup('/');
  fire('yt-navigate-finish');
  assert.deepEqual(visits, ['home']);
  go('/watch?v=a');
  fire('yt-navigate-start');
  assert.deepEqual(visits, ['home']);
  fire('yt-navigate-finish');
  fire('yt-navigate-finish');
  assert.deepEqual(visits, ['home', 'watch']);
  go('/watch?v=b');
  fire('yt-navigate-finish');
  assert.deepEqual(visits, ['home', 'watch', 'watch']);
});
