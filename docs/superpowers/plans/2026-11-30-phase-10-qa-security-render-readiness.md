# Phase 10 — QA End-to-End, Keamanan & Kesiapan Deploy Render Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline execution) or superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete production hardening, WCAG AA Light & Dark contrast + `360px`–`1280px+` responsive audit, end-to-end marketplace flow verification, comprehensive server/client bundle security audit, and Render (`NITRO_PRESET=render-com`) deployment readiness with `/api/health` and all quality gates green.

**Architecture:** Fase 10 tightens cross-cutting quality and security across four focused deliverables:
1. CSS OKLCH token calibration in `src/styles.css`, inactive tab contrast in `src/components/ui/tabs.tsx`, and mobile `360px` tab-bar overflow protection in `src/components/explore/explore-filter-bar.tsx`, verified by an automated WCAG 2.1 contrast calculator test + cross-route responsive SSR geometry audit in `tests/qa-audit.test.ts`.
2. Hardened Fase 9 deferred service/upload safeguards (`payment_received` sum verification during `approveOrderDesignLogic`, `err.cause` `23505` unwrapping in `isDuplicateReviewError`, and `.zip` MIME fallback normalization across `src/lib/media/chat-upload.ts` & `src/lib/media/delivery-upload.ts`) plus a continuous end-to-end lifecycle test exercising Onboarding -> Profile/Portfolio -> Explore/Favorites -> Spatial Brief -> Offer & WS Chat -> DOKU Payment & Webhook -> Delivery/Revision -> Approval/Escrow Release -> Verified Review.
3. Production security guardrails in `src/server/env.ts` (`validateProductionRuntimeConfig`) enforced in `src/server/auth.ts`, production devtool gating in `src/routes/__root.tsx`, and an automated security/IDOR/role-protection + static `src/server/functions/*.ts` isolation audit suite.
4. Render deployment readiness via a secret-free `GET /api/health` route (`src/routes/api/health.ts`), updated `render.yaml` (`healthCheckPath: /api/health`, `NITRO_PRESET=render-com`, complete environment manifest), client bundle leakage inspection after `NITRO_PRESET=render-com bun run build`, and final `TASK.md` completion checks.

**Tech Stack:** TanStack Start + React 19, Vite 8, Nitro (`render-com` preset + WebSockets), Tailwind CSS v4 (OKLCH tokens), Drizzle ORM (`@neondatabase/serverless`), Better Auth, Cloudflare R2 Presigned URLs, DOKU Checkout Non-SNAP HMAC-SHA256, ESLint (`@shadcn/lint`), TypeScript, Bun Test.

**Spec:**
- `TASK.md` Fase 10 (lines 123–128): Responsive & contrast audit (`360px`–`390px`, `768px`, `1280px+`, Light & Dark), full E2E lifecycle flow verification, security & `.output/public/assets/` bundle isolation audit (R2 presigned URLs, webhook signature, role protection across all server functions), quality gates (`lint`, `test`, `tsc --noEmit`, `build`, `db:generate`), and `render.yaml` (`NITRO_PRESET=render-com`) readiness.
- `DESIGN.md` Sections 2 & 3 (OKLCH palette & Light/Dark mode contrast rules), `AGENTS.md` Rules 1–11, `PRD.md` Sections 4–9.

---

## Global Constraints

1. **Base UI Only (`AGENTS.md` Rule 1):** Use the `render` prop on `@base-ui/react` primitives; never use `asChild`.
2. **`@shadcn/lint` All 6 Rules (`bun run lint`):** Zero violations of `no-restyle`, `no-raw-colors`, `no-arbitrary-values`, `no-inline-styles`, `no-unknown-classes`, `require-static-classes`. Keep theme colors strictly in `src/styles.css` OKLCH variables and semantic Tailwind classes.
3. **Zero Emoji Policy (`AGENTS.md` Rule 9):** Never introduce emojis in UI, docs, tests, or API outputs; use Lucide React icons only.
4. **Preserve Server Function Isolation (`AGENTS.md` Rule 2):** Every module in `src/server/functions/*.ts` MUST import server code dynamically inside `.handler()` only — zero static top-level imports of `@/server/db`, `@/server/env`, `@/server/auth`, `@/server/services/*`, or `drizzle-orm`.
5. **Preserve Existing Test Contracts:** Keep `src/server/functions/orders.ts` and `src/server/functions/deliveries.ts` exact exported symbol lists intact (`tests/orders.test.ts`, `tests/deliveries.test.ts`). Keep `getServerEnv()` build-safe when `NODE_ENV !== 'production'` or during static bundle evaluation.
6. **Zero Fake Data & Zero Secret Leaks:** `/api/health` and all SSR/client responses must never leak env secrets, raw DB connection strings, or stack traces.
7. **Git Discipline (`AGENTS.md` Rule 10):** Clean `type(scope): description` commits without AI attribution trailers.

