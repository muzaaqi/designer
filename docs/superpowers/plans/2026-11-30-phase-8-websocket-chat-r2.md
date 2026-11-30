# Fase 8 — Real-Time WebSocket Chat + Lampiran File R2 (`/orders/$orderId`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mengaktifkan real-time order-scoped WebSocket chat (riwayat awal via TanStack Query, optimistic UI, status online/offline `last_seen_at`, *read receipts* `read_at`, gambar terkompresi WebP, dan dokumen/arsip utuh via Cloudflare R2 presigned PUT/GET URLs) langsung di dalam panel `#order-chat` pada halaman `/orders/$orderId`.

**Architecture:** Nitro `3.0.260610-beta` (`features: { websocket: true }` + route eksplisit `/api/ws/orders` di `vite.config.ts`) menjalankan handler `defineWebSocketHandler` dengan verifikasi origin, sesi Better Auth, keanggotaan order, dan `ChatRoomHub` *multi-tab aware*. Semua persistensi ke tabel `messages`, pembaruan `designer_profiles.last_seen_at`, validasi prefix R2 `orders/$orderId/{chat_image|chat_file}/...`, dan fallback HTTP (`createServerFn`) berbagi satu service murni DI (`src/server/services/chat.ts`), sementara UI memakai `OrderChatPanel` + subkomponen `src/components/chat/*` + `useQuery` (`['order-chat', orderId]`).

**Tech Stack:** TanStack Start (React 19, Vite 8, Nitro 3 / CrossWS / H3), TanStack Query, Better Auth, Drizzle ORM + Neon PostgreSQL, Cloudflare R2 (`@aws-sdk/s3-request-presigner`), Zod v4, shadcn Base UI (`@base-ui/react`), Tailwind CSS v4, Lucide React, Bun Test.

**Spec:** [`PRD.md`](PRD.md) (Sections 4.6 FR-14, 7, 8, 9, 10), [`DESIGN.md`](DESIGN.md) (Sections 1, 2, 4, 5), [`AGENTS.md`](AGENTS.md) (Rules 1–11), dan [`TASK.md`](TASK.md) (Fase 8).

## Global Constraints

- **No standalone `/chat` route (`PRD.md` Section 3 & `AGENTS.md` Section 3):** Semua UI percakapan pesanan hidup eksklusif di dalam `/orders/$orderId` (`#order-chat`) menggunakan kanvas `max-w-4xl` (`maxWidth="focused"`) tanpa `BottomNavigation`.
- **Base UI `@base-ui/react` ONLY (`AGENTS.md` Rule 1):** Dilarang menggunakan `asChild`; gunakan prop `render` untuk komponen polimorfik dan patuhi seluruh 6 rule `@shadcn/lint` (`no-restyle`, `no-raw-colors`, `no-arbitrary-values`, `no-inline-styles`, `no-unknown-classes`, `require-static-classes`).
- **Zero Emoji Policy (`AGENTS.md` Rule 9 & `DESIGN.md` Pillar 6):** Emoji dilarang di UI, status, komentar, dan pesan error; gunakan ikon resmi `lucide-react` (`*Icon`) dan copy Bahasa Indonesia.
- **Direct R2 Upload & Media Compression (`AGENTS.md` Rule 7):** Gambar chat (`chat_image`) dikompresi ke **WebP** di browser sebelum upload via Presigned PUT URL (`<= 10 MB`); file dokumen/sketsa/arsip (`chat_file`, PDF/ZIP/gambar) diunggah **utuh** (`<= 25 MB`) tanpa kompresi; pembacaan/unduhan memakai Presigned GET URL terotorisasi (`getPrivateAssetUrlFn`).
- **Order-Scoped Authorization & Non-Mutation of `orders.updatedAt`:** Baik upgrade WebSocket, endpoint upload/download R2, maupun server functions memverifikasi sesi Better Auth + keanggotaan (`order.clientId` atau `order.designerId`). Chat tidak boleh mengubah `orders.updatedAt` karena `orders.updatedAt` menjadi fallback batas waktu bayar 24 jam sebelum pembayaran.
- **Client Bundle Isolation & TDD:** `src/server/services/*` dan `@/server/db` tidak pernah di-import statis oleh file client; `bun run lint`, `bun x tsc --noEmit`, `bun test`, `bun run build`, serta scan `.output/public/assets/*.js` wajib bersih di akhir fase.

## Review Focus

1. **Cross-order atau `delivery_final` R2 key injection lewat chat:** Pengirim memalsukan payload `{ messageType: 'file', attachmentKey: 'orders/order-lain/...' }` atau `orders/<orderId>/delivery_final/...` ke WebSocket / server function; harus ditolak `403 FORBIDDEN` oleh validator key per-order.
2. **Unauthorized / Cross-Site WebSocket Upgrade (`upgrade` hook):** Request WS tanpa cookie sesi valid, user belum onboarding role, user bukan peserta order, query `orderId` kosong, atau header `Origin` lintas domain harus dihentikan di `upgrade` dengan `Response` 401/403/400 sebelum `peer.subscribe`.
3. **Multi-tab presence flapping & partial read-receipt scoping:** Menutup satu tab saat tab kedua dari user yang sama masih terbuka di room tidak boleh menandai offline, dan `mark_read` hanya boleh mengisi `read_at` pada pesan milik lawan bicara (`sender_id != readerId`), tidak pernah menandai pesan pengirim sendiri atau pesan order lain.
4. **Duplikasi pesan & race optimistic UI saat `message_ack`, `message_new`, dan reconnect:** Pengiriman teks/lampiran memakai `clientMessageId` harus mengganti gelembung optimistik secara deterministik saat `message_ack`/`message_new` atau refetch reconnect tiba tanpa duplikasi, dan menyediakan status gagal untuk kirim ulang bila ditolak.
5. **WebP vs untouched file upload & R2 unconfigured fallback:** `uploadChatAttachment` wajib mengompresi `chat_image` menjadi `image/webp` dan mengunggah `chat_file` (PDF/ZIP) apa adanya tanpa kompresi; ketika R2 belum dikonfigurasi di dev lokal, `getOrderChatMessagesLogic` tetap mengembalikan riwayat chat dengan `signedAttachmentUrl: null` alih-alih melempar 500.

---

### File Structure Overview

