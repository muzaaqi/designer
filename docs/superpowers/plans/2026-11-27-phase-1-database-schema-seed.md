# Phase 1: Database Schema Sync, Migration & Seed Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Synchronize the modular Drizzle ORM PostgreSQL schema, isomorphic Zod domain validators, generated SQL migrations, `.env.example`, and an idempotent seed script with the finalized `PRD.md` specification so Phases 2–9 can build directly on real database tables and constraints.

**Architecture:** Domain enums and shared client/server Zod schemas live under `src/lib/schema/domain.ts` while Drizzle `pgTable` definitions remain modularized across `src/server/db/schema/{auth,designers,orders,chat,ledger}.ts` using `camelCase` TypeScript keys mapped to `snake_case` PostgreSQL columns. Schema changes are materialized cleanly into `drizzle/` via `bun run db:generate` and populated idempotently by a Drizzle TypeScript seed entrypoint (`src/server/db/seed.ts`), keeping `src/server/*` strictly isolated from client bundles.

**Tech Stack:** TypeScript 6, Zod 4 (`zod`), Drizzle ORM (`^0.45.1`), Drizzle Kit (`^0.31.9`), Neon Serverless PostgreSQL (`@neondatabase/serverless`), Bun test (`bun test`).

**Spec:** [`PRD.md`](../../../PRD.md) (Sections 4.2–4.6, 5, 7, 8, 9), [`AGENTS.md`](../../../AGENTS.md) (Rules 2, 3, 4, 7, 9, 10, 11), [`TASK.md`](../../../TASK.md) (Fase 1).

## Global Constraints

- Database schemas must remain partitioned by domain inside `src/server/db/schema/` and exported through `src/server/db/schema/index.ts` (`AGENTS.md` Rule 3).
- TypeScript schema properties must use `camelCase` while physical PostgreSQL column names must use `snake_case` (`AGENTS.md` Rule 4).
- Client code under `src/components/` or `src/routes/` must never import `db`, `src/server/db/*`, or `getServerEnv` (`AGENTS.md` Rule 2).
- Zero emojis across code, seed descriptions, comments, and docs (`AGENTS.md` Rule 9).
- All quality gates must pass before completion: `bun run lint`, `bun test`, `bun x tsc --noEmit`, `bun run build`, and `bun run db:generate`.
- Git commits follow `type(scope): description` without AI attribution lines (`AGENTS.md` Rule 10).

## Review Focus

- **Duplicate Favorites & Duplicate Order Reviews:** Same user favoriting one portfolio work twice or submitting a second review for the same order must be blocked by database unique indexes (`favorites_user_portfolio_uidx`, `reviews_order_uidx`) and verified by tests.
- **Invalid Review Rating & Completion Year Bounds:** Star ratings outside integer `1..5` (`0`, `6`, `4.5`) and implausible portfolio years (`1800`, `2099`) must fail Zod validation and PostgreSQL `CHECK` constraints (`reviews_rating_range`).
- **Chat Attachment Integrity vs Plain Text Messages:** Message type `'file'` or `'image'` with missing `attachmentKey`/`attachmentName` or non-positive `attachmentSize` must fail Zod validation (`attachment_size IS NULL OR attachment_size > 0` in DB), whereas `'text'` messages succeed with `null` attachment fields.
- **TS Property vs SQL Column Casing & Migration Parity:** Every new column and table in `src/server/db/schema/*.ts` must explicitly bind a `snake_case` PostgreSQL name and appear in the generated `drizzle/0001_*.sql` migration with zero pending drift on `bun run db:generate`.
- **Safe Idempotent Seeding:** Running `bun run db:seed` against an unconfigured dummy `DATABASE_URL` must abort cleanly with an explicit error, and running repeatedly against a live Postgres database must stay idempotent without duplicate rows.

---

### Task 1: Isomorphic Domain Constants & Zod Schemas

**Files:**
- Create: `src/lib/schema/domain.ts`
- Modify: `src/lib/schema/landing.ts` (reuse shared room category enum instead of duplicating)
- Test: `tests/schema.test.ts`