---

## Review Focus

1. **Light Mode OKLCH Contrast Below WCAG AA (`4.5:1`) — Task 1:** Empirical OKLCH calculation showed Light mode `--muted-foreground` (`oklch(0.569 0.005 89.9)`) scored `4.48:1` on `--card`, `4.15:1` on `--background`, and `3.74:1` on `--muted`, while Light `--terracotta` (`oklch(0.636 0.092 52.7)`) scored `3.52:1` on `--card`, and `TabsTrigger` used `text-foreground/60`. Task 1 must calibrate Light OKLCH values cleanly (`--muted-foreground` `oklch(0.490 0.010 85.0)` -> `>= 5.2:1`, `--terracotta` `oklch(0.515 0.110 50.0)` -> `>= 4.7:1`) and pin both Light and Dark WCAG AA ratios mathematically inside `tests/qa-audit.test.ts`.
2. **Smartphone `360px`–`390px` Horizontal Overflow & Nav Visibility — Task 1:** Verify topbar, bottom navigation (`/` & focus routes omit it; top-level app screens show strict 1-word items without `Cari` for Designers), and horizontal scrollable filter tabs (`orders-hub-view.tsx` and `explore-filter-bar.tsx`) contain zero unguarded overflow or cramped controls across all major views.
3. **End-to-End Escrow Ledger Balance & Revision/Review State Invariants — Task 2:** Verify the full chain from Onboarding through Review using real pure `*Logic` services (no mocked business behavior) so `inEscrowBalance` rises by offer price on webhook settlement and zeroes into `availableBalance` upon approval (also tightening `approveOrderDesignLogic` to verify `paymentReceivedAmount === activeOffer.price` and unwrapping `err.cause` in `isDuplicateReviewError`), while normalizing browser `.zip` fallback MIMEs safely without permitting `.exe` or `.svg`.
4. **Misconfigured Production Secret & Client Bundle Leakage — Task 3:** Prevent `createAuthInstance()` (`src/server/auth.ts`) in `NODE_ENV === 'production'` from silently signing session cookies with the development fallback `'dev-secret-key-at-least-32-chars-long-placeholder'` or non-HTTPS URLs, gate `<TanStackDevtools />` to `import.meta.env.DEV`, and assert static + runtime isolation across all 10 `src/server/functions/*.ts` files plus role/IDOR denial checks.
5. **Render Blueprint & Zero-Downtime Health Probe (`NITRO_PRESET=render-com`) — Task 4:** Verify `NITRO_PRESET=render-com bun run build` emits `.output/nitro.json` with `"preset": "render-com"`, `/api/health` (`src/routes/api/health.ts`) responds cleanly with HTTP `200` and zero secrets, `render.yaml` declares `healthCheckPath: /api/health` and all required env var entries matching `.env.example`, and built `.output/public` assets contain zero secret values or DB/server SDKs.

---

## File Structure / Map

