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
})();