**Interfaces:**
- Consumes: `roomCategorySlugSchema` values (`bedroom`, `bathroom`, `kitchen`, `living_room`, `home_office`, `corridor`, `balcony`) from `src/lib/schema/landing.ts` (`PRD.md` `FR-07`).
- Produces (`src/lib/schema/domain.ts`):
  - `USER_ROLES`, `userRoleSchema` (`'client' | 'designer'`)
  - `ROOM_CATEGORIES`, `roomCategorySchema`
  - `ORDER_STATUSES`, `orderStatusSchema` (all 13 statuses from `PRD.md` Section 5: `applied`, `offered`, `declined`, `rejected`, `awaiting_payment`, `consultation`, `in_progress`, `delivered`, `revision_requested`, `completed`, `expired`, `cancelled`, `payment_expired`)
  - `OFFER_STATUSES`, `offerStatusSchema`
  - `MESSAGE_TYPES`, `messageTypeSchema` (`'text' | 'image' | 'file' | 'revision_note' | 'system'`)
  - `PAYMENT_STATUSES`, `paymentStatusSchema`
  - `LEDGER_ENTRY_TYPES`, `ledgerEntryTypeSchema`
  - `designerProfileInputSchema` (`bio`, `city`, `startingPrice`, `styles`, `roomTypes`)
  - `portfolioItemInputSchema` (`title`, `description`, `imageUrl`, `category`, `completionYear`, `isCover`, `sortOrder`)
  - `favoriteToggleSchema` (`portfolioItemId`)
  - `reviewInputSchema` (`orderId`, `rating` int `1..5`, `comment`)
  - `chatMessageInputSchema` (`orderId`, `messageType`, `content`, optional R2 attachment metadata `attachmentKey`, `attachmentName`, `attachmentMime`, `attachmentSize` validated cleanly when `messageType` is `'image'` or `'file'`)

- [ ] **Step 1: Write failing unit tests for domain enums and validation edge cases**

Create `tests/schema.test.ts`:
```ts
import { describe, expect, it } from 'bun:test'
import {
  ORDER_STATUSES,
  MESSAGE_TYPES,
  chatMessageInputSchema,
  designerProfileInputSchema,
  favoriteToggleSchema,
  orderStatusSchema,
  portfolioItemInputSchema,
  reviewInputSchema,
} from '@/lib/schema/domain'

describe('Task 1: Isomorphic Domain Schemas', () => {
  it('exposes all 13 PRD order lifecycle statuses including rejected', () => {
    expect(ORDER_STATUSES).toEqual([
      'applied',
      'offered',
      'declined',
      'rejected',
      'awaiting_payment',
      'consultation',
      'in_progress',
      'delivered',
      'revision_requested',
      'completed',
      'expired',
      'cancelled',
      'payment_expired',
    ])
    expect(orderStatusSchema.safeParse('rejected').success).toBe(true)
    expect(orderStatusSchema.safeParse('unknown').success).toBe(false)
  })

  it('validates review ratings strictly within integer 1..5', () => {
    expect(
      reviewInputSchema.safeParse({
        orderId: 'ord-1',
        rating: 5,
        comment: 'Desain ruang kerja rapi dan sesuai ukuran.',
      }).success,
    ).toBe(true)
    expect(reviewInputSchema.safeParse({ orderId: 'ord-1', rating: 0 }).success).toBe(false)
    expect(reviewInputSchema.safeParse({ orderId: 'ord-1', rating: 6 }).success).toBe(false)
    expect(reviewInputSchema.safeParse({ orderId: 'ord-1', rating: 4.5 }).success).toBe(false)
  })

  it('validates portfolio completionYear bounds and optional city', () => {
    expect(
      designerProfileInputSchema.safeParse({
        bio: 'Fokus hunian tropis modern.',
        city: 'Bandung',
        startingPrice: 2500000,
        styles: ['Japandi'],
        roomTypes: ['bedroom'],
      }).success,
    ).toBe(true)

    expect(
      portfolioItemInputSchema.safeParse({
        title: 'Kamar Tidur Utama',
        imageUrl: 'https://example.com/room.webp',
        category: 'bedroom',
        completionYear: 2025,
      }).success,
    ).toBe(true)
    expect(
      portfolioItemInputSchema.safeParse({
        title: 'Tahun Invalid',
        imageUrl: 'https://example.com/room.webp',
        category: 'bedroom',
        completionYear: 1800,
      }).success,
    ).toBe(false)
    expect(
      portfolioItemInputSchema.safeParse({
        title: 'Tahun Masa Depan',
        imageUrl: 'https://example.com/room.webp',
        category: 'bedroom',
        completionYear: 2099,
      }).success,
    ).toBe(false)
  })

  it('requires positive R2 metadata for chat image/file messages while permitting plain text', () => {
    expect(MESSAGE_TYPES).toContain('file')
    expect(
      chatMessageInputSchema.safeParse({
        orderId: 'ord-1',
        messageType: 'text',
        content: 'Boleh kirim denah ukuran kamar?',
      }).success,
    ).toBe(true)
    expect(
      chatMessageInputSchema.safeParse({
        orderId: 'ord-1',
        messageType: 'file',
        content: 'Terlampir denah PDF.',
        attachmentKey: 'orders/ord-1/chat/denah.pdf',
        attachmentName: 'denah.pdf',
        attachmentMime: 'application/pdf',
        attachmentSize: 245760,
      }).success,
    ).toBe(true)
    expect(
      chatMessageInputSchema.safeParse({
        orderId: 'ord-1',
        messageType: 'file',
        content: 'File rusak',
        attachmentKey: '',
        attachmentSize: 0,
      }).success,
    ).toBe(false)
    expect(favoriteToggleSchema.safeParse({ portfolioItemId: 'port-1' }).success).toBe(true)
  })
})
```