- **Schemas & Upload Helpers:**
  - Create: `src/lib/schema/chat.ts` — Zod DTOs (`chatMessageItemSchema`, `orderChatSnapshotSchema`), konstanta WS/batas ukuran frame & paginasi, validator key lampiran per-order (`validateOrderScopedAttachmentKey`), helper caption fallback (`normalizeChatMessageContent`), protokol event WS (`wsClientEventSchema`, `wsServerEventSchema`), dan reconciler deterministik (`reconcileChatMessage`).
  - Modify: `src/lib/schema/orders.ts` — tambahkan kolom lampiran opsional-nullable (`attachmentKey`, `attachmentName`, `attachmentMime`, `attachmentSize`, `signedAttachmentUrl`) ke `orderMessagePreviewSchema` secara kompatibel mundur.
  - Create: `src/lib/media/chat-upload.ts` — helper upload browser untuk memisahkan kompresi WebP `chat_image` vs upload utuh `chat_file` lewat `requestUploadUrlFn` + `uploadFileToPresignedPutUrl`.
- **Server Services, Functions & Nitro WebSocket:**
  - Create: `src/server/ws/chat-room-hub.ts` — broker room in-memory *multi-tab aware* (registrasi peer per `orderId` & `userId`, pengecekan status online user di room, broadcast aman ke seluruh subscriber/peer).
  - Create: `src/server/services/chat.ts` — logika domain DI (`authorizeOrderChatParticipantLogic`, `getOrderChatMessagesLogic`, `persistOrderChatMessageLogic`, `markOrderChatReadLogic`, `touchChatParticipantPresenceLogic`) + wrapper live Drizzle/R2 (`getOrderChatMessages`, `sendOrderChatMessage`, `markOrderChatRead`).
  - Create: `src/server/functions/chat.ts` — `createServerFn` aman client (`getOrderChatMessagesFn`, `sendOrderChatMessageFn`, `markOrderChatReadFn`).
  - Modify: `src/server/services/orders.ts` — ikut menyertakan `attachmentKey`, `attachmentName`, `attachmentMime`, `attachmentSize` dalam query `messagesPreview` di `getOrderDetailSnapshot` dan `getOrderDetailLogic`.
  - Create: `src/server/ws/order-chat.ts` — Nitro `defineWebSocketHandler(createOrderChatWsHooks())` (hook `upgrade`, `open`, `message`, `close`, `error` + validasi frame & CSRF origin).
  - Modify: `vite.config.ts` — aktifkan `features: { websocket: true }`, alias `@` untuk lingkungan Nitro, dan pendaftaran route `'/api/ws/orders': './src/server/ws/order-chat.ts'`.
- **Chat & Workspace UI:**
  - Create: `src/components/chat/use-order-chat.ts` — hook React (`useQuery` + WebSocket real-time + heartbeat ping + auto-reconnect backoff + optimistic UI + fallback server function).
  - Create: `src/components/chat/chat-message-item.tsx` — komponen gelembung pesan untuk `text`, `image`, `file`, `revision_note`, `system` + indikator terkirim/dibaca + unduhan privat R2 (`getPrivateAssetUrlFn`).
  - Create: `src/components/chat/chat-composer.tsx` — composer pesan dengan `Textarea` (Enter kirim, Shift+Enter baris baru), pemilih gambar WebP & file PDF/ZIP, staging chip lampiran, dan status terkunci untuk order terminal.
  - Modify: `src/components/orders/order-chat-panel.tsx` — mengganti placeholder Fase 6 dengan `OrderChatPanel` real-time terintegrasi.
  - Modify: `src/components/orders/order-detail-view.tsx` & `src/components/orders/order-timeline.tsx` — menyambungkan `orderId`, `viewerUserId`, `orderStatus`, serta sinkronisasi jumlah pesan belum dibaca secara live di header `#order-chat` saat pesan dibaca/masuk.
  - Modify: `TASK.md` — mencentang item Fase 8 setelah seluruh verifikasi lulus.
- **Tests:**
  - Create: `tests/chat.test.ts` — unit test komprehensif untuk seluruh Task 1–5 + 5 item Review Focus.
  - Modify: `tests/orders.test.ts` — tambahkan `QueryClientProvider` pada helper `renderOrdersWithRouter` agar `OrderChatPanel` yang memakai TanStack Query terender penuh pada uji SSR komponen `/orders/$orderId`.

---

### Task 1: Isomorphic Chat Contracts, WS Protocol & R2 Attachment Guard

**Files:**
- Create: `src/lib/schema/chat.ts`
- Modify: `src/lib/schema/orders.ts:400-415`
- Test: `tests/chat.test.ts`

**Interfaces:**
- Consumes: `@/lib/schema/domain` (`MESSAGE_TYPES`, `OrderStatus`, `UserRole`, `chatMessageInputSchema`, `messageTypeSchema`, `userRoleSchema`), `@/lib/schema/media` (`MEDIA_ALLOWED_IMAGE_MIMES`, `MEDIA_ALLOWED_DOC_MIMES`, `MAX_IMAGE_UPLOAD_BYTES`, `MAX_DOC_UPLOAD_BYTES`, `isSafeObjectKey`).
- Produces:
  - `src/lib/schema/chat.ts`: `CHAT_HISTORY_PAGE_LIMIT`, `CHAT_WS_MAX_FRAME_BYTES`, `CHAT_WS_HEARTBEAT_MS`, `CHAT_WS_RECONNECT_BASE_MS`, `CHAT_WS_RECONNECT_MAX_MS`, `chatAttachmentMetadataSchema`, `chatMessageItemSchema`, `ChatMessageItem`, `orderChatSnapshotSchema`, `OrderChatSnapshot`, `getOrderChatMessagesInputSchema`, `sendOrderChatMessageInputSchema`, `SendOrderChatMessageInput`, `markOrderChatReadInputSchema`, `wsClientEventSchema`, `WsClientEvent`, `wsServerEventSchema`, `WsServerEvent`, `validateOrderScopedAttachmentKey(params)`, `normalizeChatMessageContent(params)`, `formatAttachmentSizeLabel(sizeBytes)`, `resolveChatPresenceLabel(params)`, `reconcileChatMessageList(current, incoming)`.
  - `src/lib/schema/orders.ts`: `orderMessagePreviewSchema` dengan field opsional nullable `attachmentKey`, `attachmentName`, `attachmentMime`, `attachmentSize`, `signedAttachmentUrl`.

