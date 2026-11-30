# Fase 4 — Halaman Cari (`/explore`: Desainer, Inspirasi & Favorit) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the 3-mode `/explore` discovery experience (`Desainer`, `Inspirasi`, and Client-only `Favorit`) with multi-facet search and filtering, verified rating calculations from completed-order `reviews`, Client favorite bookmarking, deep links from Landing room categories, and resilient route boundaries.

**Architecture:** Isomorphic Zod search/filter schemas, tab definitions, and pure card DTOs live in `src/lib/schema/explore.ts` with resilient `.catch(...)` query parameter recovery. Database queries, verified review aggregations (matching `reviews.designerId = designer_profiles.userId`), 5-minute online presence evaluation (`isDesignerOnline`), and Client bookmark annotation live in pure DI functions inside `src/server/services/explore.ts` behind client-safe dynamic-import `createServerFn` wrappers in `src/server/functions/explore.ts`. Modular UI components under `src/components/explore/` mount inside `<AppShell maxWidth="wide">` (`max-w-7xl` with role-aware `BottomNavigation` `< md` for Clients and unobstructed `16/10` photography cards).

**Tech Stack:** TanStack Start (`@tanstack/react-start`), TanStack Router (`@tanstack/react-router` search params), Drizzle ORM (`drizzle-orm`), Zod v4, Base UI (`@base-ui/react`), Lucide React, Bun Test.

**Spec:** [`TASK.md`](../../../TASK.md) (Fase 4), [`PRD.md`](../../../PRD.md) (Sections 4.2, 4.9, 4.10), [`DESIGN.md`](../../../DESIGN.md) (Sections 1, 2, 4, 5), [`AGENTS.md`](../../../AGENTS.md) (Rules 1, 2, 8, 9, 10).

## Global Constraints

- **Base UI (`@base-ui/react`) Only — Zero `asChild`:** Always use the `render` prop or `buttonVariants` on `<Link>`/`<a>`; never write `asChild`.
- **Server Isolation (`AGENTS.md` Rule 2):** `src/lib/schema/explore.ts`, components, and `src/server/functions/explore.ts` top-level scopes must never import `db`, `getServerEnv`, `@/server/auth`, or `drizzle-orm`; server functions dynamically `await import('@/server/services/explore.ts')` inside `.handler(...)`.
- **Unified App Navigation & Sub-Navigation (`FR-03`, `FR-23`, `FR-25`, `AGENTS.md` Rule 8):**
  - `Favorit` lives exclusively as the 3rd sub-navigation tab inside `/explore` (only for Client accounts / prompts sign-in if unauthenticated; never exposed to Designers or global navbar/bottom bar).
  - `/explore` uses `AppShell` with `maxWidth="wide"` (`max-w-7xl`), showing smartphone `BottomNavigation` (`Beranda`, `Cari`, `Pesanan`, `Profil`) for authenticated Clients and hiding `BottomNavigation` for Guests/Designers.
- **Unobstructed Photography & Verified Metrics (`DESIGN.md` Pillar 2, Rule 4):** Portfolio and designer cover photos (`16/10` `AspectRatio`) must stay free of overlaid badges, pills, or save buttons — place rating tags, city, room category, and `"Simpan Favorit"` / `"Tersimpan"` controls cleanly below the image. Compute `averageRating` & `reviewCount` strictly from real `reviews` rows (`null` / *"Belum ada ulasan"* when 0 reviews).
- **Lint & Visual Discipline:** Zero emojis anywhere; follow all 6 `@shadcn/lint` rules (`no-restyle`, `no-raw-colors`, `no-arbitrary-values`, `no-inline-styles`, `no-unknown-classes`, `require-static-classes`). Native `<select>`/`<option>` controls must use `bg-popover text-popover-foreground` for Dark Mode readability.
- **Quality Gates Before Every Claim:** `bun run build`, `bun run lint`, `bun test`, `bun x tsc --noEmit`, and client bundle isolation check.

