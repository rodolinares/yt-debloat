# yt-debloat: implementation plan

Written in Session 0 (2026-12-28). This is the source of truth for scope, architecture and session boundaries. `docs/PROGRESS.md` records what actually happened. If the two disagree, stop and resolve it before coding.

## 1. Goal and scope

A personal Firefox-family WebExtension that removes nuisances from YouTube in Zen, built incrementally from a log of real annoyances (`docs/NUISANCES.md`).

In the numbered sessions: the core, one CSS-only feature (hide the Shorts section on the home page), and one card filter (hide videos under 1,000 views from channels I am not subscribed to).

Out of scope: any feature not in `docs/NUISANCES.md`, the official YouTube Data API, public listing, Chrome or mobile support, code from Unhook (All Rights Reserved), a build step, a framework.

### Answers that shaped the plan

| Question | Answer | Effect |
|---|---|---|
| Where does Zen run? | Windows only (1.28b, Gecko 162) | Section 4 covers loading from WSL |
| YouTube language | English | The view parser supports English only. Any other text reads as "unknown", so the video stays visible |
| Shorts | Hide the Shorts section on the home page | Feature `hide-home-shorts`, later replaced by `hide-shorts` (section 5). The view filter ignores Shorts on every surface |
| Accounts | One | Storage is still per account; switching is covered by automated tests only |
| Git | Asked for a recommendation | One local branch per session, fast-forwarded into `main` after confirmation. `main` is published to a public GitHub repository, without pull requests |

Why that git flow: `main` always holds a confirmed, working extension, an interrupted session cannot damage it, and an unfinished session never reaches GitHub. Pull requests would add ceremony without a second reviewer.

**Remote.** The first plan needed none. Since 2026-12-29, `origin` is a public GitHub repository, `rodolinares/yt-debloat`. Only `main` is pushed, with `/publish`: it scans for secrets, reviews the changes and asks me before pushing, and the pre-push hook runs the tests. `.claude/methodology.json` allows direct commits on `main` for this. Everything committed can become public, so the privacy rules in `CLAUDE.md` apply to documents and fixtures too.

## 2. Assumptions tested

Session 1 tested all four in Zen (Gecko 162), signed in, on 2026-12-28. Sanitized fixtures are in `test/fixtures/`.

| # | Assumption | Verdict | Evidence | Consequence |
|---|---|---|---|---|
| A1 | Continuation requests work with cookies alone | **Failed. Variant B works** | Cookies alone: status 200, but signed out and 0 channels, in two runs. With variant B: 99 + 28 = 127 channels, end reached. `/feed/channels` scrolled to the end also shows 127 | Session 4 uses variant B |
| A2 | Current YouTube selectors are known | **Confirmed, except premieres** | Probe reports from home (103 and 200 cards), search (70) and watch sidebar (60). No link was outside the known card elements | Section 2.1. No premiere was found on any surface |
| A3 | oEmbed resolves channels reliably | **Confirmed** | 27 of 28 low-view videos gave a handle, all equal to the card's own channel link. The other returned 401. About 0.2 s each, no rate limit at one request per second | Not used. Session 5 left the lookup out, because no single-channel card lacked an ID |
| A4 | Zen accepts the installation method | **Confirmed: signed, unlisted** | Loads and reloads from `\\wsl.localhost`. `scripts/sign.sh` produced a signed `.xpi`, which was installed | No Windows mirror and no unsigned fallback |

**Variant B.** The request carries `Authorization: SAPISIDHASH <time>_<SHA-1 of "time SAPISID origin">`, `X-Goog-AuthUser` (from `SESSION_INDEX`) and `X-Origin`. They were tested together, so it is not known whether all three are needed. The header is computed locally from the `SAPISID` cookie (or `__Secure-3PAPISID`), goes only to `www.youtube.com`, and is never stored, logged or shown.

**Subscription responses.** Verified structure, reduced in `test/fixtures/subscriptions.json`:
- The page is requested with the content script's own `fetch`. `content.fetch` is not available. Configuration comes from `ytcfg.set({...})` and data from `ytInitialData`.
- Channels: `channelRenderer`, inside `shelfRenderer.content.expandedShelfContentsRenderer.items[]`. ID in `channelId`, handle in `navigationEndpoint.browseEndpoint.canonicalBaseUrl`, name in `title.simpleText`. All 127 had the three values.
- Next page: `continuationItemRenderer.continuationEndpoint.continuationCommand.token`. The last response has none.
- Continuations: `POST /youtubei/v1/browse` with `{ context: INNERTUBE_CONTEXT, continuation }`. Channels arrive in `onResponseReceivedActions[].appendContinuationItemsAction.continuationItems[]`.
- **A signed-out response also has status 200.** Check `logged_in` in `responseContext.serviceTrackingParams[].params[]`, not only the status.
- Account: `DATASYNC_ID` was the same after a reload and equals `responseContext.mainAppWebResponseContext.datasyncId`. It also exists when signed out, so `LOGGED_IN` must be true.
- On the page itself, each channel is a `ytd-channel-renderer`, and no visible `ytd-continuation-item-renderer` remains at the end. The element's `data` has the same shape as `channelRenderer`.
- Signed out, `/feed/channels` redirects to accounts.google.com. Requests use `redirect: 'manual'`, so this is recognized and nothing is sent there.
- The account of an open tab is read from the page's own `ytcfg.get('DATASYNC_ID')`, through `wrappedJSObject`.

Measured in Session 0 and still valid: YouTube shortens counts by rounding down (2,599,961 is shown as 2.5M), so "1K" always means at least 1,000.

### 2.1 Verified card markup

| | Home | Search | Watch sidebar |
|---|---|---|---|
| Container | `ytd-browse[page-subtype="home"]` | `ytd-search` | `ytd-watch-flexy #related` |
| Video card | `ytd-rich-item-renderer`, containing `yt-lockup-view-model` | `ytd-video-renderer` | `yt-lockup-view-model` |
| Short | `ytd-rich-item-renderer`, containing `ytm-shorts-lockup-view-model-v2` | `ytm-shorts-lockup-view-model-v2` | `yt-lockup-view-model` with a `/shorts/` link (seen signed out) |
| Mix or playlist | `yt-lockup-view-model` with `yt-collection-thumbnail-view-model` | same | same |
| View count | `.ytContentMetadataViewModelMetadataText`, with the full form in `aria-label` | first `.inline-metadata-item` in `#metadata-line`, no `aria-label` | same as home |
| Channel link | `/@handle` or `/channel/ID` | `/@handle` or `/channel/ID` | none, only the name as text |
| Own data | `rawProps.data()` of the card | `data` of the card | `rawProps.data()` of the card |
| Livestream | `.ytBadgeShapeThumbnailLive`, "31 watching" | `ytd-thumbnail[is-live-video]`, `.ytBadgeShapeLive`, "9.5K watching" | `.ytBadgeShapeThumbnailLive`, "211 watching" (seen signed out) |

Home Shorts section: `ytd-browse[page-subtype="home"] ytd-rich-section-renderer:has(ytd-rich-shelf-renderer[is-shorts])`. Home can have more than one, and also other `ytd-rich-section-renderer` elements that are not Shorts.

Shorts in other places, seen in the `hide-shorts` session:
- **Left menu:** `ytd-guide-entry-renderer` with `a[title="Shorts"]` and no `href` when full, and `ytd-mini-guide-entry-renderer` with a link to `/shorts/` when collapsed. The title depends on the language.
- **History:** `ytd-reel-shelf-renderer` shelves, and also single `yt-lockup-view-model` cards with a `/shorts/` link.
- **Channel home page:** `ytd-reel-shelf-renderer`. **Shorts tab:** `ytd-rich-grid-renderer[is-shorts-grid]`. **Channel search and hashtag lists**, seen signed out: ordinary `ytd-video-renderer` and `ytd-rich-grid-media` with `/shorts/` links.
- **Subscriptions and playlists** were not looked at.

Mixes, seen in the `hide-mixes` session:
- **Card:** a `yt-lockup-view-model` with `yt-collection-thumbnail-view-model`, the badge "Mix" and a link with `list=RD...`. Prefixes seen: `RD`, `RDMM`, `RDEM` and `RDGMEM`.
- **Playlists made by YouTube's editors** use the same card with `list=RDCLAK...`, and in search also `start_radio=1`. Their badge is a number of videos or songs. They are not Mixes.
- **Other stacks:** `PL...`, albums with `OLAK5uy...`, and channel stations with the badge "STATION" and no list.
- **Ordinary videos** can have `list=RD...` on home and beside a video too, not only in search, seen signed out. They have no stack.
- **End screen of the player:** `.ytp-modern-videowall-still` (also `.ytp-videowall-still` and `.ytp-autonav-suggestion-card`), with `data-is-mix="true"` for a Mix. YouTube's own stylesheet uses that value to show the "Mix" label.
- **Playing a Mix** shows `ytd-playlist-panel-renderer`. An artist's box in search has a "Mix" button, which is a link and not a card.
- **YouTube hides old search results itself**, with the `hidden` attribute, while it loads a new search. A check that counts hidden cards must ignore them.

Facts that affect the reader:
- **View counts are often bare numbers**: `104`, `22M`, `0`. Others still say "views". In lockup cards the `aria-label` is "724 views" or "11 million views".
- **Ages are short**: `43 min ago` (with a non-breaking space), `6h ago`, `1mo ago`, `Streamed 12h ago`. A search card may have a count and no age.
- **A bare number elsewhere is not a count.** Titles and descriptions contain numbers, and also highlighted words such as "PREMIERE". Read only the metadata line and the badges.
- **A LIVE badge on the avatar** (`.ytSpecAvatarShapeLiveBadge`) means that the channel is live, not the video.
- **Search adds `list=RD...` to links of ordinary videos.** A mix is recognized by its element, not its link.
- **Collaborations** show `yt-avatar-stack-view-model` and several names, without channel link or ID on home. In search and the sidebar, a few cards hold several channel IDs, probably for the same reason.
- **The card's own data** is reached through `wrappedJSObject`. The paths are in `test/fixtures/card-data.json`. 250 of 259 regular and low-view cards on home had exactly one channel ID, and the other 9 had none. In search, 34 of 35 had exactly one. In the sidebar, 57 of 59. Sometimes the ID is there without a handle.
- **Pages stay in the document** when hidden, so the surface comes from the container.
- **Premieres and upcoming videos are unverified.** None was found in Sessions 1 and 3. A card is a `video` only if it shows a duration, so without one they read as `unknown` and stay visible.
- **Search draws the duration late**, when the thumbnail nears the screen. Until then the card reads as `unknown`, and then it changes to `video` by itself. In four signed-out searches this happened to all 77 cards that started as `unknown`.
- **The place of the video ID in the card's own data is not recorded.** The reader looks for the ID and the channel IDs by value, up to 6,000 objects, and does not depend on paths.
- **Every single-channel card seen in Session 3 had a channel ID**, signed in and signed out.

## 3. Architecture

### 3.1 Fixed technical choices

- Manifest V3, plain JavaScript, no build step. Firefox does not support static `import` in manifest content scripts, so files are classic scripts, listed in order in the manifest, that attach to one global: `globalThis.YTDB`.
- The same files load in Node for tests with `require()`. Runner: `node --test`. Development-only dependencies: `web-ext` (lint, package, sign) and, from Session 3, `jsdom`. Nothing from npm ships in the extension.
- Permissions: `storage`, and host permission `https://www.youtube.com/*`. Any addition needs a recorded reason and my approval. Zen lists the host permission as optional, and it can be off (section 4). With it, the options page can find YouTube tabs and send them messages without the `tabs` permission.
- All YouTube requests run in the content script of a YouTube tab, so they use that tab's cookies (Zen workspaces can use separate containers). No background script unless a session proves one is needed.
- Content scripts see page objects through Firefox's wrappers. Iterators such as `URLSearchParams.keys()` cannot be looped over there, although they work in Node and jsdom. What `crypto.subtle` returns also belongs to the page: spread it before using methods such as `slice`, which fail with "Permission denied to access property constructor".
- Prefix for every attribute written to the page: `data-ytdb-`.
- Nothing leaves the browser except requests to `www.youtube.com`. No telemetry.

