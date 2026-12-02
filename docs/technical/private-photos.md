# Private photo setup and checks

PHOTO-01/02 (#14/#15) is implemented on `feat/15-private-photos`, stacked on `feat/14-photo-review`. The user-applied test-project migration is working, and all eight explicitly approved desktop/mobile service-backed journeys passed with fixture cleanup. The user confirmed the manual flow and deferred physical-phone checks until deployment; those remain release acceptance work. See the [approved plan and verification record](../plans/PHOTO-flow-plan.md) and [model provenance](../assets/photo-processing.md).

## Manual Supabase setup

Target only the user-designated disposable test project **`aghsipccmufzdtqwzxey`**. Its dashboard's main/production label does not authorize changes to another project. Existing Clerk integration, verified-email claim, publishable key and the three applied account/import/wardrobe migrations stay prerequisites. No new environment secret or Supabase Auth provider is required.

The named test project already has this setup. Do not rerun it there. For a separately authorized new environment:

1. Open that project's **SQL Editor**, then **New query**.
2. Paste the entire [202611240001_private_photos.sql migration](../../supabase/migrations/202611240001_private_photos.sql). Run it once, including its `begin`/`commit`. Do not rerun the previous migrations or manually create the bucket first.
3. Expect successful execution with no returned rows. Confirm Storage contains **wardrobe-photos**, marked **Private**. Keep it private; this migration defines its policies.
4. Restart the local app with `npm.cmd run dev`, sign in at <http://localhost:3000/sign-in>, then open `/wardrobe`.

The migration adds operation/media/cleanup tables with verified-owner RLS, an optional wardrobe photo relationship, save/cleanup RPCs and the private PNG-only 10 MiB bucket with exact owner/operation object policies. It replaces the active wardrobe-list function to include photo references and cleanup status. It does not delete existing clothing or expose a public bucket. It is not an idempotent script: if execution fails, retain the error for diagnosis rather than rerunning fragments.

## Data lifecycle and privacy

- Browser validation accepts actual JPEG/PNG/WebP content, rejects animation, limits input to 10 MiB/25 MP, corrects orientation and re-encodes at a maximum 1600-pixel edge. Browser inference runs locally using lazy self-hosted model/runtime assets. Use original means the sanitized original, with its background retained.
- Saving stages two PNGs directly to private Storage, avoiding app-server request-body limits. The server independently decodes, validates, strips metadata, checks hashes and derives original/selected/thumbnail assets before the database activates the garment. Originals and the selected result remain private while the item is active; thumbnails are at most 400 pixels. Failed saves never activate incomplete items.
- Replacement preserves item ID and old media until the new save commits. Removal clears the active media pointer, queues private original/selected/thumbnail deletion and preserves the historical clothing row. History must use catalog imagery or a placeholder, never copied private photos.
- Upload operations have a 15-minute pending lease. Expiration makes abandoned uploads eligible for cleanup; it does **not** promise automatic deletion after 15 minutes. Saves, removals and the explicit **Retry photo cleanup** action attempt owner-scoped cleanup. Network failures leave a visible retry notice after refresh. No scheduled cleanup service is provisioned here.
- Staging cleanup only deletes the two staging objects. Completed operation receipts retain item/operation identity and a fingerprint for safe retry; copied garment data and source hashes are cleared on commit. Abandoned cleanup deletes its draft operation. Account-deletion work must remove these objects/relationships and receipts before deleting the account profile.
- Reads reauthorize the current verified owner and active item, validate hashes and return sanitized PNG with `private, no-store, max-age=0`, `Vary: Cookie, Authorization` and `nosniff`. Private images use in-memory blob URLs, revoked on unmount/pagehide and reauthorized after persisted back navigation. They do not enter Next's image optimization cache or visitor storage. No signed URLs are issued. This does not revoke files a user has already downloaded.

## Browser checks

Available before the migration: visitor Quick-add/Outfits still work; visitors have no Upload photo action. In a configured verified account, the editor can process and review a local sample, but Save reports missing photo setup and retains the photo/tags. Use a sample garment rather than a private photo until hosted verification is complete.

After applying the migration, use <http://localhost:3000/wardrobe>:

1. Sign in → **Upload photo**. Choose one JPEG/PNG/WebP, confirm Group → Type, named color, formality and seasons. Inspect the cutout, **Compare original**, **Retry background removal**, and **Use original**. A failed processor must never claim a successful cutout.
2. Save. Only confirmed success shows **Add another**. Choose Done, reload: exactly one garment with your chosen photo and tags remains. Original backgrounds stay visible when selected; color tags do not recolor personal images.
3. Try an unsupported/oversized file, reselect during processing, and cancel. Previous tags remain; late processing cannot replace the newer selection. Closing a dirty editor asks whether to discard it.
4. Use **Replace photo**. Confirm saving retains one garment and its identity. Simulate an offline save: the old saved photo stays available and the draft remains retryable. A change in another tab requires explicit latest-version review before replacement.
5. Remove the garment. It disappears from active wardrobe/suggestions. If cleanup fails, reconnect and use **Retry photo cleanup**; other clothing remains intact.
6. Sign out, sign into a second test account, reload and navigate Back/Forward. No first-account photo should appear. Repeat at phone width and on a physical phone; use Tab/Shift+Tab/Escape and confirm focus, scrolling, the keyboard and Save/Cancel remain usable.

Physical Android/iPhone inference speed, memory, first-network download and difficult-garment preservation remain manual acceptance evidence. Desktop mobile emulation does not establish those results. Feedback/wear actions belong to later issues and are not part of these photo checks.

## Automated checks and separate hosted approval

`npm.cmd run check`, `npm.cmd run build`, `npm.cmd run test:e2e`, `npm.cmd run test:account:entry` and `npm.cmd run test:photos:db` provide local verification. The SQL suite uses a disposable network-isolated PostgreSQL container with a simulated Storage table; it does not prove hosted Storage API behavior.

`npm.cmd run test:photos:live -- --list` only discovers eight prepared desktop/mobile journeys. It does not run setup or create data. Actual execution requires separate approval for two journal-tagged temporary accounts in the existing Clerk development instance and synthetic PNGs/rows in the named Supabase test project. The suite covers lost-response retries, partial saves, replacement/removal/abandonment cleanup, own/cross-owner/anonymous/altered/expired access and account-switch/cache behavior. It disables traces/video/screenshots; no private data or tokens belong in output. Each test resets only its dedicated fixture owners, and teardown cleans their media/rows before identities. Interrupted cleanup retains the journal and identities for `npm.cmd run test:account:cleanup`.

Only after approval and the manual migration:

```powershell
$env:PHOTO_TEST_FIXTURES_APPROVED = '1'
npm.cmd run test:photos:live
Remove-Item Env:PHOTO_TEST_FIXTURES_APPROVED
```

The environment flag is an execution guard, not a substitute for authorization. Existing isolated-project/Clerk-development configuration guards still apply. The approved run passed all eight journeys in 5.4 minutes and removed its temporary media, rows, accounts and journal. Valid app API probes use browser-issued tokens with the permitted origin; altered/expired probes use independent cookie-free request contexts. The actual tests verify private/no-store reads and no prior-owner photo after account switching/refresh/back navigation. This is Chromium evidence, not proof for every browser's cache behavior. Physical Android/iPhone, first-network/memory/quality and assistive-technology checks remain deferred release work.
