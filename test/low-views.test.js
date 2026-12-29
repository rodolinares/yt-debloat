'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');

require('../extension/src/core/card-reader.js');
require('../extension/src/core/view-count.js');
require('../extension/src/core/subs-store.js');
require('../extension/src/features/low-views.js');
const { createSubsMatcher, implementations, parseViewCount } = globalThis.YTDB;

const matchSubscription = createSubsMatcher([
  { id: 'UCsubscribed', handle: 'subscribed', name: 'Subscribed Channel' },
  { id: 'UCjapan', handle: '日本', name: '日本チャンネル' },
]);

// A card that is hidden. Each test changes only what it is about.
const HIDDEN = {
  videoId: 'vid00000001', viewCount: 187, viewText: '187', channelId: 'UCstranger', handle: 'stranger', channelName: 'Stranger',
  surface: 'home', severalChannels: false, kind: 'video',
};
const decide = (changes = {}, context = { matchSubscription }) => implementations['low-views'].evaluate({ ...HIDDEN, ...changes }, context);
const keep = (reason) => ({ action: 'keep', reason });
const HIDE = { action: 'hide', reason: 'low-views-not-subscribed' };
const NO_LIST = { matchSubscription: null };

test('row 1: anything that is not certainly an ordinary video is kept', () => {
  for (const kind of ['live', 'short', 'other', 'unknown', undefined]) {
    assert.deepEqual(decide({ kind }), keep('not-regular-video'), kind);
  }
});

test('row 2: only the home page, search and the watch sidebar are filtered', () => {
  for (const surface of ['other', undefined]) assert.deepEqual(decide({ surface }), keep('surface-excluded'));
  for (const surface of ['home', 'search', 'watch-sidebar']) assert.deepEqual(decide({ surface }), HIDE, surface);
});

test('row 3: a count that was not read keeps the video', () => {
  for (const viewCount of [null, undefined, NaN, '187']) assert.deepEqual(decide({ viewCount }), keep('views-unread'), String(viewCount));
});

test('row 4: exactly 1,000 views are enough, and exactly 999 are not', () => {
  assert.deepEqual(decide({ viewCount: 1000 }), keep('enough-views'));
  assert.deepEqual(decide({ viewCount: 999 }), HIDE);
  assert.deepEqual(decide({ viewCount: 0 }), HIDE);
  assert.deepEqual(decide({ viewCount: parseViewCount('1K') }), keep('enough-views'));
  assert.deepEqual(decide({ viewCount: parseViewCount('999 views') }), HIDE);
});

test('row 5: a collaboration is kept, whatever else is known', () => {
  assert.deepEqual(decide({ severalChannels: true, channelId: null, handle: null, channelName: null }), keep('several-channels'));
  assert.deepEqual(decide({ severalChannels: true }), keep('several-channels'));
  assert.deepEqual(decide({ severalChannels: true }, NO_LIST), keep('several-channels'));
});

test('row 6: without a confirmed list nothing is hidden', () => {
  for (const context of [NO_LIST, {}, null]) assert.deepEqual(decide({}, context), keep('subscriptions-unconfirmed'));
});

test('row 7: the ID, the handle or the name proves a subscription', () => {
  assert.deepEqual(decide({ channelId: 'UCsubscribed' }), keep('subscribed'));
  assert.deepEqual(decide({ handle: 'subscribed' }), keep('subscribed'));
  assert.deepEqual(decide({ channelName: 'subscribed  channel' }), keep('subscribed'));
  assert.deepEqual(decide({ channelId: null, handle: null, channelName: 'Subscribed Channel' }), keep('subscribed'));
  assert.deepEqual(decide({ channelId: null, handle: '日本' }), keep('subscribed'));
});

test('row 8: a name that does not match leaves the channel unresolved', () => {
  assert.deepEqual(decide({ channelId: null, handle: null }), keep('channel-unresolved'));
  assert.deepEqual(decide({ channelId: null, handle: null, channelName: null }), keep('channel-unresolved'));
});

test('row 9: an ID or a handle is enough to know that the channel is another one', () => {
  assert.deepEqual(decide(), HIDE);
  assert.deepEqual(decide({ handle: null, channelName: null }), HIDE);
  assert.deepEqual(decide({ channelId: null, channelName: null }), HIDE);
});

test('the rows are applied in order', () => {
  // Each card meets the condition of its row and of every later one that it can meet.
  const late = { severalChannels: true, channelId: null, handle: null };
  const order = [
    [{ ...late, kind: 'live', surface: 'other', viewCount: null }, 'not-regular-video'],
    [{ ...late, surface: 'other', viewCount: null }, 'surface-excluded'],
    [{ ...late, viewCount: null }, 'views-unread'],
    [{ ...late, viewCount: 5000 }, 'enough-views'],
    [late, 'several-channels'],
    [{ channelId: null, handle: null }, 'subscriptions-unconfirmed'],
  ];
  for (const [changes, reason] of order) assert.deepEqual(decide(changes, NO_LIST), keep(reason));
});
