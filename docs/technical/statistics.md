# Statistics setup and browser checks

STATS-01 (#18) implements the approved all-time Statistics page, delivered through PR #41 after required CI. On 7 December the user confirmed the applied test migration and separately approved temporary statistics/media fixtures and cleanup. All eight hosted desktop/mobile journeys passed, synthetic screenshots were inspected and every run cleaned up its temporary accounts/rows/images. Development completion criteria are met; deployment and physical-phone release acceptance remain separate. See the [execution record](../plans/STATS-01-plan.md) and [PR #41](https://github.com/vinay-krishna9/closet-theory/pull/41) for final delivery status.

## Manual migration: applied to the named test project

Target only the user-designated disposable Supabase test project **`aghsipccmufzdtqwzxey`**, with the existing Clerk development integration and previously applied photo/preference/wear migrations. No new key, dependency, bucket or table is needed.

The named test project already has [202612060001_statistics.sql](../../supabase/migrations/202612060001_statistics.sql). **Do not rerun it there.** For a separately authorized new environment, paste the entire migration into **SQL Editor → New query**, including `begin`/`commit`, and run it once. Success normally returns no rows. Do not rerun previous migrations or fragments; retain any error for diagnosis. Restart `npm.cmd run dev` if necessary.

This additive migration creates only `read_statistics(uuid,text)` and its authenticated execute grant. It reads through verified-owner/RLS boundaries in one database statement snapshot; it creates no data, writes no counters and changes no photo retention. New history pages are bounded at 20 events and require an owner/data snapshot and a valid event cursor. Log/Undo, edits, photo replacement and removal invalidate stale pages. No service credentials are exposed.

## Visible behavior

Verified members gain Statistics in desktop navigation and mobile tabs. Direct visitor/unverified visits offer account recovery without requesting private statistics or showing invented counts.

All-time outfit-event totals and summed item wears exclude undone events and include valid removed-garment history. One outfit adds three item memberships, or four with a jacket. Group bars and an equivalent labelled table show the same all-time item counts. Most/least-worn lists show up to five active items; ties use name then ID. Least worn includes zeros; Never worn highlights only active zero-count items, expandable beyond the first five. An account with clothes but no events is a genuine zero/empty-history state. An account with all garments removed retains lifetime history and has empty current lists.

History preserves each event's saved local date/timezone and garment labels/tags. Removed garments are labelled. It uses representative existing catalog images selected from event-time type/color, with a labelled placeholder for unknown catalog metadata and Retry photo for a broken asset. It never uses copied private photos or signed URLs. Active lists use current names, so edits do not rewrite old event meaning. The page has no history editing, retrospective entry or date-range picker.

Results stay owner-bound in memory, are discarded/aborted on account switches and reload on route revisit or tab focus. Paging cannot combine incompatible snapshots; a changed view asks for a full refresh. Failed reads are distinguished from zeros, and an existing last-loaded view is labelled as such during recovery. Missing schema shows a setup message. No statistics cache enters visitor storage.

## Manual browser checks

**Available before migration:** open `http://localhost:3000/statistics` while signed out: see sign-in information and no personal totals. Verified members see Statistics navigation and a database-setup message with recovery; wardrobe/outfit data is unchanged.

**After migration, using `http://localhost:3000`:**

1. Sign in, open `/statistics` and inspect **All time**. With no saved wears, both totals are zero and the empty-history explanation links to Suggest outfits. With saved wears, totals and group/table counts reflect actual events; outfit events and item wears are labelled separately.
2. Keep `/outfits` open in another tab. Suggest outfits, optionally favorite one and select I wore this. On Statistics, refocus/refresh: totals increase by one outfit event and three item wears (four for a jacket). Use that event's still-visible Undo in the Outfits tab, then refocus Statistics: totals reverse once. Undo notices remain the existing temporary Outfits notices, not a new history-editing control.
3. Wear a garment, then edit its name/tags or change Profile timezone. Current lists use current labels, while history keeps the original labels/date/timezone. Remove the garment through Wardrobe: lifetime totals/history remain, Removed from wardrobe appears, current rankings exclude it and private photos are not revived. Previously applied photo cleanup behavior remains in force.
4. With more than 20 events, use Show more history. Newly appended events are distinct and keyboard focus moves to the first new heading. Change wear/wardrobe data in another tab before requesting another page: refresh the changed snapshot rather than silently mixing histories.
5. Temporarily block `/api/account/statistics` in DevTools or go offline, then Refresh statistics. See a clear failure and Retry statistics, with a labelled last-loaded view if one exists. Reconnect and retry. A genuine zero account must not be used as a fallback for failure. Block a catalog asset: history offers an accessible image fallback/retry.
6. Use keyboard Tab/Shift+Tab/Enter/Space, reduced motion and desktop/mobile widths including 320 pixels. Expand Never worn and use the equivalent group table. Buttons remain reachable, focus visible and content clear of mobile tabs without horizontal scrolling. Sign out/switch accounts: no former owner's history or late responses appear. Physical-phone release checks remain #21.

## Automated checks and separate approval

`npm.cmd run test:statistics:db` applies the necessary migrations to a disposable local `postgres:17-alpine` container with no network, host volume or hosted credentials. It verifies summaries, jackets, zero counts, 20-event paging, snapshots, Undo, current/historical edits/removal, dates and owner/anonymous/unverified denial; existing photo/preference/wear/wardrobe/import SQL suites also run. Unit/component tests verify contracts, count validation, rankings, pagination, tab refresh, owner A→B→A cancellation, keyboard focus, image placeholders and empty/setup/error recovery. Normal source/build/visitor/auth checks remain required.

`npm.cmd run test:statistics:live -- --list` discovers eight desktop/mobile journeys without running setup. Execution needs the new migration and separate approval for **two temporary journal-tagged Clerk development identities; synthetic catalog wardrobe, outfit, preference and wear/membership/receipt rows; and one generated PNG per relevant journey with temporary photo rows/objects in the existing private `wardrobe-photos` bucket of the named test project**, followed by cleanup of only those fixtures. The media scenario proves removed private photos do not reappear in history. No personal wardrobe/photo or external image processing is used. Automatic traces/video/failure screenshots are disabled; explicit visual screenshots contain synthetic sample data only.

The eight journeys cover log/favorite → totals → Undo revalidation; 25-event history/paging and fixed labels/dates after edit/removal/private-photo cleanup; owner/foreign cursor/anonymous/altered/genuinely expired denial and account switching; empty/error/image recovery, expanded zero-wear lists and desktop/mobile keyboard/reduced-motion visual review. Unverified identity denial has local API/SQL coverage; it is not claimed as new hosted evidence.

Only after migration confirmation and explicit fixture authorization:

```powershell
$env:STATISTICS_TEST_FIXTURES_APPROVED = '1'
npm.cmd run test:statistics:live -- --workers=1
Remove-Item Env:STATISTICS_TEST_FIXTURES_APPROVED
```

The flag is an execution guard, not authorization. The user explicitly approved this scope on 7 December; #17's wear-fixture permission was not reused. All eight distinct desktop/mobile journeys passed across the complete and focused runs. Two test-only locator errors were corrected without weakening assertions: the Never worn button changes its label after expansion, and Next.js also has a route-announcer alert outside the page. Focused visual reruns additionally wait for completed retry/refresh before capture; both passed. Synthetic desktop and 320-pixel mobile summary/history captures were inspected. No fixture journal remains; scoped rows, accounts and private image objects were cleaned after every run.

Cleanup retains guarded identities/journal if any rows/objects remain; use `npm.cmd run test:account:cleanup` to resume. The user's existing “ship it” authorizes PR delivery after verification. No remaining setup/fixture approval is needed for #18. Production migration, deployment and #21 physical-phone acceptance remain separately authorized release work.
