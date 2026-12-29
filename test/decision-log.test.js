'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

require('../extension/src/features/low-views.js');
require('../extension/src/core/decision-log.js');
const { createDecisionLog, decisionReport } = globalThis.YTDB;

const START = Date.UTC(2026, 11, 29, 10, 0);
const HIDE = { action: 'hide', reason: 'low-views-not-subscribed' };
const keep = (reason) => ({ action: 'keep', reason });
const CARD = {
  videoId: 'vid00000001', viewCount: 187, viewText: '187 views', channelId: 'UC1', handle: 'example', channelName: 'Example',
  surface: 'home', severalChannels: false, kind: 'video',
};

function fakeStorage(stored = {}) {
  const calls = { set: 0 };
  return {
    calls,
    stored,
    local: {
      async get(keys) {
        const names = keys === null ? Object.keys(stored) : [keys].flat();
        return structuredClone(Object.fromEntries(names.filter((name) => name in stored).map((name) => [name, stored[name]])));
      },
      async set(values) { calls.set += 1; Object.assign(stored, structuredClone(values)); },
      async remove(keys) { for (const name of [keys].flat()) delete stored[name]; },
    },
  };
}

function setup({ storage = fakeStorage(), limit } = {}) {
  const clock = { time: START };
  const scheduled = [];
  const log = createDecisionLog({ storage, now: () => clock.time, limit, schedule: (callback) => scheduled.push(callback), onError: assert.fail });
  const record = (changes, decision) => log.record({ ...CARD, ...changes }, [{ id: 'other-filter', ...keep('x') }, { id: 'low-views', ...decision }]);
  return { clock, log, record, scheduled, storage };
}

test('keeps the evidence for a low-view card', async () => {
  const { log, record } = setup();
  record({}, HIDE);
  await log.flush();
  assert.deepEqual(await log.read(), [{
    videoId: 'vid00000001', viewText: '187 views', viewCount: 187, channel: '@example', surface: 'home', ...HIDE, at: START,
  }]);
});

test('names the channel by handle, then name, then ID', async () => {
  const { log, record } = setup();
  record({ videoId: 'a', handle: null }, HIDE);
  record({ videoId: 'b', handle: null, channelName: null }, HIDE);
  record({ videoId: 'c', handle: null, channelName: null, channelId: null }, keep('channel-unresolved'));
  record({ videoId: 'd', handle: null, channelName: null, channelId: null, severalChannels: true }, keep('several-channels'));
  await log.flush();
  const channels = Object.fromEntries((await log.read()).map(({ videoId, channel }) => [videoId, channel]));
  assert.deepEqual(channels, { a: 'Example', b: 'UC1', c: null, d: 'several channels' });
});

test('ignores cards that are not low-view, not on a filtered surface, or not evaluated', async () => {
  const { log, record, scheduled } = setup();
  record({ viewCount: 1000 }, keep('enough-views'));
  record({ viewCount: null }, keep('views-unread'));
  record({ surface: 'other' }, keep('surface-excluded'));
  record({ videoId: null }, keep('not-regular-video'));
  log.record(CARD, []); // The feature is off.
  assert.equal(scheduled.length, 0);
  record({ viewCount: 999 }, HIDE);
  await log.flush();
  assert.deepEqual((await log.read()).map(({ viewCount }) => viewCount), [999]);
});

test('a card outside the filtered surfaces is ignored also before its duration is drawn', async () => {
  // Regression: it was logged as not-regular-video, and the later surface-excluded never replaced that.
  const { log, record } = setup();
  record({ surface: 'other', kind: 'unknown' }, keep('not-regular-video'));
  record({ surface: 'other' }, keep('surface-excluded'));
  await log.flush();
  assert.deepEqual(await log.read(), []);
});

test('several decisions are written together, once', async () => {
  const { log, record, scheduled, storage } = setup();
  record({ videoId: 'a' }, HIDE);
  record({ videoId: 'b' }, HIDE);
  assert.equal(scheduled.length, 1);
  assert.equal(storage.calls.set, 0);
  await scheduled[0]();
  assert.equal(storage.calls.set, 1);
  assert.equal((await log.read()).length, 2);
  record({ videoId: 'c' }, HIDE);
  assert.equal(scheduled.length, 2);
});

for (const reason of ['not-regular-video', 'subscriptions-unconfirmed']) {
  test(`a provisional reading (${reason}) gives way to the final decision, never the other way round`, async () => {
    const { log, record } = setup();
    const reasons = async () => (await log.read()).map((entry) => entry.reason);
    record({}, keep(reason));
    await log.flush();
    assert.deepEqual(await reasons(), [reason]);
    record({}, HIDE);
    record({}, keep(reason)); // Still waiting to be written.
    await log.flush();
    assert.deepEqual(await reasons(), [HIDE.reason]);
    record({}, keep(reason)); // Already stored.
    await log.flush();
    assert.deepEqual(await reasons(), [HIDE.reason]);
  });
}