- [ ] **Step 1: Write the failing tests for chat schemas, attachment prefix guard, and optimistic message reconciliation**

Buat `tests/chat.test.ts`:
```ts
import { describe, expect, test } from 'bun:test'
import {
  CHAT_HISTORY_PAGE_LIMIT,
  CHAT_WS_MAX_FRAME_BYTES,
  formatAttachmentSizeLabel,
  normalizeChatMessageContent,
  reconcileChatMessageList,
  sendOrderChatMessageInputSchema,
  validateOrderScopedAttachmentKey,
  wsClientEventSchema,
  wsServerEventSchema,
} from '@/lib/schema/chat'
import { orderMessagePreviewSchema } from '@/lib/schema/orders'

describe('Task 1: Isomorphic Chat Schemas, WS Protocol & R2 Key Guard', () => {
  test('validates order-scoped R2 attachment keys and rejects cross-order or delivery_final smuggling', () => {
    expect(CHAT_HISTORY_PAGE_LIMIT).toBe(50)
    expect(CHAT_WS_MAX_FRAME_BYTES).toBeGreaterThanOrEqual(16_384)

    expect(
      validateOrderScopedAttachmentKey({
        orderId: 'ord-1',
        messageType: 'image',
        attachmentKey: 'orders/ord-1/chat_image/cli-1/uuid-1-ruang.webp',
        attachmentMime: 'image/webp',
        attachmentSize: 128_000,
      }),
    ).toEqual({ valid: true })

    expect(
      validateOrderScopedAttachmentKey({
        orderId: 'ord-1',
        messageType: 'file',
        attachmentKey: 'orders/ord-1/chat_file/des-1/uuid-2-denah.pdf',
        attachmentMime: 'application/pdf',
        attachmentSize: 2_400_000,
      }),
    ).toEqual({ valid: true })

    // Cross-order injection must fail
    expect(
      validateOrderScopedAttachmentKey({
        orderId: 'ord-1',
        messageType: 'file',
        attachmentKey: 'orders/ord-OTHER/chat_file/cli-1/secret.pdf',
        attachmentMime: 'application/pdf',
        attachmentSize: 1200,
      }).valid,
    ).toBe(false)

    // Locked final delivery smuggling via chat must fail
    expect(
      validateOrderScopedAttachmentKey({
        orderId: 'ord-1',
        messageType: 'file',
        attachmentKey: 'orders/ord-1/delivery_final/des-1/final-master.zip',
        attachmentMime: 'application/zip',
        attachmentSize: 1_500_000,
      }).valid,
    ).toBe(false)

    // Wrong sub-purpose (image using chat_file or file path) must fail
    expect(
      validateOrderScopedAttachmentKey({
        orderId: 'ord-1',
        messageType: 'image',
        attachmentKey: 'orders/ord-1/chat_file/cli-1/photo.webp',
        attachmentMime: 'image/webp',
        attachmentSize: 20_000,
      }).valid,
    ).toBe(false)
  })

  test('normalizes blank captions for attachments, formats file sizes, and validates WS wire events', () => {
    expect(
      normalizeChatMessageContent({
        messageType: 'image',
        content: '   ',
        attachmentName: 'referensi-dapur.webp',
      }),
    ).toBe('Lampiran gambar: referensi-dapur.webp')

    expect(
      normalizeChatMessageContent({
        messageType: 'file',
        content: '',
        attachmentName: 'denah-rev1.pdf',
      }),
    ).toBe('Lampiran file: denah-rev1.pdf')

    expect(formatAttachmentSizeLabel(950)).toBe('950 B')
    expect(formatAttachmentSizeLabel(256_000)).toBe('250 KB')
    expect(formatAttachmentSizeLabel(3_145_728)).toBe('3.0 MB')

    expect(
      sendOrderChatMessageInputSchema.safeParse({
        orderId: 'ord-1',
        messageType: 'revision_note',
        content: 'Forged revision note',
      }).success,
    ).toBe(false)

    expect(
      wsClientEventSchema.safeParse({
        type: 'send_message',
        clientMessageId: 'tmp-1',
        messageType: 'text',
        content: 'Halo desainer',
      }).success,
    ).toBe(true)

    expect(
      wsServerEventSchema.safeParse({
        type: 'read_receipt',
        readerId: 'des-1',
        readAt: '2026-11-30T10:05:00.000Z',
        messageIds: ['msg-1', 'msg-2'],
      }).success,
    ).toBe(true)

    expect(
      orderMessagePreviewSchema.safeParse({
        id: 'msg-legacy',
        senderId: 'cli-1',
        senderName: 'Sinta',
        messageType: 'text',
        content: 'Kompatibel tanpa field lampiran',
        createdAt: '2026-11-30T10:00:00.000Z',
        readAt: null,
      }).success,
    ).toBe(true)
  })

  test('reconcileChatMessageList deduplicates optimistic messages by clientMessageId and canonical id', () => {
    const baseMsg = {
      id: 'tmp-1',
      clientMessageId: 'tmp-1',
      orderId: 'ord-1',
      senderId: 'cli-1',
      senderName: 'Sinta',
      messageType: 'text' as const,
      content: 'Halo',
      attachmentKey: null,
      attachmentName: null,
      attachmentMime: null,
      attachmentSize: null,
      signedAttachmentUrl: null,
      readAt: null,
      createdAt: '2026-11-30T10:00:00.000Z',
      deliveryStatus: 'sending' as const,
    }

    const persisted = {
      ...baseMsg,
      id: 'msg-db-1',
      deliveryStatus: 'sent' as const,
    }

    const afterAck = reconcileChatMessageList([baseMsg], persisted)
    expect(afterAck).toHaveLength(1)
    expect(afterAck[0]?.id).toBe('msg-db-1')
    expect(afterAck[0]?.deliveryStatus).toBe('sent')

    const afterBroadcast = reconcileChatMessageList(afterAck, persisted)
    expect(afterBroadcast).toHaveLength(1)
  })
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test tests/chat.test.ts`
Expected: FAIL because `@/lib/schema/chat` does not exist yet.

- [ ] **Step 3: Implement `src/lib/schema/chat.ts` and extend `orderMessagePreviewSchema` in `src/lib/schema/orders.ts`**

