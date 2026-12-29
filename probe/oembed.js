'use strict';

// A3: does oEmbed resolve the channel of low-view videos?
(() => {
  const P = globalThis.YTPROBE;
  const MOST = 40;
  const PAUSE_MS = 800;

  const normal = (path) => {
    let text = path;
    try { text = decodeURIComponent(path); } catch { /* keep as is */ }
    return text.normalize('NFC').toLowerCase();
  };

  P.oembed = async (progress) => {
    const byId = new Map();
    for (const card of P.collectCards().cards) {
      if (card.kind === 'low-view' && card.videoId && !byId.has(card.videoId)) byId.set(card.videoId, card);
    }
    const videos = [...byId.values()].slice(0, MOST);
    const out = ['== A3: oEmbed ==', `Distinct videos under 1,000 views on this page: ${byId.size}`];
    if (!videos.length) {
      out.push('RESULT: stopped, there are none. Scroll to load more, or use another search.');
      return out.join('\n');
    }

    const rows = [];
    for (const [i, card] of videos.entries()) {
      progress(`video ${i + 1} of ${videos.length}`);
      const watch = `https://www.youtube.com/watch?v=${card.videoId}`;
      const row = { views: card.lowText, status: 'failed', found: 'nothing', match: 'not comparable', ms: 0 };
      const start = performance.now();
      try {
        const response = await P.withTimeout(
          fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`), 15000);
        row.status = response.status;
        const text = await P.withTimeout(response.text(), 15000);
        row.ms = Math.round(performance.now() - start);
        if (response.ok) {
          const json = JSON.parse(text);
          row.keys = Object.keys(json).sort().join(', ');
          let path = '';
          try { path = new URL(json.author_url).pathname; } catch { /* no usable URL */ }
          if (path.startsWith('/@')) row.found = 'handle';
          else if (/^\/channel\/UC/.test(path)) row.found = 'channel ID';
          else if (json.author_name) row.found = 'name only';
          if (path.startsWith('/@') && card.channel?.startsWith('/@')) {
            row.match = normal(path) === normal(card.channel.split('/').slice(0, 2).join('/')) ? 'same' : 'different';
          }
        }
      } catch (error) {
        row.ms = Math.round(performance.now() - start);
        row.found = P.errorText(error);
      }
      rows.push(row);
      await P.sleep(PAUSE_MS);
    }

    const times = rows.map((r) => r.ms).sort((a, b) => a - b);
    out.push(`Videos queried: ${rows.length}`);
    out.push(`Status codes: ${P.tallyText(rows.map((r) => r.status))}`);
    out.push(`Resolved to: ${P.tallyText(rows.map((r) => r.found))}`);
    out.push(`Handle compared with the card's own channel link: ${P.tallyText(rows.map((r) => r.match))}`);
    out.push(`Response keys: ${P.tallyText(rows.map((r) => r.keys).filter(Boolean))}`);
    out.push(`Time in ms: fastest ${times[0]}, median ${times[Math.floor(times.length / 2)]}, slowest ${times.at(-1)}`);
    out.push('Each video:', ...rows.map((r, i) => `  ${i + 1}. ${r.views}, status ${r.status}, ${r.found}, ${r.ms} ms`));
    return out.join('\n');
  };
})();
