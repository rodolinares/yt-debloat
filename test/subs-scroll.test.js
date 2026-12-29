'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const fixture = require('./fixtures/load.js');

require('../extension/src/core/card-reader.js');
require('../extension/src/core/subs-parse.js');
require('../extension/src/core/subs-scroll.js');
const { createSubsScroll } = globalThis.YTDB;

const CHANNELS = 'https://www.youtube.com/feed/channels';

// A page of 1000 pixels where the user sees 500 at a time. `tick` is one periodic check.
function setup({ url = CHANNELS } = {}) {
  const { window } = new JSDOM('<main></main>', { url });
  const { document } = window;
  const main = document.querySelector('main');
  let tick = null;
  const page = { account: 'A||', states: [], completed: [], window, main, ticking: () => tick !== null };
  Object.defineProperty(document.documentElement, 'scrollHeight', { value: 1000 });
  window.innerHeight = 500;
  page.scrollTo = (y) => { window.scrollY = y; };
  page.add = (...numbers) => numbers.map((number) => {
    const element = document.createElement('ytd-channel-renderer');
    if (number !== null) element.data = fixture.channelRenderer(number).channelRenderer;
    main.append(element);
    return element;
  });
  page.addLoader = () => {
    const loader = document.createElement('ytd-continuation-item-renderer');
    main.append(loader);
    return loader;
  };
  page.tick = (times = 1) => { for (let i = 0; i < times; i += 1) tick?.(); };
  page.scroll = createSubsScroll({
    window,
    getAccount: () => page.account,
    isVisible: (element) => !element.hidden,
    every: (callback) => { tick = callback; return () => { tick = null; }; },
    onProgress: (state) => page.states.push(state),
    onComplete: (list) => page.completed.push(list),
  });
  return page;
}
const last = ({ states }) => states.at(-1);
const count = ({ completed }) => completed.map(({ channels }) => channels.length);

test('collects while scrolling, and is complete only at the end', () => {
  const page = setup();
  const loader = page.addLoader();
  page.add(1, 2);
  page.scroll.navigate();
  page.tick(10);
  assert.deepEqual(last(page), { count: 2, complete: false });
  page.scrollTo(500);
  page.tick(10);
  assert.deepEqual(page.completed, [], 'the page is still loading');
  page.add(3);
  loader.remove();
  page.scrollTo(100);
  page.tick(10);
  assert.deepEqual(last(page), { count: 3, complete: false });
  assert.deepEqual(page.completed, [], 'not at the end');
  page.scrollTo(500);
  page.tick(10);
  assert.deepEqual(last(page), { count: 3, complete: true });
  assert.equal(page.completed.length, 1, 'only once');
  assert.equal(page.completed[0].account, 'A||');
  assert.deepEqual(page.completed[0].channels[2], { id: 'UC0000000000000000000003', handle: 'example-channel-3', name: 'Example Channel 3' });
  assert.equal(page.ticking(), false, 'stops when it is complete');
});

test('the end must last, because new channels can arrive after the loading element is gone', () => {
  const page = setup();
  page.scrollTo(500);
  page.add(1);
  page.scroll.navigate();
  page.tick(3);
  page.add(2);
  page.tick(3);
  assert.deepEqual(page.completed, []);
  page.tick(3);
  assert.deepEqual(count(page), [2]);
});

test('a few pixels from the end count as the end', () => {
  for (const [y, expected] of [[498, 1], [400, 0]]) {
    const page = setup();
    page.add(1);
    page.scrollTo(y);
    page.scroll.navigate();
    page.tick(10);
    assert.equal(page.completed.length, expected, String(y));
  }
});

test('hidden elements belong to earlier pages', () => {
  const page = setup();
  page.scrollTo(500);
  const [hidden] = page.add(9, 1);
  hidden.hidden = true;
  page.addLoader().hidden = true;
  page.scroll.navigate();
  page.tick(10);
  assert.deepEqual(count(page), [1]);
});

test('a channel that cannot be read prevents a complete list', () => {
  const page = setup();
  page.scrollTo(500);
  const [, unread] = page.add(1, null);
  page.scroll.navigate();
  page.tick(10);
  assert.deepEqual(last(page), { count: 1, complete: false });
  assert.deepEqual(page.completed, []);
  unread.data = fixture.channelRenderer(2).channelRenderer;
  page.tick(10);
  assert.deepEqual(count(page), [2]);
});

test('a page without channels is never complete', () => {
  const page = setup();
  page.scrollTo(500);
  page.scroll.navigate();
  page.tick(10);
  assert.deepEqual(page.completed, []);
});

test('signed out it collects nothing, and another account starts again', () => {
  const page = setup();
  page.account = null;
  page.scrollTo(500);
  const [first] = page.add(1);
  page.scroll.navigate();
  page.tick(10);
  assert.deepEqual([page.states.filter(Boolean), page.completed], [[], []]);
  page.account = 'A||';
  page.tick(2);
  first.remove();
  page.add(2);
  page.account = 'B||';
  page.tick(10);
  assert.equal(page.completed.length, 1);
  assert.equal(page.completed[0].account, 'B||');
  assert.deepEqual(page.completed[0].channels.map(({ handle }) => handle), ['example-channel-2']);
});

test('works only on the subscriptions page, and forgets everything on leaving it', () => {
  const page = setup({ url: 'https://www.youtube.com/results?search_query=x' });
  page.add(1);
  page.scroll.navigate();
  assert.equal(page.ticking(), false);
  assert.equal(last(page), null);
  page.window.history.pushState({}, '', '/feed/channels');
  page.scroll.navigate();
  page.tick();
  assert.deepEqual(last(page), { count: 1, complete: false });
  page.window.history.pushState({}, '', '/');
  page.scroll.navigate();
  assert.equal(page.ticking(), false);
  assert.equal(last(page), null, 'the progress is removed');
});
