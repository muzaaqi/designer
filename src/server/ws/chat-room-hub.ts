import type { WsServerEvent } from '@/lib/schema/chat.ts'

export interface ChatPeerHandle {
  id: string
  sendText: (payload: string) => void
}

export interface ChatRoomHub {
  join: (
    orderId: string,
    userId: string,
    peer: ChatPeerHandle,
  ) => { isFirstUserConnection: boolean }
  leave: (
    orderId: string,
    userId: string,
    peerId: string,
  ) => { isLastUserConnection: boolean }
  isUserOnlineInRoom: (orderId: string, userId: string) => boolean
  broadcastToOrder: (
    orderId: string,
    event: WsServerEvent,
    options?: { excludePeerId?: string },
  ) => void
}

/**
 * Creates a multi-tab aware in-memory room hub keyed by `(orderId -> userId -> peerId)`.
 * Keeps live presence accurate when one user opens multiple browser tabs on `/orders/$orderId`.
 */
export function createChatRoomHub(): ChatRoomHub {
  const rooms = new Map<string, Map<string, Map<string, ChatPeerHandle>>>()

  return {
    join(orderId, userId, peer) {
      let room = rooms.get(orderId)
      if (!room) {
        room = new Map()
        rooms.set(orderId, room)
      }

      let userPeers = room.get(userId)
      const wasOffline = !userPeers || userPeers.size === 0
      if (!userPeers) {
        userPeers = new Map()
        room.set(userId, userPeers)
      }

      userPeers.set(peer.id, peer)
      return { isFirstUserConnection: wasOffline }
    },

    leave(orderId, userId, peerId) {
      const room = rooms.get(orderId)
      const userPeers = room?.get(userId)
      if (!room || !userPeers) {
        return { isLastUserConnection: true }
      }

      userPeers.delete(peerId)
      if (userPeers.size > 0) {
        return { isLastUserConnection: false }
      }

      room.delete(userId)
      if (room.size === 0) {
        rooms.delete(orderId)
      }
      return { isLastUserConnection: true }
    },

    isUserOnlineInRoom(orderId, userId) {
      const userPeers = rooms.get(orderId)?.get(userId)
      return Boolean(userPeers && userPeers.size > 0)
    },

    broadcastToOrder(orderId, event, options) {
      const room = rooms.get(orderId)
      if (!room) {
        return
      }

      const serialized = JSON.stringify(event)
      for (const userPeers of room.values()) {
        for (const peer of userPeers.values()) {
          if (options?.excludePeerId && peer.id === options.excludePeerId) {
            continue
          }
          try {
            peer.sendText(serialized)
          } catch {
            // Closed sockets clean up through WebSocket `close` lifecycle
          }
        }
      }
    },
  }
}

const GLOBAL_ORDER_CHAT_HUB_KEY = Symbol.for('ruangdesain.orderChatRoomHub')

const globalHubStore = globalThis as typeof globalThis & {
  [GLOBAL_ORDER_CHAT_HUB_KEY]?: ChatRoomHub
}

/**
 * Shared singleton room hub anchored on `globalThis` so Nitro WS route bundles
 * and TanStack Start SSR server functions share the same peer connections in Node.js.
 */
export const orderChatRoomHub: ChatRoomHub =
  (globalHubStore[GLOBAL_ORDER_CHAT_HUB_KEY] ??= createChatRoomHub())