- [ ] **Step 2: Run test to verify failure**

Run: `bun test tests/schema.test.ts`
Expected: FAIL resolving `@/lib/schema/domain`.

- [ ] **Step 3: Implement `src/lib/schema/domain.ts` and reuse `roomCategorySchema` in `src/lib/schema/landing.ts`**

Create `src/lib/schema/domain.ts` exporting the constants (`as const`), inferred TypeScript union types (`UserRole`, `RoomCategory`, `OrderStatus`, `OfferStatus`, `MessageType`, `PaymentStatus`, `LedgerEntryType`), and Zod validation schemas above (`completionYear` bounded between `1980` and `new Date().getUTCFullYear() + 1`, `superRefine` enforcing `attachmentKey`, `attachmentName`, `attachmentMime`, and `attachmentSize > 0` whenever `messageType === 'image' || messageType === 'file'`). Update `src/lib/schema/landing.ts` to re-export `roomCategorySchema` as `roomCategorySlugSchema` (preserving existing exports so `tests/landing.test.ts` remains green).

- [ ] **Step 4: Run tests to verify Task 1 passes**

Run: `bun test tests/schema.test.ts tests/landing.test.ts`
Expected: PASS (0 failures).

- [ ] **Step 5: Commit Task 1**

```bash
git add src/lib/schema/domain.ts src/lib/schema/landing.ts tests/schema.test.ts
git commit -m "feat(schema): add shared domain enums and validation schemas"
```

---

### Task 2: Modular Drizzle Schema Updates (`designers.ts`, `orders.ts`, `chat.ts`)

**Files:**
- Modify: `src/server/db/schema/designers.ts:1-34`
- Modify: `src/server/db/schema/orders.ts:1-104`
- Modify: `src/server/db/schema/chat.ts:1-24`
- Check: `src/server/db/schema/index.ts` (already re-exports `./designers.ts`, `./orders.ts`, `./chat.ts`)
- Test: `tests/schema.test.ts`

