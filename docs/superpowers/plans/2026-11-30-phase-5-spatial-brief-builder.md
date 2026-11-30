# Fase 5 — Spatial Brief Builder (`/apply/$designerId`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the 3-step Spatial Brief Builder (`/apply/$designerId`) using TanStack Form, browser WebP compression + direct R2 private uploads, saved Favorite inspiration picking, live Brief Card preview, and atomic `briefs` + `orders` (`applied`) creation that redirects Clients to `/orders/$orderId`.

**Architecture:** Isomorphic step/submission Zod schemas, dimension-to-floor-area calculators, and R2 `objectKey` ownership prefix guards live in `src/lib/schema/brief.ts`. Pure DI transaction logic and init-data queries (resolving `designerProfiles.id` -> `user.id`, blocking Designer/self-apply, validating R2 keys, re-computing floor area, and returning Client favorites without leaking `startingPrice`) live in `src/server/services/brief.ts` behind client-safe `createServerFn` wrappers in `src/server/functions/brief.ts`. Modular 3-step TanStack Form components under `src/components/brief/` mount inside `<AppShell maxWidth="focused">` (`max-w-4xl`, no mobile bottom bar) at `src/routes/apply.$designerId.tsx`.

**Tech Stack:** TanStack Start (`@tanstack/react-start`), TanStack Form (`@tanstack/react-form` v1.33.5 with Zod Standard Schema), Drizzle ORM (`drizzle-orm` `db.transaction`), Zod v4, Base UI (`@base-ui/react`), Cloudflare R2 Presigned PUT/GET URLs, Browser Canvas WebP compression, Lucide React, Bun Test.

**Spec:** [`TASK.md`](../../../TASK.md) (Fase 5), [`PRD.md`](../../../PRD.md) (Sections 4.4 `FR-07`–`FR-09`, 4.9 `FR-23`, 4.10 `FR-25`, 5), [`DESIGN.md`](../../../DESIGN.md) (Sections 2.3, 3.1, 4), [`AGENTS.md`](../../../AGENTS.md) (Rules 1, 2, 4, 7, 8, 9, 10).

## Global Constraints

- **Base UI (`@base-ui/react`) Only — Zero `asChild`:** Always use the `render` prop or `buttonVariants` on `<Link>`/`<a>`; never write `asChild`.
- **Server Isolation (`AGENTS.md` Rule 2):** `src/lib/schema/brief.ts`, components, and `src/server/functions/brief.ts` top-level scopes must never import `db`, `getServerEnv`, `@/server/auth`, or `drizzle-orm`; server functions dynamically `await import('@/server/services/brief.ts')` inside `.handler(...)`.
- **Focused Container Geometry & Navigation (`FR-25`, `AGENTS.md` Rule 8):** `/apply/$designerId` uses `<AppShell maxWidth="focused">` (`max-w-4xl`), enforces `allowedRoles: ['client']`, and suppresses smartphone `BottomNavigation`.
- **No Designer Price Quoted at Brief Step (`FR-09`):** Never display designer `startingPrice` inside `/apply/$designerId`; only Client's optional budget preference is captured (`budgetMin`/`budgetMax`), with clear copy that the designer quotes the final price after reviewing the Brief Card.
- **Direct R2 Private Storage (`AGENTS.md` Rule 7):** Upload room photos (`brief_photo`, minimum 2 photos, WebP-compressed in browser) and optional floor-plan/sketch (`brief_sketch`, WebP-compressed for images or untouched for PDF/ZIP up to 25 MB) directly via `requestUploadUrlFn` + `uploadFileToPresignedPutUrl`, storing private R2 `objectKey` strings (`briefs/<clientId>/...`) — never raw base64 data or public URLs.
- **Lint & Visual Discipline:** Zero emojis anywhere; follow all 6 `@shadcn/lint` rules (`no-restyle`, `no-raw-colors`, `no-arbitrary-values`, `no-inline-styles`, `no-unknown-classes`, `require-static-classes`). Native `<select>`/`<option>` controls must use `bg-popover text-popover-foreground` for Dark Mode readability. Use `tabular-nums` for dimensions, floor area (`m²`), and IDR amounts.
- **Quality Gates Before Every Claim:** `bun run build`, `bun run lint`, `bun test`, `bun x tsc --noEmit`, and client bundle isolation check.