- Di `src/lib/schema/chat.ts`:
  - Ekspor konstanta `CHAT_HISTORY_PAGE_LIMIT = 50`, `CHAT_WS_MAX_FRAME_BYTES = 32_768`, `CHAT_WS_HEARTBEAT_MS = 25_000`, `CHAT_WS_RECONNECT_BASE_MS = 1_000`, `CHAT_WS_RECONNECT_MAX_MS = 15_000`, `CHAT_SENDABLE_MESSAGE_TYPES = ['text', 'image', 'file'] as const`.
  - Definisikan `getOrderChatMessagesInputSchema` (`orderId: z.string().trim().min(1)`, `beforeMessageId: z.string().trim().min(1).optional()`), `sendOrderChatMessageInputSchema` berbasis `chatMessageInputSchema` yang membatasi `messageType` ke `'text' | 'image' | 'file'` saja (menolak `'revision_note'` / `'system'` dari input langsung chat) serta `clientMessageId` opsional.
  - Definisikan `chatAttachmentMetadataSchema`, `chatMessageItemSchema` (seluruh kolom pesan + `senderName`, `signedAttachmentUrl`, opsional `clientMessageId`, `deliveryStatus?: 'sending' | 'sent' | 'failed'`), `orderChatSnapshotSchema` (`orderId`, `role`, `orderStatus`, `counterpartyOnline`, `designerLastSeenAt`, `unreadCount`, `messages`), `markOrderChatReadInputSchema`, `wsClientEventSchema`, `wsServerEventSchema`.
  - Implementasikan `validateOrderScopedAttachmentKey(params: { orderId: string; messageType: 'image' | 'file'; attachmentKey?: string | null; attachmentMime?: string | null; attachmentSize?: number | null }): { valid: boolean; reason?: string }`: memeriksa `isSafeObjectKey(key)`, prefix tepat `orders/${orderId}/chat_image/` (untuk `'image'`) atau `orders/${orderId}/chat_file/` (untuk `'file'`), MIME dalam `MEDIA_ALLOWED_IMAGE_MIMES` vs `MEDIA_ALLOWED_DOC_MIMES`, dan ukuran positif `<= MAX_IMAGE_UPLOAD_BYTES` / `MAX_DOC_UPLOAD_BYTES`.
  - Implementasikan `normalizeChatMessageContent`, `formatAttachmentSizeLabel`, `resolveChatPresenceLabel(params: { role: 'client' | 'designer'; counterpartyWsOnline: boolean; counterpartyHasWsSignal: boolean; designerLastSeenAt: string | null; now?: Date }): { online: boolean; label: string }` (ketika sinyal WS eksplisit `online: false` tiba, langsung menampilkan offline agar tidak tertahan jendela 5 menit `isDesignerOnline`), serta `reconcileChatMessageList` (mencocokkan `id` atau `clientMessageId` dan mempertahankan urutan kronologis `createdAt` + `id`).
- Di `src/lib/schema/orders.ts`:
  - Tambahkan field `.nullable().optional()` untuk `attachmentKey`, `attachmentName`, `attachmentMime`, `attachmentSize`, dan `signedAttachmentUrl` ke `orderMessagePreviewSchema`.

- [ ] **Step 4: Run tests and verify pass**

Run: `bun run lint && bun x tsc --noEmit && bun test tests/chat.test.ts tests/orders.test.ts`
Expected: PASS dengan 0 lint error, 0 TS error, dan seluruh test `chat.test.ts` + `orders.test.ts` hijau.

- [ ] **Step 5: Commit Task 1**

```bash
git add src/lib/schema/chat.ts src/lib/schema/orders.ts tests/chat.test.ts
git commit -m 'feat(chat): add isomorphic chat schemas, WS wire contracts, and R2 attachment validators'
```

---

### Task 2: Chat Domain Service, Presence, Read Receipts & Server Functions

**Files:**
- Create: `src/server/ws/chat-room-hub.ts`
- Create: `src/server/services/chat.ts`
- Create: `src/server/functions/chat.ts`
- Modify: `src/server/services/orders.ts:570-610,948-958`
- Test: `tests/chat.test.ts`

**Interfaces:**
- Consumes: `@/lib/schema/chat`, `@/lib/schema/domain`, `@/lib/schema/orders` (`resolveEffectiveOrderStatus`, `isTerminalOrderStatus`), `@/server/db/schema/index.ts`, `@/server/services/auth-guard.ts` (`requireAuthenticatedUser`), `@/server/services/media.ts` (`getPrivateAssetUrl` / `isR2Configured` via `r2.ts`).
- Produces:
  - `src/server/ws/chat-room-hub.ts`: `ChatPeerHandle`, `ChatRoomHub`, `createChatRoomHub()`, `orderChatRoomHub`.
  - `src/server/services/chat.ts`: `ChatError`, `ChatOrderParticipantRecord`, `ChatStoredMessageRecord`, `ChatServiceDeps`, `authorizeOrderChatParticipantLogic`, `getOrderChatMessagesLogic`, `persistOrderChatMessageLogic`, `markOrderChatReadLogic`, `touchChatParticipantPresenceLogic`, plus live helpers `authorizeOrderChatParticipant`, `getOrderChatMessages`, `sendOrderChatMessage`, `markOrderChatRead`.
  - `src/server/functions/chat.ts`: `getOrderChatMessagesFn`, `sendOrderChatMessageFn`, `markOrderChatReadFn`.

- [ ] **Step 1: Write the failing tests in `tests/chat.test.ts` for auth, R2 key security, terminal lock, unread read receipts, R2 fallback, and multi-tab hub**

Tambahkan suite `describe('Task 2: Chat Domain Service, Presence, Read Receipts & Multi-Tab Hub', ...)` pada `tests/chat.test.ts`:
- `authorizeOrderChatParticipantLogic` melempar `UNAUTHORIZED` (401) saat unauthenticated, `FORBIDDEN` (403) untuk non-peserta order, dan mengembalikan konteks peserta saat `clientId` atau `designerId` cocok.
- `persistOrderChatMessageLogic`:
  - Menerima pesan `text`, `image`, dan `file` valid, memperbarui `touchDesignerPresence` saat pengirim adalah designer (dan TIDAK memanggil update ke `orders.updatedAt`), serta menerbitkan `message_new` melalui `ChatRoomHub`.
  - **Review Focus #1:** Menolak `403 FORBIDDEN` ketika `attachmentKey` mengarah ke order lain (`orders/ord-99/chat_file/...`), `delivery_final` (`orders/ord-1/delivery_final/...`), atau path traversal.
  - Menolak `409 CONFLICT` saat status efektif pesanan bersifat terminal (`cancelled`, `completed`, `expired`, `declined`, `rejected`, `payment_expired`).