## Review Focus

1. **Zero-review `minRating` exclusion & no fabricated scores:** Designers with 0 `reviews` rows must report `averageRating: null` and `reviewCount: 0` (rendered as `"Belum ada ulasan"`), and applying `minRating >= 1` must exclude unreviewed designers (`averageRating === null`) cleanly without `NaN` or synthetic scores.
2. **Designer or Guest access on `?tab=favorites`:** Unauthenticated visitors opening `/explore?tab=favorites` must receive a clean sign-in callout (never a 500 error or leaked bookmarks); `'designer'` users must never see the `Favorit` sub-nav tab or `Simpan Favorit` controls, and `getClientFavoritesLogic` must reject `'designer'` callers (`FORBIDDEN`).
3. **Malformed URL query parameters & inverted price range:** Invalid search strings (`?tab=invalid&minPrice=-50&minRating=99&room=palace`) must recover safely via Zod `.catch(...)` fallbacks without crashing into `ExploreErrorBoundary`, and `minPrice > maxPrice` must return an empty match list cleanly.
4. **Cross-field search & `startingPrice === null` under price filtering:** `q` must match across designer name, city, bio, and style tags (plus work title/description in `Inspirasi`), while explicit `minPrice`/`maxPrice` filters must exclude designers with `startingPrice === null` ("Harga sesuai penawaran") when numeric price bounds are requested.
5. **Client bundle isolation & unobstructed photography:** `src/server/functions/explore.ts` and `src/lib/schema/explore.ts` must keep server-only modules out of client assets, and image frames must contain no overlaid pills or heart buttons on top of `<img>`.

---

### Task 1: Isomorphic Explore Search/Filter Schemas & Pure Match Helpers

**Files:**
- Create: `src/lib/schema/explore.ts`
- Test: `tests/explore.test.ts`

**Interfaces:**
- Consumes: `ROOM_CATEGORIES`, `roomCategorySchema`, `type RoomCategory` from `@/lib/schema/domain`; `DESIGN_STYLE_PRESETS`, `isDesignerOnline`, `portfolioWorkItemSchema`, `type PortfolioWorkItem` from `@/lib/schema/profile`; `formatStartingPrice` from `@/lib/schema/landing`.
- Produces (`src/lib/schema/explore.ts`):
  - `EXPLORE_TABS = ['designers', 'inspirations', 'favorites'] as const`, `exploreTabSchema`, `type ExploreTab`
  - `EXPLORE_PRICE_RANGES` (preset IDR range options for UI select/chips), `EXPLORE_RATING_OPTIONS` (`[4, 4.5, 5]` / `[3, 4, 4.5]`)
  - `exploreFiltersSchema`, `type ExploreFilters`, `exploreSearchSchema` (route URL query parser with `.catch(...)` recovery)
  - `exploreDesignerCardSchema`, `type ExploreDesignerCard` (`id`, `userId`, `name`, `avatarUrl`, `coverUrl`, `bio`, `city`, `startingPrice`, `styles`, `roomTypes`, `lastSeenAt`, `averageRating`, `reviewCount`)
  - `exploreInspirationCardSchema`, `type ExploreInspirationCard` (`id`, `designerId`, `designerUserId`, `designerName`, `designerAvatarUrl`, `designerCity`, `designerLastSeenAt`, `designerStartingPrice`, `designerAverageRating`, `designerReviewCount`, `designerStyles`, `title`, `description`, `imageUrl`, `category`, `completionYear`, `isFavorited`)
  - `explorePageDataSchema`, `type ExplorePageData` (`tab`, `filters`, `designers`, `inspirations`, `favorites`, `availableCities`, `availableStyles`, `favoritesRequiresAuth`)
  - Pure predicate helpers: `hasActiveExploreFilters(filters: ExploreFilters): boolean`, `matchesExploreDesigner(card: ExploreDesignerCard, filters: ExploreFilters, now?: Date): boolean`, `matchesExploreInspiration(card: ExploreInspirationCard, filters: ExploreFilters, now?: Date): boolean`.