## Review Focus

1. **IDOR / spoofed private R2 `objectKey` or path-traversal keys in `roomPhotoKeys` / `sketchKey`:** Submitting another user's `objectKey` (`briefs/other-user/photos/1.webp`) or path-traversal sequences (`../`, `%2e`, wrong prefix) in `submitBriefApplicationLogic` must fail cleanly (`FORBIDDEN` / `VALIDATION_ERROR`) without creating `briefs` or `orders` rows.
2. **Invalid dimensions (`<= 0`, `NaN`, `Infinity`, oversized `> 100 m` / ceiling `< 1.5 m`) & server area re-computation:** `calculateFloorAreaM2` must return `null` on invalid inputs, Step 1 must report readable Indonesian errors, and `submitBriefApplicationLogic` must always re-compute `floorAreaM2` server-side from validated `lengthM * widthM` (ignoring any tampered value).
3. **Inverted or negative budget range (`budgetMax < budgetMin`, negative IDR):** Providing `budgetMax < budgetMin` or negative Rupiah integers must fail validation with Indonesian copy, while omitting both budget fields must succeed cleanly.
4. **Role / self-application guards & nonexistent designer IDs:** Guests (`UNAUTHORIZED`), `'designer'` accounts (`FORBIDDEN`), and self-target applications (`profile.userId === clientUser.id`) must be rejected cleanly; unknown `$designerId` must render an accessible Not Found screen in UI and throw `NOT_FOUND` on mutation without writing orphan `briefs` rows.
5. **No price leak (`FR-09`), focused `max-w-4xl` layout (`FR-25`) & bundle isolation:** `getBriefBuilderInitLogic` & `BriefBuilderView` must omit designer `startingPrice`, `/apply/$designerId` must render inside `max-w-4xl` with zero `BottomNavigation`, and `src/server/functions/brief.ts` + `src/lib/schema/brief.ts` must keep server-only modules out of client assets.

---

### Task 1: Isomorphic Brief Schemas, 3-Step Validators & Spatial Calculators

**Files:**
- Create: `src/lib/schema/brief.ts`
- Test: `tests/brief.test.ts`

**Interfaces:**
- Consumes: `ROOM_CATEGORIES`, `roomCategorySchema`, `type RoomCategory` from `@/lib/schema/domain`; `isSafeObjectKey` from `@/lib/schema/media`.
- Produces (`src/lib/schema/brief.ts`):
  - Constants: `MIN_BRIEF_ROOM_PHOTOS = 2`, `MAX_BRIEF_ROOM_PHOTOS = 8`, `MAX_BRIEF_INSPIRATIONS = 12`
  - Calculators & formatters:
    - `calculateFloorAreaM2(lengthM: number, widthM: number): number | null`
    - `formatMetersLabel(value: number | null): string`
    - `formatFloorAreaLabel(areaM2: number | null): string`
    - `isOwnedBriefObjectKey(key: string, clientUserId: string, kind: 'photo' | 'sketch'): boolean`
  - Schemas & types:
    - `briefStep1Schema`, `type BriefStep1Input` (`roomCategory`, `lengthM`, `widthM`, `ceilingHeightM`)
    - `briefStep2Schema`, `type BriefStep2Input` (`roomPhotoKeys` min 2 max 8, `sketchKey` nullable/optional)
    - `briefStep3Schema`, `type BriefStep3Input` (`stylePreference` 1..120 chars, `budgetMin` nullable/optional nonneg int, `budgetMax` nullable/optional nonneg int with `budgetMax >= budgetMin`, `constraintsNotes` nullable/optional max 2000, `inspirationUrls` array of HTTP(S) URLs max 12)
    - `briefFormValuesSchema`, `type BriefFormValues` (merged Steps 1–3 client form state validated cleanly by TanStack Form)
    - `briefSubmissionSchema`, `type BriefSubmissionInput` (`designerId` + Steps 1–3 merged + budget range check)
    - `briefTargetDesignerSchema`, `type BriefTargetDesigner` (`id`, `userId`, `name`, `avatarUrl`, `city`, `styles`, `roomTypes`, `lastSeenAt` — intentionally omitting `startingPrice`)
    - `briefFavoriteOptionSchema`, `type BriefFavoriteOption` (`id`, `title`, `imageUrl`, `category`, `designerName`)
    - `briefBuilderInitSchema`, `type BriefBuilderInitData` (`designer`, `savedFavorites`)
    - `briefSubmissionResultSchema`, `type BriefSubmissionResult` (`briefId`, `orderId`, `status: 'applied'`)
  - Step validation helper returning the first Indonesian error message or `null`: `validateBriefStep(step: 1 | 2 | 3, values: BriefFormValues): string | null`.

