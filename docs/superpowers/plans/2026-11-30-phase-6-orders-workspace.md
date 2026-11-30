# Fase 6 — Pesanan Terpadu (`/orders`) & Workspace Detail Order (`/orders/$orderId`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the role-aware unified orders hub (`/orders` with ledger balance summary for Designers and status filters/unread badges for Clients) and the order detail workspace (`/orders/$orderId` with 13-status timeline, private R2-signed Brief Card, Designer offer/decline controls with 48h/24h expiry enforcement and superseding offers, Client accept/reject/cancel decisions, and an integrated order-scoped Chat panel placeholder).

**Architecture:** Isomorphic 13-state transition rules, 48h (`applied`) & 24h (`offered`) deadline calculators, duration countdown formatters, offer/decline Zod schemas, and ledger balance aggregators live in `src/lib/schema/orders.ts`. Pure DI query/mutation logic (lazy expiry enforcement, row-locked `db.transaction` offer superseding, strict participant/role authorization, append-only ledger `SUM`, unread count, and server-signed private R2 Brief GET URLs) lives in `src/server/services/orders.ts` behind dynamic-import `createServerFn` wrappers in `src/server/functions/orders.ts`. Modular shadcn Base UI components (`Select`, `Tabs`, `AlertDialog`, `Card`, `Badge`, `Button`) render inside `<AppShell maxWidth="focused">` (`max-w-4xl`), keeping smartphone `BottomNavigation` active on `/orders` and suppressing it on `/orders/$orderId`.

**Tech Stack:** TanStack Start (`@tanstack/react-start`), Drizzle ORM (`drizzle-orm` `db.transaction` + `.for('update')`), Zod v4, Base UI (`@base-ui/react`), Cloudflare R2 Presigned GET URLs (`generateR2PresignedGetUrl`), Lucide React, Bun Test.

**Spec:** [`TASK.md`](../../../TASK.md) (Fase 6), [`PRD.md`](../../../PRD.md) (Sections 4.5 `FR-10`–`FR-13`, 4.6 `FR-14`, 4.8 `FR-21`–`FR-22`, 5, 6, 11), [`DESIGN.md`](../../../DESIGN.md) (Sections 2.2–2.3, 3.1, 4, 5), [`AGENTS.md`](../../../AGENTS.md) (Rules 1, 2, 4, 5, 7, 8, 9, 10).

## Global Constraints

- **Base UI (`@base-ui/react`) Only — Zero `asChild` & Official shadcn Primitives:** Never write `asChild` (use `render` prop or `buttonVariants`). Use installed shadcn Base UI components (`Select`, `Tabs`, `AlertDialog`, `Dialog`, `Button`, `Card`, `Badge`) instead of raw `<select>`, `<input type="checkbox">`, or manual `<button>` tabs.
- **Server Isolation (`AGENTS.md` Rule 2):** `src/lib/schema/orders.ts`, components under `src/components/orders/`, and top-level `src/server/functions/orders.ts` must never import `db`, `getServerEnv`, `@/server/auth`, `@/server/services/r2`, or `drizzle-orm`; server functions dynamically `await import('@/server/services/orders.ts')` inside `.handler(...)`.
- **Container & Navigation Geometry (`FR-25`, `AGENTS.md` Rule 8):** Both `/orders` and `/orders/$orderId` use `<AppShell maxWidth="focused">` (`max-w-4xl`). `/orders` shows smartphone `BottomNavigation` (`< md`) while `/orders/$orderId` automatically omits it.
- **Unified Workspace & Zero Standalone `/chat` (`FR-14`, `FR-21`):** Chat lives exclusively as an integrated panel (`#order-chat`) inside `/orders/$orderId` (preparing cleanly for Fase 8 WebSocket + R2 uploads without adding a `/chat` route).
- **Append-Only Ledger Balances (`AGENTS.md` Rule 5):** Compute Designer *In Escrow* and *Available* balances strictly via SQL `SUM` over `ledger_entries` (`payment_received` − `escrow_release`, `escrow_release`), never mutating balance columns directly.
- **Lint & Visual Discipline:** Zero emojis anywhere; follow all 6 `@shadcn/lint` rules (`no-restyle`, `no-raw-colors`, `no-arbitrary-values`, `no-inline-styles`, `no-unknown-classes`, `require-static-classes`). Use `tabular-nums` for dimensions, countdowns, offer durations, and Rupiah amounts.
- **Quality Gates Before Every Claim:** `bun run build`, `bun run lint`, `bun test`, `bun x tsc --noEmit`, and client bundle isolation check.

