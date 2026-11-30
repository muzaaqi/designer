# Phase 9 — Pengiriman Hasil, Revisi, Approval & Ulasan Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline execution) or superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver end-to-end post-escrow order fulfillment inside `/orders/$orderId` — enabling Designers to start work with dynamic `deadlineAt` calculation and upload versioned design previews (`v1`, `v2`, `Final`) + full-resolution deliverables to R2, enabling Clients to request bounded revisions (persisted and broadcast into order chat as `revision_note`), atomically approving the final design (`completed` + idempotent `escrow_release` ledger entry + unlocking final file downloads), and submitting a verified 1–5 star Client review reflected across designer profile and explore directories.

**Architecture:** Domain logic is cleanly partitioned by layer:
1. Isomorphic Zod validation contracts, R2 delivery object-key prefix/MIME guards, version/deadline/quota helpers, and browser WebP-vs-untouched R2 upload utilities (`src/lib/schema/deliveries.ts`, `src/lib/media/delivery-upload.ts`), with backward-compatible optional `deliveries` and `review` fields added to `orderDetailDataSchema` (`src/lib/schema/orders.ts`).
2. Transactional PostgreSQL (`SELECT ... FOR UPDATE`) domain services (`src/server/services/deliveries.ts`) covering `startOrderWorkLogic`, `submitDeliveryVersionLogic`, `requestOrderRevisionLogic` (with post-commit `orderChatRoomHub.broadcastToOrder` for `revision_note`), `approveOrderDesignLogic` (atomic status transition + `isFinalApproved` + append-only `escrow_release`), and `submitOrderReviewLogic` (1–5 star single-review enforcement), plus signed hydration inside `getOrderDetailLogic` (`src/server/services/orders.ts`) strictly locking `signedFinalUrls` before `completed` for Clients.
3. Client-bundle isolated TanStack Start server functions in a dedicated `src/server/functions/deliveries.ts` module (leaving `src/server/functions/orders.ts` exports untouched so `tests/orders.test.ts` import/export assertions stay green) and focused workspace UI panels (`OrderDeliveriesPanel`, `OrderReviewPanel`) inside `<OrderDetailView />`.

**Tech Stack:** TanStack Start + React 19, Drizzle ORM (`@neondatabase/serverless`), `@base-ui/react` UI primitives, Lucide React icons, Cloudflare R2 Presigned PUT/GET URLs (`@aws-sdk/s3-request-presigner`), Nitro WebSockets (`orderChatRoomHub`), Zod v4, Bun Test (`bun test`), ESLint (`@shadcn/lint`).

**Spec:**
- `TASK.md` Fase 9 (lines 112–120): Mulai Kerjakan (`consultation -> in_progress`, set `deadline_at`), Unggah Versi Desain (`v1`, `v2`, `Final`), Revisi Terintegrasi (`revision_requested`, increment `revisions_used`, `revision_note` chat message, limit feedback), Approval & Release Escrow (`completed`, `is_final_approved = true`, `escrow_release` ledger, unlock full-res R2 downloads), Ulasan & Rating (1–5 stars + comment on `completed`, auto-reflected on designer profile & explore directory), plus Unit Tests.
- `PRD.md` `FR-15`, `FR-16`, `FR-17`, `FR-18`, `FR-18b`, Section 5 (Lifecycle State Machine), Section 6 (Escrow & Ledger Invariants), Section 8 (R2 Private Assets).

---

## Global Constraints

1. **Base UI Only (`AGENTS.md` Rule 1):** Use the `render` prop on `@base-ui/react` primitives (`Button`, `DialogTrigger`, `AlertDialogTrigger`, `TooltipTrigger`). Never pass `asChild`.
2. **`@shadcn/lint` 6 Rules (`bun run lint`):**
   - `no-restyle`: Never override shadcn UI primitive layout/typography/colors via `className` on `<Card>`, `<Button>`, `<Badge>`, `<Alert>`, `<Input>`, `<Textarea>`, `<Checkbox>`. Style wrapper `<div>`/`<section>` elements or native `<button>`/`<a>` elements instead.
   - `no-raw-colors`, `no-arbitrary-values`, `no-inline-styles`, `no-unknown-classes`, `require-static-classes`: Use semantic design tokens only (`bg-card`, `bg-muted/30`, `text-foreground`, `text-muted-foreground`, `text-warning`, `fill-warning`, `text-success`, `text-destructive`, `border-border`, `bg-primary/10`) with static Tailwind class names.
3. **Universal Zero Emoji Policy (`AGENTS.md` Rule 9):** Never place Unicode emojis in UI components, constants, server messages, or tests. Use Lucide React icons (`*Icon`) exclusively.
4. **Preserve `src/server/functions/orders.ts` Export Surface:** `tests/orders.test.ts` asserts exact `Object.keys(await import('@/server/functions/orders')).sort()` equality. All new Fase 9 server functions MUST live in `src/server/functions/deliveries.ts` using dynamic `await import(...)` inside `.handler()` and error helpers so client bundles remain isolated from `@/server/db`, `@/server/env`, `@/server/auth`, and `drizzle-orm`.
5. **Append-Only Ledger & Single-Transaction Approval (`AGENTS.md` Rule 5):** Balance rows do not exist; balances come from SQL `SUM` over `ledger_entries`. Never `UPDATE` ledger rows. `approveOrderDesignLogic` must lock the order row (`FOR UPDATE`), transition `delivered -> completed`, mark `deliveries.isFinalApproved = true`, and insert `'escrow_release'` in one atomic `db.transaction` guarded by `ledger_entries_order_type_uidx`.
6. **Backward-Compatible `OrderDetailData` Extension:** Add `deliveries` and `review` on `orderDetailDataSchema` as optional schema fields (`.optional()` / `.nullable().optional()`) while live `getOrderDetailLogic` always populates `deliveries: [...]` and `review: ... | null`. Existing plain-object test fixtures in `tests/orders.test.ts` and `tests/chat.test.ts` remain 100% valid under `tsc --noEmit`.
7. **Focused Route Layout (`AGENTS.md` Rule 8):** `/orders/$orderId` renders inside `<AppShell maxWidth="focused">` (`max-w-4xl`), without `BottomNavigation`, and with chat strictly scoped inside `/orders/$orderId` (no `/chat` route).
8. **Clean Git Discipline (`AGENTS.md` Rule 10):** Keep all commits scoped as `type(scope): description` without AI attribution trailers (`Co-Authored-By`).

---

## Review Focus

