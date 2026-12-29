# Progress

Cumulative record of the project. Newest entry last. Never rewrite an earlier entry; correct it in a later one.

While a session is interrupted, its entry exists only on its unmerged branch. Check `git branch --no-merged main`.

A session is **complete** only when all its acceptance criteria are met and confirmed. Otherwise it is **incomplete**, and its entry says exactly where the work stopped and how to resume.

| Session | Status |
|---|---|
| 0. Planning | Complete |
| 1. Test the assumptions | Complete |
| 2. Core and first feature | Complete |
| 3. Card reading | Complete |
| 4. Subscriptions | Complete |
| 5. View filter in dry-run | Complete |
| 6. Enable hiding | Complete |
| Feature: hide-shorts | Complete |
| Feature: hide-mixes | Merged, one check open (low-view filter in Zen) |

## Entry template

```markdown
## Session N: title (date) - complete | incomplete
**Completed:**
**Files changed:**
**Decisions and reasons:**
**Verified findings (YouTube, Zen):**
**Deviations from the plan:**
**Test results:** commands and output summary
**Acceptance criteria:** each one, met or not, with evidence
**Known problems:**
**For the next session:**
**If incomplete, stopped at / resume by:**
```

## Session 0: Planning (2026-12-28) - complete

**Completed:** environment inspection, questions, plan with prompts, handoff documents. No extension code.

**Files changed:** `CLAUDE.md`, `docs/PLAN.md`, `docs/PROGRESS.md`, `docs/NUISANCES.md`.

**Decisions and reasons:**
- Six sessions after this one. Reasons in section 5 of the plan.
- The user wants the Shorts section on the home page hidden. It is the first CSS-only feature. The view filter ignores Shorts.
- One local branch per session, merged into `main` by fast-forward. The user asked for a recommendation; this keeps `main` working without the overhead of pull requests.
- A subscription list is trusted for 7 days if refreshing fails. Otherwise an old list could hide a newly subscribed channel indefinitely.
- A channel name can prove a subscription but not disprove it, because names are not unique.

**Verified findings:**
- Zen 1.28b, Gecko 162.0.2, in `C:\Program Files\Zen Browser`. Its files contain `MOZ_REQUIRE_SIGNING: false`, and `xpinstall.signatures.required` defaults to `true`. An unsigned install was not tried.
- Windows can access the project at `\\wsl.localhost\Ubuntu\home\rodo\repos\yt-debloat`. Loading an extension from there was not tried.
- WSL has Node 24.22.1, npm 11.19.1, git 2.53.0 and zip. `web-ext` is not installed; the current version is 10.10.0.
- oEmbed, requested from WSL without a session: 21 of 21 public videos returned a name and a handle URL, never a channel ID. An invalid video ID returned 400. Low-view videos were not tested.
- Signed-out search data contains the channel ID, the handle and the full view count for 19 of 19 videos. Short counts are rounded down (2,599,961 becomes 2.5M). This is page data, not the visible markup.
- Signed out, `DATASYNC_ID` still has a value, so `LOGGED_IN` must be checked as well.

**Deviations from the plan:** none.

**Test results:** there is no code to test. The documents were checked for coverage, dependency order and prompt completeness.

**Acceptance criteria:** documents written and checked: met. User approval of the plan, including the git flow, the Shorts interpretation, the variant B header and the 7-day limit: given on 2026-12-28. Committed as the first commit on `main`.

**Known problems:** the four assumptions in section 2 of the plan are still unverified for a signed-in session.

**For the next session:** run the Session 1 prompt from section 8 of the plan. Disable Unhook before the probes.

## Session 1: Test the assumptions (2026-12-28) - complete

**Completed:** repository setup, minimal extension with manifest tests, probe extension, signing script, a signed install, sanitized fixtures, and a verdict for each assumption. Details and verified markup are in sections 2 and 2.1 of the plan.

**Files changed:** `.gitignore`, `package.json`, `package-lock.json`, `extension/manifest.json`, `extension/src/content/main.js`, `probe/*`, `scripts/sign.sh`, `test/manifest.test.js`, `test/fixtures/*`, `docs/PLAN.md`, `docs/PROGRESS.md`, `CLAUDE.md`.

