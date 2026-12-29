'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const fixture = require('./fixtures/load.js');

require('../extension/src/core/card-reader.js');
require('../extension/src/core/subs-parse.js');
const { parseSubsPage, parseSubsResponse, readPageAccount, readSubsChannel } = globalThis.YTDB;

const { firstPage, lastContinuation, signedOutContinuation, pageConfig } = fixture.subscriptions;
const channel = (number) => ({
  id: `UC000000000000000000000${number}`, handle: `example-channel-${number}`, name: `Example Channel ${number}`,
});
const itemsOf = (page) => page.contents.twoColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer
  .contents[0].itemSectionRenderer.contents[0].shelfRenderer.content.expandedShelfContentsRenderer.items;

test('reads the channels and the token of the first page', () => {
  assert.deepEqual(parseSubsResponse(firstPage), {
    recognized: true, signedIn: null, account: null, channels: [1, 2, 3].map(channel), token: 'EXAMPLE_CONTINUATION',
  });
});

test('reads a continuation without a next page', () => {
  assert.deepEqual(parseSubsResponse(lastContinuation), {
    recognized: true, signedIn: true, account: pageConfig.DATASYNC_ID, channels: [4, 5].map(channel), token: null,
  });
});

test('reads a continuation with a next page', () => {
  const { recognized, channels, token } = parseSubsResponse(fixture.subsContinuation([6], 'NEXT'));
  assert.deepEqual({ recognized, channels, token }, { recognized: true, channels: [channel(6)], token: 'NEXT' });
});

test('a signed-out response says so and has no recognized list', () => {
  assert.deepEqual(parseSubsResponse(signedOutContinuation), {
    recognized: false, signedIn: false, account: null, channels: [], token: null,
  });
});

test('one signed-out flag among several is enough', () => {
  const response = structuredClone(lastContinuation);
  response.responseContext.serviceTrackingParams.push({ params: [{ key: 'logged_in', value: '0' }] });
  assert.equal(parseSubsResponse(response).signedIn, false);
});

test('an unknown structure is reported, not ignored', () => {
  const change = (source, edit) => { const copy = structuredClone(source); edit(copy); return copy; };
  const unknown = {
    'not an object': 'text',
    null: null,
    empty: {},
    'other page': { contents: { twoColumnSearchResultsRenderer: {} } },
    'no channels': fixture.subsFirstPage([], 'NEXT'),
    'continuation without channels': fixture.subsContinuation([]),
    'another kind of item among the channels': change(firstPage, (page) => itemsOf(page).push({ lockupViewModel: {} })),
    'a channel without a valid ID': change(firstPage, (page) => { itemsOf(page)[1].channelRenderer.channelId = 'x'; }),
    'a next page without a token': change(firstPage, (page) => {
      page.contents.twoColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer.contents[1] = { continuationItemRenderer: { button: {} } };
    }),
    'two different tokens': change(fixture.subsContinuation([6], 'A'), (response) => {
      response.onResponseReceivedActions.push(...fixture.subsContinuation([7], 'B').onResponseReceivedActions);
    }),
  };
  for (const [name, json] of Object.entries(unknown)) assert.equal(parseSubsResponse(json).recognized, false, name);
});

test('a channel can lack a handle or a name, but not an ID', () => {
  const { channelRenderer } = fixture.channelRenderer(1);
  const without = (change) => readSubsChannel({ ...channelRenderer, ...change });
  assert.deepEqual(without({ navigationEndpoint: { browseEndpoint: { canonicalBaseUrl: '/channel/UC0000000000000000000001' } } }), { ...channel(1), handle: null });
  assert.deepEqual(without({ title: undefined }), { ...channel(1), name: null });
  assert.equal(without({ channelId: undefined }), null);
  assert.equal(readSubsChannel(undefined), null);
});

test('handles are normalized, also when encoded', () => {
  const { channelRenderer } = fixture.channelRenderer(1);
  channelRenderer.navigationEndpoint.browseEndpoint.canonicalBaseUrl = '/@%E6%97%A5%E6%9C%ACTV';
  assert.equal(readSubsChannel(channelRenderer).handle, '日本tv');
});

test('reads the configuration and the data from the page', () => {
  const { config, data } = parseSubsPage(fixture.subsHtml(firstPage));
  assert.equal(config.LOGGED_IN, true);
  assert.equal(config.DATASYNC_ID, pageConfig.DATASYNC_ID);
  assert.deepEqual(config.INNERTUBE_CONTEXT, { client: { hl: 'en' } });
  assert.deepEqual(data, firstPage);
  const bracket = fixture.subsHtml(firstPage).replace('var ytInitialData', 'window["ytInitialData"]');
  assert.deepEqual(parseSubsPage(bracket).data, firstPage);
});

test('a page without data, or with damaged data, has none', () => {
  assert.deepEqual(parseSubsPage('<html></html>'), { config: {}, data: null });
  assert.deepEqual(parseSubsPage('ytcfg.set({bad}); ytInitialData = {"a": '), { config: {}, data: null });
});

test('the account of a tab counts only when signed in', () => {
  const page = (values) => ({ ytcfg: { get: (key) => values[key] } });
  assert.equal(readPageAccount(page(pageConfig)), pageConfig.DATASYNC_ID);
  assert.equal(readPageAccount({ wrappedJSObject: page(pageConfig) }), pageConfig.DATASYNC_ID);
  assert.equal(readPageAccount(page({ ...pageConfig, LOGGED_IN: false })), null);
  assert.equal(readPageAccount(page({ LOGGED_IN: true })), null);
  assert.equal(readPageAccount(page({ LOGGED_IN: true, DATASYNC_ID: '' })), null);
  assert.equal(readPageAccount({}), null);
});
