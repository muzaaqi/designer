# Fase 7 — Pembayaran DOKU Checkout, Webhook & Append-Only Ledger (`/orders/$orderId/payment`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build end-to-end DOKU Checkout sandbox invoice creation/reuse with synchronized 24-hour `payment_expired` enforcement, timing-safe Non-SNAP webhook verification at `/api/payments/webhook/doku` + Check Status GET fallback, atomic `db.transaction` escrow transitions (`awaiting_payment -> consultation`) writing `payment_received` entries to the append-only ledger, and the `/orders/$orderId/payment` payment & return-polling workspace.

**Architecture:** Isomorphic payment DTOs, DOKU invoice-length/expiry calculators (`<= 30` char alphanumeric invoice numbers, `1440` min cap), and 24-hour `awaiting_payment` expiry evaluation live in `src/lib/schema/payments.ts` and `src/lib/schema/orders.ts`. Database schema adds `orders.paymentExpiresAt`, `payments.expiresAt`, `payments.paymentMethod`, a partial unique index guaranteeing at most one `'pending'` invoice per order, and a unique `(order_id, entry_type)` index on `ledger_entries`. `src/server/services/doku.ts` implements Non-SNAP HMAC-SHA256 `POST` Checkout creation (`auto_redirect: true`, sanitized errors), strict raw-body webhook signature verification (looking up via `order.invoice_number` and ignoring Checkout channel `FAILED` notifications per DOKU Best Practice), and `GET /orders/v1/status/{invoiceNumber}` Check Status fallback without `Digest:`. Pure DI escrow orchestration (`getOrderPaymentSummaryLogic`, `createOrReuseOrderPaymentLogic`, `processDokuWebhookLogic`, `reconcileOrderPaymentLogic`) in `src/server/services/payments.ts` executes atomic row-locked transactions behind dynamic-import server functions (`src/server/functions/payments.ts`) and Nitro POST endpoint (`src/routes/api/payments/webhook/doku.ts`), rendered by non-nested TanStack Route `src/routes/orders.$orderId_.payment.tsx` (`max-w-4xl`, TanStack Query polling).

**Tech Stack:** TanStack Start (`@tanstack/react-start`), TanStack Query (`useQuery`), Drizzle ORM (`drizzle-orm` `db.transaction` + `.for('update')` + partial/composite `uniqueIndex`), Node `node:crypto` (`timingSafeEqual`, `createHmac`, `createHash`), Zod v4, Base UI (`@base-ui/react`) shadcn primitives, Lucide React, Bun Test.

**Spec:** [`TASK.md`](../../../TASK.md) (Fase 7), [`PRD.md`](../../../PRD.md) (Sections 4.7 `FR-19`–`FR-20`, 4.10 `FR-25`, 5, 6), [`AGENTS.md`](../../../AGENTS.md) (Rules 1, 2, 4, 5, 6, 8, 9, 10), [`DESIGN.md`](../../../DESIGN.md) (Sections 2.2–2.3, 5), DOKU reference docs in `../MuMu/docs/doku/` (`backend-integration.md`, `best-practice.md`, `signature-from-api-get-method.md`, `override-notification-url.md`, `http-notification-sample-non-snap.md`).

## Global Constraints

- **Base UI (`@base-ui/react`) Only — Zero `asChild` & Strict `@shadcn/lint`:** Never use `asChild` (use `render` prop or `buttonVariants`). Use existing shadcn primitives (`Alert`, `Card`, `Badge`, `Button`, `Empty`, `Separator`, `Skeleton`), zero emojis, zero raw colors/inline styles/arbitrary Tailwind values (`bun run lint`).
- **Server & Secret Isolation (`AGENTS.md` Rule 2):** `src/lib/schema/*`, `src/components/orders/*`, and top-level `src/server/functions/payments.ts` must never import `db`, `getServerEnv`, `doku.ts`, `@/server/auth`, or `drizzle-orm` statically; server functions dynamically `await import('@/server/services/payments.ts')` inside `.handler(...)`. `DOKU_SECRET_KEY` never leaves the server.
- **DOKU Non-SNAP Signature & Raw Body Invariant (`AGENTS.md` Rule 6):** Webhook route reads raw HTTP text via `await request.text()` before JSON parsing, compares `HMACSHA256=<base64>` with `crypto.timingSafeEqual` after length check, rejects `Request-Timestamp` drift `> 300s`, verifies against `order.invoice_number`, and stays idempotent on redeliveries.
- **24-Hour Window & Append-Only Ledger (`PRD.md` Sections 5 & 6, `AGENTS.md` Rule 5):** `awaiting_payment` expires cleanly into `payment_expired` after `24 jam`; invoice `payment_due_date` (minutes, max `1440`) and `expiresAt` align strictly with that window; `ledger_entries` is strictly append-only (`INSERT` inside `db.transaction` on `awaiting_payment -> consultation`).
- **Route Geometry & Non-Nested Payment Route (`FR-25`, `AGENTS.md` Rule 8):** `/orders/$orderId/payment` is served via `src/routes/orders.$orderId_.payment.tsx` (`createFileRoute('/orders/$orderId_/payment')`) so it attaches directly to `__root__` without colliding with `src/routes/orders.$orderId.tsx`, uses `<AppShell maxWidth="focused">` (`max-w-4xl`, no `BottomNavigation`), and defines `pendingComponent` and `errorComponent` (`"Coba Lagi"`).
- **Quality Gates Before Every Claim:** `bun run db:generate`, `bun run build`, `bun run lint`, `bun test`, `bun x tsc --noEmit`, and client bundle isolation check.

