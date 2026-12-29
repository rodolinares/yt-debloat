'use strict';

const assert = require('node:assert/strict');
const { createHash, webcrypto } = require('node:crypto');
const test = require('node:test');
const fixture = require('./fixtures/load.js');

require('../extension/src/core/card-reader.js');
require('../extension/src/core/subs-parse.js');
require('../extension/src/core/subs-fetch.js');
const { createSubsFetch } = globalThis.YTDB;

const ACCOUNT = fixture.subscriptions.pageConfig.DATASYNC_ID;
const SECRET = 'EXAMPLE_SECRET';
const NOW = 1_800_000_000_500;
const page = (numbers, token, config) => ({ text: fixture.subsHtml(fixture.subsFirstPage(numbers, token), config) });
const next = (...args) => ({ text: JSON.stringify(fixture.subsContinuation(...args)) });
const names = ({ channels }) => channels.map(({ handle }) => Number(handle.split('-').at(-1)));

// Answers each request with the next reply: a response, an error to throw, or 'hang'.
function setup(replies, options = {}) {
  const requests = [];
  const pauses = [];
  const fetchList = createSubsFetch({
    fetch: async (url, init) => {
      requests.push({ url, ...init });
      const reply = replies[requests.length - 1];
      if (reply === undefined) throw new Error('One request too many');
      if (reply instanceof Error) throw reply;
      if (reply === 'hang') {
        return new Promise((_, reject) => { init.signal.addEventListener('abort', () => reject(init.signal.reason)); });
      }
      const { status = 200, type = 'basic', text = '' } = reply;
      return { status, type, ok: status === 200, text: async () => text };
    },
    crypto: webcrypto,
    getCookies: () => `OTHER=1; SAPISID=${SECRET}; X=a=b`,
    now: () => NOW,
    pause: async (ms) => { pauses.push(ms); },
    ...options,
  });
  return { run: (hooks) => fetchList({ account: ACCOUNT, ...hooks }), requests, pauses };
}

test('follows every page and returns all the channels', async () => {
  const { run, requests, pauses } = setup([page([1, 2], 'T1'), next([3, 4], 'T2'), next([5])]);
  const progress = [];
  const result = await run({ onProgress: (count) => { progress.push(count); } });
  assert.equal(result.ok, true);
  assert.deepEqual(names(result), [1, 2, 3, 4, 5]);
  assert.deepEqual(result.channels[0], { id: 'UC0000000000000000000001', handle: 'example-channel-1', name: 'Example Channel 1' });
  assert.deepEqual(progress, [2, 4, 5]);
  assert.equal(pauses.length, 2, 'a pause before each continuation');
  assert.ok(pauses.every((ms) => ms >= 500));
  assert.deepEqual(requests.map(({ url, method = 'GET' }) => `${method} ${url}`), [
    'GET https://www.youtube.com/feed/channels',
    'POST https://www.youtube.com/youtubei/v1/browse?prettyPrint=false',
    'POST https://www.youtube.com/youtubei/v1/browse?prettyPrint=false',
  ]);
  assert.deepEqual(requests.slice(1).map(({ body }) => JSON.parse(body)), ['T1', 'T2'].map((continuation) => (
    { context: { client: { hl: 'en' } }, continuation }
  )));
});

test('a single page is a complete list', async () => {
  assert.deepEqual(names(await setup([page([1])]).run()), [1]);
});

test('a channel that appears twice is counted once', async () => {
  assert.deepEqual(names(await setup([page([1, 2], 'T1'), next([2, 3])]).run()), [1, 2, 3]);
});

test('continuations carry the authorization header, and the page request does not', async () => {
  const { run, requests } = setup([page([1], 'T1'), next([2])]);
  await run();
  const time = Math.floor(NOW / 1000);
  const hash = createHash('sha1').update(`${time} ${SECRET} https://www.youtube.com`).digest('hex');
  assert.equal(requests[0].headers, undefined);
  assert.deepEqual(requests[1].headers, {
    'Content-Type': 'application/json',
    Authorization: `SAPISIDHASH ${time}_${hash}`,
    'X-Goog-AuthUser': '0',
    'X-Origin': 'https://www.youtube.com',
  });
  for (const request of requests) {
    assert.equal(request.credentials, 'include');
    assert.equal(request.redirect, 'manual', 'the header must not follow a redirect to another site');
  }
});