### 3.2 File map

| Path | Responsibility | Session |
|---|---|---|
| `extension/manifest.json` | Manifest, script order | 1 |
| `extension/src/core/registry.js` | Validates feature entries; lookups by type | 2 |
| `extension/src/core/settings.js` | Load, save, defaults, change events | 2, then 3 |
| `extension/src/core/page.js` | Page detection and navigation events | 2 |
| `extension/src/core/css-flags.js` | Attributes on `<html>`, synchronous mirror | 2 |
| `extension/src/core/behaviors.js` | Starts and cleans up behaviors on navigation | 2 |
| `extension/src/features/registry.js` | The list of feature entries | 2 |
| `extension/src/features/features.css` | One rule per CSS-only feature | 2 |
| `extension/src/content/main.js` | Connects everything on the page. Session 1 left a minimal version that writes the running version to `data-ytdb-loaded` | 1, then 2, 3 and 4 |
| `extension/src/options/options.html`, `.js`, `.css` | Options generated from the registry | 2, then 3 and 4 |
| `extension/src/options/subscriptions.js` | State of the subscription list, manual refresh and check | 4 |
| `extension/src/core/view-count.js` | Text to number, or `null` | 3 |
| `extension/src/core/card-reader.js` | **The only module that knows video card markup** | 3 |
| `extension/src/core/card-watcher.js` | Finds cards and re-evaluates changed ones | 3 |
| `extension/src/core/card-pipeline.js` | Runs filters on cards, and labels or hides them | 3, then 5 and 6 |
| `extension/src/core/core.css` | Dry-run labels, the only rule that hides cards, and the progress of the scroll fallback | 3, 4 and 6 |
| `extension/src/core/subs-parse.js` | Parses page data and continuations | 4 |
| `extension/src/core/subs-fetch.js` | Fetches the full list | 4 |
| `extension/src/core/subs-scroll.js` | Scroll fallback on `/feed/channels` | 4 |
| `extension/src/core/subs-store.js` | Per-account storage, freshness, matching | 4 |
| `extension/src/core/decision-log.js` | Dry-run evidence and report | 5 |
| `extension/src/options/decisions.js` | Shows, copies and clears the report | 5 |
| `extension/src/features/low-views.js` | The hide decision, a pure function | 5 |
| `probe/` | Throwaway diagnostic extension, never shipped | 1 |
| `scripts/` | Signing | 1 |
| `test/` | Automated tests and sanitized fixtures | 1+ |

### 3.3 Feature contract

Every feature is an entry in `extension/src/features/registry.js`:

```js
{ id: 'hide-shorts',           // kebab-case, unique, never renamed after release
  type: 'css',                 // 'css' | 'card-filter' | 'behavior'
  name: 'Hide Shorts',
  description: 'Removes Shorts from the home page and the video page, and the Shorts button from the left menu.',
  defaultEnabled: true }
```

| Type | To add one | Contract |
|---|---|---|
| `css` | One registry entry and one rule in `features.css` | Every selector starts with `html[data-ytdb-<id>]`. To limit it to a page, use YouTube's own container, such as `ytd-browse[page-subtype="home"]`, not `data-ytdb-page` (section 3.5) |
| `card-filter` | Entry, `src/features/<id>.js`, one manifest line | `YTDB.implementations[id] = { evaluate(card, context) }` returns `{ action: 'hide' \| 'keep', reason }`. `context` is `{ matchSubscription }`: a function, or `null` if there is no trusted list. Synchronous and pure. If it fails or returns something else, the card is kept with the reason `error` |
| `behavior` | Entry, `src/features/<id>.js`, one manifest line | `YTDB.implementations[id] = { start(page) }` runs on each navigation and may return a cleanup function |

A test checks that registry, CSS and manifest agree, so an incomplete feature fails `npm test`.

**Card markup in `features.css`.** Only `card-reader.js` knows the markup of video cards, and `features.css` targets page sections. I approved one exception after Session 5: rules in `features.css` may also target Shorts cards and Mix cards, so that both can be hidden with CSS only, without a flash and before Session 6. It covers no other card. The cost is that a change in YouTube's card markup may need a fix in both files. Section 2.1 has the verified markup. Mixes and ordinary playlists use the same element, and search adds `list=RD...` to links of ordinary videos, so a Mix rule must leave both visible. In the `hide-mixes` session I extended the exception to the Mixes on the player's end screen.

### 3.4 Settings and no-flash CSS

`storage.local` key `settings`: `{ version: 1, features: { [id]: boolean }, dryRun: true }`. Missing IDs use `defaultEnabled`; unknown IDs are ignored.

`features.css` is static and injected by the manifest at `document_start`. Extension storage is asynchronous, so reading it first could cause a flash. The enabled CSS feature IDs are therefore mirrored in YouTube's `localStorage` (key `ytdb-css-flags`), read synchronously at `document_start`, then corrected from `storage.local`. The mirror is only a cache and holds nothing but feature IDs. If it is missing or damaged, the registry defaults are used until the settings are read.

Only choices made by the user are stored, so changing a `defaultEnabled` affects everyone who never touched that toggle. `YTDB.createSettings` offers `load`, `setEnabled` and `watch`, which reports the current settings and every later change from any tab. `setDryRun` stores `dryRun`, and its switch is in the options page.

### 3.5 Pages and cards

`YTDB.page.current()` returns `home`, `search`, `watch`, `channel`, `playlist`, `history`, `subscriptions`, `shorts` or `other`, from the URL. `data-ytdb-page` is updated as soon as the URL changes. `YTDB.page.onNavigate` callbacks run once per URL, when YouTube finishes the navigation (`yt-navigate-finish`).

**The URL changes before the screen does.** When leaving home for a search, YouTube kept the home page visible for about 0.9 s after the URL had changed. A rule that depended on `data-ytdb-page` therefore showed the Shorts section during that time. Identify where an element belongs by its container.

`YTDB.createCardReader()` returns `{ attributes, cardOf, find, read }`. `read(element)` returns:

```js
{ videoId, viewCount,            // viewCount: integer, or null if not read with certainty
  viewText, channelId, handle, channelName,   // null when absent
  surface,                       // 'home' | 'search' | 'watch-sidebar' | 'other'
  severalChannels,               // true for collaborations, or when the data holds several channel IDs
  kind }                         // 'video' | 'live' | 'short' | 'other' | 'unknown'
```

`kind` and `viewText` are added to the requested outputs: the first keeps livestreams and premieres visible, the second makes labels checkable. `surface` comes from the card's container, because YouTube keeps earlier pages in the document. Uncertain values are `null` or `unknown`, never guessed. `YTDB.normalizeHandle` normalizes handles: decoded, NFC, lowercase, without `@`. There is no `premiere` kind until its markup is verified. Shorts, mixes and playlists have only `videoId`, `surface` and `kind`. In lockup cards, the visible count must agree with the spoken one.

The channel comes first from the card's own data (section 2.1) and then from the channel link. The data is used only if it also contains the card's own video ID, so a reused element cannot supply the previous card's channel. If the data cannot be read, the link is still used. If the data and the link disagree, the channel is unknown.

The watcher uses a `MutationObserver` for added nodes, changed text and changed links. It keeps each card's last fingerprint (all card fields) in a `WeakMap`. When the fingerprint changes, the old result is cleared at once and the card is evaluated again. Asynchronous results apply only if the fingerprint still matches. No card is permanently marked as processed. If a card cannot be read, its earlier result is cleared, so it becomes visible.

`YTDB.createCardWatcher({ reader, window, onCard, onClear, onError })` returns `{ start, refresh }`. It calls `onCard(element, card, isCurrent)`: check `isCurrent()` before applying an asynchronous result. `refresh()` evaluates every card again, and runs when the settings change.

`YTDB.createCardPipeline({ registry, implementations, onError })` returns `{ configure(settings), apply(element, card, context), clear }`. `apply` runs the enabled filters with `context` and returns one `{ id, action, reason }` per filter. If dry-run is on, it writes the label and hides nothing. If it is off, it writes no label and sets `data-ytdb-hidden` on the outer card element when any filter says `hide`. One static rule in `core.css` hides the elements with that attribute, and a test forbids any other way of hiding cards. `clear` removes both attributes. The label ends with one line per filter: `<id>: WOULD HIDE · <reason>` or `<id>: keep · <reason>`.

**When a card is hidden in search.** Only when YouTube draws its duration, so results can jump. Measured signed out in Session 6: with normal scrolling in two ordinary searches, 0 of 5 hidden videos were on screen. In a search where almost all results have few views, with very fast scrolling, 23 of 60 were, most for less than 0.6 s. Recognizing a video without its duration would avoid it, but could hide premieres.

Dry-run labels are drawn with a CSS pseudo-element from a `data-ytdb-label` attribute, so no nodes are inserted into YouTube's cards.

### 3.6 Subscriptions

`storage.local` key `subs:<accountKey>`:

```js
{ status: 'complete', source: 'requests' | 'scroll', completedAt,
  channels: [{ id, handle, name }], lastAttempt: { at, ok, error } }
```

If no attempt has succeeded yet, the record holds only `lastAttempt`, and it reads as no list. `error` is a short code, never text from YouTube.

- `accountKey` is a shortened SHA-256 of the account identifier verified in Session 1. Signed out or unidentified means no list, so nothing is hidden.
- **Confirmed complete** means: every response was signed in, belonged to the same account and was recognized, at least one channel was found, and the last response had no continuation token. For the scroll fallback: the end of the page was reached and no loading element remained.
- A new list replaces the old one only when complete. A failed refresh keeps the previous list and records the error.
- Refresh when the list is over 24 hours old and a YouTube tab is open, with a storage lease so several tabs do not repeat the work. The options page has a manual refresh button.
- After a failure, automatic attempts wait one hour. The manual button does not wait.
- A complete list is trusted for 7 days. After that, if refreshing keeps failing, it counts as unconfirmed and nothing is hidden.
- The scroll fallback works on every visit to `/feed/channels` and shows its progress there, in `data-ytdb-subs`. A complete result replaces the stored list.

Interfaces, all in `subs-store.js` unless noted:
- `YTDB.readPageAccount(window)` (`subs-parse.js`): the identifier of the tab's account, or `null` if signed out. It is known from `DOMContentLoaded`. Never store or show it.
- `YTDB.createSubsStore({ storage, crypto, now })`: `accountKey(account)` gives the key, and `read(key)` gives the record, with `status: null` if there is no list.
- `YTDB.subsFreshness(record, now)` returns `{ trusted, due }`. Use a list only if `trusted`.
- `YTDB.createSubsMatcher(channels)` returns a function that takes a card and returns `'id'`, `'handle'`, `'name'` or `null`.
- `main.js` keeps the list in use and gives filters its matcher, only while the list is trusted and belongs to the account that the tab has at that moment. It reads the list again on navigation, on each change in storage and every hour, and evaluates every card again when the list, its account or its trust changes.
- `main.js` answers the messages `subs-account` and `subs-refresh` from the options page.

### 3.7 The hide decision

`low-views` evaluates in this order. The first match wins.

| # | Condition | Result | Reason |
|---|---|---|---|
| 1 | `kind` is not `video` | keep | `not-regular-video` |
| 2 | `surface` is not home, search or watch-sidebar | keep | `surface-excluded` |
| 3 | `viewCount` is `null` | keep | `views-unread` |
| 4 | `viewCount` >= 1000 | keep | `enough-views` |
| 5 | `severalChannels` | keep | `several-channels` |
| 6 | List missing, incomplete, untrusted or for another account | keep | `subscriptions-unconfirmed` |
| 7 | Channel ID, then handle, then name matches a subscription | keep | `subscribed` |
| 8 | Neither channel ID nor handle is known | keep | `channel-unresolved` |
| 9 | Otherwise | hide | `low-views-not-subscribed` |