- [ ] **Step 1: Write failing tests in `tests/brief.test.ts` for step schemas, dimension bounds, floor area math, budget inversion, and R2 key prefix guards**

Test:
1. `calculateFloorAreaM2` computes rounded `2`-decimal areas (`3.5 × 4.2 -> 14.7`) cleanly and returns `null` for `<= 0`, `NaN`, or `Infinity`.
2. `validateBriefStep` rejects Step 1 lengths outside `[0.5, 100]` / ceilings outside `[1.5, 20]`, Step 2 `< 2` photos or `> 8` photos, and Step 3 blank style preference or `budgetMax < budgetMin` with Indonesian messages, while accepting valid steps (including null budgets & empty sketch/notes/inspirations).
3. `briefSubmissionSchema` rejects invalid HTTP/data `inspirationUrls`, negative budgets, or missing `designerId`, while accepting valid complete payloads.
4. `isOwnedBriefObjectKey` accepts `briefs/<userId>/photos/<uuid>.webp` (`photo`) and `briefs/<userId>/sketches/<uuid>.pdf` (`sketch`), and rejects cross-user prefixes, wrong subfolders, or `..`/`%2e` traversal strings.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/brief.test.ts`
Expected: FAIL because `@/lib/schema/brief` does not exist yet.

- [ ] **Step 3: Implement `src/lib/schema/brief.ts`**

Create `src/lib/schema/brief.ts` cleanly with zero server imports, reusable `validateBriefStep`, strict Indonesian error messages, and `briefTargetDesignerSchema` deliberately excluding `startingPrice`.

- [ ] **Step 4: Run lint, typecheck, and Task 1 tests**

Run: `bun run lint && bun x tsc --noEmit && bun test tests/brief.test.ts`
Expected: PASS on all tests with 0 lint/TS errors.

- [ ] **Step 5: Commit Task 1**

```bash
git add src/lib/schema/brief.ts tests/brief.test.ts
git commit -m "feat(brief): add isomorphic 3-step spatial brief schemas and validators"
```

---

### Task 2: Brief Builder Server Service & Client-Safe Server Functions

**Files:**
- Create: `src/server/services/brief.ts`
- Create: `src/server/functions/brief.ts`
- Test: `tests/brief.test.ts`

**Interfaces:**
- Consumes: `requireAuthenticatedUser` from `@/server/services/auth-guard`; `isDatabaseConfigured` from `@/server/services/landing`; schemas & guards from `@/lib/schema/brief`; `designerProfiles`, `portfolioItems`, `favorites`, `briefs`, `orders`, `user` from `@/server/db/schema/index.ts`.
- Produces:
  - `src/server/services/brief.ts`:
    - `BriefError` (`UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION_ERROR`, `SERVICE_UNAVAILABLE`)
    - Pure DI functions:
      - `getBriefBuilderInitLogic(clientUser, designerProfileId, deps)`
      - `submitBriefApplicationLogic(clientUser, rawInput, deps)`
    - Live Drizzle DB wrappers (`getBriefBuilderInit`, `submitBriefApplication`) wrapping `briefs` + `orders` insert inside `db.transaction(...)`
  - `src/server/functions/brief.ts`: `getBriefBuilderInitFn`, `submitBriefApplicationFn`.

- [ ] **Step 1: Add failing tests to `tests/brief.test.ts` for init loading, role/self-apply guards, R2 key ownership enforcement, atomic brief+order creation, and bundle isolation**

Append `describe('Task 2: Brief Service, Ownership & Transaction Invariants', ...)` checking:
1. `getBriefBuilderInitLogic` rejects `null` (`UNAUTHORIZED`) and `'designer'` (`FORBIDDEN`), returns `designer: null` when target designer profile doesn't exist, and omits `startingPrice` from returned `designer` DTO while loading Client's `savedFavorites`.
2. `submitBriefApplicationLogic` rejects `'designer'` (`FORBIDDEN`), rejects self-applications (`profile.userId === clientUser.id`, `FORBIDDEN`), throws `NOT_FOUND` for nonexistent `designerId` without writing anything, and rejects spoofed or cross-user R2 keys in `roomPhotoKeys` or `sketchKey`.
3. `submitBriefApplicationLogic` re-computes `floorAreaM2` server-side (`lengthM * widthM` rounded to 2 decimals formatted to `.toFixed(2)`), deduplicates `inspirationUrls`, writes `briefs` + `orders` (`status: 'applied'`, `designerId: profile.userId`, `clientId: clientUser.id`) atomically in `runTransaction`, and returns `{ briefId, orderId, status: 'applied' }`.
4. Client bundle isolation test verifying `src/server/functions/brief.ts` has zero top-level imports from `@/server/db`, `@/server/env`, `@/server/auth`, or `drizzle-orm` and exports `['getBriefBuilderInitFn', 'submitBriefApplicationFn']`.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/brief.test.ts`
Expected: FAIL because `@/server/services/brief` and `@/server/functions/brief` do not exist yet.