## Review Focus

1. **Late Settlement & Cancelled/Expired Order Guard:** When a client cancels an `awaiting_payment` order or the 24-hour window lapses (`payment_expired`), subsequent invoice creation must fail (`CONFLICT` + persist `payment_expired`), and any late `SUCCESS` webhook/reconciliation must never move `cancelled`/`payment_expired` into `consultation` or mint a `payment_received` ledger entry.
2. **Checkout Multi-Channel `FAILED` Best Practice & Amount Tampering Defense:** Receiving DOKU `transaction.status === 'FAILED'` (e.g. customer failed an e-wallet attempt and retries VA on Checkout) must return HTTP `200` (`ignored_failed_channel`) without mutating order/payment state; spoofed/mismatched `order.amount` vs `payments.amount` must reject (`400`) without settling; channel decimals/strings (`20000.00` or `"20000"`) and missing `additional_info` must verify cleanly via raw body + `order.invoice_number`.
3. **Concurrent Double-Pay & Webhook Redelivery Idempotency (No Redis):** Rapid double-clicks on "Bayar via DOKU" must reuse the existing active `'pending'` invoice (enforced via DB partial unique index `payments_order_pending_uidx` + locked order check), and DOKU webhook retries (`30m`/`6h`/`12h`) must return `200 { status: 'already_processed' }` with zero duplicate `ledger_entries` (guarded by `FOR UPDATE` + `ledger_entries_order_type_uidx`).
4. **Signature/Replay Hardening, GET Without `Digest:`, Open Callback Prevention & IDOR:** Reject missing headers, `Client-Id` mismatch, `> 300s` drift, tampered raw body formatting, invalid JSON, or missing DOKU credentials; ensure `checkDokuOrderStatus` (`GET`) omits `Digest:` from its signature components and maps `404` -> `null`; ensure callback URLs are derived strictly from `getServerEnv().BETTER_AUTH_URL` (never request `Host` headers); reject non-owner Clients and Designer accounts (`403 FORBIDDEN`) on `/orders/$orderId/payment`.
5. **Non-Nested Routing, Bounded Polling & Client Bundle Isolation:** `getRouter().matchRoutes('/orders/ord-1/payment')` must resolve `['__root__', '/orders/$orderId_/payment']` cleanly (not swallowed by `/orders/$orderId`); UI return polling must converge and stop cleanly on `consultation`/`payment_expired`/`cancelled`; Vite client bundle must contain zero server/DOKU secrets or imports.

---

### Task 1: Database Schema (`payments` & `orders.paymentExpiresAt`), 24-Hour Expiry Sync & Payment Contracts

**Files:**
- Modify: `src/server/db/schema/orders.ts:40-72`
- Modify: `src/server/db/schema/ledger.ts:1-49`
- Generate: `drizzle/0003_*.sql` (via `bun run db:generate`)
- Modify: `src/lib/schema/orders.ts:1-130,317-415`
- Modify: `src/server/services/orders.ts:110-190,311-620,660-835,879-1035,1150-1293`
- Create: `src/lib/schema/payments.ts`
- Test: `tests/payments.test.ts`, verify `tests/orders.test.ts` & `tests/schema.test.ts`