1. **Premature Final Deliverable Leak (`FR-18` — Tasks 1, 3, 4):** Clients must never receive Presigned GET URLs for `delivery_final` assets before `order.status === 'completed'`. Even though `finalFileKeys` metadata renders as locked filenames/counts in UI during `delivered`/`revision_requested`, `getOrderDetailLogic` MUST force `signedFinalUrls: []` for Client until `effectiveStatus === 'completed'`, `getPrivateAssetUrlLogic` rejects premature Client reads with `403 FORBIDDEN`, and `OrderDeliveriesPanel` replaces download links with a locked escrow notice until `completed`.
2. **Double-Approval / Duplicate `escrow_release` Ledger Race (Task 3):** Concurrent clicks or retried requests to `approveOrderDesignFn` must never release escrow twice or complete an un-funded order. `approveOrderDesignLogic` uses `FOR UPDATE` row locking inside `db.transaction`, verifies `effectiveStatus === 'delivered'` and backing `payment_received` ledger presence (`amount === activeOffer.price > 0`), writes `escrow_release` with `onConflictDoNothing({ target: [ledgerEntries.orderId, ledgerEntries.entryType] })`, and rejects any second/concurrent call with `409 CONFLICT`.
3. **Spoofed Cross-Order or Malicious R2 Keys in Delivery Payload (Tasks 1, 2):** A designer must not attach another order's R2 key, a `..` traversal path, or non-WebP/executable keys when calling `submitDeliveryVersionFn`. `validateOrderScopedDeliveryKey` enforces `isSafeObjectKey(key)`, strict prefix `orders/${orderId}/delivery_preview/${designerId}/` (requiring `.webp` extension for previews) and `orders/${orderId}/delivery_final/${designerId}/`, rejecting violations with `403 FORBIDDEN`.
4. **Revision Limit Enforcement vs Guaranteed Approval Override (`FR-17` — Tasks 2, 3, 4):** When `activeOffer.maxRevisions !== null` and `order.revisionsUsed >= activeOffer.maxRevisions`, `requestOrderRevisionLogic` MUST reject with `409 CONFLICT` and `OrderDeliveriesPanel` MUST disable `"Minta Revisi"` while guiding the client to discuss via Chat or approve the design — AND **"Setujui Desain"** MUST remain enabled (`approveOrderDesignLogic` never checks revision count) so completed orders can always settle cleanly. Furthermore, `revision_note` WebSocket broadcasts MUST execute post-commit so failed transactions never broadcast phantom revision notes.
5. **Review Eligibility, Uniqueness & Directory Propagation (`FR-18b` — Tasks 3, 4, 5):** Only the order's `clientId` on `effectiveStatus === 'completed'` may submit a single integer `1..5` rating (+ optional comment), enforced both before insert and via `reviews_order_uidx` (`409 CONFLICT` on duplicates). Verification must explicitly prove `getPublicDesignerProfileLogic` and `getExploreDesignersLogic` reflect submitted completed-order reviews cleanly.

---

## File Structure / Map

| Role | Path | Purpose |
| :--- | :--- | :--- |
| **Create** | `src/lib/schema/deliveries.ts` | Zod schemas, types, `validateOrderScopedDeliveryKey`, `extractDeliveryFileName`, `computeOrderDeadline`, `resolveRevisionQuotaState`, `resolveNextVersionMeta` |
| **Modify** | `src/lib/schema/orders.ts` | Extend `orderDetailDataSchema` with optional `deliveries` and `review` fields |
| **Create** | `src/lib/media/delivery-upload.ts` | Browser R2 direct upload helpers (`uploadDeliveryPreviewImage` -> WebP compressed; `uploadDeliveryFinalFile` -> untouched) |
| **Create** | `src/server/services/deliveries.ts` | Pure business logic + Drizzle transactions for Start Work, Submit Delivery, Request Revision (+ WS `revision_note` broadcast), Approve Design (`escrow_release`), Submit Review |
| **Modify** | `src/server/services/orders.ts` | Query `deliveries` & `reviews` inside `getOrderDetailSnapshot`, enforce `FR-18` `signedFinalUrls` lock for Client before `completed`, hydrate into `OrderDetailData` |
| **Create** | `src/server/functions/deliveries.ts` | Isolated `createServerFn` endpoints (`startOrderWorkFn`, `submitDeliveryVersionFn`, `requestOrderRevisionFn`, `approveOrderDesignFn`, `submitOrderReviewFn`) |
| **Modify** | `src/components/chat/use-order-chat.ts` | Optional `onRevisionNoteReceived` callback fired when incoming WS `revision_note` arrives so counterparty UI syncs cleanly |
| **Modify** | `src/components/orders/order-chat-panel.tsx` | Thread optional `onRevisionNoteReceived` prop into `useOrderChat` |
| **Create** | `src/components/orders/order-deliveries-panel.tsx` | Workspace panel covering `"Mulai Kerjakan"`, multi-file R2 preview/final upload composer, `v1`/`v2`/`Final` version showcase + preview lightbox, locked/unlocked final downloads, revision quota + modal, and approval confirmation |
| **Create** | `src/components/orders/order-review-panel.tsx` | Completed-order verified review card + interactive 1–5 star rating form |
| **Modify** | `src/components/orders/order-offer-panel.tsx` | Clear `consultation` status guidance pointing to `"Mulai Kerjakan"` on the deliverables workspace panel (keeping existing test copy intact) |
| **Modify** | `src/components/orders/order-detail-view.tsx` | Mount `<OrderDeliveriesPanel />` and `<OrderReviewPanel />`, handle `router.invalidate()` + `['order-chat', orderId]` query invalidation + WS `revision_note` sync |
| **Modify** | `TASK.md` | Check off Fase 9 items and section header `[x]` upon verification |
| **Create** | `tests/deliveries.test.ts` | Comprehensive unit, integration-seam, SSR render, and security/isolation test suite |

---

## Task 1: Isomorphic Delivery & Review Contracts, R2 Key Guards & Browser Upload Pipeline

### Files
- **Create:** `src/lib/schema/deliveries.ts`
- **Modify:** `src/lib/schema/orders.ts`
- **Create:** `src/lib/media/delivery-upload.ts`
- **Test:** `tests/deliveries.test.ts`

### Interfaces
- **Consumes:**
  - `src/lib/schema/domain.ts`: `reviewInputSchema`, `ReviewInput`
  - `src/lib/schema/media.ts`: `MEDIA_ALLOWED_IMAGE_MIMES`, `MEDIA_ALLOWED_DOC_MIMES`, `MAX_IMAGE_UPLOAD_BYTES`, `MAX_DOC_UPLOAD_BYTES`, `isSafeObjectKey`, `UploadUrlResult`
  - `src/lib/media/image-compress.ts`: `compressImageToWebp`, `uploadFileToPresignedPutUrl`, `CompressedWebpResult`
  - `src/server/functions/media.ts`: `requestUploadUrlFn`
- **Produces:**
  - `src/lib/schema/deliveries.ts`: schemas & helpers (`startOrderWorkInputSchema`, `submitDeliveryVersionInputSchema`, `requestOrderRevisionInputSchema`, `approveOrderDesignInputSchema`, `submitOrderReviewInputSchema`, `orderDeliveryItemSchema`, `orderReviewItemSchema`, `validateOrderScopedDeliveryKey`, `extractDeliveryFileName`, `computeOrderDeadline`, `resolveRevisionQuotaState`, `resolveNextVersionMeta`, plus TS inferred types)
  - `src/lib/schema/orders.ts`: optional `deliveries` and `review` fields on `orderDetailDataSchema` (`OrderDetailData`)
  - `src/lib/media/delivery-upload.ts`: `StagedDeliveryPreview`, `StagedDeliveryFinalFile`, `DeliveryUploadDeps`, `uploadDeliveryPreviewImage`, `uploadDeliveryFinalFile`

### Implementation Steps

