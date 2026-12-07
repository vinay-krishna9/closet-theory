# Personal Stylist — MVP Architecture

Status: planning specification for review · 7 November 2026

This document records agreed architecture decisions and proposes implementation details. It does not authorize scaffolding, provisioning, migrations against live services or deployment. Any product behavior explicitly marked unresolved needs a decision before its implementation.

## 1. Document ownership and placement

Place this file at `docs/technical/architecture.md` in the application repository.

Documentation layout:

```text
AGENTS.md
design.md
docs/
  README.md
  product/       MVP scope, user flows and product decisions
  technical/     Architecture and implementation boundaries
  plans/         Delivery and feature execution plans
  records/       Delivered features and verification evidence
  assets/        Catalog provenance and preparation
  reviews/       Visual review pages and supporting media
```

[MVP requirements](../product/MVP.md) define release scope. [User flows](../product/user-flows.md) define journeys, [design.md](../../design.md) defines visual and interaction rules, and [AGENTS.md](../../AGENTS.md) defines the development workflow. Update references when moving documents. If an older document conflicts with a later agreed product decision, identify and reconcile the conflict rather than silently implementing the older behavior.

## 2. Confirmed direction

| Area | Decision |
| --- | --- |
| Application | Next.js App Router, TypeScript, Tailwind |
| Shared controls | shadcn/ui, styled to `design.md`; Lucide outline icons |
| Authentication | Clerk; Google and email/password |
| Database | Supabase Postgres |
| Photos | Private Supabase Storage |
| Hosting | Vercel; eligible free plan initially, subject to actual plan terms and limits |
| Image processing | Attempt background removal in the browser; validate feasibility early on mobile |
| Outfit engine | Deterministic rules, separate from UI, persistence and image processing |
| Visitor state | React shared context/reducer plus browser persistence; Redux deferred |
| Package manager | npm |
| Tests | Vitest, React Testing Library and Playwright; verify installed-version compatibility |

Use local/isolated development and test data. Production is a separate environment. No test runner may target production. Exact hosted staging requirements remain a setup decision; a separate paid project is not implicitly approved.

## 3. Runtime boundaries

```text
Browser
  ├─ Public pages and quick-add catalog
  ├─ Visitor selections in local browser storage
  ├─ Deterministic visitor outfit generation
  ├─ Image preview and background-removal worker
  └─ Clerk sign-in/session UI
       │ authenticated requests
       ▼
Next.js server
  ├─ Verify Clerk identity and validate inputs
  ├─ Execute wardrobe, preference, import and wear operations
  ├─ Issue narrowly scoped media upload/read authorization
  └─ Use the shared outfit engine for account suggestions
       │ owner-scoped access
       ▼
Supabase
  ├─ Postgres with owner-based row-level security
  └─ Private media storage with owner-based access policies
```

Clerk is the authentication authority; do not introduce a second Supabase Auth login. Supabase supports Clerk tokens for data/storage authorization. Configure and test the integration before account/private-data feature development; foundation and visitor features do not require this integration. Store the Clerk subject as a text owner identifier, not an assumed Supabase Auth UUID.

Proposed default: personal data operations go through server actions/routes using the verified user's Clerk token, preserving database row-level security. Validate authorization inside each operation, not only in navigation or route middleware. Direct browser-to-storage transfer is allowed only with narrowly scoped authorization; no unrestricted storage credentials reach the browser.

Use elevated server credentials only for narrowly defined maintenance/cleanup operations that require them. They bypass normal row-level protection, so they are not the default application data-access path.

## 4. Visitor and account state

### Visitor

