'use strict';

// The list of features. Section 3.3 of docs/PLAN.md explains what each type needs.
(() => {
  const { YTDB } = globalThis;

  YTDB.registry = YTDB.createRegistry([
    {
      id: 'hide-home-shorts',
      type: 'css',
      name: 'Hide Shorts on the home page',
      description: 'Removes the Shorts section from the home page.',
      defaultEnabled: true,
    },
  ]);
})();