A name can prove a subscription but cannot disprove one, because names are not unique and can change. A card with only a non-matching name is therefore unresolved, and row 8 keeps it visible.

Row 5 exists because a collaboration may include a channel I subscribe to while the card identifies only another one.

**No oEmbed lookup.** The plan had one for row 8. In Session 5 I chose to leave it out, because no card needed it. The report counts `channel-unresolved`, so it can be reconsidered with evidence. Session 6 found none in its sample. It would need: at most 2 requests at a time, a timeout, backoff on 429, a cache by video ID, and a temporary memory of failures.

**Decision log.** While dry-run is on, `YTDB.createDecisionLog` keeps the latest 500 decisions of `low-views` about cards with fewer than 1,000 views on the three surfaces. Each video and surface has its own key in `storage.local`, `decision:<surface>:<videoId>`, so tabs cannot erase each other's. `not-regular-video` and `subscriptions-unconfirmed` are provisional: a final decision replaces them, never the reverse. Seeing the same decision again keeps its first date. Cards outside the three surfaces are never logged, whatever the reason. `YTDB.decisionReport(entries)` gives the text that the options page shows.

## 4. Running it in Zen

Zen is on Windows and the code is in WSL.

**Development.** Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and enter this path in the file dialog:

```
\\wsl.localhost\Ubuntu\home\rodo\repos\yt-debloat\extension\manifest.json
```

WSL must be running. After a change, click **Reload** on the extension's card and reload the YouTube tab. Session 1 verified this, so there is no mirror on `C:`. To see which version is running, use `document.documentElement.getAttribute('data-ytdb-loaded')` in the console of a YouTube tab.

The temporary and the permanent copy share one add-on ID. In Session 2 the temporary copy took over from the permanent one while loaded. Confirm the running version this way, and remove the temporary copy before a permanent install. Removing it probably deletes the stored data (Session 5): the settings, so that dry-run is on again, the subscription list and the decision report. Prefer installing the signed version directly over the current one, without a temporary copy. Raise the version with `npm version <x.y.z> --no-git-tag-version`, which updates `package.json` and `package-lock.json`, and set the same one in `extension/manifest.json`.

**Site access.** In Session 4, Zen had yt-debloat's access to youtube.com switched off, for an unknown reason. The extension then ran on a page only after a click on its icon, and `data-ytdb-loaded` was `null`. The switch is in `about:addons`, yt-debloat, **Permissions**. Reloading the temporary copy did not change it. The options page says when the access is missing.

**Console with extension storage.** `browser` is not available in the console of **Inspect**. Open `moz-extension://<Internal UUID>/src/options/options.html` in a tab, with the UUID from `about:debugging`, and use the console of that tab.

A temporary extension disappears when Zen closes, and its stored settings may go with it. Everyday use needs a permanent install.

**Permanent.** Verified in Session 1: increase the version in `extension/manifest.json` and `package.json`, run `./scripts/sign.sh` in my own terminal, and install the `.xpi` from `web-ext-artifacts/` with `about:addons`, gear icon, **Install Add-on From File...**. The script uses the unlisted channel, so nothing is published. Every signed upload needs a new version number. The unsigned fallback (`xpinstall.signatures.required` set to `false`) was not needed or tested, and would lower protection for the whole profile.

**Credentials.** They live in `~/.config/yt-debloat/amo.env`, outside the repository, readable only by me. I create that file and run the signing script in my own terminal. Claude never reads the file, asks for its contents, or writes them anywhere.

**During every check:** Unhook must not be active, or it will hide the elements being tested. It is no longer installed since Session 3.

## 5. Sessions

**Six numbered sessions after Session 0.**

Why six: the assumptions need one session of their own, because their results can change all later work. The core, card reading and subscriptions each need different live evidence and can fail independently. The decision and the hiding are separate because dry-run must be proven through real use first, and that takes a varied sample, not a few checks. Fewer sessions would mix unproven parts or skip the proving period. More would produce pieces I could not verify in the browser.

| Session | Result | Depends on |
|---|---|---|
| 1. Test the assumptions | Evidence for A1 to A4, minimal extension installed | 0 |
| 2. Core and first feature | Options page; home Shorts section hidden | 1 |
| 3. Card reading | Labels with parsed data on every card | 1, 2 |
| 4. Subscriptions | Complete stored list with refresh | 1, 2 |
| 5. View filter in dry-run | Labels with decisions, nothing hidden | 3, 4 |
| 6. Enable hiding | Filter active, version 1.0.0 installed | 5, and the dry-run sample |

In the criteria below, **C** checks are run by Claude and **R** checks are performed by me in Zen.

### Session 1: Test the assumptions

**Goal.** Replace A1 to A4 with evidence.

**Scope.** Repository setup, a minimal `extension/`, a separate `probe/` extension that produces reports safe to paste, the signing script, and one real signed install.

**Exclusions.** Registry, settings, card filtering, subscription storage, any hiding.

**Depends on.** Session 0 approved and committed.

**Files.** `.gitignore`, `package.json`, `package-lock.json`, `extension/manifest.json`, `extension/src/content/main.js`, `probe/*`, `scripts/sign.sh`, `scripts/sync-windows.sh` (only if needed), `test/manifest.test.js`, `test/fixtures/*`, `docs/*`, `CLAUDE.md`.

**Acceptance.**
- C1. `npm test` and `npm run lint` pass.
- C2. Nothing under `probe/` is in the packaged extension.
- C3. No pasted report, fixture or document contains cookies, tokens, hashes or account identifiers.
- C4. Each of A1 to A4 has a recorded verdict with its evidence, and the plan is updated accordingly.
- C5. Sanitized card fixtures exist for home, search and watch sidebar, and the home Shorts selector is recorded.
- R1. The extension loads and reloads in Zen from WSL or from the mirror.
- R2. The subscription probe reaches the last page, or its failure is recorded for both variants. The count is compared with the real page.
- R3. The card probe was run on all three surfaces, and oEmbed on at least 20 low-view videos.
- R4. A permanent install, signed or fallback, survives a Zen restart.

### Session 2: Core and first feature

**Goal.** Make a CSS-only feature cost one entry and one rule, and prove it with `hide-home-shorts`.

**Scope.** Registry, settings, page detection, CSS flags with mirror, behavior runner, generated options page, `hide-home-shorts`.

**Exclusions.** Reading cards, subscriptions, any other feature. The behavior runner is tested with a fake behavior; none ships.

**Depends on.** Session 1: installation method, Shorts selector.

**Files.** The Session 2 rows of section 3.2, `extension/manifest.json`, `test/registry.test.js`, `test/settings.test.js`, `test/page.test.js`, `test/css-flags.test.js`, `test/behaviors.test.js`, `test/consistency.test.js`, `docs/*`, `CLAUDE.md`.

**Acceptance.**
- C1. Tests and lint pass, covering registry validation, setting defaults, URL-to-page mapping, flags, behavior cleanup, and registry, CSS and manifest consistency.
- C2. `hide-home-shorts` consists of exactly one registry entry and one CSS rule.
- C3. The options page contains no hard-coded feature.
- R1. The Shorts section is gone from home, with no visible flash over 5 reloads.
- R2. Turning the toggle off and on takes effect in an open tab without reloading it.
- R3. It works after navigating home, video, home without a page reload. Shorts elsewhere are unaffected.
- R4. The setting survives a tab reload, and a Zen restart when permanently installed.

### Session 3: Card reading

**Goal.** Read every card correctly on the three surfaces and show it.

**Scope.** View-count parser, card reader, watcher, pipeline without filters, dry-run labels with parsed data.

**Exclusions.** Subscriptions, oEmbed, decisions, hiding.

**Depends on.** Session 1 (fixtures, selectors) and Session 2 (core).

**Files.** The Session 3 rows of section 3.2, `extension/src/content/main.js`, `extension/src/core/settings.js`, `extension/src/options/*`, `extension/manifest.json`, `package.json`, `package-lock.json`, `test/settings.test.js`, `test/manifest.test.js`, `test/consistency.test.js`, `test/view-count.test.js`, `test/card-reader.test.js`, `test/card-watcher.test.js`, `test/card-pipeline.test.js`, `test/fixtures/*`, `docs/*`, `CLAUDE.md`.

**Acceptance.**
- C1. Tests and lint pass. Parser cases include bare counts (`0`, `104`, `9.9K`, `22M`), spoken counts (`724 views`, `11 million views`), `No views`, `1 view`, `999 views`, `1K views`, `1.2K views`, `1,234 views`, `2.5M views`, `12 watching`, `5 waiting`, `Premieres ...`, empty text and other languages.
- C2. A reused card element with new content is read again, and a late asynchronous result for old content is discarded.
- C3. No file other than `card-reader.js` contains video card selectors, except `features.css`, whose rules may target page sections.
- R1. On each of home, search and watch sidebar, 15 consecutive labels match what the card shows. No wrong number is accepted; `unknown` is allowed and recorded.
- R2. At least one livestream and one premiere, if available, have the right `kind`. A video whose channel is live is still a `video`.
- R3. Labels stay correct after scrolling, changing the home topic chips, and moving between videos.
- R4. Turning dry-run off removes every label, and nothing is hidden at any time.

### Session 4: Subscriptions

**Goal.** Hold a list that is either confirmed complete or treated as unusable.

**Scope.** Parsing, requests by the method proven in Session 1, scroll fallback, per-account storage, daily and manual refresh, status in the options page.

**Exclusions.** oEmbed, decisions, hiding, any other use of the list.

**Depends on.** Session 1 (A1 verdict, response shapes, account identifier) and Session 2 (settings, options).

**Files.** The Session 4 rows of section 3.2, `extension/src/content/main.js`, `extension/src/core/core.css`, `extension/src/options/*`, `extension/manifest.json`, `package.json`, `package-lock.json`, `test/manifest.test.js`, `test/consistency.test.js`, `test/subs-parse.test.js`, `test/subs-fetch.test.js`, `test/subs-scroll.test.js`, `test/subs-store.test.js`, `test/fixtures/*`, `docs/*`, `CLAUDE.md`.

**Acceptance.**
- C1. Tests and lint pass, covering multiple pages, a failure midway, a signed-out response, an account change midway, an unrecognized response, a repeated token, and the 24-hour and 7-day limits.
- C2. A failed or partial refresh never replaces a complete list.
- C3. Two accounts never share or overwrite data (automated).
- C4. Matching follows ID, then handle, then name, including non-Latin handles.
- R1. The count in the options page equals the count on the fully scrolled `/feed/channels` page.
- R2. Five channels I choose, including the last one on the page, are found by the check in the options page.
- R3. Manual refresh works, and without a YouTube tab it explains what to do.
- R4. The scroll fallback produces the same count.
- R5. A list made artificially old refreshes by itself when YouTube is opened.

### Session 5: View filter in dry-run

**Goal.** Make the right decision on every card, visibly, without hiding anything.

**Scope.** Decision function, labels with decision and reason, a local decision log with a report, a permanently installed dry-run build.

**Exclusions.** Any code that hides cards. Threshold settings.

**Depends on.** Sessions 3 and 4.

**Files.** The Session 5 rows of section 3.2, `extension/src/core/card-pipeline.js`, `extension/src/features/registry.js`, `extension/src/content/main.js`, `extension/src/options/*`, `extension/manifest.json`, `package.json`, `package-lock.json`, `test/low-views.test.js`, `test/decision-log.test.js`, `test/card-pipeline.test.js`, `test/manifest.test.js`, `test/consistency.test.js`, `docs/*`, `CLAUDE.md`.