## Review Focus

1. **Window expiry enforcement (`48h` `applied`, `24h` `offered`) & stale action rejection:** Reading or mutating an `'applied'` order older than 48 hours or an `'offered'` order whose active offer passed `expiresAt` (`24 hours`) must mark the order/offer `'expired'` and reject stale offer/decline/accept/reject actions cleanly (`CONFLICT`) without mutating subsequent state.
2. **Post-acceptance & post-payment lock + invalid state transitions:** `sendOfferLogic` must fail (`CONFLICT`) whenever status is `'awaiting_payment'`, `'consultation'`, `'in_progress'`, `'delivered'`, `'revision_requested'`, or terminal; `acceptOfferLogic` must fail when there is no active `'pending'` offer; invalid status jumps must be blocked by a pure transition matrix.
3. **Participant & role IDOR isolation:** Only `order.clientId` or `order.designerId` may read `/orders/$orderId` or sign its private Brief R2 GET URLs (`FORBIDDEN` / `null` for any other user); Client-only actions (`acceptOffer`, `rejectOffer`, `cancelOrder`) reject Designer callers, and Designer-only actions (`sendOffer`, `declineOrder`) reject Client callers.
4. **Superseding offer integrity & validation bounds:** Sending a revised offer while `'offered'` must mark all prior `'pending'` offers `'superseded'` and point `orders.activeOfferId` to the newly inserted `'pending'` offer; `price <= 0` or `> 2_147_483_647`, `durationDays < 1` or `> 365`, empty `deliverables`, and negative `maxRevisions` must fail with Indonesian messages.
5. **Ledger accuracy, graceful R2 unconfigured fallback & bundle isolation:** `computeDesignerLedgerSummary` must never produce negative `inEscrowBalance`, unconfigured R2 during local/dev loads must gracefully leave `signedPhotoUrls` empty without crashing `getOrderDetailLogic`, and client bundle inspection must report zero leaked server modules.

---

### Task 1: Isomorphic Order State Machine, Expiry Windows, Ledger & Offer Schemas

**Files:**
- Create: `src/lib/schema/orders.ts`
- Test: `tests/orders.test.ts`

**Interfaces:**
- Consumes: `ORDER_STATUSES`, `OFFER_STATUSES`, `orderStatusSchema`, `offerStatusSchema`, `roomCategorySchema`, `messageTypeSchema`, `ledgerEntryTypeSchema`, `type OrderStatus`, `type OfferStatus`, `type LedgerEntryType` from `@/lib/schema/domain`; `formatBriefCurrency`, `calculateFloorAreaM2` from `@/lib/schema/brief`.
- Produces (`src/lib/schema/orders.ts`):
  - Expiry constants: `APPLIED_RESPONSE_WINDOW_MS = 48 * 60 * 60 * 1000`, `OFFER_VALIDITY_WINDOW_MS = 24 * 60 * 60 * 1000`, `MAX_OFFER_PRICE_IDR = 2_147_483_647`, `MAX_OFFER_DURATION_DAYS = 365`, `MAX_OFFER_DELIVERABLES = 20`, `MAX_OFFER_REVISIONS = 50`
  - State machine & expiry helpers:
    - `ALLOWED_ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]>`
    - `canTransitionOrderStatus(from: OrderStatus, to: OrderStatus): boolean`
    - `isTerminalOrderStatus(status: OrderStatus): boolean`
    - `getAppliedExpiryAt(createdAt: Date | string): Date`
    - `resolveEffectiveOrderStatus(params: { status: OrderStatus; createdAt: Date | string; activeOfferExpiresAt: Date | string | null; now?: Date }): OrderStatus`
    - `formatOrderStatusLabel(status: OrderStatus): string`
    - `getOrderStatusBadgeVariant(status: OrderStatus): 'default' | 'secondary' | 'outline' | 'destructive'`
    - `formatCountdownLabel(targetDate: Date | string | null, now?: Date): string | null`
  - Ledger aggregator:
    - `designerLedgerSummarySchema`, `type DesignerLedgerSummary` (`inEscrowBalance`, `availableBalance`)
    - `computeDesignerLedgerSummary(entries: readonly { entryType: LedgerEntryType; amount: number }[]): DesignerLedgerSummary`
  - Action input schemas:
    - `orderIdParamSchema`, `ordersFilterTabSchema`, `type OrdersFilterTab`
    - `sendOfferInputSchema`, `type SendOfferInput` (`orderId`, `price`, `durationDays`, `deliverables`, `maxRevisions`)
    - `declineOrderInputSchema`, `type DeclineOrderInput` (`orderId`, `declineReason` nullable/optional max 500 chars)
    - `clientOfferDecisionSchema`, `type ClientOfferDecisionInput` (`orderId`, `offerId`)
  - Serializable Hub & Detail DTOs:
    - `orderHubItemSchema`, `type OrderHubItem`
    - `ordersHubDataSchema`, `type OrdersHubData`
    - `orderBriefCardSchema`, `type OrderBriefCard`
    - `orderOfferItemSchema`, `type OrderOfferItem`
    - `orderMessagePreviewSchema`, `type OrderMessagePreview`
    - `orderDetailDataSchema`, `type OrderDetailData` (`order`, `brief`, `offers`, `activeOffer`, `messagesPreview`, `unreadCount`, `appliedExpiresAt`, `effectiveStatus`, `role`)

