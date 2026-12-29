'use strict';

(() => {
  const YTDB = (globalThis.YTDB ??= {});
  const KEY = 'ytdb-css-flags';

  // Extension storage is asynchronous, so the page's localStorage keeps a copy that can be read before
  // the first paint. It is only a cache and holds nothing but the IDs of the enabled CSS features.
  YTDB.createCssFlags = ({ registry, window }) => {
    const features = registry.byType('css');

    function setFlags(isEnabled) {
      for (const { id } of features) window.document.documentElement.toggleAttribute(`data-ytdb-${id}`, isEnabled(id));
    }

    function readMirror() {
      try {
        const ids = JSON.parse(window.localStorage.getItem(KEY));
        return Array.isArray(ids) ? ids : null;
      } catch {
        return null; // Blocked or damaged. The defaults are used until the settings are read.
      }
    }

    function writeMirror(ids) {
      try {
        window.localStorage.setItem(KEY, JSON.stringify(ids));
      } catch {
        // Without the mirror a feature may flash, but it still works.
      }
    }

    function applyMirror() {
      const ids = readMirror() ?? features.filter((entry) => entry.defaultEnabled).map((entry) => entry.id);
      setFlags((id) => ids.includes(id));
    }

    function apply(enabled) {
      setFlags((id) => enabled[id] === true);
      writeMirror(features.filter(({ id }) => enabled[id] === true).map(({ id }) => id));
    }

    return { apply, applyMirror };
  };
})();
