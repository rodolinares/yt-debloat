'use strict';

(() => {
  const YTDB = (globalThis.YTDB ??= {});
  const LABEL = 'data-ytdb-label';
  const HIDDEN = 'data-ytdb-hidden'; // core.css hides the card that has it.
  const ACTIONS = ['hide', 'keep'];

  function viewsText({ viewCount, viewText }) {
    const count = viewCount === null ? 'views unknown' : `${viewCount.toLocaleString('en-US')} views`;
    return viewText === null ? count : `${viewText} = ${count}`;
  }

  function channelText({ channelId, handle, channelName, severalChannels }) {
    if (severalChannels) return 'several channels';
    if (channelId === null && handle === null && channelName === null) return 'channel unknown';
    return [handle && `@${handle}`, channelName, channelId ? 'ID read' : 'no ID'].filter(Boolean).join(' · ');
  }

  const decisionText = ({ id, action, reason }) => `${id}: ${action === 'hide' ? 'WOULD HIDE' : 'keep'} · ${reason}`;

  YTDB.cardLabel = (card, decisions = []) => {
    const lines = [`${card.kind} · ${card.surface}`];
    // Nothing else is read from Shorts, mixes and playlists.
    if (card.kind !== 'short' && card.kind !== 'other') lines.push(viewsText(card), channelText(card));
    return [...lines, ...decisions.map(decisionText)].join('\n');
  };

  // Runs the enabled card filters on each card. In dry-run it only writes labels. Otherwise, it hides the card
  // if any filter says so.
  YTDB.createCardPipeline = ({ registry, implementations, onError }) => {
    let settings = { features: {}, dryRun: false }; // Until the stored ones are known.

    function evaluate(id, card, context) {
      try {
        const decision = implementations[id].evaluate(card, context);
        if (!ACTIONS.includes(decision?.action)) throw new Error('The filter gave no valid decision');
        return { id, ...decision };
      } catch (error) {
        onError(id, error);
        return { id, action: 'keep', reason: 'error' };
      }
    }

    function apply(element, card, context) {
      const decisions = registry.byType('card-filter')
        .filter(({ id }) => settings.features[id] === true)
        .map(({ id }) => evaluate(id, card, context));
      const hide = !settings.dryRun && decisions.some(({ action }) => action === 'hide');
      if (settings.dryRun) element.setAttribute(LABEL, YTDB.cardLabel(card, decisions));
      else element.removeAttribute(LABEL);
      if (hide) element.setAttribute(HIDDEN, '');
      else element.removeAttribute(HIDDEN);
      return decisions;
    }

    // Shows the card as YouTube made it.
    function clear(element) {
      element.removeAttribute(LABEL);
      element.removeAttribute(HIDDEN);
    }

    const configure = (newSettings) => { settings = newSettings; };

    return { apply, clear, configure };
  };
})();
