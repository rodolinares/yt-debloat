'use strict';

(() => {
  const YTDB = (globalThis.YTDB ??= {});
  const ELEMENT = 1;

  // Reports each card when it appears and every time what is read from it changes. YouTube fills cards after
  // adding them and may reuse them for other videos, so no card is ever finished.
  YTDB.createCardWatcher = ({ reader, window, onCard, onClear, onError }) => {
    const { document } = window;
    let fingerprints = new WeakMap(); // Element to everything that was read from it, as text.

    function update(element) {
      if (!element.isConnected) return;
      try {
        const card = reader.read(element);
        const fingerprint = JSON.stringify(card);
        if (fingerprints.get(element) === fingerprint) return;
        if (fingerprints.has(element)) onClear(element);
        fingerprints.set(element, fingerprint);
        onCard(element, card, () => isCurrent(element, fingerprint));
      } catch (error) {
        // The earlier result belongs to other content, and without a reading the card stays visible.
        fingerprints.delete(element);
        onClear(element);
        onError('card', error);
      }
    }

    function process(records) {
      const changed = new Set();
      for (const { type, target, addedNodes } of records) {
        const card = reader.cardOf(target);
        if (card) changed.add(card);
        else if (type === 'attributes') reader.find(target).forEach((found) => changed.add(found));
        else {
          for (const node of addedNodes) {
            if (node.nodeType === ELEMENT) reader.find(node).forEach((found) => changed.add(found));
          }
        }
      }
      changed.forEach(update);
    }

    const observer = new window.MutationObserver(process);

    // For asynchronous results: false if the card has changed since then, even if that was not reported yet.
    function isCurrent(element, fingerprint) {
      process(observer.takeRecords());
      return fingerprints.get(element) === fingerprint;
    }

    // Delivers every card again, for example after a change of settings. Forgetting the fingerprints also
    // covers the cards that are out of the page now and may come back.
    function refresh() {
      fingerprints = new WeakMap();
      reader.find(document).forEach(update);
    }

    function start() {
      observer.observe(document, { subtree: true, childList: true, characterData: true, attributeFilter: reader.attributes });
      refresh();
    }

    return { refresh, start };
  };
})();
