# Fase 3 — Profil Terpadu & Upload Media R2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement Cloudflare R2 direct uploads (Presigned PUT URL + browser WebP compression) and authorized Presigned GET URL reads, the unified role-aware `/profile` workspace (Designer profile settings, integrated portfolio section, verified client reviews, theme/sign-out; Client identity card & `/explore` Favorit shortcut), and the public `/designers/$designerId` gallery profile with Favorite bookmarking and `/apply/$designerId` CTA.

**Architecture:** Media schemas and scoped object-key generation live in `src/lib/schema/media.ts`, paired with browser canvas-to-WebP compression and direct R2 PUT helpers in `src/lib/media/image-compress.ts` and authorized R2 PUT/GET services in `src/server/services/media.ts` behind dynamic-import `createServerFn` wrappers in `src/server/functions/media.ts`. Isomorphic profile/portfolio/presence/review contracts live in `src/lib/schema/profile.ts`, backed by ownership-checked transactional CRUD and `reviews` SQL aggregations (joining `reviews.designerId` against `designer_profiles.userId`) in `src/server/services/profile.ts` and `src/server/functions/profile.ts`. Shared Base UI primitives (`input`, `textarea`, `label`, `dialog`) and `AppShell` (`max-w-4xl` on `/profile` with mobile `BottomNavigation`; `max-w-7xl` on `/designers/$designerId` without `BottomNavigation`) power both UI routes with `pendingComponent` skeletons and `errorComponent` retry boundaries.

**Tech Stack:** TanStack Start (`@tanstack/react-start`), TanStack Router (`@tanstack/react-router`), TanStack Form (`@tanstack/react-form` v1.33.5), Better Auth, Drizzle ORM (`drizzle-orm`), AWS SDK S3 Presigner (`@aws-sdk/client-s3`, `@aws-sdk/s3-request-presigner`), Zod v4, Base UI (`@base-ui/react`), Lucide React, Bun Test.

**Spec:** [`TASK.md`](../../../TASK.md) (Fase 3), [`PRD.md`](../../../PRD.md) (Sections 4.3, 4.9, 8, 10), [`DESIGN.md`](../../../DESIGN.md) (Sections 1, 2, 4, 5), [`AGENTS.md`](../../../AGENTS.md) (Rules 1, 2, 4, 7, 8, 9, 10).

## Global Constraints

- **Base UI (`@base-ui/react`) Only — Zero `asChild`:** Always use the `render` prop on Base UI components (`Button`, `DialogClose`, `DialogTrigger`); never write `asChild`.
- **Direct R2 Uploads & WebP Pre-Compression (`AGENTS.md` Rule 7, `PRD.md` Section 8):** Files never buffer through the Nitro server. Server functions issue scoped Presigned PUT URLs (`requestUploadUrlFn`), browser compresses portfolio/preview/chat images to WebP before PUT, and private assets (room photos, chat attachments, drafts, final deliverables) require authorization via `getPrivateAssetUrlFn` using `generateR2PresignedGetUrl`.
- **Server Isolation (`AGENTS.md` Rule 2):** `src/lib/*`, components, and `src/server/functions/*` top-level scopes must never import `db`, `getServerEnv`, `@/server/services/*`, `@aws-sdk/*`, or `drizzle-orm`; all `src/server/functions/*` handlers use dynamic `await import(...)`.
- **Unified Profile & Clean Photography (`PRD.md` Section 4.3, `DESIGN.md` Pillar 2):** Portfolio works are an embedded section inside `/profile` and `/designers/$designerId` (never a separate route/top-level nav tab). Never overlay pills, cover badges, or heart/save buttons on top of portfolio photographs — place `"Foto Cover"` tags and `"Simpan Favorit"` buttons in card metadata/footers beneath the image.
- **Verified Ratings & Zero Mock Metrics (`DESIGN.md` Rule 4):** Compute `averageRating` and `reviewCount` strictly from completed-order `reviews` rows matching `profile.userId`; display *"Belum ada ulasan"* when `reviewCount === 0`.
- **Container Geometry & BottomNavigation (`DESIGN.md` Section 4, `AGENTS.md` Rule 8):** `/profile` uses `maxWidth="focused"` (`mx-auto w-full max-w-4xl px-4 py-8`) and displays `BottomNavigation` on `< md`; `/designers/$designerId` uses `maxWidth="wide"` (`max-w-7xl`) and suppresses `BottomNavigation`.
- **Lint & Visual Discipline:** Zero emojis anywhere; follow all 6 `@shadcn/lint` rules in `eslint.config.js` (place custom input/dialog styles inside `src/components/ui/*`, never restyle shadcn components inline at call sites).
- **Quality Gates Before Every Claim:** `bun run build`, `bun run lint`, `bun test`, `bun x tsc --noEmit`, and client bundle isolation check.

