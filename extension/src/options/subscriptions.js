'use strict';

// The state of the subscription list. The requests are made by a YouTube tab, which has the session.
(() => {
  const { YTDB } = globalThis;
  const store = YTDB.createSubsStore({ storage: browser.storage, crypto, now: Date.now });
  const at = (id) => document.getElementById(id);
  const refreshButton = at('subs-refresh');

  const SOURCES = { requests: 'by request', scroll: 'by scrolling' };
  const YOUTUBE = 'https://www.youtube.com/*';
  const NO_ACCESS = 'yt-debloat has no access to www.youtube.com, so it does nothing there. '
    + 'Open about:addons, choose yt-debloat, turn the access on in Permissions, and reload the YouTube tab.';
  const NO_TAB = 'Open YouTube in a tab, signed in, and try again. The list is read through that tab.';
  const NO_ANSWER = 'The YouTube tab does not answer. Reload it and try again.';
  const SIGNED_OUT = 'YouTube is signed out in that tab. Sign in and try again.';
  const ERRORS = {
    'signed-out': 'YouTube answered as signed out.',
    'account-changed': 'The account changed while reading the list. Reload the YouTube tab.',
    unrecognized: 'YouTube answered in a form that yt-debloat does not know.',
    'repeated-token': 'YouTube repeated a page of the list.',
    'page-limit': 'The list has more pages than expected.',
    timeout: 'YouTube took too long to answer.',
    network: 'The connection failed.',
    'no-session-cookie': 'The session cookie could not be read.',
    interrupted: 'Another tab took over.',
    busy: 'Another refresh is running. Wait a minute and try again.',
  };
  const errorText = (code) => ERRORS[code] ?? `YouTube or yt-debloat failed (${code}).`;
  const dateText = (time) => new Date(time).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });

  let shownKey = null;

  // The YouTube tab used most recently that answers: { tabId, key } or { problem }. The key is null if signed out.
  async function findTab() {
    if (!await browser.permissions.contains({ origins: [YOUTUBE] })) return { problem: NO_ACCESS };
    const tabs = await browser.tabs.query({ url: YOUTUBE });
    if (!tabs.length) return { problem: NO_TAB };
    for (const { id } of tabs.sort((a, b) => b.lastAccessed - a.lastAccessed)) {
      try {
        const answer = await browser.tabs.sendMessage(id, { type: 'subs-account' });
        if (answer) return answer.key === null ? { problem: SIGNED_OUT } : { tabId: id, key: answer.key };
      } catch {
        // Opened before the extension was installed, or unloaded by the browser.
      }
    }
    return { problem: NO_ANSWER };
  }

  // Without a tab the account is not known, but with a single stored list there is no doubt.
  async function onlyStoredKey() {
    const keys = Object.keys(await browser.storage.local.get(null)).filter((name) => name.startsWith(YTDB.SUBS_PREFIX));
    return keys.length === 1 ? keys[0].slice(YTDB.SUBS_PREFIX.length) : null;
  }

  async function show() {
    const record = shownKey === null ? null : await store.read(shownKey);
    if (!record?.status) at('subs-list').textContent = 'There is no complete list yet.';
    else {
      const { channels, source, completedAt } = record;
      const { trusted } = YTDB.subsFreshness(record, Date.now());
      at('subs-list').textContent = `${channels.length} channels, read ${SOURCES[source]} on ${dateText(completedAt)}.`
        + (trusted ? '' : ' It is too old to be used.');
    }
    const failure = record?.lastAttempt?.ok === false ? record.lastAttempt : null;
    at('subs-problem').textContent = failure ? `Last error, on ${dateText(failure.at)}: ${errorText(failure.error)}` : '';
  }

  async function update() {
    const { key, problem } = await findTab();
    if (problem === NO_ACCESS) at('subs-result').textContent = NO_ACCESS;
    shownKey = key ?? await onlyStoredKey();
    await show();
  }

  async function refresh() {
    const { problem, tabId, key } = await findTab();
    if (problem) return problem;
    shownKey = key;
    at('subs-result').textContent = 'Reading the list...';
    const { ok, error } = await browser.tabs.sendMessage(tabId, { type: 'subs-refresh' });
    await show();
    return ok ? 'The list was refreshed.' : errorText(error);
  }

  async function check(text) {
    const { status, channels } = shownKey === null ? {} : await store.read(shownKey);
    if (!status) return 'There is no complete list to check.';
    const isHandle = text.startsWith('@');
    const matched = YTDB.createSubsMatcher(channels)({
      handle: YTDB.normalizeHandle(isHandle ? text : `@${text}`),
      channelName: isHandle ? null : text,
    });
    return matched ? `Yes, it is in the list (same ${matched}).` : 'No, it is not in the list.';
  }

  const report = (error) => {
    at('subs-result').textContent = 'Something failed. Reload the YouTube tab and try again.';
    console.error('[yt-debloat] subscriptions:', error);
  };

  refreshButton.addEventListener('click', async () => {
    refreshButton.disabled = true;
    at('subs-result').textContent = '';
    try {
      at('subs-result').textContent = await refresh();
    } catch (error) {
      report(error);
    }
    refreshButton.disabled = false;
  });
  at('subs-check').addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      at('subs-answer').textContent = await check(at('subs-query').value.trim());
    } catch (error) {
      report(error);
    }
  });
  at('subs-query').addEventListener('input', () => { at('subs-answer').textContent = ''; });
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.keys(changes).some((name) => name.startsWith(YTDB.SUBS_PREFIX))) update().catch(report);
  });
  update().catch(report);
})();
