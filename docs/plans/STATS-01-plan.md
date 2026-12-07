# STATS-01 — All-time statistics (#18)

The user approved the concrete GitHub #18 plan with “continue” on 6 December 2026. Branch `feat/18-all-time-statistics` starts from main `fa98ca9`; PR target main. Dependencies #17/#15 are merged. No new dependency is needed.

## Checked checkpoints

1. Owner-scoped read-only RPC/API, counts and snapshots, active garment counts and bounded history. Prepare an additive function-only migration; verify isolated SQL/RLS, cursor invalidation, retained historical meaning and response contracts before committing.
2. Verified-account Statistics page/navigation, all-time totals, accessible garment-group distribution, five most/least-worn active items and expandable never-worn list, fixed-date catalog-only history in 20-event pages. Add distinct loading/empty/setup/error states, abort/clear on owner changes, refresh on route revisit/focus and prevent mixed snapshots. Check component interactions before committing.
3. Prepare guarded synthetic service journeys and manual migration/browser instructions; run relevant source/build/visitor/auth regressions. Hosted migration/fixtures and physical-phone checks are separate gates, not silently approved by this implementation plan.

## Behavior and limits

Lifetime outfit-event and item-wear totals exclude undone events and include valid removed-item history. Current lists include active items only; least-worn includes zeros, with deterministic count/name/ID ties. History preserves event-local dates and labels/tags, marks currently removed garments and uses representative existing catalog imagery or a labelled fallback, without private-photo URLs. No history editing, retrospective entry, date-range filters, matching-rule changes or independently mutable counters.

## Approval and handoff

Only local implementation and checked checkpoint commits are authorized. Do not execute new hosted SQL/fixtures or reuse #17's fixture permission. Present the concrete migration and two-account synthetic fixture/cleanup scope after local work is reviewable. Push/main merge and deployment require their own authorization. Record actual test evidence and remaining limits here. Final handoff must separate checks available now from setup-dependent checks, name manual browser steps and identify unverified criteria. Physical-phone release checks remain #21.

## Read-boundary checkpoint — 6 December

Prepared `202612060001_statistics.sql` locally only: a STABLE owner-scoped read RPC with consistent derived summary/group counts, current active items and 20-event cursor pages. Paging snapshots include wardrobe revisions/removals and wear/membership state; edits/Undo invalidate stale pages. Historical labels/date/timezone remain fixed and removed garments retain totals. The adapter rejects invalid/foreign query state, validates counts/memberships, removes private-media snapshot fields and returns private/no-store replies.

Ten API/contract tests, TypeScript and disposable PostgreSQL checks passed. SQL covered empty accounts, 26 events including a jacket, two non-overlapping pages, cursor validation, edit/Undo snapshot invalidation, fixed dates/labels, removal-retained totals and owner/unverified/anonymous denial. Existing photo/preference/wear/wardrobe/import SQL suites also passed and the container was removed. Lint is still running; no lint success is claimed at this checkpoint. No hosted schema/data changed.

## Page checkpoint — 6 December

Read-boundary commit: `6929c3a`. The verified Statistics route/navigation now provides all-time event/item totals, group bars with an equivalent table, active most/least/never-worn lists and fixed-date catalog-only paged history. Removed labels, unknown-catalog placeholders, shared image retry, genuine empty accounts, setup errors and read recovery are distinct. Requests are owner-bound, aborted/cleared on account changes and revalidated on tab focus/revisit. Show more focuses the first newly committed event heading without racing React's commit.

All 19 statistics API/contract/hook/component tests passed, including tab revalidation, A→B→A late responses, snapshot-bound paging, retained last-read/error distinction, missing setup, visitor/unverified denial and keyboard focus. Targeted UI/API/fixture lint passed with zero warnings and TypeScript passed. The earlier test-fixture unused-variable warning was corrected. No hosted migration/fixtures or member-page visual review has run yet.

## Local implementation verification and handoff — 6 December

Page checkpoint: `0eba9ca`. Prepared eight guarded desktop/mobile statistics journeys, including a generated-PNG private-photo removal/history scenario; discovery passed without setup or service writes. Added real auth-entry denial checks for the new API and direct visitor Statistics browser coverage. Documentation/AGENTS.md records concrete commands, one additive function-only migration and exact manual/fixture scope; existing approval rules are unchanged. Final review also removed an unnecessary active-item count cap and gave the totals container an explicit accessible group role.

Actual results:

