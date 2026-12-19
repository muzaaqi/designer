# Designer

A two-sided interior design marketplace that connects clients with freelance interior designers through structured spatial briefs, offer-based quotes, DOKU escrow payments, and integrated order chat with versioned deliveries.

<p align="center">
  <a href="https://tanstack.com/start"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/TanStack%20Start-1.169.svg?logo=tanstack&variant=secondary&size=sm&mode=dark" /><img src="https://shieldcn.dev/badge/TanStack%20Start-1.169.svg?logo=tanstack&variant=secondary&size=sm&mode=light" alt="TanStack Start" /></picture></a>
  <a href="https://bun.sh"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/Bun-Runtime.svg?logo=bun&variant=secondary&size=sm&mode=dark" /><img src="https://shieldcn.dev/badge/Bun-Runtime.svg?logo=bun&variant=secondary&size=sm&mode=light" alt="Bun" /></picture></a>
  <a href="https://neon.tech"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/Neon-PostgreSQL.svg?logo=postgresql&variant=secondary&size=sm&mode=dark" /><img src="https://shieldcn.dev/badge/Neon-PostgreSQL.svg?logo=postgresql&variant=secondary&size=sm&mode=light" alt="Neon PostgreSQL" /></picture></a>
  <a href="https://orm.drizzle.team"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/ORM-Drizzle.svg?logo=drizzle&variant=secondary&size=sm&mode=dark" /><img src="https://shieldcn.dev/badge/ORM-Drizzle.svg?logo=drizzle&variant=secondary&size=sm&mode=light" alt="Drizzle ORM" /></picture></a>
  <a href="https://render.com"><picture><source media="(prefers-color-scheme: dark)" srcset="https://shieldcn.dev/badge/Deploy-Render.svg?logo=render&variant=secondary&size=sm&mode=dark" /><img src="https://shieldcn.dev/badge/Deploy-Render.svg?logo=render&variant=secondary&size=sm&mode=light" alt="Deploy Render" /></picture></a>
</p>

## Table of Contents

- [Key Features](#key-features)
- [Tech Stack](#tech-stack)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Environment Configuration](#environment-configuration)
- [Running the Project](#running-the-project)
- [Directory Structure](#directory-structure)
- [Contributing](#contributing)
- [License](#license)

## Key Features

- **Google OAuth & Role Onboarding** — Sign in with Google via Better Auth and select a role (`Client` or `Designer`) validated on the server.
- **Dual-Mode Explore (`/explore`)** — Browse interior designers, room inspirations, and saved favorites with search and multi-criteria filtering (room type, style, price range, rating, city, online status).
- **Unified Designer Profile** — View bio, location, online indicator, starting price, past portfolio works, and verified client reviews in one place.
- **Spatial Brief Builder (`/apply/$designerId`)** — Multi-step brief capturing room category, dimensions (`L × W × H`), existing room photos, style preferences, and saved inspirations compiled into a Brief Card.
- **Offer-Based Pricing & DOKU Escrow** — Designers send custom quotes (price, duration, deliverables, max revisions); clients accept and pay via DOKU Checkout sandbox before work begins.
- **Order Workspace & Real-Time Chat (`/orders/$orderId`)** — Track status timeline, manage versioned deliveries (`v1`, `v2`, `Final`), request revisions, approve final uncompressed files, leave verified reviews, and chat over WebSocket with Cloudflare R2 file attachments.

## Tech Stack

- **Runtime / Package Manager:** Bun
- **Framework:** TanStack Start (React 19, Vite 8, Nitro)
- **Routing / State / Forms:** TanStack Router, TanStack Query, TanStack Form + Zod v4
- **UI & Styling:** Tailwind CSS v4, shadcn (Base UI & Ark UI primitives), Lucide React
- **Authentication:** Better Auth (Google OAuth 2.0)
- **Database & ORM:** Neon PostgreSQL + Drizzle ORM
- **Storage & Payments:** Cloudflare R2 (S3 presigned URLs), DOKU Checkout (sandbox)
- **Testing & Quality:** Bun Test, ESLint, `@shadcn/lint`, Prettier, TypeScript

## Prerequisites

- [Bun](https://bun.sh/) installed locally
- [Neon](https://neon.tech/) PostgreSQL database (or claimable DB via `vite-plugin-neon-new`)
- Google OAuth 2.0 credentials
- [DOKU](https://doku.com/) sandbox credentials (optional for payment testing)
- [Cloudflare R2](https://www.cloudflare.com/developer-platform/r2/) bucket credentials (for file uploads)

## Installation

```bash
git clone https://github.com/muzaaqi/designer.git
cd designer
bun install
```

## Environment Configuration

Copy the example file and fill in the required values:

```bash
cp .env.example .env
```

Main variables:

- `DATABASE_URL` — Neon PostgreSQL connection string
- `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` — Better Auth session configuration
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` — Google OAuth 2.0 credentials
- `DOKU_CLIENT_ID`, `DOKU_SECRET_KEY`, `DOKU_IS_PRODUCTION`, `DOKU_NOTIFICATION_PATH` — DOKU Checkout sandbox configuration
- `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_NAME`, `R2_PUBLIC_URL` — Cloudflare R2 object storage configuration

## Running the Project

```bash
# Database setup
bun run db:push          # Push Drizzle schema to dev database
bun run db:seed          # Optional: seed sample data

# Development
bun run dev              # Start dev server on http://localhost:3000

# Build & production start
bun run build            # Build production bundle
bun run start            # Run built server (.output/server/index.mjs)

# Testing & quality checks
bun test                 # Run test suite
bun run lint             # Run ESLint & @shadcn/lint
bun run check            # Check Prettier formatting
```

## Directory Structure

```text
designer/
├── db/                  # SQL init helpers
├── drizzle/             # Generated Drizzle migrations
├── public/              # Static icons and assets
├── src/
│   ├── components/      # Feature & UI components (admin, brief, chat, explore, orders, ui)
│   ├── integrations/    # Better Auth & TanStack Query setup
│   ├── lib/             # Auth helpers, media utils, Zod schemas
│   ├── routes/          # File-based TanStack Router pages & API routes
│   ├── server/          # Server functions, DB schema, services, WebSocket chat
│   └── styles.css       # Tailwind CSS v4 tokens and global styles
├── tests/               # Unit and integration tests (auth, brief, chat, orders, payments)
├── PRD.md               # Product requirements document
├── DESIGN.md            # Visual design system
└── render.yaml          # Render deployment blueprint
```

## Contributing

1. Fork this repository.
2. Create a feature branch (`git checkout -b feat/feature-name`).
3. Commit your changes and open a Pull Request.

## License

This project does not currently include a `LICENSE` file. See the repository owner for usage permissions.
