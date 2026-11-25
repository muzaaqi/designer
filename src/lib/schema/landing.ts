import { z } from 'zod'

export const roomCategorySlugSchema = z.enum([
  'bedroom',
  'bathroom',
  'kitchen',
  'living_room',
  'home_office',
  'corridor',
  'balcony',
])

export type RoomCategorySlug = z.infer<typeof roomCategorySlugSchema>

export const roomCategoryItemSchema = z.object({
  slug: roomCategorySlugSchema,
  title: z.string().min(1),
  subtitle: z.string().min(1),
  imageUrl: z.string().url(),
  imageAlt: z.string().min(1),
})

export type RoomCategoryItem = z.infer<typeof roomCategoryItemSchema>

export const featuredDesignerSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  bio: z.string().nullable(),
  avatarUrl: z.string().nullable(),
  coverUrl: z.string().nullable(),
  startingPrice: z.number().int().nonnegative().nullable(),
  styles: z.array(z.string()),
  roomTypes: z.array(z.string()),
})

export type FeaturedDesigner = z.infer<typeof featuredDesignerSchema>

export const landingDataSchema = z.object({
  roomCategories: z.array(roomCategoryItemSchema),
  featuredDesigners: z.array(featuredDesignerSchema),
})

export type LandingData = z.infer<typeof landingDataSchema>

export const DEFAULT_ROOM_CATEGORIES: RoomCategoryItem[] = [
  {
    slug: 'bedroom',
    title: 'Kamar Tidur',
    subtitle: 'Hangat & menenangkan',
    imageUrl:
      'https://images.unsplash.com/photo-1663811397302-8268848ca312?auto=format&fit=crop&w=900&q=84',
    imageAlt: 'Interior kamar tidur modern dengan pencahayaan hangat',
  },
  {
    slug: 'bathroom',
    title: 'Kamar Mandi',
    subtitle: 'Bersih & lega',
    imageUrl:
      'https://images.unsplash.com/photo-1663811396681-8d1e6caa4da9?auto=format&fit=crop&w=900&q=84',
    imageAlt: 'Interior kamar mandi modern bernuansa batu alam',
  },
  {
    slug: 'kitchen',
    title: 'Dapur',
    subtitle: 'Rapi & fungsional',
    imageUrl:
      'https://images.unsplash.com/photo-1663811396733-4dc430f0115d?auto=format&fit=crop&w=900&q=84',
    imageAlt: 'Interior dapur modern minimalis dengan meja dapur kayu',
  },
]

const idrFormatter = new Intl.NumberFormat('id-ID')

export function formatStartingPrice(price: number | null): string {
  if (price === null || price <= 0) {
    return 'Harga sesuai penawaran'
  }
  return `Mulai dari Rp ${idrFormatter.format(price)}`
}