- [ ] **Step 3: Implement `src/server/services/brief.ts` and `src/server/functions/brief.ts`**

- In `src/server/services/brief.ts`:
  - `getBriefBuilderInitLogic` verifies `clientUser.role === 'client'`, fetches target designer profile joined with `user` (`eq(user.role, 'designer')`, omitting `startingPrice`), and queries `favorites` joined with `portfolioItems`, parent `designerProfiles`, and `user` ordered `desc(favorites.createdAt)`.
  - `submitBriefApplicationLogic` parses `briefSubmissionSchema`, checks `isSafeObjectKey` + `isOwnedBriefObjectKey` on every `roomPhotoKeys` entry and optional `sketchKey`, verifies target designer exists and `designer.userId !== clientUser.id`, computes `floorAreaM2 = calculateFloorAreaM2(data.lengthM, data.widthM)` (`toFixed(2)`), and executes `deps.createBriefAndOrder` inside `db.transaction(async (tx) => ...)` creating `briefs` then `orders` (`status: 'applied'`).
- In `src/server/functions/brief.ts`:
  - Thin `createServerFn` wrappers using dynamic `await import(...)` inside `.handler(...)`, forwarding `BriefError`/`AuthError` messages cleanly.

- [ ] **Step 4: Run lint, typecheck, and Task 2 tests**

Run: `bun run lint && bun x tsc --noEmit && bun test tests/brief.test.ts`
Expected: PASS on all tests with 0 lint/TS errors.

- [ ] **Step 5: Commit Task 2**

```bash
git add src/server/services/brief.ts src/server/functions/brief.ts tests/brief.test.ts
git commit -m "feat(brief): implement brief init service, R2 key ownership checks, and atomic order creation"
```

---

### Task 3: 3-Step Spatial Brief Builder UI Components (TanStack Form + R2 Uploads + Resilience)

