'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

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

// Runs the real scripts in manifest order, with only the browser replaced.
function runContentScripts({ href, settings }) {
  const attributes = {};
  const listeners = [];
  const events = new EventTarget();
  const documentElement = {
    setAttribute: (name, value) => { attributes[name] = value; },
    toggleAttribute: (name, force) => { if (force) attributes[name] = ''; else delete attributes[name]; },
  };
  const document = Object.assign(new EventTarget(), { documentElement });
  const context = vm.createContext({
    addEventListener: events.addEventListener.bind(events),
    browser: {
      runtime: { getManifest: () => ({ version: '9.8.7' }) },
      storage: {
        local: { get: async () => (settings ? { settings } : {}) },
        onChanged: { addListener: (listener) => listeners.push(listener) },
      },
    },
    console,
    document,
    localStorage: { getItem: () => null, setItem: () => {} },
    location: { href },
    URL,
  });
  context.window = context;
  for (const file of manifest.content_scripts[0].js) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context, { filename: file });
  }
  const change = (newValue) => listeners.forEach((listener) => listener({ settings: { newValue } }, 'local'));
  return { attributes, change };
}

const settled = () => new Promise((resolve) => { setImmediate(resolve); });
const READY = { 'data-ytdb-loaded': '9.8.7', 'data-ytdb-page': 'home' };

test('the content scripts set every attribute at once, before reading storage', () => {
  const { attributes } = runContentScripts({ href: 'https://www.youtube.com/' });
  assert.deepEqual(attributes, { ...READY, 'data-ytdb-hide-home-shorts': '' });
});

test('stored settings and later changes reach the page', async () => {
  const off = { version: 1, features: { 'hide-home-shorts': false } };
  const { attributes, change } = runContentScripts({ href: 'https://www.youtube.com/', settings: off });
  await settled();
  assert.deepEqual(attributes, READY);
  change({ version: 1, features: { 'hide-home-shorts': true } });
  assert.deepEqual(attributes, { ...READY, 'data-ytdb-hide-home-shorts': '' });
});
