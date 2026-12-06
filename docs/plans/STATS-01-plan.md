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