- `getOrderChatMessagesLogic`:
  - **Review Focus #5:** Saat `isR2Configured()` mengembalikan `false`, pesan tipe `'image'` dan `'file'` tetap dikembalikan utuh dengan `signedAttachmentUrl: null` tanpa gagal. Saat R2 aktif, hanya `'image'` yang diberi `signedAttachmentUrl`.
- `markOrderChatReadLogic`:
  - **Review Focus #3:** Hanya menandai `readAt` pesan lawan bicara (`senderId !== viewer.id`), mempertahankan `readAt === null` untuk pesan milik pembaca sendiri, dan mem-broadcast event `read_receipt`.
- `ChatRoomHub` multi-tab:
  - Registrasi 2 peer untuk `userId` yang sama pada `orderId` yang sama mempertahankan `isUserOnlineInRoom(orderId, userId) === true` saat peer pertama lepas; hanya menjadi `false` setelah peer kedua lepas.
- Verifikasi isolasi bundle bahwa `src/server/functions/chat.ts` tidak meng-import langsung `db`, `env`, atau `@/server/services/chat.ts` di level atas (hanya dynamic import dalam handler) dan mengekspor 3 fungsi (`getOrderChatMessagesFn`, `markOrderChatReadFn`, `sendOrderChatMessageFn`).

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test tests/chat.test.ts`
Expected: FAIL because `chat-room-hub.ts`, `services/chat.ts`, and `functions/chat.ts` do not exist yet.

- [ ] **Step 3: Implement `src/server/ws/chat-room-hub.ts`, `src/server/services/chat.ts`, `src/server/functions/chat.ts`, and update `messagesPreview` in `src/server/services/orders.ts`**

- Di `src/server/ws/chat-room-hub.ts`:
  - `ChatPeerHandle`: `{ id: string; sendText: (payload: string) => void }`.
  - `ChatRoomHub` mengelola `Map<orderId, Map<userId, Map<peerId, ChatPeerHandle>>>`.
  - Method: `join(orderId, userId, peer): { isFirstUserConnection: boolean }`, `leave(orderId, userId, peerId): { isLastUserConnection: boolean }`, `isUserOnlineInRoom(orderId, userId): boolean`, `broadcastToOrder(orderId, event: WsServerEvent): void` (menangkap error pada socket tertutup secara aman agar satu peer drop tidak menggagalkan peer lain).
- Di `src/server/services/chat.ts`:
  - `ChatError` (`UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `BAD_REQUEST`, `CONFLICT`).
  - `authorizeOrderChatParticipantLogic` mengevaluasi `resolveEffectiveOrderStatus` (mendukung status `applied` 48h, `offered` 24h, dan `awaiting_payment` 24h tanpa menulis ulang `orders.updatedAt`).
  - `getOrderChatMessagesLogic` membaca `messages` kronologis (`limit = 50`, `asc`), menandatangani URL pratinjau R2 untuk `messageType === 'image'` bila `isR2Configured()` aktif (dengan `try/catch` aman jika signing gagal), membaca status online room via `roomHub.isUserOnlineInRoom` dan `designerLastSeenAt`, serta mengembalikan `orderChatSnapshotSchema.parse(...)`.
  - `persistOrderChatMessageLogic` memvalidasi input, menolak `revision_note`/`system` & status terminal (`isTerminalOrderStatus`), memvalidasi `validateOrderScopedAttachmentKey` untuk `'image'` & `'file'`, memanggil `deps.insertMessage(...)`, menyegarkan `lastSeenAt` jika pengirim `designer`, dan menyiarkan `message_new` ke `roomHub` bila belum dikirim via WS langsung (atau melalui return value ke WS handler).
  - `markOrderChatReadLogic` memanggil `deps.markUnreadMessagesAsRead(orderId, viewer.id, now, upToMessageId)`, dan bila `updatedMessageIds.length > 0`, menyiarkan `{ type: 'read_receipt', readerId: viewer.id, readAt: now.toISOString(), messageIds }` ke `roomHub`.
  - `touchChatParticipantPresenceLogic(userId, role, now, deps)` memperbarui `designer_profiles.lastSeenAt = now` secara langsung tanpa throttle 60 detik saat event WS `open`/`close`/`send_message` agar timestamp terakhir aktif selalu akurat.
  - Pastikan semua operasi pesan tidak mengubah `orders.updatedAt`.
- Di `src/server/services/orders.ts`:
  - Tambahkan kolom `attachmentKey`, `attachmentName`, `attachmentMime`, `attachmentSize` pada query `messageRows` di `getOrderDetailSnapshot` dan `map` ke `messagesPreview` di `getOrderDetailLogic`.
- Di `src/server/functions/chat.ts`:
  - Ekspor `getOrderChatMessagesFn` (validator `getOrderChatMessagesInputSchema`), `sendOrderChatMessageFn` (validator `sendOrderChatMessageInputSchema`), dan `markOrderChatReadFn` (validator `markOrderChatReadInputSchema`) memakai dynamic import untuk `@tanstack/react-start/server`, `auth-guard.ts`, dan `services/chat.ts`.

- [ ] **Step 4: Run tests and checks to verify pass**

