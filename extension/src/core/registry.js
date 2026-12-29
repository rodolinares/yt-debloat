'use strict';

(() => {
  const YTDB = (globalThis.YTDB ??= {});
  const TYPES = ['css', 'card-filter', 'behavior'];
  const KEBAB_CASE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

  const isText = (value) => typeof value === 'string' && value.trim() !== '';

  function validate({ id, type, name, description, defaultEnabled }, usedIds) {
    if (typeof id !== 'string' || !KEBAB_CASE.test(id)) throw new Error(`Feature ID "${id}" is not kebab-case`);
    if (usedIds.has(id)) throw new Error(`Feature ID "${id}" is repeated`);
    if (!TYPES.includes(type)) throw new Error(`Feature "${id}" has an unknown type: ${type}`);
    if (!isText(name)) throw new Error(`Feature "${id}" has no name`);
    if (!isText(description)) throw new Error(`Feature "${id}" has no description`);
    if (typeof defaultEnabled !== 'boolean') throw new Error(`Feature "${id}" needs a boolean defaultEnabled`);
  }

  YTDB.createRegistry = (entries) => {
    const usedIds = new Set();
    for (const entry of entries) {
      validate(entry, usedIds);
      usedIds.add(entry.id);
    }
    return {
      all: () => [...entries],
      byType: (type) => entries.filter((entry) => entry.type === type),
    };
  };
})();