**Interfaces:**
- Consumes: `PAYMENT_STATUSES`, `LEDGER_ENTRY_TYPES`, `OrderStatus`, `PaymentStatus`, `LedgerEntryType` (`@/lib/schema/domain`); `orderOfferItemSchema`, `designerLedgerSummarySchema`, `formatBriefCurrency` (`@/lib/schema/orders`).
- Produces:
  - `src/server/db/schema/orders.ts`: adds nullable `paymentExpiresAt: timestamp('payment_expires_at')` on `orders`.
  - `src/server/db/schema/ledger.ts`: adds `expiresAt: timestamp('expires_at')`, `paymentMethod: text('payment_method')`, partial unique index `payments_order_pending_uidx` on `(table.orderId)` where `status = 'pending'`, and `uniqueIndex('ledger_entries_order_type_uidx').on(table.orderId, table.entryType)`.
  - `src/lib/schema/orders.ts`:
    - `PAYMENT_VALIDITY_WINDOW_MS = 24 * 60 * 60 * 1000`
    - `getPaymentExpiryAt(acceptedAt: Date | string): Date`
    - Updated `resolveEffectiveOrderStatus(params: { status: OrderStatus; createdAt: Date | string; activeOfferExpiresAt: Date | string | null; paymentExpiresAt?: Date | string | null; paymentUpdatedAt?: Date | string | null; now?: Date }): OrderStatus`
    - Optional nullable `paymentExpiresAt?: string | null` on `orderHubItemSchema` and `orderDetailDataSchema.order`.
  - `src/lib/schema/payments.ts`:
    - Constants: `DOKU_INVOICE_PREFIX = 'DSN'`, `MAX_DOKU_INVOICE_NUMBER_LENGTH = 30`, `DOKU_MAX_DUE_MINUTES = 1440`, `ORDER_PAYMENT_POLL_INTERVAL_MS = 3000`, `ORDER_PAYMENT_MAX_POLL_MS = 120_000`
    - Helpers: `resolvePaymentDeadline(params: { paymentExpiresAt?: Date | string | null; orderPaymentExpiresAt?: Date | string | null; orderUpdatedAt: Date | string }): Date`, `computeDokuDueMinutes(expiresAt: Date | string, now?: Date): number`
    - Schemas & Types: `createOrderPaymentInputSchema`, `reconcileOrderPaymentInputSchema`, `createOrderPaymentResultSchema`, `type CreateOrderPaymentResult`, `paymentRecordSummarySchema`, `type PaymentRecordSummary`, `orderPaymentSummarySchema`, `type OrderPaymentSummary`.

- [ ] **Step 1: Write failing tests in `tests/payments.test.ts` for schema invariants, 24h `awaiting_payment` expiry, `resolveEffectiveOrderStatus`, and payment DTOs**

