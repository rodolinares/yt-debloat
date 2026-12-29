# yt-debloat

Personal browser extension that removes nuisances from YouTube in Zen (Firefox-based, on Windows). It grows one feature at a time, from real annoyances logged by the user.

**Before doing anything else, read `docs/PLAN.md` and `docs/PROGRESS.md`.** The plan holds the design and the session prompts. The progress file holds what is actually done and verified. Report any mismatch between them and the code before proceeding.

## Fixed decisions

- Manifest V3 WebExtension in plain JavaScript. No build step, no framework, nothing from npm in the shipped extension.
- Never copy code from Unhook (All Rights Reserved). Never use the official YouTube Data API.
- Three feature types: `css`, `card-filter`, `behavior`. Each has a registry entry and its own toggle. The options page is generated from the registry.
- Only `extension/src/core/card-reader.js` may know YouTube's video card markup. One approved exception: rules in `features.css` may target Shorts and Mix cards (section 3.3 of `docs/PLAN.md`).
- Cards are re-evaluated when their content changes, never permanently marked as processed.
- When data is missing or uncertain, the video stays visible. Livestreams and premieres always stay visible.
- Dry-run must be proven correct before any card filter hides anything. It is one switch for all filters: turn it on before installing a new filter.
- Do not invent features, settings or permissions. Ideas go to the user, not into the code.

## Conventions

- Extension code in `extension/`, throwaway diagnostics in `probe/`, tests in `test/`.
- Content scripts see page objects through Firefox's wrappers. Iterators such as `URLSearchParams.keys()` cannot be looped over there, although they work in Node and jsdom. Spread what `crypto.subtle` returns before slicing it.
- Card fixtures are in `test/fixtures/`, with invented IDs, channels and titles, and are opened in jsdom with `test/fixtures/load.js`. Verified markup is in section 2.1 of `docs/PLAN.md`.
- Classic scripts that attach to `globalThis.YTDB`, loaded in manifest order. Page attributes use the prefix `data-ytdb-`.
- `data-ytdb-page` follows the URL, which changes up to a second before YouTube replaces the page. Limit CSS rules with YouTube's page container instead.
- Only `card-pipeline.js` hides cards, with `data-ytdb-hidden` and one rule in `core.css`, and only while dry-run is off.
- Card filters get `{ matchSubscription }` as context, `null` without a trusted list. Sections 3.3 and 3.7 of `docs/PLAN.md`.
- One branch per session, fast-forwarded into `main` after the user confirms the acceptance criteria. No `Co-Authored-By` trailers.
- `docs/PLAN.md` is the approved design: follow the session prompt instead of starting another planning workflow. Use `/tdd` for logic and `/systematic-debugging` for bugs.

## Evidence and privacy

- Claude cannot see the user's signed-in YouTube or Zen. Give exact steps, say exactly what to paste back, and wait. Never guess.
- Never request, store or print cookies, tokens, account identifiers or signing credentials. Credentials live in `~/.config/yt-debloat/amo.env`; do not read that file. The user runs signing in their own terminal.
- Unhook is no longer installed. If it returns, it must be disabled during checks in Zen.
- If the extension does not run in Zen (`data-ytdb-loaded` is `null`), first check its access to www.youtube.com in `about:addons`, **Permissions**.
- Start headless browsers muted: the user hears them.
- Automate what can be checked signed out before asking the user, and leave them only what needs their session or Zen. Signed-out results do not replace their checks.

## Commands

- `npm test`: automated tests
- `node --test test/<name>.test.js`: one test file
- `npm run lint`: `web-ext lint`
- `npm run package`: builds the unsigned package in `dist/`
- `./scripts/sign.sh`: signs through addons.mozilla.org (unlisted) into `web-ext-artifacts/`. Only the user runs it. Increase the version first: `npm version <x.y.z> --no-git-tag-version`, and the same one in `extension/manifest.json`
- Load in Zen: `about:debugging#/runtime/this-firefox`, **Load Temporary Add-on**, `\\wsl.localhost\Ubuntu\home\rodo\repos\yt-debloat\extension\manifest.json`. After a change: **Reload** on its card, then F5 on YouTube. Avoid it in the everyday profile: removing a temporary copy probably deletes the settings, the subscription list and the decision report. Install signed versions over the current one
- Console with the extension's storage: the options page opened in a tab, `moz-extension://<Internal UUID>/src/options/options.html`. **Inspect** has no `browser`
- Running version, in the console of a YouTube tab: `document.documentElement.getAttribute('data-ytdb-loaded')`
