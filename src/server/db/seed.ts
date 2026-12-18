import type {
  LedgerEntryType,
  OfferStatus,
  OrderStatus,
  PaymentStatus,
  RoomCategory,
  UserRole,
} from '../../lib/schema/domain.ts'
import { isDatabaseConfigured } from '../services/landing.ts'
import type { Database } from './index.ts'
import {
  briefs,
  designerProfiles,
  favorites,
  ledgerEntries,
  messages,
  offers,
  orders,
  payments,
  portfolioItems,
  reviews,
  user,
} from './schema/index.ts'

export interface SeedUserRecord {
  id: string
  name: string
  email: string
  emailVerified: boolean
  image: string
  role: UserRole
}

export interface SeedDesignerBundle {
  user: SeedUserRecord
  profile: {
    id: string
    userId: string
    bio: string
    city: string
    startingPrice: number | null
    styles: string[]
    roomTypes: RoomCategory[]
    lastSeenAt: Date
  }
}

export interface SeedPortfolioRecord {
  id: string
  designerId: string
  title: string
  description: string
  imageUrl: string
  category: RoomCategory
  completionYear: number
  isCover: boolean
  sortOrder: number
}

export interface SeedReviewRecord {
  id: string
  orderId: string
  clientId: string
  designerId: string
  rating: number
  comment: string
}

export interface SeedDataset {
  admin: SeedUserRecord
  designers: SeedDesignerBundle[]
  portfolioItems: SeedPortfolioRecord[]
  client: SeedUserRecord
  brief: {
    id: string
    clientId: string
    roomCategory: RoomCategory
    lengthM: string
    widthM: string
    ceilingHeightM: string
    floorAreaM2: string
    roomPhotos: string[]
    stylePreference: string
    budgetMin: number
    budgetMax: number
    constraintsNotes: string
    inspirationUrls: string[]
  }
  order: {
    id: string
    briefId: string
    clientId: string
    designerId: string
    status: OrderStatus
    activeOfferId: string
    workStartedAt: Date
    completedAt: Date
  }
  offer: {
    id: string
    orderId: string
    designerId: string
    price: number
    durationDays: number
    deliverables: string[]
    maxRevisions: number
    status: OfferStatus
    expiresAt: Date
  }
  payment: {
    id: string
    orderId: string
    offerId: string
    invoiceNumber: string
    amount: number
    status: PaymentStatus
    paidAt: Date
  }
  ledgerEntries: Array<{
    id: string
    orderId: string
    designerId: string
    entryType: LedgerEntryType
    amount: number
    notes: string
  }>
  welcomeMessage: {
    id: string
    orderId: string
    senderId: string
    content: string
    readAt: Date
  }
  favorites: Array<{
    id: string
    userId: string
    portfolioItemId: string
  }>
  reviews: SeedReviewRecord[]
}

export interface SeedOptions {
  DATABASE_URL?: string
  nodeEnv?: string
}

/**
 * Deterministic, schema-valid sample dataset covering designers across major
 * Indonesian cities, portfolio works, a completed sample order, and review.
 */