- [ ] **Step 1: Write failing unit tests in `tests/orders.test.ts` for all 13 status transitions, 48h/24h expiry resolution, offer validation, countdowns, and ledger math**

Test:
1. `canTransitionOrderStatus` allows every PRD Section 5 transition (including `offered -> offered` supersede and `applied/offered/awaiting_payment -> cancelled`) and rejects invalid/post-payment jumps (`awaiting_payment -> offered`, `consultation -> cancelled`, `completed -> in_progress`).
2. `resolveEffectiveOrderStatus` transitions `'applied'` past 48h to `'expired'` and `'offered'` past `activeOfferExpiresAt` (`24h`) to `'expired'`, while leaving exact boundary `now <= expiresAt` valid and leaving paid statuses untouched.
3. `sendOfferInputSchema` enforces whole IDR `price` in `[1, 2_147_483_647]`, `durationDays` in `[1, 365]`, at least 1 non-empty deliverable (max 20, trimmed & deduplicated), and optional `maxRevisions` in `[0, 50]`.
4. `computeDesignerLedgerSummary` sums `'payment_received'` minus `'escrow_release'` for `inEscrowBalance` (clamped `>= 0`) and `'escrow_release'` for `availableBalance`; `formatCountdownLabel` formats remaining days/hours/minutes cleanly in Indonesian.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/orders.test.ts`
Expected: FAIL because `@/lib/schema/orders` does not exist yet.

- [ ] **Step 3: Implement `src/lib/schema/orders.ts`**

Create `src/lib/schema/orders.ts` cleanly with zero server imports, full 13-status labels/transition table, expiry evaluators, ledger aggregator, action Zod schemas, and Hub/Detail DTOs.

- [ ] **Step 4: Run lint, typecheck, and Task 1 tests**

Run: `bun run lint && bun x tsc --noEmit && bun test tests/orders.test.ts`
Expected: PASS on all tests with 0 lint/TS errors.

- [ ] **Step 5: Commit Task 1**

```bash
git add src/lib/schema/orders.ts tests/orders.test.ts
git commit -m "feat(orders): add isomorphic order state machine, expiry rules, ledger, and offer schemas"
```

---

### Task 2: Orders Service Queries, Lazy Expiry & Atomic Offer/Decision Mutations

**Files:**
- Create: `src/server/services/orders.ts`
- Create: `src/server/functions/orders.ts`
- Test: `tests/orders.test.ts`

**Interfaces:**
- Consumes: `requireAuthenticatedUser` (`@/server/services/auth-guard`), `isDatabaseConfigured` (`@/server/services/landing`), `generateR2PresignedGetUrl`, `isR2Configured` (`@/server/services/r2`), `isSafeObjectKey` (`@/lib/schema/media`), contracts & helpers (`@/lib/schema/orders`), `briefs`, `orders`, `offers`, `messages`, `ledgerEntries`, `designerProfiles`, `user` (`@/server/db/schema/index.ts`).
- Produces:
  - `src/server/services/orders.ts`:
    - `OrderError` (`UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `VALIDATION_ERROR`, `SERVICE_UNAVAILABLE`)
    - Pure DI query functions:
      - `getOrdersHubLogic(viewerUser, deps)`
      - `getOrderDetailLogic(viewerUser, orderId, deps)`
    - Pure DI mutation functions:
      - `sendOfferLogic(designerUser, input, deps)`
      - `declineOrderLogic(designerUser, input, deps)`
      - `acceptOfferLogic(clientUser, input, deps)`
      - `rejectOfferLogic(clientUser, input, deps)`
      - `cancelOrderLogic(clientUser, input, deps)`
    - Live Drizzle DB wrappers (`getOrdersHub`, `getOrderDetail`, `sendOffer`, `declineOrder`, `acceptOffer`, `rejectOffer`, `cancelOrder`) using `db.transaction` + `.for('update')` row locking and lazy expiry updates.
  - `src/server/functions/orders.ts`: `getOrdersHubFn`, `getOrderDetailFn`, `sendOfferFn`, `declineOrderFn`, `acceptOfferFn`, `rejectOfferFn`, `cancelOrderFn`.

