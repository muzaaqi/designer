import { defineWebSocketHandler } from 'nitro'
import type { SessionUser } from '@/lib/schema/auth.ts'
import {
  CHAT_WS_MAX_FRAME_BYTES,
  wsClientEventSchema,
} from '@/lib/schema/chat.ts'
import type { WsServerEvent } from '@/lib/schema/chat.ts'
import type { UserRole } from '@/lib/schema/domain.ts'
import { getServerEnv } from '@/server/env.ts'
import { getSessionUserLogic } from '@/server/services/auth-guard.ts'
import {
  ChatError,
  authorizeOrderChatParticipantLogic,
  markOrderChatReadLogic,
  persistOrderChatMessageLogic,
  touchChatParticipantPresenceLogic,
} from '@/server/services/chat.ts'
import type { ChatServiceDeps } from '@/server/services/chat.ts'
import { orderChatRoomHub } from '@/server/ws/chat-room-hub.ts'
import type { ChatRoomHub } from '@/server/ws/chat-room-hub.ts'

export interface OrderChatPeerContext {
  userId: string
  userName: string
  userEmail: string
  userRole: UserRole
  orderId: string
  counterpartyUserId: string
  designerLastSeenAt: string | null
}

export interface OrderChatWsDeps extends ChatServiceDeps {
  getAppBaseUrl?: () => string
  getSessionUser?: (headers: Headers) => Promise<SessionUser | null>
  roomHub?: ChatRoomHub
}

interface WsPeerLike {
  id: string
  context?: Record<string, unknown>
  subscribe?: (topic: string) => void
  send: (data: unknown) => unknown
  close?: (code?: number, reason?: string) => void
}

interface WsMessageLike {
  text: () => string
}

/** Validates same-origin / BETTER_AUTH_URL Origin header during WebSocket upgrade to mitigate CSWSH. */
export function isAllowedWsOrigin(
  request: Request,
  appBaseUrl?: string,
): boolean {
  const originHeader = request.headers.get('origin')?.trim()
  if (!originHeader) {
    return true
  }

  let originNormalized: string
  try {
    originNormalized = new URL(originHeader).origin
  } catch {
    return false
  }

  try {
    if (new URL(request.url).origin === originNormalized) {
      return true
    }
  } catch {
    // Ignore malformed request URL and check appBaseUrl next
  }

  if (appBaseUrl) {
    try {
      if (new URL(appBaseUrl).origin === originNormalized) {
        return true
      }
    } catch {
      return false
    }
  }

  return false
}

function parsePeerContext(
  raw: Record<string, unknown> | undefined,
): OrderChatPeerContext | null {
  if (!raw) {
    return null
  }
  const userId = typeof raw.userId === 'string' ? raw.userId : ''
  const userName = typeof raw.userName === 'string' ? raw.userName : ''
  const userEmail =
    typeof raw.userEmail === 'string' ? raw.userEmail : 'user@ruangdesain.id'
  const userRole =
    raw.userRole === 'client' || raw.userRole === 'designer'
      ? raw.userRole
      : null
  const orderId = typeof raw.orderId === 'string' ? raw.orderId : ''
  const counterpartyUserId =
    typeof raw.counterpartyUserId === 'string' ? raw.counterpartyUserId : ''
  const designerLastSeenAt =
    typeof raw.designerLastSeenAt === 'string' ? raw.designerLastSeenAt : null

  if (!userId || !userRole || !orderId || !counterpartyUserId) {
    return null
  }

  return {
    userId,
    userName: userName || 'Pengguna',
    userEmail,
    userRole,
    orderId,
    counterpartyUserId,
    designerLastSeenAt,
  }
}

function sendPeerEvent(peer: WsPeerLike, event: WsServerEvent): void {
  try {
    peer.send(JSON.stringify(event))
  } catch {
    // Peer closed cleanly before response write
  }
}

function toSessionUser(ctx: OrderChatPeerContext): SessionUser {
  return {
    id: ctx.userId,
    name: ctx.userName,
    email: ctx.userEmail,
    image: null,
    role: ctx.userRole,
  }
}