**Acceptance.**
- C1. Tests and lint pass. Every row of the table in section 3.7 has a test, including 999 and 1,000 views and collaborations.
- C2. No code path hides a card.
- C3. No lookup request is ever made (changed in Session 5, which left the lookup out).
- R1. On each surface, 15 consecutive labels have the correct decision.
- R2. A low-view video from a subscribed channel is kept as `subscribed`. If none appears, find one through search.
- R3. Channel, playlist and history pages show no hide decision.
- R4. The dry-run build is permanently installed for the proving period.

**Dry-run sample before Session 6:** the decision report must have at least 30 distinct would-hide videos, some from each of home, search and the watch sidebar, collected with several searches on topics I really watch. No minimum time is needed. Note any wrong label in `docs/NUISANCES.md`.

I replaced the original 2 days of use with this sample after Session 5, because variety finds wrong decisions better than time. The cost is less real use of the daily refresh of the subscription list, which Session 4 tested with a list made artificially old.

### Session 6: Enable hiding

**Goal.** Hide exactly what dry-run marked, after proving it right.

**Scope.** Review of the dry-run report, fixes, the hide action, immediate reversal, release 1.0.0.

**Exclusions.** New features, new surfaces, threshold settings.

**Depends on.** Session 5 and the dry-run sample.

**Files.** `extension/src/core/card-pipeline.js`, `extension/src/core/core.css`, `extension/src/features/registry.js`, `extension/src/options/*`, `extension/manifest.json`, `package.json`, `package-lock.json`, `test/card-pipeline.test.js`, `test/consistency.test.js`, `test/manifest.test.js`, other files only for errors found in the report, `docs/*`, `CLAUDE.md`.

**Acceptance.**
- C1. The report has at least 30 distinct would-hide videos, some from each of the three surfaces and from several searches, with no wrong hide. If the sample falls short, all of its videos are checked and I explicitly accept it.
- C2. Every error found has a regression test. After a fix to the decision, the affected cases are checked again in dry-run before hiding is enabled.
- C3. Tests and lint pass, including: hidden cards reappear when content changes, the feature is turned off, or dry-run is turned on.
- R1. With dry-run on, I choose 5 would-hide videos, then turn it off, and they disappear.
- R2. Turning dry-run on, or the feature off, brings them back without reloading.
- R3. No livestream, premiere or subscribed channel is missing. Scrolling keeps loading content with no broken gaps.
- R4. Version 1.0.0 is permanently installed and works after a Zen restart.

### Repeatable feature session (not counted)

One feature per session, from `docs/NUISANCES.md`. Any type of feature can be added since Session 6. In a scratch copy, Session 6 followed the prompt with an invented CSS-only feature and an invented card filter, and all tests passed.

**Done: `hide-shorts`** (version 0.6.0) replaced `hide-home-shorts`, so that there is a single Shorts toggle.
- It covers home, the video page and the Shorts button of the left menu. I narrowed it to those during the session. Shorts stay visible everywhere else.
- The ID `hide-home-shorts` is retired and must not be used again. Its stored value is ignored as an unknown ID.
- `test/hide-shorts.test.js` applies the real stylesheet to the fixtures and to invented markup. It is a model for testing another CSS-only feature.

**Done: `hide-mixes`** (version 1.1.0) hides Mix cards on every page and on the player's end screen. Playlists stay, also those of YouTube's editors. The panel of a Mix that is playing and an artist's "Mix" button in search stay visible.

## 6. Risks

| Risk | Effect | Response |
|---|---|---|
| YouTube changes its markup or internal responses | Features stop working | Markup is in one module, unknown always means visible, and labels show what broke |
| YouTube changes the authorization header (variant B) | The list cannot be refreshed | Scroll fallback; an old list is trusted for 7 days, then nothing is hidden |
| The card's own data stops being readable | The sidebar shows no channel, so fewer videos are filtered | Channel link; otherwise the card stays visible |
| Zen's access to youtube.com is off | Nothing works until the icon is clicked | The options page says so; checked before each manual check |
| A video is hidden after it is already on screen | Results jump, mostly in searches full of low-view videos | Section 3.5. Accepting it keeps premieres safe |
| A card has no channel ID or handle | Some low-view videos stay visible | No lookup is made: without an ID or handle the video stays visible |
| Subscribing to a small channel between refreshes | Its videos could be hidden for up to a day | Manual refresh; documented limitation |
| Signing is rejected or delayed | No signed install | Signing worked in Session 1. Unsigned fallback, untested |
| Private data in reports or fixtures | Exposure in git | Probe removes it at the source, and each session checks the diff |

## 7. Requirement coverage

| Requirement | Session |
|---|---|
| MV3, plain JavaScript, no build step | 1, then all |
| Test the four assumptions first | 1 |
| Loading from WSL; signing and fallback; credentials outside the repository | 1; reused in 5 and 6 |
| Settings, page detection, registry, generated options, toggles | 2 |
| CSS-only features without flash; `hide-home-shorts` | 2; replaced by `hide-shorts` in a feature session |
| Behaviors on navigation | 2 |
| Single card markup module; re-evaluation of reused cards | 3 |
| Dry-run labels with parsed data / with decisions | 3 / 5 |
| Subscriptions: requests, continuations, scroll fallback, per account, daily and manual refresh | 4 |
| Matching by ID, handle, name | 4, used in 5 |
| Conservative hide decision; allowed surfaces; live and premieres visible | 5 |
| Dry-run proven before hiding; hiding | 6 |
| Adding features from the log | Repeatable session |

## 8. Session prompts

Paste each one into a new Claude Code session opened in this directory. Each is complete on its own.

### Prompt for Session 1: Test the assumptions

```text
You are working on yt-debloat, my personal Manifest V3 WebExtension (plain JavaScript, no build step, no framework) that removes nuisances from YouTube in Zen, a Firefox-based browser. The repository is /home/rodo/repos/yt-debloat, inside WSL. Zen runs on Windows. This is Session 1 of 6, "Test the assumptions". You have no memory of earlier sessions: everything you need is in the repository.

BEFORE DOING ANYTHING ELSE
1. Read CLAUDE.md, docs/PLAN.md, docs/PROGRESS.md and docs/NUISANCES.md in full.
2. Review the git history (git status, git branch, git log --oneline --all) and the current code.
3. Confirm that Session 0 met its acceptance criteria: docs/PLAN.md, docs/PROGRESS.md, docs/NUISANCES.md and CLAUDE.md exist, are committed on main, and docs/PROGRESS.md records my approval of the plan.
4. Compare the documents with the code and report every mismatch to me before proceeding. If Session 0 is not complete, or a mismatch affects this work, stop and ask me how to continue.
5. An interrupted session leaves its record on its own unmerged branch, not on main. If git branch --no-merged main shows a branch, read docs/PROGRESS.md on that branch too. If it belongs to this session, switch to it and resume from the recorded point. If it belongs to other work, stop and ask me.
6. If there is nothing to resume, create, from main, the branch session-1-assumptions.

WORKING RULES
- docs/PLAN.md is the approved design, so do not run a separate planning or design workflow. Use the tdd skill for logic that can be listed as cases, and the systematic-debugging skill for any bug.
- You cannot see my signed-in YouTube session or my browser. When you need evidence from the live site or from Zen, give me exact numbered steps and tell me the exact output to paste back. Then stop and wait for it. Never guess what the site returns or how its markup looks.
- Never ask me to paste cookies, tokens, authorization headers, account identifiers, signing credentials or full page source. If I paste one by mistake, tell me and do not write it to any file.
- Do not copy code from Unhook. Do not use the official YouTube Data API. Do not add features, settings or permissions that were not requested.
- When information is missing or uncertain, videos stay visible.
- Ask me to disable Unhook before any check in Zen.

GOAL
Replace four unverified assumptions with evidence before any other work depends on them:
A1. Subscription continuation requests work with my session cookies alone.
A2. We know the current YouTube selectors.
A3. YouTube's oEmbed endpoint resolves channels reliably.
A4. Zen accepts the chosen installation method.
Section 2 of docs/PLAN.md lists what is already known and what to do if each one fails.

SCOPE, IN THIS ORDER
1. Repository setup: .gitignore (node_modules, packages, signed files, environment files), package.json with "private": true, scripts test (node --test), lint (web-ext lint on extension/) and package (web-ext build), and web-ext as the only development dependency.
2. A minimal extension/ with Manifest V3, a fixed neutral add-on ID, browser_specific_settings.gecko.data_collection_permissions set to { "required": ["none"] }, only the storage permission and the host permission https://www.youtube.com/*, and one content script that sets data-ytdb-loaded on the html element. Add a test that checks these manifest rules.
3. A4, loading: have me load extension/manifest.json in about:debugging through \\wsl.localhost\Ubuntu\home\rodo\repos\yt-debloat\extension\manifest.json, confirm the attribute in the console, change something, and reload it. Check in about:addons that access to youtube.com is granted. Only if loading or reloading fails, create scripts/sync-windows.sh to mirror extension/ to a dedicated folder on C:, and use that.
4. A separate probe/ extension, never packaged with the real one, with a toolbar popup. Each button runs a probe in the content script of the active YouTube tab and shows a plain-text report for me to copy. Reports must be redacted at the source: no cookies, tokens, hashes, account identifiers or names of channels I subscribe to. Use counts, booleans, status codes, key names and structure.
5. A1 probe: request /feed/channels with my cookies, extract ytInitialData and the page configuration, and follow continuation tokens through /youtubei/v1/browse until none remain, with a page limit and a pause between requests. First use cookies alone. Only if that fails, try variant B from docs/PLAN.md, the SAPISIDHASH authorization header computed locally, sent only to www.youtube.com, and never shown or stored. If the content script's fetch is rejected because of its origin, also try Firefox's content.fetch. Report the method, status codes, signed-in state, channels per page, total, how many have ID, handle and name, whether the end was reached, the key structure of the responses, and whether an account identifier exists and stays the same after a reload (as yes or no). Have me compare the total with /feed/channels scrolled to the end, using a console command you give me.
6. A2 probe: on home, search and the watch-page sidebar, report which card elements exist and how many, plus simplified markup of a few representative cards: regular, low-view, livestream, premiere, Short, playlist or mix when present. Remove images, menus and icons, and replace titles with placeholders. Keep the view text, links and the attributes needed for selectors. Also report whether the card element's own data, reachable through wrappedJSObject, contains the channel ID. Identify the element that wraps the Shorts section on the home page.
7. A3 probe: collect at least 20 videos under 1,000 views from the visible cards and query oEmbed for each, slowly. Report the status codes, how many returned a handle, a channel ID or only a name, and response times.
8. A4, permanent install: write scripts/sign.sh, which reads credentials from ~/.config/yt-debloat/amo.env (outside the repository) and runs web-ext sign with the unlisted channel. Guide me through creating the addons.mozilla.org API credentials and that file with permissions 600. I do this and run the script in my own terminal, not in this conversation. You must never read that file. Then guide me through installing the signed .xpi in Zen and restarting it. If signing fails or stays pending, test the fallback: xpinstall.signatures.required set to false and an unsigned package. Explain that this weakens protection for the whole profile, and tell me how to undo it.
9. Save sanitized fixtures from the real reports in test/fixtures/, and record the verdict for each assumption in docs/PLAN.md, replacing guesses with verified selectors and response shapes.

EXCLUSIONS
No feature registry, settings, options page, card filtering, subscription storage or hiding of anything.

FILES EXPECTED
.gitignore, package.json, package-lock.json (through npm only), extension/manifest.json, extension/src/content/main.js, probe/*, scripts/sign.sh, scripts/sync-windows.sh only if needed, test/manifest.test.js, test/fixtures/*, docs/*, CLAUDE.md.

ACCEPTANCE CRITERIA
You run:
C1. npm test and npm run lint pass.
C2. Nothing under probe/ is in the packaged extension.
C3. No report, fixture or document contains cookies, tokens, hashes or account identifiers.
C4. Each assumption has a recorded verdict with evidence, and docs/PLAN.md is updated. A failed assumption is an acceptable result if its alternative is chosen and the later sessions are revised.
C5. Sanitized card fixtures exist for home, search and the watch sidebar, and the home Shorts selector is recorded.
I perform in Zen:
R1. The extension loads and reloads from WSL or from the mirror.
R2. The subscription probe reaches the last page and its total matches the real page, or the failure of both variants is recorded.
R3. The card probe was run on all three surfaces, and oEmbed on at least 20 low-view videos.
R4. A permanent install, signed or fallback, survives a Zen restart.

FINISHING
1. Run npm test and npm run lint, and show me the commands and their results.
2. Guide me through the manual checks one at a time: exact steps, what I should see, and what to report. Wait for my answer after each one. If one fails, find the cause, fix it, and repeat the affected checks.
3. Add an entry for Session 1 to docs/PROGRESS.md, marked as awaiting confirmation, with: what was completed, files changed, decisions and their reasons, verified findings about YouTube or Zen, deviations from the plan, test results, the result of each acceptance criterion with its evidence, known problems, and what the next session needs to know.
4. Revise docs/PLAN.md, including every remaining session prompt and the repeatable feature prompt, wherever something learned here affects them. Keep each prompt complete and usable on its own. Update CLAUDE.md if commands or conventions changed.
5. Review the full diff for credentials, cookies, tokens, account identifiers and personal data.
6. Show me the list of acceptance criteria with their status and ask for my explicit approval to commit and merge. After I approve, mark the entry as complete, commit on the branch without a Co-Authored-By trailer, then switch to main and run git merge --ff-only with the branch. Show the resulting git log. Never skip hooks.

Do not record Session 1 as complete while any acceptance criterion is unmet or unconfirmed by me. If we stop early, mark it as incomplete in docs/PROGRESS.md, record exactly where the work stopped, what is verified, what is not, and the next step to resume, and commit that on the branch without merging. Do not begin the next session.
```

