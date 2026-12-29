'use strict';

// Reads YouTube's page and responses for /feed/channels. Section 2 of docs/PLAN.md has the verified structure.
// Anything outside it is reported as not recognized, so that an incomplete list is never taken as complete.
(() => {
  const YTDB = (globalThis.YTDB ??= {});
  const CHANNEL_ID = /^UC[\w-]{22}$/;

  const isText = (value) => typeof value === 'string' && value !== '';

  // Every value stored under this key, at any depth and in document order.
  function findAll(root, wanted) {
    const found = [];
    const pending = [root];
    while (pending.length) {
      const value = pending.pop();
      if (value === null || typeof value !== 'object') continue;
      if (!Array.isArray(value) && Object.hasOwn(value, wanted)) found.push(value[wanted]);
      pending.push(...Object.values(value).reverse());
    }
    return found;
  }

  // The JSON object that starts at the first "{" from this position, or null.
  function jsonAt(text, from) {
    const start = text.indexOf('{', from);
    let depth = 0;
    let inString = false;
    for (let index = start; start >= 0 && index < text.length; index += 1) {
      const character = text[index];
      if (inString) {
        if (character === '\\') index += 1;
        else if (character === '"') inString = false;
      } else if (character === '"') inString = true;
      else if (character === '{') depth += 1;
      else if (character === '}') {
        depth -= 1;
        if (depth > 0) continue;
        try {
          return JSON.parse(text.slice(start, index + 1));
        } catch {
          return null;
        }
      }
    }
    return null;
  }

  YTDB.parseSubsPage = (html) => {
    const config = {};
    for (const { index } of html.matchAll(/ytcfg\.set\(\s*\{/g)) Object.assign(config, jsonAt(html, index));
    const at = html.search(/ytInitialData["'\]]*\s*=\s*\{/);
    return { config, data: at < 0 ? null : jsonAt(html, at) };
  };

  // `renderer` is a channelRenderer, from a response or from an element of the page. Null without a valid ID.
  YTDB.readSubsChannel = (renderer) => {
    const id = renderer?.channelId;
    if (!isText(id) || !CHANNEL_ID.test(id)) return null;
    const name = renderer.title?.simpleText;
    return {
      id,
      handle: YTDB.normalizeHandle(renderer.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl),
      name: isText(name) ? name : null,
    };
  };

  // True or false if the response states it, and null if it does not.
  function readSignedIn(json) {
    const services = json?.responseContext?.serviceTrackingParams;
    const flags = (Array.isArray(services) ? services : [])
      .flatMap((service) => service?.params ?? [])
      .filter((param) => param?.key === 'logged_in');
    return flags.length ? flags.every(({ value }) => value === '1') : null;
  }

  // The part of the response that holds the list, or null.
  function findList(json) {
    const page = json?.contents?.twoColumnBrowseResultsRenderer;
    if (page) return page;
    const actions = json?.onResponseReceivedActions;
    if (!Array.isArray(actions)) return null;
    const added = actions.map((action) => action?.appendContinuationItemsAction?.continuationItems).filter(Array.isArray);
    return added.length ? added : null;
  }

  // For ytInitialData and for the responses to continuation requests.
  YTDB.parseSubsResponse = (json) => {
    const account = json?.responseContext?.mainAppWebResponseContext?.datasyncId;
    const result = {
      recognized: false, signedIn: readSignedIn(json), account: isText(account) ? account : null, channels: [], token: null,
    };
    const list = findList(json);
    if (list === null) return result;

    const channels = findAll(list, 'channelRenderer').map(YTDB.readSubsChannel);
    const tokens = findAll(list, 'continuationItemRenderer').map((item) => item?.continuationEndpoint?.continuationCommand?.token);
    const shelves = findAll(list, 'expandedShelfContentsRenderer').map((shelf) => shelf?.items);
    const recognized = channels.length > 0
      && channels.every((channel) => channel !== null)
      && tokens.every(isText)
      && new Set(tokens).size <= 1
      && shelves.every((items) => Array.isArray(items) && items.every((item) => item?.channelRenderer));
    return recognized ? { ...result, recognized, channels, token: tokens[0] ?? null } : result;
  };

  // The identifier of the account that this tab is signed in to, or null. Never store or show it: see accountKey.
  YTDB.readPageAccount = (window) => {
    const config = (window.wrappedJSObject ?? window).ytcfg;
    if (typeof config?.get !== 'function' || config.get('LOGGED_IN') !== true) return null;
    const account = config.get('DATASYNC_ID');
    return isText(account) ? account : null;
  };
})();
