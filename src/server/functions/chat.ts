import { createServerFn } from '@tanstack/react-start'
import {
  getOrderChatMessagesInputSchema,
  markOrderChatReadInputSchema,
  sendOrderChatMessageInputSchema,
} from '@/lib/schema/chat'

async function rethrowChatDomainError(err: unknown): Promise<never> {
  const { AuthError } = await import('@/server/services/auth-guard.ts')
  const { ChatError } = await import('@/server/services/chat.ts')
  if (err instanceof AuthError || err instanceof ChatError) {
    throw new Error(err.message)
  }
  throw new Error('Operasi chat belum berhasil diproses. Coba ulangi sebentar lagi.')
}

/** Client-safe server function loading initial chronological order chat history and live presence. */
export const getOrderChatMessagesFn = createServerFn({ method: 'GET' })
  .validator((data: unknown) => getOrderChatMessagesInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { getOrderChatMessages } = await import('@/server/services/chat.ts')
    try {
      return await getOrderChatMessages(getRequestHeaders(), data)
    } catch (err) {
      return rethrowChatDomainError(err)
    }
  })

/** Client-safe server function fallback for persisting and broadcasting order chat messages. */
export const sendOrderChatMessageFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => sendOrderChatMessageInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { sendOrderChatMessage } = await import('@/server/services/chat.ts')
    try {
      return await sendOrderChatMessage(getRequestHeaders(), data)
    } catch (err) {
      return rethrowChatDomainError(err)
    }
  })

/** Client-safe server function marking unread counterparty messages in an order as read. */
export const markOrderChatReadFn = createServerFn({ method: 'POST' })
  .validator((data: unknown) => markOrderChatReadInputSchema.parse(data))
  .handler(async ({ data }) => {
    const { getRequestHeaders } = await import('@tanstack/react-start/server')
    const { markOrderChatRead } = await import('@/server/services/chat.ts')
    try {
      return await markOrderChatRead(getRequestHeaders(), data)
    } catch (err) {
      return rethrowChatDomainError(err)
    }
  })
