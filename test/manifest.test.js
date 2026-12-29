'use strict';

const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const fixture = require('./fixtures/load.js');

require('../extension/src/core/registry.js');
require('../extension/src/features/registry.js');

// The page's timers would keep the tests running.
const windows = [];
test.after(() => windows.forEach((window) => window.close()));

const root = path.join(__dirname, '..', 'extension');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const YOUTUBE = 'https://www.youtube.com/*';

test('uses Manifest V3', () => {
  assert.equal(manifest.manifest_version, 3);
});

test('has the fixed add-on ID', () => {
  // Changing it would make Zen treat the extension as a new one and lose its storage.
  assert.equal(manifest.browser_specific_settings?.gecko?.id, 'yt-debloat@ytdb.local');
});

test('declares that no data is collected', () => {
  assert.deepEqual(manifest.browser_specific_settings?.gecko?.data_collection_permissions, {
    required: ['none'],
  });
});

test('asks only for storage and www.youtube.com', () => {
  assert.deepEqual(manifest.permissions, ['storage']);
  assert.deepEqual(manifest.host_permissions, [YOUTUBE]);
  assert.equal(manifest.optional_permissions, undefined);
  assert.equal(manifest.optional_host_permissions, undefined);
});

test('runs one content script, on www.youtube.com, at document_start', () => {
  assert.equal(manifest.content_scripts?.length, 1);
  const [entry] = manifest.content_scripts;
  assert.deepEqual(entry.matches, [YOUTUBE]);
  assert.equal(entry.run_at, 'document_start');
  for (const file of entry.js) {
    assert.ok(fs.existsSync(path.join(root, file)), `${file} does not exist`);
  }
});

// Runs the real scripts in manifest order, in a page without a browser around it.
function runContentScripts({ html = '', href = 'https://www.youtube.com/', settings, lists = {}, before = () => {}, config = {}, fetch = async () => { throw new Error('No request was expected'); } }) {
  const listeners = [];
  const messages = [];
  const stored = { ...lists, ...(settings ? { settings } : {}) };
  const { window } = new JSDOM(html, { url: href, runScripts: 'outside-only' });
  windows.push(window);
  Object.defineProperty(window, 'crypto', { value: webcrypto });
  Object.assign(window, { fetch, TextEncoder, ytcfg: { get: (key) => config[key] } });
  window.browser = {
    runtime: { getManifest: () => ({ version: '9.8.7' }), onMessage: { addListener: (listener) => messages.push(listener) } },
    storage: {
      local: {
        get: async (keys) => {
          const names = keys === null ? Object.keys(stored) : [keys].flat();
          return structuredClone(Object.fromEntries(names.filter((name) => name in stored).map((name) => [name, stored[name]])));
        },
        set: async (values) => {
          Object.assign(stored, structuredClone(values));
          const changes = Object.fromEntries(Object.entries(values).map(([name, newValue]) => [name, { newValue }]));
          listeners.forEach((listener) => listener(changes, 'local'));
        },
        remove: async (keys) => { for (const name of [keys].flat()) delete stored[name]; },
      },
      onChanged: { addListener: (listener) => listeners.push(listener) },
    },
  };
  for (const file of manifest.content_scripts[0].js) {
    if (file === 'src/content/main.js') before(window.YTDB);
    window.eval(fs.readFileSync(path.join(root, file), 'utf8'));
  }
  return {
    attributes: () => Object.fromEntries([...window.document.documentElement.attributes].map(({ name, value }) => [name, value])),
    change: (newValue) => listeners.forEach((listener) => listener({ settings: { newValue } }, 'local')),
    document: window.document,
    storage: window.browser.storage.local,
    window,
    send: (message) => messages.map((listener) => listener(message)).find((answer) => answer !== undefined),
    stored,
  };
}

const settled = () => new Promise((resolve) => { setImmediate(resolve); });
// The attributes of the page at home, with the CSS features that are on by default, except one.
const readyWithout = (off) => ({
  'data-ytdb-loaded': '9.8.7',
  'data-ytdb-page': 'home',
  ...Object.fromEntries(globalThis.YTDB.registry.byType('css')
    .filter(({ id, defaultEnabled }) => defaultEnabled && id !== off).map(({ id }) => [`data-ytdb-${id}`, ''])),
});

test('the content scripts set every attribute at once, before reading storage', () => {
  const { attributes } = runContentScripts({});
  assert.deepEqual(attributes(), readyWithout(null));
});