- [ ] **Step 1: Add failing unit tests to `tests/orders.test.ts` for Hub aggregation, Detail IDOR/R2 signing, lazy expiry races, offer superseding, and bundle isolation**

Append `describe('Task 2: Orders Services, Expiry Enforcement & Atomic Mutations', ...)` testing:
1. `getOrdersHubLogic` computes accurate status counts and unread message counts for Client & Designer, includes SQL-derived ledger summary (`inEscrowBalance`, `availableBalance`) strictly for Designers, and applies lazy expiry cleanly.
2. `getOrderDetailLogic` enforces participant membership (`FORBIDDEN` when caller is neither `clientId` nor `designerId`), derives `appliedExpiresAt`, signs private Brief R2 photo & sketch keys when R2 is configured, and gracefully leaves URLs `null`/empty when R2 is unconfigured (never throwing 500).
3. `sendOfferLogic` enforces Designer role & ownership, marks prior `'pending'` offers `'superseded'`, inserts a new `'pending'` offer with `expiresAt = now + 24h`, updates `orders.status = 'offered'` + `activeOfferId`, and rejects expired `'applied'` (>48h) or locked (`'awaiting_payment'`, `'consultation'`, `'in_progress'`, `'completed'`) orders with `CONFLICT`.
4. `declineOrderLogic`, `acceptOfferLogic`, `rejectOfferLogic`, and `cancelOrderLogic` enforce exact role & status rules, check `activeOffer.id === input.offerId` + `24h` offer expiry (`CONFLICT` + lazy `'expired'` write when stale), and handle pre-payment Client cancellation across `'applied'`, `'offered'`, and `'awaiting_payment'`.
5. Client bundle isolation test asserting zero server-only imports at top level of `src/server/functions/orders.ts` and exporting all 7 `*Fn` wrappers.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/orders.test.ts`
Expected: FAIL because `@/server/services/orders` and `@/server/functions/orders` do not exist yet.

- [ ] **Step 3: Implement `src/server/services/orders.ts` and `src/server/functions/orders.ts`**

- Inside `src/server/services/orders.ts`:
  - Sync expired `'applied'` (>48h) and `'offered'` (> `offer.expiresAt`) rows cleanly on read and inside row-locked `.for('update')` transactions on write before evaluating `canTransitionOrderStatus`.
  - Keep `orders` hub sorted by `desc(orders.updatedAt)`, attaching counterparty name/avatar, designer profile ID (`designerProfiles.id` looked up by `orders.designerId = designerProfiles.userId` so Client cards can link cleanly if desired), room category, active/latest offer price, deadline, and unread count (`senderId != viewerUser.id AND readAt IS NULL`).
  - Sign `brief.roomPhotos` and optional `brief.sketchUrl` safely via `generateR2PresignedGetUrl` inside `Promise.all` only when `isR2Configured(getServerEnv())` is true (filtering `isSafeObjectKey` and wrapping signing errors safely so partial/dev R2 unavailability never breaks page load).
- Inside `src/server/functions/orders.ts`:
  - Dynamic `await import('@/server/services/orders.ts')` inside every `.handler(...)` mapping `AuthError` and `OrderError` messages cleanly.

- [ ] **Step 4: Run lint, typecheck, and Task 2 tests**

Run: `bun run lint && bun x tsc --noEmit && bun test tests/orders.test.ts`
Expected: PASS on all tests with 0 lint/TS errors.

- [ ] **Step 5: Commit Task 2**

```bash
git add src/server/services/orders.ts src/server/functions/orders.ts tests/orders.test.ts
git commit -m "feat(orders): add orders hub/detail services, expiry guards, and offer state transitions"
```

---

### Task 3: Unified Orders Hub (`/orders`) UI & Route

**Files:**
- Create: `src/components/orders/order-status-badge.tsx`
- Create: `src/components/orders/orders-hub-view.tsx`
- Create: `src/components/orders/orders-skeleton.tsx`
- Create: `src/components/orders/orders-error-boundary.tsx`
- Create: `src/routes/orders.tsx`
- Test: `tests/orders.test.ts`

**Interfaces:**
- Consumes: `AppShell` (`maxWidth="focused"`), `requireAuthBeforeLoad` (`@/lib/auth-guards`), `getOrdersHubFn` (`@/server/functions/orders`), DTOs & helpers (`@/lib/schema/orders`), `formatBriefCurrency` (`@/lib/schema/brief`), `getRoomCategoryLabel` (`@/lib/schema/profile`), shadcn `Tabs`, `TabsList`, `TabsTrigger`, `Card`, `Badge`, `Button`, `Empty`, `Skeleton`, `Alert`.
- Produces: `OrderStatusBadge`, `OrdersHubView`, `OrdersSkeleton`, `OrdersErrorBoundary`, and `/orders` route (`src/routes/orders.tsx`).

- [ ] **Step 1: Add failing SSR UI & route tests to `tests/orders.test.ts`**

Append `describe('Task 3: /orders Unified Hub UI & Route', ...)` asserting via `renderToStaticMarkup`:
1. `OrdersHubView` for `'client'` renders inside `max-w-4xl` `AppShell` WITH smartphone `BottomNavigation` (`Beranda`, `Cari`, `Pesanan`, `Profil`), Client `<Tabs>` filter tabs, status counts, order card with designer name, room category (`Kamar Tidur`), status badge, quoted price or `"Menunggu penawaran desainer"`, unread badge (`2 pesan baru`), and link to `/orders/${order.id}`.
2. `OrdersHubView` for `'designer'` renders inside `max-w-4xl` `AppShell` WITH Designer `BottomNavigation` (without `Cari`), ledger summary card (*Dana di Escrow* & *Saldo Tersedia* in `tabular-nums`), Designer `<Tabs>` (*Semua*, *Brief Masuk*, *Penawaran*, *Berjalan*, *Selesai*), duration countdown on `in_progress` order, and link to `/orders/${order.id}`.
3. Empty state (`"Belum ada pesanan"`) renders Client CTA linking to `/explore` (`Cari Desainer`) and Designer CTA linking to `/profile`.
4. `OrdersSkeleton`, `OrdersErrorBoundary`, and `src/routes/orders.tsx` (`requireAuthBeforeLoad`, `getOrdersHubFn`, `pendingComponent`, `errorComponent`) follow all layout & resilience rules with zero emojis.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/orders.test.ts`
Expected: FAIL because `src/components/orders/*` and `src/routes/orders.tsx` do not exist yet.

