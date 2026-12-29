'use strict';

// A2: which elements are video cards, and what can be read from them?
(() => {
  const P = globalThis.YTPROBE;
  const TARGETS = 'a[href*="/watch?"], a[href*="/shorts/"], a[href*="/playlist?"]';
  // Candidates only. Links outside all of them are reported, so a wrong guess shows up.
  const CARDS = [
    'ytd-rich-item-renderer', 'ytd-video-renderer', 'ytd-compact-video-renderer', 'ytd-grid-video-renderer',
    'ytd-playlist-renderer', 'ytd-radio-renderer', 'ytd-compact-playlist-renderer', 'ytd-compact-radio-renderer',
    'ytd-reel-item-renderer', 'yt-lockup-view-model', 'ytm-shorts-lockup-view-model-v2',
    'ytm-shorts-lockup-view-model', 'ytd-ad-slot-renderer',
  ].join(',');
  const SKIP = new Set(['IMG', 'SVG', 'PICTURE', 'SCRIPT', 'STYLE', 'TEMPLATE', 'DOM-IF', 'DOM-REPEAT', 'YT-ICON',
    'YT-IMAGE', 'YT-IMG-SHADOW', 'BUTTON', 'BUTTON-VIEW-MODEL', 'YTD-MENU-RENDERER', 'TP-YT-PAPER-TOOLTIP',
    'YT-TOUCH-FEEDBACK-SHAPE', 'YT-INTERACTION']);
  const SAMPLE_CAP = 9000;

  const NUMBER = '\\d[\\d.,]*\\s?[KMB]?';
  // YouTube shows both "3 weeks ago" and "3w ago".
  const AGE = /^(?:(?:streamed|premiered|updated|started streaming) )?\d+ ?[a-z]{1,7} ago$/i;
  const SPOKEN = /^(?:no|\d[\d.,]*(?: (?:thousand|million|billion))?) (?:views?|watching|waiting)$/i;
  const VIEWS = new RegExp(`^(?:no|${NUMBER}) views?$`, 'i');
  const LOW = /^(?:no|\d{1,3}) views?$/i;
  const WATCHING = new RegExp(`^${NUMBER} watching(?: now)?$`, 'i');
  const WAITING = new RegExp(`^${NUMBER} waiting$`, 'i');
  const BARE = new RegExp(`^${NUMBER}$`, 'i');
  const SCHEDULED = /^(?:premieres|scheduled for) [a-z]{0,9}[ ,]*\d[\d/:, apm]*$/i;
  const BADGE = /^(?:live|live now|upcoming|premiere|shorts?|mix|playlist|podcast|new|4k|8k|hd|cc|sponsored|ad|members only|members first|watched|now playing|view full playlist|updated (?:today|yesterday)|[•·|])$/i;
  const OTHER_META = [
    AGE,
    /^\d{1,3}(?::\d{2}){1,2}$/, /^[\d,]+ (?:videos?|episodes?|lessons?)$/i,
  ];
  const META = [VIEWS, WATCHING, WAITING, BARE, SCHEDULED, BADGE, ...OTHER_META];

  const clean = (text) => text.replace(/[\s\u00a0\u200e\u200f\u202a-\u202e\u2068\u2069]+/g, ' ').trim();
  const pieces = (text) => clean(text).split(/\s*[•·]\s*/).filter(Boolean);
  const isMeta = (text) => BADGE.test(clean(text))
    || (pieces(text).length > 0 && pieces(text).every((p) => META.some((re) => re.test(p))));

  // A view count may be a bare number ("104"). It counts as views only when the age comes right after it.
  const viewTexts = (words) => words.filter((w, i) => VIEWS.test(w) || (BARE.test(w) && AGE.test(words[i + 1] ?? '')));
  const isLow = (text) => LOW.test(text) || /^\d{1,3}$/.test(text);

  const isCustom = (el) => el.localName.includes('-');
  const visible = (el) => el.getClientRects().length > 0;

  P.pageRoot = () => {
    const pages = [...document.querySelectorAll('ytd-page-manager > *')].filter(visible);
    const page = pages[0] ?? document.body;
    const related = page.localName === 'ytd-watch-flexy' ? page.querySelector('#related') : null;
    return { page, root: related ?? page };
  };

  function target(link) {
    let url;
    try { url = new URL(link.getAttribute('href'), location.origin); } catch { return null; }
    const list = url.searchParams.get('list');
    if (url.pathname.startsWith('/shorts/')) return { type: 'short', id: url.pathname.split('/')[2] };
    if (list) return { type: list.startsWith('RD') ? 'mix' : 'playlist', id: list, video: url.searchParams.get('v') };
    return { type: 'video', id: url.searchParams.get('v') };
  }

  function texts(el) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const found = [];
    while (walker.nextNode()) {
      if (!walker.currentNode.parentElement.closest('script, style')) found.push(...pieces(walker.currentNode.data));
    }
    return found;
  }

  function kindOf(card, links, words) {
    if (card.matches('ytd-ad-slot-renderer') || card.querySelector('ytd-ad-slot-renderer')) return 'ad';
    // Search adds list=RD… to the links of ordinary videos, so there the element decides, not the link.
    const types = card.matches('ytd-video-renderer') ? [] : links.map((l) => target(l)?.type);
    for (const type of ['short', 'mix', 'playlist']) if (types.includes(type)) return type;
    // A LIVE badge can sit on the channel's avatar while the video is an ordinary one, so views win over it.
    const views = viewTexts(words);
    if (words.some((w) => WATCHING.test(w)) || (!views.length && words.some((w) => /^live(?: now)?$/i.test(w)))) return 'live';
    if (words.some((w) => WAITING.test(w) || SCHEDULED.test(w) || /^(?:upcoming|premiere)$/i.test(w))) return 'premiere';
    if (views.length) return views.some(isLow) ? 'low-view' : 'regular';
    return 'unclassified';
  }

  const channelLink = (card) => [...card.querySelectorAll('a[href]')]
    .map((a) => a.getAttribute('href').replace(/^https:\/\/www\.youtube\.com/, ''))
    .find((h) => /^\/(?:@|channel\/UC)/.test(h)) ?? null;

  P.collectCards = () => {
    const { page, root } = P.pageRoot();
    const byElement = new Map();
    const loose = [];
    for (const link of root.querySelectorAll(TARGETS)) {
      let card = link.closest(CARDS);
      if (!card || !root.contains(card)) { loose.push(link); continue; }
      for (let up = card.parentElement?.closest(CARDS); up && root.contains(up); up = up.parentElement?.closest(CARDS)) card = up;
      if (!byElement.has(card)) byElement.set(card, []);
      byElement.get(card).push(link);
    }
    const cards = [...byElement].map(([element, links]) => {
      const words = texts(element);
      const targets = links.map(target).filter(Boolean);
      return {
        element, links, words, visible: visible(element),
        kind: kindOf(element, links, words),
        videoId: targets.find((t) => t.type === 'video')?.id ?? targets.find((t) => t.video)?.video ?? null,
        ids: [...new Set(targets.flatMap((t) => [t.id, t.video]).filter(Boolean))],
        lowText: viewTexts(words).find(isLow) ?? null,
        channel: channelLink(element),
      };
    });
    return { page, root, cards, loose };
  };

  // ---- Redacted markup ----

  function safeHref(href) {
    let url;
    try { url = new URL(href, location.origin); } catch { return '[link]'; }
    if (url.hostname !== 'www.youtube.com') return '[external-link]';
    const path = url.pathname
      .replace(/^\/@[^/]+/, '/@[handle]').replace(/^\/(channel|shorts|c|user|live)\/[^/]+/, '/$1/[id]');
    const known = /^\/(?:@\[handle\]|channel|shorts|c|user|live|watch|playlist|hashtag|results)/.test(path);
    // In a Firefox content script, searchParams.keys() cannot be iterated, so the text is split instead.
    const query = url.search.slice(1).split('&').filter(Boolean).map((pair) => {
      const k = pair.split('=')[0];
      const value = url.searchParams.get(k) ?? '';
      return `${k}=${k === 'list' ? `[list-${value.startsWith('RD') ? 'RD' : 'other'}]` : `[${k}]`}`;
    }).join('&');
    return `${known ? path.replace(/^\/hashtag\/.*/, '/hashtag/[tag]') : '/[path]'}${query ? `?${query}` : ''}`;
  }

  function attributes(el, ids) {
    const hideIds = (value) => ids.reduce((text, id) => text.split(id).join('[id]'), value);
    return [...el.attributes].map(({ name, value }) => {
      if (/^(?:style|d|src|srcset|on.*|data-ytdb.*)$/.test(name)) return '';
      if (name === 'href') return ` href="${safeHref(value)}"`;
      if (name === 'aria-label' || name === 'title') {
        const text = clean(value);
        return ` ${name}="${SPOKEN.test(text) || isMeta(text) ? text : '[text]'}"`;
      }
      if (/^(?:id|class|role|page-subtype|overlay-style|badge-style-type|layout|size|type)$/.test(name)) {
        // YouTube's own class names can look like tokens, so they are exempt.
        const safe = hideIds(value).split(/\s+/).map((v) => (/^yt[A-Z][A-Za-z0-9]*$/.test(v) ? v : P.scrub(v)));
        return ` ${name}="${safe.join(' ')}"`;
      }
      return ` ${name}${value === '' ? '' : '="…"'}`;
    }).join('');
  }

  const hasContent = (el) => clean(el.textContent) !== '' || el.matches('a[href], [aria-label]')
    || el.querySelector('a[href], [aria-label]') !== null;

  function markup(el, ids, indent = 0) {
    if (SKIP.has(el.tagName.toUpperCase()) || !hasContent(el)) return '';
    const pad = ' '.repeat(indent);
    let inner = '';
    for (const node of el.childNodes) {
      if (node.nodeType === Node.ELEMENT_NODE) inner += markup(node, ids, indent + 1);
      else if (node.nodeType === Node.TEXT_NODE && clean(node.data)) {
        const inChannel = /^\/(?:@|channel\/)/.test(node.parentElement.closest('a[href]')?.getAttribute('href') ?? '');
        inner += `${pad} ${isMeta(node.data) ? clean(node.data) : (inChannel ? '[channel name]' : '[text]')}\n`;
      }
    }
    return `${pad}<${el.localName}${attributes(el, ids)}>\n${inner}${pad}</${el.localName}>\n`;
  }

  const describe = (el) => {
    const attrs = [...el.attributes].map((a) => a.name).filter((n) => !/^(?:id|class|style)$/.test(n));
    const page = el.getAttribute('page-subtype');
    return `${el.localName}${el.id ? `#${el.id}` : ''}${[...el.classList].map((c) => `.${c}`).join('')}`
      + `${attrs.length ? ` [${attrs.join(', ')}]` : ''}${page ? ` page-subtype=${page}` : ''}`;
  };

  // ---- The element's own data ----

  function searchData(start, ids) {
    const result = { paths: new Set(), channelIds: new Set(), handlePaths: new Set(), hasTarget: false };
    const seen = new Set();
    const queue = [{ value: start, path: '', depth: 0 }];
    while (queue.length && seen.size < 6000) {
      const { value, path, depth } = queue.shift();
      if (typeof value === 'string') {
        if (/^UC[\w-]{22}$/.test(value)) { result.paths.add(path); result.channelIds.add(value); }
        if (/^\/@/.test(value)) result.handlePaths.add(path);
        if (ids.includes(value)) result.hasTarget = true;
        continue;
      }
      if (value === null || typeof value !== 'object' || depth > 22 || seen.has(value)) continue;
      seen.add(value);
      let keys = [];
      try {
        if (typeof value.nodeType === 'number') continue;
        keys = Object.keys(value);
      } catch { continue; }
      const list = Array.isArray(value) || /^\d+$/.test(keys[0] ?? '');
      for (const key of keys) {
        const name = list ? '[]' : `.${/^[A-Za-z_]\w{0,60}$/.test(key) ? key : '[key]'}`;
        try { queue.push({ value: value[key], path: path + name, depth: depth + 1 }); } catch { /* unreadable */ }
      }
    }
    return result;
  }

  function elementData(card) {
    const found = [];
    const elements = [card.element, ...[...card.element.querySelectorAll('*')].filter(isCustom).slice(0, 40)];
    for (const el of elements) {
      const own = el.wrappedJSObject;
      if (!own) continue;
      const sources = {
        data: () => own.data, __data: () => own.__data,
        'polymerController.data': () => own.polymerController?.data,
        componentProps: () => own.componentProps, props: () => own.props, rawProps: () => own.rawProps,
        // The newer components may keep their data behind a getter function.
        'rawProps.data()': () => (typeof own.rawProps?.data === 'function' ? own.rawProps.data() : null),
      };
      for (const [name, read] of Object.entries(sources)) {
        let value = null;
        try { value = read(); } catch { continue; }
        if (value === null || typeof value !== 'object') continue;
        const result = searchData(value, card.ids);
        found.push({ source: `${el.localName} ${name}`, ...result });
      }
    }
    return found;
  }

  function dataLines(card) {
    const all = elementData(card);
    if (!all.length) return ['  own data: none reachable'];
    const useful = all.filter((d) => d.channelIds.size || d.handlePaths.size);
    if (!useful.length) return [`  own data: reachable in ${all.map((d) => d.source).join('; ')}, but no channel ID or handle`];
    const distinct = useful.filter((d, i) => useful.findIndex((o) => [...o.paths].join() === [...d.paths].join()) === i);
    return distinct.slice(0, 2).flatMap((d) => [
      `  own data in ${d.source}: distinct channel IDs ${d.channelIds.size}, contains this card's video or list ID: ${P.yes(d.hasTarget)}`,
      `    channel ID paths: ${[...d.paths].slice(0, 4).join(' | ') || 'none'}`,
      `    handle paths: ${[...d.handlePaths].slice(0, 3).join(' | ') || 'none'}`,
    ]);
  }

  // ---- Shorts sections ----

  function shortsLines(root) {
    const sections = new Map();
    for (const link of root.querySelectorAll('a[href*="/shorts/"]')) {
      let top = link;
      while (top.parentElement && top.parentElement !== root && !top.parentElement.querySelector('a[href*="/watch?"]')) {
        top = top.parentElement;
      }
      sections.set(top, (sections.get(top) ?? 0) + 1);
    }
    const out = [`Highest elements that contain Shorts links and no regular video links: ${sections.size}`];
    for (const [top, count] of [...sections].slice(0, 3)) {
      const link = top.matches('a') ? top : top.querySelector('a[href*="/shorts/"]');
      out.push(`* ${count} Shorts links, visible: ${P.yes(visible(top))}`, '  from the link up to the page:');
      for (let el = link; el && el !== root.parentElement; el = el.parentElement) {
        out.push(`  ${el === top ? '>>' : '  '} ${P.scrub(describe(el))}`);
      }
      const headings = [...top.querySelectorAll('h1, h2, h3, #title')].map((h) => clean(h.textContent));
      out.push(`  a heading reads exactly "Shorts": ${P.yes(headings.includes('Shorts'))}`);
    }
    const candidates = [
      'ytd-rich-section-renderer', 'ytd-rich-shelf-renderer', 'ytd-rich-shelf-renderer[is-shorts]',
      'ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts])', 'ytd-reel-shelf-renderer', 'grid-shelf-view-model',
    ];
    out.push('Selector counts inside the page:', ...candidates.map((s) => `  ${s}: ${root.querySelectorAll(s).length}`));
    return out;
  }

  P.cards = async (progress) => {
    progress('reading cards');
    const { page, root, cards, loose } = P.collectCards();
    const out = ['== A2: cards ==', `Path: ${safeHref(location.pathname)}`,
      `Page language: ${document.documentElement.lang}`,
      `Page element: ${P.scrub(describe(page))}`, `Searched inside: ${P.scrub(describe(root))}`,
      `Page elements kept in the document: ${[...document.querySelectorAll('ytd-page-manager > *')]
        .map((p) => `${p.localName}(${visible(p) ? 'visible' : 'hidden'})`).join(', ')}`];

    const real = cards.filter((c) => c.kind !== 'ad');
    out.push('', '-- Counts --', `Cards: ${cards.length}, visible: ${cards.filter((c) => c.visible).length}`);
    out.push(`Outer card elements: ${P.tallyText(cards.map((c) => c.element.localName))}`);
    out.push(`Outer element and inner component: ${P.tallyText(real.map((c) => {
      const inner = [...c.element.querySelectorAll('*')].find((e) => isCustom(e) && e.querySelector(TARGETS));
      return `${c.element.localName} > ${inner?.localName ?? '(none)'}`;
    }))}`);
    out.push(`Kinds (rough guess): ${P.tallyText(cards.map((c) => c.kind))}`);
    out.push(`Links outside known card elements: ${loose.length}`);
    for (const [chain, n] of P.tally(loose.map((l) => {
      const chainOf = [];
      for (let el = l; el && el !== root; el = el.parentElement) if (isCustom(el)) chainOf.push(el.localName);
      return chainOf.slice(0, 4).join(' < ') || '(no custom element)';
    })).slice(0, 5)) out.push(`  x${n} ${chain}`);
    out.push(`Cards with a channel link: ${P.tallyText(real.map((c) => `${c.kind}: ${
      c.channel ? (c.channel.startsWith('/@') ? 'handle' : 'channel ID') : 'none'}`))}`);
    out.push(`Cards whose own data has a channel ID: ${P.tallyText(real.map((c) => {
      const sizes = elementData(c).map((d) => d.channelIds.size);
      const most = Math.max(0, ...sizes);
      return `${c.kind}: ${most === 0 ? 'none' : (most === 1 ? 'exactly one' : 'several')}`;
    }))}`);
    const counts = real.flatMap((c) => c.words.filter((w) => [VIEWS, WATCHING, WAITING, BARE, SCHEDULED].some((re) => re.test(w))));
    out.push(`Count texts seen (9 = any digit): ${P.tally(counts.map((w) => w.replace(/\d/g, '9'))).slice(0, 25)
      .map(([k, n]) => `"${k}" x${n}`).join(', ') || 'none'}`);

    out.push('', '-- Shorts --', ...shortsLines(root));

    out.push('', '-- Samples --');
    const wanted = { regular: 1, 'regular without channel': 1, 'low-view': 1, live: 1, premiere: 1, short: 1, playlist: 1, mix: 1, unclassified: 1 };
    for (const [kind, limit] of Object.entries(wanted)) {
      const picked = cards.filter((c) => (kind === 'regular without channel'
        ? /^(?:regular|low-view)$/.test(c.kind) && !c.channel && !elementData(c).some((d) => d.channelIds.size)
        : c.kind === kind)).slice(0, limit);
      if (!picked.length) out.push(`[${kind}] none on this page`);
      for (const card of picked) {
        const html = markup(card.element, card.ids);
        out.push(`[${kind}] parents: ${P.scrub([card.element.parentElement, card.element.parentElement?.parentElement]
          .filter(Boolean).map(describe).join(' < '))}`);
        out.push(...dataLines(card));
        out.push(html.slice(0, SAMPLE_CAP) + (html.length > SAMPLE_CAP ? '\n[cut]' : ''));
      }
    }
    return out.join('\n');
  };
})();