- [ ] **Step 1: Write failing tests in `tests/explore.test.ts` for search/filter schemas, query recovery, and designer/inspiration match predicates**

Test:
1. `exploreSearchSchema` parses valid queries (`?tab=inspirations&q=japandi&room=bedroom&minPrice=1000000&maxPrice=4000000&minRating=4&onlineOnly=true`) cleanly AND recovers safely with defaults when given malformed search inputs (`tab: 'unknown'`, `minPrice: -100`, `minRating: 9`, `room: 'spaceship'`).
2. `matchesExploreDesigner` matches `q` across name, city, bio, and style tags (case-insensitive), filters by `room` in `roomTypes`, `style` in `styles`, `city`, `onlineOnly` via `isDesignerOnline`, excludes `startingPrice === null` when numeric price bounds are active, handles `minPrice > maxPrice` cleanly (`false`), and excludes unreviewed (`averageRating: null`) designers when `minRating` is active.
3. `matchesExploreInspiration` filters works by `category === filters.room`, matches `q` across work title/description/designer name/city/styles, and applies `city`, `style`, `minPrice`/`maxPrice`, `minRating`, and `onlineOnly`.
4. `hasActiveExploreFilters` returns `false` for empty default filters and `true` whenever `q`, `room`, `style`, `city`, `minPrice`, `maxPrice`, `minRating`, or `onlineOnly` is set.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/explore.test.ts`
Expected: FAIL because `@/lib/schema/explore` does not exist yet.

- [ ] **Step 3: Implement `src/lib/schema/explore.ts`**

Create `src/lib/schema/explore.ts` with resilient Zod schemas (`exploreSearchSchema`, `exploreFiltersSchema`, card & page DTO schemas), curated price-range/rating filter options, `hasActiveExploreFilters`, `matchesExploreDesigner`, and `matchesExploreInspiration`. Keep zero server imports.

- [ ] **Step 4: Run lint, typecheck, and Task 1 tests**

Run: `bun run lint && bun x tsc --noEmit && bun test tests/explore.test.ts`
Expected: PASS on all tests with 0 lint/TS errors.

- [ ] **Step 5: Commit Task 1**

```bash
git add src/lib/schema/explore.ts tests/explore.test.ts
git commit -m "feat(explore): add isomorphic explore filter schemas, DTOs, and matching helpers"
```

---

### Task 2: Explore Server Service & Client-Safe Server Functions

**Files:**
- Create: `src/server/services/explore.ts`
- Create: `src/server/functions/explore.ts`
- Test: `tests/explore.test.ts`

**Interfaces:**
- Consumes: `getSessionUser`, `requireAuthenticatedUser` from `@/server/services/auth-guard`; `isDatabaseConfigured` from `@/server/services/landing`; contracts & matchers from `@/lib/schema/explore`; `roomCategorySchema` from `@/lib/schema/domain`; `designerProfiles`, `portfolioItems`, `favorites`, `reviews`, `user` from `@/server/db/schema/index.ts`.
- Produces:
  - `src/server/services/explore.ts`:
    - `ExploreError` (`UNAUTHORIZED`, `FORBIDDEN`, `VALIDATION_ERROR`)
    - Pure DI functions:
      - `getExploreDesignersLogic(filters, deps)`
      - `getExploreInspirationsLogic(filters, viewerUser, deps)`
      - `getClientFavoritesLogic(viewerUser, filters, deps)`
      - `getExplorePageDataLogic(input, viewerUser, deps)`
    - Live Drizzle DB queries + wrappers (`getExploreDesigners`, `getExploreInspirations`, `getClientFavorites`, `getExplorePageData`)
  - `src/server/functions/explore.ts`: `getExploreDesignersFn`, `getExploreInspirationsFn`, `getClientFavoritesFn`, `getExplorePageDataFn`.

- [ ] **Step 1: Add failing tests to `tests/explore.test.ts` for pure explore queries, review SQL aggregation rules, client favorite authorization, and bundle isolation**

Append `describe('Task 2: Explore Services, Real Rating Aggregation & Favorites Access', ...)` checking:
1. `getExploreDesignersLogic` computes `averageRating` & `reviewCount` strictly from real `reviews` matching `profile.userId` (returning `null` / `0` when none exist), picks cover image (`isCover` first, fallback first sorted work, or `null`), respects `isDbConfigured() === false` by returning `[]`, and applies search/filters (`room`, `style`, `city`, `minPrice`, `maxPrice`, `minRating`, `onlineOnly`).
2. `getExploreInspirationsLogic` returns portfolio works annotated with designer city/online/rating metadata and sets `isFavorited: true` strictly for logged-in `'client'` users matching saved `favoritePortfolioIds` (always `false` for Guests and Designers).
3. `getClientFavoritesLogic` returns only saved works for `'client'` matching active search/filters, throws `ExploreError` (`UNAUTHORIZED`) for `null` and (`FORBIDDEN`) for `'designer'`.
4. `getExplorePageDataLogic` handles `'favorites'` tab cleanly when `viewerUser === null` (`favoritesRequiresAuth: true`, empty `favorites`) and resets `'favorites'` to `'designers'` when `viewerUser?.role === 'designer'`; also aggregates sorted distinct `availableCities` & `availableStyles`.
5. Client bundle isolation test verifying `src/server/functions/explore.ts` imports zero `@/server/db`, `@/server/env`, `@/server/auth`, or `drizzle-orm` at top level and exports `['getClientFavoritesFn', 'getExploreDesignersFn', 'getExploreInspirationsFn', 'getExplorePageDataFn']`.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/explore.test.ts`
Expected: FAIL because `@/server/services/explore` and `@/server/functions/explore` do not exist yet.