- [ ] **Step 3: Implement `order-status-badge.tsx`, `orders-hub-view.tsx`, `orders-skeleton.tsx`, `orders-error-boundary.tsx`, and `src/routes/orders.tsx`**

Implement clean shadcn Base UI components (`Tabs`, `Card`, `Badge`, `Empty`) with `tabular-nums` currency/counters, Role-tailored tab filtering, Designer ledger balance summary, and resilient `/orders` route.

- [ ] **Step 4: Run lint, typecheck, and Task 3 tests**

Run: `bun run lint && bun x tsc --noEmit && bun test tests/orders.test.ts`
Expected: PASS on all tests with 0 lint/TS errors.

- [ ] **Step 5: Commit Task 3**

```bash
git add src/components/orders/order-status-badge.tsx src/components/orders/orders-hub-view.tsx src/components/orders/orders-skeleton.tsx src/components/orders/orders-error-boundary.tsx src/routes/orders.tsx tests/orders.test.ts
git commit -m "feat(orders): implement unified /orders hub for clients and designers"
```

---

### Task 4: Order Detail Workspace Components (`/orders/$orderId` UI)

**Files:**
- Install (CLI): `src/components/ui/alert-dialog.tsx` (`bunx shadcn@latest add alert-dialog --yes`, fixing lint imports cleanly if needed)
- Create: `src/components/orders/order-timeline.tsx`
- Create: `src/components/orders/order-brief-card.tsx`
- Create: `src/components/orders/order-offer-panel.tsx`
- Create: `src/components/orders/order-chat-panel.tsx`
- Create: `src/components/orders/order-detail-view.tsx`
- Create: `src/components/orders/order-detail-skeleton.tsx`
- Create: `src/components/orders/order-detail-error-boundary.tsx`
- Test: `tests/orders.test.ts`

