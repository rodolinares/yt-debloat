# Progress

Cumulative record of the project. Newest entry last. Never rewrite an earlier entry; correct it in a later one.

While a session is interrupted, its entry exists only on its unmerged branch. Check `git branch --no-merged main`.

A session is **complete** only when all its acceptance criteria are met and confirmed. Otherwise it is **incomplete**, and its entry says exactly where the work stopped and how to resume.

| Session | Status |
|---|---|
| 0. Planning | Complete |
| 1. Test the assumptions | Complete |
| 2. Core and first feature | Not started |
| 3. Card reading | Not started |
| 4. Subscriptions | Not started |
| 5. View filter in dry-run | Not started |
| 6. Enable hiding | Not started |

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
