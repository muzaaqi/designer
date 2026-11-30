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

describe('Task 2: Chat Domain Service, Presence, Read Receipts & Multi-Tab Hub', () => {
  const clientUser = {
    id: 'cli-1',
    name: 'Sinta Client',
    email: 'sinta@example.com',
    image: null,
    role: 'client' as const,
  }
  const designerUser = {
    id: 'des-1',
    name: 'Nadia Studio',
    email: 'nadia@example.com',
    image: null,
    role: 'designer' as const,
  }
  const outsiderUser = {
    id: 'usr-other',
    name: 'Orang Luar',
    email: 'outsider@example.com',
    image: null,
    role: 'client' as const,
  }
  const baseNow = new Date('2026-11-30T10:00:00.000Z')

  const baseOrderRecord = (overrides?: Partial<{
    status: 'applied' | 'offered' | 'consultation' | 'completed' | 'cancelled'
    createdAt: Date
    updatedAt: Date
    paymentExpiresAt: Date | null
    activeOfferExpiresAt: Date | null
  }>) => ({
    id: 'ord-1',
    clientId: 'cli-1',
    clientName: 'Sinta Client',
    designerId: 'des-1',
    designerName: 'Nadia Studio',
    designerLastSeenAt: new Date('2026-11-30T09:58:00.000Z'),
    status: overrides?.status ?? ('consultation' as const),
    paymentExpiresAt: overrides?.paymentExpiresAt ?? null,
    activeOfferExpiresAt: overrides?.activeOfferExpiresAt ?? null,
    createdAt: overrides?.createdAt ?? new Date('2026-11-30T08:00:00.000Z'),
    updatedAt: overrides?.updatedAt ?? new Date('2026-11-30T09:00:00.000Z'),
  })

  test('authorizeOrderChatParticipantLogic rejects unauthenticated and outsider callers', async () => {
    const { authorizeOrderChatParticipantLogic } = await import(
      '@/server/services/chat'
    )

    await expect(
      authorizeOrderChatParticipantLogic(null, 'ord-1', {
        isDbConfigured: () => true,
        loadOrderParticipant: async () => baseOrderRecord(),
      }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED', statusCode: 401 })

    await expect(
      authorizeOrderChatParticipantLogic(outsiderUser, 'ord-1', {
        isDbConfigured: () => true,
        loadOrderParticipant: async () => baseOrderRecord(),
      }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 })

    const authorized = await authorizeOrderChatParticipantLogic(
      clientUser,
      'ord-1',
      {
        isDbConfigured: () => true,
        loadOrderParticipant: async () => baseOrderRecord(),
        now: () => baseNow,
      },
    )
    expect(authorized.counterpartyUserId).toBe('des-1')
    expect(authorized.viewerRole).toBe('client')
  })

  test('persistOrderChatMessageLogic saves messages, refreshes designer lastSeenAt, enforces R2 prefix guard, and blocks terminal orders', async () => {
    const { persistOrderChatMessageLogic } = await import(
      '@/server/services/chat'
    )
    const { createChatRoomHub } = await import('@/server/ws/chat-room-hub')

    const hub = createChatRoomHub()
    const receivedFrames: string[] = []
    hub.join('ord-1', 'cli-1', {
      id: 'peer-cli',
      sendText: (payload) => {
        receivedFrames.push(payload)
      },
    })

    let touchedDesignerId: string | null = null

    const sentText = await persistOrderChatMessageLogic(
      designerUser,
      {
        orderId: 'ord-1',
        clientMessageId: 'tmp-d1',
        messageType: 'text',
        content: 'Halo Sinta, revisi layout siap didiskusikan.',
      },
      {
        isDbConfigured: () => true,
        loadOrderParticipant: async () => baseOrderRecord(),
        insertMessage: async (row) => ({
          id: 'msg-1',
          orderId: row.orderId,
          senderId: row.senderId,
          messageType: row.messageType,
          content: row.content,
          attachmentKey: row.attachmentKey,
          attachmentName: row.attachmentName,
          attachmentMime: row.attachmentMime,
          attachmentSize: row.attachmentSize,
          readAt: null,
          createdAt: baseNow,
        }),
        touchDesignerLastSeen: async (designerId) => {
          touchedDesignerId = designerId
        },
        roomHub: hub,
        isR2Configured: () => false,
        now: () => baseNow,
      },
    )

    expect(sentText.id).toBe('msg-1')
    expect(sentText.clientMessageId).toBe('tmp-d1')
    expect(touchedDesignerId as unknown as string).toBe('des-1')
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    expect(
      readFileSync(
        resolve(process.cwd(), 'src/server/services/chat.ts'),
        'utf8',
      ),
    ).not.toContain('.update(orders)')
    expect(receivedFrames).toHaveLength(1)
    expect(JSON.parse(receivedFrames[0] ?? '{}')).toMatchObject({
      type: 'message_new',
      message: { id: 'msg-1', senderId: 'des-1' },
    })

    // Cross-order R2 key injection -> 403 FORBIDDEN (Review Focus #1)
    await expect(
      persistOrderChatMessageLogic(
        clientUser,
        {
          orderId: 'ord-1',
          messageType: 'file',
          content: 'Denah lain',
          attachmentKey: 'orders/ord-999/chat_file/cli-1/rahasia.pdf',
          attachmentName: 'rahasia.pdf',
          attachmentMime: 'application/pdf',
          attachmentSize: 2048,
        },
        {
          isDbConfigured: () => true,
          loadOrderParticipant: async () => baseOrderRecord(),
        },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 })

    // Locked delivery_final smuggling -> 403 FORBIDDEN (Review Focus #1)
    await expect(
      persistOrderChatMessageLogic(
        clientUser,
        {
          orderId: 'ord-1',
          messageType: 'file',
          content: 'Curi master final',
          attachmentKey: 'orders/ord-1/delivery_final/des-1/master.zip',
          attachmentName: 'master.zip',
          attachmentMime: 'application/zip',
          attachmentSize: 4096,
        },
        {
          isDbConfigured: () => true,
          loadOrderParticipant: async () => baseOrderRecord(),
        },
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 })

    // Terminal orders lock new messages cleanly
    await expect(
      persistOrderChatMessageLogic(
        clientUser,
        {
          orderId: 'ord-1',
          messageType: 'text',
          content: 'Masih bisa kirim?',
        },
        {
          isDbConfigured: () => true,
          loadOrderParticipant: async () =>
            baseOrderRecord({ status: 'completed' }),
        },
      ),
    ).rejects.toMatchObject({ code: 'CONFLICT', statusCode: 409 })
  })

  test('getOrderChatMessagesLogic degrades safely when R2 is unconfigured and markOrderChatReadLogic updates counterparty messages only', async () => {
    const { getOrderChatMessagesLogic, markOrderChatReadLogic } = await import(
      '@/server/services/chat'
    )
    const { createChatRoomHub } = await import('@/server/ws/chat-room-hub')

    const hub = createChatRoomHub()
    const broadcasts: string[] = []
    const broadcastsTab2: string[] = []
    hub.join('ord-1', 'des-1', {
      id: 'peer-des-1',
      sendText: (payload) => {
        broadcasts.push(payload)
      },
    })
    hub.join('ord-1', 'des-1', {
      id: 'peer-des-2',
      sendText: (payload) => {
        broadcastsTab2.push(payload)
      },
    })

    // Multi-tab leave check (Review Focus #3)
    expect(hub.leave('ord-1', 'des-1', 'peer-des-1')).toEqual({
      isLastUserConnection: false,
    })
    expect(hub.isUserOnlineInRoom('ord-1', 'des-1')).toBe(true)

    const snapshotNoR2 = await getOrderChatMessagesLogic(
      clientUser,
      { orderId: 'ord-1' },
      {
        isDbConfigured: () => true,
        loadOrderParticipant: async () => baseOrderRecord(),
        loadMessages: async () => [
          {
            id: 'msg-img',
            orderId: 'ord-1',
            senderId: 'des-1',
            messageType: 'image',
            content: 'Konsep moodboard',
            attachmentKey: 'orders/ord-1/chat_image/des-1/mood.webp',
            attachmentName: 'mood.webp',
            attachmentMime: 'image/webp',
            attachmentSize: 95_000,
            readAt: null,
            createdAt: baseNow,
          },
          {
            id: 'msg-file',
            orderId: 'ord-1',
            senderId: 'cli-1',
            messageType: 'file',
            content: 'PDF ukuran',
            attachmentKey: 'orders/ord-1/chat_file/cli-1/spec.pdf',
            attachmentName: 'spec.pdf',
            attachmentMime: 'application/pdf',
            attachmentSize: 150_000,
            readAt: null,
            createdAt: baseNow,
          },
        ],
        countUnreadMessages: async () => 1,
        isR2Configured: () => false,
        signGetUrl: async () => {
          throw new Error('Should not sign when R2 disabled')
        },
        roomHub: hub,
        now: () => baseNow,
      },
    )

    expect(snapshotNoR2.counterpartyOnline).toBe(true)
    expect(snapshotNoR2.unreadCount).toBe(1)
    expect(snapshotNoR2.messages[0]?.signedAttachmentUrl).toBeNull()
    expect(snapshotNoR2.messages[1]?.signedAttachmentUrl).toBeNull()

    // Mark read only marks counterparty messages (senderId !== reader)
    const messageStore = [
      { id: 'msg-img', senderId: 'des-1', readAt: null as Date | null },
      { id: 'msg-own', senderId: 'cli-1', readAt: null as Date | null },
    ]
    const receipt = await markOrderChatReadLogic(
      clientUser,
      { orderId: 'ord-1' },
      {
        isDbConfigured: () => true,
        loadOrderParticipant: async () => baseOrderRecord(),
        markUnreadMessagesAsRead: async (_orderId, readerId, now) => {
          const updatedIds: string[] = []
          for (const row of messageStore) {
            if (row.senderId !== readerId && !row.readAt) {
              row.readAt = now
              updatedIds.push(row.id)
            }
          }
          return updatedIds
        },
        roomHub: hub,
        now: () => baseNow,
      },
    )

    expect(receipt.messageIds).toEqual(['msg-img'])
    expect(messageStore[0]?.readAt?.toISOString()).toBe(baseNow.toISOString())
    expect(messageStore[1]?.readAt).toBeNull()
    expect(broadcasts).toHaveLength(0)
    expect(
      broadcastsTab2.some((raw) => raw.includes('"type":"read_receipt"')),
    ).toBe(true)
  })

  test('isolates server-only imports in src/server/functions/chat.ts', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const fnSource = readFileSync(
      resolve(process.cwd(), 'src/server/functions/chat.ts'),
      'utf8',
    )
    const staticImports =
      fnSource.match(/^import\s+[\s\S]*?from\s+['"][^'"]+['"]/gm) ?? []
    for (const line of staticImports) {
      expect(line).not.toContain('@/server/db')
      expect(line).not.toContain('@/server/env')
      expect(line).not.toContain('@/server/auth')
      expect(line).not.toContain('@/server/services/chat')
      expect(line).not.toContain('drizzle-orm')
    }

    const chatFns = await import('@/server/functions/chat')
    expect(Object.keys(chatFns).sort()).toEqual([
      'getOrderChatMessagesFn',
      'markOrderChatReadFn',
      'sendOrderChatMessageFn',
    ])
  })
})

describe('Task 3: Nitro WebSocket Handler, Auth & Lifecycle', () => {
  const clientUser = {
    id: 'cli-1',
    name: 'Sinta Client',
    email: 'sinta@example.com',
    image: null,
    role: 'client' as const,
  }
  const designerUser = {
    id: 'des-1',
    name: 'Nadia Studio',
    email: 'nadia@example.com',
    image: null,
    role: 'designer' as const,
  }
  const outsiderUser = {
    id: 'usr-other',
    name: 'Orang Luar',
    email: 'outsider@example.com',
    image: null,
    role: 'client' as const,
  }
  const baseNow = new Date('2026-11-30T11:00:00.000Z')

  const makeOrderParticipant = () => ({
    id: 'ord-1',
    clientId: 'cli-1',
    clientName: 'Sinta Client',
    designerId: 'des-1',
    designerName: 'Nadia Studio',
    designerLastSeenAt: new Date('2026-11-30T10:55:00.000Z'),
    status: 'consultation' as const,
    paymentExpiresAt: null,
    activeOfferExpiresAt: null,
    createdAt: new Date('2026-11-30T08:00:00.000Z'),
    updatedAt: new Date('2026-11-30T09:00:00.000Z'),
  })

  test('upgrade hook enforces orderId, same-origin CSWSH guard, Better Auth session, and participant membership', async () => {
    const { createOrderChatWsHooks } = await import('@/server/ws/order-chat')

    const hooks = createOrderChatWsHooks({
      getAppBaseUrl: () => 'https://ruangdesain.example.com',
      isDbConfigured: () => true,
      getSessionUser: async (headers) => {
        const cookie = headers.get('cookie') ?? ''
        if (cookie.includes('session=client')) return clientUser
        if (cookie.includes('session=designer')) return designerUser
        if (cookie.includes('session=outsider')) return outsiderUser
        if (cookie.includes('session=norole')) {
          return { ...clientUser, role: null }
        }
        return null
      },
      loadOrderParticipant: async (orderId) =>
        orderId === 'ord-1' ? makeOrderParticipant() : null,
      now: () => baseNow,
    })

    // Missing orderId -> 400
    await expect(
      hooks.upgrade(
        new Request('https://ruangdesain.example.com/api/ws/orders', {
          headers: { cookie: 'session=client' },
        }),
      ),
    ).rejects.toMatchObject({ status: 400 })

    // Foreign Origin -> 403 CSWSH guard (Review Focus #2)
    await expect(
      hooks.upgrade(
        new Request(
          'https://ruangdesain.example.com/api/ws/orders?orderId=ord-1',
          {
            headers: {
              origin: 'https://evil.example',
              cookie: 'session=client',
            },
          },
        ),
      ),
    ).rejects.toMatchObject({ status: 403 })

    // Unauthenticated -> 401
    await expect(
      hooks.upgrade(
        new Request(
          'https://ruangdesain.example.com/api/ws/orders?orderId=ord-1',
        ),
      ),
    ).rejects.toMatchObject({ status: 401 })

    // Missing role -> 403
    await expect(
      hooks.upgrade(
        new Request(
          'https://ruangdesain.example.com/api/ws/orders?orderId=ord-1',
          {
            headers: { cookie: 'session=norole' },
          },
        ),
      ),
    ).rejects.toMatchObject({ status: 403 })

    // Outsider -> 403
    await expect(
      hooks.upgrade(
        new Request(
          'https://ruangdesain.example.com/api/ws/orders?orderId=ord-1',
          {
            headers: { cookie: 'session=outsider' },
          },
        ),
      ),
    ).rejects.toMatchObject({ status: 403 })

    // Valid client upgrade returns peer context
    const upgraded = await hooks.upgrade(
      new Request(
        'https://ruangdesain.example.com/api/ws/orders?orderId=ord-1',
        {
          headers: {
            origin: 'https://ruangdesain.example.com',
            cookie: 'session=client',
          },
        },
      ),
    )
    expect(upgraded).toMatchObject({
      context: {
        userId: 'cli-1',
        userRole: 'client',
        orderId: 'ord-1',
        counterpartyUserId: 'des-1',
      },
    })
  })

  test('open, message, and close hooks manage subscriptions, oversized frame guard, persistence, read receipts, and multi-tab presence', async () => {
    const { createOrderChatWsHooks } = await import('@/server/ws/order-chat')
    const { createChatRoomHub } = await import('@/server/ws/chat-room-hub')

    const hub = createChatRoomHub()
    let designerLastSeenUpdates = 0
    const designerSentFrames: string[] = []
    const clientSentFrames: string[] = []

    const hooks = createOrderChatWsHooks({
      roomHub: hub,
      isDbConfigured: () => true,
      loadOrderParticipant: async () => makeOrderParticipant(),
      insertMessage: async (row) => ({
        id: 'msg-ws-1',
        orderId: row.orderId,
        senderId: row.senderId,
        messageType: row.messageType,
        content: row.content,
        attachmentKey: row.attachmentKey,
        attachmentName: row.attachmentName,
        attachmentMime: row.attachmentMime,
        attachmentSize: row.attachmentSize,
        readAt: null,
        createdAt: baseNow,
      }),
      markUnreadMessagesAsRead: async (_orderId, readerId) =>
        readerId === 'cli-1' ? ['msg-from-designer'] : [],
      touchDesignerLastSeen: async () => {
        designerLastSeenUpdates += 1
      },
      isR2Configured: () => false,
      now: () => baseNow,
    })

    const designerPeer1 = {
      id: 'peer-des-1',
      context: {
        userId: 'des-1',
        userName: 'Nadia Studio',
        userEmail: 'nadia@example.com',
        userRole: 'designer',
        orderId: 'ord-1',
        counterpartyUserId: 'cli-1',
      },
      topics: new Set<string>(),
      subscribe(topic: string) {
        this.topics.add(topic)
      },
      send(payload: unknown) {
        designerSentFrames.push(
          typeof payload === 'string' ? payload : JSON.stringify(payload),
        )
      },
    }

    const designerPeer2 = {
      ...designerPeer1,
      id: 'peer-des-2',
      topics: new Set<string>(),
      subscribe(topic: string) {
        this.topics.add(topic)
      },
      send(payload: unknown) {
        designerSentFrames.push(
          typeof payload === 'string' ? payload : JSON.stringify(payload),
        )
      },
    }

    const clientPeer = {
      id: 'peer-cli-1',
      context: {
        userId: 'cli-1',
        userName: 'Sinta Client',
        userEmail: 'sinta@example.com',
        userRole: 'client',
        orderId: 'ord-1',
        counterpartyUserId: 'des-1',
      },
      topics: new Set<string>(),
      subscribe(topic: string) {
        this.topics.add(topic)
      },
      send(payload: unknown) {
        clientSentFrames.push(
          typeof payload === 'string' ? payload : JSON.stringify(payload),
        )
      },
    }

    await hooks.open(designerPeer1)
    await hooks.open(designerPeer2)
    await hooks.open(clientPeer)

    expect(designerPeer1.topics.has('order:ord-1')).toBe(true)
    expect(
      clientSentFrames.some((f) => f.includes('"type":"connected"')),
    ).toBe(true)
    expect(
      designerSentFrames.some((f) => f.includes('"type":"read_receipt"')),
    ).toBe(true)
    expect(designerLastSeenUpdates).toBeGreaterThanOrEqual(1)

    // Oversized frame rejected without crashing socket
    await hooks.message(clientPeer, {
      text: () => 'x'.repeat(CHAT_WS_MAX_FRAME_BYTES + 128),
    })
    expect(clientSentFrames.some((f) => f.includes('"code":"BAD_REQUEST"'))).toBe(
      true,
    )

    // Ping -> Pong
    await hooks.message(clientPeer, {
      text: () => JSON.stringify({ type: 'ping' }),
    })
    expect(clientSentFrames.some((f) => f.includes('"type":"pong"'))).toBe(true)

    // Send message -> message_ack to sender + message_new to room
    await hooks.message(clientPeer, {
      text: () =>
        JSON.stringify({
          type: 'send_message',
          clientMessageId: 'tmp-cli-1',
          messageType: 'text',
          content: 'Tolong sesuaikan warna sofa.',
        }),
    })
    expect(
      clientSentFrames.some(
        (f) =>
          f.includes('"type":"message_ack"') &&
          f.includes('"clientMessageId":"tmp-cli-1"'),
      ),
    ).toBe(true)
    expect(
      designerSentFrames.some(
        (f) =>
          f.includes('"type":"message_new"') &&
          f.includes('Tolong sesuaikan warna sofa.'),
      ),
    ).toBe(true)

    // Multi-tab close: closing Tab 1 of designer must NOT broadcast online:false (Review Focus #3)
    const beforeTab1CloseCount = clientSentFrames.length
    await hooks.close(designerPeer1)
    const afterTab1Frames = clientSentFrames.slice(beforeTab1CloseCount)
    expect(afterTab1Frames.some((f) => f.includes('"online":false'))).toBe(
      false,
    )
    expect(hub.isUserOnlineInRoom('ord-1', 'des-1')).toBe(true)

    // Closing Tab 2 of designer DOES broadcast online:false and refreshes lastSeenAt
    const prevDesignerTouchCount = designerLastSeenUpdates
    await hooks.close(designerPeer2)
    expect(hub.isUserOnlineInRoom('ord-1', 'des-1')).toBe(false)
    expect(designerLastSeenUpdates).toBe(prevDesignerTouchCount + 1)
    expect(
      clientSentFrames.some(
        (f) => f.includes('"type":"presence"') && f.includes('"online":false'),
      ),
    ).toBe(true)

    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const viteConfigText = readFileSync(
      resolve(process.cwd(), 'vite.config.ts'),
      'utf8',
    )
    expect(viteConfigText).toContain('websocket: true')
    expect(viteConfigText).toContain('/api/ws/orders')
  })
})

describe('Task 4: Client R2 Chat Upload, Hook Helpers & Chat UI Components', () => {
  test('uploadChatAttachment compresses chat_image to WebP while uploading chat_file untouched', async () => {
    const { uploadChatAttachment } = await import('@/lib/media/chat-upload')

    let compressCalls = 0
    let requestedPurpose = ''
    let uploadedMime = ''
    let uploadedBlobSize = 0

    const jpegFile = new File([new Uint8Array(2048)], 'sofa-ref.jpg', {
      type: 'image/jpeg',
    })
    const imgResult = await uploadChatAttachment({
      orderId: 'ord-1',
      file: jpegFile,
      kind: 'image',
      deps: {
        compressToWebp: async (f) => {
          compressCalls += 1
          const webpBlob = new Blob([new Uint8Array(512)], { type: 'image/webp' })
          return {
            file: new File([webpBlob], `${f.name}.webp`, { type: 'image/webp' }),
            blob: webpBlob,
            width: 1200,
            height: 800,
            mimeType: 'image/webp',
          }
        },
        requestUploadUrl: async (input) => {
          requestedPurpose = input.purpose
          return {
            uploadUrl: 'https://r2.upload.example/put-img',
            objectKey: `orders/ord-1/chat_image/cli-1/uuid-${input.fileName}`,
          }
        },
        putBlobToR2: async ({ blob, mimeType }) => {
          uploadedMime = mimeType
          uploadedBlobSize = blob.size
        },
      },
    })

    expect(compressCalls).toBe(1)
    expect(requestedPurpose).toBe('chat_image')
    expect(uploadedMime).toBe('image/webp')
    expect(uploadedBlobSize).toBe(512)
    expect(imgResult.attachmentMime).toBe('image/webp')

    // Document / PDF must upload untouched without calling WebP compressor (Review Focus #5)
    compressCalls = 0
    const pdfBytes = new Uint8Array(4096)
    const pdfFile = new File([pdfBytes], 'layout-final.pdf', {
      type: 'application/pdf',
    })
    const fileResult = await uploadChatAttachment({
      orderId: 'ord-1',
      file: pdfFile,
      kind: 'file',
      deps: {
        compressToWebp: async () => {
          compressCalls += 1
          throw new Error('Documents must never be compressed')
        },
        requestUploadUrl: async (input) => {
          requestedPurpose = input.purpose
          return {
            uploadUrl: 'https://r2.upload.example/put-doc',
            objectKey: `orders/ord-1/chat_file/cli-1/uuid-${input.fileName}`,
          }
        },
        putBlobToR2: async ({ blob, mimeType }) => {
          uploadedMime = mimeType
          uploadedBlobSize = blob.size
        },
      },
    })

    expect(compressCalls).toBe(0)
    expect(requestedPurpose).toBe('chat_file')
    expect(uploadedMime).toBe('application/pdf')
    expect(uploadedBlobSize).toBe(4096)
    expect(fileResult.attachmentName).toBe('layout-final.pdf')

    // Disallowed executable MIME rejects cleanly
    const badFile = new File([new Uint8Array(128)], 'virus.exe', {
      type: 'application/x-msdownload',
    })
    await expect(
      uploadChatAttachment({
        orderId: 'ord-1',
        file: badFile,
        kind: 'file',
      }),
    ).rejects.toThrow()
  })

  test('buildOrderChatWsUrl computes wss/ws URLs cleanly and renders ChatMessageItemBubble + ChatComposer', async () => {
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { buildOrderChatWsUrl } = await import(
      '@/components/chat/use-order-chat'
    )
    const { ChatMessageItemBubble } = await import(
      '@/components/chat/chat-message-item'
    )
    const { ChatComposer } = await import('@/components/chat/chat-composer')

    expect(
      buildOrderChatWsUrl('ord/1 2', {
        protocol: 'https:',
        host: 'ruangdesain.app',
      }),
    ).toBe('wss://ruangdesain.app/api/ws/orders?orderId=ord%2F1%202')
    expect(
      buildOrderChatWsUrl('ord-1', {
        protocol: 'http:',
        host: 'localhost:3000',
      }),
    ).toBe('ws://localhost:3000/api/ws/orders?orderId=ord-1')

    const textOwnHtml = renderToStaticMarkup(
      createElement(ChatMessageItemBubble, {
        orderId: 'ord-1',
        isOwn: true,
        message: {
          id: 'm1',
          orderId: 'ord-1',
          senderId: 'cli-1',
          senderName: 'Sinta',
          messageType: 'text',
          content: 'Mohon ukur ulang area foyer.',
          attachmentKey: null,
          attachmentName: null,
          attachmentMime: null,
          attachmentSize: null,
          signedAttachmentUrl: null,
          readAt: '2026-11-30T11:10:00.000Z',
          createdAt: '2026-11-30T11:05:00.000Z',
          deliveryStatus: 'sent',
        },
      }),
    )
    expect(textOwnHtml).toContain('Mohon ukur ulang area foyer.')
    expect(textOwnHtml).toContain('Dibaca')

    const imgNoR2Html = renderToStaticMarkup(
      createElement(ChatMessageItemBubble, {
        orderId: 'ord-1',
        isOwn: false,
        message: {
          id: 'm2',
          orderId: 'ord-1',
          senderId: 'des-1',
          senderName: 'Nadia Studio',
          messageType: 'image',
          content: 'Lampiran gambar: mood.webp',
          attachmentKey: 'orders/ord-1/chat_image/des-1/uuid-mood.webp',
          attachmentName: 'mood.webp',
          attachmentMime: 'image/webp',
          attachmentSize: 64_000,
          signedAttachmentUrl: null,
          readAt: null,
          createdAt: '2026-11-30T11:06:00.000Z',
          deliveryStatus: 'sent',
        },
      }),
    )
    expect(imgNoR2Html).toContain('mood.webp')
    expect(imgNoR2Html).toContain('Buka Gambar')

    const fileHtml = renderToStaticMarkup(
      createElement(ChatMessageItemBubble, {
        orderId: 'ord-1',
        isOwn: false,
        message: {
          id: 'm3',
          orderId: 'ord-1',
          senderId: 'des-1',
          senderName: 'Nadia Studio',
          messageType: 'file',
          content: 'Denah PDF terbaru',
          attachmentKey: 'orders/ord-1/chat_file/des-1/uuid-denah.pdf',
          attachmentName: 'denah.pdf',
          attachmentMime: 'application/pdf',
          attachmentSize: 204_800,
          signedAttachmentUrl: null,
          readAt: null,
          createdAt: '2026-11-30T11:07:00.000Z',
          deliveryStatus: 'sent',
        },
      }),
    )
    expect(fileHtml).toContain('denah.pdf')
    expect(fileHtml).toContain('200 KB')
    expect(fileHtml).toContain('Unduh File')

    const revisionHtml = renderToStaticMarkup(
      createElement(ChatMessageItemBubble, {
        orderId: 'ord-1',
        isOwn: false,
        message: {
          id: 'm4',
          orderId: 'ord-1',
          senderId: 'cli-1',
          senderName: 'Sinta',
          messageType: 'revision_note',
          content: 'Ganti finishing meja menjadi oak natural.',
          attachmentKey: null,
          attachmentName: null,
          attachmentMime: null,
          attachmentSize: null,
          signedAttachmentUrl: null,
          readAt: null,
          createdAt: '2026-11-30T11:08:00.000Z',
          deliveryStatus: 'sent',
        },
      }),
    )
    expect(revisionHtml).toContain('Catatan Revisi')
    expect(revisionHtml).toContain('oak natural')

    const activeComposerHtml = renderToStaticMarkup(
      createElement(ChatComposer, {
        orderId: 'ord-1',
        isLocked: false,
        isSending: false,
        onSend: async () => true,
      }),
    )
    expect(activeComposerHtml).toContain('Tulis pesan untuk pesanan ini')
    expect(activeComposerHtml).toContain('Gambar')
    expect(activeComposerHtml).toContain('File')
    expect(activeComposerHtml).toContain('Kirim')

    const lockedComposerHtml = renderToStaticMarkup(
      createElement(ChatComposer, {
        orderId: 'ord-1',
        isLocked: true,
        lockReason: 'Percakapan ditutup karena pesanan telah selesai.',
        isSending: false,
        onSend: async () => false,
      }),
    )
    expect(lockedComposerHtml).toContain('Percakapan ditutup')
    expect(lockedComposerHtml).not.toContain('<textarea')
  })
})

describe('Task 5: /orders/$orderId Integrated Chat Workspace', () => {
  test('renders interactive real-time OrderChatPanel inside OrderDetailView with max-w-4xl, R2 attachments, terminal lock, and no standalone /chat route', async () => {
    const { existsSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const { createElement } = await import('react')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { QueryClient, QueryClientProvider } = await import(
      '@tanstack/react-query'
    )
    const { RouterContextProvider } = await import('@tanstack/react-router')
    const { getRouter } = await import('@/router')
    const { TooltipProvider } = await import('@/components/ui/tooltip')
    const { OrderDetailView } = await import(
      '@/components/orders/order-detail-view'
    )

    // No standalone /chat route exists anywhere under src/routes
    expect(existsSync(resolve(process.cwd(), 'src/routes/chat.tsx'))).toBe(false)
    expect(
      existsSync(resolve(process.cwd(), 'src/routes/chat/index.tsx')),
    ).toBe(false)

    const renderWithProviders = (node: ReturnType<typeof createElement>) =>
      renderToStaticMarkup(
        createElement(QueryClientProvider, {
          client: new QueryClient(),
          children: createElement(RouterContextProvider, {
            router: getRouter(),
            children: createElement(TooltipProvider, {
              children: node,
            }),
          }),
        }),
      )

    const clientUser = {
      id: 'cli-1',
      name: 'Sinta Client',
      email: 'sinta@example.com',
      image: null,
      role: 'client' as const,
    }

    const baseDetail = {
      role: 'client' as const,
      effectiveStatus: 'consultation' as const,
      appliedExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      unreadCount: 1,
      order: {
        id: 'ord-1',
        briefId: 'brief-1',
        clientId: 'cli-1',
        clientName: 'Sinta Client',
        clientAvatarUrl: null,
        designerId: 'des-1',
        designerProfileId: 'des-prof-1',
        designerName: 'Nadia Studio',
        designerAvatarUrl: null,
        designerLastSeenAt: new Date().toISOString(),
        status: 'consultation' as const,
        declineReason: null,
        activeOfferId: 'off-1',
        workStartedAt: null,
        deadlineAt: null,
        completedAt: null,
        revisionsUsed: 0,
        createdAt: '2026-11-30T08:00:00.000Z',
        updatedAt: '2026-11-30T09:00:00.000Z',
      },
      brief: {
        id: 'brief-1',
        roomCategory: 'bedroom' as const,
        lengthM: 3.5,
        widthM: 4.0,
        ceilingHeightM: 3.0,
        floorAreaM2: 14,
        roomPhotoKeys: ['briefs/cli-1/p1.webp', 'briefs/cli-1/p2.webp'],
        signedPhotoUrls: [],
        sketchKey: null,
        signedSketchUrl: null,
        stylePreference: 'Japandi',
        budgetMin: null,
        budgetMax: null,
        constraintsNotes: null,
        inspirationUrls: [],
        createdAt: '2026-11-30T08:00:00.000Z',
      },
      offers: [],
      activeOffer: {
        id: 'off-1',
        orderId: 'ord-1',
        designerId: 'des-1',
        price: 4_500_000,
        durationDays: 14,
        deliverables: ['Denah 2D', 'Render 3D'],
        maxRevisions: 2,
        status: 'accepted' as const,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        createdAt: '2026-11-30T08:30:00.000Z',
      },
      messagesPreview: [
        {
          id: 'msg-doc-1',
          senderId: 'des-1',
          senderName: 'Nadia Studio',
          messageType: 'file' as const,
          content: 'Berikut PDF denah awal',
          attachmentKey: 'orders/ord-1/chat_file/des-1/uuid-denah.pdf',
          attachmentName: 'denah-awal.pdf',
          attachmentMime: 'application/pdf',
          attachmentSize: 512_000,
          signedAttachmentUrl: null,
          createdAt: '2026-11-30T09:05:00.000Z',
          readAt: null,
        },
      ],
    }

    const activeHtml = renderWithProviders(
      createElement(OrderDetailView, {
        orderId: 'ord-1',
        viewer: clientUser,
        data: baseDetail,
      }),
    )

    expect(activeHtml).toContain('max-w-4xl')
    expect(activeHtml).not.toContain('aria-label="Navigasi utama"')
    expect(activeHtml).toContain('id="order-chat"')
    expect(activeHtml).toContain('Online')
    expect(activeHtml).toContain('denah-awal.pdf')
    expect(activeHtml).toContain('Unduh File')
    expect(activeHtml).toContain('Tulis pesan untuk pesanan ini')
    expect(activeHtml).toContain('Gambar')
    expect(activeHtml).toContain('File')

    const closedHtml = renderWithProviders(
      createElement(OrderDetailView, {
        orderId: 'ord-1',
        viewer: clientUser,
        data: {
          ...baseDetail,
          effectiveStatus: 'completed',
          order: {
            ...baseDetail.order,
            status: 'completed',
          },
        },
      }),
    )

    expect(closedHtml).toContain('denah-awal.pdf')
    expect(closedHtml).toContain('Percakapan ditutup')
    const closedChatSection = closedHtml.slice(
      closedHtml.indexOf('id="order-chat"'),
    )
    expect(closedChatSection).not.toContain('<textarea')
    expect(closedHtml).not.toContain('Tulis pesan untuk pesanan ini')
  })
})

describe('Final Review Fixes (Critical & Important Findings)', () => {
  test('Critical 1: orderChatRoomHub shares single globalThis instance across separate server module evaluations', async () => {
    const hubModuleA = await import('@/server/ws/chat-room-hub')
    const ssrBundleModuleHref = new URL(
      '../src/server/ws/chat-room-hub.ts?ssr=1',
      import.meta.url,
    ).href
    const hubModuleB = (await import(ssrBundleModuleHref)) as typeof hubModuleA

    const framesFromOtherModule: string[] = []
    hubModuleA.orderChatRoomHub.join('ord-shared-1', 'des-1', {
      id: 'ws-peer-1',
      sendText: (payload) => {
        framesFromOtherModule.push(payload)
      },
    })

    expect(
      hubModuleB.orderChatRoomHub.isUserOnlineInRoom('ord-shared-1', 'des-1'),
    ).toBe(true)

    hubModuleB.orderChatRoomHub.broadcastToOrder('ord-shared-1', {
      type: 'read_receipt',
      readerId: 'cli-1',
      readAt: '2026-11-30T12:00:00.000Z',
      messageIds: ['msg-1'],
    })
    expect(framesFromOtherModule).toHaveLength(1)

    hubModuleA.orderChatRoomHub.leave('ord-shared-1', 'des-1', 'ws-peer-1')
    expect(
      hubModuleB.orderChatRoomHub.isUserOnlineInRoom('ord-shared-1', 'des-1'),
    ).toBe(false)
  })

  test('Important 1: preserves handed-off blob preview until confirmed R2 URL replaces it and never latches signedAttachmentUrl in useState', async () => {
    const { readFileSync } = await import('node:fs')
    const { resolve } = await import('node:path')
    const { executeChatComposerSubmit } = await import(
      '@/components/chat/chat-composer'
    )
    const { cleanupReplacedBlobUrls } = await import(
      '@/components/chat/use-order-chat'
    )

    // ChatMessageItemBubble must never latch initial signedAttachmentUrl inside useState
    const bubbleSource = readFileSync(
      resolve(process.cwd(), 'src/components/chat/chat-message-item.tsx'),
      'utf8',
    )
    expect(bubbleSource).not.toContain(
      'useState<string | null>(\n    message.signedAttachmentUrl',
    )

    const handedOffUrls = new Set<string>()
    const revokedUrls: string[] = []
    const sent = await executeChatComposerSubmit({
      text: 'Cek foto ruang tamu',
      attachment: {
        kind: 'image',
        attachmentKey: 'orders/ord-1/chat_image/cli-1/uuid-sofa.webp',
        attachmentName: 'sofa.webp',
        attachmentMime: 'image/webp',
        attachmentSize: 32_000,
        localPreviewUrl: 'blob:http://localhost:3000/sofa-preview',
      },
      handedOffUrls,
      revokeUrl: (url) => {
        revokedUrls.push(url)
      },
      onSend: async () => true,
    })

    expect(sent).toBe(true)
    expect(handedOffUrls.has('blob:http://localhost:3000/sofa-preview')).toBe(
      true,
    )
    // Must NOT revoke immediately upon WebSocket send so optimistic bubble displays cleanly
    expect(revokedUrls).toHaveLength(0)

    // Only revokes once reconciled with non-blob R2 signed URL
    const tracked = new Set(['blob:http://localhost:3000/sofa-preview'])
    cleanupReplacedBlobUrls(
      [
        {
          id: 'msg-1',
          clientMessageId: 'tmp-1',
          orderId: 'ord-1',
          senderId: 'cli-1',
          senderName: 'Sinta',
          messageType: 'image',
          content: 'Cek foto ruang tamu',
          attachmentKey: 'orders/ord-1/chat_image/cli-1/uuid-sofa.webp',
          attachmentName: 'sofa.webp',
          attachmentMime: 'image/webp',
          attachmentSize: 32_000,
          signedAttachmentUrl: 'https://r2.signed.example/uuid-sofa.webp',
          readAt: null,
          createdAt: '2026-11-30T12:00:00.000Z',
          deliveryStatus: 'sent',
        },
      ],
      tracked,
      (url) => revokedUrls.push(url),
    )
    expect(revokedUrls).toEqual(['blob:http://localhost:3000/sofa-preview'])
    expect(tracked.size).toBe(0)
  })

  test('Important 2: mergeOrderChatSnapshot preserves local failed and unconfirmed sending messages on reconnect/focus refetch', async () => {
    const { mergeOrderChatSnapshot } = await import('@/lib/schema/chat')

    const serverMsg = {
      id: 'msg-srv-1',
      orderId: 'ord-1',
      senderId: 'des-1',
      senderName: 'Nadia Studio',
      messageType: 'text' as const,
      content: 'Sudah masuk server',
      attachmentKey: null,
      attachmentName: null,
      attachmentMime: null,
      attachmentSize: null,
      signedAttachmentUrl: null,
      readAt: null,
      createdAt: '2026-11-30T12:00:00.000Z',
      deliveryStatus: 'sent' as const,
    }

    const failedLocal = {
      ...serverMsg,
      id: 'tmp-fail-1',
      clientMessageId: 'tmp-fail-1',
      senderId: 'cli-1',
      senderName: 'Sinta Client',
      content: 'Pesan gagal kirim perlu retry',
      createdAt: '2026-11-30T12:01:00.000Z',
      deliveryStatus: 'failed' as const,
    }

    const sendingLocal = {
      ...failedLocal,
      id: 'tmp-send-2',
      clientMessageId: 'tmp-send-2',
      content: 'Sedang mengirim saat reconnect',
      createdAt: '2026-11-30T12:02:00.000Z',
      deliveryStatus: 'sending' as const,
    }

    const merged = mergeOrderChatSnapshot(
      {
        orderId: 'ord-1',
        role: 'client',
        orderStatus: 'consultation',
        counterpartyOnline: true,
        designerLastSeenAt: '2026-11-30T12:00:00.000Z',
        unreadCount: 1,
        messages: [serverMsg],
      },
      {
        orderId: 'ord-1',
        role: 'client',
        orderStatus: 'consultation',
        counterpartyOnline: false,
        designerLastSeenAt: null,
        unreadCount: 1,
        messages: [serverMsg, failedLocal, sendingLocal],
      },
    )

    expect(merged.messages.map((m) => m.id)).toEqual([
      'msg-srv-1',
      'tmp-fail-1',
      'tmp-send-2',
    ])
    expect(merged.messages[1]?.deliveryStatus).toBe('failed')
    expect(merged.messages[2]?.deliveryStatus).toBe('sending')
  })

  test('Important 3: trySendOverSocket catches closing/closed send errors so HTTP fallback handles delivery', async () => {
    const { trySendOverSocket } = await import(
      '@/components/chat/use-order-chat'
    )

    const throwingOpenSocket = {
      readyState: 1,
      send: () => {
        throw new Error('WebSocket is already in CLOSING or CLOSED state.')
      },
    }
    expect(trySendOverSocket(throwingOpenSocket, '{"type":"send_message"}')).toBe(
      false,
    )

    let sentPayload = ''
    const healthySocket = {
      readyState: 1,
      send: (payload: string) => {
        sentPayload = payload
      },
    }
    expect(trySendOverSocket(healthySocket, '{"type":"ping"}')).toBe(true)
    expect(sentPayload).toBe('{"type":"ping"}')
  })

  test('Important 4: openSignedUrlWithFallback falls back cleanly when Safari/mobile blocks post-await window.open', async () => {
    const { openSignedUrlWithFallback } = await import(
      '@/components/chat/chat-message-item'
    )

    let clickedHref = ''
    let clickedRel = ''
    let clickedTarget = ''

    const mode = openSignedUrlWithFallback('https://r2.signed.example/doc.pdf', {
      openWindow: () => null,
      triggerAnchorClick: (url) => {
        clickedHref = url
        clickedRel = 'noopener noreferrer'
        clickedTarget = '_blank'
      },
    })

    expect(mode).toBe('anchor_fallback')
    expect(clickedHref).toBe('https://r2.signed.example/doc.pdf')
    expect(clickedRel).toBe('noopener noreferrer')
    expect(clickedTarget).toBe('_blank')
  })
})