export function getSampleSeedDataset(): SeedDataset {
  const now = new Date('2026-11-20T09:00:00.000Z')
  const earlier = new Date('2026-11-10T09:00:00.000Z')

  const designers: SeedDesignerBundle[] = [
    {
      user: {
        id: 'seed-user-designer-1',
        name: 'Arunika Studio',
        email: 'arunika.studio@example.com',
        emailVerified: true,
        image:
          'https://images.unsplash.com/photo-1622626426572-c268eb006092?auto=format&fit=crop&w=240&q=82',
        role: 'designer',
      },
      profile: {
        id: 'seed-profile-1',
        userId: 'seed-user-designer-1',
        bio: 'Merancang kamar tidur dan ruang keluarga bergaya Japandi dengan material kayu hangat.',
        city: 'Bandung',
        startingPrice: 2500000,
        styles: ['Japandi', 'Warm Minimalist'],
        roomTypes: ['bedroom', 'living_room'],
        lastSeenAt: now,
      },
    },
    {
      user: {
        id: 'seed-user-designer-2',
        name: 'Raka Pratama',
        email: 'raka.pratama@example.com',
        emailVerified: true,
        image:
          'https://images.unsplash.com/photo-1600896997793-b8ed3459a17f?auto=format&fit=crop&w=240&q=82',
        role: 'designer',
      },
      profile: {
        id: 'seed-profile-2',
        userId: 'seed-user-designer-2',
        bio: 'Spesialis dapur kompak dan ruang kerja ergonomis untuk apartemen perkotaan.',
        city: 'Jakarta',
        startingPrice: 3200000,
        styles: ['Modern', 'Scandinavian'],
        roomTypes: ['kitchen', 'home_office'],
        lastSeenAt: now,
      },
    },
    {
      user: {
        id: 'seed-user-designer-3',
        name: 'Nara Atelier',
        email: 'nara.atelier@example.com',
        emailVerified: true,
        image:
          'https://images.unsplash.com/photo-1638091235935-7a08f5117a6d?auto=format&fit=crop&w=240&q=82',
        role: 'designer',
      },
      profile: {
        id: 'seed-profile-3',
        userId: 'seed-user-designer-3',
        bio: 'Fokus tata cahaya alami dan palet batu alam untuk kamar mandi serta ruang santai.',
        city: 'Yogyakarta',
        startingPrice: 2000000,
        styles: ['Tropical Modern', 'Minimalist'],
        roomTypes: ['bathroom', 'balcony', 'bedroom'],
        lastSeenAt: earlier,
      },
    },
    {
      user: {
        id: 'seed-user-designer-4',
        name: 'Svara Interior',
        email: 'svara.interior@example.com',
        emailVerified: true,
        image:
          'https://images.unsplash.com/photo-1622626426572-c268eb006092?auto=format&fit=crop&w=240&q=82',
        role: 'designer',
      },
      profile: {
        id: 'seed-profile-4',
        userId: 'seed-user-designer-4',
        bio: 'Desain ruang makan, koridor, dan hunian keluarga fungsional dengan gambar kerja rinci.',
        city: 'Surabaya',
        startingPrice: 2800000,
        styles: ['Contemporary', 'Industrial'],
        roomTypes: ['living_room', 'kitchen', 'corridor'],
        lastSeenAt: now,
      },
    },
  ]

  const portfolioItemsList: SeedPortfolioRecord[] = [
    {
      id: 'seed-portfolio-1',
      designerId: 'seed-profile-1',
      title: 'Kamar Tidur Utama Dago',
      description: 'Penataan lemari tanam oak dan pencahayaan tidak langsung yang menenangkan.',
      imageUrl:
        'https://images.unsplash.com/photo-1663811397302-8268848ca312?auto=format&fit=crop&w=900&q=84',
      category: 'bedroom',
      completionYear: 2025,
      isCover: true,
      sortOrder: 0,
    },
    {
      id: 'seed-portfolio-2',
      designerId: 'seed-profile-1',
      title: 'Ruang Keluarga Terbuka',
      description: 'Sirkulasi lapang dengan bukaan jendela penuh dan furnitur rendah.',
      imageUrl:
        'https://images.unsplash.com/photo-1663811397561-32239541a455?auto=format&fit=crop&w=900&q=84',
      category: 'living_room',
      completionYear: 2024,
      isCover: false,
      sortOrder: 1,
    },
    {
      id: 'seed-portfolio-3',
      designerId: 'seed-profile-2',
      title: 'Dapur Island Kemang',
      description: 'Kabinet matte beige dengan meja pulau kayu solid untuk ruang 3 x 4 meter.',
      imageUrl:
        'https://images.unsplash.com/photo-1663811396733-4dc430f0115d?auto=format&fit=crop&w=900&q=84',
      category: 'kitchen',
      completionYear: 2025,
      isCover: true,
      sortOrder: 0,
    },
    {
      id: 'seed-portfolio-4',
      designerId: 'seed-profile-2',
      title: 'Ruang Kerja Sudut Apartemen',
      description: 'Meja kerja dua monitor lengkap dengan rak buku vertikal hemat tempat.',
      imageUrl:
        'https://images.unsplash.com/photo-1663811397200-c2de7bbc5110?auto=format&fit=crop&w=900&q=84',
      category: 'home_office',
      completionYear: 2024,
      isCover: false,
      sortOrder: 1,
    },
    {
      id: 'seed-portfolio-5',
      designerId: 'seed-profile-3',
      title: 'Kamar Mandi Batu Alam',
      description: 'Area kering-basah terpisah dengan partisi kaca dan aksen terrazzo hangat.',
      imageUrl:
        'https://images.unsplash.com/photo-1663811396681-8d1e6caa4da9?auto=format&fit=crop&w=900&q=84',
      category: 'bathroom',
      completionYear: 2025,
      isCover: true,
      sortOrder: 0,
    },
    {
      id: 'seed-portfolio-6',
      designerId: 'seed-profile-4',
      title: 'Ruang Tamu & Makan Terpadu',
      description: 'Penggabungan area duduk dan meja makan keluarga tanpa sekat masif.',
      imageUrl:
        'https://images.unsplash.com/photo-1663811397200-c2de7bbc5110?auto=format&fit=crop&w=900&q=84',
      category: 'living_room',
      completionYear: 2025,
      isCover: true,
      sortOrder: 0,
    },
  ]

  const admin: SeedUserRecord = {
    id: 'seed-user-admin-1',
    name: 'Admin Ruang Desain',
    email: 'admin@ruangdesain.id',
    emailVerified: true,
    image:
      'https://images.unsplash.com/photo-1638091235935-7a08f5117a6d?auto=format&fit=crop&w=240&q=82',
    role: 'admin',
  }

  const client: SeedUserRecord = {
    id: 'seed-user-client-1',
    name: 'Dimas Pratama',
    email: 'dimas.pratama@example.com',
    emailVerified: true,
    image:
      'https://images.unsplash.com/photo-1638091235935-7a08f5117a6d?auto=format&fit=crop&w=240&q=82',
    role: 'client',
  }

  return {
    admin,
    designers,
    portfolioItems: portfolioItemsList,
    client,
    brief: {
      id: 'seed-brief-1',
      clientId: client.id,
      roomCategory: 'bedroom',
      lengthM: '4.00',
      widthM: '3.50',
      ceilingHeightM: '2.90',
      floorAreaM2: '14.00',
      roomPhotos: [
        'https://images.unsplash.com/photo-1663811397302-8268848ca312?auto=format&fit=crop&w=900&q=84',
        'https://images.unsplash.com/photo-1663811397561-32239541a455?auto=format&fit=crop&w=900&q=84',
      ],
      stylePreference: 'Japandi',
      budgetMin: 2500000,
      budgetMax: 4000000,
      constraintsNotes: 'Jendela di sisi timur tidak boleh tertutup lemari.',
      inspirationUrls: [portfolioItemsList[0].imageUrl],
    },
    offer: {
      id: 'seed-offer-1',
      orderId: 'seed-order-1',
      designerId: 'seed-user-designer-1',
      price: 3000000,
      durationDays: 7,
      deliverables: ['Denah 2D', 'Render 3D', 'Gambar Kerja Teknis'],
      maxRevisions: 2,
      status: 'accepted',
      expiresAt: now,
    },
    order: {
      id: 'seed-order-1',
      briefId: 'seed-brief-1',
      clientId: client.id,
      designerId: 'seed-user-designer-1',
      status: 'completed',
      activeOfferId: 'seed-offer-1',
      workStartedAt: earlier,
      completedAt: now,
    },
    payment: {
      id: 'seed-payment-1',
      orderId: 'seed-order-1',
      offerId: 'seed-offer-1',
      invoiceNumber: 'INV-SEED-0001',
      amount: 3000000,
      status: 'paid',
      paidAt: earlier,
    },
    ledgerEntries: [
      {
        id: 'seed-ledger-1',
        orderId: 'seed-order-1',
        designerId: 'seed-user-designer-1',
        entryType: 'payment_received',
        amount: 3000000,
        notes: 'Sample verified DOKU payment into escrow',
      },
      {
        id: 'seed-ledger-2',
        orderId: 'seed-order-1',
        designerId: 'seed-user-designer-1',
        entryType: 'escrow_release',
        amount: 3000000,
        notes: 'Escrow released upon sample order completion',
      },
    ],
    welcomeMessage: {
      id: 'seed-message-1',
      orderId: 'seed-order-1',
      senderId: 'seed-user-designer-1',
      content: 'Halo Dimas, ukuran kamar 4 x 3,5 meter sudah saya pelajari.',
      readAt: now,
    },
    favorites: [
      {
        id: 'seed-favorite-1',
        userId: client.id,
        portfolioItemId: 'seed-portfolio-1',
      },
    ],
    reviews: [
      {
        id: 'seed-review-1',
        orderId: 'seed-order-1',
        clientId: client.id,
        designerId: 'seed-user-designer-1',
        rating: 5,
        comment: 'Tata letak lemari pas dengan jendela timur dan gambar kerjanya mudah dibaca tukang.',
      },
    ],
  }
}

