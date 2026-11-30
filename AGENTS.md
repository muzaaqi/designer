# AGENTS.md — Technical Operating Manual for Designer Marketplace

> **Read this file in full before planning, writing code, or modifying any file in this repository.**  
> This document is the single source of truth for architectural rules, team workflows, and engineering conventions.  
> For product requirements and domain specifications, refer to [`PRD.md`](PRD.md).

---

## 1. Project Overview

**Designer Marketplace** is a specialized two-sided marketplace connecting clients with freelance interior designers.
It addresses the core frictions of generic freelance platforms through:
1. **Spatial Brief Builder:** Multi-step structured room capture (dimensions, photos, floor plan, style).
2. **Offer-Based Pricing:** Desainer quotes custom price, duration, deliverables, and revision quotas after reviewing the Brief Card.
3. **Escrow & Append-Only Ledger:** Upfront payment held safely via DOKU Checkout sandbox; released to designer upon client approval.
4. **Unified Orders & Order Workspace:** Clicking any order in `/orders` opens `/orders/$orderId` combining status timeline, Brief Card, offer controls, versioned deliveries (v1, v2, Final), revision loops, completed-order reviews, and an integrated **Chat** button/panel (real-time WebSocket + R2 file attachments — never split into a standalone `/chat` route).
5. **Unified Designer Profile (`/profile` & `/designers/$designerId`):** Portfolio works are managed and displayed directly as a section inside the designer's **Profil**, not as a separate top-level section.

- **Stack:** TanStack Start (React 19, Vite, Nitro) deployed on **Render (Node.js)**
- **Database:** PostgreSQL on Neon Serverless (`@neondatabase/serverless`) via Drizzle ORM
- **Authentication:** Better Auth (Google OAuth 2.0 with explicit role onboarding: `client` or `designer`)
- **Payments:** DOKU Checkout Sandbox (Non-SNAP HMAC-SHA256 signature protocol)
- **Object Storage:** Cloudflare R2 / S3-compatible storage via Presigned PUT URLs
- **Design System:** shadcn/ui with Base UI (`@base-ui/react`), Tailwind CSS v4, minimal monochrome gallery aesthetic

---

## 2. Core Architecture Rules (Enforced Without Exception)

### Rule 1 — Base UI Primitives (`@base-ui/react`), NOT Radix UI
This project uses the modern Base UI variant of shadcn (`base-vega`).
- **NEVER use `asChild`**. Radix's `asChild` prop does not exist on Base UI components.
- **ALWAYS use the `render` prop** for polymorphism:
  ```tsx
  // BENAR:
  <Button render={<Link to="/explore" />}>Cari Desainer</Button>

  // SALAH (akan melempar runtime error):
  <Button asChild><Link to="/explore">Cari Desainer</Link></Button>
  ```

### Rule 2 — Zero Direct DB Access on Client & Server Functions Isolation
- Browser components must **never** import `db` or access database credentials.
- All server queries and mutations run inside `createServerFn` under `src/server/functions/`.
- Separate pure business logic from the transport handler to ensure easy unit testing:
  ```ts
  // Pure logic
  export async function getExploreDesignersLogic(filters: ExploreFilters) { ... }
  // Server function wrapper
  export const getExploreDesigners = createServerFn({ method: 'GET' })
    .validator((d: unknown) => filterSchema.parse(d))
    .handler(async ({ data }) => getExploreDesignersLogic(data))
  ```

### Rule 3 — Modular Drizzle Schema (`src/server/db/schema/`)
Never put all database definitions into a single `schema.ts`. Schemas are partitioned by domain:
- `auth.ts` — Better Auth tables (`user`, `session`, `account`, `verification`)
- `designers.ts` — `designer_profiles` (+ `city`, `last_seen_at`), `portfolio_items`, `favorites` (saved inspirations)
- `orders.ts` — `briefs`, `orders`, `offers`, `deliveries`, `reviews` (1–5 star ratings & comments per completed order)
- `chat.ts` — `messages` (text, R2 image & file attachments, `read_at` read receipts, `revision_note` entries)
- `ledger.ts` — `payments`, `ledger_entries`
- `index.ts` — Central barrel re-exporting all tables

### Rule 4 — Database Casing Convention
- TypeScript column properties must use `camelCase`.
- PostgreSQL physical columns must use `snake_case`.
  ```ts
  createdAt: timestamp('created_at').defaultNow().notNull(),
  startingPrice: integer('starting_price'),
  ```

### Rule 5 — Append-Only Ledger & Financial Invariants
- Balances are **never** updated directly via `UPDATE` statements.
- Every financial movement writes an immutable row into `ledger_entries` inside a database transaction (`db.transaction`):
  - `payment_received` (+ escrow)
  - `escrow_release` (- escrow, + designer available)
- Designer balances (*In Escrow* and *Available*) are calculated via SQL `SUM` aggregations.

### Rule 6 — DOKU Checkout Non-SNAP Signature Security
- Creation: Digest over raw JSON body via SHA-256, signed using HMAC-SHA256 (`node:crypto`).
- Webhook verification:
  - Must compare signature using `crypto.timingSafeEqual` to prevent timing attacks.
  - Must verify `Request-Timestamp` drift (< 300 seconds).
  - Must verify signature against the **raw request body**.
  - Handler must be idempotent (safe against DOKU redelivery).

