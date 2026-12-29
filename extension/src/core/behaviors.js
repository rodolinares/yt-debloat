'use strict';

(() => {
  const YTDB = (globalThis.YTDB ??= {});

  YTDB.createBehaviors = ({ registry, implementations, onError }) => {
    const running = new Map(); // ID to cleanup function, or undefined if it has none.
    let enabled = {};
    let page = null; // Unknown until the first navigation.

    function attempt(id, action) {
      try {
        return action();
      } catch (error) {
        onError(id, error);
        return undefined;
      }
    }

    function stop(id) {
      const cleanup = running.get(id);
      running.delete(id);
      if (typeof cleanup === 'function') attempt(id, cleanup);
    }

    function update() {
      for (const { id } of registry.byType('behavior')) {
        if (enabled[id] !== true) stop(id);
        else if (page !== null && !running.has(id)) running.set(id, attempt(id, () => implementations[id].start(page)));
      }
    }

    function navigate(newPage) {
      for (const id of [...running.keys()]) stop(id);
      page = newPage;
      update();
    }

    function setEnabled(features) {
      enabled = features;
      update();
    }

    return { navigate, setEnabled };
  };
})();