| Role | Path | Purpose |
| :--- | :--- | :--- |
| **Modify** | `src/styles.css` | Calibrate Light mode `--muted-foreground` and `--terracotta` OKLCH tokens for WCAG AA (`>= 4.5:1`) contrast across Alabaster, White, and Warm Putty surfaces |
| **Modify** | `src/components/ui/tabs.tsx` | Replace `text-foreground/60` inactive tab text with `text-muted-foreground` for crisp Light & Dark mode contrast |
| **Modify** | `src/components/explore/explore-filter-bar.tsx` | Wrap `<Tabs>`/`<TabsList>` in `overflow-x-auto pb-1` to prevent horizontal overflow on `360px` mobile screens |
| **Modify** | `src/server/services/deliveries.ts` | Harden `paymentReceivedAmount === activeOffer.price` verification during approval and `err.cause` unwrapping inside `isDuplicateReviewError` |
| **Modify** | `src/lib/schema/media.ts` | Export `normalizeUploadedDocumentMime` for safe `.zip` MIME fallback normalization across chat and final deliverables |
| **Modify** | `src/lib/media/chat-upload.ts` | Use `normalizeUploadedDocumentMime` for `'file'` chat uploads |
| **Modify** | `src/lib/media/delivery-upload.ts` | Use `normalizeUploadedDocumentMime` for `uploadDeliveryFinalFile` |
| **Modify** | `src/server/env.ts` | Export `validateProductionRuntimeConfig(rawEnv, nodeEnv)` checking `DATABASE_URL`, `BETTER_AUTH_SECRET`, and `BETTER_AUTH_URL` without breaking non-prod builds |
| **Modify** | `src/server/auth.ts` | Invoke `validateProductionRuntimeConfig` inside `createAuthInstance()` when `process.env.NODE_ENV === 'production'` |
| **Modify** | `src/routes/__root.tsx` | Render `<TanStackDevtools />` strictly inside `import.meta.env.DEV` so production client bundles exclude devtools |
| **Create** | `src/routes/api/health.ts` | Read-only `GET /api/health` JSON probe (`status`, `service`, `timestamp`) + pure exported `buildHealthPayload()` helper for Render health checks |
| **Modify** | `render.yaml` | Add `healthCheckPath: /api/health`, `NODE_ENV: production`, `DOKU_IS_PRODUCTION: 'false'`, `DOKU_NOTIFICATION_PATH`, and `sync: false` env manifest aligned with `.env.example` |
| **Modify** | `TASK.md` | Mark all Fase 10 checklist items and heading `[x]` upon passing all quality gates |
| **Create** | `tests/qa-audit.test.ts` | Automated WCAG OKLCH contrast suite, cross-route responsive & nav geometry tests, full E2E lifecycle flow test, role/IDOR & bundle isolation audit, and health/render config verification |

---

## Task 1: Light & Dark Mode Contrast Hardening & Responsive `360px`–`1280px+` Audit

### Files
- **Modify:** `src/styles.css`
- **Modify:** `src/components/ui/tabs.tsx`
- **Modify:** `src/components/explore/explore-filter-bar.tsx`
- **Test:** `tests/qa-audit.test.ts`

### Interfaces
- **Consumes:**
  - `src/styles.css`: `:root` and `.dark` OKLCH variable declarations (`--background`, `--card`, `--muted`, `--secondary`, `--foreground`, `--muted-foreground`, `--primary`, `--primary-foreground`, `--destructive`, `--terracotta`)
  - Page/workspace components across `src/components/`: `HeroSection`, `LandingNavbar`, `ExploreView`, `PublicDesignerProfileView`, `BriefBuilderView`, `RoleOnboardingView`, `OrdersHubView`, `OrderDetailView`, `OrderPaymentView`, `DesignerProfileView`, `ClientProfileView`
- **Produces:**
  - WCAG AA (`>= 4.5:1`) Light & Dark CSS tokens in `src/styles.css`
  - Accessible `TabsTrigger` text contrast in `src/components/ui/tabs.tsx`
  - Overflow-safe `360px` explore tab wrapper in `src/components/explore/explore-filter-bar.tsx`
  - `tests/qa-audit.test.ts` (Part 1: OKLCH contrast parser + cross-route responsive SSR & Light/Dark/zero-emoji checks)

### Implementation Steps

- [ ] **Step 1 (RED): Create `tests/qa-audit.test.ts` with failing Task 1 contrast & responsive audit tests**
  Write tests that:
  1. Read `src/styles.css` directly, parse numeric `oklch(...)` triplets from BOTH `:root` (Light) and `.dark` (Dark), convert via exact OKLCH -> LMS -> linear sRGB -> WCAG relative luminance formula, and assert contrast ratios `>= 4.5` for ALL body/UI label pairs:
     - Light `--foreground` on `--background`, `--card`, `--muted` (`>= 4.5`)
     - Light `--muted-foreground` on `--background`, `--card`, `--muted` (`>= 4.5`)
     - Light `--terracotta` on `--background`, `--card`, `--muted` (`>= 4.5`)
     - Light `--destructive` on `--background`, `--card` (`>= 4.5`)
     - Light `--primary-foreground` on `--primary` (`>= 4.5`)
     - Dark `--foreground` on `--background`, `--card`, `--muted` (`>= 4.5`)
     - Dark `--muted-foreground` on `--background`, `--card`, `--muted` (`>= 4.5`)
     - Dark `--terracotta` on `--background`, `--card`, `--muted` (`>= 4.5`)
     - Dark `--destructive` on `--background`, `--card` (`>= 4.5`)
     - Dark `--primary-foreground` on `--primary` (`>= 4.5`)
  2. Verify `src/components/ui/tabs.tsx` does NOT use low-contrast `text-foreground/60` and `src/components/explore/explore-filter-bar.tsx` wraps `<Tabs>` in `overflow-x-auto`.
  3. Render representative SSR views (`/`, `/explore` Client vs `/orders` Client & Designer vs `/profile` vs `/orders/$orderId` vs `/orders/$orderId/payment` vs `/onboarding`) verifying:
     - Proper container geometry (`max-w-7xl` on `/explore` & `/designers/$designerId`; `max-w-4xl` on `/onboarding`, `/orders`, `/orders/$orderId`, `/orders/$orderId/payment`, `/profile`)
     - Strict `BottomNavigation` rules (present on `/explore` Client, `/orders`, `/profile`; omitted on `/`, `/onboarding`, `/orders/$orderId`, `/orders/$orderId/payment`; zero `Cari`/`Favorit` in Designer nav; zero `asChild` attributes or Unicode emojis across rendered HTML).