**Decisions and reasons:**
- Session 4 uses variant B for continuation requests, because cookies alone return a signed-out response.
- New rule in the view filter: cards that credit several channels always stay visible. The card or oEmbed may identify only one of them, and another may be a subscription.
- The channel comes first from the card's own data, because sidebar cards have no channel link. oEmbed becomes a fallback, and Session 5 asks whether it is still needed.
- `data-ytdb-loaded` holds the running version, so a reload or an update can be confirmed from the page.
- Minimum version 142, which supports the data collection declaration. The user's Zen is on 162.
- No Windows mirror, because loading and reloading from WSL work.

**Verified findings (YouTube, Zen):**
- A1: cookies alone failed twice (status 200, signed out, 0 channels). Variant B returned 99 + 28 = 127 channels, all with ID, handle and name. The real page, scrolled to the end, also has 127. `DATASYNC_ID` was the same after a reload.
- A2: card elements, view counts, channels, livestreams, mixes, collaborations and the home Shorts section are recorded for the three surfaces.
- A3: oEmbed resolved 27 of 28 low-view videos to a handle, equal to the card's channel link in all 27. One returned 401.
- A4: Zen loads and reloads from `\\wsl.localhost`, grants access to youtube.com, and accepts the signed package.
- Zen lists access to youtube.com as optional, so it can be switched off in `about:addons`.

**Deviations from the plan:**
- The probe was also run signed out in a headless Firefox 162, in a temporary folder outside the repository, to find errors before asking the user. The fixtures of the low-view search card and the sidebar livestream come from there.
- The oEmbed probe lost its minimum of 20 videos per page, because no search gave that many. Two searches were added up.
- The probe has no automated test in the repository. It is throwaway, and its one bug (an iterator that Firefox does not allow in content scripts) cannot be reproduced in jsdom. Its redaction was tested outside the repository with invented private data.

**Test results:** `npm test`: 6 pass, 0 fail. `npm run lint`: 0 errors, 0 warnings.

**Acceptance criteria:**
- C1. Met. See the test results.
- C2. Met. The signed package holds only `manifest.json`, `src/content/main.js` and Mozilla's signature files.
- C3. Met. The reports hold counts, structure and placeholders. Fixtures and documents were searched for real identifiers and credentials, and none were found.
- C4. Met. A1 failed with variant B as its alternative; A2, except premieres, A3 and A4 are confirmed.
- C5. Met. `test/fixtures/cards-home.html`, `cards-search.html`, `cards-watch.html`. The Shorts selector is in section 2.1 of the plan.
- R1. Met. Loaded as 0.1.0 and reloaded as 0.1.1 from WSL, without errors.
- R2. Met. 127 channels in the probe and 127 on the real page.
- R3. Met. The card probe ran on the three surfaces, and oEmbed on 28 low-view videos.
- R4. Met. After a Zen restart the signed version is enabled, has access to youtube.com and reports 0.1.1, with no temporary extension loaded.

The user confirmed the criteria and approved the plan changes, the commit and the merge on 2026-12-28.

**Known problems:**
- No premiere or upcoming video was found, so its markup is unverified. Until then it must read as `unknown` and stay visible.
- It is not known which of the three variant B headers are necessary.
- `npm audit` reports 13 vulnerabilities in the dependencies of `web-ext`, a development tool. None ship in the extension.

**For the next session:** the Shorts selector and the installation method are in sections 2.1 and 4 of the plan. The permanent copy has the same ID as a temporary one, so check the running version with `data-ytdb-loaded`.

## Session 2: Core and first feature (2026-12-28) - complete

**Completed:** registry, settings, page detection, CSS flags with mirror, behavior runner, the generated options page (also the toolbar popup), and `hide-home-shorts`. Version 0.2.1 is signed and permanently installed.

**Files changed:** `extension/manifest.json`, `extension/src/core/{registry,settings,page,css-flags,behaviors}.js`, `extension/src/features/{registry.js,features.css}`, `extension/src/content/main.js`, `extension/src/options/*`, `test/{registry,settings,page,css-flags,behaviors,consistency,manifest}.test.js`, `package.json`, `package-lock.json`, `docs/*`, `CLAUDE.md`.

**Decisions and reasons:**
- A missing or damaged mirror uses the registry defaults, so there is no flash on the first run. The user approved it. If the feature is off and YouTube's site data is cleared, the section is hidden for a moment until the settings are read.
- Only the user's own choices are stored. Unknown IDs are ignored when reading but kept when saving.
- `dryRun` is stored, as section 3.4 of the plan says, but has no switch until Session 3. The user approved it.
- Behaviors start when YouTube finishes a navigation, once per URL. `data-ytdb-page` changes earlier, with the URL.
- Page-limited CSS uses YouTube's page container instead of `data-ytdb-page`. See the bug below.