test('stored settings and later changes reach the page', async () => {
  const off = { version: 1, features: { 'hide-shorts': false } };
  const { attributes, change } = runContentScripts({ settings: off });
  await settled();
  assert.deepEqual(attributes(), readyWithout('hide-shorts'));
  change({ version: 1, features: { 'hide-shorts': true } });
  assert.deepEqual(attributes(), readyWithout(null));
});

test('labels every card, updates the labels, and removes them when dry-run is turned off', async () => {
  const { change, document } = runContentScripts({ html: fixture.html('watch') });
  const labels = () => [...document.querySelectorAll('[data-ytdb-label]')].map((card) => card.dataset.ytdbLabel);
  assert.deepEqual(labels(), [], 'nothing before the settings are read');
  await settled();
  assert.equal(labels().length, 4);
  assert.match(labels()[1], /^video · watch-sidebar\n187 = 187 views\n/);
  const count = document.querySelector('[aria-label="187 views"]');
  count.setAttribute('aria-label', '188 views');
  count.firstChild.data = '188';
  await settled();
  assert.match(labels()[1], /\n188 = 188 views\n/);
  const elements = document.querySelectorAll('*').length;
  change({ version: 1, features: {}, dryRun: false });
  assert.deepEqual(labels(), []);
  change({ version: 1, features: {}, dryRun: true });
  assert.equal(labels().length, 4);
  assert.equal(document.querySelectorAll('*').length, elements, 'no elements are added to the page');
});

const { pageConfig } = fixture.subscriptions;

test('card filters receive the card and, without a list, nothing to match it with', async () => {
  const calls = [];
  runContentScripts({ html: fixture.html('watch'), before: (YTDB) => {
    YTDB.registry = YTDB.createRegistry([{ id: 'fake', type: 'card-filter', name: 'F', description: 'F.', defaultEnabled: true }]);
    YTDB.implementations = { fake: { evaluate: (card, context) => { calls.push([card.videoId, { ...context }]); return { action: 'keep', reason: 'x' }; } } };
  } });
  await settled();
  assert.deepEqual(calls, [13, 14, 15, 16].map((number) => [`vid000000${number}`, { matchSubscription: null }]));
});

// The storage key of the list for the account in pageConfig.
async function subsKey(account = pageConfig.DATASYNC_ID) {
  const hash = await webcrypto.subtle.digest('SHA-256', new TextEncoder().encode(account));
  return `subs:${Buffer.from(hash).subarray(0, 8).toString('hex')}`;
}
const listOf = (channel, completedAt = Date.now()) => ({
  status: 'complete', source: 'requests', completedAt, channels: [channel], lastAttempt: { at: completedAt, ok: true, error: null },
});
const OTHER = { id: 'UCother', handle: 'nobody', name: 'Nobody' };
const DAY = 86_400_000;

// The search page has the fixture's low-view video, whose link names its channel. No request is expected: a fetch fails the test.
async function openSearch(options) {
  const requests = [];
  const page = runContentScripts({
    html: fixture.html('search'), href: 'https://www.youtube.com/results?search_query=x', config: pageConfig,
    fetch: async (url) => { requests.push(url); throw new Error('No request was expected'); }, ...options,
  });
  await waitFor(() => labelsOf(page).length > 0);
  return { ...page, requests };
}
const labelsOf = ({ document }) => [...document.querySelectorAll('[data-ytdb-label]')].map((card) => card.dataset.ytdbLabel);
const lowViewsLines = (page) => labelsOf(page).flatMap((label) => label.split('\n')).filter((line) => line.startsWith('low-views: '));
async function waitFor(condition) {
  for (let turn = 0; turn < 200 && !condition(); turn += 1) await settled();
  assert.ok(condition(), 'the expected state was not reached');
}
const HIDE_LINE = 'low-views: WOULD HIDE · low-views-not-subscribed';
const UNCONFIRMED = 'low-views: keep · subscriptions-unconfirmed';

test('with a list, the low-view video of another channel would be hidden, and nothing but the labels changes', async () => {
  const page = await openSearch({ lists: { [await subsKey()]: listOf(OTHER) } });
  await waitFor(() => lowViewsLines(page).includes(HIDE_LINE));
  assert.deepEqual(page.requests, [], 'no channel is looked up');
  assert.equal(lowViewsLines(page).filter((line) => line === HIDE_LINE).length, 1);
  const { document } = page;
  document.querySelectorAll('[data-ytdb-label]').forEach((card) => card.removeAttribute('data-ytdb-label'));
  assert.equal(document.body.innerHTML, new JSDOM(fixture.html('search')).window.document.body.innerHTML);
});

