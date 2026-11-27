# Fase 2 — Auth Guard, App Navigation Shell & Onboarding Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement Better Auth session inspection, role-based server/route guards with `lastSeenAt` designer presence updates, the unified responsive application navigation shell, and the `/onboarding` role-selection flow with Google OAuth post-login redirects.

**Architecture:** Isomorphic Zod contracts and pure route/nav/redirect rules live in `src/lib/schema/auth.ts` so client components, router `beforeLoad` hooks, and server services share one source of truth without pulling DB or env modules into the client bundle. Server session validation, atomic single-role onboarding, and `designer_profiles.last_seen_at` presence updates live in `src/server/services/auth-guard.ts` behind thin `createServerFn` dynamic-import wrappers in `src/server/functions/auth.ts`. Reusable `AppNavbar`, `AppBottomNavigation`, and `AppShell` layout components standardize role-filtered topbar and smartphone bottom navigation while `/onboarding` provides the dedicated two-card role selector with skeleton and error boundaries.

**Tech Stack:** TanStack Start (`@tanstack/react-start` v1.169.7), TanStack Router (`@tanstack/react-router` v1.170.46), Better Auth (`better-auth` v1.5.3 with `inferAdditionalFields`), Drizzle ORM (`drizzle-orm`), Zod v4, Base UI (`@base-ui/react`), Ark UI (`@ark-ui/react/tabs` via `src/components/ui/bottom-navigation.tsx`), Lucide React, Bun Test.

**Spec:** [`TASK.md`](../../../TASK.md) (Fase 2), [`PRD.md`](../../../PRD.md) (Sections 4.1, 4.10, 11), [`DESIGN.md`](../../../DESIGN.md) (Sections 2, 4, 5), [`AGENTS.md`](../../../AGENTS.md) (Rules 1, 2, 8, 9, 10).

## Global Constraints

- **Base UI (`@base-ui/react`) Only — Zero `asChild`:** Always use the `render` prop (`render={<a href="..." />}`) on shadcn Base UI components (`Button`, `NavigationMenuLink`, `DropdownMenuItem`); never write `asChild`.
- **Server Isolation (`AGENTS.md` Rule 2):** Browser components, `src/lib/*`, and `src/server/functions/*` top-level scopes must never import `db`, `getServerEnv`, `@/server/auth`, or `drizzle-orm`; all server functions in `src/server/functions/auth.ts` use dynamic `await import(...)` inside `.handler(...)`.
- **Single Immutable Role Per Account (`FR-02`, `PRD.md` Section 11):** Valid roles are strictly `'client' | 'designer'`; once assigned, a user's role cannot be overwritten or switched on `/onboarding`.
- **Strict Navigation Labels & Visibility (`FR-25`, `DESIGN.md` Section 4):**
  - Client nav items (1-word labels + Lucide icons): `Beranda` (`/` · `HomeIcon`), `Cari` (`/explore` · `SearchIcon`), `Pesanan` (`/orders` · `ClipboardListIcon`), `Profil` (`/profile` · `UserIcon`).
  - Designer nav items (1-word labels + Lucide icons): `Beranda` (`/` · `HomeIcon`), `Pesanan` (`/orders` · `ClipboardListIcon`), `Profil` (`/profile` · `UserIcon`). Never expose `Cari` to Designers and never include `Favorit` in global navigation.
  - Omit `BottomNavigation` completely on `/`, `/onboarding`, `/designers/$designerId`, `/apply/$designerId`, `/orders/$orderId`, and `/orders/$orderId/payment`. Omit hamburger `Sheet` drawers on mobile.
- **Container Geometry (`DESIGN.md` Section 4):** Wide gallery routes use `max-w-7xl`; focused/operational routes (`/onboarding`, `/orders`, `/profile`, `/apply/$designerId`, `/orders/$orderId`) use `mx-auto w-full max-w-4xl px-4 py-8`.
- **Lint & Visual Discipline:** Zero emojis anywhere; follow `eslint.config.js` (`shadcn/no-restyle`, `shadcn/no-raw-colors`, `shadcn/no-arbitrary-values`, `shadcn/no-inline-styles`, `shadcn/no-unknown-classes`, `shadcn/require-static-classes`). Put styling variants on native elements or `src/components/ui/*`, not inline overrides on shadcn component call sites.
- **Quality Gates Before Every Claim:** `bun run lint`, `bun test`, `bun x tsc --noEmit`, `bun run build`, and client bundle isolation check.

## Review Focus