- [ ] **Step 2 (Verify RED): Run `bun test tests/qa-audit.test.ts`**
  Expected: FAIL on Light mode `--muted-foreground` (`3.74..4.48`), Light `--terracotta` (`3.52`), `text-foreground/60` in `tabs.tsx`, and missing `overflow-x-auto` in `explore-filter-bar.tsx`.

- [ ] **Step 3 (GREEN — Contrast & Responsive Fixes):**
  1. Update `src/styles.css` Light `:root` block:
     - `--muted-foreground: oklch(0.490 0.010 85.0);` (gives `5.80` on Alabaster, `6.26` on White, `5.22` on Warm Putty while staying warm neutral stone)
     - `--terracotta: oklch(0.515 0.110 50.0);` (gives `>= 4.7` even on Warm Putty `--muted`, preserving rich burnt terracotta tone)
  2. Update `src/components/ui/tabs.tsx`: change `text-foreground/60` to `text-muted-foreground` on `TabsTrigger`.
  3. Update `src/components/explore/explore-filter-bar.tsx`: wrap `<Tabs ...><TabsList>...</TabsList></Tabs>` in `<div className="overflow-x-auto pb-1">`.

- [ ] **Step 4 (Verify GREEN): Run tests & checks**
  Run: `bun test tests/qa-audit.test.ts tests/landing.test.ts && bun run lint && bun x tsc --noEmit`
  Expected: All contrast assertions (`>= 4.5`), responsive geometry assertions, `lint`, and `tsc --noEmit` pass (`exit code 0`).

- [ ] **Step 5: Commit Task 1**
  ```bash
  git add src/styles.css src/components/ui/tabs.tsx src/components/explore/explore-filter-bar.tsx tests/qa-audit.test.ts
  git commit -m "fix(ui): calibrate Light mode OKLCH contrast to WCAG AA and guard mobile filter tab overflow"
  ```

---

## Task 2: End-to-End Full Lifecycle Flow Test & Upload / Ledger Hardening

### Files
- **Modify:** `src/server/services/deliveries.ts`
- **Modify:** `src/lib/schema/media.ts`
- **Modify:** `src/lib/media/chat-upload.ts`
- **Modify:** `src/lib/media/delivery-upload.ts`
- **Modify:** `tests/deliveries.test.ts`
- **Modify:** `tests/qa-audit.test.ts`

### Interfaces
- **Consumes:**
  - All domain logic functions: `completeOnboardingLogic`, `upsertMyDesignerProfileLogic`, `createMyPortfolioWorkLogic`, `toggleClientFavoriteLogic`, `getExplorePageDataLogic`, `submitBriefApplicationLogic`, `sendOfferLogic`, `acceptOfferLogic`, `createOrReuseOrderPaymentLogic`, `processDokuWebhookLogic`, `persistOrderChatMessageLogic`, `markOrderChatReadLogic`, `orderChatRoomHub`, `startOrderWorkLogic`, `submitDeliveryVersionLogic`, `requestOrderRevisionLogic`, `approveOrderDesignLogic`, `submitOrderReviewLogic`, `getOrderDetailLogic`, `getPublicDesignerProfileLogic`, `getExploreDesignersLogic`, `getOrdersHubLogic`
- **Produces:**
  - Hardened `findLockedOrderById` / `approveOrderDesignLogic` verifying `paymentReceivedAmount === activeOffer.price` (`sum(amount)`) in `src/server/services/deliveries.ts` and `err.cause` `23505` unwrapping inside `isDuplicateReviewError`
  - Safe `.zip` empty/`application/octet-stream` browser MIME normalization (`normalizeDocumentUploadMime(fileName, rawMime)`) shared cleanly in `chat-upload.ts` / `delivery-upload.ts` (never allowing `.exe`/`.svg`)
  - Stateful end-to-end QA suite inside `tests/qa-audit.test.ts` (Part 2) executing the complete lifecycle end-to-end

