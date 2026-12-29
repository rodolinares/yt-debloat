'use strict';

const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const test = require('node:test');

require('../extension/src/core/card-reader.js');
require('../extension/src/core/subs-store.js');
const { createSubsMatcher, createSubsRefresh, createSubsStore, subsFreshness } = globalThis.YTDB;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const START = 1_800_000_000_000;
const channel = (number) => ({ id: `UC${number}`, handle: `h${number}`, name: `N${number}` });
const LIST = [channel(1), channel(2)];

function fakeStorage(data = {}) {
  return {
    data,
    local: {
      get: async (key) => (key in data ? { [key]: structuredClone(data[key]) } : {}),
      set: async (values) => { await null; Object.assign(data, structuredClone(values)); },
      remove: async (key) => { delete data[key]; },
    },
  };
}

// One tab. Several tabs share the storage and the clock.
function openTab({ storage = fakeStorage(), clock = { now: START }, account = 'A||', results = [], pause = async () => {} } = {}) {
  const tab = { account, storage, clock, fetches: 0 };
  tab.store = createSubsStore({ storage, crypto: webcrypto, now: () => clock.now });
  tab.fetchList = async () => results.shift() ?? { ok: true, channels: LIST };
  tab.refresh = createSubsRefresh({
    store: tab.store,
    fetchList: async (options) => { tab.fetches += 1; tab.asked = options; return tab.fetchList(options); },
    getAccount: () => tab.account,
    newId: () => webcrypto.randomUUID(),
    pause,
  });
  tab.record = async (name = tab.account) => tab.store.read(await tab.store.accountKey(name));
  return tab;
}

test('a complete list is stored under a short hash, never under the account', async () => {
  const tab = openTab({ account: 'PRIVATE_ACCOUNT||' });
  assert.deepEqual(await tab.refresh(), { ok: true });
  assert.deepEqual(await tab.record(), {
    status: 'complete', source: 'requests', completedAt: START, channels: LIST, lastAttempt: { at: START, ok: true, error: null },
  });
  const [key, ...others] = Object.keys(tab.storage.data);
  assert.deepEqual(others, [], 'the lease is released');
  assert.match(key, /^subs:[0-9a-f]{16}$/);
  assert.ok(!JSON.stringify(tab.storage.data).includes('PRIVATE'));
  assert.equal(tab.asked.account, 'PRIVATE_ACCOUNT||');
});

test('the account key does not touch the constructor of the hash, which Firefox forbids in content scripts', async () => {
  // Regression: crypto.subtle returns an object of the page there, and Uint8Array.prototype.slice failed.
  const digest = new Uint8Array(32).fill(0xab).buffer;
  const { accountKey } = createSubsStore({ storage: fakeStorage(), crypto: { subtle: { digest: async () => digest } }, now: () => START });
  const original = Object.getOwnPropertyDescriptor(Uint8Array.prototype, 'constructor');
  Object.defineProperty(Uint8Array.prototype, 'constructor', { configurable: true, get() { throw new Error('Permission denied'); } });
  try {
    assert.equal(await accountKey('A||'), 'ab'.repeat(8));
  } finally {
    Object.defineProperty(Uint8Array.prototype, 'constructor', original);
  }
});

test('a failed refresh never replaces a complete list, and is recorded', async () => {
  for (const error of ['signed-out', 'account-changed', 'unrecognized', 'repeated-token', 'http-500', 'timeout']) {
    const tab = openTab({ results: [{ ok: true, channels: LIST }, { ok: false, error, channels: [channel(3)] }] });
    await tab.refresh();
    tab.clock.now += DAY + 1;
    assert.deepEqual(await tab.refresh(), { ok: false, error });
    assert.deepEqual(await tab.record(), {
      status: 'complete', source: 'requests', completedAt: START, channels: LIST,
      lastAttempt: { at: START + DAY + 1, ok: false, error },
    });
  }
});

test('a first attempt that fails leaves no list', async () => {
  const tab = openTab({ results: [{ ok: false, error: 'network' }] });
  await tab.refresh();
  const record = await tab.record();
  assert.deepEqual(record, { status: null, source: null, completedAt: null, channels: [], lastAttempt: { at: START, ok: false, error: 'network' } });
  assert.deepEqual(subsFreshness(record, START), { trusted: false, due: true });
});

