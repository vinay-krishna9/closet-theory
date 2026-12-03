# FEEDBACK-01 — Outfit preferences (#16)

Approved by “execute #16” on 2 December 2026 after photo PRs #36/#37 merged. Branch `feat/16-outfit-preferences` starts from main `d40b370`; intended PR target is main. No new dependency or card-layout redesign is included.

## Checked delivery boundaries

1. Prepare owner-scoped durable outfit/membership, preference and retry-receipt schema; verified server GET/POST boundaries; meaningful isolated SQL/API tests. Identity uses sorted garment IDs. One preference is favorite, neutral or disliked; absence means neutral. Revision checks reject stale writes; retry receipts prevent an old request from reapplying after a newer decision. Keep private data out of logs/browser storage.
2. Load validated saved preferences into the existing engine; eligibility before favorite/neutral/optional-disliked ordering. Include preferences and Show disliked in snapshots. Keep the account best-10 limit, six initially plus up to four; visitor behavior remains three. Missing migration must be disclosed while existing suggestion use remains available; other preference-read failures must not pretend preferences are neutral.
3. Add accessible Heart/Not for me toggles, clearing an active toggle to neutral, and Show disliked. Preserve filters, focus and safe retry; reconcile failed writes and account changes. Add component/browser recovery and keyboard/mobile checks, update setup docs and GitHub evidence. Make focused local checkpoint commits after checks at each boundary.

## Schema and approval boundary

New migration will add `outfits`, `outfit_items`, `outfit_preferences` and `outfit_preference_mutations`, with owner-aware composite foreign keys/RLS and authenticated save/list RPCs. Existing wardrobe rows/photos are not rewritten. Removed garments retain historical identities/preferences but are excluded by active-wardrobe eligibility. Neutral removes the preference row while retaining the outfit revision and minimal retry receipt. Future account deletion must clean these relationships and receipts before wardrobe/profile data.

Initial approval covered local implementation/checkpoint commits only. The user subsequently applied the test migration and explicitly authorized preference fixtures/cleanup on 3 December; the prior photo permission was not reused. Remote push/main merge and deployment are still not authorized for #16. Physical-phone release checks already deferred to #21 remain there.

## Acceptance and handoff

Verify default neutral, favorite/disliked switching and clearing, persistence across reload/regeneration, filtering before grouping, removed garments, best-10/paging snapshots, concurrent/stale writes, lost responses/rapid clicks, owner/anonymous/unverified denial and account-switch cancellation. Run relevant unit/component, isolated database and browser checks, formatting/lint/types and production build. Distinguish emulation from physical-phone evidence.

Manual browser flow after setup: `/outfits` → suggest → Favorite → regenerate/reload → favorite first; clear it; Not for me → hidden → Show disliked → last; clear feedback. Change filters/remove a constituent garment and confirm eligibility wins. Verify visible failure messages and safe retry. The final handoff must state actual results and separately identify pending hosted setup/approval.

## Persistence checkpoint — 2 December

Prepared `202612020001_outfit_preferences.sql` locally (not applied): verified-owner outfit/membership/preference/receipt tables, canonical UUID identity, optimistic revisions and replay returning current state without reapplying an old choice. Neutral removes the preference row but preserves its revision. Thin GET/POST private adapters validate owner/origin, bounded payloads and receipts and return sanitized no-store responses.

Nine API tests passed for authentication/owner/origin denial, invalid input, stable canonicalization, current replay state, conflicts, setup errors and response privacy. Local SQL checks passed identity, switching/clearing, receipt rollback, removed garments, foreign relationships, unverified/anonymous denial and concurrent identical/stale writes, along with existing wardrobe/import suites. The disposable container was removed. Targeted lint and TypeScript passed. Hosted setup and integration remain pending; no connected data was changed.

## Ranking/paging checkpoint — 2 December

The account generation boundary loads validated owner preferences, applies the existing deterministic engine and caps the grouped eligible results at 10. Show disliked and saved preference versions enter paging snapshots. Missing migration explicitly disables preference saving while preserving neutral suggestions; other read failures are surfaced rather than silently dropping saved choices. The client validates preference/candidate consistency, cancels changed reveal states, rejects stale pages and can reconcile all previously loaded results after feedback without appending duplicates.

The 51 feature tests passed, including grouping/reveal, favorites beyond the first page, filters/removals, stale preference snapshots, missing setup/read errors, all-page refresh and owner/reveal cancellation. The broader server/engine run passed 93 tests before the client additions. Targeted lint and TypeScript passed. This remains local evidence; no new hosted schema was applied.

## Controls/recovery checkpoint — 2 December