1. **Double-submit / role-tampering race on `/onboarding`:** Already-onboarded `'client'` or `'designer'` submitting `completeOnboarding` directly (or two concurrent submits) must fail atomically with `ROLE_ALREADY_SET` (`WHERE id = userId AND role IS NULL`) and leave `user.role` and `designer_profiles` untouched.
2. **Open-redirect & redirect-loop via `?redirect=` parameter:** Crafted search params (`//evil.com`, `https://evil.com`, `/\evil.com`, `/onboarding`, `/api/auth/callback`) must be rejected by `sanitizeRedirectPath` and `resolvePostAuthRedirect`, falling back safely to `'/explore'` (Client) or `'/profile'` (Designer).
3. **Role leakage in navigation & route guards:** `getAppNavItems('designer')` must never contain `'Cari'` or `'Favorit'`, `getAppNavItems('client')` must never contain `'Favorit'`, and `requireAuthenticatedUserLogic` must reject unauthenticated (`null`) users with `UNAUTHORIZED`, un-onboarded (`role === null`) users with `FORBIDDEN`, and cross-role access with `FORBIDDEN`.
4. **BottomNavigation suppression edge cases:** `shouldShowBottomNavigation` must return `true` strictly for top-level `/explore`, `/orders`, and `/profile` (tolerating trailing slashes like `/orders/`), and `false` for `/`, `/onboarding`, `/designers/abc`, `/apply/abc`, `/orders/ord-1`, `/orders/ord-1/payment`, or when `role === null`.
5. **Dummy `DATABASE_URL` resilience & client bundle isolation:** Calling `getSessionUser` when `isDatabaseConfigured` is `false` must return `null` without throwing a Neon connection error on `/`, and `src/server/functions/auth.ts` / `src/lib/auth-client.ts` / `src/lib/schema/auth.ts` must never bundle server-only modules into browser output.

---

### Task 1: Isomorphic Auth Contracts, Redirect Sanitizers & Navigation Rules

**Files:**
- Create: `src/lib/schema/auth.ts`
- Test: `tests/auth.test.ts`

**Interfaces:**
- Consumes: `USER_ROLES`, `userRoleSchema`, `type UserRole` from `@/lib/schema/domain`.
- Produces:
  - `sessionUserSchema`, `type SessionUser`, `onboardingRoleSchema`, `onboardingRequestSchema`, `onboardingResultSchema`
  - `type AppNavIconKey = 'home' | 'search' | 'orders' | 'user'`, `type AppNavItem = { key: string; label: string; href: string; iconKey: AppNavIconKey }`
  - `APP_NAV_ITEMS_CLIENT`, `APP_NAV_ITEMS_DESIGNER`
  - `getAppNavItems(role: UserRole | null): readonly AppNavItem[]`
  - `resolveActiveNavHref(pathname: string, role: UserRole | null): string`
  - `shouldShowBottomNavigation(pathname: string, role: UserRole | null): boolean`
  - `sanitizeRedirectPath(redirectTo?: string | null): string | null`
  - `resolvePostAuthRedirect(role: UserRole | null, redirectTo?: string | null): string`
  - `resolveOnboardingIntent(intentParam?: string | null): UserRole | null`

- [ ] **Step 1: Write failing tests in `tests/auth.test.ts` for contracts, redirects, nav items, and bottom-nav suppression**