### Implementation Steps

- [ ] **Step 1 (RED): Add Task 2 hardening & E2E lifecycle tests to `tests/qa-audit.test.ts`**
  Cover:
  1. `approveOrderDesignLogic` rejects an inconsistent `paymentReceivedAmount !== activeOffer.price` (`paymentReceivedAmount: 1_000_000` vs `offer.price: 5_000_000`) with `409 CONFLICT`, AND catches a Drizzle-wrapped `err.cause = { code: '23505' }` inside `submitOrderReviewLogic` as `409 CONFLICT`.
  2. `uploadDeliveryFinalFile` and `uploadChatAttachment(..., kind: 'file')` normalize `.zip` files reported by browsers as `''` or `'application/octet-stream'` to `'application/zip'` cleanly, while STILL rejecting `'malware.exe'` / `'vector.svg'` even if renamed with `application/octet-stream`.
  3. **Full End-to-End Lifecycle Chain:** Execute every step sequentially over ONE shared stateful in-memory store:
     - Onboarding Designer (`role: 'designer'`) & Client (`role: 'client'`)
     - Designer saves profile (`city`, `startingPrice`) + uploads 1 portfolio work
     - Client bookmarks inspiration on Explore (`toggleClientFavoriteLogic`) and checks Explore feed (`getExplorePageDataLogic`)
     - Client submits 3-step Brief (`submitBriefApplicationLogic`, order enters `'applied'`)
     - Pre-payment Chat exchange (`persistOrderChatMessageLogic` + `markOrderChatReadLogic` + live `orderChatRoomHub` delivery check)
     - Designer quotes offer (`sendOfferLogic` -> `'offered'`), Client accepts (`acceptOfferLogic` -> `'awaiting_payment'`)
     - DOKU Checkout creation (`createOrReuseOrderPaymentLogic`) + signed HMAC-SHA256 webhook settlement (`processDokuWebhookLogic` -> `'consultation'`, ledger `+5_000_000` in escrow)
     - Designer starts work (`startOrderWorkLogic` -> `'in_progress'`, `deadlineAt` set) -> uploads `v1` -> Client requests revision (`requestOrderRevisionLogic` -> `'revision_requested'`, `revisionsUsed: 1`, `revision_note` persisted + WS broadcast) -> Designer uploads `'Final'` -> Verify Client CANNOT obtain `signedFinalUrls` while `'delivered'` (`[]` & `403` from `getPrivateAssetUrlLogic`)
     - Client approves `'Final'` (`approveOrderDesignLogic` -> `'completed'`, `isFinalApproved: true`, `escrow_release` ledger written -> `computeDesignerLedgerSummary` reads `inEscrowBalance: 0, availableBalance: 5_000_000`, `getOrderDetailLogic` unlocks `signedFinalUrls`)
     - Client submits 5-star review (`submitOrderReviewLogic`), verified across `getPublicDesignerProfileLogic` (`averageRating: 5, reviewCount: 1`), `getExploreDesignersLogic`, and `getOrdersHubLogic` (`availableBalance: 5_000_000`).

- [ ] **Step 2 (Verify RED): Run `bun test tests/qa-audit.test.ts`**
  Expected: FAIL on `.zip` empty/`application/octet-stream` MIME rejection, `paymentReceivedAmount` mismatch not checked (`hasPaymentReceivedLedger` boolean only), and `err.cause` `23505` mismatch.

- [ ] **Step 3 (GREEN — Hardening & E2E Flow Implementation):**
  1. Update `src/server/services/deliveries.ts`:
     - Replace `hasPaymentReceivedLedger: boolean` with `paymentReceivedAmount: number` (computed via `coalesce(sum(ledgerEntries.amount), 0)::int` for `entryType = 'payment_received'` in `runDrizzleDeliveryTransaction`), check `locked.paymentReceivedAmount !== locked.activeOffer.price` -> `409 CONFLICT` in `approveOrderDesignLogic`, and traverse `err.cause` inside `isDuplicateReviewError` (recursive/loop unwrapping matching `payments.ts`).
     - Update `tests/deliveries.test.ts` `FakeDeliveryStore` builder field (`paymentReceivedAmount: options?.hasPaymentLedger === false ? 0 : (seed?.activeOffer?.price ?? 5_000_000)` -> note `LockedOrderForDelivery` field change!).
  2. Export a shared tiny helper `normalizeUploadedDocumentMime(fileName: string, rawMimeType: string): string` inside `src/lib/schema/media.ts` (if `.zip` lowercased filename and rawMime is `''` or `'application/octet-stream'` or `'application/x-zip'`, return `'application/zip'`; otherwise return `rawMimeType.trim().toLowerCase()`) and consume it in BOTH `src/lib/media/chat-upload.ts` (`kind === 'file'`) and `src/lib/media/delivery-upload.ts` (`uploadDeliveryFinalFile`).