- [ ] **Step 1 (RED): Create `tests/deliveries.test.ts` with failing Task 1 tests**
  Create `tests/deliveries.test.ts` covering:
  1. `startOrderWorkInputSchema`, `submitDeliveryVersionInputSchema`, `requestOrderRevisionInputSchema` (rejecting empty/short notes `< 5` chars and oversized notes `> 2000` chars), `approveOrderDesignInputSchema`, and `submitOrderReviewInputSchema` (enforcing integer `1..5`, optional comment).
  2. `validateOrderScopedDeliveryKey`:
     - Accepts `orders/ord-1/delivery_preview/des-1/uuid-render.webp` for `(orderId: 'ord-1', designerId: 'des-1', subPurpose: 'delivery_preview')`.
     - Rejects `.jpg`/`.png` extensions or missing `.webp` on `delivery_preview`, rejects `../traversal`, and marks cross-order keys (`orders/ord-2/delivery_final/des-1/file.zip`) or cross-designer keys (`orders/ord-1/delivery_final/des-2/file.zip`) with `valid: false, isSecurityViolation: true`.
     - Accepts `.pdf`, `.zip`, `.webp`, `.png`, `.jpg` inside `orders/ord-1/delivery_final/des-1/` and rejects `.svg` / `.exe`.
  3. `extractDeliveryFileName`: transforms `orders/ord-1/delivery_final/des-1/123e4567-denah-final.pdf` into `'denah-final.pdf'` (stripping leading hex UUID prefix when present cleanly).
  4. `computeOrderDeadline`: verifies `startedAt + durationDays * 86_400_000` exact millisecond math.
  5. `resolveRevisionQuotaState`: tests unlimited (`maxRevisions: null` -> `isExhausted: false`, `remaining: null`), partial (`used: 1, max: 3` -> `remaining: 2, isExhausted: false`), and exhausted (`used: 2, max: 2` -> `remaining: 0, isExhausted: true`).
  6. `resolveNextVersionMeta`: tests `[] -> { versionNumber: 1, versionLabel: 'v1' }`, `[{ versionNumber: 1 }] -> { versionNumber: 2, versionLabel: 'v2' }`, and `markAsFinal: true` -> `{ versionNumber: 3, versionLabel: 'Final' }`.
  7. `uploadDeliveryPreviewImage` compresses preview images to WebP via injected `compressToWebp` and uploads `purpose: 'delivery_preview'`, whereas `uploadDeliveryFinalFile` uploads PDF/ZIP untouched (`purpose: 'delivery_final'`) without invoking WebP compression and rejects disallowed MIMEs or >25 MB files.

- [ ] **Step 2 (Verify RED): Run `bun test tests/deliveries.test.ts`**
  Expected: FAIL due to missing modules `@/lib/schema/deliveries` and `@/lib/media/delivery-upload`.

- [ ] **Step 3 (GREEN — Schema & Upload Implementation):**
  1. Create `src/lib/schema/deliveries.ts`:
     - Define constants:
       - `MAX_DELIVERY_PREVIEW_IMAGES = 10`
       - `MAX_DELIVERY_FINAL_FILES = 10`
       - `MIN_REVISION_NOTE_LENGTH = 5`
       - `MAX_REVISION_NOTE_LENGTH = 2000`
       - `MAX_DELIVERY_NOTES_LENGTH = 2000`
     - Define `startOrderWorkInputSchema`, `submitDeliveryVersionInputSchema` (`previewKeys` 1..10 non-empty strings, `finalFileKeys` 1..10 non-empty strings, optional trimmed `designerNotes` null-normalized up to 2000 chars, `markAsFinal` boolean default `false`), `requestOrderRevisionInputSchema`, `approveOrderDesignInputSchema` (`orderId`, optional `deliveryId`), and export `submitOrderReviewInputSchema = reviewInputSchema`.
     - Define `orderDeliveryItemSchema` (`id`, `orderId`, `versionNumber`, `versionLabel`, `previewKeys`, `signedPreviewUrls`, `finalFileKeys`, `signedFinalUrls`, `designerNotes`, `isFinalApproved`, `createdAt`) and `orderReviewItemSchema` (`id`, `orderId`, `clientId`, `designerId`, `rating`, `comment`, `createdAt`).
     - Implement pure helpers:
       - `validateOrderScopedDeliveryKey`: enforces `isSafeObjectKey(cleanKey)`, exact prefix `orders/${orderId}/${subPurpose}/${designerId}/`, non-empty filename tail, `.webp` extension for `delivery_preview`, and allowed extension set (`['.webp', '.jpg', '.jpeg', '.png', '.avif', '.pdf', '.zip']`) for `delivery_final`. Returns `{ valid: true }` or `{ valid: false, reason, isSecurityViolation }`.
       - `extractDeliveryFileName`: takes last `/` segment and strips UUID/UUID-prefix (`^[a-f0-9-]{8,}-` or `^[0-9a-zA-Z-]+-` matching `buildScopedR2ObjectKey` `<uuid>-<slug>.<ext>` using `^[0-9a-f]{8,}(?:-[0-9a-f]{4,}){0,4}-(.+)$/i`).
       - `computeOrderDeadline(startedAt: Date, durationDays: number): Date` using `86_400_000`.
       - `resolveRevisionQuotaState({ revisionsUsed, maxRevisions })` returning `{ revisionsUsed, maxRevisions, remaining, isExhausted, summaryLabel }` (all Indonesian copy without emojis).
       - `resolveNextVersionMeta(existingVersions, markAsFinal)` sorting/maxing existing `versionNumber` (`max + 1`) and formatting `'Final'` when `markAsFinal` else `` `v${nextVersion}` ``.
  2. Update `src/lib/schema/orders.ts`:
     - Import `orderDeliveryItemSchema` and `orderReviewItemSchema` from `@/lib/schema/deliveries`.
     - Add optional `deliveries: z.array(orderDeliveryItemSchema).optional()` and `review: orderReviewItemSchema.nullable().optional()` onto `orderDetailDataSchema`.
  3. Create `src/lib/media/delivery-upload.ts`:
     - Model after `src/lib/media/chat-upload.ts`:
       - `uploadDeliveryPreviewImage`: accepts `MEDIA_ALLOWED_IMAGE_MIMES`, compresses via `compressImageToWebp(file, { maxDimension: 1920, quality: 0.85 })`, checks `compressed.blob.size <= MAX_IMAGE_UPLOAD_BYTES`, calls `requestUploadUrlFn({ purpose: 'delivery_preview', orderId, fileName: compressed.file.name, mimeType: compressed.mimeType, sizeBytes: compressed.blob.size })`, uploads via `uploadFileToPresignedPutUrl`, and returns `StagedDeliveryPreview`.
       - `uploadDeliveryFinalFile`: accepts `MEDIA_ALLOWED_DOC_MIMES` (includes PDF, ZIP, PNG/JPG/WebP/AVIF full-res untouched), checks `0 < file.size <= MAX_DOC_UPLOAD_BYTES`, calls `requestUploadUrlFn({ purpose: 'delivery_final', orderId, fileName: file.name, mimeType: normalizedMime, sizeBytes: file.size })`, uploads original `file` blob untouched via `uploadFileToPresignedPutUrl`, and returns `StagedDeliveryFinalFile`.
       - Also export a safe `revokeStagedPreviewUrl` helper so dialogs clean up blob URLs cleanly.