Test:
1. Drizzle tables expose snake_case columns `orders.payment_expires_at`, `payments.expires_at`, `payments.payment_method`, partial unique index `payments_order_pending_uidx` on `payments(order_id)`, and unique index `ledger_entries_order_type_uidx` on `ledger_entries(order_id, entry_type)`.
2. `resolveEffectiveOrderStatus` transitions `'awaiting_payment'` past 24 hours (`paymentExpiresAt` or `paymentUpdatedAt + 24h`) to `'payment_expired'`, leaves exact boundary `now <= deadline` as `'awaiting_payment'`, and leaves `'consultation'`/`'completed'`/`'cancelled'` untouched.
3. `computeDokuDueMinutes` clamps between `1` and `1440` minutes (`Math.floor` remaining minutes, returning `0` when expired) and `orderPaymentSummarySchema` parses pending, expired, and settled (`consultation`) payloads.
4. `acceptOfferLogic` writes `paymentExpiresAt = now + 24h` via `updateOrderState`, while `cancelOrderLogic` rejects an expired `'awaiting_payment'` order as `CONFLICT` and marks pending payments cancelled/failed when valid.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/payments.test.ts`
Expected: FAIL because `@/lib/schema/payments` and schema additions do not exist yet.

- [ ] **Step 3: Implement schema updates (`orders.ts`, `ledger.ts`), generate migration (`bun run db:generate`), create `src/lib/schema/payments.ts`, and update `src/lib/schema/orders.ts` + `src/server/services/orders.ts` 24h expiry handling**

Implementation notes:
- Keep optional nullable `paymentExpiresAt?: Date | string | null` on `StoredOrderState`, `HubSnapshotOrderRow`, `orderHubItemSchema`, `orderDetailDataSchema.order`, and `OrderMutationTx.updateOrderState` patch so existing `tests/orders.test.ts` mocks stay 100% compatible.
- Extend `ExpiredOrderTarget` (`targetStatus?: 'expired' | 'payment_expired'`) and add optional hooks `markPaymentExpired?: (orderId: string, now: Date) => Promise<void>` and `cancelPendingPayments?: (orderId: string, now: Date) => Promise<void>` on `OrderMutationTx` (optional so existing test mocks compile unchanged): when an `'awaiting_payment'` order expires past 24h, set `orders.status = 'payment_expired'` AND update any `'pending'` `payments` rows for that order to `'expired'`.
- Update `cancelOrderLogic` in `src/server/services/orders.ts`: pass `paymentExpiresAt` / `paymentUpdatedAt` into `resolveEffectiveOrderStatus`, and when cancelling `'awaiting_payment'`, invoke `tx.cancelPendingPayments?.(order.id, now)` to transition active `'pending'` `payments` rows for that order to `'failed'` inside the same transaction.
- Run `bun run db:generate` to emit `drizzle/0003_*.sql` and inspect the generated SQL to confirm clean `ALTER TABLE` + `CREATE UNIQUE INDEX`.

- [ ] **Step 4: Run migration check, lint, typecheck, and tests**

Run: `bun run lint && bun x tsc --noEmit && bun test tests/payments.test.ts tests/orders.test.ts tests/schema.test.ts`
Expected: PASS on all three test suites (`tests/payments.test.ts`, `tests/orders.test.ts`, `tests/schema.test.ts`) with 0 lint/TS errors.

- [ ] **Step 5: Commit Task 1**

```bash
git add drizzle/ src/server/db/schema/orders.ts src/server/db/schema/ledger.ts src/lib/schema/orders.ts src/lib/schema/payments.ts src/server/services/orders.ts tests/payments.test.ts
git commit -m "feat(payments): add payment expiry schema constraints, migration, and 24h order contracts"
```

---

### Task 2: DOKU Checkout Adapter & Check Status Fallback (`src/server/services/doku.ts`)

**Files:**
- Modify: `src/server/services/doku.ts:1-213`
- Test: `tests/payments.test.ts`

**Interfaces:**
- Consumes: `getServerEnv` (`@/server/env`), `DOKU_INVOICE_PREFIX`, `MAX_DOKU_INVOICE_NUMBER_LENGTH`, `DOKU_MAX_DUE_MINUTES` (`@/lib/schema/payments`).
- Produces (`src/server/services/doku.ts`):
  - `DokuError` (`code: 'CONFIG_ERROR' | 'API_ERROR' | 'INVALID_SIGNATURE' | 'TIMESTAMP_EXPIRED' | 'INVALID_PAYLOAD' | 'CLIENT_MISMATCH'`, `statusCode: number`)
  - `generateDokuInvoiceNumber(now?: Date): string` (strict alphanumeric uppercase string `<= 30` chars)
  - `parseDokuExpiredDateWib(value: string | undefined): Date | null` (parses DOKU `yyyyMMddHHmmss` UTC+7 string deterministically)
  - `createDokuCheckoutInvoice(params: CreateDokuInvoiceParams): Promise<DokuInvoiceResult>` — accepts `paymentDueMinutes: number` (`1..1440`), `callbackUrl`, `callbackUrlResult?`, sends `auto_redirect: true`, `override_notification_url` with path `env.DOKU_NOTIFICATION_PATH`, sanitizes secrets (`[REDACTED]`) on API errors, returns `{ invoiceNumber, paymentUrl, sessionId, expiresAt }`
  - `verifyDokuWebhook(headers: Record<string, string | undefined>, rawBody: string, now?: Date): DokuWebhookEvent` — case-insensitive header resolution, `< 300s` drift guard, SHA-256 `Digest` over raw string body, `timingSafeEqual` with equal-length check, safe `JSON.parse`, exposes `invoiceNumber` (`order.invoice_number`), numeric `amount`, `status: 'paid' | 'expired' | 'ignored_failed' | 'refunded' | 'pending'`, `paymentMethod` (`channel.id`)
  - `checkDokuOrderStatus(invoiceNumber: string): Promise<DokuOrderStatusResult | null>` — calls `GET /orders/v1/status/${encodeURIComponent(invoiceNumber)}` using GET signature **without `Digest:`**, returns `null` on HTTP `404`, and maps `transaction.status` + `order.status` (`ORDER_EXPIRED` -> `'expired'`, `'SUCCESS'` -> `'paid'`, `'EXPIRED'` -> `'expired'`, `'PENDING'`/`'FAILED'` -> `'pending'`).

- [ ] **Step 1: Write failing unit tests in `tests/payments.test.ts` for DOKU invoice creation, raw-body webhook HMAC verification, Checkout `FAILED` ignore semantics, and Check Status GET signature**

Test:
1. `generateDokuInvoiceNumber` always returns alphanumeric characters `[A-Z0-9]` with length `<= 30`.
2. `createDokuCheckoutInvoice` sends `POST /checkout/v1/payment` with valid `HMACSHA256` signature (`Digest` included), `payment.payment_due_date` clamped to requested minutes (`1440` for full 24h), `order.auto_redirect: true`, sanitized API errors (long tokens redacted), and computed `expiresAt` synchronized to the 24h window.
3. `verifyDokuWebhook` validates case-insensitive headers against untouched `rawBody` (preserving decimals like `20000.00` without JSON re-serialization), extracts `invoiceNumber` even when `additional_info` is absent, maps `SUCCESS` -> `'paid'` and `EXPIRED` -> `'expired'`, maps Checkout `FAILED` -> `'ignored_failed'`, and throws structured `DokuError` (`400`) on missing headers, `Client-Id` mismatch, `> 300s` drift, bad signature length/value, or malformed JSON.
4. `checkDokuOrderStatus` sends `GET /orders/v1/status/{invoiceNumber}` with Non-SNAP signature **omitting `Digest:`**, returns `null` on `404`, returns `'paid'` on `SUCCESS`, and `'expired'` on `EXPIRED` / `order.status = ORDER_EXPIRED`.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/payments.test.ts`
Expected: FAIL on missing exports (`DokuError`, `generateDokuInvoiceNumber`, `checkDokuOrderStatus`) and old hardcoded 60-minute / non-Checkout-`FAILED` behavior.

