# Outfit preference setup and checks

FEEDBACK-01 (#16) is implemented locally on `feat/16-outfit-preferences`. The user applied its migration to the isolated test project on 3 December and approved temporary service fixtures. All eight core service journeys and two focused keyboard/visual checks passed with cleanup. The implementation is ready for delivery review; commits have not been pushed or merged. The [execution record](../plans/FEEDBACK-01-plan.md) owns actual results, the focus fix and remaining release limitations.

## Manual migration

Target only the user-designated disposable test project **`aghsipccmufzdtqwzxey`**, with the existing Clerk development integration/verified-email claim and applied account/import/wardrobe/photo setup. No new environment secret, provider, bucket or dependency is required.

The named test project already has this migration. **Do not rerun it there.** For a separately authorized new environment:

1. In that Supabase project's **SQL Editor → New query**, paste the entire [202612020001_outfit_preferences.sql migration](../../supabase/migrations/202612020001_outfit_preferences.sql).
2. Run it **once**, including `begin`/`commit`. Success normally returns no rows. Do not rerun previous migrations or pieces of this script. If it fails, retain the error for diagnosis.
3. Refresh the local app (restart `npm.cmd run dev` if needed), sign in and open <http://localhost:3000/outfits>. Suggest outfits from a complete wardrobe.

The migration adds owner-scoped `outfits`, `outfit_items`, `outfit_preferences` and `outfit_preference_mutations` with RLS, composite owner relationships and authenticated list/save RPCs. Existing wardrobe rows, photos and preferences from other features are not rewritten. New outfits default to neutral. Neutral has no preference row; its outfit revision and minimal retry receipt remain so an old retry cannot overwrite a newer choice. Removed clothing keeps historical outfit identities but cannot qualify for new suggestions. Account deletion must remove preference receipts/preferences/memberships/outfits before wardrobe/profile data.

Before this migration, account suggestions still work with empty preferences and an accurate saving-unavailable notice; the controls are unavailable. Other preference-read failures are shown as errors rather than silently treating saved choices as neutral. Visitors always retain up to three suggestions and have no feedback controls.

## Browser checks after setup

Use `/outfits` with a verified test account and a top, bottom and shoes:

1. Suggest → **Favorite**. The heart becomes selected, Saving preference is temporary, and confirmed results put that eligible outfit first. Reload and suggest again: the saved choice remains.
2. Select Favorite again: both buttons become unpressed and the state is **No opinion**. Select **Not for me**: the outfit disappears by default. Turn on **Show disliked** and, if necessary, Show more: disliked results appear last. Select Not for me again to clear it.
3. Change season/formality. Favorites never override these filters. Remove a constituent garment: its saved combination cannot return. Editing tags/replacing a photo preserves the garment's identity and its preference, subject to eligibility.
4. With enough combinations, confirm six initially and up to four more, never more than 10. Changing a preference after loading more refreshes the visible pages without duplicates; a changed snapshot from another tab asks for fresh suggestions.
5. Simulate a failed/offline save: clothing/filters remain, the last confirmed state is restored after revalidation, and an ambiguous failure offers **Retry preference save**. Retry must not duplicate/reapply an old choice. A conflicting tab edit asks you to review the latest choice before selecting again.
6. Use Tab/Shift+Tab/Space/Enter with reduced motion at desktop and phone widths. Pressed state and visible text identify the choice without color alone; all actions remain reachable. A card hidden by dislike moves focus to the results heading. Sign out/switch accounts: no former account's saved choices or pending responses appear.

The limit applies after eligibility/grouping: with more than 10 eligible favorites/neutral outfits, a disliked outfit may remain beyond the best-10 cap even when revealed. Show disliked does not expand the allowance. Wear logging and statistics remain separate issues. Physical-phone release checks previously deferred by the user remain tracked in #21.

## Automated service checks and separate approval

`npm.cmd run check`, `npm.cmd run build` and `npm.cmd run test:e2e` verify source and credential-free visitor/worker regressions. `npm.cmd run test:account:entry` checks signed-out/altered-token denial on the real app routes without creating preference fixtures. `npm.cmd run test:preferences:db` applies the necessary migrations to a disposable local network-isolated PostgreSQL container and tests ownership, revisions, rollback, neutral/replay, removals and concurrent writes. None applies hosted schema.

`npm.cmd run test:preferences:live -- --list` discovers the core and focused visual journeys without running setup. Execution needs an approved scope for two temporary journal-tagged Clerk development identities and synthetic catalog wardrobe/outfit/preference/receipt rows in the named Supabase test project, followed by cleanup of only those fixtures. The user explicitly approved this scope on 3 December; the earlier photo-test permission was not reused. No personal photos or Storage mutations are needed. Automatic traces/video/failure screenshots are disabled. Focused visual checks explicitly capture synthetic sample controls/page layouts; real-user data must never be used.

Eight core journeys passed persistence/switching/reveal/filtering, lost-response receipt replay, anonymous/cross-account/altered/genuinely expired denial, stale revisions, removals and owner switching. Unverified identity denial is covered by the local API/SQL checks; it is not claimed as new hosted evidence. Two additional desktop/mobile checks passed keyboard focus/activation, selected styling, touch targets and reduced-motion/320-pixel layout. Actual sample-only card/page screenshots were inspected. The review found and fixed reveal-checkbox focus loss while refreshing results. New-table deletion precedes wardrobe/profile/identity cleanup; all completed runs cleaned up their temporary rows/accounts and removed the journal. Interrupted cleanup retains the journal and identities for `npm.cmd run test:account:cleanup`. These are Chromium/emulation results; physical-phone and other release accessibility/browser checks remain separate.

After the manual migration and explicit fixture authorization only:

```powershell
$env:PREFERENCE_TEST_FIXTURES_APPROVED = '1'
npm.cmd run test:preferences:live
Remove-Item Env:PREFERENCE_TEST_FIXTURES_APPROVED
```

The flag is an execution guard, not authorization. Isolated-project and Clerk-development guards still apply. No push/main merge, production migration or deployment is included in #16's implementation approval.
