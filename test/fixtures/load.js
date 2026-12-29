'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const fixtures = __dirname;
const read = (name) => fs.readFileSync(path.join(fixtures, name), 'utf8');

exports.cardData = JSON.parse(read('card-data.json'));
exports.html = (surface) => read(`cards-${surface}.html`);
exports.openPage = (surface, options) => new JSDOM(exports.html(surface), { url: 'https://www.youtube.com/', ...options }).window;

// The fixtures keep only the channel, so the video ID is added where the reader has to look for it.
exports.ownData = (videoId, channel) => ({ anyKey: [{ videoId }], ...structuredClone(channel) });

const subscriptions = JSON.parse(read('subscriptions.json'));
exports.subscriptions = subscriptions;

const channelRenderer = (number) => {
  const channelId = `UC${String(number).padStart(22, '0')}`;
  return {
    channelRenderer: {
      channelId,
      title: { simpleText: `Example Channel ${number}` },
      navigationEndpoint: { browseEndpoint: { browseId: channelId, canonicalBaseUrl: `/@example-channel-${number}` } },
    },
  };
};
const continuationItem = (token) => ({ continuationItemRenderer: { continuationEndpoint: { continuationCommand: { token } } } });
exports.channelRenderer = channelRenderer;

// The page and the responses of subscriptions.json, with the channels and the next token that a test needs.
exports.subsFirstPage = (numbers, token) => {
  const page = structuredClone(subscriptions.firstPage);
  const list = page.contents.twoColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer;
  list.contents[0].itemSectionRenderer.contents[0].shelfRenderer.content.expandedShelfContentsRenderer.items = numbers.map(channelRenderer);
  list.contents.splice(1, 1, ...(token ? [continuationItem(token)] : []));
  return page;
};
exports.subsContinuation = (numbers, token, account = subscriptions.pageConfig.DATASYNC_ID) => {
  const response = structuredClone(subscriptions.lastContinuation);
  response.responseContext.mainAppWebResponseContext.datasyncId = account;
  const { continuationItems } = response.onResponseReceivedActions[0].appendContinuationItemsAction;
  continuationItems[0].itemSectionRenderer.contents[0].shelfRenderer.content.expandedShelfContentsRenderer.items = numbers.map(channelRenderer);
  if (token) continuationItems.push(continuationItem(token));
  return response;
};
exports.subsHtml = (data, config = {}) => `<!doctype html><script>ytcfg.set({"OTHER": "a } in a string \\" {"});</script>
<script nonce="x">ytcfg.set(${JSON.stringify({ ...subscriptions.pageConfig, INNERTUBE_CONTEXT: { client: { hl: 'en' } }, ...config })}); window.x = {};</script>
<script nonce="x">var ytInitialData = ${JSON.stringify(data)};</script>`;