Current VISITOR-01 implementation: static typed catalog data in `src/features/onboarding/`, pure selection rules and context/reducer in `src/features/wardrobe/`, and a client provider in the server root layout so Home/Quick-add/Wardrobe navigation retains selections. VISITOR-02 restores selections after client hydration and saves completed item changes to the versioned `closet-theory.visitor-wardrobe` localStorage key. The first shipped envelope is `{ version: 1, items }`; its decoder validates unknown JSON and reconstructs only allowed fields before use. Stable IDs, order and intentional duplicates are preserved. Unsupported versions or corrupt data remain untouched until explicit confirmed reset, with in-memory browsing available. Read/write/quota failures are contained and disclosed. Write failure offers retry with the current items; failed clearing warns that old saved items may return. External changes pause automatic writes and offer reload or explicit keep/save. Before each automatic save, the stored value is compared with the last read/written value to catch a pending storage event. This is conflict detection, not transactional cross-tab merging. Search/filter state remains in memory. See the [VISITOR-02 execution record](../records/VISITOR-02-plan.md) for verification. The user-approved v2 catalog uses public AI-generated studio sources with locally prepared cutouts, protected-detail masks and color derivatives. Preparation runs before shipping; see [catalog assets](../assets/catalog-assets.md) for provenance and earlier photographic credits. Visitor clothing remains browser-local. ACCOUNT-01 separately adds verified Clerk sessions and owner-scoped Supabase profile persistence; see [account setup and verification](account-development.md). Private-media integration remains deferred.

- No separate demo account, prefilled wardrobe or personal-photo upload.
- Visitors select catalog garments and named color variants they actually own, then request suggestions.
- Persist only catalog references, selection IDs, editable tags and schema version in browser storage. Do not persist personal photos or application-managed authentication tokens there.
- Each selection receives a stable local ID. Catalog imagery is referenced, not copied into browser storage.
- Load storage on the client after hydration. Handle invalid/outdated records and unavailable storage gracefully; in-memory use should still work with an explanatory notice.
- Visitors cannot save outfit preferences or wear events. Do not fabricate personal statistics.

### Account

- Supabase is the source of truth for the personal wardrobe, preferences and wear history; avoid maintaining an independent long-lived copy in a global UI store.
- Verify session state on the server. Do not trust a user ID submitted in a request as authorization.
- Use public catalog data for shared sample imagery. A personal item still has its own identity, independent of the catalog template.
- Sign-out clears account-specific client caches and pending sensitive UI state and starts a fresh visitor wardrobe. Do not restore a previous account's data on back navigation.

## 5. Proposed logical data model