test('a different final decision replaces the earlier one and its date', async () => {
  const { clock, log, record } = setup();
  record({}, HIDE);
  await log.flush();
  clock.time += 5000;
  record({}, keep('subscribed'));
  await log.flush();
  assert.deepEqual((await log.read()).map(({ reason, at }) => [reason, at]), [['subscribed', START + 5000]]);
});

test('seeing the same decision again writes nothing and keeps its first date', async () => {
  const { clock, log, record, storage } = setup();
  record({}, HIDE);
  await log.flush();
  clock.time += 5000;
  record({ viewCount: 190, viewText: '190 views' }, HIDE);
  await log.flush();
  assert.equal(storage.calls.set, 1);
  assert.deepEqual((await log.read()).map(({ viewCount, at }) => [viewCount, at]), [[187, START]]);
});

test('the same video on two surfaces has two entries', async () => {
  const { log, record } = setup();
  record({}, HIDE);
  record({ surface: 'search' }, HIDE);
  await log.flush();
  assert.deepEqual((await log.read()).map(({ surface }) => surface).sort(), ['home', 'search']);
});

test('keeps the latest 500, and nothing else in the storage is touched', async () => {
  const storage = fakeStorage({ settings: { dryRun: true }, 'subs:aa': { status: 'complete' } });
  const { clock, log, record } = setup({ storage });
  for (let number = 1; number <= 502; number += 1) {
    clock.time += 1;
    record({ videoId: `v${number}` }, HIDE);
  }
  await log.flush();
  const entries = await log.read();
  assert.equal(entries.length, 500);
  assert.deepEqual([entries[0].videoId, entries.at(-1).videoId], ['v502', 'v3'], 'newest first');
  assert.deepEqual([storage.stored.settings, storage.stored['subs:aa']], [{ dryRun: true }, { status: 'complete' }]);
});

test('two tabs do not erase each other\'s decisions', async () => {
  const storage = fakeStorage();
  const [first, second] = [setup({ storage }), setup({ storage })];
  first.record({ videoId: 'a' }, HIDE);
  second.record({ videoId: 'b' }, HIDE);
  await Promise.all([first.log.flush(), second.log.flush()]);
  assert.deepEqual((await first.log.read()).map(({ videoId }) => videoId).sort(), ['a', 'b']);
});

test('clearing removes every decision and nothing else', async () => {
  const storage = fakeStorage({ settings: { dryRun: true } });
  const { log, record } = setup({ storage });
  record({}, HIDE);
  await log.flush();
  assert.equal((await log.read()).length, 1);
  await log.clear();
  assert.deepEqual(storage.stored, { settings: { dryRun: true } });
});

test('the report sums up the decisions and lists what would be hidden first', () => {
  const entry = { videoId: 'a', viewText: '187 views', viewCount: 187, channel: '@example', surface: 'home', ...HIDE, at: START };
  const report = decisionReport([
    { ...entry, videoId: 'k', ...keep('subscribed'), at: START + 172_800_000 },
    { ...entry, surface: 'search', at: START + 60_000 },
    entry,
    { ...entry, videoId: 'n', ...keep('channel-unresolved'), channel: null },
  ]);
  assert.deepEqual(report.split('\n'), [
    '4 decisions, from 2026-12-29 10:00 to 2026-12-31 10:00 UTC',
    'Videos that would be hidden: 1',
    'low-views-not-subscribed: 2',
    'subscribed: 1',
    'channel-unresolved: 1',
    '',
    ['decision', 'reason', 'views', 'view text', 'channel', 'surface', 'date', 'video'].join('\t'),
    'hide\tlow-views-not-subscribed\t187\t187 views\t@example\tsearch\t2026-12-29 10:01\thttps://www.youtube.com/watch?v=a',
    'hide\tlow-views-not-subscribed\t187\t187 views\t@example\thome\t2026-12-29 10:00\thttps://www.youtube.com/watch?v=a',
    'keep\tsubscribed\t187\t187 views\t@example\thome\t2026-12-31 10:00\thttps://www.youtube.com/watch?v=k',
    'keep\tchannel-unresolved\t187\t187 views\t?\thome\t2026-12-29 10:00\thttps://www.youtube.com/watch?v=n',
  ]);
  assert.equal(decisionReport([]), 'There are no decisions yet.');
});
