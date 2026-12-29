'use strict';

// Hides videos with few views from channels the user is not subscribed to. Section 3.7 of docs/PLAN.md has the table.
(() => {
  const YTDB = (globalThis.YTDB ??= {});
  const SURFACES = ['home', 'search', 'watch-sidebar'];

  YTDB.LOW_VIEWS = 1000; // Fewer than this are few.

  // The reason to keep the card, or null. The first match wins. Without certainty the card is kept.
  function reasonToKeep(card, matchSubscription) {
    if (card.kind !== 'video') return 'not-regular-video';
    if (!SURFACES.includes(card.surface)) return 'surface-excluded';
    if (!Number.isInteger(card.viewCount)) return 'views-unread';
    if (card.viewCount >= YTDB.LOW_VIEWS) return 'enough-views';
    // One of the channels may be a subscription that the card does not identify.
    if (card.severalChannels) return 'several-channels';
    if (typeof matchSubscription !== 'function') return 'subscriptions-unconfirmed';
    if (matchSubscription(card) !== null) return 'subscribed';
    // Names are not unique and can change, so one that does not match proves nothing.
    if (card.channelId === null && card.handle === null) return 'channel-unresolved';
    return null;
  }

  // `context.matchSubscription` comes from YTDB.createSubsMatcher, or is null if there is no list to trust.
  (YTDB.implementations ??= {})['low-views'] = {
    evaluate(card, context) {
      const reason = reasonToKeep(card, context?.matchSubscription);
      return reason === null ? { action: 'hide', reason: 'low-views-not-subscribed' } : { action: 'keep', reason };
    },
  };
})();