- [ ] **Step 4 (Verify GREEN): Run tests & typecheck**
  Run: `bun test tests/deliveries.test.ts && bun x tsc --noEmit`
  Expected: All Task 1 tests pass, `tsc --noEmit` exits `0` (verifying optional `deliveries`/`review` breaks zero existing `tests/orders.test.ts` or `tests/chat.test.ts` fixtures).

---

## Task 2: Server Domain Service — Start Work, Versioned Delivery Submission & Revision Loop

### Files
- **Create:** `src/server/services/deliveries.ts` (Part 1: `startOrderWorkLogic`, `submitDeliveryVersionLogic`, `requestOrderRevisionLogic` + Drizzle tx adapter `runDrizzleDeliveryTransaction`)
- **Test:** `tests/deliveries.test.ts`

### Interfaces
- **Consumes:**
  - `src/server/services/orders.ts`: `OrderError`
  - `src/lib/schema/deliveries.ts`: Task 1 schemas and helpers
  - `src/lib/schema/orders.ts`: `resolveEffectiveOrderStatus`, `canTransitionOrderStatus`
  - `src/lib/schema/chat.ts`: `chatMessageItemSchema`
  - `src/server/ws/chat-room-hub.ts`: `orderChatRoomHub`, `ChatRoomHub`
  - `src/server/db/schema/index.ts`: `orders`, `offers`, `deliveries`, `messages`, `reviews`, `ledgerEntries`, `user`
- **Produces:**
  - `src/server/services/deliveries.ts`: `DeliveryServiceDeps`, `DeliveryTx`, `LockedOrderForDelivery`, `runDrizzleDeliveryTransaction`, `startOrderWorkLogic`, `submitDeliveryVersionLogic`, `requestOrderRevisionLogic`, `StartOrderWorkResult`, `SubmitDeliveryVersionResult`, `RequestOrderRevisionResult`

### Implementation Steps

- [ ] **Step 1 (RED): Append Task 2 unit tests to `tests/deliveries.test.ts`**
  Cover:
  1. `startOrderWorkLogic`:
     - Rejects non-designer (`Client` or outsider) with `403 FORBIDDEN`.
     - Rejects orders not in `'consultation'` (e.g., `'awaiting_payment'` or `'in_progress'`) with `409 CONFLICT`.
     - Transitions `'consultation'` -> `'in_progress'`, sets exact `workStartedAt = now`, and sets `deadlineAt = computeOrderDeadline(now, activeOffer.durationDays)`.
  2. `submitDeliveryVersionLogic`:
     - Rejects non-designer with `403 FORBIDDEN`.
     - Rejects order outside `'in_progress' | 'revision_requested'` (e.g., `'consultation'`, `'delivered'`, `'completed'`) with `409 CONFLICT`.
     - Rejects cross-order `previewKeys` or cross-designer `finalFileKeys` or `../` paths with `403 FORBIDDEN` BEFORE committing any database writes.
     - Assigns monotonic `v1` on first upload, `v2` on second upload after revision request, and `'Final'` when `markAsFinal: true`, transitioning `orders.status` to `'delivered'`.
  3. `requestOrderRevisionLogic`:
     - Rejects non-client (`Designer` or outsider) with `403 FORBIDDEN`.
     - Rejects order not in `'delivered'` with `409 CONFLICT`.
     - When `activeOffer.maxRevisions === 2` and `order.revisionsUsed === 1`: atomically increments `revisionsUsed` to `2`, updates status to `'revision_requested'`, inserts persistent `messages` row with `messageType: 'revision_note'` and trimmed note content, AND calls `roomHub.broadcastToOrder(orderId, { type: 'message_new', message })` post-commit.
     - When `activeOffer.maxRevisions === 2` and `order.revisionsUsed === 2`: throws `OrderError('CONFLICT', ...)` without modifying `orders`, inserting `messages`, or broadcasting over WS.
     - When `activeOffer.maxRevisions === null`: allows flexible revision request while incrementing `revisionsUsed` and broadcasting `revision_note`.
     - Simulating a DB transaction failure proves zero `roomHub.broadcastToOrder` calls are emitted on rollback.

- [ ] **Step 2 (Verify RED): Run `bun test tests/deliveries.test.ts`**
  Expected: FAIL due to missing `@/server/services/deliveries`.

- [ ] **Step 3 (GREEN): Implement `src/server/services/deliveries.ts` (Part 1)**
  1. Define clean DI interfaces (`DeliveryTx`, `DeliveryServiceDeps`) modeled on `src/server/services/orders.ts` (`runDrizzleOrderTransaction` + `for ('update')` row lock on `orders`).
  2. Implement `runDrizzleDeliveryTransaction` wrapping `db.transaction(async (drizzleTx) => ...)`:
     - `findLockedOrderById(orderId)` joining/querying `orders` with `.for('update')` plus participant names (`clientName`, `designerName`), active `offer` row, and `payment_received` ledger existence.
     - `listOrderDeliveries(orderId)`: `select().from(deliveries).where(eq(deliveries.orderId, orderId)).orderBy(asc(deliveries.versionNumber))`.
     - `markOrderInProgress(orderId, patch)` guarded by `and(eq(orders.id, orderId), eq(orders.status, 'consultation'))`.
     - `insertDeliveryAndMarkDelivered(payload)`: inserts row into `deliveries` and updates `orders.status = 'delivered'`, returning inserted delivery row.
     - `incrementRevisionAndInsertNote(payload)`: updates `orders.status = 'revision_requested'` + `revisionsUsed = payload.nextRevisionsUsed`, inserts `{ orderId, senderId, messageType: 'revision_note', content, createdAt }` into `messages`, returning stored message row.
  3. Implement `startOrderWorkLogic`:
     - Validate `startOrderWorkInputSchema`.
     - Authenticate non-null caller; inside `runInTransaction`, resolve `effectiveStatus = resolveEffectiveOrderStatus(...)`.
     - Assert `locked.clientId === caller.id || locked.designerId === caller.id`, then require `locked.designerId === caller.id` (`403 FORBIDDEN`).
     - Check `canTransitionOrderStatus(effectiveStatus, 'in_progress')` && `effectiveStatus === 'consultation'` -> else `409 CONFLICT`.
     - Require `locked.activeOffer !== null && locked.activeOffer.status === 'accepted'`.
     - Compute `workStartedAt = now` and `deadlineAt = computeOrderDeadline(now, locked.activeOffer.durationDays)`.
     - Persist update cleanly and return `{ orderId, status: 'in_progress', workStartedAt, deadlineAt }`.
  4. Implement `submitDeliveryVersionLogic`:
     - Validate `submitDeliveryVersionInputSchema`.
     - Validate every `previewKeys` entry (`delivery_preview`) and every `finalFileKeys` entry (`delivery_final`) against `(orderId, caller.id)` BEFORE or BEFORE commit -> throw `OrderError(isSecurityViolation ? 'FORBIDDEN' : 'VALIDATION_ERROR', ...)`! Wait: also ensure `locked.designerId === caller.id` check comes cleanly so non-designer gets clean `"Hanya desainer pesanan yang dapat mengunggah versi desain."` (`403`) whether or not keys match. Specifically: inside transaction verify `locked.designerId === caller.id` FIRST, then verify key ownership (`validateOrderScopedDeliveryKey(..., designerId: locked.designerId)`), then verify `effectiveStatus === 'in_progress' || effectiveStatus === 'revision_requested'`, then `resolveNextVersionMeta(existingDeliveries, data.markAsFinal)`, insert `deliveries` and update `orders` to `'delivered'`.
  5. Implement `requestOrderRevisionLogic`:
     - Validate `requestOrderRevisionInputSchema`.
     - Inside transaction:
       - Require `locked.clientId === caller.id` (`403 FORBIDDEN`).
       - Require `effectiveStatus === 'delivered'` (`409 CONFLICT`).
       - Enforce `FR-17`: if `locked.activeOffer && locked.activeOffer.maxRevisions !== null && locked.revisionsUsed >= locked.activeOffer.maxRevisions`, throw `OrderError('CONFLICT', 'Kuota revisi pada penawaran ini sudah habis. Silakan setujui desain atau diskusikan melalui Chat.', 409)`.
       - Increment `nextRevisionsUsed = locked.revisionsUsed + 1`, transition `orders.status = 'revision_requested'`, and insert `messages` (`messageType: 'revision_note'`).
     - Post-commit (outside `runInTransaction`!): serialize `ChatMessageItem` via `chatMessageItemSchema.parse({ id, orderId, senderId: caller.id, senderName: locked.clientName, messageType: 'revision_note', content: data.revisionNote, attachmentKey: null, attachmentName: null, attachmentMime: null, attachmentSize: null, signedAttachmentUrl: null, readAt: null, createdAt: now.toISOString(), deliveryStatus: 'sent' })` and invoke `(deps?.roomHub ?? orderChatRoomHub).broadcastToOrder(orderId, { type: 'message_new', message })`.