Run: `bun run lint && bun x tsc --noEmit && bun test tests/chat.test.ts tests/orders.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit Task 2**

```bash
git add src/server/ws/chat-room-hub.ts src/server/services/chat.ts src/server/functions/chat.ts src/server/services/orders.ts tests/chat.test.ts
git commit -m 'feat(chat): implement DI chat service, multi-tab room hub, read receipts, and server functions'
```

---

### Task 3: Nitro WebSocket Route Handler, Auth Upgrade & Vite Config

**Files:**
- Modify: `vite.config.ts:1-23`
- Create: `src/server/ws/order-chat.ts`
- Test: `tests/chat.test.ts`

**Interfaces:**
- Consumes: `nitro` (`defineWebSocketHandler`), `@/lib/schema/chat` (`CHAT_WS_MAX_FRAME_BYTES`, `wsClientEventSchema`, `WsServerEvent`), `@/server/env.ts` (`getServerEnv`), `@/server/services/auth-guard.ts` (`getSessionUserLogic`), `@/server/services/chat.ts` (`authorizeOrderChatParticipantLogic`, `persistOrderChatMessageLogic`, `markOrderChatReadLogic`, `touchChatParticipantPresenceLogic`, `ChatError`), `@/server/ws/chat-room-hub.ts` (`orderChatRoomHub`).
- Produces: `createOrderChatWsHooks(deps)` dan `export default defineWebSocketHandler(createOrderChatWsHooks())` terpasang pada `/api/ws/orders` di `vite.config.ts`.

- [ ] **Step 1: Write the failing tests in `tests/chat.test.ts` for WebSocket `upgrade`, `open`, `message`, and `close` hooks**

Tambahkan suite `describe('Task 3: Nitro WebSocket Handler, Auth & Lifecycle', ...)` di `tests/chat.test.ts`:
- **Review Focus #2:** `hooks.upgrade(request)`:
  - Menolak `400` jika query `?orderId` kosong.
  - Menolak `403` jika header `Origin` berasal dari domain asing (`https://evil.example`) dibanding host request / `BETTER_AUTH_URL`.
  - Menolak `401` jika `getSession` null dan `403` jika `user.role` null atau `user.id` bukan peserta order (`clientId`/`designerId`).
  - Menerima upgrade dan mengembalikan `context: { userId, userName, userRole, orderId, counterpartyUserId }` saat valid + same-origin.
- `hooks.open(peer)`: men-subscribe topic `order:${orderId}`, mendaftarkan peer di `roomHub`, memanggil `markRead` saat open, mengirim event `connected`, dan menyiarkan `presence` `{ online: true }`.
- `hooks.message(peer, message)`:
  - Menolak payload melebihi `CHAT_WS_MAX_FRAME_BYTES` atau JSON tak valid dengan event `{ type: 'error', code: 'BAD_REQUEST' }`.
  - Untuk `send_message`, memanggil `persistMessage` lalu mengirim `message_ack` ke pengirim dan menyiarkan `message_new` ke room.
  - Untuk `mark_read`, menandai terbaca dan menyiarkan `read_receipt`.
  - Untuk `ping`, membalas `pong`.
