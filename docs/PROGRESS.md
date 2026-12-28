# Progress

Cumulative record of the project. Newest entry last. Never rewrite an earlier entry; correct it in a later one.

While a session is interrupted, its entry exists only on its unmerged branch. Check `git branch --no-merged main`.

A session is **complete** only when all its acceptance criteria are met and confirmed. Otherwise it is **incomplete**, and its entry says exactly where the work stopped and how to resume.

| Session | Status |
|---|---|
| 0. Planning | Complete |
| 1. Test the assumptions | Not started |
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
