'use strict';

// Runs one probe at a time and keeps its report, so closing the popup does not lose it.
(() => {
  const P = globalThis.YTPROBE;
  const state = { running: false, progress: '', report: '' };

  async function run(name) {
    Object.assign(state, { running: true, progress: 'starting', report: '' });
    try {
      state.report = await P[name]((text) => { state.progress = text; });
    } catch (error) {
      state.report = `The probe "${name}" stopped: ${P.errorText(error)}`;
    }
    state.running = false;
  }

  browser.runtime.onMessage.addListener((message) => {
    if (['subs', 'cards', 'oembed'].includes(message?.start) && !state.running) run(message.start);
    return Promise.resolve({ ...state });
  });
})();
