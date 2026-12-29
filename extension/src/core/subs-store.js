'use strict';

// The stored lists of subscriptions, one per account. Section 3.6 of docs/PLAN.md has the rules.
(() => {
  const YTDB = (globalThis.YTDB ??= {});
  const HOUR = 3_600_000;
  const REFRESH_AFTER = 24 * HOUR;
  const TRUST_FOR = 7 * 24 * HOUR;
  const RETRY_AFTER = HOUR;
  const LEASE = 60_000; // Longer than one request with its timeout. Each page renews it.
  const LEASE_CHECK = 250;
  const SOURCES = ['requests', 'scroll'];
  const NO_LIST = { status: null, source: null, completedAt: null, channels: [] };

  YTDB.SUBS_PREFIX = 'subs:';

  const hasChannels = (channels) => Array.isArray(channels) && channels.length > 0;

  // `storage` is browser.storage.
  YTDB.createSubsStore = ({ storage, crypto, now }) => {
    const listKey = (key) => `${YTDB.SUBS_PREFIX}${key}`;
    const leaseKey = (key) => `subs-lease:${key}`;
    const get = async (name) => (await storage.local.get(name))[name];

    // The account identifier itself is never stored.
    async function accountKey(account) {
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(account)));
      // Spread first: in a Firefox content script, slicing the array itself is forbidden.
      return [...hash].slice(0, 8).map((byte) => byte.toString(16).padStart(2, '0')).join('');
    }

    async function read(key) {
      const { status, source, completedAt, channels, lastAttempt = null } = (await get(listKey(key))) ?? {};
      const complete = status === 'complete' && Number.isFinite(completedAt) && hasChannels(channels);
      return { ...(complete ? { status, source, completedAt, channels } : NO_LIST), lastAttempt };
    }

    // The only way to replace a list.
    async function saveComplete(key, { source, channels }) {
      if (!SOURCES.includes(source) || !hasChannels(channels)) throw new Error('This is not a complete list');
      const at = now();
      await storage.local.set({
        [listKey(key)]: { status: 'complete', source, completedAt: at, channels, lastAttempt: { at, ok: true, error: null } },
      });
    }

    async function saveFailure(key, error) {
      const stored = await get(listKey(key));
      await storage.local.set({ [listKey(key)]: { ...stored, lastAttempt: { at: now(), ok: false, error } } });
    }

    const setLease = (key, owner) => storage.local.set({ [leaseKey(key)]: { owner, until: now() + LEASE } });

    async function ownsLease(key, owner) {
      return (await get(leaseKey(key)))?.owner === owner;
    }

    // Storage has no locks: of the tabs that write at the same time, the last one keeps the lease.
    async function takeLease(key, owner, pause) {
      const { until } = (await get(leaseKey(key))) ?? {};
      if (until > now() && until <= now() + LEASE) return false;
      await setLease(key, owner);
      await pause(LEASE_CHECK);
      return ownsLease(key, owner);
    }

    async function renewLease(key, owner) {
      if (!await ownsLease(key, owner)) return false;
      await setLease(key, owner);
      return true;
    }

    async function releaseLease(key, owner) {
      if (await ownsLease(key, owner)) await storage.local.remove(leaseKey(key));
    }

    return { accountKey, now, read, releaseLease, renewLease, saveComplete, saveFailure, takeLease };
  };

  // Only a trusted list can be used. A list that is due is refreshed, but it can still be trusted.
  YTDB.subsFreshness = ({ status, completedAt }, now) => {
    const age = now - completedAt;
    const usable = status === 'complete' && age >= 0;
    return { trusted: usable && age <= TRUST_FOR, due: !usable || age > REFRESH_AFTER };
  };

  // Refreshes the list of this tab's account. Returns { ok, error? }, or null if it is not due yet.
  YTDB.createSubsRefresh = ({ store, fetchList, getAccount, newId, pause }) => {
    async function isDue(key) {
      const record = await store.read(key);
      const sinceFailure = record.lastAttempt?.ok === false ? store.now() - record.lastAttempt.at : Infinity;
      return YTDB.subsFreshness(record, store.now()).due && !(sinceFailure >= 0 && sinceFailure < RETRY_AFTER);
    }

    return async ({ manual = false } = {}) => {
      const account = getAccount();
      if (account === null) return { ok: false, error: 'signed-out' };
      const key = await store.accountKey(account);
      if (!manual && !await isDue(key)) return null;
      const owner = newId();
      if (!await store.takeLease(key, owner, pause)) return { ok: false, error: 'busy' };
      try {
        // Another tab may have finished just before.
        if (!manual && !await isDue(key)) return null;
        const result = await fetchList({ account, onProgress: () => store.renewLease(key, owner) });
        if (!result.ok) {
          // Without the lease, another tab is working and records its own result.
          if (await store.renewLease(key, owner)) await store.saveFailure(key, result.error);
          return { ok: false, error: result.error };
        }
        await store.saveComplete(key, { source: 'requests', channels: result.channels });
        return { ok: true };
      } finally {
        await store.releaseLease(key, owner);
      }
    };
  };

  const normalizeName = (name) => (
    typeof name === 'string' ? name.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase() || null : null
  );

  // Returns a function that takes a card, or any object with some of its channel fields, and says what matched:
  // 'id', 'handle', 'name' or null. Handles come from YTDB.normalizeHandle.
  YTDB.createSubsMatcher = (channels) => {
    const setOf = (values) => new Set(values.filter((value) => value !== null));
    const ids = setOf(channels.map(({ id }) => id));
    const handles = setOf(channels.map(({ handle }) => handle));
    const names = setOf(channels.map(({ name }) => normalizeName(name)));
    return ({ channelId, handle, channelName }) => {
      if (ids.has(channelId)) return 'id';
      if (handles.has(handle)) return 'handle';
      return names.has(normalizeName(channelName)) ? 'name' : null;
    };
  };
})();