**Files:**
- Create: `src/components/brief/brief-step-room.tsx`
- Create: `src/components/brief/brief-step-media.tsx`
- Create: `src/components/brief/brief-step-preferences.tsx`
- Create: `src/components/brief/brief-card-preview.tsx`
- Create: `src/components/brief/brief-builder-view.tsx`
- Create: `src/components/brief/brief-skeleton.tsx`
- Create: `src/components/brief/brief-error-boundary.tsx`
- Test: `tests/brief.test.ts`

**Interfaces:**
- Consumes: `AppShell` (`maxWidth="focused"`), `@tanstack/react-form` (`useForm`, `useStore`), contracts & helpers from `@/lib/schema/brief`, `ROOM_CATEGORIES`, `getRoomCategoryLabel`, `DESIGN_STYLE_PRESETS` (`@/lib/schema/domain`, `@/lib/schema/profile`), `compressImageToWebp`, `uploadFileToPresignedPutUrl` (`@/lib/media/image-compress`), `MEDIA_ALLOWED_IMAGE_MIMES`, `MEDIA_ALLOWED_DOC_MIMES` (`@/lib/schema/media`), `requestUploadUrlFn` (`@/server/functions/media`), `submitBriefApplicationFn` (`@/server/functions/brief`).
- Produces: `BriefStepRoom`, `BriefStepMedia`, `BriefStepPreferences`, `BriefCardPreview`, `BriefBuilderView`, `BriefSkeleton`, `BriefErrorBoundary`.

- [ ] **Step 1: Add failing SSR UI & resilience tests to `tests/brief.test.ts`**