**Verified findings (YouTube, Zen):**
- The user's home page had 2 Shorts sections, both matched by the selector. It had no other `ytd-rich-section-renderer` at that time.
- The URL has already changed when `yt-navigate-start` fires, but YouTube keeps the old page visible until about `yt-navigate-finish`: 0.9 s from home to search, measured signed out in headless Firefox 151.
- In Zen, a temporary copy takes over from the permanent one with the same ID.

**Bug found in R3 and fixed:** in 0.2.0, the Shorts section appeared on home for a moment after a search was submitted. The rule required `data-ytdb-page="home"`, which had already changed to `search`. In headless Firefox, an invented Shorts section was visible in 28 frames before the fix and in 0 after it. `test/consistency.test.js` has the regression test.

**Deviations from the plan:**
- The rule does not use `data-ytdb-page`, for the reason above. Section 3.3 of the plan is corrected.
- `test/manifest.test.js`, `package.json` and `package-lock.json` also changed: the first tested the one-line `main.js`, and the others hold the version.
- Tests were written before the code one module at a time, not one case at a time.
- The extension was also run signed out in a headless Firefox 151 with a temporary profile, from scripts outside the repository.

**Test results:** `npm test`: 44 pass, 0 fail. `npm run lint`: 0 errors, 0 warnings.

**Acceptance criteria:**
- C1. Met. See the test results.
- C2. Met. One entry in `features/registry.js` and one rule in `features.css`. The consistency test requires exactly one rule.
- C3. Met. A test checks that no feature ID, name or description is in the options files.
- R1. Met with 0.2.0. Console: 2 Shorts sections, 2 hidden. No flash in 5 reloads.
- R2. Met with 0.2.0. Shorts appeared and disappeared in the open tab without a reload. The popup and the options page look right.
- R3. Met with 0.2.1, after the fix. The page was never reloaded, 2 of 2 sections were hidden after returning, and Shorts did not appear while leaving home. Search and channel pages still show Shorts. The Shorts player was checked with 0.2.0 only.
- R4. Met with the signed 0.2.1. The user turned the feature off and confirmed that it stayed off after a reload and a Zen restart, and that turning it on again also survived a reload.

The user confirmed the criteria and approved the commit and the merge on 2026-12-28.

**Known problems:**
- A new CSS feature is not in an existing mirror, so it may flash once, on the first page load after an update.
- Home sections that are not Shorts were checked only with invented markup, because the user's home page had none.

**For the next session:** the settings, page and script order details are in sections 3.3 to 3.5 of the plan and in the Session 3 prompt. Unhook is still needed off during checks.

## Session 3: Card reading (2026-12-28) - complete

**Completed:** view-count parser, card reader, card watcher, card pipeline without filters, dry-run labels with the parsed data, and the dry-run switch. Version 0.3.0, not signed. Nothing hides cards.

**Files changed:** `extension/manifest.json`, `extension/src/core/{view-count,card-reader,card-watcher,card-pipeline,settings}.js`, `extension/src/core/core.css`, `extension/src/content/main.js`, `extension/src/options/*`, `test/{view-count,card-reader,card-watcher,card-pipeline,settings,manifest,consistency}.test.js`, `test/fixtures/load.js`, `package.json`, `package-lock.json`, `docs/PLAN.md`, `docs/PROGRESS.md`, `CLAUDE.md`.

**Decisions and reasons:**
- A card is a `video` only if it shows a duration, because the markup of premieres is unknown.
- A lockup count is accepted only if the visible and the spoken forms agree.
- The channel is searched by value in the card's own data, because the path of the video ID was never recorded. If the data and the link disagree, the channel is unknown.
- Shorts, mixes and playlists have no count or channel, because no filter uses them.
- `npm test` runs only `test/*.test.js`, so the fixture loader is not run as a test.

**Verified findings (YouTube, Zen):**
- Search draws the duration when the thumbnail nears the screen. Until then the card reads as `unknown`. Signed out, all 77 such cards in four searches became `video`.
- No single-channel card lacked a channel ID, signed in or signed out.
- Moving from one video to another did not reuse sidebar elements in the signed-out run. Reuse is proven only by the automated tests.
- Reading cost, signed out: 709 reads in about 292 ms over a search, scrolling and a video page. The slowest batch took 9 ms.