- [ ] **Step 4 (Verify GREEN): Run tests & typecheck**
  Run: `bun test tests/deliveries.test.ts && bun x tsc --noEmit`
  Expected: All Task 1–2 tests pass cleanly, `tsc --noEmit` exits `0`.

---

## Task 3: Atomic Approval (`escrow_release`), Final Download Unlock, Verified Reviews, Detail Hydration & Server Functions

### Files
- **Modify:** `src/server/services/deliveries.ts`
- **Modify:** `src/server/services/orders.ts`
- **Create:** `src/server/functions/deliveries.ts`
- **Test:** `tests/deliveries.test.ts`

### Interfaces
- **Consumes:**
  - `src/server/services/r2.ts`: `generateR2PresignedGetUrl`, `isR2Configured`
  - `src/server/env.ts`: `getServerEnv`
  - `src/server/services/auth-guard.ts`: `requireAuthenticatedUser`, `AuthError`
  - `src/server/db/schema/index.ts`: `deliveries`, `reviews`, `ledgerEntries`, `orders`
- **Produces:**
  - `src/server/services/deliveries.ts`: `approveOrderDesignLogic`, `submitOrderReviewLogic`, and request-header wrappers `startOrderWork`, `submitDeliveryVersion`, `requestOrderRevision`, `approveOrderDesign`, `submitOrderReview`
  - `src/server/services/orders.ts`: hydrated `deliveries` (sorted `versionNumber ASC`, with `signedPreviewUrls` and strictly completed-gated `signedFinalUrls`) and `review` returned by `getOrderDetailSnapshot` / `getOrderDetailLogic`
  - `src/server/functions/deliveries.ts`: `startOrderWorkFn`, `submitDeliveryVersionFn`, `requestOrderRevisionFn`, `approveOrderDesignFn`, `submitOrderReviewFn`

### Implementation Steps

- [ ] **Step 1 (RED): Append Task 3 unit tests to `tests/deliveries.test.ts`**
  Cover:
  1. `approveOrderDesignLogic`:
     - Rejects non-client (`Designer` or outsider) with `403 FORBIDDEN`.
     - Rejects non-`'delivered'` order statuses (`'consultation'`, `'in_progress'`, `'revision_requested'`, `'completed'`) with `409 CONFLICT`.
     - Rejects when no deliveries exist (`409 CONFLICT`) or explicit `deliveryId` does not belong to `orderId` (`404 NOT_FOUND`).
     - Rejects if `payment_received` ledger record or `activeOffer` is missing (`409 CONFLICT`).
     - Succeeds even when `order.revisionsUsed === activeOffer.maxRevisions` (`FR-17` guarantee!).
     - Atomically marks `orders.status = 'completed'`, stamps `completedAt = now`, sets `isFinalApproved = true` on the targeted/latest delivery (`false` on earlier versions), and inserts a single append-only `ledgerEntries` record `{ entryType: 'escrow_release', amount: activeOffer.price }` so `computeDesignerLedgerSummary` moves `activeOffer.price` from `inEscrow: 0` to `availableBalance: activeOffer.price`.
     - Second/double call after completion immediately fails with `409 CONFLICT` and zero duplicate `escrow_release` rows.
  2. `getOrderDetailLogic` hydration (`src/server/services/orders.ts`):
     - When `status === 'delivered'` and viewer is `Client`: `deliveries[0].signedPreviewUrls` IS populated with presigned GET URLs, whereas `deliveries[0].signedFinalUrls` MUST be `[]` (`finalFileKeys` length still visible so UI renders locked state).
     - When `status === 'delivered'` and viewer is `Designer`: `deliveries[0].signedFinalUrls` IS populated so the designer can inspect own uploaded files.
     - When `status === 'completed'` and viewer is `Client`: `deliveries[0].signedFinalUrls` IS populated with presigned GET URLs (`FR-18` download unlock), and `review` reflects `null` or persisted review row.
  3. `submitOrderReviewLogic`:
     - Rejects Designer or outsider (`403 FORBIDDEN`).
     - Rejects non-`'completed'` order (`409 CONFLICT`).
     - Rejects invalid rating (`0`, `6`, `4.5`) with validation error (`400`).
     - Rejects second review attempt for the same `orderId` (`409 CONFLICT`).
     - Persists 1–5 star integer rating + optional trimmed comment (`null` when blank) and returns `OrderReviewItem`.
  4. Bundle isolation check matching `tests/orders.test.ts:743`: `src/server/functions/deliveries.ts` contains zero static imports of `@/server/db`, `@/server/env`, `@/server/auth`, `@/server/services/r2`, or `drizzle-orm`, and exports exact 5 functions `['approveOrderDesignFn', 'requestOrderRevisionFn', 'startOrderWorkFn', 'submitDeliveryVersionFn', 'submitOrderReviewFn']`.

- [ ] **Step 2 (Verify RED): Run `bun test tests/deliveries.test.ts`**
  Expected: FAIL on missing Task 3 functions/hydration.

