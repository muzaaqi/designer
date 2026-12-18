# Role Admin & Halaman Admin (`/admin`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a non-public `admin` role with strict server/route auth guards and build a comprehensive `/admin` console covering platform overview metrics, user/designer management, order & DOKU escrow monitoring, and review/portfolio moderation.

**Architecture:** Expand `USER_ROLES` to include `'admin'` while keeping public onboarding strictly limited to `ONBOARDING_ROLES = ['client', 'designer']`. Provision admin accounts via deterministic database seeding plus an idempotent `db:promote-admin` CLI helper. Build an isolated admin domain layer (`src/lib/schema/admin.ts`, `src/server/services/admin.ts`, `src/server/functions/admin.ts`) and modular shadcn/Base UI panels under `src/components/admin/` mounted at `/admin` (`max-w-7xl`). No PostgreSQL schema migration is needed because `user.role` is already a `text` column.

**Tech Stack:** TanStack Start (React 19, TanStack Router), Drizzle ORM (Neon PostgreSQL), Better Auth, Zod v4, Base UI (`@base-ui/react`) + shadcn/ui, Lucide React, Bun test.

**Spec:** User requirements Item #4 (Masukan Dosen #3 — Role Admin & Halaman Admin `/admin`) & [`AGENTS.md`](../../../AGENTS.md).

## Global Constraints

- Base UI (`@base-ui/react`) polymorphism MUST use `render` prop, NEVER `asChild` (`AGENTS.md` Rule 1).
- Client components MUST NEVER import `db` or `@/server/services/*`; all server I/O goes through `createServerFn` with dynamic imports + pure `*Logic` helpers (`AGENTS.md` Rule 2).
- `admin` MUST NEVER be selectable via public `/onboarding` or client-side Better Auth profile updates (`input: false`).
- Append-only ledger invariant: admin escrow metrics MUST be computed strictly via `SUM` aggregations on `ledger_entries` (`AGENTS.md` Rule 5).
- Route resilience: `/admin` MUST declare `pendingComponent` (`AdminSkeleton`) and `errorComponent` (`AdminErrorBoundary`) and use `maxWidth="wide"` (`max-w-7xl`) (`AGENTS.md` Rule 8).
- Zero emojis in UI, copy, tests, and docs; use Lucide React icons only (`AGENTS.md` Rule 9).
- All quality gates must pass before finishing: `bun run lint`, `bun x tsc --noEmit`, `bun test`, `bun run build`, and `bun run db:generate`.
- Do NOT run `git push` unless explicitly requested by the user.

## Review Focus

- **Privilege escalation via `/onboarding`:** Submitting `{ role: 'admin' }` to `onboardingRequestSchema` or `completeOnboardingLogic`, or passing `?intent=admin` to `resolveOnboardingIntent`, must reject with `400 INVALID_ROLE` / return `null`.
- **Non-admin access to `/admin` and admin server functions:** Calling any admin `*Logic` function as unauthenticated (`401`), `client` (`403`), or `designer` (`403`) must fail closed; `/admin` route `beforeLoad` must enforce `allowedRoles: ['admin']`.
- **Admin self-demotion lockout:** Calling `updateUserRoleByAdminLogic` where `actor.id === targetUserId` and `role !== 'admin'` must reject with `409 CONFLICT`.
- **Cover reassignment on portfolio moderation delete:** Deleting a designer's `isCover: true` portfolio item via `deletePortfolioItemByAdminLogic` must atomically promote the next remaining item (`sortOrder ASC, createdAt DESC`) to `isCover = true` so the designer's Explore card keeps a cover image.
- **Escrow aggregation with paid extra revisions:** `getAdminDashboardDataLogic` must compute `totalEscrowReceived` across all `payment_received` ledger entries (base offers + paid extra revisions) and derive `inEscrowBalance = Math.max(0, totalEscrowReceived - totalEscrowReleased)` strictly by sum.

---

### Task 1: Admin Role Contracts, Auth Guards, Navigation & Provisioning