**Deviations from the plan:**
- Section 5 did not list `settings.js`, `settings.test.js`, `manifest.test.js` and `consistency.test.js`. It is corrected.
- Tests were written before the code one module at a time, not one case at a time.
- At the user's request, the comparison of labels with cards was automated. A console script compared every visible card with its label while the user browsed in Zen, instead of the user comparing 15 by eye. The same checks ran signed out in a headless Firefox 151, from scripts outside the repository.

**Test results:** `npm test`: 101 pass, 0 fail. `npm run lint`: 0 errors, 0 warnings.

**Acceptance criteria:**
- C1. Met. See the test results.
- C2. Met. `test/card-watcher.test.js`.
- C3. Met. `test/consistency.test.js`.
- R1. Met. Zen, signed in, 0.3.0: 0 wrong counts, kinds or channels in 79 videos on home, 53 in search and 40 in the sidebar. Unknown: 12 cards in search had no recognized duration at some point, explained by the late drawing. A second search in Zen, looking only at cards already reached, had 0 unknown.
- R2. Met, with premieres accepted as unverified. Livestream: met, 1 in Zen and 20 of 20 signed out. Video of a channel that is live: met, 3 in Zen and 22 signed out. Premiere: unverified, none found in Zen or in 30 signed-out searches. The user accepted this.
- R3. Met. The user confirmed that the recorded browsing in Zen, with 0 problems, included scrolling, topic chips and moving between videos. Signed out: also 0 problems.
- R4. Met. The user confirmed in Zen that every label disappears and every video stays. Signed out: labels went 55, 0, 55, and no card was hidden.

The user confirmed the criteria and approved the commit and the merge on 2026-12-28.

**Known problems:**
- Premieres and upcoming videos are unverified.
- In search, Session 6 would hide a card only when its duration is drawn, so results may jump while scrolling. It is in the Session 6 prompt.

**For the next session:** use `YTDB.normalizeHandle` for subscriptions. The interfaces of the reader, watcher and pipeline are in section 3.5 of the plan.

## Session 4: Subscriptions (2026-12-28) - complete

**Completed:** the subscription list, read by request or by scrolling, stored per account, refreshed daily or by hand, with its state and a check in the options page. Version 0.4.0, not signed. Nothing uses the list yet.

**Files changed:** `extension/manifest.json`, `extension/src/core/{subs-parse,subs-fetch,subs-scroll,subs-store}.js`, `extension/src/core/core.css`, `extension/src/content/main.js`, `extension/src/options/{options.html,options.css,subscriptions.js}`, `test/{subs-parse,subs-fetch,subs-scroll,subs-store,manifest,consistency}.test.js`, `test/fixtures/load.js`, `package.json`, `package-lock.json`, `docs/PLAN.md`, `docs/PROGRESS.md`, `CLAUDE.md`.

**Decisions and reasons:**
- The markup test allows `ytd-channel-renderer` and `ytd-continuation-item-renderer`, only in `subs-scroll.js`. The user approved it, and version 0.4.0 as well.
- A failed first attempt stores only `lastAttempt`, so it can never count as a list.
- After a failure, automatic attempts wait one hour, so that each navigation does not repeat it.
- Any item that is not a channel in YouTube's list makes the response unrecognized, because channels in a new form would otherwise be missed silently.
- Redirects are not followed, so the authorization header cannot reach another site.
- The scroll fallback works on every visit to `/feed/channels`, with a box that shows the progress. The end must last about 2.5 seconds without new channels.
- Without a YouTube tab, the options page shows a stored list only if there is exactly one.

**Verified findings (YouTube, Zen):**
- Signed in, in Zen: the requests and the scrolling both give 127 channels.
- Signed out, `/feed/channels` redirects to accounts.google.com.
- The options page can find YouTube tabs and message them without the `tabs` permission.
- Zen had the extension's access to youtube.com switched off, so it ran only after a click on its icon. Reproduced in headless Firefox by removing that access. The reason is unknown. Reloading the temporary copy kept the switch on.
- The console of **Inspect** in `about:debugging` has no `browser`. The options page opened in a tab does.

**Bugs found and fixed, each with a regression test:**
- In a real Firefox, the account key failed with "Permission denied to access property constructor", because `slice` was used on what `crypto.subtle` returns. Node does not show it.
- Without access to youtube.com, the options page asked for a YouTube tab that was already open. Now it explains the access.

