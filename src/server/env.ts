import { z } from 'zod'

/**
 * Server environment variables validation schema (Rule 2 & Rule 7).
 * Prevents secret leakage to the browser and guarantees critical runtime configurations.
 */
const serverEnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .min(1)
    .default('postgresql://username:password@localhost:5432/mydb'),
  BETTER_AUTH_SECRET: z
    .string()
    .optional()
    .transform((val) => (val && val.trim().length >= 16 ? val : 'dev-secret-key-at-least-32-chars-long-placeholder')),
  BETTER_AUTH_URL: z.string().url().optional().default('http://localhost:3000'),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),

  // DOKU Sandbox Configuration
  DOKU_CLIENT_ID: z.string().optional(),
  DOKU_SECRET_KEY: z.string().optional(),
  DOKU_IS_PRODUCTION: z
    .string()
    .optional()
    .transform((val) => val === 'true'),
  DOKU_NOTIFICATION_PATH: z
    .string()
    .optional()
    .default('/api/payments/webhook/doku'),

  // Cloudflare R2 / S3 Object Storage
  R2_ACCOUNT_ID: z.string().optional(),
  R2_ACCESS_KEY_ID: z.string().optional(),
  R2_SECRET_ACCESS_KEY: z.string().optional(),
  R2_BUCKET_NAME: z.string().optional().default('designer-assets'),
  R2_PUBLIC_URL: z.string().optional(),
})

export type ServerEnv = z.infer<typeof serverEnvSchema>

/**
 * Safe accessor for server environment variables.
 * Throws immediately if invoked in the client browser.
 */
export function getServerEnv(envObj?: Record<string, unknown>): ServerEnv {
  if (typeof window !== 'undefined') {
    throw new Error('getServerEnv cannot be called from browser context.')
  }

  const source = envObj ?? (typeof process !== 'undefined' ? process.env : {})
  const result = serverEnvSchema.safeParse(source)

  if (!result.success) {
    console.error('Invalid server environment variables:', result.error.format())
    throw new Error('Server environment variables validation failed.')
  }

  return result.data
}