OUTFITS-02 (#31) uses `POST /api/account/outfits` to load the verified owner's active wardrobe via the existing RLS-preserving boundary and run the shared deterministic engine. Requests accept only owner guard, validated season/formality filters and page values. Each page (six initially, then up to four, capped at the best 10) recomputes the bounded ranked set and checks a SHA-256 snapshot of algorithm version, owner, complete normalized items/revisions and filters. Client garment IDs, preferences and history are not accepted. WEAR-01 loads genuine non-undone item/outfit last-worn history with a server UTC-day freshness clock; history, counts and clock join the snapshot. FEEDBACK-01 adds saved preferences and snapshot-safe reveal state. Responses are private/no-store; client results stay in memory and are invalidated/aborted on owner, wardrobe or filter changes. Visitor generation remains in its worker with the three-result policy. See [checks and limits](../plans/OUTFITS-02-plan.md).

WARDROBE-01 (#13) implements account catalog CRUD through `/api/account/wardrobe` and a keyed, memory-only account provider. Verified server identity and owner RLS protect list/mutation RPCs. A revision rejects stale edits; owner-scoped operation receipts make identical retries stable. Import completion and window focus revalidate active clothing; owner switches abort requests and discard private state. Removal retains the item ID with `removed_at`. No account garment/token is written to visitor storage. The third migration is locally tested and was manually applied by the user to the test project, with manual CRUD/sync confirmation and eight passing hosted desktop/mobile recovery and API/RLS isolation journeys; see [implementation and verification](../plans/WARDROBE-01-plan.md). Future account deletion must remove `wardrobe_mutations` before item/profile rows.

This is a logical model, not migration-ready SQL. Exact column types, indexes and constraints are finalized in the approved database setup plan.

| Table | Purpose and important fields |
| --- | --- |
| `catalog_types` | Group, type, labels and editable default tags; e.g. Bottoms → Jeans |
| `catalog_variants` | Type reference, named color, color value, sample asset reference and licensing/source metadata |
| `wardrobe_items` | ID, owner subject, optional catalog variant, display name, group/type, color, normalized applicable customizations (neckline/collar, sleeves, pattern), formality, seasons, image source and active/removed state |
| `item_media` | Owner/item reference, private original/cutout/thumbnail paths, processing and cleanup state; never permanent public URLs |
| `outfits` | ID, owner subject, stable combination hash and timestamps |
| `outfit_items` | Outfit/item references and slot; ownership must agree across the relationship |
| `outfit_preferences` | Owner/outfit reference and favorite/neutral/disliked value; no separate favorite flag |
| `wear_events` | ID, owner, optional outfit reference, worn timestamp/local-date context, idempotency key and Undo state |
| `wear_event_items` | Wear event/item references and minimal historical labels/type/color/catalog fallback information |
| `visitor_imports` | Owner, import key, payload fingerprint, completion state and imported-item mapping |

No duplicate authentication database is needed. Add owner-scoped account settings for the agreed saved IANA timezone, initialized from the device and editable in Profile.

### Relationships and invariants

- Every personal row belongs to one Clerk subject. Relationship writes must enforce matching ownership, not merely check that IDs exist.
- Catalog records are public-readable; normal users cannot edit the shared catalog or promote personal photos into it.
- Account item IDs remain stable when replacing a sample photo with a personal photo or editing tags.
- An outfit identity derives from canonically sorted item IDs, scoped to its owner. Enforce uniqueness on owner plus combination hash. Do not persist every possible generated combination unnecessarily; persist an outfit when feedback or wear history needs durable identity.
- A preference belongs to exactly one owner/outfit pair. Absence of a row means neutral. Setting favorite replaces disliked, and vice versa; clearing returns to neutral.
- Wear item membership is recorded at logging time. Historical labels can survive later item edits/removal. Do not store private photo snapshots in historical records.
- Avoid independently editable wear counters. Derive initial MVP counts from valid wear events and membership rows; introduce cached aggregates only with consistency rules if measurement justifies them.

## 6. Clothing taxonomy and recommendations

FEEDBACK-01 (#16) adds local owner-scoped `outfits`/`outfit_items` identities, `outfit_preferences` and retry receipts. Identity is the existing sorted-item-ID JSON contract; neutral removes the preference row but preserves optimistic revision/receipt history. Private GET/POST boundaries validate ownership/membership, origin and receipts. Account generation loads saved preferences into the existing engine, with Show disliked and versions in page snapshots; filtering/removal still precedes grouping and the best-10 cap. WEAR-01 supplies owner-scoped last-worn history and invalidates loaded pages after log/Undo. The user-applied test migration, eight core service journeys and two focused keyboard/visual checks passed with cleanup; FEEDBACK-01 was merged through PR #38. See [setup, lifecycle and evidence](outfit-preferences.md).

Launch types: Tops → T-shirt, shirt, sweater; Bottoms → jeans, chinos, shorts; Shoes → sneakers; Outerwear → simple jacket. Each complete outfit needs one top, one bottom and shoes. A jacket is optional. Catalog defaults and uploaded-item confirmations use the same vocabulary.

Use a pure TypeScript module that accepts normalized items, filters, preferences and wear history and returns ordered outfit candidates with rule-derived reasons. Inject the current date/time rather than reading it invisibly inside scoring functions.

1. Exclude removed/unavailable items and apply active season/formality eligibility.
2. Generate valid top/bottom/shoe combinations and optional outerwear under the agreed policy.
3. Calculate style compatibility and freshness using separately testable rules.
4. Group eligible favorites first, neutral next, and disliked last only when revealed.
5. Use deterministic ranking and a stable combination-identity tie-breaker within groups.
6. Apply the caller's access policy to the ranked candidates. Visitors receive up to three results and an account prompt when further matches exist. Account users receive six-result pages with distinct Show more results. Preserve filters and the actual number of available matches.

Use the same engine for visitor and account flows; visitors have empty persistent preference/history inputs. Rankings and IDs remain internal. Garment-derived decorative canvas colors must not change matching scores.

ENGINE-01 is implemented locally in `src/lib/outfits/`. `generateOutfits` validates normalized input, applies eligibility, streams combinations and returns ordered candidates with structured reasons and generation diagnostics. `toOutfitItems` in `src/features/wardrobe/outfit-items.ts` adapts the current wardrobe model, including restored version-1 selections. All catalog imports in the engine are type-only. Its matching rules use named metadata independently of image processing and UI tint.

The current defaults allow 50,000 base/jacket evaluations and retain 240 generated candidates, with eligible supplied favorites evaluated separately and preserved outside that pool. Diagonal traversal and bounded retention spread consideration across tops and bottoms. Diagnostics distinguish incomplete searches, incomplete jacket evaluation, pool truncation, missing groups and hidden disliked results. `getOutfitPage` returns stable slices of up to six results from one request snapshot. The caller must use a fresh snapshot after wardrobe/filter/preference/history changes.

Visitor allowance revision, approved 17 November 2026. OUTFITS-01 applies a three-result presentation limit inside the worker before returning candidates to the visitor view, with an account prompt only when further retained matches exist. The generic engine paging helper supports the account journey. Visitor allowance does not add preference/history persistence or change the browser storage schema. Account availability comes from the actual authentication integration. Until it is available, the shared account notice accurately describes its upcoming status.

Style combines color/formality/pattern components with maxima 40/40/20. Freshness averages known item/combination recency, saturates after seven days and adds at most three points. Diversity can reorder within a three-style-point window inside each preference group. Technical constants remain tunable against representative examples. See the [execution record](../plans/ENGINE-01-plan.md) for API details, measured behavior and verification limits. OUTFITS-01 is implemented locally in `src/features/outfits/`. It generates on explicit submission, binds responses to wardrobe/filter snapshots, cancels obsolete work and terminates stalled workers after 15 seconds. The route waits for visitor restoration, permits memory-only use when storage fails and invalidates obsolete results after item/filter changes. Quick-add validates its optional group query for targeted missing-category recovery. The shared account-access notice supplies the shell and result-panel entry points. See the [OUTFITS-01 execution record](../plans/OUTFITS-01-plan.md) for actual browser checks and limitations.

## 7. Retry-safe visitor import

Signup and sign-in to an existing account automatically import selected visitor catalog clothes. Explain this before authentication; there is no extra choice dialog.

Proposed implementation:

1. Retain a versioned visitor payload and stable import/selection IDs through the auth redirect.
2. After authentication, send it to an authenticated server operation. Validate catalog variants and tags; derive ownership from the session.
3. Persist the import and corresponding wardrobe items transactionally, using uniqueness constraints to prevent retry duplicates.
4. Return the completed mapping; clear imported browser selections only after confirmed persistence.
5. If import fails after successful signup, keep the account and local payload, and offer retry. Do not repeat account creation.

Import idempotency is separate from semantic matching. Skip an exact active catalog-configuration match (including applicable customizations), keeping the existing item. Broader type/color similarity only triggers a warning for user-driven additions; do not silently merge distinct configurations or overwrite personal photos. See product-decisions.md.

## 8. Photo lifecycle

PHOTO-01/02 implements this flow locally. Browser validation/orientation/metadata removal precedes lazy single-thread U2Netp inference in a dedicated worker; the user confirms tags and cutout/original choice. Owner-keyed account UI stages private PNGs using the Clerk token, then thin `/api/account/photos` begin/finish routes validate and activate complete assets transactionally. `photo_operations`, `photo_media` and `photo_cleanup` are the concrete implementation of the earlier proposed `item_media` map. Private read delivery reauthorizes owner/active item, validates hashes and returns no-store PNG; client blob URLs stay in memory and are revoked on pagehide/unmount. No signed URLs or external inference provider are used.

The user applied `202611240001_private_photos.sql` to the named isolated test project. All eight approved real-service desktop/mobile journeys passed, including Storage isolation, expired/altered-token denial, lifecycle recovery and private-image account-switch/cache behavior; fixtures were cleaned up. Pending operations have a 15-minute lease; cleanup is owner-triggered after save/removal or explicit retry, not a scheduled deletion guarantee. Replacement preserves old images until commit, then queues cleanup. See [setup, retention, manual checks and security evidence](private-photos.md) and the [linked execution record](../plans/PHOTO-flow-plan.md). Physical-phone feasibility is deferred by the user until deployment under #21; production release/deletion/browser revalidation remain separate gates.

Browser processing: select one garment → validate/decode safely → correct orientation and sanitize metadata → attempt background removal → preview → confirm group/type, color, formality and seasons → save.

- Lazy-load processing code and use a worker when supported. Early feasibility work must test mobile speed, memory, image quality, model download size, license and unsupported-device fallback.
- Keep Retry, Use original and Choose another photo available. Users explicitly choose original fallback; processing failure must not erase tags or block that path.
- Revalidate persisted files server-side. Do not trust a client claim that a file is safe or metadata-free.
- Use private owner-scoped paths and alpha-capable output for cutouts. Store paths/asset IDs rather than expiring signed URLs in database records.
- Proposed persistence sequence: create a pending operation → authorize uploads → verify required assets → commit active item/media references. Database and object storage are not one transaction; track abandoned operations and retry cleanup.
- Keep the previous item image active until replacement succeeds. Remove obsolete files only after the new reference is committed.
- Avoid logging media contents, private paths with identifying context or signed URLs. Authorized media delivery and caching must be tested for cross-account leakage.

Image format/size limits and processing timeout in `design.md` remain implementation defaults to validate in the feasibility work. No external processing provider is approved; if browser processing proves unsuitable, present alternatives for a decision.

## 9. Removal, history and account deletion

Agreed item-removal behavior:

- Mark the personal item removed and exclude it from new suggestions, including favorited combinations that require it.
- Preserve existing wear history and stable historical item identity. Label the garment Removed from wardrobe where appropriate.
- Delete the personal original, cutout and derivatives. Use an existing matching catalog image for historical display, or a generic labelled placeholder if no suitable match exists.
- Never add personal items/photos to the shared catalog. History references a shared template without changing catalog ownership.
- Lifetime wear totals include valid historical events involving removed items. Current most/least/never-worn lists include only active wardrobe items.

Proposed removal sequence: authorize → mark removed and suppress personal-photo delivery → queue/retry object cleanup → retain only minimal historical records. Explain actual deletion/backup timing in privacy information. Short-lived URLs may remain usable until expiry; define appropriate lifetime and invalidation behavior rather than promising instantaneous revocation.

Replacing a personal photo with catalog imagery while keeping a garment active is distinct from deletion. The approved upload match flow offers catalog versus uploaded imagery after confirming tags and resolving existing-item similarity. Preserve one item identity and its history.

Account deletion is different from item removal: historical personal records must not be retained merely because item wear history is preserved. Coordinate deletion of Clerk identity, app data and private media with retry-safe cleanup. Recent authentication and explicit confirmation are required for deletion. Final backup retention and cleanup operations must be specified and validated before launch.

## 10. Wear logging, Undo and dates

STATS-01 (#18) adds a local verified-account Statistics route and private/no-store read adapter over a STABLE, owner/RLS-scoped read RPC. The prepared function-only migration reads derived lifetime event/item/group counts, current active garment counts and 20-event history pages from one statement snapshot. Cursor/snapshot validation rejects mixed pages after log/Undo/edit/removal. Current lists use current labels; history uses event-time labels/local dates and existing representative catalog imagery or a placeholder, never copied private photos. Account changes abort/clear in-memory results; route revisit/tab focus revalidates them. No counters, new tables, history editing or date-range picker are added. The user-applied test migration, eight hosted desktop/mobile journeys, synthetic member UI review and scoped fixture cleanup passed on 7 December. Delivery is authorized through PR #41 after required CI. See [statistics setup](statistics.md) and [actual execution evidence](../plans/STATS-01-plan.md).

WEAR-01 (#17) prepares owner-scoped events, event-time garment snapshots and retry receipts, with private GET/POST `/api/account/wears` adapters. Local SQL checks cover transactions, consistent derived counts and owner denial. The user applied its test migration and approved temporary wear fixtures on 5 December. All eight hosted desktop/mobile journeys passed, synthetic screenshots were inspected and temporary rows/accounts were cleaned; delivery was authorized with “finish #17” on 5 December; final CI/merge evidence is tracked in that issue. The client confirms each event separately and preserves retry identity for ambiguous saves/Undo; account changes abort and clear private state. Undo's ten-second visibility pauses for interaction and is not a server authorization deadline. See [setup, lifecycle and actual checks](wear-logging.md) and the [execution record](../plans/WEAR-01-plan.md). Statistics UI remains STATS-01.

- I wore this records today's wear immediately and offers Undo. Use an authenticated, idempotent server operation.
- Write the wear event and all constituent item memberships in one database transaction. Derive resulting stats consistently.
- Reject accidental repeat submissions using the same operation key; do not impose an unapproved rule that forbids multiple intentional wears in a day.
- Proposed Undo operation marks/reverses the same event atomically; all statistics exclude undone events. Retrying Undo must not subtract counts again.
- Pending failures show the actual saved state with a recovery action. Do not display a false successful log or Undo.

Agreed date rule: use saved account IANA timezone, initially from the device and editable in Profile. Store UTC timestamps plus event timezone/local date; preserve historical dates when settings change. Undo appears for 10 seconds after confirmed saving, pausing dismissal during interaction/focus. MVP logging is outfit-only. See product-decisions.md for accessibility and retry handling.

## 11. Security and environments

- Validate inputs and verify Clerk identity on every private server operation. Apply owner-aware row-level security and storage policies as defense in depth.
- Test anonymous access, cross-account reads/writes and relationship manipulation; hidden UI is not access control.
- Keep server credentials out of client bundles and source control. Maintain `.env.example` with variable names and placeholders only.
- Separate development/test/prod credentials and redirect URLs. Never seed tests with production users or photos.
- Use migrations in version control. Review changes and test locally before requesting permission to run anything destructive or against a live database.
- Apply reasonable request/upload limits and error logging without sensitive payloads. Define security/privacy operations needed for launch in the delivery backlog.
- Do not assume all public-looking provider keys are secrets, or that a public client key grants authorization; follow actual provider semantics and enforce policies.

## 12. Validation and delivery gates

The 10 November 2026 sequence allowed foundation/visitor work without service provisioning and placed SPIKE-02 afterward. Updated with user approval on 18 November: the harness has established Clerk/Supabase integration and two-account row isolation. Proceed with the real account journey (#11/#12/#13/#31); verify anonymous/cross-account/relationship/expired/altered-token denial on its actual operations before completing the relevant features. Complete private-media/cache checks using PHOTO-02 (#15), rather than requiring another prototype first. #4 remains open as the security evidence tracker and is a release gate through #20. See the [real account journey plan](../plans/ACCOUNT-journey-plan.md). Browser image-processing feasibility, including outstanding physical-mobile verification, remains a gate for personal photo processing. A failed feasibility check requires a reviewed alternative, not a silent stack change.

Required coverage includes deterministic scoring and grouping; import retries; cross-account isolation; upload fallback/cancellation; storage cleanup; wear logging and Undo; removed-item historical display; sign-out cache clearing; mobile/desktop and keyboard behavior.

Use Vitest for pure rules/integration checks, React Testing Library for meaningful component interactions, and Playwright for critical journeys. Verify actual setup compatibility. Relevant type checks, lint, tests and builds must run; report blocked checks honestly.

## 13. Next planning work

1. Resolve the explicitly flagged product edge cases; finalize the logical model into schema constraints and authorization policies.
2. Review the local document reconciliation: Clerk, the real visitor catalog, expanded clothing types and removal/history behavior now supersede older proposals. Validate the diff before closing PLAN-01.
3. Create `docs/plans/development-plan.md` with end-to-end milestones, dependencies, feasibility work and release gates.
4. Turn milestones into issues with behavior, scope, acceptance checks and dependencies. The repository is vinay-krishna9/closet-theory and the existing board is https://github.com/users/vinay-krishna9/projects/1; 21 issues have been created.

No paid services, repository commits or deployments are authorized by this document. Follow the user's approval workflow in `AGENTS.md` before implementation.

## Resolved PLAN-02 decisions

Follow [agreed product decisions](../product/product-decisions.md) for optional quick-add customization, exact matching versus similarity warnings, upload/catalog photo choice, season/formality/jacket rules, style-first diverse ranking, patterns, verification, timezone, Undo and visitor navigation. These decisions supersede older provisional wording; only technical defaults and implementation checks remain open.

Normalize customizations and defaults for exact matching. Store selections/customizations on personal or visitor items, not combinatorial shared catalog copies. Account writes require verified Clerk identity. Version catalog asset references so later template changes do not silently rewrite historical meaning; concrete versioning mechanics remain an implementation task.
