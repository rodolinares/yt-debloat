'use strict';

(() => {
  const YTDB = (globalThis.YTDB ??= {});
  const KEY = 'settings';

  const asObject = (value) => (value !== null && typeof value === 'object' ? value : {});

  // `storage` is browser.storage.
  YTDB.createSettings = ({ registry, storage }) => {
    let lastSave = Promise.resolve();

    const readStored = async () => asObject((await storage.local.get(KEY))[KEY]);

    // Only known features and valid values get through. Everything else uses the default.
    function normalize(value) {
      const stored = asObject(value);
      const features = asObject(stored.features);
      return {
        version: 1,
        features: Object.fromEntries(registry.all().map(({ id, defaultEnabled }) => (
          [id, typeof features[id] === 'boolean' ? features[id] : defaultEnabled]
        ))),
        dryRun: typeof stored.dryRun === 'boolean' ? stored.dryRun : true,
      };
    }

    const load = async () => normalize(await readStored());

    async function save(id, enabled) {
      const stored = await readStored();
      await storage.local.set({
        [KEY]: { dryRun: true, ...stored, version: 1, features: { ...asObject(stored.features), [id]: enabled } },
      });
    }

    async function setEnabled(id, enabled) {
      if (!registry.all().some((entry) => entry.id === id)) throw new Error(`"${id}" is an unknown feature`);
      // Each save reads and writes the whole object, so they run one after another.
      const saving = lastSave.then(() => save(id, enabled));
      lastSave = saving.catch(() => {});
      await saving;
    }

    // Calls back with the current settings and again after every change, made in any page or tab.
    async function watch(callback) {
      let changed = false;
      storage.onChanged.addListener((changes, area) => {
        if (area !== 'local' || !(KEY in changes)) return;
        changed = true;
        callback(normalize(changes[KEY].newValue));
      });
      const settings = await load();
      if (!changed) callback(settings);
    }

    return { load, setEnabled, watch };
  };
})();
