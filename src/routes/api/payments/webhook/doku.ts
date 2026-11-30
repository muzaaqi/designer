import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/api/payments/webhook/doku')({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const rawBody = await request.text()
        const headers: Record<string, string | undefined> = {}
        request.headers.forEach((value, key) => {
          headers[key] = value
        })

        const { processDokuWebhookRequest } = await import(
          '@/server/services/payments.ts'
        )
        const result = await processDokuWebhookRequest(headers, rawBody)
        return Response.json(result.body, { status: result.httpStatus })
      },
    },
  },
})