**Interfaces:**
- Consumes: Type aliases (`OrderStatus`, `OfferStatus`, `MessageType`) or matching enums from `@/lib/schema/domain.ts` (note: use relative path `./...` or `@/lib/schema/domain.ts` cleanly for `drizzle-kit` compatibility — test `bun run db:generate` directly!).
- Produces (`src/server/db/schema/index.ts`):
  - `designerProfiles` (+ `city`, `lastSeenAt`, indexes `designer_profiles_city_idx`, `designer_profiles_last_seen_idx`)
  - `portfolioItems` (+ `completionYear`, index `portfolio_items_designer_sort_idx`, `portfolio_items_category_idx`)
  - `favorites` (`id`, `userId`, `portfolioItemId`, `createdAt`, `favorites_user_portfolio_uidx`, `favorites_user_idx`)
  - `orders` (`status: text('status').$type<OrderStatus>()`, + `declineReason`, indexes `orders_client_idx`, `orders_designer_status_idx`)
  - `offers` (+ index `offers_order_idx`), `deliveries` (+ index `deliveries_order_version_idx`)
  - `reviews` (`id`, `orderId`, `clientId`, `designerId`, `rating`, `comment`, `createdAt`, `reviews_order_uidx`, `reviews_designer_idx`, `check('reviews_rating_range', ...)`)
  - `messages` (`messageType: text('message_type').$type<MessageType>()`, `attachmentKey`, `attachmentName`, `attachmentMime`, `attachmentSize`, `readAt`, index `messages_order_created_idx`, `check('messages_attachment_size_positive', ...)`)

- [ ] **Step 1: Add failing Drizzle schema & casing/constraint tests in `tests/schema.test.ts`**

Append to `tests/schema.test.ts`:
```ts
import { getTableColumns, getTableName } from 'drizzle-orm'
import { getTableConfig } from 'drizzle-orm/pg-core'
import {
  designerProfiles,
  favorites,
  messages,
  orders,
  portfolioItems,
  reviews,
} from '@/server/db/schema/index'

describe('Task 2: Modular Drizzle Schemas & Constraints', () => {
  it('adds city, lastSeenAt, completionYear, and favorites with snake_case DB columns', () => {
    const profileCols = getTableColumns(designerProfiles)
    expect(profileCols.city.name).toBe('city')
    expect(profileCols.lastSeenAt.name).toBe('last_seen_at')

    const portfolioCols = getTableColumns(portfolioItems)
    expect(portfolioCols.completionYear.name).toBe('completion_year')

    expect(getTableName(favorites)).toBe('favorites')
    const favCols = getTableColumns(favorites)
    expect(favCols.userId.name).toBe('user_id')
    expect(favCols.portfolioItemId.name).toBe('portfolio_item_id')
    const favConfig = getTableConfig(favorites)
    expect(favConfig.indexes.some((idx) => idx.config.unique)).toBe(true)
  })

  it('adds declineReason, reviews table with unique order index and 1..5 check, and message R2/readAt columns', () => {
    const orderCols = getTableColumns(orders)
    expect(orderCols.declineReason.name).toBe('decline_reason')

    expect(getTableName(reviews)).toBe('reviews')
    const revCols = getTableColumns(reviews)
    expect(revCols.orderId.name).toBe('order_id')
    expect(revCols.rating.name).toBe('rating')
    const revConfig = getTableConfig(reviews)
    expect(revConfig.indexes.some((idx) => idx.config.unique)).toBe(true)
    expect(revConfig.checks.some((c) => c.name === 'reviews_rating_range')).toBe(true)

    const msgCols = getTableColumns(messages)
    expect(msgCols.attachmentKey.name).toBe('attachment_key')
    expect(msgCols.attachmentName.name).toBe('attachment_name')
    expect(msgCols.attachmentMime.name).toBe('attachment_mime')
    expect(msgCols.attachmentSize.name).toBe('attachment_size')
    expect(msgCols.readAt.name).toBe('read_at')
    const msgConfig = getTableConfig(messages)
    expect(
      msgConfig.checks.some((c) => c.name === 'messages_attachment_size_positive'),
    ).toBe(true)
  })
})
```

- [ ] **Step 2: Run test to verify failure**

Run: `bun test tests/schema.test.ts`
Expected: FAIL because `favorites`, `reviews`, `city`, `lastSeenAt`, `completionYear`, `declineReason`, `attachmentKey`, and `readAt` do not exist yet.

- [ ] **Step 3: Update `src/server/db/schema/designers.ts`, `orders.ts`, and `chat.ts`**

