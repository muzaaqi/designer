import { describe, expect, test } from 'bun:test'
import {
  CHAT_HISTORY_PAGE_LIMIT,
  CHAT_WS_MAX_FRAME_BYTES,
  formatAttachmentSizeLabel,
  normalizeChatMessageContent,
  reconcileChatMessageList,
  resolveChatPresenceLabel,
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

    // Wrong sub-purpose (image using chat_file path) must fail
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

    const now = new Date('2026-11-30T10:05:00.000Z')
    const justDisconnected = resolveChatPresenceLabel({
      role: 'client',
      counterpartyWsOnline: false,
      counterpartyHasWsSignal: true,
      designerLastSeenAt: '2026-11-30T10:04:50.000Z',
      now,
    })
    expect(justDisconnected.online).toBe(false)
    expect(justDisconnected.label).toContain('Offline')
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
