'use strict';

// Helpers shared by the probes. Redaction happens here, before anything reaches the popup.
globalThis.YTPROBE = {};
(() => {
  const P = globalThis.YTPROBE;

  P.sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  P.withTimeout = (promise, ms) => {
    let timer;
    const limit = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('timeout')), ms);
    });
    return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
  };

  // Last line of defence: hides channel IDs, emails and anything that looks like a token.
  P.scrub = (text) => String(text)
    .replace(/\bUC[\w-]{22}\b/g, '[channel-id]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[email]')
    .replace(/[\w%-]{25,}/g, (s) => (/\d/.test(s) && /[A-Z]/.test(s) ? '[long-value]' : s));

  P.errorText = (error) => P.scrub(`${error?.name ?? 'Error'}: ${error?.message ?? ''}`).slice(0, 160);

  P.yes = (value) => (value ? 'yes' : 'no');

  P.tally = (items) => {
    const counts = new Map();
    for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]);
  };

  P.tallyText = (items) => P.tally(items).map(([k, n]) => `${k} x${n}`).join(', ') || 'none';

  const safeKey = (key) => (/^[A-Za-z_$][\w$]{0,60}$/.test(key) ? key : '[key]');

  // Every occurrence of a key in plain JSON, with its path. Array indexes become [].
  P.findAll = (root, wanted) => {
    const found = [];
    const stack = [{ value: root, path: '' }];
    while (stack.length) {
      const { value, path } = stack.pop();
      if (value === null || typeof value !== 'object') continue;
      const entries = Array.isArray(value)
        ? value.map((v) => [`${path}[]`, v])
        : Object.keys(value).map((k) => {
          const next = path ? `${path}.${safeKey(k)}` : safeKey(k);
          if (k === wanted) found.push({ value: value[k], path: next });
          return [next, value[k]];
        });
      // Reversed so that results come out in document order.
      for (const [p, v] of entries.reverse()) stack.push({ value: v, path: p });
    }
    return found;
  };

  // Key names and types only, never values.
  P.shape = (value, depth) => {
    if (Array.isArray(value)) return value.length ? `[${P.shape(value[0], depth)}]` : '[]';
    if (value === null || typeof value !== 'object') return value === null ? 'null' : typeof value;
    if (depth === 0) return '{…}';
    return `{ ${Object.keys(value).map((k) => `${safeKey(k)}: ${P.shape(value[k], depth - 1)}`).join(', ')} }`;
  };

  // The JSON object that starts at the first "{" at or after `from`.
  P.jsonAt = (text, from) => {
    const start = text.indexOf('{', from);
    if (start < 0) return null;
    let depth = 0;
    let inString = false;
    for (let i = start; i < text.length; i += 1) {
      const c = text[i];
      if (inString) {
        if (c === '\\') i += 1;
        else if (c === '"') inString = false;
      } else if (c === '"') inString = true;
      else if (c === '{') depth += 1;
      else if (c === '}') {
        depth -= 1;
        if (depth === 0) {
          try { return JSON.parse(text.slice(start, i + 1)); } catch { return null; }
        }
      }
    }
    return null;
  };
})();