**Deviations from the plan:**
- `core.css`, `options/subscriptions.js`, `package.json`, `package-lock.json` and `test/consistency.test.js` were not in the file list. Section 5 is corrected.
- Tests were written before the code one module at a time, not one case at a time. To check them, 20 rules were broken one by one in a copy. The tests caught 19, and a new test catches the other.
- The extension also ran in a headless Firefox 151, from scripts outside the repository: signed out on the real site, and with YouTube's answers replaced by invented ones to simulate a session.

**Test results:** `npm test`: 172 pass, 0 fail. `npm run lint`: 0 errors, 0 warnings.

**Acceptance criteria:**
- C1. Met. See the test results.
- C2. Met. `test/subs-store.test.js`.
- C3. Met. `test/subs-store.test.js`.
- C4. Met. `test/subs-store.test.js`.
- R1. Met. 127 channels by request in the options page, and 127 on the page with nothing left to load.
- R2. Met. Five of five found, including the last one. An invented channel was not.
- R3. Met. The manual refresh changed the source and the time. Without a YouTube tab, it explained that one is needed and kept showing the list.
- R4. Met. 127 channels by scrolling, and stored.
- R5. Met. A list dated 2 days back was refreshed by itself on opening YouTube.

The user confirmed the criteria and approved the commit and the merge on 2026-12-28.

**Known problems:**
- The reason why Zen had the access switched off is unknown, so it may happen again.
- Account switching and non-Latin handles were checked only by automated tests.
- A channel subscribed to between refreshes is missing from the list for up to a day.

**For the next session:** the interfaces are in section 3.6 of the plan. The list arrives after the first cards, so the cards must be evaluated again when it changes.

## Session 5: View filter in dry-run (2026-12-28) - complete

**Completed:** the `low-views` decision, labels with the decision and its reason, the decision log with its report in the options page, and the subscription list connected to the filters. Version 0.5.0, signed and permanently installed. Nothing hides cards.

**Files changed:** `extension/manifest.json`, `extension/src/features/{low-views,registry}.js`, `extension/src/core/{decision-log,card-pipeline}.js`, `extension/src/content/main.js`, `extension/src/options/{options.html,options.css,options.js,decisions.js}`, `test/{low-views,decision-log,card-pipeline,manifest,consistency}.test.js`, `package.json`, `package-lock.json`, `docs/PLAN.md`, `docs/PROGRESS.md`, `CLAUDE.md`.

**Decisions and reasons:**
- No oEmbed lookup and no `channel-lookup.js`. The user chose it, because no single-channel card has lacked an ID. Such a card stays visible as `channel-unresolved`, and the report counts them. `needs: 'channel'` was removed from the filter contract.
- The list is used only while it is trusted and belongs to the account that the tab has at that moment, checked for each card.
- Each logged decision has its own storage key, so tabs cannot erase each other's.
- `not-regular-video` and `subscriptions-unconfirmed` are provisional in the log and never replace a final decision. The same decision seen again keeps its first date, so the report shows the real period.
- Cards outside the three surfaces are not logged, so that they do not push out useful entries.

**Verified findings (YouTube, Zen):**
- Signed in, in Zen: 1 of 213 cards on home, 2 of 47 in a search by date and 5 of 60 in the sidebar would be hidden. An ordinary search had none in 105.
- No `channel-unresolved` and no `several-channels` in those pages.
- After installing the signed build, the report was empty until a low-view video appeared. It was not a bug. The decisions of the temporary copy were not there, probably because removing it deleted its storage.

**Deviations from the plan:**
- No lookup, so C3 now means that no lookup request is made.
- `options/decisions.js`, `test/consistency.test.js` and `CLAUDE.md` were not all in the file list. Section 5 is corrected.
- Tests were written before the code one module at a time, with the user's approval of the cases. The rules were checked by breaking 16 of them in copies: the tests caught all 16.
- The extension also ran signed out in headless Firefox on the real site, from scripts outside the repository, with an invented account and list.

**Test results:** `npm test`: 204 pass, 0 fail. `npm run lint`: 0 errors, 0 warnings.

