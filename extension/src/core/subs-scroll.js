'use strict';

// The fallback for the list of subscriptions: reads the channels while the user scrolls /feed/channels.
(() => {
  const YTDB = (globalThis.YTDB ??= {});
  const PATH = '/feed/channels';
  const CHANNEL = 'ytd-channel-renderer';
  const LOADING = 'ytd-continuation-item-renderer';
  const CHECK_MS = 500;
  const STABLE_CHECKS = 5; // The end must last this many checks in a row, without new channels.
  const END_MARGIN = 50;

  const isDrawn = (element) => element.getClientRects().length > 0;
  // YouTube's component keeps the same channelRenderer that the responses have.
  const readData = (element) => (element.wrappedJSObject ?? element).data;
  const everyCheck = (callback) => {
    const timer = setInterval(callback, CHECK_MS);
    return () => clearInterval(timer);
  };

  // onProgress receives { count, complete }, or null when there is nothing to show.
  // onComplete receives { account, channels } once per visit.
  YTDB.createSubsScroll = ({ window, getAccount, onProgress, onComplete, isVisible = isDrawn, every = everyCheck }) => {
    const { document } = window;
    let stop = () => {};
    let account = null;
    let channels = new Map();
    let stableChecks = 0;

    function restart(newAccount) {
      account = newAccount;
      channels = new Map();
      stableChecks = 0;
    }

    // Earlier pages stay in the document, but hidden.
    const visible = (selector) => [...document.querySelectorAll(selector)].filter(isVisible);
    const isAtEnd = () => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - END_MARGIN;

    function check() {
      const current = getAccount();
      if (current !== account) restart(current);
      if (account === null) return;
      const before = channels.size;
      const read = visible(CHANNEL).map((element) => YTDB.readSubsChannel(readData(element)));
      for (const channel of read) if (channel) channels.set(channel.id, channel);

      const atEnd = channels.size > 0 && read.every(Boolean) && visible(LOADING).length === 0 && isAtEnd();
      stableChecks = atEnd && channels.size === before ? stableChecks + 1 : 0;
      const complete = stableChecks >= STABLE_CHECKS;
      onProgress({ count: channels.size, complete });
      if (!complete) return;
      stop();
      onComplete({ account, channels: [...channels.values()] });
    }

    // Call it when YouTube finishes a navigation.
    function navigate() {
      stop();
      stop = () => {};
      restart(null);
      onProgress(null);
      if (window.location.pathname === PATH) stop = every(check);
    }

    return { navigate };
  };
})();