- [ ] **Step 3 (GREEN): Implement Approval, Reviews, Hydration & Server Functions**
  1. Complete `src/server/services/deliveries.ts`:
     - Add `approveOrderDesignInTx` and `findReviewByOrderId` / `insertOrderReview` onto `DeliveryTx` & `runDrizzleDeliveryTransaction`.
     - Implement `approveOrderDesignLogic`:
       - Lock order (`FOR UPDATE`), enforce `caller.id === locked.clientId`, resolve effective status, require `effectiveStatus === 'delivered'` (`409 CONFLICT`).
       - Verify `locked.activeOffer && locked.activeOffer.price > 0` AND `locked.hasPaymentReceivedLedger` (`409 CONFLICT` otherwise).
       - Resolve deliveries for `orderId`: require non-empty list (`409 CONFLICT`). If `data.deliveryId` provided, match by ID else `404 NOT_FOUND`; otherwise pick highest `versionNumber` delivery.
       - Inside the same transaction: mark approved delivery (`isFinalApproved = true`, clearing others for safety), update `orders` (`status: 'completed', completedAt: now, updatedAt: now`), and insert `ledgerEntries` (`entryType: 'escrow_release', amount: locked.activeOffer.price`, `notes: "Pelepasan dana escrow untuk pesanan #" + orderId.slice(0, 8) + " (" + targetDelivery.versionLabel + ")"`) with `.onConflictDoNothing({ target: [ledgerEntries.orderId, ledgerEntries.entryType] })`.
     - Implement `submitOrderReviewLogic`:
       - Parse via `submitOrderReviewInputSchema` (catching Zod issues as `OrderError('VALIDATION_ERROR', ..., 400)`).
       - Lock order (`FOR UPDATE`), enforce `caller.id === locked.clientId` (`403`), enforce `effectiveStatus === 'completed'` (`409`), check existing review (`409` if already exists), insert row into `reviews` (handling Postgres unique code `23505` as `409 CONFLICT`), return serialized `OrderReviewItem`.
     - Add session-authenticated wrappers `startOrderWork(headers, input)`, `submitDeliveryVersion(headers, input)`, `requestOrderRevision(headers, input)`, `approveOrderDesign(headers, input)`, `submitOrderReview(headers, input)` calling `requireAuthenticatedUser(headers, ...)` cleanly.
  2. Update `src/server/services/orders.ts`:
     - Import `deliveries`, `reviews` from `@/server/db/schema/index.ts` and `asc` from `drizzle-orm` plus `orderDeliveryItemSchema` / `orderReviewItemSchema` from `@/lib/schema/deliveries.ts`.
     - Extend `OrderDetailSnapshot` / `getOrderDetailSnapshot` to query `deliveries` (ordered by `asc(deliveries.versionNumber)`) and `reviews` (`limit(1)`) in parallel with `offers` & `messages` (optional fields `deliveries?: ...`, `review?: ... | null` so existing mock snapshot builders in `tests/orders.test.ts` remain valid cleanly!).
     - Inside `getOrderDetailLogic`:
       - Sign `previewUrls` -> `signedPreviewUrls` using `signGetUrl` when `r2Ready && isSafeObjectKey(key)`.
       - Determine `canAccessFinalFiles = viewerRole === 'designer' || effectiveStatus === 'completed'`.
       - ONLY sign `finalFileKeys` -> `signedFinalUrls` when `canAccessFinalFiles && r2Ready && isSafeObjectKey(key)`; ALWAYS return `[]` for Client before `'completed'`!
       - Populate `deliveries` (always array, sorted ascending by `versionNumber`) and `review` (`null` or `OrderReviewItem`) on `orderDetailDataSchema.parse(...)`.
  3. Create `src/server/functions/deliveries.ts`:
     - Model verbatim after `src/server/functions/orders.ts` (`createServerFn({ method: 'POST' })`, `.validator((d: unknown) => schema.parse(d))`, dynamic imports of `@tanstack/react-start/server` and `@/server/services/deliveries.ts` inside `.handler()` and `rethrowDeliveryDomainError`).
     - Export strictly: `startOrderWorkFn`, `submitDeliveryVersionFn`, `requestOrderRevisionFn`, `approveOrderDesignFn`, `submitOrderReviewFn`.

- [ ] **Step 4 (Verify GREEN): Run full test suite so far + tsc + lint**
  Run: `bun test tests/deliveries.test.ts tests/orders.test.ts tests/media.test.ts && bun x tsc --noEmit && bun run lint`
  Expected: All tests in `deliveries.test.ts`, `orders.test.ts`, and `media.test.ts` pass; `tsc` and `lint` exit `0`.

---

## Task 4: Delivery Workspace UI & Verified Review Panel (`OrderDeliveriesPanel`, `OrderReviewPanel`)

### Files
- **Create:** `src/components/orders/order-deliveries-panel.tsx`
- **Create:** `src/components/orders/order-review-panel.tsx`
- **Test:** `tests/deliveries.test.ts`

### Interfaces
- **Consumes:**
  - `src/lib/schema/orders.ts`: `OrderDetailData`, `orderDetailDataSchema`, `UserRole`
  - `src/lib/schema/deliveries.ts`: `OrderDeliveryItem`, `OrderReviewItem`, `extractDeliveryFileName`, `resolveRevisionQuotaState`, `submitDeliveryVersionInputSchema`, `requestOrderRevisionInputSchema`, `submitOrderReviewInputSchema`
  - `src/lib/schema/brief.ts`: `formatBriefCurrency`
  - `src/lib/media/delivery-upload.ts`: `uploadDeliveryPreviewImage`, `uploadDeliveryFinalFile`, `revokeStagedPreviewUrl`, `StagedDeliveryPreview`, `StagedDeliveryFinalFile`
  - `src/server/functions/deliveries.ts`: `startOrderWorkFn`, `submitDeliveryVersionFn`, `requestOrderRevisionFn`, `approveOrderDesignFn`, `submitOrderReviewFn`
  - `src/server/functions/media.ts`: `getPrivateAssetUrlFn` (`{ data: { objectKey, orderId } }`, for refreshing expired presigned download URL on `completed` final files if needed)
  - `src/components/ui/*`: `Alert`, `AlertDialog`, `AspectRatio`, `Badge`, `Button`, `Card`, `Checkbox`, `Dialog`, `Input`, `Label`, `Separator`, `Textarea`
- **Produces:**
  - `src/components/orders/order-deliveries-panel.tsx`: `OrderDeliveriesPanel` (`{ data, onActionSuccess }`)
  - `src/components/orders/order-review-panel.tsx`: `OrderReviewPanel` (`{ orderId, status, isDesigner, review, onReviewSubmitted }`)

### Implementation Steps

- [ ] **Step 1 (RED): Add SSR rendering tests (`renderToStaticMarkup`) for Task 4 UI components to `tests/deliveries.test.ts`**
  Helper: wrap with `QueryClientProvider` + `RouterContextProvider` + `TooltipProvider` matching `renderOrdersWithRouter` in `tests/orders.test.ts:771`.
  Test cases:
  1. `OrderDeliveriesPanel` renders `"Mulai Kerjakan"` button for Designer in `'consultation'`, and renders informational waiting message (without `"Mulai Kerjakan"`) for Client in `'consultation'`.
  2. `OrderDeliveriesPanel` renders WebP preview uploader, untouched final file uploader, `"Tandai sebagai versi Final"` checkbox, and `"Kirim Versi Desain"` button for Designer when `'in_progress'` or `'revision_requested'`.
  3. `OrderDeliveriesPanel` in `'delivered'` for Client:
     - Renders preview WebP gallery + version badge (`v1`), revision counter (`"Revisi terpakai: 0 dari 2"`), enabled `"Minta Revisi"` trigger, and enabled `"Setujui Desain"` trigger.
     - Displays `"File resolusi penuh"` with locked indicator (`"Terkunci hingga desain disetujui"`) and MUST NOT contain `signedFinalUrls` download anchors.
  4. `OrderDeliveriesPanel` in `'delivered'` for Client when `revisionsUsed === maxRevisions` (`2/2`):
     - Renders quota exhausted notice (`"Kuota revisi sudah habis"`), `"Minta Revisi"` button has `disabled` attribute, AND `"Setujui Desain"` button remains enabled (`not disabled`) per `FR-17`.
  5. `OrderDeliveriesPanel` in `'completed'` for Client:
     - Renders `"Disetujui sebagai Final"` badge on the approved version and renders direct `<a href="https://signed.example.com/...">` download links for `signedFinalUrls` (`FR-18` unlocked!).
  6. `OrderReviewPanel`:
     - When `status === 'completed'` and `review === null` for Client: renders 5 interactive star buttons (`aria-label="Beri 1 bintang"` .. `"Beri 5 bintang"`), comment textarea, and `"Kirim Ulasan"` button.
     - When `status === 'completed'` and `review !== null`: renders crisp read-only star rating (`4 / 5` or 5-star row), review comment text, and verified badge without submission form.
     - Zero emoji characters in rendered output (`!/[\u{1F300}-\u{1FAFF}]/u`).