1. In `src/server/db/schema/designers.ts`:
   - Import `index`, `uniqueIndex` from `'drizzle-orm/pg-core'`.
   - Add `city: text('city')` and `lastSeenAt: timestamp('last_seen_at')` to `designerProfiles`, plus `(table) => [index('designer_profiles_city_idx').on(table.city), index('designer_profiles_last_seen_idx').on(table.lastSeenAt)]`.
   - Add `completionYear: integer('completion_year')` to `portfolioItems`, plus `(table) => [index('portfolio_items_designer_sort_idx').on(table.designerId, table.sortOrder), index('portfolio_items_category_idx').on(table.category)]`.
   - Add `favorites` `pgTable` with `userId` (`cascade`), `portfolioItemId` (`cascade`), `createdAt`, and `(table) => [uniqueIndex('favorites_user_portfolio_uidx').on(table.userId, table.portfolioItemId), index('favorites_user_idx').on(table.userId)]`.
2. In `src/server/db/schema/orders.ts`:
   - Import `sql` from `'drizzle-orm'` and `check`, `index`, `uniqueIndex` from `'drizzle-orm/pg-core'`.
   - Include `'rejected'` in exported `OrderStatus` union.
   - Add `declineReason: text('decline_reason')` to `orders`, plus indexes on `clientId` and `(designerId, status)`, and indexes on `offers.orderId` and `(deliveries.orderId, deliveries.versionNumber)`.
   - Add `reviews` `pgTable` referencing `orders.id` (`cascade`), `user.id` (`clientId` & `designerId`, `cascade`), `rating: integer('rating').notNull()`, `comment: text('comment')`, `createdAt`, plus `(table) => [uniqueIndex('reviews_order_uidx').on(table.orderId), index('reviews_designer_idx').on(table.designerId), check('reviews_rating_range', sql\`${table.rating} >= 1 AND ${table.rating} <= 5\`)]`.
3. In `src/server/db/schema/chat.ts`:
   - Import `sql` from `'drizzle-orm'` and `check`, `index`, `integer` from `'drizzle-orm/pg-core'`.
   - Update exported `MessageType` to `'text' | 'image' | 'file' | 'revision_note' | 'system'`.
   - Replace `attachmentUrl` with `attachmentKey: text('attachment_key')`, `attachmentName: text('attachment_name')`, `attachmentMime: text('attachment_mime')`, `attachmentSize: integer('attachment_size')`, and add `readAt: timestamp('read_at')`, plus `(table) => [index('messages_order_created_idx').on(table.orderId, table.createdAt), check('messages_attachment_size_positive', sql\`${table.attachmentSize} IS NULL OR ${table.attachmentSize} > 0\`)]`.

- [ ] **Step 4: Run tests to verify Task 2 passes**

Run: `bun test tests/schema.test.ts`
Expected: PASS (0 failures).

- [ ] **Step 5: Commit Task 2**

```bash
git add src/server/db/schema/designers.ts src/server/db/schema/orders.ts src/server/db/schema/chat.ts tests/schema.test.ts
git commit -m "feat(db): add favorites, reviews, profile location, and chat R2 schema columns"
```

---

### Task 3: Generate Drizzle Migration & Sync Neon Database

**Files:**
- Create: `drizzle/0001_*.sql` & update `drizzle/meta/_journal.json` + snapshot via `drizzle-kit generate`
- Test: `tests/schema.test.ts`

**Interfaces:**
- Consumes: `drizzle.config.ts`, `src/server/db/schema/index.ts`.
- Produces: Generated SQL migration under `drizzle/0001_*.sql` matching schema snapshot cleanly.

- [ ] **Step 1: Generate migration SQL using `bun run db:generate`**

Run: `bun run db:generate`
Expected: Creates one `drizzle/0001_*.sql` file and updates `drizzle/meta/_journal.json` with exit code `0`. Run `bun run db:generate` a second time immediately and verify it reports `"No schema changes, nothing to migrate"`.

- [ ] **Step 2: Add migration SQL verification test to `tests/schema.test.ts`**