**Acceptance criteria:**
- C1. Met. `test/low-views.test.js` has every row, 999 and 1,000 views, and collaborations.
- C2. Met. `test/consistency.test.js` and `test/manifest.test.js`. In headless Firefox no card was hidden.
- C3. Met as changed. `test/manifest.test.js`.
- R1. Met. A console script compared the labels with what the cards show: 0 wrong in 213 cards on home, 105 and 47 in two searches, and 60 in the sidebar. The user subscribes to none of the channels that would be hidden on home and in search. In the sidebar this was confirmed on a later page with 1 such video, because the 5 of the first one could no longer be identified.
- R2. Met. The user confirmed that the card marked `subscribed` on home is from a subscribed channel.
- R3. Met. No hide decision in 37 cards of a channel, 192 of a playlist and 375 of the history.
- R4. Met. The signed 0.5.0 works after a Zen restart: 31 labels, none `subscriptions-unconfirmed`. After a search by date, the report listed 12 decisions, the same 12 that the page marked, and the user pasted it here.

The user confirmed the criteria and approved the commit and the merge on 2026-12-28.

**Known problems:**
- Premieres and upcoming videos are still unverified. They read as `unknown` and stay visible.
- A collaboration with few views was not seen in Zen. It is covered by automated tests.
- A label is not updated at the exact moment a list expires, but within an hour or on the next navigation.

**For the next session:** Session 6 needs at least 2 days of normal use in dry-run. Wrong labels go in `docs/NUISANCES.md`. Do not click **Clear** in the options page before Session 6.

## Plan changes after Session 5 (2026-12-28)

No code changed. The user approved each change.

- **Session 6 no longer needs 2 days of dry-run use.** This corrects "For the next session" in the Session 5 entry. It needs a sample instead: at least 30 distinct would-hide videos, some from each of home, search and the watch sidebar, collected with several searches on topics the user really watches. The reason is in section 5 of the plan.
- Rules in `features.css` may target Shorts and Mix cards (section 3.3 of the plan).
- `hide-shorts` will replace `hide-home-shorts` (section 5 of the plan, repeatable feature session).

## Feature session: hide-shorts (2026-12-29) - complete

**Completed:** `hide-shorts`, a CSS-only feature that replaces `hide-home-shorts`. It hides Shorts on home and on the video page, and the Shorts button in the full and the collapsed left menu. Version 0.6.0, signed and permanently installed.

**Files changed:** `extension/manifest.json`, `extension/src/features/{registry.js,features.css}`, `test/{hide-shorts,consistency,manifest}.test.js`, `package.json`, `package-lock.json`, `docs/*`, `CLAUDE.md`.

**Decisions and reasons:**
- The user narrowed the scope during the session to home and the "sidebar". That can mean the list beside a video or the left menu. Both were in the request, so both are covered. Shorts stay visible in search, history, subscriptions, playlists, channels and hashtags.
- CSS-only, because the markup identifies every Short without reading data. One rule with eight selectors.
- A lockup card is matched by its thumbnail link, so a link to a Short elsewhere in a card cannot hide a video.
- No temporary copy was loaded in Zen, to protect the decision report.

**Verified findings (YouTube, Zen):**
- Section 2.1 of the plan has the markup of Shorts in the left menu, the history and the channel pages.
- The user's video pages had no Shorts beside the video in two looks.
- YouTube blocks inserting HTML as text (Trusted Types), so test scripts must build elements one by one.

**Deviations from the plan:**
- Narrower scope than the entry approved after Session 5, at the user's request.
- `test/hide-shorts.test.js` is a new file. The tests were written before the rule, all together and not one case at a time.
- The extension also ran signed out in headless Firefox 151, from scripts outside the repository.

**Test results:** `npm test`: 210 pass, 0 fail. `npm run lint`: 0 errors, 0 warnings.

**Acceptance criteria:**
- C1. Met. See the test results.
- C2. Met. The diff has only this feature, its version and the documents.
- R1. The agreed criteria:
  - A1, no Shorts on home, on the video page or in the left menu. Met. Zen: at most 12 Shorts elements in home and 2 in the menu, 0 visible at any moment. On the video page it is proven only with invented Shorts, in headless Firefox and automated tests.
  - A2, Shorts elsewhere. Met. Zen: 15 of 15 visible in search, 10 of 10 in history, 45 of 45 on channel pages. A Short opened at `/shorts` played signed out. In Zen its player was visible, and the user approved the merge on the condition that it played normally.
  - A3, the rest stays visible. Met. Zen: regular videos visible on every page.
  - A4, navigation without a reload. Met. Zen: one uninterrupted visit through all the pages. Signed out, leaving home with a search: visible in 0 of 72 frames.
  - A5, the toggle in an open tab. Met. The user confirmed it in Zen.
  - A6, no flash in 5 reloads. Met. The user confirmed it in Zen.
