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

test('the content script writes the running version to data-ytdb-loaded', () => {
  const attributes = {};
  const context = vm.createContext({
    browser: { runtime: { getManifest: () => ({ version: '9.8.7' }) } },
    document: {
      documentElement: { setAttribute: (name, value) => { attributes[name] = value; } },
    },
  });
  for (const file of manifest.content_scripts?.[0].js ?? []) {
    vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context);
  }
  assert.deepEqual(attributes, { 'data-ytdb-loaded': '9.8.7' });
});
