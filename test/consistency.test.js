'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

require('../extension/src/core/registry.js');
require('../extension/src/features/registry.js');

const root = path.join(__dirname, '..', 'extension');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const [content] = manifest.content_scripts;
const NOT_FEATURES = new Set(['page', 'loaded', 'label']);

// Returns what is inconsistent, so that it can also be tested with wrong input.
function findProblems({ entries, css, scripts, exists }) {
  const problems = scripts.filter((file) => !exists(file)).map((file) => `${file} is in the manifest but does not exist`);
  const rules = new Map();
  for (const [, selector] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{[^{}]*\}/g)) {
    const ids = [...selector.matchAll(/\[data-ytdb-([a-z0-9-]+)/g)].map((match) => match[1]).filter((id) => !NOT_FEATURES.has(id));
    const parts = selector.split(/,(?![^(]*\))/); // Commas inside :has() or :is() do not separate selectors.
    if (new Set(ids).size !== 1 || !parts.every((part) => part.trim().startsWith(`html[data-ytdb-${ids[0]}]`))) {
      problems.push(`the rule "${selector.trim()}" must start with html[data-ytdb-<id>] and use one feature`);
      continue;
    }
    rules.set(ids[0], (rules.get(ids[0]) ?? 0) + 1);
  }
  for (const { id, type } of entries) {
    if (type === 'css') {
      if (rules.get(id) !== 1) problems.push(`${id} has ${rules.get(id) ?? 0} CSS rules instead of 1`);
      rules.delete(id);
    } else if (!scripts.includes(`src/features/${id}.js`)) {
      problems.push(`src/features/${id}.js is not in the manifest`);
    }
  }
  for (const id of rules.keys()) problems.push(`the rule for ${id} has no CSS feature`);
  return problems;
}

test('registry, CSS and manifest agree', () => {
  assert.deepEqual(findProblems({
    entries: globalThis.YTDB.registry.all(),
    css: read('src/features/features.css'),
    scripts: [...content.js, ...content.css],
    exists: (file) => fs.existsSync(path.join(root, file)),
  }), []);
  assert.ok(content.css.includes('src/features/features.css'));
});

test('every feature is on by default', () => {
  const off = globalThis.YTDB.registry.all().filter(({ defaultEnabled }) => !defaultEnabled);
  assert.deepEqual(off.map(({ id }) => id), []);
});

test('the check finds each kind of inconsistency', () => {
  const rule = (id) => `html[data-ytdb-${id}][data-ytdb-page="home"] x { display: none; }`;
  const check = (changes) => findProblems({ entries: [], css: '', scripts: [], exists: () => true, ...changes });
  const css = [{ id: 'a', type: 'css' }];
  assert.deepEqual(check({ entries: css, css: rule('a') }), []);
  assert.match(check({ entries: css }).join(), /a has 0 CSS rules/);
  assert.match(check({ entries: css, css: rule('a') + rule('a') }).join(), /a has 2 CSS rules/);
  assert.match(check({ css: rule('b') }).join(), /rule for b has no CSS feature/);
  assert.match(check({ css: 'ytd-browse { display: none; }' }).join(), /must start with/);
  assert.match(check({ entries: css, css: 'html[data-ytdb-a] x, ytd-browse { display: none; }' }).join(), /must start with/);
  assert.deepEqual(check({ entries: css, css: 'html[data-ytdb-a] x:has(y, z), html[data-ytdb-a] w { display: none; }' }), []);
  for (const type of ['card-filter', 'behavior']) {
    assert.deepEqual(check({ entries: [{ id: 'c', type }], scripts: ['src/features/c.js'] }), []);
    assert.match(check({ entries: [{ id: 'c', type }] }).join(), /src\/features\/c.js is not in the manifest/);
  }
  assert.match(check({ scripts: ['src/x.js'], exists: () => false }).join(), /src\/x.js .* does not exist/);
});

test('one page serves as options and popup, and all its files exist', () => {
  const page = 'src/options/options.html';
  assert.equal(manifest.options_ui?.page, page);
  assert.equal(manifest.action?.default_popup, page);
  const files = [...read(page).matchAll(/(?:src|href)="([^"]+)"/g)].map((match) => match[1]).filter((file) => !file.startsWith('https:'));
  assert.ok(files.includes('options.js') && files.includes('../features/registry.js'));
  for (const file of files) assert.ok(fs.existsSync(path.join(root, 'src/options', file)), file);
});

test('the options page names no feature', () => {
  const files = ['options.html', 'options.js', 'subscriptions.js', 'decisions.js', 'options.css'].map((file) => read(`src/options/${file}`)).join('\n');
  for (const { id, name, description } of globalThis.YTDB.registry.all()) {
    for (const text of [id, name, description]) assert.ok(!files.includes(text), text);
  }
});

test('hide-shorts does not depend on the URL, which changes while the home page is still visible', () => {
  // Regression: after submitting a search from home, the Shorts section appeared until the results loaded.
  const css = read('src/features/features.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const [selector] = css.match(/html\[data-ytdb-hide-shorts\][^{]*/);
  assert.ok(!selector.includes('data-ytdb-page'), selector);
  assert.ok(selector.includes('ytd-browse[page-subtype="home"]'), selector);
});

test('only card-reader.js knows the markup of video cards', () => {
  const card = /ytd-|yt-lockup|ytm-|lockupViewModel|LockupViewModel|ContentMetadataViewModel|metadata-(line|item)|BadgeShape/;
  // Not video cards: the channels of /feed/channels and the element that loads more of them.
  const allowed = { 'core/subs-scroll.js': /'(ytd-channel-renderer|ytd-continuation-item-renderer)'/g };
  const files = fs.readdirSync(path.join(root, 'src'), { recursive: true }).filter((file) => /\.(js|css|html)$/.test(file));
  const withMarkup = files.filter((file) => card.test(read(path.join('src', file)).replace(allowed[file] ?? '', ''))).sort();
  // features.css may target sections of a page, and Shorts and Mix cards.
  assert.deepEqual(withMarkup, ['core/card-reader.js', 'features/features.css']);
});

test('a card can be hidden only by the pipeline, through one rule in core.css', () => {
  const rule = /^\[data-ytdb-hidden\] \{\n  display: none !important;\n\}$/gm;
  const core = read('src/core/core.css');
  assert.equal(core.match(rule)?.length, 1);
  const users = content.js.filter((file) => read(file).includes('data-ytdb-hidden'));
  assert.deepEqual(users, ['src/core/card-pipeline.js']);
  // Nothing else in core.css hides, and scripts change no styles.
  const css = core.replace(rule, '');
  assert.doesNotMatch(css, /display:\s*none|visibility|opacity|content-visibility|clip|(height|scale):?\s*0/);
  const scripts = content.js.map((file) => read(file)).join('\n');
  assert.doesNotMatch(scripts, /\.style\b|\.hidden\b|classList|className|\.remove\(\)|replaceWith|removeChild|innerHTML|setAttribute\('(style|hidden|class)/);
});