**Files:**
- Modify: `src/lib/schema/domain.ts:3-8`
- Modify: `src/lib/schema/auth.ts:1-234`
- Modify: `src/server/db/schema/auth.ts:1-13`
- Modify: `src/server/services/auth-guard.ts:1-65, 217-295`
- Modify: `src/routes/profile.tsx:9-12`
- Modify: `src/components/layout/app-navbar.tsx:1-40`
- Modify: `src/integrations/better-auth/header-user.tsx:1-10, 148-200`
- Modify: `src/components/onboarding/role-onboarding-view.tsx:10-120`
- Modify: `src/server/db/seed.ts:69-165, 445-460`
- Create: `src/server/db/promote-admin.ts`
- Modify: `package.json:16-24`
- Test: `tests/auth.test.ts`, `tests/schema.test.ts`

**Interfaces:**
- Produces (`src/lib/schema/domain.ts`): `USER_ROLES = ['client', 'designer', 'admin'] as const`, `ONBOARDING_ROLES = ['client', 'designer'] as const`, `onboardingRoleValueSchema`, `OnboardingRole`
- Produces (`src/lib/schema/auth.ts`): `APP_NAV_ITEMS_ADMIN`, `AppNavIconKey` including `'shield'`, `onboardingRoleSchema` / `onboardingRequestSchema` strictly restricted to `OnboardingRole`, `resolvePostAuthRedirect('admin', redirectTo?)`, `shouldShowBottomNavigation(pathname, 'admin')`
- Produces (`src/server/db/promote-admin.ts`): `promoteUserToAdminByEmailLogic(email, deps)` and CLI entrypoint wired to `bun run db:promote-admin <email>`

- [ ] **Step 1: Write failing unit tests for `admin` role auth contracts, onboarding rejection, navigation, and admin provisioning**