const hiddenIn = ({ document }) => [...document.querySelectorAll('[data-ytdb-hidden]')];
const HIDING = { version: 1, features: {}, dryRun: false };

// The search page with its low-view video hidden, and that card.
async function openHidden() {
  const page = await openSearch({ lists: { [await subsKey()]: listOf(OTHER) } });
  await waitFor(() => lowViewsLines(page).includes(HIDE_LINE));
  const [marked] = [...page.document.querySelectorAll('[data-ytdb-label]')].filter((card) => card.dataset.ytdbLabel.includes(HIDE_LINE));
  assert.deepEqual(hiddenIn(page), [], 'dry-run hides nothing');
  page.change(HIDING);
  assert.deepEqual(hiddenIn(page), [marked], 'exactly what dry-run marked');
  assert.deepEqual(labelsOf(page), []);
  return { ...page, card: marked };
}

test('without dry-run, exactly the marked video is hidden, and dry-run or the toggle bring it back', async () => {
  const page = await openHidden();
  page.change({ ...HIDING, dryRun: true });
  assert.deepEqual(hiddenIn(page), []);
  assert.ok(lowViewsLines(page).includes(HIDE_LINE));
  page.change(HIDING);
  assert.equal(hiddenIn(page).length, 1);
  page.change({ ...HIDING, features: { 'low-views': false } });
  assert.deepEqual([hiddenIn(page), labelsOf(page)], [[], []]);
});

test('a hidden card comes back when its content changes', async () => {
  const page = await openHidden();
  page.card.querySelector('#metadata-line .inline-metadata-item').textContent = '5K views';
  await settled();
  assert.deepEqual(hiddenIn(page), []);
});

test('hidden cards come back when the tab no longer has a list to trust', async () => {
  const page = await openHidden();
  await page.storage.set({ [await subsKey()]: listOf(OTHER, Date.now() - 8 * DAY) });
  await waitFor(() => hiddenIn(page).length === 0);
});

test('the labels follow the list: missing, then stored, then replaced', async () => {
  const page = await openSearch({ lists: { [await subsKey()]: { lastAttempt: { at: Date.now(), ok: false, error: 'x' } } } });
  await waitFor(() => lowViewsLines(page).includes(UNCONFIRMED));
  assert.ok(!lowViewsLines(page).includes(HIDE_LINE));
  await page.storage.set({ [await subsKey()]: listOf(OTHER) });
  await waitFor(() => lowViewsLines(page).includes(HIDE_LINE));
  const [, , handle] = /\n(.*\n)?@([^ ]+) .*\nlow-views: WOULD HIDE/.exec(labelsOf(page).find((label) => label.includes(HIDE_LINE)));
  await page.storage.set({ [await subsKey()]: listOf({ id: 'UCx', handle, name: 'X' }, Date.now() + 1) });
  await waitFor(() => lowViewsLines(page).includes('low-views: keep · subscribed'));
  assert.ok(!lowViewsLines(page).includes(HIDE_LINE));
});

test('a list that is too old, or of another account, is not used', async () => {
  const failed = { at: Date.now(), ok: false, error: 'x' }; // So that no refresh is tried now.
  const old = await openSearch({ lists: { [await subsKey()]: { ...listOf(OTHER, Date.now() - 8 * DAY), lastAttempt: failed } } });
  const other = await openSearch({ lists: { [await subsKey('other||')]: listOf(OTHER), [await subsKey()]: { lastAttempt: failed } } });
  for (const page of [old, other]) {
    await waitFor(() => lowViewsLines(page).includes(UNCONFIRMED));
    for (let turn = 0; turn < 20; turn += 1) await settled();
    assert.ok(!lowViewsLines(page).includes(HIDE_LINE));
  }
});

test('a list is not used once the tab belongs to another account', async () => {
  const config = { ...pageConfig };
  const page = await openSearch({ config, lists: { [await subsKey()]: listOf(OTHER) } });
  await waitFor(() => lowViewsLines(page).includes(HIDE_LINE));
  config.LOGGED_IN = false;
  page.change({ version: 1, features: {}, dryRun: true }); // Evaluates every card again.
  assert.ok(!lowViewsLines(page).includes(HIDE_LINE));
  assert.ok(lowViewsLines(page).includes(UNCONFIRMED));
});