```ts
import { describe, expect, it } from 'bun:test'
import {
  APP_NAV_ITEMS_CLIENT,
  APP_NAV_ITEMS_DESIGNER,
  getAppNavItems,
  onboardingRequestSchema,
  resolveActiveNavHref,
  resolveOnboardingIntent,
  resolvePostAuthRedirect,
  sanitizeRedirectPath,
  sessionUserSchema,
  shouldShowBottomNavigation,
} from '@/lib/schema/auth'

describe('Task 1: Isomorphic Auth, Redirect & Navigation Contracts', () => {
  it('validates SessionUser and onboarding payload roles strictly', () => {
    expect(
      sessionUserSchema.safeParse({
        id: 'usr-1',
        name: 'Alya',
        email: 'alya@example.com',
        image: null,
        role: null,
      }).success,
    ).toBe(true)

    expect(
      onboardingRequestSchema.safeParse({ role: 'designer', redirectTo: '/orders' }).success,
    ).toBe(true)
    expect(onboardingRequestSchema.safeParse({ role: 'admin' }).success).toBe(false)
  })

  it('rejects unsafe external, protocol-relative, backslash, API, and onboarding redirects', () => {
    expect(sanitizeRedirectPath('https://evil.com/phish')).toBeNull()
    expect(sanitizeRedirectPath('//evil.com')).toBeNull()
    expect(sanitizeRedirectPath('/\\evil.com')).toBeNull()
    expect(sanitizeRedirectPath('/onboarding')).toBeNull()
    expect(sanitizeRedirectPath('/onboarding?intent=designer')).toBeNull()
    expect(sanitizeRedirectPath('/api/auth/callback/google')).toBeNull()
    expect(sanitizeRedirectPath('/orders/ord-1?tab=chat')).toBe('/orders/ord-1?tab=chat')
  })

  it('computes role-aware post-auth redirects', () => {
    expect(resolvePostAuthRedirect(null)).toBe('/onboarding')
    expect(resolvePostAuthRedirect(null, '/orders')).toBe('/onboarding?redirect=%2Forders')
    expect(resolvePostAuthRedirect(null, 'https://evil.com')).toBe('/onboarding')
    expect(resolvePostAuthRedirect('designer')).toBe('/profile')
    expect(resolvePostAuthRedirect('designer', '/explore')).toBe('/profile')
    expect(resolvePostAuthRedirect('designer', '/orders/ord-1')).toBe('/orders/ord-1')
    expect(resolvePostAuthRedirect('client')).toBe('/explore')
    expect(resolvePostAuthRedirect('client', '/orders')).toBe('/orders')
  })

  it('exposes exact 1-word role navigation labels without Cari for Designer or Favorit globally', () => {
    expect(APP_NAV_ITEMS_CLIENT.map((item) => item.label)).toEqual([
      'Beranda',
      'Cari',
      'Pesanan',
      'Profil',
    ])
    expect(APP_NAV_ITEMS_DESIGNER.map((item) => item.label)).toEqual([
      'Beranda',
      'Pesanan',
      'Profil',
    ])
    expect(getAppNavItems('designer').map((item) => item.href)).not.toContain('/explore')
    expect(getAppNavItems('client').map((item) => item.label)).not.toContain('Favorit')
    expect(getAppNavItems(null)).toEqual([])
    expect(resolveOnboardingIntent('designer')).toBe('designer')
    expect(resolveOnboardingIntent('invalid')).toBeNull()
  })

  it('shows BottomNavigation only on top-level app pages and omits it on landing and focus routes', () => {
    expect(shouldShowBottomNavigation('/explore', 'client')).toBe(true)
    expect(shouldShowBottomNavigation('/orders/', 'client')).toBe(true)
    expect(shouldShowBottomNavigation('/profile', 'designer')).toBe(true)
    expect(shouldShowBottomNavigation('/explore', 'designer')).toBe(false)
    expect(shouldShowBottomNavigation('/explore', null)).toBe(false)
    expect(shouldShowBottomNavigation('/', 'client')).toBe(false)
    expect(shouldShowBottomNavigation('/onboarding', 'client')).toBe(false)
    expect(shouldShowBottomNavigation('/designers/des-1', 'client')).toBe(false)
    expect(shouldShowBottomNavigation('/apply/des-1', 'client')).toBe(false)
    expect(shouldShowBottomNavigation('/orders/ord-1', 'client')).toBe(false)
    expect(shouldShowBottomNavigation('/orders/ord-1/payment', 'client')).toBe(false)
    expect(resolveActiveNavHref('/orders/ord-1', 'designer')).toBe('/orders')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/auth.test.ts`
Expected: FAIL because `@/lib/schema/auth` does not exist yet.

- [ ] **Step 3: Implement `src/lib/schema/auth.ts`**

