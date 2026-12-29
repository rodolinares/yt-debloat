'use strict';

(() => {
  const { YTDB } = globalThis;
  const settings = YTDB.createSettings({ registry: YTDB.registry, storage: browser.storage });
  const status = document.getElementById('status');
  const toggles = [];

  function showError(message, error) {
    status.textContent = message;
    console.error(`[yt-debloat] ${message}`, error);
  }

  async function save(toggle, store) {
    const value = toggle.checked;
    status.textContent = '';
    try {
      await store(value);
    } catch (error) {
      toggle.checked = !value;
      showError('The change could not be saved.', error);
    }
  }

  // `read` takes the switch's value from the settings, and `store` saves a new one.
  function createRow({ name, description, read, store }) {
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.disabled = true; // Until the settings are read.
    toggle.addEventListener('change', () => save(toggle, store));
    toggles.push({ toggle, read });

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

  document.getElementById('features').append(...YTDB.registry.all().map(({ id, name, description }) => createRow({
    name,
    description,
    read: ({ features }) => features[id],
    store: (enabled) => settings.setEnabled(id, enabled),
  })));
  document.getElementById('diagnostics').append(createRow({
    name: 'Dry-run',
    description: 'Shows a label on each video card with what was read and what would be hidden. '
      + 'Hiding is not available yet: turning this off only removes the labels.',
    read: ({ dryRun }) => dryRun,
    store: settings.setDryRun,
  }));

  settings
    .watch((current) => {
      for (const { toggle, read } of toggles) {
        toggle.checked = read(current);
        toggle.disabled = false;
      }
    })
    .catch((error) => showError('The settings could not be read.', error));
})();