- [ ] **Step 3: Refactor and extend `src/server/services/doku.ts`**

Implement `DokuError`, shared signature-component & `sanitizeDokuError` helpers (avoid duplicate signing code between POST checkout and GET check-status by parameterizing optional `digest`), 30-char invoice generator, `paymentDueMinutes` (`1..1440`), `auto_redirect: true`, raw-body `verifyDokuWebhook` with `ignored_failed`, and `checkDokuOrderStatus`. Preserve optional injected `fetchImpl` & `envOverride` parameters cleanly for hermetic tests!

- [ ] **Step 4: Run lint, typecheck, and Task 2 tests**

Run: `bun run lint && bun x tsc --noEmit && bun test tests/payments.test.ts`
Expected: PASS on all DOKU adapter tests with 0 lint/TS errors.

- [ ] **Step 5: Commit Task 2**

```bash
git add src/server/services/doku.ts tests/payments.test.ts
git commit -m "feat(doku): sync 24h invoice expiry, Checkout FAILED handling, and Check Status GET API"
```

---

### Task 3: Escrow Payment Service, Idempotent Webhook Processor, Server Functions & `/api/payments/webhook/doku` Route

**Files:**
- Create: `src/server/services/payments.ts`
- Create: `src/server/functions/payments.ts`
- Create: `src/routes/api/payments/webhook/doku.ts`
- Test: `tests/payments.test.ts`