## Review Focus

1. **Unscoped R2 Presigned PUT / GET oracle attack:** A `'client'` requesting `requestUploadUrlFn({ purpose: 'portfolio' })`, passing path-traversal filenames (`../other/pic.webp`), or requesting `getPrivateAssetUrlFn` for another user's order or a `delivery_final` key before `order.status === 'completed'` must be blocked with `FORBIDDEN` (`403`) or safe scoped server-derived object keys.
2. **IDOR portfolio mutations & cover-deletion orphan:** Designer A submitting `updatePortfolioItemFn`, `deletePortfolioItemFn`, or `setCoverPortfolioItemFn` on Designer B's `portfolioItemId` must fail (`FORBIDDEN`/`NOT_FOUND`); deleting the active cover work must atomically promote the next ordered work to `isCover: true` inside `db.transaction`.
3. **Multiple-cover invariant & invalid URL/year bypass:** Inserting or updating a cover item (`isCover: true`) or deleting/updating items directly via server logic must unset sibling `isCover` flags atomically inside `db.transaction`; `javascript:` / `data:` URLs and out-of-range completion years (`1979`, dynamic `nextYear + 1`) must fail Zod validation.
4. **Cross-role Favorite bookmarking & nonexistent item FK crash:** Unauthenticated callers (`UNAUTHORIZED`), `'designer'` accounts (`FORBIDDEN`), and `'client'` accounts toggling a nonexistent `portfolioItemId` (`NOT_FOUND`) must fail cleanly with Indonesian errors without DB foreign-key crashes, and repeated rapid toggles must flip cleanly without unique-constraint errors.
5. **Zero-review division / wrong designer FK join & fake ratings:** Querying a designer with 0 reviews must return `reviewCount: 0` and `averageRating: null` (never `NaN` or synthetic scores), and `reviews` queries must match `reviews.designerId = profile.userId` (NOT `designerProfiles.id`).

---

### Task 1: Media Schemas, Scoped R2 Key Builder, Browser WebP Helper & Authorized R2 Service

**Files:**
- Create: `src/lib/schema/media.ts`
- Create: `src/lib/media/image-compress.ts`
- Modify: `src/server/services/r2.ts:9-90`
- Create: `src/server/services/media.ts`
- Create: `src/server/functions/media.ts`
- Test: `tests/media.test.ts`

**Interfaces:**
- Consumes: `SessionUser`, `UserRole` from `@/lib/schema/auth`; `OrderStatus` from `@/lib/schema/domain`; `AuthError` from `@/server/services/auth-guard`; `generateR2PresignedPutUrl`, `generateR2PresignedGetUrl` from `@/server/services/r2`.
- Produces:
  - `src/lib/schema/media.ts`: `MEDIA_UPLOAD_PURPOSES`, `type MediaUploadPurpose`, `MEDIA_ALLOWED_IMAGE_MIMES`, `MEDIA_ALLOWED_DOC_MIMES`, `requestUploadUrlInputSchema`, `type RequestUploadUrlInput`, `uploadUrlResultSchema`, `type UploadUrlResult`, `privateAssetUrlInputSchema`, `buildScopedR2ObjectKey(...)`, `isSafeObjectKey(key: string): boolean`.
  - `src/lib/media/image-compress.ts`: `computeScaledDimensions(width: number, height: number, maxDimension?: number)`, `replaceFileExtensionWithWebp(fileName: string)`, `compressImageToWebp(file: File, options?)`, `uploadFileToPresignedPutUrl({ uploadUrl, blob, mimeType })`.
  - `src/server/services/r2.ts`: adds `isR2Configured(env, options?: { requirePublicUrl?: boolean }): boolean` alongside `generateR2PresignedPutUrl` and `generateR2PresignedGetUrl`.
  - `src/server/services/media.ts`: `MediaServiceError`, `requestUploadUrlLogic(user, input, deps)`, `requestUploadUrl(headers, input)`, `getPrivateAssetUrlLogic(user, input, deps)`, `getPrivateAssetUrl(headers, input)`.
  - `src/server/functions/media.ts`: `requestUploadUrlFn` (`POST`), `getPrivateAssetUrlFn` (`POST`).