### Rule 7 — Cloudflare R2 Direct Uploads via Presigned PUT URLs
- File uploads (room photos, portfolio images, **chat images & file attachments**, deliverables) must never buffer through the server.
- Server function issues a Presigned PUT URL via `@aws-sdk/s3-request-presigner`.
- Client uploads directly to R2 bucket.
- Client pre-compresses preview/portfolio/chat images to **WebP** in the browser before upload; **chat document/file attachments** (PDF, ZIP, sketches) and final deliverables (ZIP, PDF) are uploaded untouched.
- Private assets (room photos, chat attachments, draft previews, final deliverables) are read via authorized Presigned GET URLs (`generateR2PresignedGetUrl`).

### Rule 8 — Route Resilience & Standard Desktop Geometry
- Every route in `src/routes/` must provide:
  - `pendingComponent`: Base UI Skeletons matching the page layout.
  - `errorComponent`: Resilient error UI with human-centered copy and a "Coba Lagi" action.
- **Container Geometry Standard:**
  - Explore & Public Designer Profile (`/explore`, `/designers/$designerId`) & Landing: `max-w-7xl`
  - Operational & Workspaces (`/onboarding`, `/apply/$designerId`, `/orders`, `/orders/$orderId`, `/profile`): `mx-auto w-full max-w-4xl px-4 py-8`
- **Responsive App Navigation (Topbar & BottomNavigation):**
  - Never mount `BottomNavigation` or hamburger sheets for guests on `/` or on focus/workspace routes (`/onboarding`, `/apply/$designerId`, `/orders/$orderId`); tablet (`md`) and desktop render the same topbar links cleanly.
  - For authenticated users on top-level app screens (`/`, `/explore`, `/orders`, `/profile`), smartphone (`< md`) renders `src/components/ui/bottom-navigation.tsx` with strict 1-word labels (`Beranda`, `Cari`, `Pesanan`, `Profil` for Client; `Beranda`, `Pesanan`, `Profil` for Designer — never show `Cari` in Designer navigation, and never put `Favorit` in global navigation). Saved favorites (`Favorit`) live inside the `/explore` page as its own dedicated sub-navigation tab.

### Rule 9 — Universal Zero Emoji Policy & Strict Lucide Icons
- Emojis are strictly forbidden in UI components, buttons, badges, status indicators, and documentation.
- Always use official **Lucide React icons** (`*Icon` or standard named imports).

### Rule 10 — Clean Git Commit Format & Zero AI Attribution
- Format: `type(scope): description` (e.g. `feat(brief): add 3-step spatial form`).
- Never add `Co-Authored-By: ...` or automated AI attribution lines to git commits or pull requests.

### Rule 11 — Real-Time WebSocket Chat on Render (Node.js / Nitro)
- Order chat runs over Nitro WebSockets (`features: { websocket: true }` and `defineWebSocketHandler`) deployed on Render's persistent Node.js server.
- Every WebSocket peer connection must authenticate the Better Auth session and verify order membership (`order.clientId` or `order.designerId`) before subscribing or broadcasting.
- Persist every text/image/file message and read receipt (`read_at`) to PostgreSQL (`messages`) so chat history, attachments, and online presence (`last_seen_at`) stay consistent across reconnects.

---

## 3. Directory Structure

```
src/
├── components/
│   ├── ui/                    # shadcn Base UI primitives (button, card, input, etc.)
│   ├── brief/                 # Spatial Brief Builder form & Brief Card
│   ├── explore/               # 3-mode Explore (/explore: Desainer, Inspirasi & dedicated Favorit tab), search & filters
│   ├── order/                 # Unified /orders hub & /orders/$orderId detail workspace (brief, offer, deliveries, reviews)
│   ├── chat/                  # Order-scoped WebSocket chat panel inside /orders/$orderId (no standalone /chat route)
│   └── profile/               # Unified account & designer Profil (/profile & /designers/$designerId: bio, past works section, reviews)
├── lib/
│   ├── utils.ts               # cn export
│   ├── auth-client.ts         # Better Auth client for React
│   └── schema/                # Isomorphic Zod validation schemas
├── routes/                    # TanStack Router file-based routes
└── server/                    # Server-only code (isolated from client bundle)
    ├── env.ts                 # Type-safe Zod server environment validator
    ├── auth.ts                # Better Auth server configuration with Drizzle adapter
    ├── db/
    │   ├── index.ts           # Neon connection pool with interactive transaction support
    │   └── schema/            # Modular Drizzle schemas
    ├── functions/             # TanStack Start server functions (createServerFn)
    └── services/
        ├── doku.ts            # DOKU Checkout adapter & webhook verifier
        └── r2.ts              # Presigned PUT and GET URL generator
```

---

## 4. Quality Gates & Verification Commands

Before committing or claiming completion of any phase:
1. **Linter & Design Enforcement:** `bun run lint` (ESLint + all 6 `@shadcn/lint` rules: `no-restyle`, `no-raw-colors`, `no-arbitrary-values`, `no-inline-styles`, `no-unknown-classes`, `require-static-classes`)
2. **Type Check:** `bun x tsc --noEmit`
3. **Build Test:** `bun run build`
4. **Database Check:** `bun run db:generate`
