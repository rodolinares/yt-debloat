'use strict';

// A1: can the full subscription list be read with requests?
(() => {
  const P = globalThis.YTPROBE;
  const ORIGIN = 'https://www.youtube.com';
  const PAGE_LIMIT = 80;
  const PAUSE_MS = 900;
  const TIMEOUT_MS = 20000;

  const TRANSPORTS = {
    'content-script fetch': (url, init) => fetch(url, init),
    'content.fetch': (url, init) => {
      if (typeof content === 'undefined' || !content.fetch) throw new Error('content.fetch is not available');
      return content.fetch(url, init);
    },
  };

  function parsePage(html) {
    const config = {};
    for (const match of html.matchAll(/ytcfg\.set\(\s*\{/g)) {
      Object.assign(config, P.jsonAt(html, match.index));
    }
    const at = html.search(/ytInitialData["'\]]*\s*=\s*\{/);
    return { config, data: at < 0 ? null : P.jsonAt(html, at) };
  }

  function readChannels(json) {
    return P.findAll(json, 'channelRenderer').map(({ value, path }) => {
      const endpoint = value?.navigationEndpoint?.browseEndpoint ?? {};
      const id = [value?.channelId, endpoint.browseId].find((v) => /^UC[\w-]{22}$/.test(v ?? '')) ?? null;
      const base = endpoint.canonicalBaseUrl ?? '';
      const handle = base.startsWith('/@') ? base.slice(2) : null;
      const name = value?.title?.simpleText ?? value?.title?.runs?.[0]?.text ?? null;
      return { id, handle, name, path, raw: value };
    });
  }

  function readTokens(json) {
    const found = [];
    for (const item of P.findAll(json, 'continuationItemRenderer')) {
      for (const command of P.findAll(item.value, 'continuationCommand')) {
        if (typeof command.value?.token === 'string') {
          found.push({ token: command.value.token, path: `${item.path}.${command.path}.token` });
        }
      }
    }
    return found;
  }

  function signedIn(json) {
    const flag = P.findAll(json?.responseContext, 'params')
      .flatMap(({ value }) => (Array.isArray(value) ? value : []))
      .find((p) => p?.key === 'logged_in');
    return flag ? flag.value === '1' : null;
  }

  // Variant B. The header is built here, sent to www.youtube.com, and never shown or stored.
  async function authHeaders(config) {
    const cookies = new Map(document.cookie.split('; ').map((c) => {
      const cut = c.indexOf('=');
      return [c.slice(0, cut), c.slice(cut + 1)];
    }));
    const secret = cookies.get('SAPISID') ?? cookies.get('__Secure-3PAPISID');
    if (!secret) throw new Error('the session cookie needed for variant B is not readable');
    const time = Math.floor(Date.now() / 1000);
    const bytes = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(`${time} ${secret} ${ORIGIN}`));
    const hex = [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
    return {
      Authorization: `SAPISIDHASH ${time}_${hex}`,
      'X-Goog-AuthUser': String(config.SESSION_INDEX ?? 0),
      'X-Origin': ORIGIN,
    };
  }

  async function browse(config, token, transport, variant) {
    const headers = { 'Content-Type': 'application/json' };
    if (variant === 'B') Object.assign(headers, await authHeaders(config));
    const response = await P.withTimeout(TRANSPORTS[transport](`${ORIGIN}/youtubei/v1/browse?prettyPrint=false`, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({ context: config.INNERTUBE_CONTEXT, continuation: token }),
    }), TIMEOUT_MS);
    const text = await P.withTimeout(response.text(), TIMEOUT_MS);
    let json = null;
    try { json = JSON.parse(text); } catch { /* reported as unreadable below */ }
    return { status: response.status, json };
  }

  async function digest(value, salt) {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + value));
    return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
  }

  // Compares with the previous run through a salted hash kept in the probe's own storage.
  async function accountLines(config) {
    const id = typeof config.DATASYNC_ID === 'string' ? config.DATASYNC_ID : '';
    const parts = id.split('||');
    const lines = [
      `DATASYNC_ID present: ${P.yes(id)}`,
      `DATASYNC_ID parts separated by "||": ${parts.length}, non-empty: ${parts.filter(Boolean).length}`,
      `DELEGATED_SESSION_ID present: ${P.yes(config.DELEGATED_SESSION_ID)}`,
      `USER_SESSION_ID present: ${P.yes(config.USER_SESSION_ID)}`,
      `SESSION_INDEX present: ${P.yes(config.SESSION_INDEX !== undefined)}`,
    ];
    if (!id) return lines;
    const { account } = await browser.storage.local.get('account');
    const salt = account?.salt ?? crypto.randomUUID();
    const hash = await digest(id, salt);
    // timeOrigin identifies this page load, so two runs in one load are not called a reload.
    const load = performance.timeOrigin;
    if (!account) lines.push('Same after a reload: not known yet (reload the tab with F5 and run this probe again)');
    else {
      lines.push(`Page was reloaded since the previous run: ${P.yes(account.load !== load)}`);
      lines.push(`Same as in the previous run: ${P.yes(account.hash === hash)}`);
    }
    await browser.storage.local.set({ account: { salt, hash, load } });
    return lines;
  }

  P.subs = async (progress) => {
    const out = ['== A1: subscriptions =='];
    let page = null;
    let pageTransport = null;
    for (const transport of Object.keys(TRANSPORTS)) {
      try {
        progress(`requesting /feed/channels (${transport})`);
        const response = await P.withTimeout(
          TRANSPORTS[transport](`${ORIGIN}/feed/channels`, { credentials: 'include' }), TIMEOUT_MS);
        const parsed = parsePage(await P.withTimeout(response.text(), TIMEOUT_MS));
        const finalPath = new URL(response.url).pathname;
        out.push(`GET /feed/channels, ${transport}: status ${response.status}, final path ${P.scrub(finalPath)}, `
          + `LOGGED_IN ${parsed.config.LOGGED_IN}, ytInitialData found: ${P.yes(parsed.data)}`);
        if (response.ok && parsed.data && parsed.config.LOGGED_IN === true) {
          page = parsed;
          pageTransport = transport;
          break;
        }
      } catch (error) {
        out.push(`GET /feed/channels, ${transport}: failed, ${P.errorText(error)}`);
      }
    }
    if (!page) {
      out.push('RESULT: stopped, no signed-in page with data was received');
      return out.join('\n');
    }

    const { config, data } = page;
    out.push(`Page received with: ${pageTransport}`);
    out.push(`INNERTUBE_CONTEXT present: ${P.yes(config.INNERTUBE_CONTEXT)}`);
    out.push('', '-- Account identifier --', ...await accountLines(config));

    const channels = readChannels(data);
    const perPage = [channels.length];
    let tokens = readTokens(data);
    const structure = { page: data, channel: channels[0], token: tokens[0], continuation: null };
    const seen = new Set();
    const statuses = [];
    const loginFlags = [];
    const attempts = [];
    const sameAccount = [];
    let method = null;
    let stop = null;

    while (tokens.length) {
      const { token } = tokens[0];
      if (seen.has(token)) { stop = 'repeated token'; break; }
      if (perPage.length >= PAGE_LIMIT) { stop = `page limit (${PAGE_LIMIT})`; break; }
      seen.add(token);
      progress(`page ${perPage.length + 1}, ${channels.length} channels so far`);
      await P.sleep(PAUSE_MS);

      // Cookies alone, in both transports, before the extra header is ever used.
      const options = method ? [method] : [
        ['content-script fetch', 'A'], ['content.fetch', 'A'],
        ['content-script fetch', 'B'], ['content.fetch', 'B'],
      ];
      let good = null;
      for (const option of options) {
        const label = `${option[0]}, ${option[1] === 'A' ? 'cookies alone' : 'variant B header'}`;
        try {
          const result = await browse(config, token, ...option);
          const login = signedIn(result.json);
          const got = readChannels(result.json);
          const ok = result.status === 200 && login !== false && got.length > 0;
          statuses.push(result.status);
          if (!method) {
            attempts.push(`${label}: status ${result.status}, signed in ${login ?? 'not stated'}, `
              + `channels ${got.length}, top keys ${P.shape(result.json, 1)}`);
          }
          if (ok) {
            good = { result, got, login };
            method = option;
            break;
          }
        } catch (error) {
          attempts.push(`${label}: failed, ${P.errorText(error)}`);
        }
        await P.sleep(PAUSE_MS);
      }
      if (!good) { stop = `no method worked for page ${perPage.length + 1}`; break; }

      loginFlags.push(String(good.login ?? 'not stated'));
      const sync = good.result.json?.responseContext?.mainAppWebResponseContext?.datasyncId;
      sameAccount.push(sync === undefined ? 'absent' : P.yes(sync === config.DATASYNC_ID));
      channels.push(...good.got);
      perPage.push(good.got.length);
      tokens = readTokens(good.result.json);
      structure.continuation ??= { json: good.result.json, channel: good.got[0], token: tokens[0] };
    }

    const unique = new Set(channels.map((c) => c.id ?? c.handle ?? c.name));
    const has = (key) => channels.filter((c) => c[key]).length;
    out.push('', '-- Continuations --');
    out.push(`First page has a continuation token: ${P.yes(structure.token)}`);
    out.push('Attempts for the first continuation:', ...(attempts.length ? attempts.map((a) => `  ${a}`) : ['  none needed']));
    out.push(`Method used: ${method ? `${method[0]}, ${method[1] === 'A' ? 'cookies alone' : 'variant B header'}` : 'none'}`);
    out.push(`Status codes: ${P.tallyText(statuses)}`);
    out.push(`Continuation responses signed in: ${P.tallyText(loginFlags)}`);
    out.push(`Response datasyncId equals the page's DATASYNC_ID: ${P.tallyText(sameAccount)}`);
    out.push(`End reached: ${P.yes(!stop)}${stop ? ` (${stop})` : ''}`);
    out.push('', '-- Channels --');
    out.push(`Pages: ${perPage.length}, channels per page: ${perPage.join(', ')}`);
    out.push(`Total: ${channels.length}, distinct: ${unique.size}`);
    out.push(`With ID: ${has('id')}, with handle: ${has('handle')}, with name: ${has('name')}`);
    out.push(`Handles with non-ASCII or percent-encoded characters: ${channels.filter((c) => /[^\w.-]/.test(c.handle ?? '')).length}`);
    out.push('', '-- Structure (key names only) --');
    out.push(`Renderers on the first page: ${rendererTally(structure.page)}`);
    out.push(`Channel path, first page: ${structure.channel?.path ?? 'none'}`);
    out.push(`Token path, first page: ${structure.token?.path ?? 'none'}`);
    out.push(`Channel keys: ${structure.channel ? P.shape(structure.channel.raw, 3) : 'none'}`);
    if (structure.continuation) {
      const { json, channel, token } = structure.continuation;
      out.push(`Continuation top keys: ${P.shape(json, 1)}`);
      out.push(`Channel path, continuation: ${channel?.path ?? 'none'}`);
      out.push(`Token path, continuation: ${token?.path ?? 'none on that page'}`);
    }
    return out.join('\n');
  };

  function rendererTally(json) {
    const names = [];
    const stack = [json];
    while (stack.length) {
      const value = stack.pop();
      if (value === null || typeof value !== 'object') continue;
      for (const [k, v] of Object.entries(value)) {
        if (/(Renderer|ViewModel)$/.test(k)) names.push(k);
        stack.push(v);
      }
    }
    return P.tally(names).slice(0, 25).map(([k, n]) => `${k} x${n}`).join(', ');
  }
})();