- R2. Met. Dry-run labels still appear in Zen.
- R3. Met. The signed 0.6.0 is installed and reports its version.

The user approved the commit and the merge on 2026-12-29.

**Known problems:**
- The button of the full menu is found by its English title.
- After the update, Shorts could flash once on the first page load, because the mirror did not have the new ID.
- The user finds the dry-run labels ugly. They can be turned off, but the report collects only while dry-run is on.

**For the next session:** Session 6 still needs its dry-run sample. The user was asked whether the decision report survived the update to 0.6.0 and did not say, so check it first. The Mixes entry in `docs/NUISANCES.md` is still new.

## Session 6: Enable hiding (2026-12-29) - complete

**Completed:** review of the dry-run report, the hide action with immediate reversal, two fixes, and version 1.0.0, signed and permanently installed. Dry-run is still on by default. The user turned it off.

**Files changed:** `extension/manifest.json`, `extension/src/core/{card-pipeline,card-watcher,decision-log}.js`, `extension/src/core/core.css`, `extension/src/features/registry.js`, `extension/src/options/options.js`, `test/{card-pipeline,card-watcher,consistency,decision-log,manifest}.test.js`, `package.json`, `package-lock.json`, `docs/*`, `CLAUDE.md`.

**Decisions and reasons:**
- The user accepted a sample of 20 distinct would-hide videos instead of 30: 3 on home, 13 in search and 4 in the sidebar. All 20 were checked.
- A card is hidden if any filter says so, with `data-ytdb-hidden` on the outer card and one rule in `core.css`.
- How a video is recognized did not change, although results can jump. The user accepted it. Section 3.5 of the plan has the measurements and the reason.
- No oEmbed lookup: the report had no `channel-unresolved`.

**Verified findings (YouTube, Zen):**
- The public pages of the 20 videos, signed out, gave the same channel, a single one, and consistent counts. Two had passed 1,000 views since they were logged.
- One low-view collaboration appeared on home and was kept as `several-channels`. It is the first one seen in Zen.
- A finished livestream shows a duration and a count, so it is treated as an ordinary video and can be hidden.
- Hidden cards do not come back by themselves or flicker, and YouTube keeps loading results.
- On home, the grid stays aligned with 2 hidden videos: 3 columns, 3 positions.

**Errors found and fixed, each with a regression test:**
- The report had cards from outside the three surfaces, as `not-regular-video`, because they were logged before their duration was drawn. No hide decision was affected.
- If a changed card could not be read, its earlier result stayed, so a hidden card could have stayed hidden with new content. Found by reviewing the code, not seen on the site.

**Deviations from the plan:**
- `card-watcher.js`, `decision-log.js` and their tests changed, for the errors above.
- `test/manifest.test.js` depended on the exact list of features, so any new feature broke it. Found by following the repeatable prompt in a scratch copy, and fixed.
- The user ran `scripts/sign.sh` from this conversation with `!`. Its output had no credentials.
- Tests were written before the code in one group, not one case at a time.
- The extension also ran signed out in headless Firefox 151, from scripts outside the repository, with an invented account and list.

**Test results:** `npm test`: 219 pass, 0 fail. `npm run lint`: 0 errors, 0 warnings.

**Acceptance criteria:**
- C1. Met with the smaller sample, which the user explicitly accepted. All 20 videos were checked, with no wrong hide. The user did not recognize any of the 20 channels.
- C2. Met. `test/decision-log.test.js` and `test/card-watcher.test.js`. Neither fix changed a hide decision, so no case had to be checked again in dry-run.
- C3. Met. `test/card-pipeline.test.js`, `test/card-watcher.test.js` and `test/manifest.test.js`.
- R1. Met. Zen, in a search: 9 videos marked, 9 gone after turning dry-run off.
- R2. Met. Zen, without a reload: 9 of 9 back with the filter off, and 9 of 9 back with dry-run on.
- R3. Met. The user confirmed that home, search and the sidebar kept loading without empty gaps. Zen: among 11 hidden videos, 2 on home and 9 in search, no livestream, premiere, collaboration, count of 1K or more, or subscribed channel, compared with the 128 channel links of the left menu. The sidebar had none to hide in Zen; signed out, 30 hidden in two sidebars had none wrong.
- R4. Met. After a Zen restart: version 1.0.0, 2 videos hidden, no labels.

