'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

require('../extension/src/core/registry.js');
require('../extension/src/core/settings.js');
const { createRegistry, createSettings } = globalThis.YTDB;

const registry = createRegistry([
  { id: 'on-by-default', type: 'css', name: 'A', description: 'A.', defaultEnabled: true },
  { id: 'off-by-default', type: 'css', name: 'B', description: 'B.', defaultEnabled: false },
]);

// Behaves like browser.storage: asynchronous, copies values, and reports changes.
function fakeStorage(data = {}) {
  const listeners = [];
  return {
    data,
    emit: (changes, area) => listeners.forEach((listener) => listener(changes, area)),
    local: {
      get: async (key) => (key in data ? { [key]: structuredClone(data[key]) } : {}),
      async set(values) {
        await null;
        for (const [key, newValue] of Object.entries(structuredClone(values))) {
          data[key] = newValue;
          listeners.forEach((listener) => listener({ [key]: { newValue } }, 'local'));
        }
      },
    },
    onChanged: { addListener: (listener) => listeners.push(listener) },
  };
}

const stored = (features) => ({ settings: { version: 1, features, dryRun: true } });
const DEFAULTS = { version: 1, features: { 'on-by-default': true, 'off-by-default': false }, dryRun: true };

test('uses the defaults when nothing usable is stored', async () => {
  for (const data of [{}, { settings: null }, { settings: 'x' }, { settings: { features: null } }]) {
    assert.deepEqual(await createSettings({ registry, storage: fakeStorage(data) }).load(), DEFAULTS);
  }
});

test('stored values win over the defaults, and missing IDs use theirs', async () => {
  const load = (features) => createSettings({ registry, storage: fakeStorage(stored(features)) }).load();
  assert.deepEqual((await load({ 'on-by-default': false })).features, { 'on-by-default': false, 'off-by-default': false });
  assert.deepEqual((await load({ 'off-by-default': true })).features, { 'on-by-default': true, 'off-by-default': true });
});

test('ignores unknown IDs and values that are not booleans', async () => {
  const storage = fakeStorage(stored({ unknown: true, 'on-by-default': 'no', 'off-by-default': 1 }));
  assert.deepEqual(await createSettings({ registry, storage }).load(), DEFAULTS);
});

test('keeps a stored dryRun', async () => {
  const storage = fakeStorage({ settings: { version: 1, features: {}, dryRun: false } });
  assert.equal((await createSettings({ registry, storage }).load()).dryRun, false);
});

test('saving one feature keeps everything else that was stored', async () => {
  const storage = fakeStorage({ settings: { version: 1, features: { 'off-by-default': true, unknown: true }, dryRun: false } });
  await createSettings({ registry, storage }).setEnabled('on-by-default', false);
  assert.deepEqual(storage.data.settings, {
    version: 1,
    features: { 'off-by-default': true, unknown: true, 'on-by-default': false },
    dryRun: false,
  });
});

test('saving dryRun keeps the features, and saving a feature keeps dryRun', async () => {
  const storage = fakeStorage(stored({ 'on-by-default': false, unknown: true }));
  const settings = createSettings({ registry, storage });
  await Promise.all([settings.setDryRun(false), settings.setEnabled('off-by-default', true)]);
  assert.deepEqual(storage.data.settings, {
    version: 1, features: { 'on-by-default': false, unknown: true, 'off-by-default': true }, dryRun: false,
  });
  await settings.setDryRun(true);
  assert.equal((await settings.load()).dryRun, true);
});

test('the first save of a feature stores dry-run as on', async () => {
  const storage = fakeStorage();
  await createSettings({ registry, storage }).setEnabled('on-by-default', false);
  assert.deepEqual(storage.data.settings, { version: 1, features: { 'on-by-default': false }, dryRun: true });
});

test('dryRun accepts only true or false', async () => {
  const storage = fakeStorage();
  await assert.rejects(createSettings({ registry, storage }).setDryRun('no'), /boolean/);
  assert.deepEqual(storage.data, {});
});

test('two saves in a row are both kept', async () => {
  const storage = fakeStorage();
  const settings = createSettings({ registry, storage });
  await Promise.all([settings.setEnabled('on-by-default', false), settings.setEnabled('off-by-default', true)]);
  assert.deepEqual(storage.data.settings.features, { 'on-by-default': false, 'off-by-default': true });
});

test('a failed save is reported and does not block the next one', async () => {
  const storage = fakeStorage();
  const { set } = storage.local;
  storage.local.set = async () => { throw new Error('full'); };
  const settings = createSettings({ registry, storage });
  await assert.rejects(settings.setEnabled('on-by-default', false), /full/);
  storage.local.set = set;
  await settings.setEnabled('off-by-default', true);
  assert.deepEqual(storage.data.settings.features, { 'off-by-default': true });
});

test('refuses to save an unknown feature', async () => {
  const storage = fakeStorage();
  await assert.rejects(createSettings({ registry, storage }).setEnabled('unknown', true), /unknown/);
  assert.deepEqual(storage.data, {});
});

test('watch gives the current settings and then each change, from any page', async () => {
  const storage = fakeStorage();
  const seen = [];
  await createSettings({ registry, storage }).watch((settings) => seen.push(settings.features['on-by-default']));
  assert.deepEqual(seen, [true]);
  await createSettings({ registry, storage }).setEnabled('on-by-default', false);
  assert.deepEqual(seen, [true, false]);
});

test('watch ignores other keys and other storage areas', async () => {
  const storage = fakeStorage();
  const seen = [];
  await createSettings({ registry, storage }).watch((settings) => seen.push(settings));
  storage.emit({ 'subs:x': { newValue: {} } }, 'local');
  storage.emit({ settings: { newValue: {} } }, 'sync');
  assert.equal(seen.length, 1);
});

test('watch returns to the defaults when the settings are removed', async () => {
  const storage = fakeStorage(stored({ 'on-by-default': false }));
  const seen = [];
  await createSettings({ registry, storage }).watch((settings) => seen.push(settings));
  storage.emit({ settings: { oldValue: {} } }, 'local');
  assert.deepEqual(seen[1], DEFAULTS);
});

test('a change that arrives during the first read is not overwritten by it', async () => {
  const storage = fakeStorage();
  let finishRead;
  storage.local.get = () => new Promise((resolve) => { finishRead = resolve; });
  const seen = [];
  const watching = createSettings({ registry, storage }).watch((settings) => seen.push(settings.features['on-by-default']));
  storage.emit({ settings: { newValue: { features: { 'on-by-default': false } } } }, 'local');
  finishRead({});
  await watching;
  assert.deepEqual(seen, [false]);
});
