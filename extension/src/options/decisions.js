'use strict';

// The report of the dry-run decisions. It is only shown here and copied by the user.
(() => {
  const { YTDB } = globalThis;
  const log = YTDB.createDecisionLog({ storage: browser.storage, now: Date.now, onError: console.error });
  const at = (id) => document.getElementById(id);
  const report = at('log-report');

  async function show() {
    report.value = YTDB.decisionReport(await log.read());
    report.hidden = false;
    return '';
  }

  async function copy() {
    await show();
    await navigator.clipboard.writeText(report.value);
    return 'Copied.';
  }

  async function clear() {
    await log.clear();
    await show();
    return 'The decisions were deleted.';
  }

  const run = (action) => async () => {
    at('log-result').textContent = '';
    try {
      at('log-result').textContent = await action();
    } catch (error) {
      at('log-result').textContent = 'It failed. Try again.';
      console.error('[yt-debloat] decisions:', error);
    }
  };

  at('log-show').addEventListener('click', run(show));
  at('log-copy').addEventListener('click', run(copy));
  at('log-clear').addEventListener('click', run(clear));
})();