### Prompt for Session 2: Core and first feature

```text
You are working on yt-debloat, my personal Manifest V3 WebExtension (plain JavaScript, no build step, no framework) that removes nuisances from YouTube in Zen, a Firefox-based browser. The repository is /home/rodo/repos/yt-debloat, inside WSL. Zen runs on Windows. This is Session 2 of 6, "Core and first feature". You have no memory of earlier sessions: everything you need is in the repository.

BEFORE DOING ANYTHING ELSE
1. Read CLAUDE.md, docs/PLAN.md, docs/PROGRESS.md and docs/NUISANCES.md in full.
2. Review the git history (git status, git branch, git log --oneline --all) and the current code.
3. Confirm that every Session 1 acceptance criterion is recorded as met in docs/PROGRESS.md with evidence, that its branch is merged into main, and that npm test and npm run lint pass now. In particular, find the verified installation method (section 4 of docs/PLAN.md) and the verified selector for the Shorts section on the home page (section 2.1).
4. Compare the documents with the code and report every mismatch to me before proceeding. If Session 1 is not complete, or a mismatch affects this work, stop and ask me how to continue.
5. An interrupted session leaves its record on its own unmerged branch, not on main. If git branch --no-merged main shows a branch, read docs/PROGRESS.md on that branch too. If it belongs to this session, switch to it and resume from the recorded point. If it belongs to other work, stop and ask me.
6. If there is nothing to resume, create, from main, the branch session-2-core.

WORKING RULES
- docs/PLAN.md is the approved design, so do not run a separate planning or design workflow. Use the tdd skill for logic that can be listed as cases, and the systematic-debugging skill for any bug.
- You cannot see my signed-in YouTube session or my browser. When you need evidence from the live site or from Zen, give me exact numbered steps and tell me the exact output to paste back. Then stop and wait for it. Never guess what the site returns or how its markup looks.
- Never ask me to paste cookies, tokens, authorization headers, account identifiers, signing credentials or full page source. If I paste one by mistake, tell me and do not write it to any file.
- Do not copy code from Unhook. Do not use the official YouTube Data API. Do not add features, settings or permissions that were not requested.
- When information is missing or uncertain, videos stay visible.
- Ask me to disable Unhook before any check in Zen.

GOAL
Build the core so that a CSS-only feature costs one registry entry and one CSS rule, and prove it with the first real feature: hiding the Shorts section on the home page.

SCOPE
Follow sections 3.1 to 3.5 of docs/PLAN.md.
1. extension/src/core/registry.js: validates feature entries (unique kebab-case ID, type css, card-filter or behavior, name, description, defaultEnabled) and looks them up by type. extension/src/features/registry.js holds the list.
2. extension/src/core/settings.js: loads and saves the settings object in storage.local, applies defaults for missing IDs, ignores unknown ones, and reports changes to open tabs.
3. extension/src/core/page.js: page detection from the URL (home, search, watch, channel, playlist, history, subscriptions, shorts, other), updated on YouTube's single-page navigation and written to data-ytdb-page on the html element.
4. extension/src/core/css-flags.js and extension/src/features/features.css: a static stylesheet injected by the manifest at document_start, switched by data-ytdb-<id> attributes on the html element. Because extension storage is asynchronous, mirror the enabled CSS feature IDs in the page's localStorage, read them synchronously at document_start, and then correct them from storage.local.
5. extension/src/core/behaviors.js: starts behaviors on each navigation and runs their cleanup. Test it with a fake behavior. Do not ship one.
6. extension/src/options/: a page generated entirely from the registry, with one toggle per feature, used both as the options page and as the toolbar popup.
7. The feature hide-home-shorts, using the selector verified in Session 1 and recorded in section 2.1 of docs/PLAN.md, limited to the home page and enabled by default. The home page can contain several Shorts sections, and other sections of the same element type that must stay visible. test/fixtures/cards-home.html contains one Shorts section.
8. A consistency test: every CSS feature has a rule and every rule has a feature, every card filter or behavior has an implementation listed in the manifest, and every script in the manifest exists.

EXCLUSIONS
No card reading, view counts, subscriptions, oEmbed or any feature other than hide-home-shorts. Do not hide Shorts anywhere except in the home page section.

FILES EXPECTED
extension/manifest.json, extension/src/core/registry.js, settings.js, page.js, css-flags.js and behaviors.js, extension/src/features/registry.js and features.css, extension/src/content/main.js (keep data-ytdb-loaded, which shows the running version), extension/src/options/options.html, options.js and options.css, test/registry.test.js, test/settings.test.js, test/page.test.js, test/css-flags.test.js, test/behaviors.test.js, test/consistency.test.js, docs/*, CLAUDE.md.

ACCEPTANCE CRITERIA
You run:
C1. npm test and npm run lint pass, covering registry validation, setting defaults, URL-to-page mapping, CSS flags, behavior cleanup and consistency.
C2. hide-home-shorts consists of exactly one registry entry and one CSS rule.
C3. The options page contains no hard-coded feature.
I perform in Zen:
R1. The Shorts section is gone from the home page, with no visible flash over 5 reloads.
R2. Turning the toggle off and on takes effect in an open YouTube tab without reloading it.
R3. It still works after going from home to a video and back without a page reload, and Shorts elsewhere are unaffected.
R4. The setting survives a tab reload, and a Zen restart when permanently installed. Guide me through a new permanent install with the method proven in Session 1: a higher version, ./scripts/sign.sh in my own terminal, and the .xpi installed from about:addons. You never read the credentials file.

FINISHING
1. Run npm test and npm run lint, and show me the commands and their results.
2. Guide me through the manual checks one at a time: exact steps, what I should see, and what to report. Wait for my answer after each one. If one fails, find the cause, fix it, and repeat the affected checks.
3. Add an entry for Session 2 to docs/PROGRESS.md, marked as awaiting confirmation, with: what was completed, files changed, decisions and their reasons, verified findings about YouTube or Zen, deviations from the plan, test results, the result of each acceptance criterion with its evidence, known problems, and what the next session needs to know.
4. Revise docs/PLAN.md, including every remaining session prompt and the repeatable feature prompt, wherever something learned here affects them. Keep each prompt complete and usable on its own. Update CLAUDE.md if commands or conventions changed.
5. Review the full diff for credentials, cookies, tokens, account identifiers and personal data.
6. Show me the list of acceptance criteria with their status and ask for my explicit approval to commit and merge. After I approve, mark the entry as complete, commit on the branch without a Co-Authored-By trailer, then switch to main and run git merge --ff-only with the branch. Show the resulting git log. Never skip hooks.

Do not record Session 2 as complete while any acceptance criterion is unmet or unconfirmed by me. If we stop early, mark it as incomplete in docs/PROGRESS.md, record exactly where the work stopped, what is verified, what is not, and the next step to resume, and commit that on the branch without merging. Do not begin the next session.
```

### Prompt for Session 3: Card reading