test('a new complete list replaces the old one', async () => {
  const tab = openTab({ results: [{ ok: true, channels: LIST }, { ok: true, channels: [channel(3)] }] });
  await tab.refresh();
  await tab.refresh({ manual: true });
  assert.deepEqual((await tab.record()).channels, [channel(3)]);
});

test('only a list with channels can be stored as complete', async () => {
  const { store, storage } = openTab();
  for (const wrong of [{ source: 'requests', channels: [] }, { source: 'requests' }, { source: 'other', channels: LIST }]) {
    await assert.rejects(store.saveComplete('k', wrong));
  }
  assert.deepEqual(storage.data, {});
});

test('damaged records are read as no list', async () => {
  const good = { status: 'complete', source: 'scroll', completedAt: START, channels: LIST, lastAttempt: null };
  for (const bad of [null, 'x', { ...good, status: 'partial' }, { ...good, channels: [] }, { ...good, channels: 'x' }, { ...good, completedAt: '1' }]) {
    const { store } = openTab({ storage: fakeStorage({ 'subs:k': bad }) });
    assert.equal((await store.read('k')).status, null, JSON.stringify(bad));
  }
  assert.deepEqual(await openTab({ storage: fakeStorage({ 'subs:k': good }) }).store.read('k'), good);
});

test('a list is due after 24 hours and trusted for 7 days, limits included', () => {
  const at = (age) => subsFreshness({ status: 'complete', completedAt: START }, START + age);
  assert.deepEqual(at(0), { trusted: true, due: false });
  assert.deepEqual(at(DAY), { trusted: true, due: false });
  assert.deepEqual(at(DAY + 1), { trusted: true, due: true });
  assert.deepEqual(at(7 * DAY), { trusted: true, due: true });
  assert.deepEqual(at(7 * DAY + 1), { trusted: false, due: true });
  assert.deepEqual(at(-1), { trusted: false, due: true }, 'a date in the future proves nothing');
});

test('an automatic refresh waits for 24 hours, and a manual one does not', async () => {
  const tab = openTab();
  await tab.refresh();
  tab.clock.now += DAY;
  assert.equal(await tab.refresh(), null);
  assert.equal(tab.fetches, 1);
  await tab.refresh({ manual: true });
  assert.equal(tab.fetches, 2);
  tab.clock.now += DAY + 1;
  await tab.refresh();
  assert.equal(tab.fetches, 3);
});

test('after a failure, automatic refreshes wait an hour', async () => {
  const tab = openTab({ results: [{ ok: false, error: 'network' }] });
  await tab.refresh();
  tab.clock.now += HOUR - 1;
  assert.equal(await tab.refresh(), null);
  tab.clock.now += 1;
  assert.deepEqual(await tab.refresh(), { ok: true });
});

test('signed out, nothing is requested or stored', async () => {
  const tab = openTab({ account: null });
  assert.deepEqual(await tab.refresh({ manual: true }), { ok: false, error: 'signed-out' });
  assert.equal(tab.fetches, 0);
  assert.deepEqual(tab.storage.data, {});
});

test('two accounts never share or overwrite data', async () => {
  const storage = fakeStorage();
  const first = openTab({ storage, account: 'A||', results: [{ ok: true, channels: [channel(1)] }] });
  const second = openTab({ storage, account: 'B||', results: [{ ok: true, channels: [channel(2)] }, { ok: false, error: 'network' }] });
  await Promise.all([first.refresh(), second.refresh()]);
  const before = await first.record();
  assert.deepEqual(before.channels, [channel(1)]);
  assert.deepEqual((await second.record()).channels, [channel(2)]);
  await second.refresh({ manual: true });
  assert.deepEqual(await first.record(), before);
  assert.equal((await second.record()).lastAttempt.ok, false);
  assert.equal((await openTab({ storage, account: 'C||' }).record()).status, null);
});

test('several tabs opened together make one request', async () => {
  const storage = fakeStorage();
  const pause = () => new Promise((resolve) => { setImmediate(() => setImmediate(resolve)); });
  const tabs = [1, 2, 3].map(() => openTab({ storage, pause }));
  const results = await Promise.all(tabs.map((tab) => tab.refresh()));
  assert.equal(tabs.reduce((sum, { fetches }) => sum + fetches, 0), 1);
  assert.deepEqual(results.map((result) => result?.ok === true).filter(Boolean), [true]);
  assert.equal((await tabs[0].record()).status, 'complete');
});