- [ ] **Step 2 (Verify RED): Run `bun test tests/deliveries.test.ts`**
  Expected: FAIL on missing UI components.

- [ ] **Step 3 (GREEN): Implement `OrderDeliveriesPanel` and `OrderReviewPanel`**
  1. Build `src/components/orders/order-deliveries-panel.tsx`:
     - Guard early render: return `null` if `data.order.status` is not in `['consultation', 'in_progress', 'delivered', 'revision_requested', 'completed']`.
     - Display concise status header, revision quota pill (`resolveRevisionQuotaState`), and error `Alert` (`variant="destructive"`) when any mutation fails.
     - **`consultation` block:**
       - Designer sees clear CTA `"Mulai Kerjakan"` invoking `startOrderWorkFn({ data: { orderId } })`, showing exact `activeOffer.durationDays` countdown note (`"Menghitung mundur ${durationDays} hari sejak tombol ditekan"`).
       - Client sees crisp waiting alert/banner explaining payment is secured in escrow and Designer will click Start Work soon.
     - **Designer Upload Composer (`isDesigner && (status === 'in_progress' || status === 'revision_requested')`):**
       - Preview upload zone (native `<input type="file" multiple accept="image/webp,image/jpeg,image/png,image/avif" />` + styled wrapper + `Button` trigger) calling `uploadDeliveryPreviewImage` for each selected file, showing thumbnail grid with remove button (`Trash2Icon`) & revoking blob URLs cleanly on remove/submit/unmount.
       - Final file upload zone (native `<input type="file" multiple accept="application/pdf,application/zip,application/x-zip-compressed,image/webp,image/jpeg,image/png,image/avif" />`) calling `uploadDeliveryFinalFile`, showing file chips with `extractDeliveryFileName` + formatted bytes + remove button.
       - `Textarea` (`designerNotes`) + `Checkbox` (`id="mark-as-final-checkbox"`) `"Tandai sebagai versi Final"` + `"Kirim Versi Desain"` submit button calling `submitDeliveryVersionFn`.
     - **Version History Showcase (`deliveries` sorted newest-first visually for instant review while labeling `v1`, `v2`, `Final`):**
       - Each version card shows `versionLabel` `Badge`, optional `isFinalApproved` `"Disetujui sebagai Final"` `Badge` (`CheckCircle2Icon`), formatted upload timestamp, `designerNotes` block, WebP preview thumbnail grid (`AspectRatio ratio={4 / 3}`) with click-to-zoom preview `<Dialog>`, and Final Deliverables section:
         - If `canDownloadFinal` (`isDesigner || status === 'completed'`) and `signedUrl` exists: `<a href={signedUrl} target="_blank" rel="noopener noreferrer" download className="... inline-flex items-center ...">` displaying `extractDeliveryFileName(key)` + `DownloadIcon`. Also include a subtle on-demand download fallback handler if URL expires.
         - Else (Client before `'completed'`): crisp locked row (`LockIcon`) showing `extractDeliveryFileName(key)` and `"Terkunci hingga desain disetujui"`.
     - **Client Review & Escrow Approval Bar (`!isDesigner && status === 'delivered'`):**
       - `"Minta Revisi"` button (disabled when `revisionQuota.isExhausted`) opening a `<Dialog>` with `Textarea` (`revisionNote`, 5..2000 chars) + inline quota helper -> calls `requestOrderRevisionFn({ data: { orderId, revisionNote } })` -> invokes `onActionSuccess({ invalidateChat: true })`.
       - When `revisionQuota.isExhausted`: informational `<Alert>` stating revision quota (`maxRevisions`) is exhausted, encouraging Chat discussion or approving the design.
       - `"Setujui Desain"` button (ALWAYS enabled when `status === 'delivered'`) opening a Base UI `<AlertDialog>` explaining atomic escrow release (`formatBriefCurrency(activeOffer.price)`) and final download unlock -> calls `approveOrderDesignFn({ data: { orderId, deliveryId: latestDelivery?.id } })` -> invokes `onActionSuccess({ invalidateChat: false })`.
     - Strictly follow `@shadcn/lint`: no `className` style overrides on shadcn UI primitives (`<Card>`, `<Button>`, `<Badge>`, `<Checkbox>`, etc.); style semantic native wrappers instead!
  2. Build `src/components/orders/order-review-panel.tsx`:
     - Render only when `status === 'completed'`.
     - Read-only state (`review !== null`): displays 5-star row (`StarIcon` with `fill-warning text-warning` for `i <= review.rating` else `text-muted-foreground`), `"${review.rating} dari 5 bintang"`, submitted date (`Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' })`), and comment paragraph (if present).
     - Client submission state (`!isDesigner && review === null`): interactive 1–5 star selector (`role="radiogroup"`, 5 native `<button type="button" role="radio" aria-checked={star === rating} aria-label={\`Beri \${star} bintang\`}>` buttons with crisp hover/focus states & `StarIcon`), optional `Textarea` (`comment`, max 1000 chars), inline validation / server error `<Alert>`, and `"Kirim Ulasan"` button calling `submitOrderReviewFn` + `onReviewSubmitted()`.
     - Designer waiting state (`isDesigner && review === null`): concise informational note.

- [ ] **Step 4 (Verify GREEN): Run tests, tsc & strict lint (`@shadcn/lint`)**
  Run: `bun test tests/deliveries.test.ts && bun run lint && bun x tsc --noEmit`
  Expected: Zero lint errors (specifically verifying all 6 `@shadcn/lint` rules pass cleanly!), `tsc` exits `0`, and all Task 1–4 tests pass.

---

## Task 5: Workspace Integration (`/orders/$orderId`), Live Sync, End-to-End Review Reflection & Final Verification

### Files
- **Modify:** `src/components/chat/use-order-chat.ts`
- **Modify:** `src/components/orders/order-chat-panel.tsx`
- **Modify:** `src/components/orders/order-offer-panel.tsx`
- **Modify:** `src/components/orders/order-detail-view.tsx`
- **Modify:** `TASK.md`
- **Test:** `tests/deliveries.test.ts`

### Interfaces
- **Consumes:**
  - `src/components/orders/order-deliveries-panel.tsx`: `OrderDeliveriesPanel`
  - `src/components/orders/order-review-panel.tsx`: `OrderReviewPanel`
  - `src/server/services/profile.ts`: `getPublicDesignerProfileLogic`
  - `src/server/services/explore.ts`: `getExploreDesignersLogic`
