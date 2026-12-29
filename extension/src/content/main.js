'use strict';

(() => {
  const { YTDB } = globalThis;
  const { registry } = YTDB;
  const report = (where, error) => console.error(`[yt-debloat] ${where}:`, error);

  // The value is the running version, so a reload can be confirmed from the page.
  document.documentElement.setAttribute('data-ytdb-loaded', browser.runtime.getManifest().version);

  const cssFlags = YTDB.createCssFlags({ registry, window });
  const behaviors = YTDB.createBehaviors({ registry, implementations: YTDB.implementations ?? {}, onError: report });
  YTDB.page = YTDB.createPage({ window });

  // Synchronous, before the first paint.
  cssFlags.applyMirror();
  YTDB.page.onNavigate(behaviors.navigate);
  YTDB.page.start();

  YTDB.createSettings({ registry, storage: browser.storage })
    .watch(({ features }) => {
      cssFlags.apply(features);
      behaviors.setEnabled(features);
    })
    .catch((error) => report('settings', error));
})();