```text
You are working on yt-debloat, my personal Manifest V3 WebExtension (plain JavaScript, no build step, no framework) that removes nuisances from YouTube in Zen, a Firefox-based browser. The repository is /home/rodo/repos/yt-debloat, inside WSL. Zen runs on Windows. This is Session 3 of 6, "Card reading". You have no memory of earlier sessions: everything you need is in the repository.

BEFORE DOING ANYTHING ELSE
1. Read CLAUDE.md, docs/PLAN.md, docs/PROGRESS.md and docs/NUISANCES.md in full.
2. Review the git history (git status, git branch, git log --oneline --all) and the current code.
3. Confirm that every Session 2 acceptance criterion is recorded as met in docs/PROGRESS.md with evidence, that its branch is merged into main, and that npm test and npm run lint pass now. Also locate the card fixtures in test/fixtures/ (cards-home.html, cards-search.html, cards-watch.html, card-data.json) and the verified markup in section 2.1 of docs/PLAN.md.
4. Compare the documents with the code and report every mismatch to me before proceeding. If Session 2 is not complete, or a mismatch affects this work, stop and ask me how to continue.
5. An interrupted session leaves its record on its own unmerged branch, not on main. If git branch --no-merged main shows a branch, read docs/PROGRESS.md on that branch too. If it belongs to this session, switch to it and resume from the recorded point. If it belongs to other work, stop and ask me.
6. If there is nothing to resume, create, from main, the branch session-3-cards.

WORKING RULES
- docs/PLAN.md is the approved design, so do not run a separate planning or design workflow. Use the tdd skill for logic that can be listed as cases, and the systematic-debugging skill for any bug.
- You cannot see my signed-in YouTube session or my browser. When you need evidence from the live site or from Zen, give me exact numbered steps and tell me the exact output to paste back. Then stop and wait for it. Never guess what the site returns or how its markup looks.
- Never ask me to paste cookies, tokens, authorization headers, account identifiers, signing credentials or full page source. If I paste one by mistake, tell me and do not write it to any file.
- Do not copy code from Unhook. Do not use the official YouTube Data API. Do not add features, settings or permissions that were not requested.
- When information is missing or uncertain, videos stay visible.
- Ask me to disable Unhook before any check in Zen.

GOAL
Read every video card correctly on the home page, in search results and in the watch-page sidebar, and show the parsed data as a label on each card. Nothing is hidden.

SCOPE
Follow sections 2.1 and 3.5 of docs/PLAN.md. Section 2.1 lists facts measured on the real site that the reader must respect.
1. extension/src/core/view-count.js: converts English view text to an integer, or null when it is not certain. YouTube often shows bare numbers ("104", "22M") and, in some cards, spoken labels ("11 million views"). Watching and waiting counts are not view counts.
2. extension/src/core/card-reader.js: the only module that knows YouTube's video card markup. It finds card elements and returns videoId, viewCount, viewText, channelId, handle, channelName, surface (home, search, watch-sidebar, other) and kind (video, live, premiere, short, other, unknown). Anything uncertain is null or unknown. Also return severalChannels for collaborations. Read the channel from the card's own data through wrappedJSObject, only if that data contains the card's own video ID, and otherwise from the channel link; the watch sidebar has no channel link. Read counts only from the metadata line and kind only from badges and elements, never from titles or descriptions. A LIVE badge on the avatar does not make the video live. Search adds list=RD to links of ordinary videos, so recognize mixes by their element. On the home page the card is ytd-rich-item-renderer, which contains another component, so do not count it twice. Take the surface from the card's container, because YouTube keeps earlier pages in the document.
3. extension/src/core/card-watcher.js: detects new cards and cards whose content changed, using a MutationObserver and a fingerprint per element. YouTube loads cards dynamically and may reuse their elements, so when the content changes, clear the old result immediately and evaluate again. Never mark a card as permanently processed. Discard asynchronous results whose fingerprint no longer matches. Ignore our own attribute changes.
4. extension/src/core/card-pipeline.js: passes each card to the enabled card filters. There are none yet, so test it with a fake filter. It applies no hiding.
5. Dry-run labels in extension/src/core/core.css, drawn with a pseudo-element from a data-ytdb-label attribute, without inserting nodes into the cards. Add a dry-run switch to the options page, on by default, and its setter to extension/src/core/settings.js.
6. Add jsdom as a development dependency to test the reader and the watcher against the fixtures. jsdom has no wrappedJSObject, so make the access to the card's own data replaceable in tests. In Firefox, iterators of page objects such as URLSearchParams.keys() cannot be looped over in a content script, although jsdom allows it.
If a fixture from Session 1 no longer matches the site, get new sanitized evidence from me before changing selectors. No premiere or upcoming video was found in Session 1: until I give you real markup, they must read as unknown.
Core left by Session 2: YTDB.createSettings has load, watch and setEnabled, and dryRun is already stored (true by default) but has no setter or switch yet. YTDB.page.onNavigate runs callbacks when YouTube finishes a navigation. data-ytdb-page changes with the URL, up to a second before YouTube replaces the page on screen, so never use it to decide which page an element belongs to. New scripts go in the manifest before src/content/main.js, and test/manifest.test.js runs all of them with a fake browser that you may need to extend.

EXCLUSIONS
No subscriptions, oEmbed, hide or keep decisions, or code that hides cards.

FILES EXPECTED
extension/src/core/view-count.js, card-reader.js, card-watcher.js, card-pipeline.js and core.css, extension/src/content/main.js, extension/src/options/*, extension/src/core/settings.js, extension/manifest.json, package.json, package-lock.json (through npm only), test/settings.test.js, test/manifest.test.js, test/view-count.test.js, test/card-reader.test.js, test/card-watcher.test.js, test/card-pipeline.test.js, test/fixtures/*, docs/*, CLAUDE.md.

ACCEPTANCE CRITERIA
You run:
C1. npm test and npm run lint pass. Parser cases include "0", "104", "9.9K", "22M", "724 views", "11 million views", "No views", "1 view", "999 views", "1K views", "1.2K views", "1,234 views", "2.5M views", "12 watching", "5 waiting", "Premieres ...", empty text and text in another language.
C2. Tests prove that a reused card element with new content is read again, and that a late asynchronous result for old content is discarded.
C3. No file other than card-reader.js contains video card selectors, except features.css, whose rules may target page sections.
I perform in Zen:
R1. On each of the three surfaces, 15 consecutive labels match what the card shows. No wrong number is accepted. Unknown values are allowed and must be recorded.
R2. At least one livestream and one premiere have the right kind, and a normal video from a channel that is live now is read as a video. If I cannot find one, record that as unverified and ask me whether I accept it.
R3. Labels stay correct after scrolling, changing the topic chips on the home page, and moving between videos.
R4. Turning dry-run off removes every label, and no card is hidden at any time.

FINISHING
1. Run npm test and npm run lint, and show me the commands and their results.
2. Guide me through the manual checks one at a time: exact steps, what I should see, and what to report. Wait for my answer after each one. If one fails, find the cause, fix it, and repeat the affected checks.
3. Add an entry for Session 3 to docs/PROGRESS.md, marked as awaiting confirmation, with: what was completed, files changed, decisions and their reasons, verified findings about YouTube or Zen, deviations from the plan, test results, the result of each acceptance criterion with its evidence, known problems, and what the next session needs to know.
4. Revise docs/PLAN.md, including every remaining session prompt and the repeatable feature prompt, wherever something learned here affects them. Keep each prompt complete and usable on its own. Update CLAUDE.md if commands or conventions changed.
5. Review the full diff for credentials, cookies, tokens, account identifiers and personal data.
6. Show me the list of acceptance criteria with their status and ask for my explicit approval to commit and merge. After I approve, mark the entry as complete, commit on the branch without a Co-Authored-By trailer, then switch to main and run git merge --ff-only with the branch. Show the resulting git log. Never skip hooks.

Do not record Session 3 as complete while any acceptance criterion is unmet or unconfirmed by me. If we stop early, mark it as incomplete in docs/PROGRESS.md, record exactly where the work stopped, what is verified, what is not, and the next step to resume, and commit that on the branch without merging. Do not begin the next session.
```

### Prompt for Session 4: Subscriptions

```text
You are working on yt-debloat, my personal Manifest V3 WebExtension (plain JavaScript, no build step, no framework) that removes nuisances from YouTube in Zen, a Firefox-based browser. The repository is /home/rodo/repos/yt-debloat, inside WSL. Zen runs on Windows. This is Session 4 of 6, "Subscriptions". You have no memory of earlier sessions: everything you need is in the repository.

BEFORE DOING ANYTHING ELSE
1. Read CLAUDE.md, docs/PLAN.md, docs/PROGRESS.md and docs/NUISANCES.md in full.
2. Review the git history (git status, git branch, git log --oneline --all) and the current code.
3. Confirm that every Session 3 acceptance criterion is recorded as met in docs/PROGRESS.md with evidence, that its branch is merged into main, and that npm test and npm run lint pass now. Also find, in section 2 of docs/PLAN.md, the Session 1 verdict on continuation requests, the verified response shapes and the verified account identifier, and the fixture test/fixtures/subscriptions.json.
4. Compare the documents with the code and report every mismatch to me before proceeding. If Session 3 is not complete, or a mismatch affects this work, stop and ask me how to continue.
5. An interrupted session leaves its record on its own unmerged branch, not on main. If git branch --no-merged main shows a branch, read docs/PROGRESS.md on that branch too. If it belongs to this session, switch to it and resume from the recorded point. If it belongs to other work, stop and ask me.
6. If there is nothing to resume, create, from main, the branch session-4-subscriptions.

WORKING RULES
- docs/PLAN.md is the approved design, so do not run a separate planning or design workflow. Use the tdd skill for logic that can be listed as cases, and the systematic-debugging skill for any bug.
- You cannot see my signed-in YouTube session or my browser. When you need evidence from the live site or from Zen, give me exact numbered steps and tell me the exact output to paste back. Then stop and wait for it. Never guess what the site returns or how its markup looks.
- Never ask me to paste cookies, tokens, authorization headers, account identifiers, signing credentials or full page source. If I paste one by mistake, tell me and do not write it to any file.
- Do not copy code from Unhook. Do not use the official YouTube Data API. Do not add features, settings or permissions that were not requested.
- When information is missing or uncertain, videos stay visible.
- Unhook is no longer installed. If I reinstall it, ask me to disable it before any check in Zen.
- Before asking me for a manual check, automate what can be checked signed out, for example with the extension in a headless Firefox and a temporary profile, from scripts outside the repository. Leave me only what needs my signed-in session or Zen, preferably as one console command whose output has no titles, channels or video IDs. Signed-out results do not replace my checks.

GOAL
Keep a local list of the channels I subscribe to that is either confirmed complete or treated as unusable.

SCOPE
Follow section 3.6 of docs/PLAN.md.
1. extension/src/core/subs-parse.js: extracts channels (ID, handle, name) and continuation tokens from ytInitialData and from continuation responses, and reports unrecognized responses instead of ignoring them.
2. extension/src/core/subs-fetch.js: requests youtube.com/feed/channels with my existing session cookies and follows continuation tokens through the internal browse endpoint until none remain. Session 1 proved that cookies alone return a signed-out response with status 200, and that variant B in section 2 of docs/PLAN.md works: the SAPISIDHASH authorization header, computed locally, sent only to www.youtube.com, and never stored, logged or shown. Use the content script's own fetch, and check the logged_in value of every response, not only its status. It has timeouts, a page limit, a pause between requests and protection against repeated tokens.
3. extension/src/core/subs-scroll.js: the fallback. While I scroll /feed/channels to the end, the extension collects the channels and shows progress. The list is complete only when the end is reached and no loading element remains. Channels are ytd-channel-renderer elements, and the loading element is ytd-continuation-item-renderer.
4. extension/src/core/subs-store.js: storage separated by account, under a shortened hash of the account identifier (DATASYNC_ID, valid only when LOGGED_IN is true). A new list replaces the old one only if it is confirmed complete. Refresh when it is more than 24 hours old and a YouTube tab is open, with a lease so several tabs do not repeat the work. Trust a complete list for at most 7 days. Matching goes by channel ID, then handle, then name, with handles normalized by YTDB.normalizeHandle, which already exists in extension/src/core/card-reader.js. Test fixtures are loaded with test/fixtures/load.js.
5. Options page: number of channels, source, date, last error, a manual refresh button, instructions for the scroll fallback, and a small check that tells me whether a given handle or name is in the list. If there is no open YouTube tab, explain that one is needed.
"Confirmed complete" is defined in section 3.6 of docs/PLAN.md. Signed-out responses, an account change midway, unrecognized responses and errors never count as complete.
The same options page is also the toolbar popup, so it must stay usable at that size. The settings module ignores storage keys other than its own. New scripts go in the manifest before src/content/main.js, and test/manifest.test.js runs all of them with a fake browser that you may need to extend.

EXCLUSIONS
No oEmbed, hide decisions, hiding or any other use of the list. Never store or display cookies, tokens, authorization values or the unhashed account identifier.

FILES EXPECTED
extension/src/core/subs-parse.js, subs-fetch.js, subs-scroll.js and subs-store.js, extension/src/content/main.js, extension/src/options/*, extension/manifest.json, test/manifest.test.js, test/subs-parse.test.js, test/subs-fetch.test.js, test/subs-scroll.test.js, test/subs-store.test.js, test/fixtures/* (with invented channels in the real structure), docs/*, CLAUDE.md.

ACCEPTANCE CRITERIA
You run:
C1. npm test and npm run lint pass, covering several pages, a failure midway, a signed-out response, an account change midway, an unrecognized response, a repeated token, and the 24-hour and 7-day limits.
C2. Tests prove that a failed or partial refresh never replaces a complete list.
C3. Tests prove that two accounts never share or overwrite data.
C4. Tests prove the matching order, including non-Latin handles.
I perform in Zen:
R1. The count in the options page equals the count on /feed/channels scrolled to the end, using a console command you give me.
R2. Five channels I choose, including the last one on that page, are found by the check in the options page.
R3. Manual refresh works, and without a YouTube tab it explains what to do.
R4. The scroll fallback produces the same count.
R5. A list made artificially old, with steps you give me, refreshes by itself when I open YouTube.

FINISHING
1. Run npm test and npm run lint, and show me the commands and their results.
2. Guide me through the manual checks one at a time: exact steps, what I should see, and what to report. Wait for my answer after each one. If one fails, find the cause, fix it, and repeat the affected checks.
3. Add an entry for Session 4 to docs/PROGRESS.md, marked as awaiting confirmation, with: what was completed, files changed, decisions and their reasons, verified findings about YouTube or Zen, deviations from the plan, test results, the result of each acceptance criterion with its evidence, known problems, and what the next session needs to know.
4. Revise docs/PLAN.md, including every remaining session prompt and the repeatable feature prompt, wherever something learned here affects them. Keep each prompt complete and usable on its own. Update CLAUDE.md if commands or conventions changed.
5. Review the full diff for credentials, cookies, tokens, account identifiers and personal data.
6. Show me the list of acceptance criteria with their status and ask for my explicit approval to commit and merge. After I approve, mark the entry as complete, commit on the branch without a Co-Authored-By trailer, then switch to main and run git merge --ff-only with the branch. Show the resulting git log. Never skip hooks.

Do not record Session 4 as complete while any acceptance criterion is unmet or unconfirmed by me. If we stop early, mark it as incomplete in docs/PROGRESS.md, record exactly where the work stopped, what is verified, what is not, and the next step to resume, and commit that on the branch without merging. Do not begin the next session.
```

