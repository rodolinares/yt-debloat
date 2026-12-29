'use strict';

(() => {
  const { YTDB } = globalThis;
  const { registry } = YTDB;
  const implementations = YTDB.implementations ?? {};
  const report = (where, error) => console.error(`[yt-debloat] ${where}:`, error);

  // The value is the running version, so a reload can be confirmed from the page.
  document.documentElement.setAttribute('data-ytdb-loaded', browser.runtime.getManifest().version);

  const cssFlags = YTDB.createCssFlags({ registry, window });
  const behaviors = YTDB.createBehaviors({ registry, implementations, onError: report });
  YTDB.page = YTDB.createPage({ window });

  // Synchronous, before the first paint.
  cssFlags.applyMirror();
  YTDB.page.onNavigate(behaviors.navigate);
  YTDB.page.start();

  const pipeline = YTDB.createCardPipeline({ registry, implementations, onError: report });
  const watcher = YTDB.createCardWatcher({
    reader: YTDB.createCardReader(),
    window,
    onCard: (element, card) => pipeline.apply(element, card),
    onClear: pipeline.clear,
    onError: report,
  });
  let watching = false;

  YTDB.createSettings({ registry, storage: browser.storage })
    .watch((settings) => {
      cssFlags.apply(settings.features);
      behaviors.setEnabled(settings.features);
      pipeline.configure(settings);
      if (watching) watcher.refresh();
      else watcher.start();
      watching = true;
    })
    .catch((error) => report('settings', error));

  // The list of subscriptions. Nothing uses it yet.
  const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
  const getAccount = () => YTDB.readPageAccount(window);
  const store = YTDB.createSubsStore({ storage: browser.storage, crypto, now: Date.now });
  const refreshList = YTDB.createSubsRefresh({
    store,
    fetchList: YTDB.createSubsFetch({
      fetch: (...request) => fetch(...request), crypto, getCookies: () => document.cookie, now: Date.now, pause,
    }),
    getAccount,
    newId: () => crypto.randomUUID(),
    pause,
  });
  const refreshIfDue = () => { refreshList().catch((error) => report('subscriptions', error)); };

  // The account is known when the page's own scripts have run. A tab can also stay open for days.
  document.addEventListener('DOMContentLoaded', refreshIfDue);
  YTDB.page.onNavigate(refreshIfDue);
  setInterval(refreshIfDue, 3_600_000);

  const scroll = YTDB.createSubsScroll({
    window,
    getAccount,
    onProgress(state) {
      const text = state && `yt-debloat: ${state.count} channels read. ${state.complete ? 'The list is complete.' : 'Scroll down to the end of the page.'}`;
      if (text) document.documentElement.setAttribute('data-ytdb-subs', text);
      else document.documentElement.removeAttribute('data-ytdb-subs');
    },
    onComplete({ account, channels }) {
      store.accountKey(account)
        .then((key) => store.saveComplete(key, { source: 'scroll', channels }))
        .catch((error) => report('subscriptions', error));
    },
  });
  YTDB.page.onNavigate(scroll.navigate);
  scroll.navigate();

  // Requests from the options page. The account leaves this tab only as the key of its list.
  const answers = {
    'subs-account': async () => {
      const account = getAccount();
      return { key: account === null ? null : await store.accountKey(account) };
    },
    'subs-refresh': () => refreshList({ manual: true }),
  };
  browser.runtime.onMessage.addListener((message) => (
    Object.hasOwn(answers, message?.type) ? answers[message.type]() : undefined
  ));
})();