Add tests in `tests/auth.test.ts` verifying:
- `USER_ROLES` equals `['client', 'designer', 'admin']` and `sessionUserSchema` accepts `role: 'admin'`
- `onboardingRequestSchema` rejects `{ role: 'admin' }`, `resolveOnboardingIntent('admin')` returns `null`, and `completeOnboardingLogic` rejects `role: 'admin'` with `400 INVALID_ROLE` (Review Focus #1)
- `resolvePostAuthRedirect('admin')` returns `'/admin'`, `resolvePostAuthRedirect('admin', '/admin')` returns `'/admin'`, and `resolvePostAuthRedirect('admin', '/orders')` returns `'/admin'`
- `getAppNavItems('admin')` returns `[{ label: 'Beranda', href: '/' }, { label: 'Admin', href: '/admin' }]` with strict 1-word labels; `shouldShowBottomNavigation` returns `true` for `'/'` and `'/admin'`, and `false` for `'/orders'`, `'/profile'`, `'/explore'`
- `requireAuthenticatedUserLogic(adminUser, { allowedRoles: ['admin'] })` passes while `clientUser` and `designerUser` fail with `403 FORBIDDEN` (Review Focus #2)
- `promoteUserToAdminByEmailLogic` trims/lowercases email, promotes matching user to `'admin'`, and throws on invalid email or missing user

Add test in `tests/schema.test.ts` verifying `getSampleSeedDataset().admin.role === 'admin'`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test tests/auth.test.ts tests/schema.test.ts`
Expected: FAIL because `USER_ROLES` does not include `'admin'`, `APP_NAV_ITEMS_ADMIN` does not exist, and `promote-admin.ts` does not exist.

- [ ] **Step 3: Implement role expansion, auth guards, navigation, seed admin, and promote-admin CLI**

1. `src/lib/schema/domain.ts`: export `USER_ROLES = ['client', 'designer', 'admin'] as const`, `ONBOARDING_ROLES = ['client', 'designer'] as const`, `onboardingRoleValueSchema = z.enum(ONBOARDING_ROLES)`, `OnboardingRole`.
2. `src/lib/schema/auth.ts`:
   - Scope `onboardingRoleSchema`, `onboardingRequestSchema`, and `resolveOnboardingIntent` to `onboardingRoleValueSchema` / `OnboardingRole`.
   - Add `'shield'` to `AppNavIconKey`, export `APP_NAV_ITEMS_ADMIN = [{ key: 'home', label: 'Beranda', href: '/', iconKey: 'home' }, { key: 'admin', label: 'Admin', href: '/admin', iconKey: 'shield' }]`.
   - Update `getAppNavItems`, `shouldShowBottomNavigation`, and `resolvePostAuthRedirect` for `'admin'`.
3. `src/server/db/schema/auth.ts`: type `user.role` as `.$type<UserRole>()`.
4. `src/server/services/auth-guard.ts`: update `OnboardingDependencies.claimRoleOnce`, `completeOnboardingLogic`, and `completeOnboarding` to accept `OnboardingRole` (runtime check via `onboardingRequestSchema` guarantees `'admin'` returns `400 INVALID_ROLE`).
5. `src/routes/profile.tsx`: pass `allowedRoles: ['client', 'designer']` into `requireAuthBeforeLoad`.
6. `src/components/layout/app-navbar.tsx` & `src/integrations/better-auth/header-user.tsx` & `src/components/onboarding/role-onboarding-view.tsx`:
   - Render `<ShieldIcon />` for `'shield'` in `renderAppNavIcon`.
   - In `BetterAuthHeader`, show `<ShieldIcon /> Admin` (`/admin`) for `activeUser.role === 'admin'`, and `Pesanan` / `Profil` only for `client` / `designer`.
   - Narrow `RoleOnboardingView` props and `ROLE_OPTIONS` to `OnboardingRole`.
7. `src/server/db/seed.ts`: add deterministic `admin` user (`seed-user-admin-1`, `admin@ruangdesain.id`, `role: 'admin'`) in `getSampleSeedDataset()` and insert it inside `seedDatabase()`.
8. Create `src/server/db/promote-admin.ts` with pure `promoteUserToAdminByEmailLogic` + CLI entrypoint, and add `"db:promote-admin": "bun run src/server/db/promote-admin.ts"` to `package.json`.

- [ ] **Step 4: Run tests and typecheck to verify they pass**

Run: `bun test tests/auth.test.ts tests/schema.test.ts`
Run: `bun x tsc --noEmit`
Expected: PASS with exit code `0`.

- [ ] **Step 5: Commit**

```bash
git add src/lib/schema/ src/server/db/ src/server/services/auth-guard.ts src/routes/profile.tsx src/components/layout/app-navbar.tsx src/integrations/better-auth/header-user.tsx src/components/onboarding/role-onboarding-view.tsx package.json tests/auth.test.ts tests/schema.test.ts
git commit -m "feat(auth): add admin role, route guards, navigation, seed user, and promote-admin CLI"
```

---

### Task 2: Isomorphic Admin DTO Schemas & Platform Overview/Read Service

**Files:**
- Create: `src/lib/schema/admin.ts`
- Create: `src/server/services/admin.ts`
- Test: `tests/admin.test.ts`

**Interfaces:**
- Consumes: `userRoleSchema`, `orderStatusSchema`, `paymentStatusSchema`, `roomCategorySchema` from `src/lib/schema/domain.ts`; `resolveEffectiveOrderStatus` from `src/lib/schema/orders.ts`; `requireAuthenticatedUser` from `src/server/services/auth-guard.ts`
- Produces (`src/lib/schema/admin.ts`):
  - `adminUpdateUserRoleInputSchema`, `adminDeleteReviewInputSchema`, `adminDeletePortfolioItemInputSchema`
  - `adminOverviewMetricsSchema`, `adminUserRowSchema`, `adminOrderRowSchema`, `adminPaymentRowSchema`, `adminReviewRowSchema`, `adminPortfolioRowSchema`, `adminDashboardDataSchema`
  - Type exports: `AdminOverviewMetrics`, `AdminUserRow`, `AdminOrderRow`, `AdminPaymentRow`, `AdminReviewRow`, `AdminPortfolioRow`, `AdminDashboardData`
- Produces (`src/server/services/admin.ts`):
  - `AdminError`, `AdminSnapshot`, `AdminDashboardDeps`
  - `getAdminDashboardDataLogic(callerUser: SessionUser | null, deps?: AdminDashboardDeps): Promise<AdminDashboardData>`

- [ ] **Step 1: Write failing tests for admin schemas and `getAdminDashboardDataLogic`**

Create `tests/admin.test.ts` verifying:
- Input schemas validate `adminUpdateUserRoleInputSchema`, `adminDeleteReviewInputSchema`, `adminDeletePortfolioItemInputSchema` and reject empty IDs / unknown roles
- `getAdminDashboardDataLogic` rejects guest (`401`), `client` (`403`), and `designer` (`403`) (Review Focus #2)
- `getAdminDashboardDataLogic` returns empty zeroed metrics cleanly when DB is unconfigured
- `getAdminDashboardDataLogic` accurately aggregates user counts by role (including `null` unassigned), order counts (active vs completed vs closed using `resolveEffectiveOrderStatus`), append-only escrow totals across initial offers + paid extra revision ledger rows (`totalEscrowReceived`, `inEscrowBalance`, `totalEscrowReleased`) (Review Focus #5), paid revision addons count/total, portfolio count, and average review rating

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/admin.test.ts`
Expected: FAIL with module not found for `@/lib/schema/admin` and `@/server/services/admin`.

- [ ] **Step 3: Implement `src/lib/schema/admin.ts` and read path in `src/server/services/admin.ts`**

1. Create `src/lib/schema/admin.ts` with all input and output Zod schemas + TypeScript types.
2. Create `src/server/services/admin.ts`:
   - Implement `AdminError` and `assertAdminCaller`.
   - Implement `loadAdminSnapshotFromDb()` querying `user`, `designerProfiles`, `portfolioItems`, `orders` + `briefs`, `offers`, `revisionAddons`, `payments`, `ledgerEntries`, and `reviews` in parallel (limiting operational list tables safely, e.g. latest 200 rows, while computing accurate totals from full aggregate queries or complete snapshots).
   - Implement `getAdminDashboardDataLogic(callerUser, deps?)` validating output through `adminDashboardDataSchema.parse(...)`.

- [ ] **Step 4: Run test to verify it passes**

Run: `bun test tests/admin.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/schema/admin.ts src/server/services/admin.ts tests/admin.test.ts
git commit -m "feat(admin): add admin dashboard schemas and platform overview read service"
```

---

### Task 3: Admin Mutation Services & Server Functions (Role Management & Moderation)

**Files:**
- Modify: `src/server/services/admin.ts`
- Create: `src/server/functions/admin.ts`
- Test: `tests/admin.test.ts`, `tests/qa-audit.test.ts`

**Interfaces:**
- Consumes: `adminUpdateUserRoleInputSchema`, `adminDeleteReviewInputSchema`, `adminDeletePortfolioItemInputSchema`, `assertAdminCaller`, `AdminError` from Task 2
- Produces (`src/server/services/admin.ts`):
  - `updateUserRoleByAdminLogic(caller, rawInput, deps?) -> Promise<{ userId: string; role: UserRole }>`
  - `deleteReviewByAdminLogic(caller, rawInput, deps?) -> Promise<{ reviewId: string }>`
  - `deletePortfolioItemByAdminLogic(caller, rawInput, deps?) -> Promise<{ portfolioItemId: string; promotedCoverId: string | null }>`
  - Header wrappers: `getAdminDashboardData`, `updateUserRoleByAdmin`, `deleteReviewByAdmin`, `deletePortfolioItemByAdmin`
- Produces (`src/server/functions/admin.ts`):
  - `getAdminDashboardDataFn` (`GET`)
  - `updateUserRoleByAdminFn` (`POST`)
  - `deleteReviewByAdminFn` (`POST`)
  - `deletePortfolioItemByAdminFn` (`POST`)

- [ ] **Step 1: Write failing tests for admin mutations, self-demotion guard, cover reassignment, and server function bundle isolation**

Add tests in `tests/admin.test.ts` covering:
1. `updateUserRoleByAdminLogic`:
   - Rejects non-admin callers (`401`/`403`)
   - Rejects admin demoting themselves (`actor.id === targetUserId && role !== 'admin'`) with `409 CONFLICT` (Review Focus #3)
   - Rejects nonexistent user (`404 NOT_FOUND`)
   - Updates role cleanly and calls `ensureDesignerProfile` when switching a user to `'designer'`
2. `deleteReviewByAdminLogic`:
   - Rejects non-admin (`403`) and missing review (`404`)
   - Deletes review and returns `{ reviewId }`
3. `deletePortfolioItemByAdminLogic`:
   - Rejects non-admin (`403`) and missing portfolio item (`404`)
   - Deletes item and promotes the next remaining portfolio item of the same designer to `isCover = true` when the deleted item was the cover (Review Focus #4)
4. `src/server/functions/admin.ts` client bundle isolation:
   - Static imports contain zero references to `@/server/db`, `@/server/env`, `@/server/auth`, `@/server/services`, or `drizzle-orm`
   - Exports exact 4 server functions (`deletePortfolioItemByAdminFn`, `deleteReviewByAdminFn`, `getAdminDashboardDataFn`, `updateUserRoleByAdminFn`)

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/admin.test.ts`
Expected: FAIL with missing mutation logic and missing `src/server/functions/admin.ts`.

- [ ] **Step 3: Implement admin mutation services and `src/server/functions/admin.ts`**

1. Extend `src/server/services/admin.ts` with `AdminMutationTx`, `runDrizzleAdminTransaction`, `updateUserRoleByAdminLogic`, `deleteReviewByAdminLogic`, `deletePortfolioItemByAdminLogic`, and their header-authenticated wrappers (strictly passing `allowedRoles: ['admin']` to `requireAuthenticatedUser`).
2. Create `src/server/functions/admin.ts` following the exact dynamic-import + `rethrowAdminDomainError` pattern from `src/server/functions/deliveries.ts` and `src/server/functions/payments.ts`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test tests/admin.test.ts tests/qa-audit.test.ts`
Expected: PASS (including `tests/qa-audit.test.ts`'s automatic scan of `src/server/functions/*.ts`).

- [ ] **Step 5: Commit**

```bash
git add src/server/services/admin.ts src/server/functions/admin.ts tests/admin.test.ts
git commit -m "feat(admin): add role management, review/portfolio moderation logic, and server functions"
```

---

### Task 4: Admin Dashboard UI Panels (`src/components/admin/`)

**Files:**
- Create: `src/components/admin/admin-overview-section.tsx`
- Create: `src/components/admin/admin-users-panel.tsx`
- Create: `src/components/admin/admin-orders-finance-panel.tsx`
- Create: `src/components/admin/admin-moderation-panel.tsx`
- Create: `src/components/admin/admin-dashboard-view.tsx`
- Create: `src/components/admin/admin-skeleton.tsx`
- Create: `src/components/admin/admin-error-boundary.tsx`
- Test: `tests/admin.test.ts`

**Interfaces:**
- Consumes: `AdminDashboardData` from `src/lib/schema/admin.ts`; `updateUserRoleByAdminFn`, `deleteReviewByAdminFn`, `deletePortfolioItemByAdminFn` from `src/server/functions/admin.ts`; `AppShell` (`maxWidth="wide"`) from `src/components/layout/app-shell.tsx`; `formatBriefCurrency`, `getRoomCategoryLabel` from `src/lib/schema/brief.ts`; `formatOrderStatusLabel`, `getOrderStatusBadgeVariant` from `src/lib/schema/orders.ts`
- Produces:
  - `AdminDashboardView({ viewer, data })`
  - `AdminSkeleton()`
  - `AdminErrorBoundary({ error, reset })`

- [ ] **Step 1: Write failing SSR UI render tests for AdminDashboardView, panels, skeleton, and error boundary**

Add tests in `tests/admin.test.ts` (using `renderToStaticMarkup` with `QueryClientProvider` + `RouterContextProvider` + `TooltipProvider`) verifying:
- `AdminDashboardView` renders inside `max-w-7xl` with Admin navbar (`Admin` link), overview KPI cards (user breakdown, order counts, escrow held vs released, average rating), and tabs (`Pengguna`, `Pesanan & Escrow`, `Moderasi`)
- `AdminUsersPanel` renders user rows, role badges, designer profile link `/designers/...`, and disables self-demotion control for the active `viewerUserId`
- `AdminOrdersFinancePanel` renders order rows (including paid revision addon totals) and payment rows distinguishing `Penawaran Awal` vs `Revisi Tambahan`
- `AdminModerationPanel` renders reviews (rating + comment + `Hapus Ulasan`) and portfolio items (title + designer + `Hapus Karya`)
- `AdminSkeleton` and `AdminErrorBoundary` render inside `max-w-7xl` with `data-slot="skeleton"` / `Coba Lagi` button
- Zero `asChild` in any `src/components/admin/*.tsx` file and zero emojis in rendered HTML

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/admin.test.ts`
Expected: FAIL with missing `src/components/admin/*` modules.

- [ ] **Step 3: Implement modular Admin UI components**

Build the 7 focused components under `src/components/admin/` following `AGENTS.md` Rules 1, 8, 9 and all 6 `@shadcn/lint` rules (semantic tokens only, no raw colors, no arbitrary values, no inline styles, static classes only, Base UI `render` prop, Lucide icons only):
1. `admin-overview-section.tsx`: 4-card responsive summary grid (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`).
2. `admin-users-panel.tsx`: search input + role filter buttons + responsive cards/list with role `Select` + confirmation `AlertDialog` (disabled for `viewerUserId` with clear `"Akun Anda"` badge).
3. `admin-orders-finance-panel.tsx`: order filter + list showing status badge, client/designer, base offer + paid extra revisions, revision usage, and a dedicated DOKU payments/escrow log table/cards with `Penawaran Awal` vs `Revisi Tambahan` badges.
4. `admin-moderation-panel.tsx`: clean sections for Ulasan (`reviews`) and Portofolio (`portfolioItems`), each with destructive `AlertDialog` confirmation before calling `deleteReviewByAdminFn` / `deletePortfolioItemByAdminFn`.
5. `admin-dashboard-view.tsx`: `AppShell` (`maxWidth="wide"`, `pathname="/admin"`), header with `RefreshCwIcon` manual refresh (`router.invalidate()`), `AdminOverviewSection`, and shadcn `Tabs` (`users`, `finance`, `moderation`).
6. `admin-skeleton.tsx` & `admin-error-boundary.tsx`: matching `max-w-7xl` layout and `Coba Lagi` recovery.

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test tests/admin.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/components/admin/ tests/admin.test.ts
git commit -m "feat(ui): add modular admin dashboard, user management, escrow monitoring, and moderation panels"
```

---

### Task 5: `/admin` Route Registration & Full Quality Gates

**Files:**
- Create: `src/routes/admin.tsx`
- Modify: `src/routeTree.gen.ts` (auto-updated by TanStack Router / Vite build)
- Test: `tests/admin.test.ts`

**Interfaces:**
- Consumes: `requireAuthBeforeLoad` (`allowedRoles: ['admin']`), `getAdminDashboardDataFn`, `AdminDashboardView`, `AdminSkeleton`, `AdminErrorBoundary`
- Produces: `/admin` file route registered in TanStack Router

- [ ] **Step 1: Write failing route contract test in `tests/admin.test.ts`**

Add test asserting `src/routes/admin.tsx` declares:
- `createFileRoute('/admin')`
- `requireAuthBeforeLoad` with `allowedRoles: ['admin']`
- `getAdminDashboardDataFn` in `loader`
- `pendingComponent: AdminSkeleton` and `errorComponent: AdminErrorBoundary`

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/admin.test.ts`
Expected: FAIL with missing `src/routes/admin.tsx`.

- [ ] **Step 3: Create `src/routes/admin.tsx` and regenerate route tree**

Create `src/routes/admin.tsx` following the exact pattern of `src/routes/orders.index.tsx` and `src/routes/profile.tsx`, passing `viewer={user}` and `data={data}` to `AdminDashboardView`.

- [ ] **Step 4: Run all 5 quality gates**

Run: `bun run build` (also regenerates `src/routeTree.gen.ts`)
Run: `bun run lint`
Run: `bun x tsc --noEmit`
Run: `bun test`
Run: `bun run db:generate` (must report no schema changes)
Expected: All 5 commands exit `0` with zero errors.

- [ ] **Step 5: Commit**

```bash
git add src/routes/admin.tsx src/routeTree.gen.ts tests/admin.test.ts
git commit -m "feat(routes): register /admin route with admin-only guard and resilient boundaries"
```