- [ ] **Step 3: Implement `src/server/services/explore.ts` and `src/server/functions/explore.ts`**

- In `src/server/services/explore.ts`:
  - Build a shared query helper `loadExploreSnapshotFromDb(viewerClientId: string | null)` (when `isDatabaseConfigured` is `true`) that fetches:
    1. All active designers (`designerProfiles` inner-joined `user` where `eq(user.role, 'designer')`, ordered `desc(designerProfiles.lastSeenAt), desc(designerProfiles.updatedAt)`).
    2. All `portfolioItems` belonging to those designer profile IDs (`orderBy(desc(portfolioItems.isCover), asc(portfolioItems.sortOrder), desc(portfolioItems.createdAt))`).
    3. Aggregated review stats (`SELECT designer_id, COUNT(*)::int, AVG(rating)::float FROM reviews GROUP BY designer_id` or `inArray(reviews.designerId, designerUserIds)`) keyed by `designerUserId`!
    4. Client's saved `favorites` (`portfolioItemId`, ordered `desc(favorites.createdAt)`) ONLY when `viewerClientId` is non-null.
  - Reuse `getExploreDesignersLogic`, `getExploreInspirationsLogic`, `getClientFavoritesLogic`, and `getExplorePageDataLogic` over clean DI `ExploreDataSourceDeps` so every query path is 100% unit-tested without live Postgres!
- In `src/server/functions/explore.ts`:
  - Thin `createServerFn` wrappers using dynamic `await import(...)` inside `.handler(...)`.

- [ ] **Step 4: Run lint, typecheck, and Task 2 tests**

Run: `bun run lint && bun x tsc --noEmit && bun test tests/explore.test.ts`
Expected: PASS on all tests with 0 lint/TS errors.

- [ ] **Step 5: Commit Task 2**

