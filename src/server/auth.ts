import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { tanstackStartCookies } from 'better-auth/tanstack-start'
import { db } from '@/server/db/index.ts'
import * as schema from '@/server/db/schema/index.ts'
import { getServerEnv, validateProductionRuntimeConfig } from '@/server/env.ts'
import type { ServerEnv } from '@/server/env.ts'

export function buildSocialProviders(
  env: Pick<ServerEnv, 'GOOGLE_CLIENT_ID' | 'GOOGLE_CLIENT_SECRET'>,
) {
  const clientId = env.GOOGLE_CLIENT_ID?.trim()
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim()

  if (!clientId || !clientSecret) {
    return {}
  }

  return {
    google: {
      clientId,
      clientSecret,
    },
  }
}

/**
 * Enables Better Auth email/password sign-in ONLY on local development origins (`http://localhost*`
 * with `NODE_ENV=development`) so local E2E testing uses real Better Auth sessions & DB users
 * without altering production Google OAuth enforcement.
 */
export function isDevEmailPasswordEnabled(
  env: Pick<ServerEnv, 'BETTER_AUTH_URL'>,
  nodeEnv: string = typeof process !== 'undefined'
    ? (process.env.NODE_ENV ?? 'development')
    : 'development',
): boolean {
  if (nodeEnv !== 'development') {
    return false
  }
  const normalizedUrl = env.BETTER_AUTH_URL.trim().toLowerCase()
  return (
    normalizedUrl.startsWith('http://localhost') ||
    normalizedUrl.startsWith('http://127.0.0.1')
  )
}

let authInstance: ReturnType<typeof createAuthInstance> | null = null

function createAuthInstance() {
  const env = getServerEnv()
  const nodeEnv =
    typeof process !== 'undefined' ? process.env.NODE_ENV : undefined
  validateProductionRuntimeConfig(env, nodeEnv)

  return betterAuth({
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    emailAndPassword: {
      enabled: isDevEmailPasswordEnabled(env, nodeEnv),
    },
    socialProviders: buildSocialProviders(env),
    user: {
      additionalFields: {
        role: {
          type: 'string',
          required: false,
          input: false,
        },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24, // Update session every 1 day
    },
    plugins: [tanstackStartCookies()],
  })
}

export function getAuthInstance() {
  if (!authInstance) {
    authInstance = createAuthInstance()
  }
  return authInstance
}

export const auth = {
  handler: (request: Request) => getAuthInstance().handler(request),
  api: {
    getSession: (opts: { headers: Headers }) =>
      getAuthInstance().api.getSession(opts),
  },
}
