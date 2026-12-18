import { and, eq, isNull, lt, or } from 'drizzle-orm'
import { db } from '@/server/db/index.ts'
import { designerProfiles, user } from '@/server/db/schema/index.ts'
import { auth } from '@/server/auth.ts'
import { getServerEnv } from '@/server/env.ts'
import { isDatabaseConfigured } from '@/server/services/landing.ts'
import {
  onboardingRequestSchema,
  onboardingResultSchema,
  resolvePostAuthRedirect,
  sessionUserSchema,
} from '@/lib/schema/auth.ts'
import { userRoleSchema } from '@/lib/schema/domain.ts'
import type {
  OnboardingResult,
  OnboardingRole,
  SessionUser,
  UserRole,
} from '@/lib/schema/auth.ts'

export type AuthErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'ROLE_ALREADY_SET'
  | 'INVALID_ROLE'

/** Domain authentication and authorization error with explicit status code. */
export class AuthError extends Error {
  readonly code: AuthErrorCode
  readonly statusCode: number

  constructor(code: AuthErrorCode, message: string, statusCode: number) {
    super(message)
    this.name = 'AuthError'
    this.code = code
    this.statusCode = statusCode
  }
}

export interface StoredUserRecord {
  id: string
  name: string
  email: string
  image: string | null
  role: string | null
}

export interface SessionUserDependencies {
  isDbConfigured?: () => boolean
  readAuthSession?: (headers: Headers) => Promise<{ userId: string } | null>
  findUserById?: (userId: string) => Promise<StoredUserRecord | null>
  touchDesignerPresence?: (userId: string, now: Date) => Promise<void>
  now?: () => Date
}

export interface OnboardingDependencies {
  findUserById: (userId: string) => Promise<StoredUserRecord | null>
  claimRoleOnce: (
    userId: string,
    role: OnboardingRole,
    now: Date,
  ) => Promise<StoredUserRecord | null>
  ensureDesignerProfile: (userId: string, now: Date) => Promise<void>
  now?: () => Date
}

export interface RequireAuthOptions {
  allowedRoles?: readonly UserRole[]
  requireOnboarded?: boolean
}

const PRESENCE_THROTTLE_MS = 60_000

function parseRoleOrNull(rawRole: string | null | undefined): UserRole | null {
  if (!rawRole) {
    return null
  }
  const parsed = userRoleSchema.safeParse(rawRole)
  return parsed.success ? parsed.data : null
}

function toSessionUser(record: StoredUserRecord): SessionUser {
  return sessionUserSchema.parse({
    id: record.id,
    name: record.name,
    email: record.email,
    image: record.image,
    role: parseRoleOrNull(record.role),
  })
}

async function readSessionFromBetterAuth(
  headers: Headers,
): Promise<{ userId: string } | null> {
  const session = await auth.api.getSession({ headers })
  const userId = session?.user.id
  if (!userId) {
    return null
  }
  return { userId }
}

async function queryUserById(userId: string): Promise<StoredUserRecord | null> {
  const rows = await db
    .select({
      id: user.id,
      name: user.name,
      email: user.email,
      image: user.image,
      role: user.role,
    })
    .from(user)
    .where(eq(user.id, userId))
    .limit(1)

  return rows.length > 0 ? rows[0] : null
}

async function updateDesignerLastSeen(userId: string, now: Date): Promise<void> {
  const cutoff = new Date(now.getTime() - PRESENCE_THROTTLE_MS)
  await db
    .update(designerProfiles)
    .set({
      lastSeenAt: now,
      updatedAt: now,
    })
    .where(
      and(
        eq(designerProfiles.userId, userId),
        or(
          isNull(designerProfiles.lastSeenAt),
          lt(designerProfiles.lastSeenAt, cutoff),
        ),
      ),
    )
}

/** Resolves the authenticated session user cleanly and refreshes designer presence. */
export async function getSessionUserLogic(
  headers: Headers,
  deps?: SessionUserDependencies,
): Promise<SessionUser | null> {
  const checkDb =
    deps?.isDbConfigured ?? (() => isDatabaseConfigured(getServerEnv().DATABASE_URL))
  if (!checkDb()) {
    return null
  }

  const readSession = deps?.readAuthSession ?? readSessionFromBetterAuth
  const session = await readSession(headers)
  if (!session) {
    return null
  }

  const findUser = deps?.findUserById ?? queryUserById
  const record = await findUser(session.userId)
  if (!record) {
    return null
  }

  const sessionUser = toSessionUser(record)
  if (sessionUser.role === 'designer') {
    const now = (deps?.now ?? (() => new Date()))()
    const touchPresence = deps?.touchDesignerPresence ?? updateDesignerLastSeen
    await touchPresence(sessionUser.id, now)
  }

  return sessionUser
}

