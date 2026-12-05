# WEAR-01 — Wear logging and Undo (#17)

Approved by “execute” on 3 December 2026 after the concrete issue plan. Branch `feat/17-wear-undo` starts from main `58bd4e4`; PR target is main. Reuse #16 outfit identities and #31 generation. No dependency, card redesign or statistics page is included.

## Checked boundaries

1. Add owner-scoped wear events, immutable event-time garment snapshots/memberships and retry receipts, plus authenticated log/Undo/read adapters. Store server UTC time and saved account IANA timezone/local date. Validate active owned complete outfits transactionally. Derive counts from non-undone events, with no mutable counters. Check SQL/API ownership, concurrency, rollback, replay, date boundaries and removal retention before a local checkpoint.
2. Load genuine non-undone item/outfit last-worn history into the existing engine. Preserve style-first preference/eligibility and the best-10 cap; pin a server freshness clock shared across pages and include clock/history/counts in snapshots. Log/Undo refreshes results. Missing setup disables logging honestly while existing suggestions remain available; other read failures do not silently pretend history is empty. Check aggregation, ordering and stale paging before checkpoint.
3. Add member-only I wore this with synchronous rapid-activation guards, clear pending/recovery state and per-event Undo. Show Undo for 10 seconds after confirmed saving; pause while hovered/focused/interacted with. The UI timer is not an authorization boundary. Undo targets its event and is retryable, even after its garments are removed. A later deliberate wear remains a separate event on the same day. Test timers, focus, lost responses, intentional repeats, account switches and browser journeys; update setup/docs and actual evidence.

## Data and authorization

Prepare an additive migration for `wear_events`, `wear_event_items` and `wear_mutations`, reusing owner-safe outfit/item relationships. Event-time labels/tags/catalog fallback metadata preserve historical meaning without copied private photos/URLs. Neutral/disliked preferences do not prohibit wear logging. Soft garment removal preserves historical events; account deletion must clean these new rows/receipts before outfit/wardrobe/profile rows. Historical dates are fixed when saving, not recomputed after Profile changes.

Only local implementation and checked checkpoint commits are authorized. Do not execute new hosted SQL or wear fixtures using earlier preference/photo permissions. Present the concrete migration and separately named synthetic fixture/cleanup scope after local work is reviewable. Push/main merge and deployment require explicit authorization. Physical-phone release checks previously deferred to #21 remain there.

## Handoff

Report actual formatting/lint/types, meaningful unit/component, isolated SQL, production build and browser results. Distinguish real-service, emulated and physical-device evidence. Manual flow after setup: `/outfits` → suggest → I wore this → confirmed account-local date → Undo; retry safely after ambiguous failures; intentionally log a separate wear; check Profile timezone and keyboard-paused Undo. Statistics/history UI is #18. Explicitly identify pending setup/approvals and unverified criteria.

## Persistence checkpoint — 3 December

Prepared `202612030001_wear_events.sql` locally (not applied): owner-scoped events, event-time garment snapshots and receipts, server clock/Profile timezone/local date, row/owner locking, transactionally complete memberships and idempotent Undo. Read aggregates derive counts and last-worn values from non-undone events. API input cannot choose timestamps/timezones or forge membership/ownership; replies validate receipts and totals and sanitize failures.

Nine API tests and the isolated SQL suite passed log/replay/intentional repeats, once-only Undo, receipt rollback, item/date snapshot retention, midnight/year/DST conversion, timezone changes, owner/foreign-membership/unverified/anonymous denial and concurrent log/Undo retries. Existing preference/wardrobe/import suites also passed; the container was removed. Targeted lint and TypeScript passed. No hosted schema/data was changed.

## Ranking and interaction checkpoints — 5 December

Persistence checkpoint: `1e20890`. Ranking checkpoint: `c069e0b`. Account generation now reads validated non-undone wear aggregates/history, includes them and its server UTC-day clock in snapshots and refreshes all loaded pages after logging/Undo. Missing setup disables logging honestly; read failures do not silently become empty history. Thirty-one focused ranking/paging/account-component tests, targeted lint and types passed before the interaction work.

Member cards now log neutral/favorite/revealed-disliked outfits without altering preferences. Confirmed events receive separate fixed-date notices and ten-second Undo timers paused for interaction, focus, hidden tabs and unavailable controls. Lost replies retain the same retry operation; later deliberate logs get new operations. Owner changes abort and discard pending private state. Logging acknowledgement is shown before suggestion refresh completes, and refresh failures distinguish saved data from a failed reload. Undo remains valid across filter changes/garment removal.

Interaction checks exposed a preference-focus race: a frame callback could focus a card immediately before React removed it. Restoration now runs after the refreshed cards commit. The unchanged preference focus regression passes together with wear interactions. Formatting, repository lint, TypeScript and all **299 unit/component tests across 46 files passed**, followed by a successful production build. These checks do not replace the pending real-service wear checks or visual review.

UI checkpoint: `f5196f8`; viewport/focus follow-up: `87559b5`. Confirmations and retry errors use a bounded, scrollable viewport region above mobile navigation, so Undo stays visible from lower cards. Unavailable Undo uses guarded `aria-disabled` activation to keep its focused control mounted through pending/confirmed states. The 16 affected interaction tests and targeted lint passed again, and the final production build passed.

## Browser/database evidence and remaining gates — 5 December

- **70 production visitor/worker desktop/mobile journeys passed.** These cover existing visitor browsing/generation/recovery and explicitly do not claim new member wear visual evidence.
- **Four real sign-in entry/API-denial journeys passed**, including GET/POST `/api/account/wears` for anonymous/altered sessions. No accounts or wear data were created by these checks.
- **Local wear SQL checks passed again**, including existing preference/wardrobe/import suites and concurrent log/Undo; the disposable container was removed. Docker was initially stopped, so the first rerun could not connect; it passed after the installed engine started.
- **Eight hosted wear journeys were discovered only**, not executed. The guarded fixture setup and cleanup order are prepared. The obsolete account-paging assertion that members have no wear action was removed because #17 changes that requirement; positive wear assertions live in the new suite.
- No fixture journal remains. No hosted migration, wear data, remote push/main merge or deployment occurred.

**Issue #17 stays open.** Remaining: user-authorized/manual application of the one new migration to test project `aghsipccmufzdtqwzxey`; separately approved synthetic Clerk/Supabase wear fixtures and cleanup; actual hosted save/retry/Undo/count/date/isolation journeys and inspection of their desktop/mobile screenshots; user browser confirmation. Physical-phone release checks remain deferred to #21. Statistics UI is #18, not a missing #17 implementation.

The [setup/handoff guide](../technical/wear-logging.md) separates checks available before migration from those requiring it, lists exact SQL Editor steps and defines the proposed two-account synthetic fixture scope. AGENTS.md only gains the concrete WEAR-01 commands/lifecycle paragraph; approval rules and product decisions are unchanged.