/** Builds testable CrossWS lifecycle hooks for order-scoped chat rooms (`/api/ws/orders`). */
export function createOrderChatWsHooks(deps?: OrderChatWsDeps) {
  const roomHub = deps?.roomHub ?? orderChatRoomHub

  return {
    async upgrade(request: Request) {
      const appBaseUrl =
        deps?.getAppBaseUrl?.() ?? getServerEnv().BETTER_AUTH_URL
      if (!isAllowedWsOrigin(request, appBaseUrl)) {
        throw new Response('Origin koneksi WebSocket tidak diizinkan.', {
          status: 403,
        })
      }

      const url = new URL(request.url)
      const orderId = url.searchParams.get('orderId')?.trim() ?? ''
      if (!orderId) {
        throw new Response('Parameter orderId wajib disertakan.', {
          status: 400,
        })
      }

      const resolveUser =
        deps?.getSessionUser ??
        ((headers: Headers) => getSessionUserLogic(headers))
      const user = await resolveUser(request.headers)
      if (!user) {
        throw new Response('Silakan masuk terlebih dahulu.', { status: 401 })
      }
      if (user.role !== 'client' && user.role !== 'designer') {
        throw new Response(
          'Pilih peran akun terlebih dahulu sebelum membuka chat.',
          { status: 403 },
        )
      }

      try {
        const authCtx = await authorizeOrderChatParticipantLogic(
          user,
          orderId,
          { ...deps, roomHub },
        )
        return {
          context: {
            userId: user.id,
            userName: user.name,
            userEmail: user.email,
            userRole: authCtx.viewerRole,
            orderId: authCtx.record.id,
            counterpartyUserId: authCtx.counterpartyUserId,
            designerLastSeenAt: authCtx.record.designerLastSeenAt
              ? authCtx.record.designerLastSeenAt.toISOString()
              : null,
          } satisfies OrderChatPeerContext,
        }
      } catch (err) {
        if (err instanceof ChatError) {
          throw new Response(err.message, { status: err.statusCode })
        }
        throw new Response('Gagal membuka koneksi WebSocket pesanan.', {
          status: 500,
        })
      }
    },

    async open(peer: WsPeerLike) {
      const ctx = parsePeerContext(peer.context)
      if (!ctx) {
        sendPeerEvent(peer, {
          type: 'error',
          code: 'UNAUTHORIZED',
          message: 'Sesi WebSocket tidak valid.',
        })
        peer.close?.(1008, 'Unauthorized')
        return
      }

      try {
        peer.subscribe?.(`order:${ctx.orderId}`)
      } catch {
        // Subscription optional when using roomHub directly
      }

      const now = (deps?.now ?? (() => new Date()))()
      const { isFirstUserConnection } = roomHub.join(ctx.orderId, ctx.userId, {
        id: peer.id,
        sendText: (payload) => {
          peer.send(payload)
        },
      })

      try {
        await touchChatParticipantPresenceLogic(
          ctx.userId,
          ctx.userRole,
          now,
          deps,
        )
      } catch {
        // Presence update failure should not break socket open
      }

      const lastSeenIso =
        ctx.userRole === 'designer'
          ? now.toISOString()
          : ctx.designerLastSeenAt

      sendPeerEvent(peer, {
        type: 'connected',
        orderId: ctx.orderId,
        viewerId: ctx.userId,
        counterpartyOnline: roomHub.isUserOnlineInRoom(
          ctx.orderId,
          ctx.counterpartyUserId,
        ),
        designerLastSeenAt: lastSeenIso,
      })

      if (isFirstUserConnection) {
        roomHub.broadcastToOrder(
          ctx.orderId,
          {
            type: 'presence',
            userId: ctx.userId,
            role: ctx.userRole,
            online: true,
            lastSeenAt: ctx.userRole === 'designer' ? now.toISOString() : null,
          },
          { excludePeerId: peer.id },
        )
      }

      try {
        await markOrderChatReadLogic(
          toSessionUser(ctx),
          { orderId: ctx.orderId },
          { ...deps, roomHub },
        )
      } catch {
        // Mark read failure handled on next explicit mark_read
      }
    },

    async message(peer: WsPeerLike, message: WsMessageLike) {
      const ctx = parsePeerContext(peer.context)
      if (!ctx) {
        sendPeerEvent(peer, {
          type: 'error',
          code: 'UNAUTHORIZED',
          message: 'Sesi WebSocket tidak valid.',
        })
        return
      }

      const rawText = message.text()
      if (Buffer.byteLength(rawText, 'utf8') > CHAT_WS_MAX_FRAME_BYTES) {
        sendPeerEvent(peer, {
          type: 'error',
          code: 'BAD_REQUEST',
          message: 'Ukuran pesan WebSocket melebihi batas maksimum.',
        })
        return
      }

      let rawJson: unknown
      try {
        rawJson = JSON.parse(rawText)
      } catch {
        sendPeerEvent(peer, {
          type: 'error',
          code: 'BAD_REQUEST',
          message: 'Payload WebSocket harus berupa JSON valid.',
        })
        return
      }

      const parsedEvent = wsClientEventSchema.safeParse(rawJson)
      if (!parsedEvent.success) {
        sendPeerEvent(peer, {
          type: 'error',
          code: 'BAD_REQUEST',
          message: 'Event WebSocket tidak dikenali atau field tidak lengkap.',
        })
        return
      }

      const event = parsedEvent.data
      if (event.type === 'ping') {
        const now = (deps?.now ?? (() => new Date()))()
        sendPeerEvent(peer, {
          type: 'pong',
          serverTime: now.toISOString(),
        })
        return
      }

      const sessionUser = toSessionUser(ctx)
      if (event.type === 'mark_read') {
        try {
          await markOrderChatReadLogic(
            sessionUser,
            { orderId: ctx.orderId, upToMessageId: event.upToMessageId },
            { ...deps, roomHub },
          )
        } catch (err) {
          sendPeerEvent(peer, {
            type: 'error',
            code: err instanceof ChatError ? err.code : 'INTERNAL_ERROR',
            message:
              err instanceof ChatError
                ? err.message
                : 'Gagal memperbarui status baca pesan.',
          })
        }
        return
      }

      try {
        const persisted = await persistOrderChatMessageLogic(
          sessionUser,
          {
            orderId: ctx.orderId,
            clientMessageId: event.clientMessageId,
            messageType: event.messageType,
            content: event.content,
            attachmentKey: event.attachmentKey,
            attachmentName: event.attachmentName,
            attachmentMime: event.attachmentMime,
            attachmentSize: event.attachmentSize,
          },
          { ...deps, roomHub },
        )

        sendPeerEvent(peer, {
          type: 'message_ack',
          clientMessageId: event.clientMessageId,
          message: persisted,
        })
      } catch (err) {
        sendPeerEvent(peer, {
          type: 'error',
          code: err instanceof ChatError ? err.code : 'INTERNAL_ERROR',
          message:
            err instanceof ChatError
              ? err.message
              : 'Pesan belum berhasil disimpan.',
          clientMessageId: event.clientMessageId,
        })
      }
    },

    async close(peer: WsPeerLike) {
      const ctx = parsePeerContext(peer.context)
      if (!ctx) {
        return
      }

      const { isLastUserConnection } = roomHub.leave(
        ctx.orderId,
        ctx.userId,
        peer.id,
      )
      if (!isLastUserConnection) {
        return
      }

      const now = (deps?.now ?? (() => new Date()))()
      try {
        await touchChatParticipantPresenceLogic(
          ctx.userId,
          ctx.userRole,
          now,
          deps,
        )
      } catch {
        // Presence update best-effort on disconnect
      }

      roomHub.broadcastToOrder(ctx.orderId, {
        type: 'presence',
        userId: ctx.userId,
        role: ctx.userRole,
        online: false,
        lastSeenAt: ctx.userRole === 'designer' ? now.toISOString() : null,
      })
    },

    error(peer: WsPeerLike) {
      const ctx = parsePeerContext(peer.context)
      if (!ctx) {
        return
      }
      roomHub.leave(ctx.orderId, ctx.userId, peer.id)
    },
  }
}

export default defineWebSocketHandler(createOrderChatWsHooks())