The user confirmed the criteria and approved the commit and the merge on 2026-12-29.

**Known problems:**
- Results can jump in searches where almost everything has few views.
- Premieres and upcoming videos are still unverified. They stay visible while they show no duration.
- A channel subscribed to between refreshes can have its low-view videos hidden for up to a day. **Refresh now** in the options page fixes it.
- While dry-run is on, the labels squeeze the cards on home. It is in `docs/NUISANCES.md`.

**For the next session:** the numbered sessions are finished. Use the repeatable feature prompt in section 8 of the plan. A new card filter hides cards as soon as it is installed if dry-run is off, so turn dry-run on first.

## Feature session: hide-mixes (2026-12-29) - merged, one check open

**Completed:** `hide-mixes`, a CSS-only feature that hides Mixes on every page and on the player's end screen. Version 1.1.0, signed and permanently installed.

**Files changed:** `extension/manifest.json`, `extension/src/features/{registry.js,features.css}`, `test/hide-mixes.test.js`, `package.json`, `package-lock.json`, `docs/*`, `CLAUDE.md`.

**Decisions and reasons:**
- CSS-only, because the markup identifies every Mix. No flash, no core change and no dry-run.
- A Mix needs the stack and a `list=RD` link that is not `list=RDCLAK`. The link alone would hide ordinary videos, and the stack alone would hide playlists.
- The user approved hiding Mixes on the end screen, and leaving visible the panel of a Mix that is playing and an artist's "Mix" button in search.

**Verified findings (YouTube, Zen):**
- Section 2.1 of the plan has the markup, including the playlists of YouTube's editors, which look like Mixes in their links.
- The value of `data-is-mix` comes from YouTube's own stylesheet, and was then seen on a real end screen in Zen.
- YouTube hides old search results with its own `hidden` attribute. It looked like a wrong hide in one check: 16 videos, the same with the feature on and off.

**Deviations from the plan:**
- The tests were written before the rule in one group, not one case at a time.
- The end screen is not a card on a page, so the exception in section 3.3 of the plan was extended.
- `CLAUDE.md` and the repeatable prompt now say that headless browsers start muted, at the user's request.
- The user ran `scripts/sign.sh` from this conversation with `!`. Its output had no credentials.
- The extension also ran signed out in headless Firefox 151, from scripts outside the repository.

**Test results:** `npm test`: 227 pass, 0 fail. `npm run lint`: 0 errors, 0 warnings.

**Acceptance criteria:**
- C1. Met. See the test results.
- C2. Met. The diff has only this feature, its version and the documents.
- R1. The agreed criteria:
  - A1, no Mix visible. Met. Zen, 0 visible at any moment: 17 found on home and 2 in search. On a video page, 7 beside the video and 1 on the end screen were hidden, and appeared only with the rule off. The user saw no gap on the end screen.
  - A2, playlists and videos stay. Met. Zen: the playlist found in search stayed, and so did 2 other suggestions on the end screen. Signed out: 0 of 38 other collections and 0 of 327 videos with `list=RD` hidden.
  - A3, navigation without a reload. Met. Zen: home and search in one visit. Signed out: search, video and a new search, with a Mix visible in 0 of 538 frames.
  - A4, the toggle in an open tab. Met. The user confirmed it in Zen.
  - A5, no flash in 5 reloads. Met. The user confirmed it in Zen.
  - A6, the other features. Zen: 10 Shorts found on home, 0 visible. The low-view filter was not confirmed in Zen with 1.1.0. Its code did not change and its automated tests pass.
- R2. Open: Hide Shorts is confirmed, the low-view filter is not (A6).
- R3. Met. Zen reports version 1.1.0.

The user approved the commit and the merge on 2026-12-29, after seeing that the low-view check was still open.

**Known problems:**
- If YouTube gives another kind of playlist a link with `list=RD`, it would be hidden. Only `RDCLAK` is known.

**For the next session:** the entry about the dry-run labels in `docs/NUISANCES.md` is still new.

**To close the open check:** in Zen, with dry-run off, search for a topic with many small channels, sort by the most recent uploads and scroll. `document.querySelectorAll('ytd-search [data-ytdb-hidden]').length` must be 1 or more, and no card may have `data-ytdb-label`. Then mark this session as complete.