- **Review Focus #3:** `hooks.close(peer)`: menghapus peer dari `roomHub`; saat masih ada peer lain dari `userId` yang sama, TIDAK memancarkan `online: false`; saat peer terakhir keluar, memperbarui `lastSeenAt` designer dan memancarkan `presence` `{ online: false }`.
- Memastikan konfigurasi `vite.config.ts` berisi `websocket: true` dan route `'/api/ws/orders'`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test tests/chat.test.ts`
Expected: FAIL because `src/server/ws/order-chat.ts` and `vite.config.ts` WS config do not exist yet.

- [ ] **Step 3: Implement `src/server/ws/order-chat.ts` and enable Nitro WebSockets in `vite.config.ts`**

- Di `vite.config.ts`:
  ```ts
  import { fileURLToPath } from 'node:url'
  // ...
  nitro({
    features: { websocket: true },
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
    routes: {
      '/api/ws/orders': './src/server/ws/order-chat.ts',
    },
    rollupConfig: { external: [/^@sentry\//] },
  }),
  ```
- Di `src/server/ws/order-chat.ts`:
  - Definisikan `isAllowedWsOrigin(request: Request, appBaseUrl?: string): boolean` (mengizinkan bila `origin` kosong pada klien non-browser atau cocok dengan `new URL(request.url).origin` atau `new URL(appBaseUrl).origin`).
  - Implementasikan `createOrderChatWsHooks(deps?)`:
    - `upgrade(request)`: validasi `Origin` & `orderId`, autentikasi user (`getSessionUserLogic`), otorisasi peserta (`authorizeOrderChatParticipantLogic`), lempar `new Response(msg, { status })` pada kegagalan, atau kembalikan `{ context }`.
    - `open(peer)`: baca context peer secara aman; daftarkan ke `roomHub.join(orderId, userId, handle)`; panggil `peer.subscribe(\`order:${orderId}\`)`; jika `userRole === 'designer'`, segarkan `lastSeenAt`; kirim `{ type: 'connected', ... }`; panggil `markRead` otomatis dan broadcast `{ type: 'presence', online: true }` bila transisi offline -> online.
    - `message(peer, message)`: cek panjang text UTF-8 `<= CHAT_WS_MAX_FRAME_BYTES`; parse JSON & validasi `wsClientEventSchema`; proses `send_message`, `mark_read`, `ping` dan kirim `error` dengan `clientMessageId` jika `ChatError` dilempar agar UI dapat menandai gagal tanpa memutus socket.
    - `close(peer)`: keluarkan peer via `roomHub.leave`, dan bila `isLastUserConnection`, perbarui `lastSeenAt` (designer) dan broadcast `{ type: 'presence', online: false, lastSeenAt }`.
    - `error(peer)`: log error ringan tanpa membocorkan kredensial/PII dan lakukan cleanup bila perlu.
  - Export default `defineWebSocketHandler(createOrderChatWsHooks())`.

- [ ] **Step 4: Run tests, type check, lint, and production Nitro build**

Run: `bun run lint && bun x tsc --noEmit && bun test tests/chat.test.ts && bun run build`
Expected: PASS seluruh test dan `bun run build` berhasil membundel route WebSocket ke `.output/server/index.mjs` tanpa unresolved alias `@/`.

- [ ] **Step 5: Commit Task 3**

```bash
git add vite.config.ts src/server/ws/order-chat.ts tests/chat.test.ts
git commit -m 'feat(chat): enable Nitro WebSocket support and add /api/ws/orders room handler'
```

---

### Task 4: Client R2 Chat Uploader, Real-Time WebSocket Hook & Chat Subcomponents

**Files:**
- Create: `src/lib/media/chat-upload.ts`
- Create: `src/components/chat/use-order-chat.ts`
- Create: `src/components/chat/chat-message-item.tsx`
- Create: `src/components/chat/chat-composer.tsx`
- Test: `tests/chat.test.ts`

**Interfaces:**
- Consumes: `@/lib/media/image-compress` (`compressImageToWebp`, `uploadFileToPresignedPutUrl`), `@/lib/schema/media` (`MEDIA_ALLOWED_IMAGE_MIMES`, `MEDIA_ALLOWED_DOC_MIMES`, `MAX_IMAGE_UPLOAD_BYTES`, `MAX_DOC_UPLOAD_BYTES`), `@/lib/schema/chat`, `@/server/functions/media` (`requestUploadUrlFn`, `getPrivateAssetUrlFn`), `@/server/functions/chat` (`getOrderChatMessagesFn`, `sendOrderChatMessageFn`, `markOrderChatReadFn`).
- Produces:
  - `src/lib/media/chat-upload.ts`: `StagedChatAttachment`, `uploadChatAttachment(params)`.
  - `src/components/chat/use-order-chat.ts`: `UseOrderChatOptions`, `UseOrderChatResult`, `buildOrderChatWsUrl(orderId, locationLike)`, `useOrderChat(options)`.
  - `src/components/chat/chat-message-item.tsx`: `ChatMessageItemBubbleProps`, `ChatMessageItemBubble` (`{ message, isOwn, orderId, onRetryFailed, onDownloadAttachment }`).
  - `src/components/chat/chat-composer.tsx`: `ChatComposerProps`, `ChatComposer` (`{ orderId, isLocked, lockReason, isSending, onSend, onUploadAttachment }`).

- [ ] **Step 1: Write the failing tests in `tests/chat.test.ts` for client R2 attachment routing and UI subcomponents**

Tambahkan suite `describe('Task 4: Client R2 Chat Upload, Hook Helpers & Chat UI Components', ...)` di `tests/chat.test.ts`:
- **Review Focus #5:** `uploadChatAttachment`:
  - Memanggil `compressImageToWebp` dan mengunggah `purpose: 'chat_image'` (`image/webp`) saat `kind: 'image'` menerima `image/jpeg`/`image/png`.
  - TIDAK memanggil kompresi gambar saat `kind: 'file'` menerima `application/pdf` atau `application/zip`, dan mengunggah file **utuh** (`purpose: 'chat_file'`, tipe MIME asli).
  - Menolak file melebihi `MAX_IMAGE_UPLOAD_BYTES` (10 MB) atau `MAX_DOC_UPLOAD_BYTES` (25 MB) atau MIME tidak diizinkan dengan pesan error Bahasa Indonesia yang jelas.
- `buildOrderChatWsUrl('ord-1', { protocol: 'https:', host: 'ruangdesain.app' })` menghasilkan `'wss://ruangdesain.app/api/ws/orders?orderId=ord-1'`, dan `http:` menghasilkan `ws://...`.
- Render statis `ChatMessageItemBubble` untuk tipe `text`, `image` (pratinjau gambar + fallback saat URL privat belum aktif), `file` (`FileTextIcon` + ukuran + tombol *"Unduh"*), `revision_note` (*"Catatan Revisi"*), dan `system`, serta indikator *"Dibaca"* vs *"Terkirim"* tanpa emoji.
- Render statis `ChatComposer` dalam mode aktif (*"Tulis pesan..."*, tombol kirim gambar & file) vs mode terminal (`isLocked = true` menampilkan *"Percakapan ditutup"* tanpa textarea aktif).

- [ ] **Step 2: Run tests to verify they fail**

Run: `bun test tests/chat.test.ts`
Expected: FAIL because `chat-upload.ts`, `use-order-chat.ts`, `chat-message-item.tsx`, and `chat-composer.tsx` do not exist yet.

- [ ] **Step 3: Implement `chat-upload.ts`, `use-order-chat.ts`, `chat-message-item.tsx`, and `chat-composer.tsx`**

- Di `src/lib/media/chat-upload.ts`:
  - `StagedChatAttachment`: `{ kind: 'image' | 'file'; attachmentKey: string; attachmentName: string; attachmentMime: string; attachmentSize: number; localPreviewUrl?: string | null }`.
  - `uploadChatAttachment(params)` menerima opsional `deps` untuk testability (`compress`, `requestPutUrl`, `putBlob`); validasi ukuran/MIME sebelum sign URL; kompresi ke WebP hanya bila `kind === 'image'`.
- Di `src/components/chat/use-order-chat.ts`:
  - `buildOrderChatWsUrl(orderId, locationLike)` menentukan `wss:`/`ws:` aman.
  - Hook `useOrderChat`:
    - `useQuery({ queryKey: ['order-chat', orderId], queryFn: () => getOrderChatMessagesFn({ data: { orderId } }), initialData: initialSnapshot, staleTime: 30_000 })`.
    - Koneksi `WebSocket` di `useEffect` (client-only): menangani `connected`, `message_ack`, `message_new`, `read_receipt`, `presence`, `pong`, `error`, plus ping interval `CHAT_WS_HEARTBEAT_MS`, reconnect backoff eksponensial + invalidasi query saat reconnect.
    - `sendMessage`: buat objek optimistik `deliveryStatus: 'sending'` via `clientMessageId = crypto.randomUUID()`, perbarui cache query segera via `reconcileChatMessageList`, kirim via WS jika `ws.readyState === WebSocket.OPEN` atau fallback via `sendOrderChatMessageFn`, dan tangani gagal dengan `deliveryStatus: 'failed'` + fungsi `retryMessage(clientMessageId)`.
    - Memanggil `onUnreadCountChange?.(count)` ketika jumlah pesan belum dibaca berubah atau `read_receipt` diterima.
- Di `src/components/chat/chat-message-item.tsx`:
  - Pakai komponen UI standar (`Badge`, `Button`, `AspectRatio`, token Tailwind standar tanpa warna mentah/arbitrary values dan tanpa emoji).
  - Untuk lampiran `file` dan `image` (jika perlu refresh URL), panggil `getPrivateAssetUrlFn({ data: { objectKey, orderId } })` saat tombol *"Unduh Lampiran"* atau *"Buka Gambar"* diklik.
- Di `src/components/chat/chat-composer.tsx`:
  - Kontrol `Textarea` + tombol ikon `ImagePlusIcon` (input gambar tersembunyi) & `PaperclipIcon` (input dokumen PDF/ZIP tersembunyi) + chip pratinjau lampiran terunggah + status upload + tombol kirim `SendIcon`.
  - Patuhi seluruh rule `@shadcn/lint` dan Base UI (tanpa `asChild`, tanpa arbitrary classes).

- [ ] **Step 4: Run tests, lint, and type check**

Run: `bun run lint && bun x tsc --noEmit && bun test tests/chat.test.ts`
Expected: PASS dengan 0 `@shadcn/lint` warning/error.

- [ ] **Step 5: Commit Task 4**

```bash
git add src/lib/media/chat-upload.ts src/components/chat/use-order-chat.ts src/components/chat/chat-message-item.tsx src/components/chat/chat-composer.tsx tests/chat.test.ts
git commit -m 'feat(chat): add R2 chat upload helpers, real-time WS hook, and Base UI chat subcomponents'
```

---

### Task 5: Integrate Panel Chat into `/orders/$orderId`, Live Unread Sync & Final Verification

**Files:**
- Modify: `src/components/orders/order-chat-panel.tsx:1-106`
- Modify: `src/components/orders/order-detail-view.tsx:80-119`
- Modify: `src/components/orders/order-timeline.tsx:16-20,124-170`
- Modify: `tests/orders.test.ts:770-780,1074-1180`
- Modify: `TASK.md:102-110`
- Test: `tests/chat.test.ts` & full suite

**Interfaces:**
- Consumes: `src/components/chat/*`, `@/lib/schema/orders` (`isTerminalOrderStatus`), `@/lib/schema/chat`.
- Produces: Panel chat interaktif penuh pada `/orders/$orderId` (`#order-chat`) tanpa memecah route baru dan tanpa menampilkan `BottomNavigation`.

- [ ] **Step 1: Write the failing integration test in `tests/chat.test.ts` for integrated `OrderChatPanel`, `OrderDetailView`, and `TASK.md` alignment**

Tambahkan suite `describe('Task 5: /orders/$orderId Integrated Chat Workspace', ...)` di `tests/chat.test.ts`:
- Merender `OrderDetailView` dengan `QueryClientProvider`, `RouterContextProvider`, dan `TooltipProvider`:
  - Menampilkan `#order-chat`, *presence dot* online/offline (`Online` / *terakhir dilihat*), tombol pilih gambar WebP & file PDF/ZIP, daftar gelembung pesan (termasuk preview gambar/file R2), serta menjaga kanvas `max-w-4xl` tanpa `BottomNavigation`.
  - Memastikan saat status pesanan terminal (`completed` / `cancelled`), `OrderChatPanel` menampilkan mode baca-saja (*"Percakapan ditutup"*) namun riwayat pesan & unduhan file tetap tersedia.
  - Memastikan tidak ada route `/chat` mandiri pada struktur `src/routes/`.

- [ ] **Step 2: Run tests to verify fail**

Run: `bun test tests/chat.test.ts`
Expected: FAIL because `OrderChatPanel` still renders the Phase 6 placeholder copy without composer or real attachment UI.

- [ ] **Step 3: Upgrade `OrderChatPanel`, wire props in `OrderDetailView` & `OrderTimeline`, update `renderOrdersWithRouter` with `QueryClientProvider`, and check off Fase 8 in `TASK.md`**

- Di `src/components/orders/order-chat-panel.tsx`:
  - Perluas `OrderChatPanelProps`: pertahankan prop lama (`role`, `designerName`, `clientName`, `designerLastSeenAt`, `unreadCount`, `messagesPreview`) dan tambahkan `orderId: string`, `viewerUserId: string`, `orderStatus: OrderStatus`, `onUnreadCountChange?: (count: number) => void`.
  - Hubungkan `useOrderChat`, `role="log"` container scrollable (`max-h-96 overflow-y-auto`), header status koneksi WS & presence counterparty (untuk Client maupun Designer saat counterparty terhubung live), daftar `ChatMessageItemBubble`, dan `ChatComposer`.
  - Sediakan scroll-to-bottom otomatis saat pesan baru muncul atau setelah kirim.
- Di `src/components/orders/order-detail-view.tsx` & `src/components/orders/order-timeline.tsx`:
  - Simpan `liveUnreadCount` state yang tersinkronisasi dengan `data.unreadCount` dan diteruskan ke `OrderTimeline` (`unreadCountOverride`) serta `OrderChatPanel` (`onUnreadCountChange`).
  - Kirim `orderId={data.order.id}`, `viewerUserId={viewer.id}`, dan `orderStatus={data.effectiveStatus}` ke `OrderChatPanel`.
- Di `tests/orders.test.ts`:
  - Perbarui `renderOrdersWithRouter` untuk membungkus tree dengan `QueryClientProvider` (`new QueryClient()`) seperti pola di `tests/payments.test.ts` agar uji `/orders/$orderId` bekerja mulus dengan `useOrderChat`.
- Di `TASK.md`:
  - Centang 5 item Fase 8 (`[x]`) setelah seluruh verifikasi akhir lolos.

- [ ] **Step 4: Run complete verification suite and client bundle isolation check**

Run:
```bash
bun run db:generate && bun run lint && bun x tsc --noEmit && bun test && bun run build && if rg -q "DOKU_SECRET_KEY|DOKU_CLIENT_ID|NEON_DATABASE_URL|@neondatabase/serverless|R2_SECRET_ACCESS_KEY" .output/public/assets/*.js; then echo "LEAK_FOUND"; exit 1; else echo "CLIENT_BUNDLE_CLEAN"; fi
```
Expected: Seluruh command exit 0, `bun test` 100% pass (termasuk seluruh test Fase 0–8), `bun run build` selesai bersih, dan `CLIENT_BUNDLE_CLEAN`.

- [ ] **Step 5: Commit Task 5**

```bash
git add src/components/orders/order-chat-panel.tsx src/components/orders/order-detail-view.tsx src/components/orders/order-timeline.tsx tests/orders.test.ts tests/chat.test.ts TASK.md
git commit -m 'feat(chat): integrate WebSocket chat and R2 attachments into /orders/$orderId workspace'
```

---

## Verification Checklist (Post-Completion)

1. `bun run db:generate` — nol perubahan skema tak terduga.
2. `bun run lint` — 0 error di ESLint dan seluruh 6 rule `@shadcn/lint`.
3. `bun x tsc --noEmit` — 0 TypeScript error (memeriksa `vite.config.ts`, Nitro route `/api/ws/orders`, client & server modules, dan tests).
4. `bun test` — seluruh file uji (Fase 0–8) hijau tanpa test yang di-skip.
5. `bun run build` — build Vite + Nitro SSR + route WebSocket (`/api/ws/orders`) sukses dan `.output/public/assets/*.js` bebas secret/server code.
6. Verifikasi manual opsional di `bun run dev`: dua browser/sesi berbeda (Client & Designer) membuka `/orders/<id>`, mengirim pesan teks, gambar WebP, dan PDF utuh lewat R2, melihat *read receipt* & presence real-time.