test('decisions are logged only while dry-run is on', async () => {
  const lists = { [await subsKey()]: listOf(OTHER) };
  const decisionsIn = ({ stored }) => Object.values(stored).filter((value) => value?.action).map(({ action }) => action);
  const timers = [];
  const before = (YTDB) => {
    const create = YTDB.createDecisionLog;
    YTDB.createDecisionLog = (options) => create({ ...options, schedule: (callback) => timers.push(callback) });
  };
  const off = runContentScripts({ html: fixture.html('search'), config: pageConfig, lists, settings: { dryRun: false }, before });
  for (let turn = 0; turn < 50; turn += 1) await settled();
  assert.deepEqual([timers.length, labelsOf(off)], [0, []]);
  const on = await openSearch({ lists, before });
  await waitFor(() => lowViewsLines(on).includes(HIDE_LINE));
  await Promise.all(timers.map((callback) => callback()));
  assert.equal(decisionsIn(on).filter((action) => action === 'hide').length, 1);
});

test('signed out, the scripts make no request, and the options page is told', async () => {
  const requests = [];
  const { send, stored } = runContentScripts({ config: { ...pageConfig, LOGGED_IN: false }, fetch: async (url) => { requests.push(url); } });
  await settled();
  assert.equal((await send({ type: 'subs-account' })).key, null);
  assert.equal((await send({ type: 'subs-refresh' })).error, 'signed-out');
  assert.equal(send({ type: 'toString' }), undefined);
  assert.equal(send(undefined), undefined);
  assert.deepEqual([requests, stored], [[], {}]);
});

test('signed in, the list is read by itself and stored for the account', async () => {
  const text = fixture.subsHtml(fixture.subsFirstPage([1, 2]));
  let saved;
  const done = new Promise((resolve) => { saved = resolve; });
  const { send, stored } = runContentScripts({ config: pageConfig, fetch: async () => { setTimeout(saved, 50); return { ok: true, status: 200, type: 'basic', text: async () => text }; } });
  await done;
  const { key } = await send({ type: 'subs-account' });
  assert.equal(stored[`subs:${key}`].channels.length, 2);
  assert.ok(!JSON.stringify([key, stored]).includes(pageConfig.DATASYNC_ID.replaceAll('|', '')));
});

test('the subscriptions page shows the progress of the scroll fallback', async () => {
  const { attributes } = runContentScripts({ href: 'https://www.youtube.com/feed/channels', config: pageConfig });
  await new Promise((resolve) => { setTimeout(resolve, 700); });
  assert.match(attributes()['data-ytdb-subs'], /0 channels read\. Scroll down/);
});

// Runs the real options page. `tabs` are the open YouTube tabs, with what each one answers.
async function openOptions({ stored = {}, tabs = [], access = true } = {}) {
  const file = path.join(root, 'src/options/options.html');
  const { window } = new JSDOM(fs.readFileSync(file, 'utf8'), { url: 'https://options.test/', runScripts: 'outside-only' });
  windows.push(window);
  Object.defineProperty(window, 'crypto', { value: webcrypto });
  window.browser = {
    storage: {
      local: {
        get: async (key) => (key === null ? stored : { [key]: stored[key] }),
        remove: async (keys) => { for (const key of keys) delete stored[key]; },
      },
      onChanged: { addListener: () => {} },
    },
    permissions: { contains: async ({ origins }) => access && origins.join() === YOUTUBE },
    tabs: {
      query: async () => (access ? tabs : []).map((tab, id) => ({ id, lastAccessed: tab.lastAccessed ?? 0 })),
      sendMessage: async (id, { type }) => {
        if (!(type in tabs[id])) throw new Error('No receiver');
        return tabs[id][type]();
      },
    },
  };
  const { document } = window;
  for (const script of document.querySelectorAll('script')) {
    window.eval(fs.readFileSync(path.join(path.dirname(file), script.getAttribute('src')), 'utf8'));
  }
  await settled();
  const text = (id) => document.getElementById(id).textContent;
  return {
    document,
    text,
    async click(id) { document.getElementById(id).click(); await settled(); },
    async refresh() { document.getElementById('subs-refresh').click(); await settled(); return text('subs-result'); },
    async check(query) {
      document.getElementById('subs-query').value = query;
      document.getElementById('subs-check').dispatchEvent(new window.Event('submit', { cancelable: true }));
      await settled();
      return text('subs-answer');
    },
  };
}

