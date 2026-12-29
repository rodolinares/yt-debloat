'use strict';

// Requests the complete list of subscriptions as "variant B" of section 2 of docs/PLAN.md.
// Fails with a short code. Codes never contain text from YouTube, cookies, tokens or the account.
(() => {
  const YTDB = (globalThis.YTDB ??= {});
  const ORIGIN = 'https://www.youtube.com';
  const SESSION_COOKIES = ['SAPISID', '__Secure-3PAPISID'];

  class SubsError extends Error {}
  const fail = (code) => { throw new SubsError(code); };

  function readSessionCookie(cookies) {
    const values = new Map(cookies.split('; ').map((cookie) => {
      const [name, ...value] = cookie.split('=');
      return [name, value.join('=')];
    }));
    return SESSION_COOKIES.map((name) => values.get(name)).find(Boolean) ?? fail('no-session-cookie');
  }

  // `pause` waits that many milliseconds. `getCookies` returns document.cookie.
  YTDB.createSubsFetch = ({
    fetch, crypto, getCookies, now, pause, timeoutMs = 20_000, pauseMs = 900, pageLimit = 60,
  }) => {
    // Built for each request, sent only to www.youtube.com, and never stored, logged or shown.
    async function authorize(config) {
      const time = Math.floor(now() / 1000);
      const text = new TextEncoder().encode(`${time} ${readSessionCookie(getCookies())} ${ORIGIN}`);
      const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-1', text))];
      return {
        Authorization: `SAPISIDHASH ${time}_${hash.map((byte) => byte.toString(16).padStart(2, '0')).join('')}`,
        'X-Goog-AuthUser': String(config.SESSION_INDEX ?? 0),
        'X-Origin': ORIGIN,
      };
    }

    // The timeout also covers the body. A redirect is not followed: signed out, it leads to another site.
    async function request(path, init) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(`${ORIGIN}${path}`, {
          ...init, credentials: 'include', redirect: 'manual', signal: controller.signal,
        });
        if (response.type === 'opaqueredirect') fail('signed-out');
        if (!response.ok) fail(`http-${response.status}`);
        return await response.text();
      } catch (error) {
        if (error instanceof SubsError) throw error;
        return fail(controller.signal.aborted ? 'timeout' : 'network');
      } finally {
        clearTimeout(timer);
      }
    }

    async function requestFirstPage(account) {
      const { config, data } = YTDB.parseSubsPage(await request('/feed/channels'));
      if (config.LOGGED_IN === undefined || data === null) fail('unrecognized');
      const page = YTDB.parseSubsResponse(data);
      if (config.LOGGED_IN !== true || page.signedIn === false) fail('signed-out');
      if (config.DATASYNC_ID !== account || (page.account ?? account) !== account) fail('account-changed');
      return { config, page };
    }

    async function requestContinuation(config, continuation, account) {
      const { INNERTUBE_CONTEXT: context } = config;
      if (!context) fail('unrecognized');
      const text = await request('/youtubei/v1/browse?prettyPrint=false', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...await authorize(config) },
        body: JSON.stringify({ context, continuation }),
      });
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        fail('unrecognized');
      }
      const page = YTDB.parseSubsResponse(json);
      if (page.signedIn !== true) fail('signed-out');
      if (page.account !== account) fail('account-changed');
      return page;
    }

    async function readAll({ account, onProgress = () => {} }) {
      const channels = new Map();
      const tokens = new Set();
      const first = await requestFirstPage(account);
      let { page } = first;
      for (let pages = 1; ; pages += 1) {
        if (!page.recognized) fail('unrecognized');
        for (const channel of page.channels) channels.set(channel.id, channel);
        if (await onProgress(channels.size) === false) fail('interrupted');
        if (page.token === null) return [...channels.values()];
        if (tokens.has(page.token)) fail('repeated-token');
        if (pages >= pageLimit) fail('page-limit');
        tokens.add(page.token);
        await pause(pauseMs);
        page = await requestContinuation(first.config, page.token, account);
      }
    }

    // `account` is the one that the tab is signed in to. `onProgress(count)` can return false to stop.
    return async (options) => {
      try {
        return { ok: true, channels: await readAll(options) };
      } catch (error) {
        // Other errors are mistakes in this code. Their text is not kept, because it could quote private data.
        return { ok: false, error: error instanceof SubsError ? error.message : 'internal' };
      }
    };
  };
})();
