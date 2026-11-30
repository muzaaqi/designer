import { createFileRoute } from '@tanstack/react-router'

export interface HealthPayload {
  status: 'ok'
  service: 'ruang-desain'
  timestamp: string
}

/** Builds deterministic, secret-free readiness probe metadata for `/api/health`. */
export function buildHealthPayload(now: Date = new Date()): HealthPayload {
  return {
    status: 'ok',
    service: 'ruang-desain',
    timestamp: now.toISOString(),
  }
}

export const Route = createFileRoute('/api/health')({
  server: {
    handlers: {
      GET: () =>
        Response.json(buildHealthPayload(), {
          status: 200,
          headers: {
            'Cache-Control': 'no-store',
          },
        }),
    },
  },
})