```bash
git add src/server/services/explore.ts src/server/functions/explore.ts tests/explore.test.ts
git commit -m "feat(explore): add explore services, verified review aggregation, and server functions"
```

---

### Task 3: `/explore` Gallery UI Components (Sub-Nav, Filters, Cards, Skeleton & Error Boundary)

**Files:**
- Create: `src/components/explore/explore-filter-bar.tsx`
- Create: `src/components/explore/explore-designer-card.tsx`
- Create: `src/components/explore/explore-inspiration-card.tsx`
- Create: `src/components/explore/explore-view.tsx`
- Create: `src/components/explore/explore-skeleton.tsx`
- Create: `src/components/explore/explore-error-boundary.tsx`
- Test: `tests/explore.test.ts`

**Interfaces:**
- Consumes: `AppShell` (`maxWidth="wide"`), `ExplorePageData`, `ExploreTab`, `ExploreFilters`, `EXPLORE_PRICE_RANGES`, `EXPLORE_RATING_OPTIONS`, `hasActiveExploreFilters` (`@/lib/schema/explore`), `ROOM_CATEGORIES`, `getRoomCategoryLabel`, `DESIGN_STYLE_PRESETS`, `isDesignerOnline`, `formatLastSeenLabel` (`@/lib/schema/profile`), `formatStartingPrice` (`@/lib/schema/landing`), `toggleFavoriteFn` (`@/server/functions/profile`).
- Produces: `ExploreFilterBar`, `ExploreDesignerCard`, `ExploreInspirationCard`, `ExploreView`, `ExploreSkeleton`, `ExploreErrorBoundary`.

- [ ] **Step 1: Add failing SSR UI & resilience tests to `tests/explore.test.ts`**