Append to `tests/schema.test.ts`:
```ts
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

describe('Task 3: Generated Migration Integrity', () => {
  it('generates migration SQL containing favorites, reviews, and altered columns', () => {
    const drizzleDir = join(process.cwd(), 'drizzle')
    const sqlFiles = readdirSync(drizzleDir).filter((f) => f.endsWith('.sql')).sort()
    expect(sqlFiles.length).toBeGreaterThanOrEqual(2)
    const latestSql = readFileSync(join(drizzleDir, sqlFiles[sqlFiles.length - 1]!), 'utf8')

    expect(latestSql).toContain('CREATE TABLE "favorites"')
    expect(latestSql).toContain('CREATE TABLE "reviews"')
    expect(latestSql).toContain('"city"')
    expect(latestSql).toContain('"last_seen_at"')
    expect(latestSql).toContain('"completion_year"')
    expect(latestSql).toContain('"decline_reason"')
    expect(latestSql).toContain('"attachment_key"')
    expect(latestSql).toContain('"read_at"')
    expect(latestSql).toContain('reviews_rating_range')
  })
})
```

- [ ] **Step 3: Apply schema changes to live Neon DB (when `.env.local` `DATABASE_URL` is configured) & verify test passes**

First run `bun test tests/schema.test.ts`.
Then check connectivity safely without echoing secrets (`node -e` checking `isDatabaseConfigured`): if `DATABASE_URL` points to Neon/Postgres, check existing DB tables (`__drizzle_migrations` vs existing pushed tables) and apply via `bun run db:migrate` (or `bun run db:push` only if `0000` was originally pushed without `__drizzle_migrations` table, keeping existing auth/session rows untouched). Record exact behavior observed.

- [ ] **Step 4: Commit Task 3**

```bash
git add drizzle tests/schema.test.ts
git commit -m "chore(db): generate migration for updated marketplace schema"
```

---

### Task 4: Sync `.env.example`, Add Idempotent Seed Script & Update `TASK.md`

**Files:**
- Modify: `.env.example`
- Modify: `package.json` (add `"db:seed": "tsx src/server/db/seed.ts"` or `"bun run src/server/db/seed.ts"`)
- Create: `src/server/db/seed.ts`
- Modify: `TASK.md` (check off Fase 1 items once verified)
- Test: `tests/schema.test.ts`

**Interfaces:**
- Consumes: `db` & schema tables from `@/server/db/index.ts` and `@/server/db/schema/index.ts`, `getServerEnv` from `@/server/env.ts`, `isDatabaseConfigured` from `@/server/services/landing.ts`.
- Produces (`src/server/db/seed.ts`):
  - `getSampleSeedDataset(): SeedDataset` (pure deterministic builder returning 4 Indonesian interior designers across Jakarta, Bandung, Surabaya, and Yogyakarta with `city`, `startingPrice`, `styles`, `roomTypes`, `portfolioItems` with `completionYear` & `isCover`, plus 1 sample client, `favorites`, and sample `reviews` anchored to a `completed` sample order so rating queries and `/explore` immediately have consistent data; zero fake marketing metrics)
  - `SeedOptions = { DATABASE_URL?: string; nodeEnv?: string }`
  - `seedDatabase(database?: Database, options?: SeedOptions): Promise<{ designersSeeded: number; portfolioSeeded: number; reviewsSeeded: number }>` (idempotent `onConflictDoNothing` / deterministic IDs so repeated runs are safe; throws explicit Error if `DATABASE_URL` is unconfigured/dummy)

- [ ] **Step 1: Write failing tests for seed dataset validity, `.env.example` completeness, and dummy URL guard**

