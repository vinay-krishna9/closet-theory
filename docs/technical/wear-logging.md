# Wear logging setup and checks

WEAR-01 (#17) adds **I wore this** to complete account outfit cards, with per-event Undo. Implementation is on `feat/17-wear-undo`. On 5 December the user confirmed the migration/manual browser flow worked and approved temporary wear fixtures and cleanup. All eight hosted desktop/mobile journeys passed, screenshots were inspected and temporary data/accounts were cleaned up. Development completion criteria are met. The user authorized delivery with “finish #17” on 5 December; final CI/merge evidence is recorded in [issue #17](https://github.com/vinay-krishna9/closet-theory/issues/17). See the [execution record](../plans/WEAR-01-plan.md).

## Manual setup: applied to the named test project

Target only the user-designated disposable Supabase test project **`aghsipccmufzdtqwzxey`**, with the existing Clerk development integration and verified-email claim. No new dependency, key or bucket is needed.

The named test project already has this migration. **Do not rerun it there.** For a separately authorized new environment:

1. Open that project's **SQL Editor → New query**.
2. Paste the entire [202612030001_wear_events.sql](../../supabase/migrations/202612030001_wear_events.sql), including `begin` and `commit`. Run it once. Successful execution normally returns no rows. Do not rerun previous migrations or fragments; retain any error for diagnosis.
3. Restart `npm.cmd run dev` if necessary, sign in and open <http://localhost:3000/outfits>.

The additive migration creates owner-protected `wear_events`, constituent `wear_event_items` and `wear_mutations` retry receipts. Logging validates a complete active owned outfit and atomically saves all memberships. It reuses stable sorted garment IDs and leaves preferences unchanged. The server records UTC time, the saved Profile IANA timezone and the resulting local date. Labels/tags at event time are retained, without private photos or signed URLs. Later timezone/tag changes do not rewrite old events. Removing a garment preserves history and still permits Undo, while excluding it from new suggestions.

Undo marks its event reversed; derived counts and last-worn history exclude it. There are no independent mutable counters. A new deliberate wear can be saved on the same day. Rapid repeats while pending and retries reuse one operation; an ambiguous failure blocks new wears until safely retried. The 10-second Undo window begins after confirmation, pauses for hover/focus/interaction, background tabs or unavailable controls, and retains failed Undo recovery. This UI window is not a database authorization deadline. Reloading/leaving the page removes temporary notices but does not erase saved events. Statistics/history UI is issue #18.

Suggestions load genuine owner-scoped last-worn history using the existing style-first engine. A server UTC-day freshness clock keeps pages consistent; history/count/clock changes invalidate paging snapshots. Log/Undo refresh all loaded result pages. Missing migration disables logging with an honest notice while suggestions/preferences remain available. Other history read failures surface instead of inventing empty history. Account switches abort requests and clear in-memory wear state; it never enters visitor storage.

Account deletion must remove wear receipts, memberships and events before outfit/wardrobe/profile rows. It is separate from garment removal and must be implemented and checked under the release privacy scope. Temporary fixture cleanup already follows this dependency order and retains the guarded journal if cleanup fails.

## Manual browser checks

**Available before setup:** visitors on `/outfits` receive up to three suggestions and no wear controls. Signed-in suggestions work with a wear-setup notice when the new migration is absent.

**After setup, at `http://localhost:3000`:**

1. In `/profile`, confirm your saved timezone. Open `/outfits` with a top, bottom and shoes, then Suggest outfits. Each complete card offers **I wore this** alongside its preference controls.
2. Select I wore this once. A pending message is followed by **Wear saved**, the account-local date/timezone and **Undo**. Filters remain selected. Double-clicking must not produce two confirmations; a later deliberate click may create a separate wear.
3. Select Undo. Its confirmation changes to **Wear undone** and **Undone**. A separate wear's Undo targets only that wear. Neutral or revealed disliked outfits remain loggable; feedback is not changed by logging.
4. Confirm Undo disappears after ten seconds without interaction. Tab onto it or hover over its notice for more than ten seconds: it remains available. Moving focus/pointer away resumes the remaining time. Use Space/Enter and confirm visible focus; successful saves do not steal focus from an unrelated control.
5. In browser DevTools, temporarily block `/api/account/wears` or go offline before saving. A clear error offers **Retry wear save** or **Retry Undo**; reconnect and retry. Clothes/filters remain. An ambiguous retry must not create another confirmation/event. Automated hosted tests separately simulate a response lost _after_ the server saved it.
6. With more than six matches, load Show more, log/Undo and confirm loaded pages refresh without duplicate cards and remain capped at 10. Change filters; wear notices remain usable for their confirmed events. Sign out/switch accounts: no former account's notices/results remain.
7. Check desktop and a narrow mobile viewport (including 320 pixels), reduced motion and keyboard navigation. Buttons should remain reachable without horizontal scrolling. Physical-phone release checks are deferred to #21; emulation does not replace them.

Counts and preserved event snapshots are checked through isolated SQL and the prepared hosted suite; there is no statistics UI to inspect yet.

## Automated checks and separate approval

`npm.cmd run test:wears:db` uses an existing `postgres:17-alpine` image in a disposable local network-isolated container, without hosted credentials. It covers log/Undo transactions, rollback, intentional repeats, concurrent replay, derived counts/history, midnight/year/DST/timezone conversion, removal and owner/anonymous/unverified denial. Unit/component checks cover API validation, history/paging, lost replies, account changes, keyboard focus and the paused ten-second timer.

`npm.cmd run test:wears:live -- --list` discovers eight desktop/mobile journeys without running fixture setup. Actual execution requires the new migration and separate approval for **two temporary journal-tagged Clerk development identities and synthetic catalog wardrobe, outfit, preference, wear/membership/receipt rows in the named Supabase test project, followed by cleanup of only those fixtures**. No real wardrobe, private photo or Storage changes are involved. Automatic screenshots/traces/video remain disabled; the visual journey captures only explicit synthetic sample controls. The eight checks cover:

- One rapid activation, separate deliberate wears, per-event Undo and consistent counts.
- Lost log/Undo acknowledgements with receipt-preserving retries.
- Owner/foreign Undo denial plus anonymous, altered and genuinely expired token denial and account switching.
- Keyboard-paused Undo, touch targets, responsive/reduced-motion visual review, fixed date/tag snapshots and removal recovery.

Only after migration confirmation and explicit fixture authorization:

```powershell
$env:WEAR_TEST_FIXTURES_APPROVED = '1'
npm.cmd run test:wears:live -- --workers=1
Remove-Item Env:WEAR_TEST_FIXTURES_APPROVED
```

The flag is an execution guard, not authorization. This fixture scope was approved and executed on 5 December. The full eight-journey run passed after fixing two test-harness issues: waiting for observable Clerk sign-out before another login, and explicitly filtering the synthetic timezone update by owner for Supabase's safe-update guard. Assertions and safeguards were retained. All runs cleaned up their temporary identities/rows; no fixture journal remains. Desktop and 320-pixel mobile sample screenshots were inspected, with visible keyboard focus and clear bottom-navigation spacing. Physical-phone release checks remain #21.

A failed cleanup retains identities/journal for `npm.cmd run test:account:cleanup`. Push, main merge, production changes and deployment are separate actions requiring explicit authorization. There are no remaining setup or test-fixture approvals for this completion review.