Append `describe('Task 3: /explore Components, Sub-Navigation & Clean Photography', ...)` asserting via `renderToStaticMarkup` inside `RouterContextProvider`:
1. `ExploreView` with `tab: 'designers'` and `'client'` viewer renders inside `max-w-7xl` `AppShell` with Client `BottomNavigation` (`Beranda`, `Cari`, `Pesanan`, `Profil`), sub-navigation tabs `Desainer`, `Inspirasi`, and `Favorit`, `<search>` bar + filter controls (`Kategori Ruangan`, `Gaya Desain`, `Kota`, `Rentang Harga`, `Rating Minimum`, `Hanya Online`), designer cards displaying city, online status, verified rating or `'Belum ada ulasan'`, `formatStartingPrice`, and `'Lihat Profil'` link to `/designers/${designer.id}`.
2. `ExploreView` with `tab: 'inspirations'` renders inspiration cards with unobstructed `16/10` images, category/year metadata, designer link, and Client `'Simpan Favorit'` / `'Tersimpan'` button below the image (never overlaid on top of photo); zero emojis.
3. `ExploreView` for `'designer'` viewer omits both `BottomNavigation` and the `Favorit` sub-nav tab; for Guest (`viewer: null`) opening `tab: 'favorites'` shows a friendly sign-in callout without crashing.
4. `ExploreSkeleton` and `ExploreErrorBoundary` render inside `max-w-7xl` with skeleton blocks and `'Coba Lagi'` retry trigger.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/explore.test.ts`
Expected: FAIL because `src/components/explore/*` components do not exist yet.

- [ ] **Step 3: Implement `src/components/explore/*` modular UI components**

- `explore-filter-bar.tsx`:
  - Sub-navigation tab bar (`Desainer`, `Inspirasi`, plus `Favorit` when `showFavoritesTab` is `true` — i.e., `viewer?.role !== 'designer'`) built with accessible `<button type="button">` tabs (`aria-pressed` / active underline tokens, zero `shadcn/no-restyle`).
  - `<search>` landmark containing `<form>` with text search `<Input id="explore-search-input" name="q" ... />`, submit `<Button type="submit">Cari</Button>`, and expandable/inline filter controls:
    - Native `<select>` controls with `bg-popover text-popover-foreground` on `<select>` & `<option>` for `Kategori Ruangan` (`room`), `Gaya Desain` (`style`), `Kota` (`city`), `Rentang Harga Awal` (`EXPLORE_PRICE_RANGES`), and `Rating Minimum` (`EXPLORE_RATING_OPTIONS`).
    - Accessible toggle `<input type="checkbox" id="explore-online-only" ... />` + `<Label htmlFor="explore-online-only">Hanya desainer online</Label>`.
    - `"Reset Filter"` `<Button type="button" variant="ghost">` shown when `hasActiveExploreFilters(filters)` is `true`.
- `explore-designer-card.tsx`:
  - Renders `<Card variant="media-top" interactive>` with clean `<AspectRatio ratio={16 / 10}>` cover image (or `CompassIcon` placeholder), avatar, name, city (`MapPinIcon`), online/offline dot, verified rating badge (`StarIcon` + `4.5 (2)` or `'Belum ada ulasan'`), bio excerpt, style badges (max 3 + `+N`), `formatStartingPrice(startingPrice)`, and full-width `'Lihat Profil'` `<Link>` to `/designers/$designerId`.
- `explore-inspiration-card.tsx`:
  - Renders `<Card variant="media-top" interactive>` with clean unobstructed `<AspectRatio ratio={16 / 10}>` work photo, `CardHeader` below image (`Badge` category + year, title, description, designer avatar/name/city `<Link to="/designers/$designerId">`), and `CardFooter`:
    - When `viewer?.role === 'client'`: `<Button type="button" size="sm" variant={isFavorited ? 'default' : 'outline'} aria-pressed={isFavorited} onClick={...}>` (`'Tersimpan'` vs `'Simpan Favorit'`).
    - When `viewer === null`: subtle `<Button size="sm" variant="ghost" render={<a href="/" />}>Masuk untuk simpan</Button>`.
    - Omitted for `viewer?.role === 'designer'`.
- `explore-view.tsx`:
  - Orchestrates sub-nav tab switches, search/filter URL updates (`onUpdateSearch`), optimistic/safe `toggleFavoriteFn` state (`favoriteOverrides` + inline destructive `<Alert>`), and calm `<Empty variant="outline">` states for empty designer results, empty inspirations, unauthenticated `Favorit` state, and empty saved Client favorites (`"Belum ada inspirasi favorit"` with CTA `"Jelajahi Inspirasi"`).
- `explore-skeleton.tsx` & `explore-error-boundary.tsx`: mirror `max-w-7xl` layout cleanly (`ExploreSkeleton` with filter + 3-col grid skeletons; `ExploreErrorBoundary` with Indonesian copy + `'Coba Lagi'`).

- [ ] **Step 4: Run lint, typecheck, and Task 3 tests**

Run: `bun run lint && bun x tsc --noEmit && bun test tests/explore.test.ts`
Expected: PASS on all tests with 0 lint/TS errors.

- [ ] **Step 5: Commit Task 3**

```bash
git add src/components/explore/ tests/explore.test.ts
git commit -m "feat(explore): implement 3-mode /explore gallery UI, filters, cards, and resilience boundaries"
```

---

### Task 4: `/explore` Route, Landing Deep Links, Quality Gates & `TASK.md` Update

**Files:**
- Create: `src/routes/explore.tsx`
- Modify: `src/components/landing/rooms-section.tsx:20-89`
- Modify: `src/components/landing/hero-section.tsx:45-58`
- Modify: `TASK.md:55-62`
- Test: `tests/explore.test.ts`

**Interfaces:**
- Consumes: `exploreSearchSchema` (`@/lib/schema/explore`), `redirectIfUnonboardedBeforeLoad` (`@/lib/auth-guards`), `getExplorePageDataFn` (`@/server/functions/explore`), `ExploreView`, `ExploreSkeleton`, `ExploreErrorBoundary` (`@/components/explore/*`).
- Produces: `/explore` route (`src/routes/explore.tsx`) updating search params cleanly on filter/tab interactions, plus direct `/explore` navigation links from Landing Page Hero & Room Categories.

- [ ] **Step 1: Add failing route & landing-link tests to `tests/explore.test.ts`**

Append `describe('Task 4: /explore Route & Landing Navigation Integration', ...)` asserting:
1. `src/routes/explore.tsx` defines `validateSearch` using `exploreSearchSchema`, `beforeLoad: redirectIfUnonboardedBeforeLoad`, `loaderDeps` forwarding search filters cleanly to `getExplorePageDataFn`, `pendingComponent: ExploreSkeleton`, and `errorComponent: ExploreErrorBoundary`.
2. `src/components/landing/rooms-section.tsx` category cards link to `/explore` with `tab: 'inspirations'` and `room: category.slug` (and `SectionHead` action links to `/explore`).
3. `src/components/landing/hero-section.tsx` primary CTA links to `/explore` (`Jelajahi Desainer` / `Lihat Daftar Desainer`).

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/explore.test.ts`
Expected: FAIL because `src/routes/explore.tsx` does not exist yet and Landing components still point to `#designers`.

- [ ] **Step 3: Implement `src/routes/explore.tsx` and update `RoomsSection` & `HeroSection`**

- In `src/routes/explore.tsx`:
  - `validateSearch: (search: Record<string, unknown>) => exploreSearchSchema.parse(search)`
  - `beforeLoad: async ({ location }) => redirectIfUnonboardedBeforeLoad({ location })`
  - `loaderDeps: ({ search }) => ({ search })`
  - `loader: async ({ deps }) => getExplorePageDataFn({ data: deps.search })`
  - `pendingComponent: ExploreSkeleton`, `errorComponent: ExploreErrorBoundary`
  - `ExplorePage` reads `user` from `Route.useRouteContext()`, `data` from `Route.useLoaderData()`, and passes `onUpdateSearch={(next) => void navigate({ search: next })}` to `<ExploreView />`.
- In `src/components/landing/rooms-section.tsx` (`SectionHead` needs minor check or `<Link to="/explore" search={{ tab: 'inspirations', room: category.slug }} ...>` on category cards + `actionHref="/explore"` cleanly — verify `SectionHead` uses `<a href={actionHref}>` which works directly with `/explore` or update `SectionHead` if desired!).
- In `src/components/landing/hero-section.tsx`: update `<a href="#designers">` CTA to `<Link to="/explore" className={buttonVariants({ variant: 'beige', size: 'lg' })}>`.

- [ ] **Step 4: Run full Phase 4 quality gates and update `TASK.md`**

Run:
```bash
bun run build && bun run lint && bun test && bun x tsc --noEmit && (rg -l 'getServerEnv|neondatabase|seedDatabase|auth-guard|r2\.ts|services/explore' .output/public/assets/ || echo "CLIENT_BUNDLE_CLEAN")
```
Expected: Vite build regenerates `src/routeTree.gen.ts` with `'/explore'`, `eslint` passes 0 errors, ALL unit test suites (`tests/landing.test.ts`, `tests/schema.test.ts`, `tests/auth.test.ts`, `tests/media.test.ts`, `tests/profile.test.ts`, `tests/explore.test.ts`) pass cleanly, `tsc --noEmit` reports 0 errors, and client bundle outputs `CLIENT_BUNDLE_CLEAN`.

Update [`TASK.md`](../../../TASK.md) Fase 4 checkboxes (`[x]`) ONLY after verifying all checks above pass cleanly.

- [ ] **Step 5: Commit Task 4**

```bash
git add src/routes/explore.tsx src/components/landing/rooms-section.tsx src/components/landing/hero-section.tsx tests/explore.test.ts TASK.md
git commit -m "feat(explore): wire /explore route, landing deep links, and full exploration flow"
```