const list = (completedAt = Date.now()) => ({
  status: 'complete', source: 'requests', completedAt, lastAttempt: { at: completedAt, ok: true, error: null },
  channels: [{ id: 'UC1', handle: 'one', name: 'First One' }, { id: 'UC2', handle: '日本', name: 'Second' }],
});

test('the options page shows and checks the stored list', async () => {
  const { text, check } = await openOptions({ stored: { 'subs:aa': list() } });
  assert.match(text('subs-list'), /^2 channels, read by request on [^.]*\.$/);
  assert.equal(text('subs-problem'), '');
  assert.match(await check('@One'), /^Yes.*handle/);
  assert.match(await check('日本'), /^Yes.*handle/);
  assert.match(await check('first one'), /^Yes.*name/);
  assert.match(await check('@second'), /^No/);
});

test('the options page says when a list is too old, and shows the last error', async () => {
  const old = { ...list(Date.now() - 8 * 86_400_000), lastAttempt: { at: Date.now(), ok: false, error: 'http-500' } };
  const { text } = await openOptions({ stored: { 'subs:aa': old } });
  assert.match(text('subs-list'), /too old/);
  assert.match(text('subs-problem'), /http-500/);
});

test('the options page explains why it cannot refresh', async () => {
  assert.match(await (await openOptions()).refresh(), /Open YouTube in a tab/);
  assert.match(await (await openOptions({ tabs: [{}] })).refresh(), /Reload it/);
  assert.match(await (await openOptions({ tabs: [{ 'subs-account': () => ({ key: null }) }] })).refresh(), /signed out/);
});

test('without access to youtube.com, the options page says so at once', async () => {
  // Regression: Zen can have the access switched off, and the page asked for a YouTube tab that was already open.
  const page = await openOptions({ access: false, tabs: [{ 'subs-account': () => ({ key: 'aa' }) }] });
  assert.match(page.text('subs-result'), /no access to www\.youtube\.com.*about:addons.*Permissions/);
  assert.match(await page.refresh(), /no access to www\.youtube\.com/);
  assert.equal((await openOptions()).text('subs-result'), '');
});

test('the options page refreshes through the YouTube tab used last, and shows only the list of its account', async () => {
  const used = [];
  const tab = (key, lastAccessed, result) => ({ lastAccessed, 'subs-account': () => ({ key }), 'subs-refresh': () => { used.push(key); return result; } });
  const stored = { 'subs:aa': list(), 'subs:bb': { ...list(), channels: [{ id: 'UC3', handle: 'three', name: 'Third' }] } };
  const page = await openOptions({ stored, tabs: [tab('aa', 1, { ok: true }), {}, tab('bb', 3, { ok: false, error: 'busy' })] });
  assert.match(page.text('subs-list'), /^1 channels/);
  assert.match(await page.check('@one'), /^No/);
  assert.match(await page.refresh(), /Another refresh is running/);
  assert.deepEqual(used, ['bb']);
  const unclear = await openOptions({ stored });
  assert.match(unclear.text('subs-list'), /no complete list/, 'two accounts and no tab');
});

test('the options page shows the decision report and clears it', async () => {
  const entry = { videoId: 'vid00000001', viewText: '187', viewCount: 187, channel: '@example', surface: 'home', action: 'hide', reason: 'x', at: 1 };
  const stored = { 'decision:home:vid00000001': entry, 'subs:aa': list() };
  const { click, document } = await openOptions({ stored });
  const report = document.getElementById('log-report');
  assert.equal(report.hidden, true);
  await click('log-show');
  assert.equal(report.hidden, false);
  assert.match(report.value, /^1 decisions[^]*watch\?v=vid00000001$/);
  await click('log-clear');
  assert.equal(report.value, 'There are no decisions yet.');
  assert.deepEqual(Object.keys(stored), ['subs:aa']);
});

test('the options page says that nothing is hidden by the filters until dry-run is off', async () => {
  const { text } = await openOptions();
  assert.match(text('diagnostics'), /While it is on, those videos stay visible/);
  assert.doesNotMatch(text('diagnostics'), /not available/);
  assert.match(text('features'), /Hides videos with fewer than 1,000 views/);
});