- [ ] **Step 4 (Verify GREEN): Run full test suite + lint + tsc**
  Run: `bun test && bun run lint && bun x tsc --noEmit`
  Expected: All test suites (`190+` tests including E2E flow) pass cleanly, `lint` and `tsc` exit `0`.

- [ ] **Step 5: Commit Task 2**
  ```bash
  git add src/lib/schema/media.ts src/lib/media/chat-upload.ts src/lib/media/delivery-upload.ts src/server/services/deliveries.ts tests/deliveries.test.ts tests/qa-audit.test.ts
  git commit -m "test(qa): add end-to-end lifecycle test and harden escrow ledger sum, zip MIME, and PG cause handling"
  ```

---

## Task 3: Security Audit, Production Config Guardrails & Client Bundle Isolation

### Files
- **Modify:** `src/server/env.ts`
- **Modify:** `src/server/auth.ts`
- **Modify:** `src/routes/__root.tsx`
- **Modify:** `tests/qa-audit.test.ts`

### Interfaces
- **Consumes:**
  - `src/server/env.ts`: `getServerEnv`, `ServerEnv`
  - All `src/server/functions/*.ts` (`auth`, `brief`, `chat`, `deliveries`, `explore`, `landing`, `media`, `orders`, `payments`, `profile`)
  - WebSocket & webhook handlers: `src/server/ws/order-chat.ts`, `src/server/services/payments.ts`, `src/server/services/media.ts`
- **Produces:**
  - `src/server/env.ts`: `DEV_AUTH_SECRET_PLACEHOLDER` and `validateProductionRuntimeConfig(env, nodeEnv)` refusing production execution with weak/placeholder `BETTER_AUTH_SECRET`, dummy/missing `DATABASE_URL`, or non-HTTPS `BETTER_AUTH_URL`
  - `src/server/auth.ts`: production runtime validation call inside `createAuthInstance()`
  - `src/routes/__root.tsx`: dev-only conditional rendering of `<TanStackDevtools />` behind `import.meta.env.DEV`
  - Comprehensive security/IDOR/role matrix & bundle import scan inside `tests/qa-audit.test.ts` (Part 3)

### Implementation Steps

- [ ] **Step 1 (RED): Add Task 3 security audit & runtime guardrail tests to `tests/qa-audit.test.ts`**
  Cover:
  1. `validateProductionRuntimeConfig`:
     - Allows local defaults when `nodeEnv !== 'production'`.
     - In `'production'`: rejects missing/short/placeholder `BETTER_AUTH_SECRET`, rejects placeholder/empty `DATABASE_URL`, rejects `http://localhost:3000` `BETTER_AUTH_URL`, and accepts valid 32+ char secret + `https://ruangdesain.id` + Neon Postgres URI.
  2. Static AST/regex scan over EVERY file in `src/server/functions/*.ts`: verifies zero top-level static imports of `@/server/db`, `@/server/env`, `@/server/auth`, `@/server/services/*`, `drizzle-orm`, or `@aws-sdk/*`.
  3. Role, authentication, IDOR, signature & WebSocket origin security matrix:
     - Unauthenticated (`null`) & wrong role & cross-user IDOR denied across Brief (`designer` blocked), Profile/Portfolio (`client` blocked from editing works), Favorites (`designer` blocked), Offer/Decline/Work/Delivery (`client` blocked), Accept/Reject/Cancel/Payment/Revision/Approve/Review (`designer` & outsider blocked), Chat attachment (`outsider` blocked), Private R2 URL (`outsider` blocked; `client` blocked from `delivery_final` until `completed`), DOKU webhook forged HMAC or `> 300s` timestamp rejected (`401`/`400`), and WebSocket `isAllowedWsOrigin` rejecting cross-origin CSWSH attempts!
  4. Verify `src/routes/__root.tsx` gates `TanStackDevtools` behind `import.meta.env.DEV` (or dynamic dev guard).

