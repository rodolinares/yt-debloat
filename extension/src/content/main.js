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
  const log = YTDB.createDecisionLog({ storage: browser.storage, now: Date.now, onError: report });
  let dryRun = false; // Until the settings are read.
  const watcher = YTDB.createCardWatcher({
    reader: YTDB.createCardReader(),
    window,
    onCard(element, card) {
      const decisions = pipeline.apply(element, card, { matchSubscription: currentMatcher() });
      if (dryRun) log.record(card, decisions);
    },
    onClear: pipeline.clear,
    onError: report,
  });
  let watching = false;
  const refreshCards = () => { if (watching) watcher.refresh(); };

  YTDB.createSettings({ registry, storage: browser.storage })
    .watch((settings) => {
      cssFlags.apply(settings.features);
      behaviors.setEnabled(settings.features);
      pipeline.configure(settings);
      dryRun = settings.dryRun;
      if (watching) watcher.refresh();
      else watcher.start();
      watching = true;
    })
    .catch((error) => report('settings', error));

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

  // The list in use: { account, key, record, match, trusted }, or null.
  let list = null;
  let lastRead = 0;

  // Null unless there is a complete, recent list of the account that this tab is signed in to now.
  function currentMatcher() {
    if (list === null || list.account !== getAccount()) return null;
    return YTDB.subsFreshness(list.record, Date.now()).trusted ? list.match : null;
  }

  async function readList() {
    lastRead += 1;
    const reading = lastRead;
    const account = getAccount();
    let next = null;
    if (account !== null) {
      const key = await store.accountKey(account);
      const record = await store.read(key);
      const { trusted } = YTDB.subsFreshness(record, Date.now());
      next = { account, key, record, match: YTDB.createSubsMatcher(record.channels), trusted };
    }
    if (reading !== lastRead) return; // A later reading has the current list.
    const version = (value) => JSON.stringify([value?.key, value?.trusted, value?.record.completedAt]);
    const changed = version(next) !== version(list);
    list = next;
    if (changed) refreshCards();
  }
  const updateList = () => { readList().catch((error) => report('subscriptions', error)); };

  const refreshIfDue = () => { refreshList().catch((error) => report('subscriptions', error)); };

  // The account is known when the page's own scripts have run. A tab can also stay open for days.
  for (const task of [updateList, refreshIfDue]) {
    document.addEventListener('DOMContentLoaded', task);
    YTDB.page.onNavigate(task);
    setInterval(task, 3_600_000);
  }
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && Object.keys(changes).some((name) => name.startsWith(YTDB.SUBS_PREFIX))) updateList();
  });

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
