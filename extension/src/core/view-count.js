'use strict';

(() => {
  const YTDB = (globalThis.YTDB ??= {});
  const ZEROS = { k: 3, thousand: 3, m: 6, million: 6, b: 9, billion: 9 };
  const NONE = /^no views$/i;
  const PLAIN = /^(\d{1,3}(?:,\d{3})+|\d{1,12})(?: views?)?$/i;
  const SHORTENED = /^(\d{1,3})(?:\.(\d{1,2}))? ?(k|m|b|thousand|million|billion)(?: views?)?$/i;

  // English only. Returns null for anything that is not certainly a view count.
  YTDB.parseViewCount = (text) => {
    if (typeof text !== 'string') return null;
    const clean = text.replace(/\s+/g, ' ').trim();
    if (NONE.test(clean)) return 0;
    const plain = PLAIN.exec(clean);
    if (plain) return Number(plain[1].replaceAll(',', ''));
    const shortened = SHORTENED.exec(clean);
    if (!shortened) return null;
    const [, whole, decimals = '', unit] = shortened;
    // Built as text, because 4.6 * 1000 is not exact.
    return Number(whole + decimals.padEnd(ZEROS[unit.toLowerCase()], '0'));
  };
})();
