'use strict';

// The list of features. Section 3.3 of docs/PLAN.md explains what each type needs.
(() => {
  const { YTDB } = globalThis;

  YTDB.registry = YTDB.createRegistry([
    {
      id: 'hide-shorts',
      type: 'css',
      name: 'Hide Shorts',
      description: 'Removes Shorts from the home page and the video page, and the Shorts button from the left menu.',
      defaultEnabled: true,
    },
    {
      id: 'hide-mixes',
      type: 'css',
      name: 'Hide Mixes',
      description: 'Removes the Mixes that YouTube generates, on every page and on the end screen of a video. Playlists stay.',
      defaultEnabled: true,
    },
    {
      id: 'low-views',
      type: 'card-filter',
      name: 'Filter low-view videos from other channels',
      description: 'Hides videos with fewer than 1,000 views from channels I am not subscribed to, on home, in search and beside a video.',
      defaultEnabled: true,
    },
  ]);
})();
