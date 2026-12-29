'use strict';

(() => {
  const { YTDB } = globalThis;
  const settings = YTDB.createSettings({ registry: YTDB.registry, storage: browser.storage });
  const status = document.getElementById('status');
  const toggles = new Map();

  function showError(message, error) {
    status.textContent = message;
    console.error(`[yt-debloat] ${message}`, error);
  }

  async function save(id, toggle) {
    const enabled = toggle.checked;
    status.textContent = '';
    try {
      await settings.setEnabled(id, enabled);
    } catch (error) {
      toggle.checked = !enabled;
      showError('The change could not be saved.', error);
    }
  }

  function createRow({ id, name, description }) {
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.disabled = true; // Until the settings are read.
    toggle.addEventListener('change', () => save(id, toggle));
    toggles.set(id, toggle);

    const title = document.createElement('strong');
    title.textContent = name;
    const detail = document.createElement('small');
    detail.textContent = description;
    const text = document.createElement('span');
    text.append(title, detail);

    const label = document.createElement('label');
    label.append(toggle, text);
    const row = document.createElement('li');
    row.append(label);
    return row;
  }

  document.getElementById('features').append(...YTDB.registry.all().map(createRow));

  settings
    .watch(({ features }) => {
      for (const [id, toggle] of toggles) {
        toggle.checked = features[id];
        toggle.disabled = false;
      }
    })
    .catch((error) => showError('The settings could not be read.', error));
})();