- [ ] **Step 2 (Verify RED): Run `bun test tests/qa-audit.test.ts`**
  Expected: FAIL due to missing `validateProductionRuntimeConfig` export and un-gated `TanStackDevtools` in `src/routes/__root.tsx`.

- [ ] **Step 3 (GREEN — Security Hardening Implementation):**
  1. Update `src/server/env.ts`:
     - Export `DEV_AUTH_SECRET_PLACEHOLDER = 'dev-secret-key-at-least-32-chars-long-placeholder'`.
     - Export `validateProductionRuntimeConfig(env: ServerEnv, nodeEnv = process.env.NODE_ENV): void` throwing a descriptive configuration error in `'production'` if `!isDatabaseConfigured(env.DATABASE_URL)` (reuse `isDatabaseConfigured` cleanly without circular import by keeping or importing cleanly—check circular import: `landing.ts` imports `env.ts`? Notice `landing.ts` imports `getServerEnv` from `@/server/env.ts` -> so keep a zero-import check inside `env.ts` itself or check `DATABASE_URL` non-placeholder rules directly so there is ZERO circular import!). Verify `!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET === DEV_AUTH_SECRET_PLACEHOLDER || env.BETTER_AUTH_SECRET.trim().length < 32`, and `!env.BETTER_AUTH_URL.startsWith('https://')`.
  2. Update `src/server/auth.ts`:
     - Call `validateProductionRuntimeConfig(env, typeof process !== 'undefined' ? process.env.NODE_ENV : undefined)` inside `createAuthInstance()`.
  3. Update `src/routes/__root.tsx`:
     - Gate `<TanStackDevtools ... />` behind `{import.meta.env.DEV ? (<TanStackDevtools ... />) : null}` cleanly.

- [ ] **Step 4 (Verify GREEN): Run full tests, lint & tsc**
  Run: `bun test && bun run lint && bun x tsc --noEmit`
  Expected: All tests green, `lint` & `tsc` exit `0`.

- [ ] **Step 5: Commit Task 3**
  ```bash
  git add src/server/env.ts src/server/auth.ts src/routes/__root.tsx tests/qa-audit.test.ts
  git commit -m "fix(security): enforce production runtime env checks and gate devtools from production builds"
  ```

---

## Task 4: Render Deployment Readiness (`/api/health`, `render.yaml`) & Final Quality Gates

### Files
- **Create:** `src/routes/api/health.ts`
- **Modify:** `render.yaml`
- **Modify:** `TASK.md`
- **Modify:** `tests/qa-audit.test.ts`

### Interfaces
- **Consumes:**
  - `.env.example` (expected environment keys)
  - `vite.config.ts` (`nitro({ features: { websocket: true }, routes: { '/api/ws/orders': ... } })`)
- **Produces:**
  - `src/routes/api/health.ts`: `buildHealthPayload(now?)` + TanStack Router server route `GET /api/health` returning JSON `{ status: 'ok', service: 'ruang-desain', timestamp }` (`200 OK`)
  - Complete Render Blueprint in `render.yaml` (`NITRO_PRESET=render-com`, `HOST=0.0.0.0`, `healthCheckPath: /api/health`, documented env keys matching `.env.example`)
  - Checked-off Fase 10 in `TASK.md`

### Implementation Steps

- [ ] **Step 1 (RED): Add Task 4 Render health & blueprint tests to `tests/qa-audit.test.ts`**
  Cover:
  1. Import `buildHealthPayload` from `@/routes/api/health`: verifies `{ status: 'ok', service: 'ruang-desain', timestamp }` contains valid ISO timestamp and zero secret keys (`DATABASE_URL`, `SECRET`, `KEY`, `TOKEN`).
  2. Parse `render.yaml` and `.env.example`: assert `NITRO_PRESET` value equals `render-com`, `HOST` equals `0.0.0.0`, `healthCheckPath` equals `/api/health`, `runtime: node`, `startCommand` runs `.output/server/index.mjs` (`bun --bun run start` / `node .output/server/index.mjs`), and EVERY key documented in `.env.example` appears in `render.yaml` `envVars` (`sync: false` for secrets).

- [ ] **Step 2 (Verify RED): Run `bun test tests/qa-audit.test.ts`**
  Expected: FAIL due to missing `src/routes/api/health.ts` and missing keys / `healthCheckPath` in `render.yaml`.