### Prompt for Session 5: View filter in dry-run

```text
You are working on yt-debloat, my personal Manifest V3 WebExtension (plain JavaScript, no build step, no framework) that removes nuisances from YouTube in Zen, a Firefox-based browser. The repository is /home/rodo/repos/yt-debloat, inside WSL. Zen runs on Windows. This is Session 5 of 6, "View filter in dry-run". You have no memory of earlier sessions: everything you need is in the repository.

BEFORE DOING ANYTHING ELSE
1. Read CLAUDE.md, docs/PLAN.md, docs/PROGRESS.md and docs/NUISANCES.md in full.
2. Review the git history (git status, git branch, git log --oneline --all) and the current code.
3. Confirm that every acceptance criterion of Sessions 3 and 4 is recorded as met in docs/PROGRESS.md with evidence, that their branches are merged into main, and that npm test and npm run lint pass now.
4. Compare the documents with the code and report every mismatch to me before proceeding. If Session 4 is not complete, or a mismatch affects this work, stop and ask me how to continue.
5. An interrupted session leaves its record on its own unmerged branch, not on main. If git branch --no-merged main shows a branch, read docs/PROGRESS.md on that branch too. If it belongs to this session, switch to it and resume from the recorded point. If it belongs to other work, stop and ask me.
6. If there is nothing to resume, create, from main, the branch session-5-dry-run.

WORKING RULES
- docs/PLAN.md is the approved design, so do not run a separate planning or design workflow. Use the tdd skill for logic that can be listed as cases, and the systematic-debugging skill for any bug.
- You cannot see my signed-in YouTube session or my browser. When you need evidence from the live site or from Zen, give me exact numbered steps and tell me the exact output to paste back. Then stop and wait for it. Never guess what the site returns or how its markup looks.
- Never ask me to paste cookies, tokens, authorization headers, account identifiers, signing credentials or full page source. If I paste one by mistake, tell me and do not write it to any file.
- Do not copy code from Unhook. Do not use the official YouTube Data API. Do not add features, settings or permissions that were not requested.
- When information is missing or uncertain, videos stay visible.
- Unhook is no longer installed. If I reinstall it, ask me to disable it before any check in Zen.
- Before any check in Zen, make sure that the access to www.youtube.com is on in about:addons, yt-debloat, Permissions. If it is off, the extension runs on a page only after I click its icon, and data-ytdb-loaded is null.
- Before asking me for a manual check, automate what can be checked signed out, for example with the extension in a headless Firefox and a temporary profile, from scripts outside the repository. Leave me only what needs my signed-in session or Zen, preferably as one console command whose output has no titles, channels or video IDs. Signed-out results do not replace my checks.

GOAL
Decide correctly for every card whether it should be hidden, and show that decision on a label. Nothing is hidden in this session.
The rule: hide a video with fewer than 1,000 views only when it comes from a channel I am not subscribed to.

SCOPE
Follow section 3.7 of docs/PLAN.md.
1. extension/src/features/low-views.js: a pure function that applies the decision table in order. It returns hide only when the view count was read and is below 1,000, the subscription list is confirmed complete for the current account, the card credits a single channel, that channel is resolved by ID or handle, and it does not match any subscription by ID, handle or name. Collaborations are always kept, because one of their channels may be a subscription that the card or oEmbed does not identify. In every other case it returns keep with a reason. Livestreams, premieres and Shorts are always kept. It applies only to the home page, search results and the watch-page sidebar, not to channel pages, playlists or history. A matching name proves a subscription, but a name that does not match leaves the channel unresolved.
2. extension/src/core/channel-lookup.js: for low-view cards whose channel is still unresolved, looks up the video through YouTube's oEmbed endpoint. Session 1 found that almost every card already carries its channel ID, and that oEmbed returns a handle, never an ID, or status 401 for some videos. In Session 3, no single-channel card lacked an ID, signed in or signed out. So before writing this file, tell me that and ask whether I still want the lookup. At most 2 requests at a time, with a timeout, backoff on 429, a cache by video ID and a temporary memory of failures. When a result arrives, the card is evaluated again only if its content has not changed: the watcher passes isCurrent() to onCard for this. main.js must also start passing the pipeline a context with the subscription list. Section 3.6 lists what Session 4 left for this: readPageAccount, createSubsStore, subsFreshness and createSubsMatcher. The list arrives after the first cards and changes with each refresh, so evaluate every card again (watcher.refresh) when it changes.
3. Labels that show the parsed data, the decision and the reason.
4. extension/src/core/decision-log.js: while dry-run is on, keeps the latest 500 distinct decisions for low-view cards locally, with video ID, view text, parsed count, channel, surface, decision, reason and date. Search draws a video's duration late, so a card is first unknown and then a video: the log must keep only the final decision for each video and surface. The options page can show a report that I can copy, and can clear it.
5. Register the feature with its own toggle. Its ID is low-views, and the consistency test requires extension/src/features/low-views.js in the manifest, before src/content/main.js. It attaches itself to YTDB.implementations.
6. A permanently installed dry-run build for the proving period, using the method proven in Session 1 (section 4 of docs/PLAN.md): a higher version and ./scripts/sign.sh. I run it in my own terminal, and you never read the credentials file.

EXCLUSIONS
No code that hides cards, no setting for the threshold, no other surfaces and no other features. Turning dry-run off in this version only removes the labels, and the options page must say that hiding is not available yet.

FILES EXPECTED
extension/src/features/low-views.js and registry.js, extension/src/core/channel-lookup.js, decision-log.js and card-pipeline.js, extension/src/content/main.js, extension/src/options/*, extension/manifest.json, package.json, package-lock.json (through npm only), test/manifest.test.js, test/low-views.test.js, test/channel-lookup.test.js, test/decision-log.test.js, test/card-pipeline.test.js, docs/*, CLAUDE.md.

ACCEPTANCE CRITERIA
You run:
C1. npm test and npm run lint pass. Every row of the decision table has a test, including exactly 999 and exactly 1,000 views, and collaborations.
C2. No code path hides a card.
C3. Tests prove that lookups are limited, cached and never made for cards that do not need them.
I perform in Zen:
R1. On each of the three surfaces, 15 consecutive labels have the correct decision.
R2. A low-view video from a channel I subscribe to is kept with the reason "subscribed". If none appears, help me find one through search.
R3. Channel, playlist and history pages show no hide decision.
R4. The dry-run build is permanently installed and still works after a Zen restart.

When you finish, remind me that Session 6 requires at least 2 days of normal use in dry-run, and that I should write any wrong label in docs/NUISANCES.md.

FINISHING
1. Run npm test and npm run lint, and show me the commands and their results.
2. Guide me through the manual checks one at a time: exact steps, what I should see, and what to report. Wait for my answer after each one. If one fails, find the cause, fix it, and repeat the affected checks.
3. Add an entry for Session 5 to docs/PROGRESS.md, marked as awaiting confirmation, with: what was completed, files changed, decisions and their reasons, verified findings about YouTube or Zen, deviations from the plan, test results, the result of each acceptance criterion with its evidence, known problems, and what the next session needs to know.
4. Revise docs/PLAN.md, including every remaining session prompt and the repeatable feature prompt, wherever something learned here affects them. Keep each prompt complete and usable on its own. Update CLAUDE.md if commands or conventions changed.
5. Review the full diff for credentials, cookies, tokens, account identifiers and personal data.
6. Show me the list of acceptance criteria with their status and ask for my explicit approval to commit and merge. After I approve, mark the entry as complete, commit on the branch without a Co-Authored-By trailer, then switch to main and run git merge --ff-only with the branch. Show the resulting git log. Never skip hooks.

Do not record Session 5 as complete while any acceptance criterion is unmet or unconfirmed by me. If we stop early, mark it as incomplete in docs/PROGRESS.md, record exactly where the work stopped, what is verified, what is not, and the next step to resume, and commit that on the branch without merging. Do not begin the next session.
```

### Prompt for Session 6: Enable hiding