Append `describe('Task 3: Spatial Brief Builder UI, Form Steps & Resilience Boundaries', ...)` asserting via `renderToStaticMarkup` inside `RouterContextProvider`:
1. `BriefBuilderView` renders inside `max-w-4xl` `AppShell` WITHOUT `BottomNavigation`, shows designer identity + city header WITHOUT displaying any designer price (`startingPrice` / `"Mulai dari"`), displays Step 1–3 stepper indicator, renders Step 1 room categories (`Kamar Tidur`, etc.) + `Panjang` / `Lebar` / `Tinggi Plafon` inputs + live `Luas Lantai` metric in `tabular-nums`, and renders clean `"Desainer tidak ditemukan"` `<Empty>` fallback when `data.designer === null`.
2. `BriefStepMedia` renders Step 2 upload instructions (`minimal 2 foto`), uploaded room photo preview cards with remove controls, and optional floor plan/sketch upload slot (`PDF/ZIP/Gambar`) without overlay controls inside photo wrappers.
3. `BriefStepPreferences` & `BriefCardPreview` render Step 3 style presets, optional `budgetMin`/`budgetMax` inputs with explicit non-pricing guidance (`FR-09`), `constraintsNotes` textarea, selectable saved `Favorit` inspiration grid, and live 1-page Brief Card preview (`Kirim Brief ke Desainer`).
4. `BriefSkeleton` and `BriefErrorBoundary` render inside `max-w-4xl` cleanly with skeleton blocks and `'Coba Lagi'` retry action; zero emojis across components.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/brief.test.ts`
Expected: FAIL because `src/components/brief/*` files do not exist yet.

- [ ] **Step 3: Implement modular UI components under `src/components/brief/`**

- Use `useForm` (`@tanstack/react-form`) inside `BriefBuilderView` holding `BriefFormValues`, advancing steps `1 -> 2 -> 3` only when `validateBriefStep(currentStep, form.state.values)` returns `null` (surfacing clear `<Alert variant="destructive">` copy otherwise).
- Keep uploaded media preview metadata (`Map<objectKey, { previewUrl: string; fileName: string; isImage: boolean }>`) cleanly inside React state and revoke created blob URLs on removal/unmount.
- `requestUploadUrlFn`:
  - Room photo upload (`brief_photo`): `compressImageToWebp` -> `requestUploadUrlFn({ purpose: 'brief_photo', ... })` -> `uploadFileToPresignedPutUrl`.
  - Sketch/floor plan upload (`brief_sketch`): if MIME in `MEDIA_ALLOWED_IMAGE_MIMES`, compress via `compressImageToWebp` first; if PDF/ZIP, upload untouched (`blob: file`) via `requestUploadUrlFn({ purpose: 'brief_sketch', ... })` -> `uploadFileToPresignedPutUrl`.
- Submit triggers `submitBriefApplicationFn({ data: payload })` and navigates to `/orders/${result.orderId}` via `router.navigate({ href: ... })`.
- `BriefSkeleton` & `BriefErrorBoundary` mirror `max-w-4xl` layout cleanly.

- [ ] **Step 4: Run lint, typecheck, and Task 3 tests**

Run: `bun run lint && bun x tsc --noEmit && bun test tests/brief.test.ts`
Expected: PASS on all tests with 0 lint/TS errors.

- [ ] **Step 5: Commit Task 3**

```bash
git add src/components/brief/ tests/brief.test.ts
git commit -m "feat(brief): implement 3-step spatial brief builder UI with TanStack Form and R2 uploads"
```

---

### Task 4: `/apply/$designerId` Route, Quality Gates & `TASK.md` Update

**Files:**
- Create: `src/routes/apply.$designerId.tsx`
- Modify: `TASK.md:65-74`
- Test: `tests/brief.test.ts`

**Interfaces:**
- Consumes: `requireAuthBeforeLoad` (`@/lib/auth-guards`), `getBriefBuilderInitFn` (`@/server/functions/brief`), `BriefBuilderView`, `BriefSkeleton`, `BriefErrorBoundary` (`@/components/brief/*`).
- Produces: Client-only `/apply/$designerId` route (`src/routes/apply.$designerId.tsx`) passing `designerId`, `viewer`, and `data` into `<BriefBuilderView />`.

- [ ] **Step 1: Add failing route integration test to `tests/brief.test.ts`**

Append `describe('Task 4: /apply/$designerId Route & Navigation', ...)` asserting:
1. `src/routes/apply.$designerId.tsx` declares `createFileRoute('/apply/$designerId')`, enforces `requireAuthBeforeLoad({ location, allowedRoles: ['client'] })`, calls `getBriefBuilderInitFn({ data: { designerId: params.designerId } })`, and configures `pendingComponent: BriefSkeleton` and `errorComponent: BriefErrorBoundary`.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/brief.test.ts`
Expected: FAIL because `src/routes/apply.$designerId.tsx` does not exist yet.

- [ ] **Step 3: Implement `src/routes/apply.$designerId.tsx`**

Implement `Route` with `beforeLoad` enforcing `allowedRoles: ['client']`, `loader` loading designer + Client favorites via `getBriefBuilderInitFn`, `pendingComponent: BriefSkeleton`, `errorComponent: BriefErrorBoundary`, and `head` title.

- [ ] **Step 4: Run full Phase 5 quality gates and update `TASK.md`**

Run:
```bash
bun run build && bun run lint && bun test && bun x tsc --noEmit && (rg -l 'getServerEnv|neondatabase|seedDatabase|auth-guard|r2\.ts|services/brief|services/explore' .output/public/assets/ || echo "CLIENT_BUNDLE_CLEAN")
```
Expected: Vite build regenerates `src/routeTree.gen.ts` with `'/apply/$designerId'`, `eslint` passes 0 errors, ALL test suites pass, `tsc --noEmit` reports 0 errors, and client bundle outputs `CLIENT_BUNDLE_CLEAN`.

Update [`TASK.md`](../../../TASK.md) Fase 5 checkboxes (`[x]`) ONLY after verifying all checks pass cleanly.

- [ ] **Step 5: Commit Task 4**

```bash
git add src/routes/apply.$designerId.tsx tests/brief.test.ts TASK.md
git commit -m "feat(brief): wire /apply/$designerId route and verify spatial brief builder flow"
```