Create `src/lib/schema/auth.ts` containing the Zod schemas (`sessionUserSchema`, `onboardingRoleSchema` with `{ role: userRoleSchema }`, `onboardingRequestSchema` with `{ role: userRoleSchema, redirectTo: z.string().nullable().optional() }`, `onboardingResultSchema` with `{ user: sessionUserSchema, redirectTo: z.string() }`), navigation constants (`APP_NAV_ITEMS_CLIENT`, `APP_NAV_ITEMS_DESIGNER`), and pure helpers (`getAppNavItems`, `resolveActiveNavHref`, `shouldShowBottomNavigation`, `sanitizeRedirectPath`, `resolvePostAuthRedirect`, `resolveOnboardingIntent`):
- Normalize pathnames by stripping query/hash and trailing slash (preserving `'/'`).
- `shouldShowBottomNavigation`: allow only `pathname === '/orders' || pathname === '/profile' || (pathname === '/explore' && role === 'client')` when `role !== null`.
- `sanitizeRedirectPath`: reject empty strings, any control characters, backslashes (`\`), `//`, `/onboarding` prefixes, and `/api` prefixes; accept internal paths starting with `/`.
- `resolvePostAuthRedirect`: when `role === 'designer'`, ignore client discovery redirect targets (anything starting with `'/explore'`, `'/apply'`, or `'/designers'`) and default to `'/profile'`, permitting `'/orders'` or `'/profile'` subpaths.

- [ ] **Step 4: Run tests to verify they pass**

Run: `bun test tests/auth.test.ts`
Expected: 5 pass, 0 fail.

- [ ] **Step 5: Commit Task 1**

```bash
git add src/lib/schema/auth.ts tests/auth.test.ts
git commit -m "feat(auth): add isomorphic auth, redirect, and role navigation contracts"
```

---

### Task 2: Better Auth API Helpers, Session/Role Guards, `lastSeenAt` Presence & Onboarding Service

**Files:**
- Modify: `src/server/auth.ts:60-68`
- Modify: `src/lib/auth-client.ts:1-3`
- Create: `src/server/services/auth-guard.ts`
- Create: `src/server/functions/auth.ts`
- Create: `src/lib/auth-guards.ts`
- Test: `tests/auth.test.ts`

**Interfaces:**
- Consumes: `SessionUser`, `UserRole`, `onboardingRequestSchema`, `resolvePostAuthRedirect`, `sessionUserSchema`, `userRoleSchema` from `@/lib/schema/auth` and `@/lib/schema/domain`; `isDatabaseConfigured` from `@/server/services/landing.ts`.
- Produces:
  - `src/server/auth.ts`: `getAuthInstance()` + `auth.api.getSession({ headers })` alongside `auth.handler(request)`.
  - `src/lib/auth-client.ts`: `authClient` configured with `inferAdditionalFields({ user: { role: { type: 'string', required: false } } })`.
  - `src/server/services/auth-guard.ts`:
    - `export type AuthErrorCode = 'UNAUTHORIZED' | 'FORBIDDEN' | 'ROLE_ALREADY_SET' | 'INVALID_ROLE'`
    - `export class AuthError extends Error { readonly code: AuthErrorCode; readonly statusCode: number; ... }`
    - `getSessionUserLogic(headers: Headers, deps?: SessionUserDependencies): Promise<SessionUser | null>`
    - `getSessionUser(headers: Headers): Promise<SessionUser | null>`
    - `requireAuthenticatedUserLogic(sessionUser: SessionUser | null, options?: { allowedRoles?: readonly UserRole[]; requireOnboarded?: boolean }): SessionUser`
    - `requireAuthenticatedUser(headers: Headers, options?: { allowedRoles?: readonly UserRole[]; requireOnboarded?: boolean }): Promise<SessionUser>`
    - `completeOnboardingLogic(params: { userId: string; role: UserRole; redirectTo?: string | null }, deps: OnboardingDependencies): Promise<OnboardingResult>`
    - `completeOnboarding(headers: Headers, input: { role: UserRole; redirectTo?: string | null }): Promise<OnboardingResult>`
  - `src/server/functions/auth.ts`: `getSessionUserFn` (`GET`), `completeOnboardingFn` (`POST`).
  - `src/lib/auth-guards.ts`: `requireAuthBeforeLoad({ location, allowedRoles })`, `redirectIfUnonboardedBeforeLoad({ location })`.

- [ ] **Step 1: Add failing unit tests to `tests/auth.test.ts` for auth guards, `lastSeenAt` updates, single-role enforcement, placeholder DB safety, and server-fn client isolation**

Append a `describe('Task 2: Session Guards, Presence & Onboarding Logic', ...)` block testing:
1. `getSessionUserLogic` returns `null` cleanly when `isDbConfigured` is `false` (dummy `DATABASE_URL`) or when session has no user, and calls `touchDesignerPresence(user.id, now)` ONLY when resolved user has `role === 'designer'` (never for `'client'` or `null`). Also handles invalid/unknown DB role safely by treating it as `null` or failing closed without granting client/designer privileges.
2. `requireAuthenticatedUserLogic` throws `AuthError` `'UNAUTHORIZED'` (401) when `null`, throws `'FORBIDDEN'` (403) when `role === null` and `requireOnboarded !== false`, permits `role === null` when `requireOnboarded: false` (used during onboarding), and throws `'FORBIDDEN'` (403) when `allowedRoles` excludes the user's role.
3. `completeOnboardingLogic` updates `role = 'client'` and returns `{ redirectTo: '/explore' }` (or sanitized redirect), creates a `designer_profiles` row with `lastSeenAt` when `role === 'designer'` and returns `{ redirectTo: '/profile' }`, and throws `AuthError` `'ROLE_ALREADY_SET'` (409) when `existingRole !== null` or when atomic conditional role claim returns 0 updated rows (simulating double-submit race).
4. Source inspection test verifying `src/server/functions/auth.ts` and `src/lib/auth-client.ts` contain zero top-level imports of `@/server/db`, `@/server/env`, `@/server/auth`, or `drizzle-orm`, and `src/server/functions/auth.ts` exports strictly `['getSessionUserFn', 'completeOnboardingFn']`.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/auth.test.ts`
Expected: FAIL because `@/server/services/auth-guard` and `@/server/functions/auth` do not exist yet.

- [ ] **Step 3: Update `src/server/auth.ts` and `src/lib/auth-client.ts`**

- In `src/server/auth.ts`: extract `getAuthInstance()` lazily and expose `api: { getSession: (opts: { headers: Headers }) => getAuthInstance().api.getSession(opts) }` on the `auth` object alongside `handler`.
- In `src/lib/auth-client.ts`: pass `plugins: [inferAdditionalFields({ user: { role: { type: 'string', required: false } } })]` from `'better-auth/client/plugins'` to `createAuthClient(...)`.

- [ ] **Step 4: Implement `src/server/services/auth-guard.ts`**

Implement `AuthError`, `getSessionUserLogic`, `getSessionUser`, `requireAuthenticatedUserLogic`, `requireAuthenticatedUser`, `completeOnboardingLogic`, and `completeOnboarding`:
- `getSessionUser` checks `isDatabaseConfigured(getServerEnv().DATABASE_URL)` first; if `false`, returns `null` immediately without contacting Postgres.
- Live `getSession` uses `auth.api.getSession({ headers })`, loads fresh `user` record (`id`, `name`, `email`, `image`, `role`) from Drizzle `user` table, and when `role === 'designer'`, touches `designerProfiles.lastSeenAt` if `lastSeenAt` is null or older than 60 seconds (`lastSeenAt < new Date(now.getTime() - 60_000)`).
- `completeOnboarding` validates `requireAuthenticatedUser(headers, { requireOnboarded: false })` and inside `db.transaction` executes atomic conditional update `tx.update(user).set({ role, updatedAt: now }).where(and(eq(user.id, authUser.id), isNull(user.role))).returning(...)`; if empty, throws `AuthError('ROLE_ALREADY_SET', 'Peran akun sudah ditetapkan dan tidak dapat diubah.', 409)`. When `role === 'designer'`, runs `tx.insert(designerProfiles).values({ userId: authUser.id, lastSeenAt: now, updatedAt: now }).onConflictDoNothing({ target: designerProfiles.userId })`.

- [ ] **Step 5: Implement `src/server/functions/auth.ts` and `src/lib/auth-guards.ts`**

- In `src/server/functions/auth.ts`:
  - `getSessionUserFn`: `createServerFn({ method: 'GET' }).handler(...)` using dynamic imports of `'@tanstack/react-start/server'` (`getRequestHeaders`) and `'@/server/services/auth-guard.ts'` (`getSessionUser`).
  - `completeOnboardingFn`: `createServerFn({ method: 'POST' }).validator((data: unknown) => onboardingRequestSchema.parse(data)).handler(...)` dynamically calling `completeOnboarding(getRequestHeaders(), data)` and rethrowing clear user-facing Indonesian error messages on `AuthError` or unexpected failures.
- In `src/lib/auth-guards.ts`:
  - `requireAuthBeforeLoad({ location, allowedRoles })`: fetches `getSessionUserFn()`. If `!user`, `throw redirect({ href: '/' })`; if `!user.role`, `throw redirect({ href: resolvePostAuthRedirect(null, location.href) })`; if `allowedRoles && !allowedRoles.includes(user.role)`, `throw redirect({ href: resolvePostAuthRedirect(user.role) })`; returns `{ user }`.
  - `redirectIfUnonboardedBeforeLoad({ location })`: fetches `getSessionUserFn()`. If `user && user.role === null`, `throw redirect({ href: resolvePostAuthRedirect(null, location.href) })`. Returns `{ user }`.

- [ ] **Step 6: Run tests and typecheck to verify Task 2 passes**

Run: `bun test tests/auth.test.ts tests/landing.test.ts && bun x tsc --noEmit`
Expected: PASS on all tests and 0 TypeScript errors.

- [ ] **Step 7: Commit Task 2**

```bash
git add src/server/auth.ts src/lib/auth-client.ts src/server/services/auth-guard.ts src/server/functions/auth.ts src/lib/auth-guards.ts tests/auth.test.ts
git commit -m "feat(auth): add server session guards, designer presence updates, and onboarding service"
```

---

### Task 3: Unified App Navigation Shell (`AppNavbar`, `AppBottomNavigation`, `AppShell`) & Landing Auth Alignment

**Files:**
- Modify: `src/components/landing/brand-logo.tsx:3-34`
- Modify: `src/components/landing/landing-navbar.tsx:70-220`
- Modify: `src/integrations/better-auth/header-user.tsx:1-91`
- Modify: `src/routes/index.tsx:14-41`
- Create: `src/components/layout/app-navbar.tsx`
- Create: `src/components/layout/app-shell.tsx`
- Test: `tests/auth.test.ts`

**Interfaces:**
- Consumes: `getAppNavItems`, `resolveActiveNavHref`, `shouldShowBottomNavigation`, `type AppNavIconKey`, `type SessionUser` from `@/lib/schema/auth`; `redirectIfUnonboardedBeforeLoad` from `@/lib/auth-guards`; `BottomNavigation*` from `@/components/ui/bottom-navigation`.
- Produces:
  - `BrandLogo` (`href?: string = '#top'`) in `src/components/landing/brand-logo.tsx`
  - `AppNavbar({ user, pathname, onNavigate }: AppNavbarProps)` in `src/components/layout/app-navbar.tsx`
  - `AppBottomNavigation({ role, pathname, onNavigate }: AppBottomNavigationProps)` and `AppShell({ user, pathname, maxWidth = 'focused', children }: AppShellProps)` in `src/components/layout/app-shell.tsx`

- [ ] **Step 1: Write failing SSR & contract tests in `tests/auth.test.ts` for `AppNavbar`, `AppBottomNavigation`, and `AppShell`**

Append a `describe('Task 3: Unified App Navigation Shell & Landing Flow', ...)` block checking with `renderToStaticMarkup` inside `RouterContextProvider`:
1. `AppNavbar` with `role: 'client'` renders `Beranda`, `Cari`, `Pesanan`, `Profil` inside `md:flex` top navigation links, renders zero hamburger `Sheet`/`MenuIcon`, and never contains `Favorit`.
2. `AppNavbar` with `role: 'designer'` renders `Beranda`, `Pesanan`, `Profil` and strictly omits `Cari` and `Favorit`.
3. `AppBottomNavigation` renders inside `md:hidden` on `/explore` for `'client'` (4 labels: `Beranda`, `Cari`, `Pesanan`, `Profil`), renders 3 labels (`Beranda`, `Pesanan`, `Profil`) on `/orders` for `'designer'`, and renders **empty markup** (`''`) on `/`, `/onboarding`, `/designers/des-1`, `/apply/des-1`, `/orders/ord-1`, `/orders/ord-1/payment`.
4. `AppShell` applies `max-w-7xl` when `maxWidth="wide"` and `max-w-4xl` when `maxWidth="focused"`, and omits `BottomNavigation` markup when `pathname="/onboarding"`.
5. `src/routes/index.tsx` calls `redirectIfUnonboardedBeforeLoad` in `beforeLoad` while preserving zero `BottomNavigation` on landing (`tests/landing.test.ts` remains green).

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test tests/auth.test.ts`
Expected: FAIL because `AppNavbar`, `AppBottomNavigation`, and `AppShell` do not exist yet.

- [ ] **Step 3: Update `BrandLogo`, `LandingNavbar`, `BetterAuthHeader`, and `src/routes/index.tsx`**

- `src/components/landing/brand-logo.tsx`: add optional `href?: string = '#top'` prop so app pages link cleanly back to `'/'`.
- `src/components/landing/landing-navbar.tsx`: change `handleGoogleSignIn(intent?: 'client' | 'designer')` so `"Masuk"` navigates Google `callbackURL` to `'/onboarding'`, and `"Daftar Jadi Desainer"` / `"Daftar"` uses `'/onboarding?intent=designer'`.
- `src/integrations/better-auth/header-user.tsx`: read `userRole` via `userRoleSchema.safeParse(session.user.role)` (`null` fallback); show role-appropriate SPA/anchor items (`Beranda` -> `/`, `Cari` -> `/explore` only if `role === 'client'`, `Pesanan` -> `/orders` and `Profil` -> `/profile` if `role !== null`, or `Pilih Peran` -> `/onboarding` if `role === null`), plus `Keluar` triggering `signOut` and navigating to `/`. Ensure `onClick` checks unmodified primary click (`e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey`) and uses `router.navigate({ href })` so cmd-click works and `<Route>` coupling is avoided before Phases 3/4/6!
- `src/routes/index.tsx`: add `beforeLoad: async ({ location }) => redirectIfUnonboardedBeforeLoad({ location })` so an authenticated user returning to `/` with `role === null` is redirected straight to `/onboarding`, while guests and onboarded users render `LandingPage`.

- [ ] **Step 4: Implement `src/components/layout/app-navbar.tsx` and `src/components/layout/app-shell.tsx`**

- `AppNavbar`:
  - Matches `LandingNavbar` architectural surface (`sticky top-0 z-50 border-b border-white/10 bg-navy-dark text-white`).
  - Uses `<BrandLogo light href="/" />`, desktop/tablet `NavigationMenu` (`className="hidden md:flex"`) rendering `getAppNavItems(user?.role ?? null)` with Lucide icons (`HomeIcon`, `SearchIcon`, `ClipboardListIcon`, `UserIcon` via switch helper) inside `<NavigationMenuLink variant="navbar" render={<a href={item.href} ... />} data-active={isActive || undefined} />`. Zero `asChild`, zero hamburger drawer.
  - Right controls: theme toggle `Button` (`variant="ghost-dark"`, `ThemeToggleIcon`) + `<BetterAuthHeader />` when `user` is present (or `"Masuk"` link back to `'/'` / Google login trigger when `user === null`).
- `AppBottomNavigation`:
  - Checks `shouldShowBottomNavigation(pathname, role)`; returns `null` immediately if `false` or `!role`.
  - Renders `<div className="md:hidden">` containing `<BottomNavigation value={resolveActiveNavHref(pathname, role)} onValueChange={(d) => handleNavigate(d.value)}>` -> `<BottomNavigationList>` -> `items.map(...)` -> `<BottomNavigationItem value={item.href}>` with `<BottomNavigationItemIcon>` + `<BottomNavigationItemLabel>{item.label}</BottomNavigationItemLabel>`.
- `AppShell`:
  - Renders `<div className="flex min-h-screen flex-col">` -> `<AppNavbar user={user} pathname={pathname} />` -> main container (`maxWidth === 'wide'` uses `mx-auto w-full max-w-7xl px-4 py-8 sm:px-6`; `maxWidth === 'focused'` uses `mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 lg:py-12`) with extra bottom spacer `<div aria-hidden="true" className="h-16 md:hidden" />` inside `<main>` when `showBottomNav` is `true` so fixed mobile `BottomNavigation` never overlaps page content or requires conditional restyling classes on `<main>`.

- [ ] **Step 5: Run ESLint and tests to verify Task 3**

Run: `bun run lint && bun test tests/auth.test.ts tests/landing.test.ts`
Expected: 0 lint errors and all tests in both suites pass.

- [ ] **Step 6: Commit Task 3**

```bash
git add src/components/landing/brand-logo.tsx src/components/landing/landing-navbar.tsx src/integrations/better-auth/header-user.tsx src/routes/index.tsx src/components/layout/app-navbar.tsx src/components/layout/app-shell.tsx tests/auth.test.ts
git commit -m "feat(nav): build role-aware app topbar, mobile bottom navigation shell, and OAuth redirects"
```

---

### Task 4: Onboarding Page (`/onboarding`), Resilience Components, Verification & `TASK.md` Update

**Files:**
- Create: `src/components/onboarding/role-onboarding-view.tsx`
- Create: `src/components/onboarding/onboarding-skeleton.tsx`
- Create: `src/components/onboarding/onboarding-error-boundary.tsx`
- Create: `src/routes/onboarding.tsx`
- Modify: `src/routeTree.gen.ts` (regenerated by Vite / TanStack Router build)
- Modify: `TASK.md:32-41`
- Test: `tests/auth.test.ts`

**Interfaces:**
- Consumes: `completeOnboardingFn`, `getSessionUserFn` from `@/server/functions/auth`; `resolveOnboardingIntent`, `resolvePostAuthRedirect`, `type SessionUser`, `type UserRole` from `@/lib/schema/auth`; `AppShell` from `@/components/layout/app-shell`.
- Produces:
  - `/onboarding` route (`searchSchema`: optional `intent` & `redirect`) with `beforeLoad`, `pendingComponent: OnboardingSkeleton`, `errorComponent: OnboardingErrorBoundary`.
  - `RoleOnboardingView({ user, initialIntent, redirectTo, onSubmitRole }: RoleOnboardingViewProps)` (accepting optional `onSubmitRole` dependency for deterministic unit testing).

- [ ] **Step 1: Add failing tests in `tests/auth.test.ts` for `RoleOnboardingView`, `OnboardingSkeleton`, and `OnboardingErrorBoundary`**

Append a `describe('Task 4: Onboarding Route & Resilience Components', ...)` block checking:
1. `RoleOnboardingView` renders both `'Client'` and `'Desainer'` role selection options without emojis, notes that the role choice is permanent per account (`satu peran`), pre-highlights `'designer'` cleanly when `initialIntent="designer"`, and shows no `BottomNavigation`.
2. `OnboardingSkeleton` and `OnboardingErrorBoundary` render accessible Indonesian copy and a `'Coba Lagi'` retry trigger inside a `max-w-4xl` layout shell.
3. Source assertion verifying `src/routes/onboarding.tsx` declares both `pendingComponent` and `errorComponent` and guards onboarded users in `beforeLoad`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test tests/auth.test.ts`
Expected: FAIL because onboarding components and route do not exist yet.

- [ ] **Step 3: Implement `RoleOnboardingView`, `OnboardingSkeleton`, and `OnboardingErrorBoundary`**

- `src/components/onboarding/role-onboarding-view.tsx`:
  - Renders inside a clean centered card header (`max-w-4xl` provided by `<AppShell user={user} pathname="/onboarding" maxWidth="focused">`).
  - Eyebrow (`LANGKAH PERTAMA` in `text-xs font-bold tracking-widest text-terracotta uppercase`), serif `<h1>` (`Pilih Peran Akunmu`), subtitle explaining permanent 1-role-per-account rule (`Satu akun hanya memiliki satu peran agar alur brief, penawaran, dan ruang kerja pesanan tetap konsisten.`).
  - Two native `<button type="button">` role option cards (`aria-pressed={selectedRole === 'client'}` / `'designer'`) styled using static `cn(...)` semantic classes (`border-border bg-card hover:bg-muted` vs `border-primary bg-secondary` — zero inline styles, zero arbitrary values, zero `shadcn/no-restyle` errors) with Lucide icons (`HomeIcon`, `CompassIcon`, `CheckIcon`) and concise PRD-aligned Indonesian copy.
  - Inline `<Alert variant="destructive">` error display if submission throws, plus `<Button size="lg" disabled={!selectedRole || isSubmitting}>` (`Lanjutkan sebagai Client` / `Lanjutkan sebagai Desainer`).
  - Default submit handler calls `completeOnboardingFn({ data: { role: selectedRole, redirectTo } })`, refreshes `authClient.getSession()` cleanly so client header session reflects the new role, awaits `router.invalidate()`, and navigates to `result.redirectTo` (`replace: true`).
- `src/components/onboarding/onboarding-skeleton.tsx`: renders `AppShell` (`user={null}`, `pathname="/onboarding"`, `maxWidth="focused"`) with header + 2-column `Skeleton` role placeholders + action button placeholder.
- `src/components/onboarding/onboarding-error-boundary.tsx`: mirrors `LandingErrorBoundary` inside `AppShell` (`pathname="/onboarding"`, `maxWidth="focused"`), displaying `<Alert variant="destructive">` (`Halaman pemilihan peran belum bisa dimuat`) and a `'Coba Lagi'` button calling `reset?.(); void router.invalidate()`.

- [ ] **Step 4: Implement `src/routes/onboarding.tsx`**

- Parse `validateSearch` with Zod (`intent: z.string().optional()`, `redirect: z.string().optional()`).
- In `beforeLoad`: call `const user = await getSessionUserFn()`; if `!user`, `throw redirect({ href: '/' })`; if `user.role !== null`, `throw redirect({ href: resolvePostAuthRedirect(user.role, search.redirect) })`; return `{ user }`.
- Render `<AppShell user={user} pathname="/onboarding" maxWidth="focused"><RoleOnboardingView user={user} initialIntent={resolveOnboardingIntent(search.intent)} redirectTo={search.redirect} /></AppShell>`.
- Declare `pendingComponent: OnboardingSkeleton` and `errorComponent: OnboardingErrorBoundary`.

- [ ] **Step 5: Run full quality gates (regenerating `src/routeTree.gen.ts` first via `bun run build`) and update `TASK.md`**

Run:
```bash
bun run build && bun run lint && bun test && bun x tsc --noEmit && (rg -l 'getServerEnv|neondatabase|seedDatabase' .output/public/assets/ || echo "CLIENT_BUNDLE_CLEAN")
```
Expected: `vite build` + Nitro SSR succeeds (`src/routeTree.gen.ts` includes `'/onboarding'`), `eslint` returns 0 errors, `bun test` passes all tests across `tests/landing.test.ts`, `tests/schema.test.ts`, and `tests/auth.test.ts`, `tsc --noEmit` reports 0 errors, and client bundle outputs `CLIENT_BUNDLE_CLEAN`.

Update [`TASK.md`](../../../TASK.md) Fase 2 checkboxes (`[x]`) ONLY after verifying every command above passes with exit code 0, then re-run `bun run lint && bun test && bun x tsc --noEmit && bun run build` if any code edits occurred (skipping test re-run if only markdown `TASK.md` changed, or running a quick check).

- [ ] **Step 6: Commit Task 4**

```bash
git add src/components/onboarding/role-onboarding-view.tsx src/components/onboarding/onboarding-skeleton.tsx src/components/onboarding/onboarding-error-boundary.tsx src/routes/onboarding.tsx src/routeTree.gen.ts tests/auth.test.ts TASK.md
git commit -m "feat(onboarding): implement role selection route, shell integration, and resilience UI"
```