**Interfaces:**
- Consumes: `AppShell` (`maxWidth="focused"`), `OrderStatusBadge` (`@/components/orders/order-status-badge`), `OrderDetailData`, `sendOfferInputSchema`, countdown & currency helpers (`@/lib/schema/orders`, `@/lib/schema/brief`), `sendOfferFn`, `declineOrderFn`, `acceptOfferFn`, `rejectOfferFn`, `cancelOrderFn` (`@/server/functions/orders`), shadcn `AlertDialog`, `Dialog`, `Card`, `Badge`, `Button`, `Input`, `Textarea`, `Label`.
- Produces: `OrderTimeline`, `OrderBriefCard`, `OrderOfferPanel`, `OrderChatPanel`, `OrderDetailView`, `OrderDetailSkeleton`, `OrderDetailErrorBoundary`.

- [ ] **Step 1: Add failing SSR UI tests to `tests/orders.test.ts` for timeline, Brief Card, Designer offer/decline, Client decisions, price lock, and integrated Chat panel**

Append `describe('Task 4: /orders/$orderId Workspace Components', ...)` verifying:
1. `OrderDetailView` mounts inside `max-w-4xl` WITHOUT `BottomNavigation`, renders 13-status timeline header + `"Chat Pesanan"` shortcut/panel (`#order-chat`, never linking to a `/chat` route), `OrderBriefCard` showing room dimensions, area, signed photo `<img>` gallery (`16/10`, zero overlays), sketch download link, notes, and inspirations.
2. Designer on `'applied'` or `'offered'` renders *Kirim Penawaran* form (price IDR, duration days, deliverables list, optional max revisions; clearly indicating supersede note when `'offered'`) + *Tolak Brief* button; Designer on `'awaiting_payment'`/`'consultation'`/`'in_progress'` hides editable offer form and shows *"Harga & lingkup terkunci"* banner.
3. Client on `'offered'` with valid pending offer renders *Terima & Bayar*, *Tolak Penawaran*, and *Batalkan Pesanan* buttons cleanly; Client on `'applied'`/`'awaiting_payment'` renders *Batalkan Pesanan* (and payment CTA `/orders/${order.id}/payment` when `'awaiting_payment'`).
4. `OrderDetailView` when `data === null` renders `"Pesanan tidak ditemukan"` `<Empty>`, and `OrderDetailSkeleton` / `OrderDetailErrorBoundary` render inside `max-w-4xl` cleanly with zero emojis.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/orders.test.ts`
Expected: FAIL because `order-timeline.tsx`, `order-brief-card.tsx`, `order-offer-panel.tsx`, `order-chat-panel.tsx`, `order-detail-view.tsx`, etc. do not exist yet.

- [ ] **Step 3: Install `alert-dialog` and implement the modular order detail workspace components**

- Run `bunx shadcn@latest add alert-dialog --yes` (and check ESLint on generated `src/components/ui/alert-dialog.tsx`).
- Build clean, small single-responsibility components:
  - `order-timeline.tsx`: Renders 7-stage visual progress bar for happy path + highlighted terminal/current status banner for all 13 statuses (`declined` reason, `expired`, `rejected`, `cancelled`, `payment_expired`) + deadline countdown.
  - `order-brief-card.tsx`: Renders spatial Brief Card using signed Presigned GET URLs (`photoUrls` in `16/10` `<AspectRatio>` cards with zero overlays, optional `sketchSignedUrl` link, fallback empty state if signed URL unavailable locally).
  - `order-offer-panel.tsx`: Handles Designer *Kirim Penawaran* (dynamic deliverables add/remove rows, integer IDR price, duration, optional max revisions), Designer *Tolak Brief* dialog (`declineReason`), offer history stack (`superseded`/`declined`/`accepted`/`expired` badges), Client *Terima & Bayar* (`acceptOfferFn` + refresh/link `/orders/${orderId}/payment`), Client *Tolak Penawaran* (`rejectOfferFn` via `AlertDialog`), Client *Batalkan Pesanan* (`cancelOrderFn` via `AlertDialog`), and scope/price lock indicator post-acceptance.
  - `order-chat-panel.tsx`: Integrated `#order-chat` collapsible/bordered section inside `/orders/$orderId` displaying unread indicator + recent persisted messages (`messagesPreview`) and clean Fase 8 readiness note.
  - `order-detail-view.tsx`, `order-detail-skeleton.tsx`, `order-detail-error-boundary.tsx`: Orchestrates `router.invalidate()` on mutations inside `<AppShell maxWidth="focused">`.