- **Produces:**
  - Fully integrated `/orders/$orderId` workspace syncing status transitions, `revision_note` chat feed (both initiating client via query invalidation and counterparty designer via live WS `onRevisionNoteReceived`), final file unlocks, review submission, and verified cross-surface rating tests.

### Implementation Steps

- [ ] **Step 1 (RED): Append integration & cross-surface rating tests to `tests/deliveries.test.ts`**
  1. Render full `<OrderDetailView />` via `renderOrdersWithRouter` across key Fase 9 lifecycle snapshots (`consultation` for Designer showing `"Mulai Kerjakan"`, `delivered` for Client showing locked final deliverables + `"Setujui Desain"`, `completed` for Client showing unlocked download link + `<OrderReviewPanel />`), ensuring focused layout geometry & zero breaking changes on existing `<OrderOfferPanel />` / `<OrderBriefCard />` / `<OrderChatPanel />`.
  2. Cross-surface `FR-18b` verification test: simulate storing a newly submitted `5`-star review via `submitOrderReviewLogic` into an in-memory store shared with injected `ProfileServiceDeps` (`getPublicDesignerProfileLogic`) and `ExploreServiceDeps` (`getExploreDesignersLogic`), asserting that:
     - `getPublicDesignerProfileLogic` returns updated `ratingAvg`, `reviewCount`, and the submitted `VerifiedReviewItem` comment + clientName + roomCategory.
     - `getExploreDesignersLogic` returns the matching designer card with updated `ratingAvg` and `reviewCount`.

- [ ] **Step 2 (Verify RED): Run `bun test tests/deliveries.test.ts`**
  Expected: FAIL because `OrderDetailView` does not mount `OrderDeliveriesPanel` / `OrderReviewPanel` yet.

- [ ] **Step 3 (GREEN): Wire `/orders/$orderId` Workspace & Live Sync**
  1. Update `src/components/chat/use-order-chat.ts` and `src/components/orders/order-chat-panel.tsx`:
     - Add optional `onRevisionNoteReceived?: () => void` option/prop stored in a `ref` inside `useOrderChat`.
     - Inside `socket.onmessage` when `event.type === 'message_new' && event.message.messageType === 'revision_note' && isIncoming`, call `onRevisionNoteRef.current?.()` so a Designer viewing `/orders/$orderId` over WebSocket auto-refreshes their workspace when the Client requests a revision.
  2. Update `src/components/orders/order-offer-panel.tsx`:
     - Preserve all existing offer/payment markup & `tests/orders.test.ts` assertions; when `status === 'consultation'`, include a concise helper note inside the card telling the user that work execution and design uploads live directly in the **"Hasil Desain & Persetujuan"** panel on this page.
  3. Update `src/components/orders/order-detail-view.tsx`:
     - Instantiate `useQueryClient()` and `handleWorkspaceRefresh({ invalidateChat }?: { invalidateChat?: boolean })`:
       - When `invalidateChat`, call `await queryClient.invalidateQueries({ queryKey: ['order-chat', data.order.id] })`.
       - Call `await router.invalidate()`.
     - Render `<OrderDeliveriesPanel data={data} onActionSuccess={handleWorkspaceRefresh} />` right below `<OrderTimeline />` (panel returns `null` automatically prior to `'consultation'`).
     - Render `<OrderReviewPanel orderId={data.order.id} status={data.order.status} isDesigner={isDesigner} review={data.review ?? null} onReviewSubmitted={() => handleWorkspaceRefresh()} />` right below `<OrderDeliveriesPanel />`.
     - Pass `onRevisionNoteReceived={() => { void router.invalidate() }}` to `<OrderChatPanel />`.

- [ ] **Step 4 (Final Quality Gates & `TASK.md` Update):**
  1. Check off Fase 9 header (`- [x] **Fase 9 — ...`) and all 6 sub-items inside `TASK.md`.
  2. Run full verification pipeline verbatim:
     - `bun run db:generate` (confirm zero unexpected schema drift)
     - `bun run lint` (`0` errors, all `@shadcn/lint` rules clean)
     - `bun x tsc --noEmit` (`0` errors)
     - `bun test` (all test suites green, zero skipped/failed tests)
     - `bun run build` (clean production build)
  3. Inspect built client bundle assets (`dist/client` / `.output/public`) confirming zero leaked server symbols or env secrets (`BETTER_AUTH_SECRET`, `DOKU_SECRET_KEY`, `R2_SECRET_ACCESS_KEY`, `@neondatabase/serverless`, `drizzle-orm`).

---

## Verification Checklist (Post-Implementation Gate)

1. `bun run db:generate` exits `0` cleanly (no missing migrations).
2. `bun run lint` exits `0` across all `src/` and `tests/` files (`@shadcn/lint` clean).
3. `bun x tsc --noEmit` exits `0`.
4. `bun test` exits `0` across every test file with zero failures or skipped assertions.
5. `bun run build` succeeds and client output contains zero server-only modules/secrets.
6. Manual smoke check confirms `/orders/$orderId` renders `"Mulai Kerjakan"` (`consultation`), R2 upload composer (`in_progress`/`revision_requested`), locked finals + revision dialog + approval dialog (`delivered`), unlocked finals + 1–5 star review (`completed`), and synced `revision_note` chat message without a standalone `/chat` route.

---

## Plan Self-Review

- **Spec coverage check:** Covers `FR-15` (Start Work & `deadlineAt` calculation), `FR-16` (Versioned WebP previews + untouched R2 final deliverables `v1`/`v2`/`Final`), `FR-17` (Integrated revision loop with persistent/WS `revision_note`, `revisionsUsed` increment, soft quota cap, and guaranteed Approval override), `FR-18` (Atomic approval + `isFinalApproved` + append-only `escrow_release` + unlocked R2 Presigned GET download), `FR-18b` (1–5 star single review on `completed` + automatic profile/explore aggregation verification), and isolated Unit Tests.
- **Step scan check:** Every task specifies concrete files, interfaces (`Consumes` / `Produces`), exact test expectations, exact pure helper/service function names, Base UI `render` constraints, and zero `"TBD"` placeholders.
- **Type consistency check:** `orderDetailDataSchema` keeps `deliveries` and `review` optional for full compatibility with existing plain fixtures while `getOrderDetailLogic` always hydrates them; `validateOrderScopedDeliveryKey`, `OrderDeliveryItem`, `OrderReviewItem`, and `delivery-upload.ts` align 1:1 with `src/server/services/media.ts` object-key prefixes (`orders/${orderId}/delivery_preview/${userId}/...` & `orders/${orderId}/delivery_final/${userId}/...`) and `src/server/db/schema/orders.ts` columns.
- **Review Focus coverage check:** All 5 realistic failure modes (premature `delivery_final` download leak, concurrent double `escrow_release`, spoofed R2 keys, revision limit bypass vs false approval lockout + rollback WS leak, duplicate/uncompleted review & directory non-propagation) map explicitly to dedicated Tasks and unit tests.
- **Proportion check:** 5 balanced tasks scaled cleanly across schemas/upload, delivery/revision service, approval/review/hydration/server functions, workspace UI panels, and route wiring/cross-surface verification.