/** Server helper fetching the current authenticated user (or `null` when signed out). */
export async function getSessionUser(
  headers: Headers,
): Promise<SessionUser | null> {
  return getSessionUserLogic(headers)
}

/** Pure authorization check enforcing authentication, onboarding, and allowed roles. */
export function requireAuthenticatedUserLogic(
  sessionUser: SessionUser | null,
  options?: RequireAuthOptions,
): SessionUser {
  if (!sessionUser) {
    throw new AuthError(
      'UNAUTHORIZED',
      'Silakan masuk terlebih dahulu untuk mengakses fitur ini.',
      401,
    )
  }

  const requireOnboarded = options?.requireOnboarded ?? true
  if (requireOnboarded && !sessionUser.role) {
    throw new AuthError(
      'FORBIDDEN',
      'Pilih peran akun terlebih dahulu sebelum melanjutkan.',
      403,
    )
  }

  if (options?.allowedRoles) {
    if (!sessionUser.role || !options.allowedRoles.includes(sessionUser.role)) {
      throw new AuthError(
        'FORBIDDEN',
        'Akun kamu tidak memiliki akses ke halaman atau tindakan ini.',
        403,
      )
    }
  }

  return sessionUserSchema.parse(sessionUser)
}

/** Server guard validating Better Auth session and optional role constraints. */
export async function requireAuthenticatedUser(
  headers: Headers,
  options?: RequireAuthOptions,
): Promise<SessionUser> {
  const sessionUser = await getSessionUser(headers)
  return requireAuthenticatedUserLogic(sessionUser, options)
}

/** Assigns one permanent public role per account and initializes a designer profile when needed. */
export async function completeOnboardingLogic(
  params: { userId: string; role: OnboardingRole; redirectTo?: string | null },
  deps: OnboardingDependencies,
): Promise<OnboardingResult> {
  const parsed = onboardingRequestSchema.safeParse({
    role: params.role,
    redirectTo: params.redirectTo,
  })
  if (!parsed.success) {
    throw new AuthError(
      'INVALID_ROLE',
      'Peran yang dipilih harus Client atau Desainer.',
      400,
    )
  }

  const existing = await deps.findUserById(params.userId)
  if (!existing) {
    throw new AuthError(
      'UNAUTHORIZED',
      'Sesi akun tidak ditemukan. Silakan masuk ulang.',
      401,
    )
  }

  if (parseRoleOrNull(existing.role) !== null) {
    throw new AuthError(
      'ROLE_ALREADY_SET',
      'Peran akun sudah ditetapkan dan tidak dapat diubah.',
      409,
    )
  }

  const now = (deps.now ?? (() => new Date()))()
  const claimed = await deps.claimRoleOnce(
    params.userId,
    parsed.data.role,
    now,
  )
  if (!claimed) {
    throw new AuthError(
      'ROLE_ALREADY_SET',
      'Peran akun sudah ditetapkan dan tidak dapat diubah.',
      409,
    )
  }

  if (parsed.data.role === 'designer') {
    await deps.ensureDesignerProfile(params.userId, now)
  }

  const sessionUser = toSessionUser(claimed)
  return onboardingResultSchema.parse({
    user: sessionUser,
    redirectTo: resolvePostAuthRedirect(
      sessionUser.role,
      parsed.data.redirectTo,
    ),
  })
}

/** Atomically persists onboarding role inside a Postgres transaction and returns redirect target. */
export async function completeOnboarding(
  headers: Headers,
  input: { role: OnboardingRole; redirectTo?: string | null },
): Promise<OnboardingResult> {
  const authUser = await requireAuthenticatedUser(headers, {
    requireOnboarded: false,
  })

  return db.transaction(async (tx) => {
    return completeOnboardingLogic(
      {
        userId: authUser.id,
        role: input.role,
        redirectTo: input.redirectTo,
      },
      {
        findUserById: async (userId) => {
          const rows = await tx
            .select({
              id: user.id,
              name: user.name,
              email: user.email,
              image: user.image,
              role: user.role,
            })
            .from(user)
            .where(eq(user.id, userId))
            .limit(1)
          return rows.length > 0 ? rows[0] : null
        },
        claimRoleOnce: async (userId, role, now) => {
          const rows = await tx
            .update(user)
            .set({
              role,
              updatedAt: now,
            })
            .where(and(eq(user.id, userId), isNull(user.role)))
            .returning({
              id: user.id,
              name: user.name,
              email: user.email,
              image: user.image,
              role: user.role,
            })
          return rows.length > 0 ? rows[0] : null
        },
        ensureDesignerProfile: async (userId, now) => {
          await tx
            .insert(designerProfiles)
            .values({
              userId,
              lastSeenAt: now,
              updatedAt: now,
            })
            .onConflictDoNothing({ target: designerProfiles.userId })
        },
      },
    )
  })
}
