import { desc, eq, inArray } from 'drizzle-orm'
import { db } from '@/server/db/index.ts'
import {
  designerProfiles,
  portfolioItems,
  user,
} from '@/server/db/schema/index.ts'
import { getServerEnv } from '@/server/env.ts'
import {
  DEFAULT_ROOM_CATEGORIES,
  landingDataSchema,
} from '@/lib/schema/landing.ts'
import type { FeaturedDesigner, LandingData } from '@/lib/schema/landing.ts'

const PLACEHOLDER_DATABASE_URLS = new Set([
  'postgresql://username:password@localhost:5432/mydb',
  'postgresql://placeholder:placeholder@localhost:5432/neondb',
])

export function isDatabaseConfigured(
  databaseUrl: string,
  nodeEnv: string = process.env.NODE_ENV ?? 'development',
): boolean {
  if (!databaseUrl.trim()) {
    return false
  }
  if (nodeEnv === 'production') {
    return true
  }
  return !PLACEHOLDER_DATABASE_URLS.has(databaseUrl)
}

async function queryFeaturedDesignersFromDb(): Promise<FeaturedDesigner[]> {
  const env = getServerEnv()
  if (!isDatabaseConfigured(env.DATABASE_URL)) {
    return []
  }

  const rows = await db
    .select({
      id: designerProfiles.id,
      name: user.name,
      bio: designerProfiles.bio,
      avatarUrl: user.image,
      startingPrice: designerProfiles.startingPrice,
      styles: designerProfiles.styles,
      roomTypes: designerProfiles.roomTypes,
    })
    .from(designerProfiles)
    .innerJoin(user, eq(designerProfiles.userId, user.id))
    .where(eq(user.role, 'designer'))
    .orderBy(desc(designerProfiles.updatedAt))
    .limit(6)

  if (rows.length === 0) {
    return []
  }

  const profileIds = rows.map((row) => row.id)
  const covers = await db
    .select({
      designerId: portfolioItems.designerId,
      imageUrl: portfolioItems.imageUrl,
    })
    .from(portfolioItems)
    .where(inArray(portfolioItems.designerId, profileIds))
    .orderBy(desc(portfolioItems.isCover), portfolioItems.sortOrder)

  const coverMap = new Map<string, string>()
  for (const item of covers) {
    if (!coverMap.has(item.designerId)) {
      coverMap.set(item.designerId, item.imageUrl)
    }
  }

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    bio: row.bio,
    avatarUrl: row.avatarUrl,
    coverUrl: coverMap.get(row.id) ?? null,
    startingPrice: row.startingPrice,
    styles: row.styles,
    roomTypes: row.roomTypes,
  }))
}

export interface LandingDataDependencies {
  fetchDesigners?: () => Promise<FeaturedDesigner[]>
}

export async function getLandingDataLogic(
  deps?: LandingDataDependencies,
): Promise<LandingData> {
  const fetcher = deps?.fetchDesigners ?? queryFeaturedDesignersFromDb
  const featuredDesigners = await fetcher()

  return landingDataSchema.parse({
    roomCategories: DEFAULT_ROOM_CATEGORIES,
    featuredDesigners,
  })
}
