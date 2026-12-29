'use strict';

(() => {
  const YTDB = (globalThis.YTDB ??= {});
  const ATTRIBUTE = 'data-ytdb-page';
  const PAGES = {
    '/': 'home',
    '/results': 'search',
    '/watch': 'watch',
    '/playlist': 'playlist',
    '/feed/history': 'history',
    '/feed/subscriptions': 'subscriptions',
    '/shorts': 'shorts',
  };
  const SHORT = /^\/shorts\//;
  const CHANNEL = /^\/(@|channel\/|c\/|user\/)[^/]/;

  YTDB.detectPage = (url) => {
    const path = new URL(url).pathname.replace(/(.)\/$/, '$1');
    if (Object.hasOwn(PAGES, path)) return PAGES[path];
    if (SHORT.test(path)) return 'shorts';
    if (CHANNEL.test(path)) return 'channel';
    return 'other';
  };

  YTDB.createPage = ({ window }) => {
    const { document, location } = window;
    const callbacks = [];
    let lastVisit = null;

    const current = () => YTDB.detectPage(location.href);
    const updateAttribute = () => document.documentElement.setAttribute(ATTRIBUTE, current());

    function visit() {
      updateAttribute();
      if (location.href === lastVisit) return;
      lastVisit = location.href;
      for (const callback of callbacks) callback(current());
    }

    function start() {
      // The attribute follows the URL as early as possible, so that page-limited CSS causes no flash.
      // Callbacks wait until YouTube has finished the navigation.
      window.addEventListener('popstate', updateAttribute);
      document.addEventListener('yt-navigate-start', updateAttribute);
      document.addEventListener('yt-page-data-updated', updateAttribute);
      document.addEventListener('yt-navigate-finish', visit);
      visit();
    }

    return { current, onNavigate: (callback) => { callbacks.push(callback); }, start };
  };
})();