Append to `tests/schema.test.ts`:
```ts
import { getSampleSeedDataset, seedDatabase } from '@/server/db/seed'
import {
  designerProfileInputSchema,
  portfolioItemInputSchema,
  reviewInputSchema,
} from '@/lib/schema/domain'

describe('Task 4: Environment Template & Idempotent Seed', () => {
  it('documents all serverEnvSchema keys in .env.example', () => {
    const envExample = readFileSync(join(process.cwd(), '.env.example'), 'utf8')
    const expectedKeys = [
      'DATABASE_URL',
      'DATABASE_URL_POOLER',
      'BETTER_AUTH_SECRET',
      'BETTER_AUTH_URL',
      'GOOGLE_CLIENT_ID',
      'GOOGLE_CLIENT_SECRET',
      'DOKU_CLIENT_ID',
      'DOKU_SECRET_KEY',
      'DOKU_IS_PRODUCTION',
      'DOKU_NOTIFICATION_PATH',
      'R2_ACCOUNT_ID',
      'R2_ACCESS_KEY_ID',
      'R2_SECRET_ACCESS_KEY',
      'R2_BUCKET_NAME',
      'R2_PUBLIC_URL',
    ]
    for (const key of expectedKeys) {
      expect(envExample).toContain(`${key}=`)
    }
  })

  it('produces schema-valid deterministic seed records without fake ratings', () => {
    const data = getSampleSeedDataset()
    expect(data.designers.length).toBeGreaterThanOrEqual(4)
    expect(data.portfolioItems.length).toBeGreaterThanOrEqual(6)

    for (const designer of data.designers) {
      expect(designerProfileInputSchema.safeParse(designer.profile).success).toBe(true)
    }
    for (const item of data.portfolioItems) {
      expect(portfolioItemInputSchema.safeParse(item).success).toBe(true)
    }
    for (const rev of data.reviews) {
      expect(reviewInputSchema.safeParse(rev).success).toBe(true)
    }
  })

  it('refuses seeding when DATABASE_URL is a dummy placeholder outside production', async () => {
    await expect(
      seedDatabase(undefined, {
        DATABASE_URL: 'postgresql://username:password@localhost:5432/mydb',
        nodeEnv: 'development',
      }),
    ).rejects.toThrow('DATABASE_URL')
  })
})
```

- [ ] **Step 2: Run test to verify failure**

Run: `bun test tests/schema.test.ts`
Expected: FAIL resolving `@/server/db/seed` and missing `.env.example` keys.

- [ ] **Step 3: Update `.env.example`, create `src/server/db/seed.ts`, and add `"db:seed"` to `package.json`**

1. Update `.env.example` with commented groups for Neon, Better Auth / Google OAuth, DOKU Checkout Sandbox, and Cloudflare R2 covering every key checked by `src/server/env.ts` (zero secret values).
2. Implement `src/server/db/seed.ts`:
   - Keep pure `getSampleSeedDataset()` separate from DB execution (`AGENTS.md` Rule 2 pattern).
   - Use deterministic IDs (e.g. `seed-user-designer-1`..`4`, `seed-profile-1`..`4`, `seed-portfolio-1`..`8`, `seed-user-client-1`, `seed-brief-1`, `seed-order-1`, `seed-review-1`, `seed-favorite-1`) and `onConflictDoNothing()` inside `database.transaction` so repeated `bun run db:seed` executions are 100% idempotent.
   - Check `isDatabaseConfigured(databaseUrl, nodeEnv)` at the start of `seedDatabase` so dummy URLs fail cleanly with a clear instructions error.
   - Add CLI guard (`if (import.meta.main)`) invoking `seedDatabase()` and closing `pool.end()` cleanly.
3. Add `"db:seed": "bun run src/server/db/seed.ts"` to `package.json` `scripts`.

- [ ] **Step 4: Run seed (if live DB configured) + full verification suite + check `TASK.md` Fase 1**

Run: `bun test tests/schema.test.ts` (PASS).
If live Neon `DATABASE_URL` is configured, run `bun run db:seed` twice consecutively and verify both succeed cleanly without duplicate errors.
Update Fase 1 items in `TASK.md` from `[ ]` to `[x]` strictly for items verified complete.
Run complete quality gates across the entire repo:
`bun run lint && bun test && bun x tsc --noEmit && bun run build && bun run db:generate`
Expected: 0 lint errors, all tests passing, 0 type errors, client & Nitro SSR build succeeds, and `db:generate` reports no pending schema changes. Also confirm no `src/server/` imports leaked into `.output/public/assets/`.

- [ ] **Step 5: Commit Task 4**

```bash
git add .env.example package.json src/server/db/seed.ts TASK.md tests/schema.test.ts
git commit -m "feat(db): add env template and idempotent database seed"
```