- [ ] **Step 4: Run lint, typecheck, and Task 4 tests**

Run: `bun run lint && bun x tsc --noEmit && bun test tests/orders.test.ts`
Expected: PASS on all tests with 0 lint/TS errors.

- [ ] **Step 5: Commit Task 4**

```bash
git add src/components/ui/alert-dialog.tsx src/components/orders/ tests/orders.test.ts
git commit -m "feat(orders): build /orders/$orderId workspace components for brief, offers, timeline, and integrated chat"
```

---

### Task 5: `/orders/$orderId` Route, Full Verification Gates & `TASK.md` Update

**Files:**
- Create: `src/routes/orders.$orderId.tsx`
- Modify: `TASK.md:77-90`
- Test: `tests/orders.test.ts`

**Interfaces:**
- Consumes: `requireAuthBeforeLoad` (`@/lib/auth-guards`), `getOrderDetailFn` (`@/server/functions/orders`), `OrderDetailView`, `OrderDetailSkeleton`, `OrderDetailErrorBoundary` (`@/components/orders/*`).
- Produces: Protected route `src/routes/orders.$orderId.tsx` (`/orders/$orderId`) enforcing authentication/onboarding before loading participant-scoped order details.

- [ ] **Step 1: Add failing route integration test to `tests/orders.test.ts`**

Append `describe('Task 5: /orders/$orderId Route Integration', ...)` asserting:
1. `src/routes/orders.$orderId.tsx` defines `createFileRoute('/orders/$orderId')`, enforces `requireAuthBeforeLoad`, calls `getOrderDetailFn({ data: { orderId: params.orderId } })`, and declares `pendingComponent: OrderDetailSkeleton` and `errorComponent: OrderDetailErrorBoundary`.

- [ ] **Step 2: Run test to verify it fails**

Run: `bun test tests/orders.test.ts`
Expected: FAIL because `src/routes/orders.$orderId.tsx` does not exist yet.

- [ ] **Step 3: Implement `src/routes/orders.$orderId.tsx`**

Implement `Route` with `beforeLoad: async ({ location }) => requireAuthBeforeLoad({ location })`, `loader`, `pendingComponent: OrderDetailSkeleton`, `errorComponent: OrderDetailErrorBoundary`, and dynamic page title.

- [ ] **Step 4: Run full Phase 6 quality gates and update `TASK.md`**

Run:
```bash
bun run build && bun run lint && bun test && bun x tsc --noEmit && (rg -l 'getServerEnv|neondatabase|seedDatabase|auth-guard|r2\.ts|services/orders|services/brief|services/explore' .output/public/assets/ || echo "CLIENT_BUNDLE_CLEAN")
```
Expected: Vite build regenerates `src/routeTree.gen.ts` with `'/orders'` and `'/orders/$orderId'`, `eslint` passes 0 errors, ALL test suites pass cleanly, `tsc --noEmit` passes 0 errors, and client bundle outputs `CLIENT_BUNDLE_CLEAN`.

Update [`TASK.md`](../../../TASK.md) Fase 6 checkboxes (`[x]`) ONLY after verifying all checks pass cleanly.

- [ ] **Step 5: Commit Task 5**

```bash
git add 'src/routes/orders.$orderId.tsx' tests/orders.test.ts TASK.md
git commit -m "feat(orders): wire /orders/\$orderId route and verify full order lifecycle"
```
