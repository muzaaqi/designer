import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { isDatabaseConfigured } from '../services/landing.ts'
import { user } from './schema/index.ts'

const adminEmailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Alamat email akun tidak valid.')

export interface PromoteAdminUserRecord {
  id: string
  name: string
  email: string
  role: string | null
}

export interface PromoteAdminDeps {
  findUserByEmail: (email: string) => Promise<PromoteAdminUserRecord | null>
  setUserAdminRole: (
    userId: string,
    now: Date,
  ) => Promise<(PromoteAdminUserRecord & { role: 'admin' }) | null>
  now?: () => Date
}

/** Validates an email address and promotes the matching database user account to `admin`. */
export async function promoteUserToAdminByEmailLogic(
  rawEmail: string,
  deps: PromoteAdminDeps,
): Promise<PromoteAdminUserRecord & { role: 'admin' }> {
  const parsed = adminEmailSchema.safeParse(rawEmail)
  if (!parsed.success) {
    throw new Error(
      parsed.error.issues[0]?.message || 'Alamat email akun tidak valid.',
    )
  }

  const normalizedEmail = parsed.data
  const existing = await deps.findUserByEmail(normalizedEmail)
  if (!existing) {
    throw new Error(
      `Pengguna dengan email ${normalizedEmail} tidak ditemukan di database.`,
    )
  }

  const now = (deps.now ?? (() => new Date()))()
  const updated = await deps.setUserAdminRole(existing.id, now)
  if (!updated) {
    throw new Error(
      `Gagal memperbarui peran akun ${normalizedEmail} menjadi admin.`,
    )
  }

  return updated
}

async function runPromoteAdminCli(emailArg: string | undefined) {
  if (!emailArg) {
    throw new Error('Gunakan: bun run db:promote-admin <email>')
  }

  const databaseUrl = process.env.DATABASE_URL ?? ''
  const nodeEnv = process.env.NODE_ENV ?? 'development'
  if (!isDatabaseConfigured(databaseUrl, nodeEnv)) {
    throw new Error(
      'DATABASE_URL belum dikonfigurasi. Pastikan .env.local berisi URL Neon PostgreSQL yang valid.',
    )
  }

  const { db, pool } = await import('./index.ts')
  try {
    const promoted = await promoteUserToAdminByEmailLogic(emailArg, {
      findUserByEmail: async (email) => {
        const rows = await db
          .select({
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
          })
          .from(user)
          .where(sql`lower(${user.email}) = ${email}`)
          .limit(1)
        return rows.at(0) ?? null
      },
      setUserAdminRole: async (userId, now) => {
        const rows = await db
          .update(user)
          .set({ role: 'admin', updatedAt: now })
          .where(eq(user.id, userId))
          .returning({
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
          })
        const row = rows.at(0)
        return row ? { ...row, role: 'admin' as const } : null
      },
    })
    console.log(
      `Berhasil menjadikan ${promoted.email} (${promoted.name}) sebagai admin.`,
    )
  } finally {
    await pool.end()
  }
}

if (import.meta.main) {
  runPromoteAdminCli(process.argv[2]).catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exitCode = 1
  })
}
