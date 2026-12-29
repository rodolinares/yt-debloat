'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { JSDOM } = require('jsdom');
const fixture = require('./fixtures/load.js');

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
function runContentScripts({ html = '', href = 'https://www.youtube.com/', settings, before = () => {} }) {
  const listeners = [];
  const { window } = new JSDOM(html, { url: href, runScripts: 'outside-only' });
  window.browser = {
    runtime: { getManifest: () => ({ version: '9.8.7' }) },
    storage: {
      local: { get: async () => (settings ? { settings } : {}) },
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
  };
}

const settled = () => new Promise((resolve) => { setImmediate(resolve); });
const READY = { 'data-ytdb-loaded': '9.8.7', 'data-ytdb-page': 'home' };

test('the content scripts set every attribute at once, before reading storage', () => {
  const { attributes } = runContentScripts({});
  assert.deepEqual(attributes(), { ...READY, 'data-ytdb-hide-home-shorts': '' });
});

test('stored settings and later changes reach the page', async () => {
  const off = { version: 1, features: { 'hide-home-shorts': false } };
  const { attributes, change } = runContentScripts({ settings: off });
  await settled();
  assert.deepEqual(attributes(), READY);
  change({ version: 1, features: { 'hide-home-shorts': true } });
  assert.deepEqual(attributes(), { ...READY, 'data-ytdb-hide-home-shorts': '' });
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

test('card filters receive the card, and nothing internal as their context', async () => {
  const calls = [];
  runContentScripts({ html: fixture.html('watch'), before: (YTDB) => {
    YTDB.registry = YTDB.createRegistry([{ id: 'fake', type: 'card-filter', name: 'F', description: 'F.', defaultEnabled: true }]);
    YTDB.implementations = { fake: { evaluate: (card, context) => { calls.push([card.videoId, context]); return { action: 'keep', reason: 'x' }; } } };
  } });
  await settled();
  assert.deepEqual(calls, [13, 14, 15, 16].map((number) => [`vid000000${number}`, undefined]));
});