**Interfaces:**
- Consumes: `db` (`@/server/db/index`), `orders`, `offers`, `payments`, `ledgerEntries`, `briefs`, `user` (`@/server/db/schema/index`), `getServerEnv` (`@/server/env`), `requireAuthenticatedUser` (`@/server/services/auth-guard`), `isDatabaseConfigured` (`@/server/services/landing`), `createDokuCheckoutInvoice`, `checkDokuOrderStatus`, `generateDokuInvoiceNumber`, `verifyDokuWebhook`, `DokuError` (`@/server/services/doku`), contracts (`@/lib/schema/payments`, `@/lib/schema/orders`).
- Produces:
  - `src/server/services/payments.ts`:
    - `PaymentError` (`UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `VALIDATION_ERROR`, `SERVICE_UNAVAILABLE`, `INTERNAL_ERROR`)
    - Pure DI logic:
      - `getOrderPaymentSummaryLogic(callerUser: SessionUser | null, orderId: string, options?: { reconcile?: boolean }, deps?: PaymentServiceDeps): Promise<OrderPaymentSummary | null>`
      - `createOrReuseOrderPaymentLogic(callerUser: SessionUser | null, orderId: string, deps?: PaymentServiceDeps): Promise<CreateOrderPaymentResult>`
      - `processDokuWebhookLogic(headers: Record<string, string | undefined>, rawBody: string, deps?: PaymentWebhookDeps): Promise<{ httpStatus: 200 | 400 | 404 | 503; body: Record<string, unknown> }>`
    - Live Drizzle wrappers: `getOrderPaymentSummary(headers, orderId, options)`, `createOrReuseOrderPayment(headers, orderId)`, `processDokuWebhookRequest(headers, rawBody)`
  - `src/server/functions/payments.ts` (client-safe wrappers dynamically importing `@/server/services/payments.ts`):
    - `getOrderPaymentSummaryFn` (GET, `.validator(reconcileOrderPaymentInputSchema.parse)`)
    - `createOrReuseOrderPaymentFn` (POST, `.validator(createOrderPaymentInputSchema.parse)`)
    - `reconcileOrderPaymentFn` (POST, `.validator(createOrderPaymentInputSchema.parse)` calling with `{ reconcile: true }`)
  - `src/routes/api/payments/webhook/doku.ts`:
    - `Route = createFileRoute('/api/payments/webhook/doku')` with `server.handlers.POST` reading `await request.text()` untouched and returning `Response.json(result.body, { status: result.httpStatus })`.

- [ ] **Step 1: Write failing tests in `tests/payments.test.ts` for escrow payment orchestration, idempotency, race/duplicate reuse, late/cancelled guards, ledger aggregation, webhook route raw body, and client-bundle isolation**

Test:
1. `getOrderPaymentSummaryLogic` & `createOrReuseOrderPaymentLogic` reject unauthenticated (`UNAUTHORIZED`), Designer or non-owner Client (`FORBIDDEN`), unknown order (`NOT_FOUND`/`null`), and lapsed 24h `awaiting_payment` orders (`CONFLICT` + marks `payment_expired` & payment `'expired'`).
2. `createOrReuseOrderPaymentLogic` always charges `activeOffer.price` (server-side), derives callback URL strictly from configured `BETTER_AUTH_URL`, sets `dueMinutes` matching remaining 24h deadline, reuses an active non-expired `'pending'` invoice without calling DOKU twice, and recovers cleanly if a concurrent request inserted a `'pending'` row first (unique conflict fallback).
3. `processDokuWebhookLogic` (plus `reconcile` path in `getOrderPaymentSummaryLogic` when `reconcile: true`):
   - Returns `400` on invalid DOKU signature / drift / malformed JSON.
   - Returns `200 { status: 'ignored_failed_channel' }` when Checkout sends `FAILED` without altering `payments`/`orders`.
   - Returns `404` when `invoiceNumber` does not exist in `payments`.
   - Returns `200 { status: 'already_processed' }` on duplicate `SUCCESS` delivery without writing a second `ledger_entries` row.
   - Rejects (`400`) when `Math.round(event.amount) !== payment.amount`.
   - Refuses to settle when `order.status` is already `'cancelled'` or `'payment_expired'` (recording `rawNotification` safely without transitioning to `consultation` or crediting escrow).
   - Atomically transitions `payments.status = 'paid'` (storing `paidAt`, `paymentMethod`, `rawNotification`), `orders.status = 'consultation'`, and inserts `'payment_received'` into `ledger_entries` so `computeDesignerLedgerSummary` reports exact *In Escrow* balance.
4. `src/routes/api/payments/webhook/doku.ts` reads `request.text()` directly without `request.json()` re-serialization, and `src/server/functions/payments.ts` contains zero static server/`doku`/`db` imports (`CLIENT_BUNDLE_CLEAN` assertion).

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/payments.test.ts`
Expected: FAIL because `src/server/services/payments.ts`, `src/server/functions/payments.ts`, and `src/routes/api/payments/webhook/doku.ts` do not exist yet.

- [ ] **Step 3: Implement `src/server/services/payments.ts`, `src/server/functions/payments.ts`, and `src/routes/api/payments/webhook/doku.ts`**

Implementation notes:
- Do NOT hold a PostgreSQL row lock across the outbound HTTP `fetch` to DOKU:
  1. First run a fast `db.transaction` (`orders FOR UPDATE` + check `payments`) to verify authorization, 24h deadline, accepted offer, and reuse any existing active `'pending'` invoice.
  2. Call `createDokuCheckoutInvoice` outside the DB transaction using `activeOffer.price`, `dueMinutes`, and `callbackUrl = "${validatedOrigin}/orders/${order.id}/payment?from=doku"`.
  3. Open a second short `db.transaction` (`orders FOR UPDATE`) to re-check status (`awaiting_payment`, not expired) and insert the new `payments` row (if partial unique index `payments_order_pending_uidx` catches a concurrent winner race `23505`, read & return the active `'pending'` row seamlessly).
- Extract a single shared helper `applyVerifiedPaymentSettlementInTx` used identically by both `processDokuWebhookLogic` and `reconcileOrderPaymentLogic` (`checkDokuOrderStatus` fallback) so webhook & Check Status never diverge!
- In `getOrderPaymentSummaryLogic({ reconcile: true })`: throttle Check Status DOKU API calls safely (only call `checkDokuOrderStatus` when an active `'pending'` payment exists, `payment.dokuSessionId || payment.invoiceNumber`, and `now - payment.updatedAt >= 5_000` or explicit `forceReconcile`, catching network errors softly so polling never crashes the UI).

- [ ] **Step 4: Run lint, typecheck, and Task 3 tests**

Run: `bun run lint && bun x tsc --noEmit && bun test tests/payments.test.ts`
Expected: PASS on all Task 3 service, webhook, idempotency, ledger, and route tests with 0 lint/TS errors.

- [ ] **Step 5: Commit Task 3**

```bash
git add src/server/services/payments.ts src/server/functions/payments.ts src/routes/api/payments/webhook/doku.ts tests/payments.test.ts
git commit -m "feat(payments): add escrow payment service, idempotent DOKU webhook, and ledger settlement"
```

---

### Task 4: `/orders/$orderId/payment` UI Components, Polling Workspace & Non-Nested Route

**Files:**
- Create: `src/components/orders/order-payment-view.tsx`
- Create: `src/components/orders/order-payment-skeleton.tsx`
- Create: `src/components/orders/order-payment-error-boundary.tsx`
- Create: `src/routes/orders.$orderId_.payment.tsx`
- Test: `tests/payments.test.ts`

**Interfaces:**
- Consumes: `AppShell` (`@/components/layout/app-shell`), `OrderStatusBadge` (`@/components/orders/order-status-badge`), `buttonVariants`, `Button`, `Card*`, `Alert*`, `Badge`, `Separator`, `Skeleton`, `Empty*` (`@/components/ui/*`), `formatBriefCurrency`, `ROOM_CATEGORY_LABELS` (`@/lib/schema/brief`), `formatCountdownLabel` (`@/lib/schema/orders`), `ORDER_PAYMENT_POLL_INTERVAL_MS`, `ORDER_PAYMENT_MAX_POLL_MS`, `type OrderPaymentSummary` (`@/lib/schema/payments`), `createOrReuseOrderPaymentFn`, `getOrderPaymentSummaryFn`, `reconcileOrderPaymentFn` (`@/server/functions/payments`).
- Produces:
  - `OrderPaymentView({ orderId, viewer, initialSummary, returnedFromDoku })` (`max-w-4xl`, Client billing breakdown, DOKU redirect trigger, bounded `useQuery` polling with manual Check Status fallback, escrow settlement confirmation CTA to `/orders/$orderId`, and clean expired/not-found states)
  - `OrderPaymentSkeleton` & `OrderPaymentErrorBoundary` (`"Coba Lagi"` retry)
  - `src/routes/orders.$orderId_.payment.tsx` (`createFileRoute('/orders/$orderId_/payment')` with `allowedRoles: ['client']`, `validateSearch` reading optional `from?: string`, `loader` calling `getOrderPaymentSummaryFn`, `pendingComponent: OrderPaymentSkeleton`, `errorComponent: OrderPaymentErrorBoundary`).

- [ ] **Step 1: Write failing tests in `tests/payments.test.ts` for `/orders/$orderId/payment` UI rendering, Base UI compliance, non-nested route match, skeleton & error boundaries**

Test:
1. `OrderPaymentView` renders inside `max-w-4xl` (`AppShell`) **without** `BottomNavigation`, displays offer total in Indonesian Rupiah (`tabular-nums`), deliverables, 24h payment countdown, and `Bayar via DOKU` CTA when `'awaiting_payment'`, confirmation + workspace link when `'consultation'`, expired notice when `'payment_expired'`, and clean Not Found empty state when summary is `null`.
2. `OrderPaymentSkeleton` and `OrderPaymentErrorBoundary` render inside `max-w-4xl` with `Skeleton` and `"Coba Lagi"` trigger without runtime errors.
3. `src/routes/orders.$orderId_.payment.tsx` enforces `allowedRoles: ['client']`, configures `pendingComponent` and `errorComponent`, and `getRouter().matchRoutes('/orders/ord-1/payment')` resolves `['__root__', '/orders/$orderId_/payment']` (verifying it is NOT swallowed by `src/routes/orders.$orderId.tsx`), while `/orders/ord-1` still resolves `['__root__', '/orders/$orderId']`.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/payments.test.ts`
Expected: FAIL because `order-payment-*` components and `orders.$orderId_.payment.tsx` do not exist yet.

- [ ] **Step 3: Implement `order-payment-view.tsx`, `order-payment-skeleton.tsx`, `order-payment-error-boundary.tsx`, and `src/routes/orders.$orderId_.payment.tsx`**

Implementation details:
- Strictly use `@base-ui/react` (`render` prop, e.g., `<Button render={<Link to="/orders/$orderId" params={{ orderId }} />}>...`) and follow `@shadcn/lint` rules cleanly (`bun run lint`).
- Zero emojis; use Lucide React icons (`ArrowLeftIcon`, `CreditCardIcon`, `ShieldCheckIcon`, `RefreshCwIcon`, `ClockIcon`, `CheckCircle2Icon`, `AlertCircleIcon`, `LoaderCircleIcon`).
- Use `@tanstack/react-query` `useQuery`:
  - `queryKey: ['order-payment', orderId]`
  - `initialData: initialSummary`
  - `queryFn`: when polling after DOKU redirect (`returnedFromDoku`), alternate cleanly or use `getOrderPaymentSummaryFn({ data: { orderId, reconcile: true } })` while server enforces check-status cooldown, stopping automatically once `summary?.orderStatus !== 'awaiting_payment'` or elapsed time `>= ORDER_PAYMENT_MAX_POLL_MS` (where UI shows *"Menunggu konfirmasi bank? Klik Periksa Status Pembayaran"* button calling `reconcileOrderPaymentFn`).
- When clicking `Bayar via DOKU`: call `createOrReuseOrderPaymentFn({ data: { orderId } })` and redirect browser to `result.paymentUrl` (`window.location.assign(result.paymentUrl)`). Also show `"Lanjutkan Pembayaran di DOKU"` immediately if an active `paymentUrl` already exists so users aren't stuck if they closed the tab mid-payment.
- Run `bun run generate-routes` (or `bun run build`) so `src/routeTree.gen.ts` regenerates `/orders/$orderId_/payment`.

- [ ] **Step 4: Run route generation, lint, typecheck, and Task 4 tests**

Run: `bun run build && bun run lint && bun x tsc --noEmit && bun test tests/payments.test.ts`
Expected: PASS on all UI, skeleton, error boundary, and non-nested route tree match tests with 0 lint/build/TS errors.

- [ ] **Step 5: Commit Task 4**

```bash
git add src/components/orders/order-payment-view.tsx src/components/orders/order-payment-skeleton.tsx src/components/orders/order-payment-error-boundary.tsx 'src/routes/orders.$orderId_.payment.tsx' src/routeTree.gen.ts tests/payments.test.ts
git commit -m "feat(payments): add /orders/$orderId/payment checkout summary and return-polling workspace"
```

---

### Task 5: Cross-Workspace Integration (`OrderTimeline` 24h Countdown, Hub/Detail Expiry Sync) & `TASK.md` Verification

**Files:**
- Modify: `src/components/orders/order-timeline.tsx:97-116`
- Modify: `TASK.md:92-99`
- Test: `tests/payments.test.ts`, `tests/orders.test.ts`

**Interfaces:**
- Consumes: `orderDetailDataSchema`, `formatCountdownLabel` (`@/lib/schema/orders`), `PAYMENT_VALIDITY_WINDOW_MS`, `getPaymentExpiryAt` (`@/lib/schema/orders`).
- Produces: Synchronized `24 jam` `awaiting_payment` countdown notice inside `/orders/$orderId` header (`OrderTimeline`) + marked `[x]` checklist in `TASK.md` Fase 7.

- [ ] **Step 1: Write failing test in `tests/payments.test.ts` checking `OrderTimeline` displays the `24 jam` payment deadline countdown during `awaiting_payment` and `/orders` ledger reflects `payment_received` escrow settlements**

Test:
1. Render `OrderTimeline` with `effectiveStatus: 'awaiting_payment'` and `paymentExpiresAt` -> shows Indonesian 24h payment deadline countdown text (`Batas waktu pembayaran (24 jam): ...`) and renders cleanly for both Client and Designer.
2. Integration assertion calling `getOrdersHubLogic` for Designer after a settled `payment_received` ledger entry returns `ledger.inEscrowBalance === payment.amount` and `ledger.availableBalance === 0`.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/payments.test.ts`
Expected: FAIL because `OrderTimeline` `resolveHeaderCountdown` does not display `'awaiting_payment'` countdown yet.

- [ ] **Step 3: Update `src/components/orders/order-timeline.tsx` countdown helper and mark Fase 7 checkboxes `[x]` in `TASK.md`**

Update `resolveHeaderCountdown` in `src/components/orders/order-timeline.tsx` to handle `data.effectiveStatus === 'awaiting_payment'` using `data.order.paymentExpiresAt ?? getPaymentExpiryAt(data.order.updatedAt)`. Update `TASK.md` lines 94–98 to `[x]` after all checks pass.

- [ ] **Step 4: Run complete quality gates & bundle leak check across entire repository**

Run:
```bash
bun run db:generate && bun run lint && bun x tsc --noEmit && bun test && bun run build
```
Also verify `.output/public` client chunks contain zero server-only symbols (`DOKU_SECRET_KEY`, `@neondatabase/serverless`, `node:crypto` HMAC signing logic).
Expected: All unit tests pass cleanly (0 fail), 0 ESLint errors, 0 TypeScript errors, `bun run db:generate` clean, Vite/Nitro build succeeds cleanly.

- [ ] **Step 5: Commit Task 5**

```bash
git add src/components/orders/order-timeline.tsx TASK.md tests/payments.test.ts
git commit -m "feat(payments): display 24h awaiting_payment countdown in workspace and complete Fase 7 checks"
```