Added member-only Favorite/Not for me pressed-state controls and Show disliked, retaining the existing card composition. A click clears its active choice to neutral. Pending intent is shown distinctly; failures reconcile to saved choices and retain stable retry identity. Conflict recovery requires review rather than automatic stale overwrite. Old owner requests cannot revive even if the original scope returns. A disappearing card moves keyboard focus to the results heading; existing cards retain focus through reorder. All previously loaded result pages refresh after a save.

Full formatting/lint/types and 274 tests passed before the final newer-choice message regression; seven focused interaction/recovery tests then passed, including that added case. A production build succeeded. Eight desktop/mobile service journeys were prepared and discovered without executing setup; their guard requires new named-project fixture approval. No preference data has been written to hosted services. Real account-control browser/visual review and end-to-end persistence remain pending that setup; the earlier physical-phone release deferral is unchanged.

## Local handoff — 2 December

Checkpoints: `3668b3c` persistence/API/SQL, `1f954d7` preference-aware ranking/paging and `77ea3ca` controls/recovery plus guarded test preparation. The final complete check passed formatting, lint, TypeScript and **275 unit/component tests in 43 files**; the final production build passed. All **70 credential-free desktop/mobile production browser regressions** and **four real Clerk entry/anonymous/altered-token API checks** passed, including the new preference routes. The isolated SQL suite passed identity, optimistic versions, concurrent retry/stale writes, rollback, membership/owner denial and removal retention, plus existing wardrobe/import checks; its container was removed.

Eight service-backed preference journeys were discovered only; they have not executed or created data. The migration is still unapplied. [Setup and manual browser checks](../technical/outfit-preferences.md) describes the exact named test project, additive schema effects and owner-scoped synthetic fixture approval. No remote push, main merge, new hosted schema, preference write or deployment occurred. #16 remains open pending hosted persistence/authorization/recovery evidence and desktop/mobile review of the actual member controls. Physical-phone release checks remain in #21.

## Approved service and focus checks — 3 December

The user confirmed the manual migration and explicitly approved temporary preference fixtures/cleanup. All eight real-service desktop/mobile journeys passed in 5.5 minutes: persistence/clearing/reveal/filter eligibility; lost-response receipt replay; cross-owner relationships, anonymous/altered/genuinely expired denial; stale revisions, removals and account switching. The agent did not rerun hosted SQL. Fixtures and dedicated Clerk identities were cleaned up; the journal was removed.

Additional keyboard/sample-only screenshot review found one bug: changing Show disliked temporarily unmounted its checkbox while loading fresh results, losing focus. Owner-scoped availability now keeps the control mounted during refresh and clears remembered availability when the owner changes. A component regression checks node identity and focus. Fourteen affected component/hook tests, the complete 275-test source check (format/lint/types) and production build passed after the fix.

Two focused desktop/mobile real-service keyboard/visual checks then passed in 33.8 seconds: Space/Enter activation, retained focus after favoriting and reveal toggling, deliberate focus after hiding a card, pressed-state styling and 44-pixel targets. Actual card/page screenshots were inspected at desktop and mobile sizes using only synthetic rows/public catalog imagery. Reduced-motion/320-pixel overflow checks passed. Each review run cleaned its fixtures and the final journal is absent. Physical phones/other browser engines/assistive-technology release review remain distinct limitations; #21 retains the user's physical-phone deferral. No remote push/main merge/deployment was performed.

## Completion review and authorized delivery — 3 December

The user explicitly requested the completion review, push, merge and issue closure. The #16 implementation criteria are met:

- Stable owner/outfit identity and one preference: canonical sorted UUID identity, owner-safe memberships, default neutral and single saved preference are covered by SQL/API/engine checks. No independent favorite field or stars were added.
- Persistence, switching and clearing: component and real-service journeys confirm saved choices across reload/regeneration and clearing an active control to neutral.
- Eligibility and ordering: filters/removals precede favorite → neutral → optionally disliked grouping; revealed dislikes stay last. Engine/API tests and real-service journeys cover these rules and the best-10 cap/snapshot behavior.
- Recovery and concurrency: version checks, stable receipts, failed-write reconciliation, lost-response retries, concurrent SQL tests and stale/removed-item service probes passed. Owner/anonymous/altered/expired denial and account-switch cancellation were checked at their appropriate layers.
- Accessible interaction: pressed states, Space/Enter activation, visible selected styling, touch targets, disappearing-card focus and persistent reveal-checkbox focus passed component and desktop/mobile browser review. Sample-only screenshots were inspected.

Full source checks (275 tests, formatting/lint/types), production build, isolated SQL, 70 visitor/worker regressions, four entry/API-denial journeys and the eight core plus two focused service checks passed. All temporary fixtures were cleaned up. The additive test migration was manually applied by the user, never rerun by the agent. CI must pass before the authorized main merge. No deployment is included; physical-phone/wider release review remains explicitly tracked in #21/#20 rather than reported as passed.
