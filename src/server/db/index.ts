import { Pool } from '@neondatabase/serverless'
import { drizzle } from 'drizzle-orm/neon-serverless'
import * as schema from './schema/index.ts'
import { getServerEnv } from '@/server/env.ts'

const env = getServerEnv()

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
})

export const db = drizzle(pool, { schema })

export type Database = typeof db