- [ ] **Step 1: Write failing tests in `tests/media.test.ts` covering R2 key scoping, upload/private-read authorization, delivery lock, WebP resize math, and client isolation**

Test all 6 contracts cleanly:
1. `buildScopedR2ObjectKey` scopes portfolio uploads to `portfolio/${userId}/${uuid}.${ext}`, rejects traversal/unsafe characters in filenames or `isSafeObjectKey('../secret') === false`, and maps `'portfolio'` to `image/webp` / `'image/jpeg'` / `'image/png'` / `'image/avif'` while rejecting executable/SVG MIME types (`image/svg+xml`, `application/x-msdownload`).
2. `computeScaledDimensions` caps longest edge cleanly to `maxDimension` preserving aspect ratio, never upscales smaller images, and `replaceFileExtensionWithWebp` converts `room-photo.JPG` -> `room-photo.webp`.
3. `requestUploadUrlLogic` allows `'designer'` for `'portfolio'` (requiring `R2_PUBLIC_URL` present when configured), denies `'client'` for `'portfolio'` (`FORBIDDEN`), requires `'client'` for `'brief_photo'`, verifies order membership for `'chat_file'` / `'delivery_final'`, and fails with clear Indonesian config error when `isR2Configured` is `false`.
4. `getPrivateAssetUrlLogic` authorizes order members for `'orders/${orderId}/brief_photo/...'`, denies non-members (`FORBIDDEN`), and locks `'orders/${orderId}/delivery_final/...'` for Client until `order.status === 'completed'` (`FR-18`) while permitting the Designer owner.
5. `isR2Configured` checks `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `requirePublicUrl` HTTP URL validation.
6. Client bundle isolation: `src/server/functions/media.ts` and `src/lib/media/image-compress.ts` import zero `@/server/*` or `@aws-sdk/*` modules at top level and export strictly `['getPrivateAssetUrlFn', 'requestUploadUrlFn']`.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/media.test.ts`
Expected: FAIL because `@/lib/schema/media` and `@/server/services/media` do not exist yet.

- [ ] **Step 3: Implement `src/lib/schema/media.ts`, `src/lib/media/image-compress.ts`, and `isR2Configured` in `src/server/services/r2.ts`**

- `src/lib/schema/media.ts`:
  - Allowed image MIMEs: `['image/webp', 'image/jpeg', 'image/png', 'image/avif']` (note SVG excluded to prevent stored XSS!). Max image size `10 * 1024 * 1024` bytes; allowed document MIMEs (`chat_file`, `delivery_final`): PDF, ZIP, JPEG/PNG/WebP up to `25 * 1024 * 1024` bytes.
  - `requestUploadUrlInputSchema` with `.superRefine` validating MIME + size per `purpose`, and requiring `orderId` when `purpose` is `'chat_image' | 'chat_file' | 'delivery_preview' | 'delivery_final'`.
  - `buildScopedR2ObjectKey`: derives canonical extension from `mimeType` (not raw user extension), strips path separators/unsafe chars from base slug, generates `${prefix}/${uuid}-${safeSlug}.${ext}` (`portfolio/${userId}/...`, `briefs/${userId}/...`, `orders/${orderId}/${purpose}/${userId}/...`).
- `src/lib/media/image-compress.ts`:
  - `computeScaledDimensions(width, height, maxDimension = 1600)`
  - `compressImageToWebp(file, { maxDimension = 1600, quality = 0.85 })`: verifies image MIME, draws bitmap/image onto offscreen/DOM `<canvas>`, calls `toBlob('image/webp', quality)` (throwing clear Indonesian message if canvas unavailable or blob fails).
  - `uploadFileToPresignedPutUrl({ uploadUrl, blob, mimeType })`: PUTs binary `blob` directly to `uploadUrl` with `Content-Type: mimeType` and throws descriptive Indonesian error if `!response.ok`.
- `src/server/services/r2.ts`:
  - Add exported `isR2Configured(env, options?: { requirePublicUrl?: boolean }): boolean` verifying non-empty `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and if `options?.requirePublicUrl` checks `z.url({ protocol: /^https?$/ }).safeParse(env.R2_PUBLIC_URL?.trim()).success`.

- [ ] **Step 4: Implement `src/server/services/media.ts` and `src/server/functions/media.ts`**

- `requestUploadUrlLogic(user, input, deps)` & live `requestUploadUrl(headers, input)`:
  - Checks role (`portfolio` -> `'designer'`, `brief_photo`/`brief_sketch` -> `'client'`, `delivery_*` -> `'designer'` + `order.designerId === user.id`, `chat_*` -> `order.clientId === user.id || order.designerId === user.id`).
  - Verifies R2 configuration (`requirePublicUrl: input.purpose === 'portfolio'`), signs PUT URL using `generateR2PresignedPutUrl`.
- `getPrivateAssetUrlLogic(user, input, deps)` & live `getPrivateAssetUrl(headers, input)`:
  - Validates `isSafeObjectKey(input.objectKey)`.
  - Matches `briefs/${ownerId}/...` (owner OR designer/client on linked `input.orderId` whose `brief.roomPhotos`/`sketchUrl` references `objectKey`) or `orders/${orderId}/${subPurpose}/...` (membership checked, and `subPurpose === 'delivery_final'` requires `order.status === 'completed'` for `'client'`). Denies everything else (`FORBIDDEN`).
- `src/server/functions/media.ts`: thin `createServerFn` wrappers (`requestUploadUrlFn`, `getPrivateAssetUrlFn`) using dynamic imports inside `.handler(...)`.

- [ ] **Step 5: Run tests, lint, and typecheck for Task 1**

Run: `bun run lint && bun x tsc --noEmit && bun test tests/media.test.ts`
Expected: PASS on all media tests, 0 lint errors, 0 TS errors.

- [ ] **Step 6: Commit Task 1**

```bash
git add src/lib/schema/media.ts src/lib/media/image-compress.ts src/server/services/r2.ts src/server/services/media.ts src/server/functions/media.ts tests/media.test.ts
git commit -m "feat(media): add R2 presigned upload/read authorization and browser WebP compression"
```

---

### Task 2: Isomorphic Profile/Portfolio Contracts, Room Labels & Presence Helpers

**Files:**
- Create: `src/lib/schema/profile.ts`
- Test: `tests/profile.test.ts`

**Interfaces:**
- Consumes: `ROOM_CATEGORIES`, `roomCategorySchema`, `designerProfileInputSchema`, `portfolioItemInputSchema`, `favoriteToggleSchema`, `type RoomCategory` from `@/lib/schema/domain`; `sessionUserSchema`, `type SessionUser` from `@/lib/schema/auth`; `formatStartingPrice` from `@/lib/schema/landing`.
- Produces (`src/lib/schema/profile.ts`):
  - `ROOM_CATEGORY_LABELS: Record<RoomCategory, string>` and `getRoomCategoryLabel(category: RoomCategory): string`
  - `DESIGN_STYLE_PRESETS: readonly string[]`
  - `isDesignerOnline(lastSeenAt: Date | string | null, now?: Date): boolean` (5-minute threshold)
  - `formatLastSeenLabel(lastSeenAt: Date | string | null, now?: Date): string`
  - `normalizeDesignerProfileInput(input: { bio?: string | null; city?: string | null; startingPrice?: number | string | null; styles: readonly string[]; roomTypes: readonly RoomCategory[] })` (deduplicates/trims tags, maps blank bio/city/price cleanly, validates via `designerProfileInputSchema`)
  - `portfolioWorkCreateSchema` (dynamic current-year upper bound `new Date().getUTCFullYear() + 1`), `portfolioWorkUpdateSchema` (`{ portfolioItemId, ... }`), `portfolioItemIdSchema` (`{ portfolioItemId }`), `publicDesignerIdSchema` (`{ designerId }`)
  - DTO schemas/types: `PortfolioWorkItem`, `VerifiedReviewItem`, `PublicDesignerProfileData`, `MyDesignerProfileData`, `MyClientProfileData`, `MyProfileData`.

- [ ] **Step 1: Write failing tests in `tests/profile.test.ts` covering room labels, dynamic year validation, online presence thresholds, and profile normalization**

Test:
1. All 7 `ROOM_CATEGORIES` map cleanly to non-empty Indonesian labels via `getRoomCategoryLabel` (`bedroom` -> `'Kamar Tidur'`, `home_office` -> `'Ruang Kerja'`, etc.).
2. `isDesignerOnline` returns `true` within 5 minutes of `lastSeenAt` and `false` at > 5 minutes or `null`; `formatLastSeenLabel` returns `'Online'` vs Indonesian relative offline copy (`'Aktif 2 jam lalu'`, `'Offline'`).
3. `normalizeDesignerProfileInput` trims/collapses blank `bio`, `city`, and `0`/blank `startingPrice` to `null`, preserves valid whole rupiah `startingPrice`, deduplicates `styles` case-insensitively capped cleanly at 8, and rejects negative price.
4. `portfolioWorkCreateSchema` rejects `javascript:` URLs, years `< 1980`, and future years beyond `new Date().getUTCFullYear() + 1` dynamically.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/profile.test.ts`
Expected: FAIL because `@/lib/schema/profile` does not exist yet.

- [ ] **Step 3: Implement `src/lib/schema/profile.ts`**

Create `src/lib/schema/profile.ts` exporting all schemas, normalization helpers, room labels, style presets, and presence formatters. Ensure zero server imports.

- [ ] **Step 4: Run tests, lint, and typecheck for Task 2**

Run: `bun run lint && bun x tsc --noEmit && bun test tests/profile.test.ts`
Expected: PASS cleanly with 0 lint/TS errors.

- [ ] **Step 5: Commit Task 2**

```bash
git add src/lib/schema/profile.ts tests/profile.test.ts
git commit -m "feat(profile): add isomorphic profile, portfolio, room label, and presence contracts"
```

---

### Task 3: Profile, Portfolio, Reviews & Favorite Toggle Server Service & Functions

**Files:**
- Create: `src/server/services/profile.ts`
- Create: `src/server/functions/profile.ts`
- Test: `tests/profile.test.ts`

**Interfaces:**
- Consumes: `AuthError`, `getSessionUser`, `requireAuthenticatedUser` from `@/server/services/auth-guard`; `isDatabaseConfigured` from `@/server/services/landing`; contracts from `@/lib/schema/profile` and `@/lib/schema/domain`.
- Produces:
  - `src/server/services/profile.ts`:
    - `ProfileError` (`FORBIDDEN`, `NOT_FOUND`, `VALIDATION_ERROR`)
    - Pure DI logic functions + live DB wrappers:
      - `getMyProfileLogic` / `getMyProfile` (supports both `'designer'` and `'client'`; auto-initializes missing `designer_profiles` row for designers; aggregates `reviews` on `profile.userId`)
      - `updateDesignerProfileLogic` / `updateDesignerProfile` (`designer` only)
      - `createPortfolioItemLogic` / `createPortfolioItem` (transactional single-cover enforcement + auto-cover on first work)
      - `updatePortfolioItemLogic` / `updatePortfolioItem` (ownership IDOR check + transactional single-cover enforcement)
      - `deletePortfolioItemLogic` / `deletePortfolioItem` (ownership check + automatic promotion of next item when deleted item was cover)
      - `setCoverPortfolioItemLogic` / `setCoverPortfolioItem` (ownership check + atomic cover switch)
      - `refreshDesignerPresenceLogic` / `refreshDesignerPresence` (`designer` only)
      - `getPublicDesignerProfileLogic` / `getPublicDesignerProfile` (publicly readable; respects `isDatabaseConfigured`; joins `reviews` via `profile.userId`, returns `averageRating: null` when `reviewCount === 0`, resolves viewer `'client'` `isFavorited` flags)
      - `toggleFavoriteLogic` / `toggleFavorite` (`client` only, verifies target `portfolio_items.id` exists before toggling row in `favorites`).
  - `src/server/functions/profile.ts`: client-safe server functions `getMyProfileFn`, `updateDesignerProfileFn`, `createPortfolioItemFn`, `updatePortfolioItemFn`, `deletePortfolioItemFn`, `setCoverPortfolioItemFn`, `refreshDesignerPresenceFn`, `getPublicDesignerProfileFn`, `toggleFavoriteFn`.

- [ ] **Step 1: Add failing tests to `tests/profile.test.ts` for CRUD ownership IDOR guards, cover invariants, review aggregation, favorite toggle, and client bundle isolation**

Append `describe('Task 3: Profile Service, Ownership Guards & Reviews Aggregation', ...)` covering:
1. `getMyProfileLogic` returns Client identity + `favoritesCount` for `'client'`, and Designer profile + portfolio + real `averageRating` / `reviewCount` (`null` when empty, exact rounded rating e.g. `4.5` when two reviews `5` and `4` exist, queried by `profile.userId`) for `'designer'`.
2. `createPortfolioItemLogic` auto-promotes first work as cover (`isCover: true`) and unsets existing covers when adding a new cover; `deletePortfolioItemLogic` rejects foreign designer IDs (`FORBIDDEN`) and promotes next work when the active cover is deleted.
3. `updatePortfolioItemLogic` and `setCoverPortfolioItemLogic` reject cross-designer ownership attempts (`FORBIDDEN`).
4. `toggleFavoriteLogic` allows `'client'` to toggle bookmark on/off cleanly (`{ favorited: true }` then `{ favorited: false }`), rejects `'designer'` (`FORBIDDEN`), and throws `NOT_FOUND` on nonexistent `portfolioItemId`.
5. `getPublicDesignerProfileLogic` returns `null` when designer does not exist or DB unconfigured, computes `averageRating: null` cleanly at 0 reviews (no division by zero or fake ratings), and marks `isFavorited` for logged-in Clients.
6. Client isolation test verifying `src/server/functions/profile.ts` has zero top-level imports of `@/server/db`, `@/server/env`, `@/server/auth`, or `drizzle-orm`, and exports expected 9 server functions.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/profile.test.ts`
Expected: FAIL because `@/server/services/profile` and `@/server/functions/profile` do not exist yet.

- [ ] **Step 3: Implement `src/server/services/profile.ts` and `src/server/functions/profile.ts`**

- Implement clean DI service methods and live Drizzle transactions (`db.transaction`) in `src/server/services/profile.ts`. Ensure all auth failures map `AuthError` cleanly, `NOT_FOUND` / `FORBIDDEN` return human-readable Indonesian messages, and `getPublicDesignerProfile` checks `isDatabaseConfigured` before touching DB.
- Implement `src/server/functions/profile.ts` using ONLY `createServerFn`, `@/lib/schema/*`, and dynamic `await import(...)` inside `.handler(...)`.

- [ ] **Step 4: Run tests, lint, and typecheck for Task 3**

Run: `bun run lint && bun x tsc --noEmit && bun test tests/profile.test.ts`
Expected: PASS on all tests, 0 lint errors, 0 TS errors.

- [ ] **Step 5: Commit Task 3**

```bash
git add src/server/services/profile.ts src/server/functions/profile.ts tests/profile.test.ts
git commit -m "feat(profile): implement profile CRUD, cover invariants, verified reviews, and favorite toggles"
```

---

### Task 4: Form/Dialog UI Primitives & Unified `/profile` Page (Designer & Client Modes)

**Files:**
- Create: `src/components/ui/input.tsx`
- Create: `src/components/ui/textarea.tsx`
- Create: `src/components/ui/label.tsx`
- Create: `src/components/ui/dialog.tsx`
- Create: `src/components/profile/reviews-section.tsx`
- Create: `src/components/profile/portfolio-work-dialog.tsx`
- Create: `src/components/profile/designer-profile-view.tsx`
- Create: `src/components/profile/client-profile-view.tsx`
- Create: `src/components/profile/profile-skeleton.tsx`
- Create: `src/components/profile/profile-error-boundary.tsx`
- Create: `src/routes/profile.tsx`
- Test: `tests/profile.test.ts`

**Interfaces:**
- Consumes: `AppShell` (`maxWidth="focused"`), `@tanstack/react-form` `useForm`, `useTheme`, `authClient`, `compressImageToWebp` & `uploadFileToPresignedPutUrl`, `requestUploadUrlFn`, `formatStartingPrice`, `@/server/functions/profile`, `@/lib/auth-guards` (`requireAuthBeforeLoad`).
- Produces: Reusable UI primitives (`Input`, `Textarea`, `Label`, `Dialog*` using `@base-ui/react/dialog` + `render` props), shared `ReviewsSection`, `PortfolioWorkDialog`, `DesignerProfileView`, `ClientProfileView`, `ProfileSkeleton`, `ProfileErrorBoundary`, and `/profile` route (`pendingComponent: ProfileSkeleton`, `errorComponent: ProfileErrorBoundary`).

- [ ] **Step 1: Add failing SSR & resilience tests to `tests/profile.test.ts` for `/profile` views, skeletons, error boundary, and clean cover/card rules**

Append `describe('Task 4: Unified /profile Views & Resilience UI', ...)` checking with `renderToStaticMarkup` inside `RouterContextProvider`:
1. `DesignerProfileView` renders inside `max-w-4xl` `AppShell` with mobile `BottomNavigation` (without `Cari` or `Favorit`), includes studio settings fields (`Bio`, `Kota`, `Harga Mulai`), `Karya / Portofolio` section, `Ulasan Klien` section showing `"Belum ada ulasan"` when empty, `Lihat Profil Publik` link, theme toggle, and sign out; verifies cover badge sits below image (zero floating badges on photos) and zero emojis.
2. `ClientProfileView` renders Client identity, shortcut to `/explore?tab=favorites` (`Favorit`), theme switcher, sign out, and Client mobile `BottomNavigation` (`Beranda`, `Cari`, `Pesanan`, `Profil`).
3. `ProfileSkeleton` and `ProfileErrorBoundary` render `max-w-4xl` skeletons / `"Coba Lagi"` retry button.
4. Source check on `src/routes/profile.tsx` verifies `requireAuthBeforeLoad`, `pendingComponent: ProfileSkeleton`, and `errorComponent: ProfileErrorBoundary`.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/profile.test.ts`
Expected: FAIL because UI primitives and `/profile` components do not exist yet.

- [ ] **Step 3: Create `src/components/ui/{input,textarea,label,dialog}.tsx`**

- Implement semantic `base-vega` `Input` (`@base-ui/react/input`), `Textarea`, `Label`, and `Dialog` (`@base-ui/react/dialog`, mirroring `sheet.tsx` pattern with `render` prop on `DialogPrimitive.Close` and `"Tutup"` label; zero `asChild`).

- [ ] **Step 4: Implement `/profile` feature components (`reviews-section.tsx`, `portfolio-work-dialog.tsx`, `designer-profile-view.tsx`, `client-profile-view.tsx`, `profile-skeleton.tsx`, `profile-error-boundary.tsx`) and `src/routes/profile.tsx`**

- `DesignerProfileView`:
  - Uses TanStack Form (`useForm`) for profile studio details (`bio`, `city`, `startingPrice`, interactive style preset + custom tag list, 7 `ROOM_CATEGORIES` toggle chips).
  - Status header displays `isDesignerOnline(profile.lastSeenAt)` (`Online` / `Offline` + `formatLastSeenLabel`), `"Perbarui Status"` button (`refreshDesignerPresenceFn`), and secondary link `"Lihat Profil Publik"` -> `/designers/${profile.id}`.
  - Embedded **Section: Karya / Portofolio** directly inside `/profile`: Add/Edit work via `PortfolioWorkDialog` (supporting both create mode requiring WebP R2 upload and edit mode updating title, category, `completionYear`, description, `isCover` with optional image replacement; image upload runs `compressImageToWebp` -> `requestUploadUrlFn({ purpose: 'portfolio', ... })` -> `uploadFileToPresignedPutUrl` -> `createPortfolioItemFn` / `updatePortfolioItemFn`), clean `16/10` cards without overlay pills, `"Foto Cover"` badge in card body, `"Edit"`, `"Jadikan Cover"`, and `"Hapus"` actions.
  - Embedded **Section: Ulasan Klien** via shared `ReviewsSection`.
  - Theme selector (`Terang` / `Gelap` / `Sistem`) + `Keluar` action.
- `ClientProfileView`: account identity card, shortcut link `"Lihat Favorit Tersimpan"` (`href="/explore?tab=favorites"`), shortcut to `/orders`, theme selector, and `Keluar` action.
- `src/routes/profile.tsx`: `beforeLoad` (`requireAuthBeforeLoad`), `loader` (`getMyProfileFn`), `pendingComponent: ProfileSkeleton`, `errorComponent: ProfileErrorBoundary`.

- [ ] **Step 5: Run `bun run build`, `bun run lint`, `bun test`, and `bun x tsc --noEmit` to verify Task 4**

Run: `bun run build && bun run lint && bun test tests/profile.test.ts && bun x tsc --noEmit`
Expected: Vite build regenerates `routeTree.gen.ts` with `'/profile'`, 0 lint/TS errors, all tests pass.

- [ ] **Step 6: Commit Task 4**

```bash
git add src/components/ui/input.tsx src/components/ui/textarea.tsx src/components/ui/label.tsx src/components/ui/dialog.tsx src/components/profile/ src/routes/profile.tsx tests/profile.test.ts
git commit -m "feat(profile): implement unified /profile page, R2 portfolio editor, and form primitives"
```

---

### Task 5: Public Designer Profile Route (`/designers/$designerId`), Landing Spotlight Link, Resilience, Verification & `TASK.md` Update

**Files:**
- Create: `src/components/profile/public-designer-profile-view.tsx`
- Create: `src/routes/designers.$designerId.tsx`
- Modify: `src/components/landing/designers-section.tsx:1-161`
- Modify: `TASK.md:44-52`
- Test: `tests/profile.test.ts`

**Interfaces:**
- Consumes: `getPublicDesignerProfileFn`, `toggleFavoriteFn` from `@/server/functions/profile`; `redirectIfUnonboardedBeforeLoad` from `@/lib/auth-guards`; `AppShell` (`maxWidth="wide"` -> `max-w-7xl`); `ReviewsSection`; `formatStartingPrice`.
- Produces: `/designers/$designerId` route (`pendingComponent`, `errorComponent`, clean Not Found state), `PublicDesignerProfileView`, and live `<Link to="/designers/$designerId" params={{ designerId: designer.id }} />` CTA from landing featured designer cards.

- [ ] **Step 1: Add failing tests to `tests/profile.test.ts` for `/designers/$designerId`, Favorite toggle UX, `Ajukan Desain` CTA, and route resilience**

Append `describe('Task 5: Public Designer Profile & Landing Link', ...)` asserting via `renderToStaticMarkup` & source check:
1. `PublicDesignerProfileView` renders inside `max-w-7xl` `AppShell` **without** `BottomNavigation`, displays designer avatar/name, city, online/offline indicator, `formatStartingPrice`, unobstructed portfolio works (`16/10`), Client Favorite button (`Simpan Favorit` / `Tersimpan`) positioned below image (`CardFooter`), `Ajukan Desain` link to `/apply/${profile.id}` for Guests & Clients, and `"Belum ada ulasan"` / verified reviews section.
2. For viewer with `role: 'designer'`, hides Client Favorite / `Ajukan Desain` actions (and shows `"Edit di Profil Saya"` link when viewing own profile).
3. Missing designer (`null`) renders calm Indonesian Not Found state (`Profil desainer tidak ditemukan`) with link back to `/`.
4. `src/routes/designers.$designerId.tsx` declares `pendingComponent`, `errorComponent`, and `redirectIfUnonboardedBeforeLoad`; `src/components/landing/designers-section.tsx` `"Lihat Profil"` links to `/designers/$designerId`.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/profile.test.ts`
Expected: FAIL because `PublicDesignerProfileView` and `/designers/$designerId` do not exist yet.

- [ ] **Step 3: Implement `PublicDesignerProfileView`, `src/routes/designers.$designerId.tsx`, and update `src/components/landing/designers-section.tsx`**

- Implement `PublicDesignerProfileView` (handling optimistic/safe `toggleFavoriteFn` state with inline error Alert, Client vs Guest vs Designer CTA visibility, clean Not Found `Empty` component, `ReviewsSection`).
- Implement `src/routes/designers.$designerId.tsx` (`beforeLoad: redirectIfUnonboardedBeforeLoad`, `loader: getPublicDesignerProfileFn({ data: { designerId } })`, `pendingComponent: PublicDesignerSkeleton`, `errorComponent: PublicDesignerErrorBoundary`, `<AppShell user={user} pathname={'/designers/' + designerId} maxWidth="wide">`).
- Update `DesignersSection` `"Lihat Profil"` anchor to TanStack Router `<Link to="/designers/$designerId" params={{ designerId: designer.id }} className={cn(buttonVariants({ variant: 'navy-outline' }), 'w-full')}>`.

- [ ] **Step 4: Run full Phase 3 quality gates and update `TASK.md`**

Run:
```bash
bun run build && bun run lint && bun test && bun x tsc --noEmit && (rg -l 'getServerEnv|neondatabase|seedDatabase|auth-guard|r2\.ts' .output/public/assets/ || echo "CLIENT_BUNDLE_CLEAN")
```
Expected: exit code `0` across build (updated `routeTree.gen.ts`), lint (0 errors), full test suite (`tests/landing.test.ts`, `tests/schema.test.ts`, `tests/auth.test.ts`, `tests/media.test.ts`, `tests/profile.test.ts`), `tsc --noEmit`, and `CLIENT_BUNDLE_CLEAN`.

Update [`TASK.md`](../../../TASK.md) Fase 3 checkboxes (`[x]`) ONLY after all checks above pass cleanly.

- [ ] **Step 5: Commit Task 5**

```bash
git add src/components/profile/public-designer-profile-view.tsx src/routes/designers.\$designerId.tsx src/components/landing/designers-section.tsx tests/profile.test.ts TASK.md
git commit -m "feat(profile): implement public designer profile route, favorite bookmarking, and R2 profile polish"
```