test('the other session cookie also works, and without any there is no request', async () => {
  const other = setup([page([1], 'T1'), next([2])], { getCookies: () => `__Secure-3PAPISID=${SECRET}` });
  assert.equal((await other.run()).ok, true);
  const none = setup([page([1], 'T1')], { getCookies: () => 'OTHER=1' });
  assert.deepEqual(await none.run(), { ok: false, error: 'no-session-cookie' });
  assert.equal(none.requests.length, 1);
});

const failures = {
  'the page redirects to the sign-in': [[{ type: 'opaqueredirect', status: 0 }], 'signed-out'],
  'the page is signed out': [[page([1], null, { LOGGED_IN: false })], 'signed-out'],
  'the page belongs to another account': [[page([1], null, { DATASYNC_ID: 'OTHER||' })], 'account-changed'],
  'the page has no data': [[{ text: '<html></html>' }], 'unrecognized'],
  'the page has no channels': [[page([])], 'unrecognized'],
  'the page has no request context': [[page([1], 'T1', { INNERTUBE_CONTEXT: null })], 'unrecognized'],
  'a continuation is signed out with status 200': [[page([1], 'T1'), { text: JSON.stringify(fixture.subscriptions.signedOutContinuation) }], 'signed-out'],
  'the account changes midway': [[page([1], 'T1'), next([2], 'T2'), next([3], null, 'OTHER||')], 'account-changed'],
  'a continuation does not name its account': [[page([1], 'T1'), next([2], null, null)], 'account-changed'],
  'a continuation is not recognized': [[page([1], 'T1'), { text: JSON.stringify({ ...fixture.subsContinuation([2]), onResponseReceivedActions: [{}] }) }], 'unrecognized'],
  'a continuation is not JSON': [[page([1], 'T1'), { text: '<html>' }], 'unrecognized'],
  'a token repeats': [[page([1], 'T1'), next([2], 'T2'), next([3], 'T1')], 'repeated-token'],
  'the server fails midway': [[page([1], 'T1'), next([2], 'T2'), { status: 500 }], 'http-500'],
  'the server limits the requests': [[{ status: 429 }], 'http-429'],
  'the connection fails midway': [[page([1], 'T1'), new TypeError(`NetworkError ${SECRET}`)], 'network'],
};
for (const [name, [replies, error]] of Object.entries(failures)) {
  test(`fails without a list when ${name}`, async () => {
    const { run, requests } = setup(replies);
    assert.deepEqual(await run(), { ok: false, error });
    assert.equal(requests.length, replies.length, 'stops at the failure');
  });
}

test('a continuation that does not say whether it is signed in does not count', async () => {
  const silent = fixture.subsContinuation([2]);
  delete silent.responseContext.serviceTrackingParams;
  assert.deepEqual(await setup([page([1], 'T1'), { text: JSON.stringify(silent) }]).run(), { ok: false, error: 'signed-out' });
});

test('a request that never ends is stopped', async () => {
  const { run } = setup([page([1], 'T1'), 'hang'], { timeoutMs: 5 });
  assert.deepEqual(await run(), { ok: false, error: 'timeout' });
});

test('stops at the page limit', async () => {
  const { run, requests } = setup([page([1], 'T1'), next([2], 'T2'), next([3], 'T3')], { pageLimit: 3 });
  assert.deepEqual(await run(), { ok: false, error: 'page-limit' });
  assert.equal(requests.length, 3);
  assert.equal((await setup([page([1], 'T1'), next([2])], { pageLimit: 2 }).run()).ok, true, 'the limit itself is allowed');
});

test('stops when the caller no longer wants it to continue', async () => {
  const { run, requests } = setup([page([1], 'T1'), next([2], 'T2')]);
  assert.deepEqual(await run({ onProgress: async () => requests.length < 2 }), { ok: false, error: 'interrupted' });
  assert.equal(requests.length, 2);
});