```text
You are working on yt-debloat, my personal Manifest V3 WebExtension (plain JavaScript, no build step, no framework) that removes nuisances from YouTube in Zen, a Firefox-based browser. The repository is /home/rodo/repos/yt-debloat, inside WSL. Zen runs on Windows. This is Session 6 of 6, "Enable hiding". You have no memory of earlier sessions: everything you need is in the repository.

BEFORE DOING ANYTHING ELSE
1. Read CLAUDE.md, docs/PLAN.md, docs/PROGRESS.md and docs/NUISANCES.md in full.
2. Review the git history (git status, git branch, git log --oneline --all) and the current code.
3. Confirm that every Session 5 acceptance criterion is recorded as met in docs/PROGRESS.md with evidence, that its branch is merged into main, and that npm test and npm run lint pass now. Then ask me whether the decision report in the options page has the dry-run sample: at least 30 distinct would-hide videos, some from each of home, search and the watch sidebar, collected with several searches on topics I really watch. No minimum time is needed. If it falls short, tell me what is missing and stop, unless I explicitly accept a smaller sample.
4. Compare the documents with the code and report every mismatch to me before proceeding. If Session 5 is not complete, or a mismatch affects this work, stop and ask me how to continue.
5. An interrupted session leaves its record on its own unmerged branch, not on main. If git branch --no-merged main shows a branch, read docs/PROGRESS.md on that branch too. If it belongs to this session, switch to it and resume from the recorded point. If it belongs to other work, stop and ask me.
6. If there is nothing to resume, create, from main, the branch session-6-hiding.

WORKING RULES
- docs/PLAN.md is the approved design, so do not run a separate planning or design workflow. Use the tdd skill for logic that can be listed as cases, and the systematic-debugging skill for any bug.
- You cannot see my signed-in YouTube session or my browser. When you need evidence from the live site or from Zen, give me exact numbered steps and tell me the exact output to paste back. Then stop and wait for it. Never guess what the site returns or how its markup looks.
- Never ask me to paste cookies, tokens, authorization headers, account identifiers, signing credentials or full page source. If I paste one by mistake, tell me and do not write it to any file.
- Do not copy code from Unhook. Do not use the official YouTube Data API. Do not add features, settings or permissions that were not requested.
- When information is missing or uncertain, videos stay visible.
- Unhook is no longer installed. If I reinstall it, ask me to disable it before any check in Zen.
- Before any check in Zen, make sure that the access to www.youtube.com is on in about:addons, yt-debloat, Permissions. If it is off, the extension runs on a page only after I click its icon, and data-ytdb-loaded is null.
- Before asking me for a manual check, automate what can be checked signed out, for example with the extension in a headless Firefox and a temporary profile, from scripts outside the repository. Leave me only what needs my signed-in session or Zen, preferably as one console command whose output has no titles, channels or video IDs. Signed-out results do not replace my checks.

GOAL
Prove that the dry-run decisions are right, and only then hide the videos it marks: those with fewer than 1,000 views from channels I am not subscribed to.

SCOPE, IN THIS ORDER
1. Ask me to open the options page, click Copy report, and paste the decision report here, along with any wrong labels I noted in docs/NUISANCES.md. Do not save the report in the repository, because it reflects my activity.
2. Review it with me. Point out suspicious entries, and have me check would-hide videos: real view count, channel, and whether I am subscribed. The sample must cover at least 30 distinct would-hide videos, some from each of the three surfaces, or all of them if I accepted a smaller sample. Count the videos and surfaces with a command, not by eye. The report starts with its period, the number of distinct would-hide videos and a count for each reason, and has a link to each video. If it has many entries with the reason channel-unresolved, tell me, and ask whether I want the oEmbed lookup that Session 5 left out (section 3.7 of docs/PLAN.md).
3. For each error, find the cause and write a failing regression test before fixing it. If a fix changes a decision, check the affected cases again in dry-run. Do not continue while any wrong hide is unexplained.
4. Ask for my explicit approval to enable hiding, and wait for it.
5. Add the hide action to extension/src/core/card-pipeline.js, with an attribute on the outer card element and a static rule in extension/src/core/core.css. It applies only when dry-run is off and the decision is hide. When a card's content changes, remove the attribute at once and evaluate again. Turning the feature off or dry-run on must restore every card without reloading. In search, a card is recognized as a video only when YouTube draws its duration, as the thumbnail nears the screen, so it would be hidden at that moment. Session 5 left a test in test/consistency.test.js that forbids any hiding in core.css and any style change by the scripts: replace it with one that allows only this rule. test/manifest.test.js also checks that nothing but the labels changes. Check whether results visibly jump while scrolling. If they do, show me the evidence and ask before changing how a video is recognized.
6. Keep dry-run on by default, so that I turn it off myself. Update the texts that say that hiding is not available yet: the dry-run switch in extension/src/options/options.js, and the description of low-views in extension/src/features/registry.js, which says that it marks videos.
7. Release version 1.0.0 with the permanent installation method proven in Session 1 (section 4 of docs/PLAN.md): the new version and ./scripts/sign.sh. I run it in my own terminal, and you never read the credentials file.
8. Check that the repeatable feature prompt in docs/PLAN.md matches the final code, following it as if you had no other context.

EXCLUSIONS
No new features, new surfaces, setting for the threshold or changes to the subscription method, except to fix errors found in the review.

FILES EXPECTED
extension/src/core/card-pipeline.js and core.css, extension/src/features/registry.js, extension/src/options/*, extension/manifest.json, package.json, package-lock.json (through npm only), test/card-pipeline.test.js, test/consistency.test.js, test/manifest.test.js, other source and test files only for errors found in the review, docs/*, CLAUDE.md.

ACCEPTANCE CRITERIA
You run:
C1. The dry-run report has at least 30 distinct would-hide videos, some from each of the three surfaces and from several searches, with no wrong hide. If the sample fell short, all of its videos were checked and I explicitly accepted it.
C2. Every error found has a regression test, and the affected cases were checked again in dry-run.
C3. npm test and npm run lint pass, including tests that hidden cards reappear when their content changes, the feature is turned off, or dry-run is turned on.
I perform in Zen:
R1. With dry-run on, I choose 5 videos marked to hide. When I turn it off, they disappear.
R2. Turning dry-run on, or the feature off, brings them back without reloading.
R3. No livestream, premiere, collaboration or video from a subscribed channel is missing, and scrolling keeps loading content without broken gaps.
R4. Version 1.0.0 is permanently installed and works after a Zen restart.

FINISHING
1. Run npm test and npm run lint, and show me the commands and their results.
2. Guide me through the manual checks one at a time: exact steps, what I should see, and what to report. Wait for my answer after each one. If one fails, find the cause, fix it, and repeat the affected checks.
3. Add an entry for Session 6 to docs/PROGRESS.md, marked as awaiting confirmation, with: what was completed, files changed, decisions and their reasons, verified findings about YouTube or Zen, deviations from the plan, test results, the result of each acceptance criterion with its evidence, known problems, and what the next session needs to know.
4. Revise docs/PLAN.md, including every remaining session prompt and the repeatable feature prompt, wherever something learned here affects them. Keep each prompt complete and usable on its own. Update CLAUDE.md if commands or conventions changed.
5. Review the full diff for credentials, cookies, tokens, account identifiers and personal data.
6. Show me the list of acceptance criteria with their status and ask for my explicit approval to commit and merge. After I approve, mark the entry as complete, commit on the branch without a Co-Authored-By trailer, then switch to main and run git merge --ff-only with the branch. Show the resulting git log. Never skip hooks.

Do not record Session 6 as complete while any acceptance criterion is unmet or unconfirmed by me. If we stop early, mark it as incomplete in docs/PROGRESS.md, record exactly where the work stopped, what is verified, what is not, and the next step to resume, and commit that on the branch without merging. Do not begin the next session.
```

### Prompt for the repeatable feature session

Replace the marked block with the feature before pasting.

```text
You are working on yt-debloat, my personal Manifest V3 WebExtension (plain JavaScript, no build step, no framework) that removes nuisances from YouTube in Zen, a Firefox-based browser. The repository is /home/rodo/repos/yt-debloat, inside WSL. Zen runs on Windows. This is a repeatable feature session. You have no memory of earlier sessions: everything you need is in the repository.

BEFORE DOING ANYTHING ELSE
1. Read CLAUDE.md, docs/PLAN.md, docs/PROGRESS.md and docs/NUISANCES.md in full.
2. Review the git history (git status, git branch, git log --oneline --all) and the current code.
3. Confirm that the most recent session in docs/PROGRESS.md is recorded as complete with all its acceptance criteria met, that its branch is merged into main, and that npm test and npm run lint pass now.
4. Compare the documents with the code and report every mismatch to me before proceeding. If the previous session is not complete, or a mismatch affects this work, stop and ask me how to continue.
5. An interrupted session leaves its record on its own unmerged branch, not on main. If git branch --no-merged main shows a branch, read docs/PROGRESS.md on that branch too. If it belongs to this same feature, switch to it and resume from the recorded point. If it belongs to other work, stop and ask me.
6. If there is nothing to resume, create, from main, the branch feature-<short-name>.

WORKING RULES
- docs/PLAN.md is the approved design, so do not run a separate planning or design workflow. Use the tdd skill for logic that can be listed as cases, and the systematic-debugging skill for any bug.
- You cannot see my signed-in YouTube session or my browser. When you need evidence from the live site or from Zen, give me exact numbered steps and tell me the exact output to paste back. Then stop and wait for it. Never guess what the site returns or how its markup looks.
- Never ask me to paste cookies, tokens, authorization headers, account identifiers, signing credentials or full page source. If I paste one by mistake, tell me and do not write it to any file.
- Do not copy code from Unhook. Do not use the official YouTube Data API. Do not add features, settings or permissions that were not requested.
- When information is missing or uncertain, videos stay visible.
- Unhook is no longer installed. If I reinstall it, ask me to disable it before any check in Zen.
- Before any check in Zen, make sure that the access to www.youtube.com is on in about:addons, yt-debloat, Permissions. If it is off, the extension runs on a page only after I click its icon, and data-ytdb-loaded is null.
- Before asking me for a manual check, automate what can be checked signed out, for example with the extension in a headless Firefox, muted, and a temporary profile, from scripts outside the repository. Leave me only what needs my signed-in session or Zen, preferably as one console command whose output has no titles, channels or video IDs. Signed-out results do not replace my checks.

THE FEATURE I WANT
>>> DESCRIBE THE FEATURE HERE, REPLACING THESE LINES <<<
Page or pages:
What bothers me:
What I want to happen instead:
Entry in docs/NUISANCES.md, if any:
>>> END OF THE DESCRIPTION <<<

If the description above is empty or still contains the placeholder text, ask me for it and stop.

GOAL
Add exactly this one feature, isolated from the others and with its own toggle.

SCOPE
1. Restate the behavior in one or two sentences, including where it must not apply. Ask me only what would change the implementation.
2. Choose the simplest type from section 3.3 of docs/PLAN.md and tell me why:
   - CSS-only: one registry entry and one rule in features.css. Limit it to a page with YouTube's own page container, not with data-ytdb-page, which changes up to a second before the screen does.
   - Card filter: a registry entry, one file in extension/src/features/ and one manifest line. It receives a normalized card and a context with matchSubscription, and returns hide or keep with a reason. The core does the rest: its label line in dry-run, and hiding the card when dry-run is off. Add no CSS for it. The decision log covers only low-views.
   - Behavior: a registry entry, one file in extension/src/features/ and one manifest line. It runs on page navigation and returns a cleanup function if needed.
   Session 6 must be complete for any of them. If it is not, stop and tell me.
3. If it needs markup that is not already verified in the repository, get it from me: give me an exact console command that prints a small, sanitized piece of the page, and wait for the output.
4. Agree the acceptance criteria with me before coding. At minimum: it works on the requested pages, it does not affect others, it survives navigation without a page reload, what it hides does not appear while leaving the page (for example, when submitting a search), its toggle takes effect without reloading, and a CSS-only feature causes no flash.
5. Implement it, with automated tests for any logic. For a card filter, have me check its labels in dry-run on every affected page before it hides anything. Dry-run is one switch for all filters, and I normally have it off, so a new filter that is on by default would hide cards as soon as it is installed: ask me to turn dry-run on before I install the version that has it, and to turn it off only after the labels are proven right.
6. If the feature needs a change in the core, explain why and get my approval first. Only card-reader.js may know video card markup, except that rules in features.css may target Shorts cards and Mix cards (section 3.3 of docs/PLAN.md). A new field needed by a card filter is added in card-reader.js.
7. Mark the entry in docs/NUISANCES.md as done, or add it if it was missing.
8. Increase the version and guide me through a new permanent install with the method in section 4 of docs/PLAN.md: ./scripts/sign.sh, which I run in my own terminal, and the .xpi installed from about:addons, over the current version. Do not have me load a temporary copy in Zen: removing it probably deletes my settings and the subscription list. You never read the credentials file.

EXCLUSIONS
No other features, extra settings, new permissions or unrelated refactoring. If you notice another nuisance or improvement, mention it at the end without implementing it.

FILES EXPECTED
extension/src/features/registry.js, and either extension/src/features/features.css or a new file in extension/src/features/, extension/manifest.json, package.json, package-lock.json (through npm only), a test when there is logic or a CSS rule (models: test/hide-shorts.test.js for CSS, test/low-views.test.js for a card filter, test/behaviors.test.js for a behavior), docs/PROGRESS.md, docs/NUISANCES.md, and docs/PLAN.md only if something learned affects it.

ACCEPTANCE CRITERIA
You run:
C1. npm test and npm run lint pass, including the consistency test.
C2. The diff contains only this feature.
I perform in Zen:
R1. The criteria we agreed in step 4 are met.
R2. The features that already existed on the affected pages still work.
R3. The new version is permanently installed.

FINISHING
1. Run npm test and npm run lint, and show me the commands and their results.
2. Guide me through the manual checks one at a time: exact steps, what I should see, and what to report. Wait for my answer after each one. If one fails, find the cause, fix it, and repeat the affected checks.
3. Add an entry for the feature session to docs/PROGRESS.md, marked as awaiting confirmation, with: what was completed, files changed, decisions and their reasons, verified findings about YouTube or Zen, deviations from the plan, test results, the result of each acceptance criterion with its evidence, known problems, and what the next session needs to know.
4. Revise docs/PLAN.md, including any remaining session prompt and the repeatable feature prompt, wherever something learned here affects them. Keep each prompt complete and usable on its own. Update CLAUDE.md if commands or conventions changed.
5. Review the full diff for credentials, cookies, tokens, account identifiers and personal data.
6. Show me the list of acceptance criteria with their status and ask for my explicit approval to commit and merge. After I approve, mark the entry as complete, commit on the branch without a Co-Authored-By trailer, then switch to main and run git merge --ff-only with the branch. Show the resulting git log. Never skip hooks.

Do not record the feature session as complete while any acceptance criterion is unmet or unconfirmed by me. If we stop early, mark it as incomplete in docs/PROGRESS.md, record exactly where the work stopped, what is verified, what is not, and the next step to resume, and commit that on the branch without merging. Do not begin another feature.
```