test('of the tabs that ask for the lease at the same moment, only one gets it', async () => {
  const { store } = openTab();
  const pause = () => new Promise((resolve) => { setImmediate(resolve); });
  const taken = await Promise.all(['x', 'y', 'z'].map((owner) => store.takeLease('k', owner, pause)));
  assert.deepEqual(taken, [false, false, true]);
});

test('while one tab works, another is told, and an abandoned lease ends by itself', async () => {
  const storage = fakeStorage();
  const clock = { now: START };
  const slow = openTab({ storage, clock });
  let finish;
  slow.fetchList = () => new Promise((resolve) => { finish = resolve; });
  const working = slow.refresh();
  while (!finish) await new Promise(setImmediate);
  const other = openTab({ storage, clock });
  assert.deepEqual(await other.refresh({ manual: true }), { ok: false, error: 'busy' });
  assert.equal((await other.record()).lastAttempt, null, 'being told to wait is not an attempt');
  clock.now += 60_001;
  assert.deepEqual(await other.refresh({ manual: true }), { ok: true });
  finish({ ok: true, channels: [channel(9)] });
  await working;
});

test('a lease from the future, after a change of the clock, does not block', async () => {
  const tab = openTab();
  tab.storage.data[`subs-lease:${await tab.store.accountKey('A||')}`] = { owner: 'x', until: START + DAY };
  assert.deepEqual(await tab.refresh(), { ok: true });
});

test('progress renews the lease, and a tab that lost it stops', async () => {
  const tab = openTab();
  const answers = [];
  tab.fetchList = async ({ onProgress }) => {
    tab.clock.now += 50_000;
    answers.push(await onProgress(1));
    tab.clock.now += 50_000;
    answers.push(await onProgress(2));
    const lease = Object.keys(tab.storage.data).find((key) => key.startsWith('subs-lease:'));
    tab.storage.data[lease] = { owner: 'other', until: tab.clock.now + 60_000 };
    answers.push(await onProgress(3));
    return { ok: false, error: 'interrupted' };
  };
  assert.deepEqual(await tab.refresh(), { ok: false, error: 'interrupted' });
  assert.deepEqual(answers, [true, true, false]);
  assert.equal((await tab.record()).lastAttempt, null, 'the other tab records the result');
  assert.equal(Object.values(tab.storage.data).find(({ owner }) => owner)?.owner, 'other', 'the other lease stays');
});

test('an unexpected failure is reported and releases the lease', async () => {
  const tab = openTab();
  tab.fetchList = async () => { throw new Error('x'); };
  await assert.rejects(tab.refresh());
  assert.deepEqual(tab.storage.data, {});
});

test('matches by ID, then by handle, then by name', () => {
  const match = createSubsMatcher([
    { id: 'UC1', handle: 'one', name: 'First' },
    { id: 'UC2', handle: 'two', name: 'Second Name' },
    { id: 'UC3', handle: null, name: null },
  ]);
  assert.equal(match({ channelId: 'UC1', handle: 'two', channelName: 'Second Name' }), 'id');
  assert.equal(match({ channelId: 'UC9', handle: 'two', channelName: 'First' }), 'handle');
  assert.equal(match({ channelId: 'UC9', handle: 'nine', channelName: ' second  NAME ' }), 'name');
  assert.equal(match({ channelId: 'UC9', handle: 'nine', channelName: 'Ninth' }), null);
  assert.equal(match({ channelId: null, handle: null, channelName: null }), null, 'missing values never match each other');
  assert.equal(match({}), null);
});

test('matches handles and names that are not Latin', () => {
  const { normalizeHandle } = globalThis.YTDB;
  const composed = 'caf\u00e9';
  const decomposed = 'cafe\u0301';
  const match = createSubsMatcher([
    { id: 'UC1', handle: normalizeHandle('/@%E6%97%A5%E6%9C%AC'), name: 'Канал' },
    { id: 'UC2', handle: normalizeHandle(`/@${decomposed}`), name: decomposed },
  ]);
  assert.equal(match({ handle: normalizeHandle('@日本') }), 'handle');
  assert.equal(match({ handle: normalizeHandle(`@${composed}`) }), 'handle');
  assert.equal(match({ channelName: 'канал' }), 'name');
  assert.equal(match({ channelName: composed }), 'name');
  assert.equal(match({ handle: normalizeHandle('@日本語') }), null);
});