- Formatting, repository lint (zero warnings) and TypeScript passed. The first complete `npm.cmd run check` stopped at an unused fixture import, which was removed. Its next test phase hit eight unchanged five-second timeouts in existing editor/outfit tests under high worker contention; no assertions or timeouts were weakened.
- **All 318 unit/component tests across 49 files passed** with `npm.cmd test -- --maxWorkers=2` after reducing worker contention. Default high-parallel execution is not claimed as passing in this environment.
- **Production build passed**, including `/statistics` and `/api/account/statistics`.
- **72 desktop/mobile visitor/worker journeys passed**, including no fabricated personal Statistics data/API access for visitors, 320-pixel layout, focus, existing upload workers and recovery regressions.
- **Four real sign-in/API-denial journeys passed**, including Statistics anonymous/altered-token denial. They create no new accounts/rows/media.
- Disposable local SQL, count/date/history/paging/RLS and existing photo/preference/wear/wardrobe/import suites passed; the container was removed. No hosted SQL, statistics fixtures or private bucket writes occurred; no fixture journal remains.

**Issue #18 remains open.** The new `202612060001_statistics.sql` has not been applied to test project `aghsipccmufzdtqwzxey`. Required next gates: user/manual migration confirmation; separate approval of two temporary tagged Clerk development accounts, synthetic wardrobe/outfit/preference/wear rows and generated PNG/photo rows/objects in its existing private bucket, with scoped cleanup; eight actual hosted journeys; synthetic member desktop/mobile screenshot/accessibility review; and user browser confirmation. Physical-phone release checks remain #21. No new dependency/key is needed. Push/main merge and deployment are not authorized by “continue.”

The [Statistics setup guide](../technical/statistics.md) gives exact once-only SQL Editor instructions and separates pre-migration visitor/setup checks from post-migration member totals/Undo/removal/history/error/mobile/keyboard checks. Statistics notices and caches are owner-bound in memory; no visitor storage or private-photo copy is introduced.

## Delivery request — 6 December

The user requested “ship it,” authorizing commit/push/PR/merge and issue handling when completion criteria are met. The existing checked implementation is prepared for remote review and required CI without rerunning unchanged local tests. Keep the PR in draft and #18 open until the migration is confirmed, the separately approved statistics/media fixtures and hosted journeys run, and member desktop/mobile visual/manual acceptance is recorded. The finish-command rules do not extend delivery authorization to new hosted migrations or data/media changes. No such hosted action is performed by this delivery request.

## Migration confirmation — 7 December

The user confirmed “I did the migration already” for the Statistics read RPC in test project `aghsipccmufzdtqwzxey`. Record it as applied; do not rerun the migration or ask for migration confirmation again. The existing delivery authorization remains valid. The only approval still needed before the prepared service run is the separately named temporary statistics/media fixture and cleanup scope. No fixtures or connected-service writes have been run in response to migration confirmation alone. Draft PR #41 stays open until hosted acceptance and member visual review are verified; no further merge authorization is required once those gates pass.

## Hosted completion review — 7 December

The user separately approved the exact temporary statistics/media fixtures and cleanup scope. The migration was not rerun. All **eight distinct hosted desktop/mobile journeys passed** across the complete and focused runs: favorite/log → correct event/item/group totals → Undo/tab revalidation; 25-event history/paging with fixed labels/dates after edits/removal and actual private-photo cleanup; owner/foreign cursor/anonymous/altered/genuinely expired denial and account switching; and empty/error/expanded-never-worn/image recovery with responsive keyboard review.

Earlier runs stopped at two test-harness locator errors, with all assertions retained: the expanded Never worn button no longer matches its initial Show all name, and a global alert selector also matched Next.js's route announcer. The stable section/button and page-scoped alert locators are committed as `e6fbdab`. Focused desktop/mobile visual reruns also wait for successful retry/refresh completion before screenshots, strengthening the recovery check. Both focused cases passed. No product behavior was changed to satisfy these tests.

Synthetic desktop and 320-pixel mobile summary/history screenshots were inspected for readable counts/labels, responsive wrapping, image separation, contrast, keyboard focus/retry and bottom-navigation clearance. All runs cleaned up only their tagged temporary accounts/rows/generated images; cleanup verified scoped storage and the fixture journal is absent. This is Chromium/emulated-phone evidence, not physical-device acceptance.

Prior evidence remains valid: 318 unit/component tests; isolated SQL count/date/paging/RLS and prerequisite suites; 72 visitor/worker production journeys; four real auth-entry/API-denial journeys; formatting/lint/types and production build. Normal full checks/build/browser CI also passed on `be7aadd` (run 47687074898) and `50602c7` (run 47780682355), so the earlier local high-parallel timeout limitation is not a failing CI claim. The final head must pass its required CI before merge.

**#18's development completion criteria are met**, including real owner/retry/history/media-isolation checks and manual synthetic member visual review. The user's “ship it” already authorizes merge and issue completion. No further setup or fixture approval is pending. Final PR/CI/merge evidence is recorded in [issue #18](https://github.com/vinay-krishna9/closet-theory/issues/18) and [PR #41](https://github.com/vinay-krishna9/closet-theory/pull/41). Physical-phone and release-wide review remain #21/#20; #19 is next for planning only. No deployment is performed by this delivery.