/**
 * Populates Neon PostgreSQL idempotently using deterministic IDs and ON CONFLICT DO NOTHING.
 */
export async function seedDatabase(
  database?: Database,
  options?: SeedOptions,
): Promise<{
  designersSeeded: number
  portfolioSeeded: number
  reviewsSeeded: number
}> {
  const databaseUrl =
    options?.DATABASE_URL ??
    (typeof process !== 'undefined' ? process.env.DATABASE_URL : undefined) ??
    ''
  const nodeEnv = options?.nodeEnv ?? process.env.NODE_ENV ?? 'development'

  if (!isDatabaseConfigured(databaseUrl, nodeEnv)) {
    throw new Error(
      'DATABASE_URL is empty or points to a placeholder value. Configure a real Neon URL in .env.local before running db:seed.',
    )
  }

  const targetDb = database ?? (await import('./index.ts')).db
  const data = getSampleSeedDataset()

  await targetDb.transaction(async (tx) => {
    await tx
      .insert(user)
      .values([data.admin, data.client, ...data.designers.map((d) => d.user)])
      .onConflictDoNothing()

    await tx
      .insert(designerProfiles)
      .values(data.designers.map((d) => d.profile))
      .onConflictDoNothing()

    await tx
      .insert(portfolioItems)
      .values(data.portfolioItems)
      .onConflictDoNothing()

    await tx.insert(briefs).values(data.brief).onConflictDoNothing()

    await tx
      .insert(orders)
      .values({
        id: data.order.id,
        briefId: data.order.briefId,
        clientId: data.order.clientId,
        designerId: data.order.designerId,
        status: data.order.status,
        activeOfferId: data.order.activeOfferId,
        workStartedAt: data.order.workStartedAt,
        completedAt: data.order.completedAt,
      })
      .onConflictDoNothing()

    await tx.insert(offers).values(data.offer).onConflictDoNothing()

    await tx.insert(payments).values(data.payment).onConflictDoNothing()

    await tx
      .insert(ledgerEntries)
      .values(data.ledgerEntries)
      .onConflictDoNothing()

    await tx
      .insert(messages)
      .values(data.welcomeMessage)
      .onConflictDoNothing()

    await tx.insert(favorites).values(data.favorites).onConflictDoNothing()

    await tx.insert(reviews).values(data.reviews).onConflictDoNothing()
  })

  return {
    designersSeeded: data.designers.length,
    portfolioSeeded: data.portfolioItems.length,
    reviewsSeeded: data.reviews.length,
  }
}

if (import.meta.main) {
  seedDatabase()
    .then(async (summary) => {
      console.log('Seed completed:', summary)
      const { pool } = await import('./index.ts')
      await pool.end()
    })
    .catch((err) => {
      console.error('Seed failed:', err)
      process.exitCode = 1
    })
}