- [ ] **Step 3 (GREEN — Health Endpoint, `render.yaml` & `TASK.md`):**
  1. Create `src/routes/api/health.ts`:
     - Export `buildHealthPayload(now = new Date())` returning `{ status: 'ok' as const, service: 'ruang-desain' as const, timestamp: now.toISOString() }`.
     - Define `Route = createFileRoute('/api/health')` with `server.handlers.GET` returning `Response.json(buildHealthPayload(), { status: 200, headers: { 'Cache-Control': 'no-store' } })`.
  2. Update `render.yaml`:
     - Set `healthCheckPath: /api/health`, `NODE_ENV: production`, `NITRO_PRESET: render-com`, `HOST: 0.0.0.0`, `BUN_VERSION: '1.3.14'` (keep verified compatible version or align cleanly), `DOKU_IS_PRODUCTION: 'false'`, `DOKU_NOTIFICATION_PATH: /api/payments/webhook/doku`, plus `sync: false` placeholders for `DATABASE_URL`, `DATABASE_URL_POOLER`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `DOKU_CLIENT_ID`, `DOKU_SECRET_KEY`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL`.
  3. Mark Fase 10 items `[x]` in `TASK.md`.

- [ ] **Step 4 (Verify GREEN — Full Quality Gates + Render Build + Bundle Isolation Scan):**
  Run all gates verbatim:
  - `bun run db:generate` (confirm zero schema drift across all 15 tables)
  - `bun run lint` (`0` errors, all `@shadcn/lint` rules clean)
  - `bun x tsc --noEmit` (`0` errors, verifying generated `routeTree.gen.ts` includes `/api/health`)
  - `bun test` (all 12 test suites green, zero skipped/failed tests)
  - `NITRO_PRESET=render-com bun run build` (confirm `.output/nitro.json` reports `"preset": "render-com"` and `.output/public` contains zero server secrets/env schemas or Drizzle/Neon driver imports!).

- [ ] **Step 5: Commit Task 4**
  ```bash
  git add src/routes/api/health.ts src/routeTree.gen.ts render.yaml TASK.md tests/qa-audit.test.ts
  git commit -m "chore(deploy): add /api/health endpoint, complete Render blueprint, and verify Fase 10 QA gates"
  ```

---

## Verification Checklist (Post-Implementation Gate)

1. `bun run db:generate` exits `0` cleanly (zero missing migrations).
2. `bun run lint` exits `0` (`eslint` + `@shadcn/lint` clean across `src/` and `tests/`).
3. `bun x tsc --noEmit` exits `0`.
4. `bun test` exits `0` across all 12 test suites including `tests/qa-audit.test.ts`.
5. `NITRO_PRESET=render-com bun run build` exits `0`, emits `"preset": "render-com"` in `.output/nitro.json`, includes `/api/health` + `/api/ws/orders`, and leaves `.output/public` isolated from DB/server secrets.
6. `render.yaml` documents `healthCheckPath: /api/health`, `NITRO_PRESET: render-com`, `HOST: 0.0.0.0`, and all `.env.example` keys cleanly.

---

## Plan Self-Review

- **Spec coverage check:** Covers all 4 Fase 10 bullets in `TASK.md` (lines 123–128): WCAG Light & Dark contrast + `360px`–`1280px+` responsive UI audit (`Task 1`), continuous E2E lifecycle flow from Onboarding -> Review + edge hardenings (`Task 2`), static/runtime security + RBAC/IDOR/webhook/WS/R2/bundle isolation audit (`Task 3`), and `/api/health` + `render.yaml` (`NITRO_PRESET=render-com`) + all quality gates (`Task 4`).
- **Step scan check:** Every task uses concrete file paths, exact helper/function signatures, real test assertions (`RED -> Verify RED -> GREEN -> Verify GREEN -> Commit`), and zero vague placeholders.
- **Type consistency check:** Replacing `hasPaymentReceivedLedger` with `paymentReceivedAmount` on `LockedOrderForDelivery` in Task 2 explicitly includes updating `FakeDeliveryStore` in `tests/deliveries.test.ts` so `tsc --noEmit` stays green cleanly. Calling `buildHealthPayload` + defining `Route` under `src/routes/api/health.ts` matches `vite build` / `routeTree.gen.ts` regeneration cleanly.
- **Review Focus coverage check:** All 5 high-risk failure modes (Light mode OKLCH AA contrast deficit, `360px` horizontal tab overflow, end-to-end escrow zero-sum invariant + `.zip` fallback MIME, production placeholder `BETTER_AUTH_SECRET` + client devtools leak, and `render-com` Nitro preset + `/api/health` readiness) have direct implementation safeguards and tests.
- **Proportion check:** Focused 4-task structure tightly scoped to Fase 10 verification, hardening, and Render readiness without bloated rewrites.
