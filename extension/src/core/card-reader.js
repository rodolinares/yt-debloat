'use strict';

// The only module that knows YouTube's video card markup. Section 2.1 of docs/PLAN.md lists what was verified.
// Whatever cannot be read with certainty is null or 'unknown', so that the video stays visible.
(() => {
  const YTDB = (globalThis.YTDB ??= {});

  // On the home page the first one contains one of the others, so only the outermost element is a card.
  const CARD = 'ytd-rich-item-renderer, ytd-video-renderer, yt-lockup-view-model, ytm-shorts-lockup-view-model-v2';
  const SHORT = 'ytm-shorts-lockup-view-model-v2';
  const COLLECTION = 'yt-collection-thumbnail-view-model'; // Mixes and playlists.
  const AD = 'ytd-ad-slot-renderer';
  const SEVERAL_CHANNELS = 'yt-avatar-stack-view-model';
  // The avatar can carry a LIVE badge of its own, which says nothing about the video.
  const LIVE = 'yt-thumbnail-view-model .ytBadgeShapeThumbnailLive, ytd-thumbnail[is-live-video], #badges .ytBadgeShapeLive';
  const LOCKUP = {
    links: 'a.ytLockupViewModelContentImage, a.ytLockupMetadataViewModelTitle',
    badges: 'yt-thumbnail-view-model .ytBadgeShapeText',
    parts: '.ytContentMetadataViewModelMetadataText',
  };
  const SEARCH = {
    links: 'a#thumbnail, a#video-title',
    badges: 'ytd-thumbnail-overlay-time-status-renderer[overlay-style="DEFAULT"] :is(.ytBadgeShapeText, .ytdThumbnailOverlayTimeStatusRendererText)',
    parts: '#metadata-line .inline-metadata-item',
    channel: '#channel-info ytd-channel-name a',
  };

  const DURATION = /^\d{1,3}(:\d{2}){1,2}$/;
  const NOT_YET_A_VIDEO = /^(live|upcoming|premiere)\b/i;
  const AUDIENCE = /^[\d.,]+ ?[kmb]? (watching|waiting)\b/i;
  const SCHEDULED = /^(premieres|scheduled for)\b.*\d/i;
  const SAYS_VIEWS = /\bviews?$/i;
  const CHANNEL_ID = /^UC[\w-]{22}$/;
  const MAX_VALUES = 6000;
  const TOO_LARGE = Symbol('too large');

  const NO_CHANNEL = { channelId: null, handle: null, channelName: null, severalChannels: false };

  const clean = (text) => (text ?? '').replace(/\s+/g, ' ').trim();
  const textOf = (element) => clean(element?.textContent);

  // Accepts '@Name' or a path such as '/@Name/videos'.
  YTDB.normalizeHandle = (value) => {
    const encoded = /^\/?@([^/?#]+)/.exec(value ?? '')?.[1];
    if (!encoded) return null;
    try {
      return decodeURIComponent(encoded).normalize('NFC').toLowerCase();
    } catch {
      return null;
    }
  };

  // The object YouTube's own component works with. wrappedJSObject exists only in Firefox content scripts.
  const readOwnData = (element) => {
    const own = element.wrappedJSObject;
    return (typeof own?.rawProps?.data === 'function' ? own.rawProps.data() : own?.data) ?? null;
  };

  // The channels in a card's own data (ID to handle), null if the data does not belong to this video,
  // or TOO_LARGE if it was not read completely, because there could be more channels.
  // The data is searched by value, so it keeps working if YouTube moves the channel to another place.
  function findChannels(data, videoId) {
    const channels = new Map();
    const seen = new Set();
    const queue = [data];
    let hasVideo = false;
    for (let index = 0; index < queue.length; index += 1) {
      if (index >= MAX_VALUES) return TOO_LARGE;
      const object = queue[index];
      if (seen.has(object) || typeof object.nodeType === 'number') continue;
      seen.add(object);
      for (const key of Object.keys(object)) {
        let value;
        try { value = object[key]; } catch { continue; }
        if (value === videoId) hasVideo = true;
        else if (typeof value === 'string' && CHANNEL_ID.test(value)) {
          const handle = key === 'browseId' ? YTDB.normalizeHandle(object.canonicalBaseUrl) : null;
          channels.set(value, channels.get(value) ?? handle);
        } else if (value !== null && typeof value === 'object') queue.push(value);
      }
    }
    return hasVideo ? channels : null;
  }

  function idFromLink(link) {
    const { pathname, searchParams } = new URL(link.getAttribute('href') ?? '', 'https://www.youtube.com');
    return pathname.startsWith('/shorts/') ? pathname.split('/')[2] : searchParams.get('v');
  }

  // Every link must agree. A reused card can briefly show parts of two videos.
  function readVideoId(links) {
    const ids = new Set(links.map(idFromLink));
    const [id] = ids;
    return ids.size === 1 && id ? id : null;
  }

  function readSurface(card) {
    const page = card.closest('ytd-browse, ytd-search, ytd-watch-flexy');
    if (page?.localName === 'ytd-search') return 'search';
    if (page?.localName === 'ytd-browse' && page.getAttribute('page-subtype') === 'home') return 'home';
    if (page?.localName === 'ytd-watch-flexy' && card.closest('#related')) return 'watch-sidebar';
    return 'other';
  }

  // The metadata line, split into the channel's name and the rest.
  function readMetadata(card, isSearch) {
    if (isSearch) {
      const link = card.querySelector(SEARCH.channel);
      const parts = [...card.querySelectorAll(SEARCH.parts)].map((part) => ({ text: textOf(part), spoken: null }));
      return { link, channelName: textOf(link) || null, parts };
    }
    const elements = [...card.querySelectorAll(LOCKUP.parts)];
    const link = elements[0]?.querySelector('a[href^="/@"], a[href^="/channel/"]') ?? null;
    const parts = elements
      .map((part) => ({ text: textOf(part), spoken: clean(part.getAttribute('aria-label')) || null, part }))
      .filter(({ part }) => !part.querySelector('a'));
    // Without a link, the channel's name is the first text, and the only one without a spoken form.
    const isName = !link && parts.length > 0 && parts[0].part === elements[0] && parts[0].spoken === null;
    const channelName = isName ? parts.shift().text : textOf(link);
    return { link, channelName: channelName || null, parts };
  }

  function readViews(parts, isSearch) {
    // Search shows the count first and without a spoken form.
    const candidates = isSearch
      ? parts.slice(0, 1)
      : parts.filter(({ text, spoken }) => [text, spoken ?? ''].some((form) => SAYS_VIEWS.test(form) || AUDIENCE.test(form)));
    if (candidates.length !== 1) return { viewCount: null, viewText: null };
    const [{ text, spoken }] = candidates;
    const viewCount = YTDB.parseViewCount(text);
    const agrees = spoken === null || YTDB.parseViewCount(spoken) === viewCount;
    return { viewCount: agrees ? viewCount : null, viewText: text || null };
  }

  function readChannel(card, videoId, { link, channelName }, getOwnData) {
    const href = link?.getAttribute('href') ?? '';
    const linked = { id: /^\/channel\/(UC[\w-]{22})(?:[/?]|$)/.exec(href)?.[1] ?? null, handle: YTDB.normalizeHandle(href) };
    let channels = null;
    try {
      const data = getOwnData(card);
      if (videoId !== null && data !== null && typeof data === 'object') channels = findChannels(data, videoId);
    } catch {
      // The link is still there.
    }
    if (channels?.size > 1 || card.querySelector(SEVERAL_CHANNELS)) return { ...NO_CHANNEL, severalChannels: true };
    if (channels === TOO_LARGE) return { ...NO_CHANNEL, channelName };
    const [[id, handle] = [null, null]] = channels ?? [];
    const differ = (a, b) => a !== null && b !== null && a !== b;
    if (differ(id, linked.id) || differ(handle, linked.handle)) return { ...NO_CHANNEL, channelName };
    return { channelId: id ?? linked.id, handle: handle ?? linked.handle, channelName, severalChannels: false };
  }

  function readKind(card, badges, parts) {
    if (card.querySelector(LIVE)) return 'live';
    // The markup of premieres is not verified, so only a duration proves that this is an ordinary video.
    const texts = parts.flatMap(({ text, spoken }) => [text, spoken ?? '']);
    if (texts.some((text) => AUDIENCE.test(text) || SCHEDULED.test(text))) return 'unknown';
    if (badges.some((text) => NOT_YET_A_VIDEO.test(text))) return 'unknown';
    return badges.some((text) => DURATION.test(text)) ? 'video' : 'unknown';
  }

  YTDB.createCardReader = ({ getOwnData = readOwnData } = {}) => {
    // The outermost card that contains the node, or null.
    function cardOf(node) {
      let card = null;
      let next = (node.nodeType === 1 ? node : node.parentElement)?.closest(CARD);
      while (next) {
        card = next;
        next = card.parentElement?.closest(CARD);
      }
      return card;
    }

    // The cards that start at or below this node.
    function find(root) {
      const found = [...root.querySelectorAll(CARD)];
      if (root.nodeType === 1 && root.matches(CARD)) found.unshift(root);
      return found.filter((element) => !element.parentElement?.closest(CARD));
    }

    function read(card) {
      const isSearch = card.localName === 'ytd-video-renderer';
      const { links: linkSelector, badges: badgeSelector } = isSearch ? SEARCH : LOCKUP;
      const nothing = { viewCount: null, viewText: null, ...NO_CHANNEL, surface: readSurface(card) };
      const links = [...card.querySelectorAll(linkSelector)];

      if (card.closest(AD) || card.querySelector(AD)) return { videoId: null, ...nothing, kind: 'other' };
      if (card.matches(SHORT) || card.querySelector(SHORT) || links.some((link) => /^\/shorts\//.test(link.getAttribute('href')))) {
        const shorts = links.length ? links : [...card.querySelectorAll('a[href^="/shorts/"]')];
        return { videoId: readVideoId(shorts), ...nothing, kind: 'short' };
      }
      const videoId = readVideoId(links);
      if (card.querySelector(COLLECTION)) return { videoId, ...nothing, kind: 'other' };
      if (videoId === null) return { videoId, ...nothing, kind: 'unknown' };

      const metadata = readMetadata(card, isSearch);
      return {
        videoId,
        ...readViews(metadata.parts, isSearch),
        ...readChannel(card, videoId, metadata, getOwnData),
        surface: nothing.surface,
        kind: readKind(card, [...card.querySelectorAll(badgeSelector)].map(textOf), metadata.parts),
      };
    }

    // Attributes that can change what is read. Changes of text and of elements also count.
    const attributes = ['href', 'aria-label', 'overlay-style', 'is-live-video', 'page-subtype'];

    return { attributes, cardOf, find, read };
  };
})();
