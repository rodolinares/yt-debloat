'use strict';

// The evidence for the proving period: what low-views decided about each low-view card. It stays in the browser.
(() => {
  const YTDB = (globalThis.YTDB ??= {});
  const FEATURE = 'low-views';
  const PREFIX = 'decision:';
  // The card was not drawn completely, or the list had not arrived, so another decision may still come.
  const PROVISIONAL = ['not-regular-video', 'subscriptions-unconfirmed'];
  const WRITE_AFTER = 1000;

  const isProvisional = ({ reason }) => PROVISIONAL.includes(reason);

  function replaces(entry, earlier) {
    if (!earlier) return true;
    if (isProvisional(entry) && !isProvisional(earlier)) return false;
    return entry.action !== earlier.action || entry.reason !== earlier.reason;
  }

  function channelOf({ handle, channelName, channelId, severalChannels }) {
    if (severalChannels) return 'several channels';
    return handle === null ? channelName ?? channelId : `@${handle}`;
  }

  // `storage` is browser.storage. Each decision has its own key, so tabs cannot erase each other's.
  YTDB.createDecisionLog = ({
    storage, now, onError, limit = 500, schedule = (callback) => { setTimeout(callback, WRITE_AFTER); },
  }) => {
    let waiting = new Map(); // Storage key to entry.

    async function readStored() {
      const stored = Object.entries(await storage.local.get(null)).filter(([key]) => key.startsWith(PREFIX));
      return stored.sort(([, a], [, b]) => b.at - a.at);
    }

    async function flush() {
      const entries = [...waiting];
      waiting = new Map();
      try {
        const stored = await storage.local.get(entries.map(([key]) => key));
        const changed = entries.filter(([key, entry]) => replaces(entry, stored[key]));
        if (!changed.length) return;
        await storage.local.set(Object.fromEntries(changed));
        const old = (await readStored()).slice(limit).map(([key]) => key);
        if (old.length) await storage.local.remove(old);
      } catch (error) {
        onError('decision log', error);
      }
    }

    // `decisions` is what the pipeline returned for the card.
    function record(card, decisions) {
      const decision = decisions.find(({ id }) => id === FEATURE);
      const { videoId, viewText, viewCount, surface } = card;
      // By surface and not by reason: until the duration is drawn, the reason is another one.
      if (!decision || surface === 'other') return;
      if (videoId === null || viewCount === null || viewCount >= YTDB.LOW_VIEWS) return;
      const { action, reason } = decision;
      const key = `${PREFIX}${surface}:${videoId}`;
      const entry = { videoId, viewText, viewCount, channel: channelOf(card), surface, action, reason, at: now() };
      if (!replaces(entry, waiting.get(key))) return;
      if (!waiting.size) schedule(flush);
      waiting.set(key, entry);
    }

    const read = async () => (await readStored()).map(([, entry]) => entry);
    const clear = async () => storage.local.remove((await readStored()).map(([key]) => key));

    return { clear, flush, read, record };
  };

  // Plain text, with one line per decision and its fields separated by tabs.
  YTDB.decisionReport = (entries) => {
    if (!entries.length) return 'There are no decisions yet.';
    const dateText = (at) => new Date(at).toISOString().slice(0, 16).replace('T', ' ');
    const dates = entries.map(({ at }) => at);
    const sorted = [...entries].sort((a, b) => (a.action === 'keep') - (b.action === 'keep') || b.at - a.at);
    const reasons = new Map();
    for (const { reason } of sorted) reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
    const hidden = new Set(entries.filter(({ action }) => action === 'hide').map(({ videoId }) => videoId));
    return [
      `${entries.length} decisions, from ${dateText(Math.min(...dates))} to ${dateText(Math.max(...dates))} UTC`,
      `Videos that would be hidden: ${hidden.size}`,
      ...[...reasons].map(([reason, count]) => `${reason}: ${count}`),
      '',
      ['decision', 'reason', 'views', 'view text', 'channel', 'surface', 'date', 'video'].join('\t'),
      ...sorted.map(({ action, reason, viewCount, viewText, channel, surface, at, videoId }) => (
        [action, reason, viewCount, viewText ?? '?', channel ?? '?', surface, dateText(at), `https://www.youtube.com/watch?v=${videoId}`].join('\t'))),
    ].join('\n');
  };
})();
