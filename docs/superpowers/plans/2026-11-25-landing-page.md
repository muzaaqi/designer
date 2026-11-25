# Landing Page (Ruang Desain) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the curated **Ruang Desain** landing page on `/` matching the visual layout and warm editorial palette of `referrences/`, powered strictly by shadcn Base UI primitives (`@base-ui/react`), Tailwind v4 tokens (`src/styles.css`), live TanStack Start server data, and full Light/Dark mode support.

**Architecture:** The landing route (`src/routes/index.tsx`) fetches public featured designers and room category counts through an isolated TanStack Start `createServerFn` (`getLandingData`), renders modular section components under `src/components/landing/` using shadcn Base UI primitives customized only at `src/components/ui/*.tsx`, and provides `Skeleton` pending UI and `Alert` error recovery. Theme state is initialized before hydration via TanStack Router `ScriptOnce` in `src/components/theme-provider.tsx`.

**Tech Stack:** TanStack Start (React 19, TanStack Router, TanStack Query), shadcn/ui (`base-vega` / `@base-ui/react`), `embla-carousel-react`, Lucide React, Tailwind CSS v4, Drizzle ORM + Neon, Better Auth, Zod, `@shadcn/lint`, Bun Test.

**Spec:** [`PRD.md`](../../../PRD.md), [`DESIGN.md`](../../../DESIGN.md), [`AGENTS.md`](../../../AGENTS.md), [`referrences/landing.tsx`](../../../referrences/landing.tsx), [`referrences/index.css`](../../../referrences/index.css), shadcn Base UI docs (`/home/muzaaqi/Obsidian/Docs/shadcn-ui/apps/v4/content/docs/components/base/`).

## Global Constraints

- **Base UI Polymorphism (AGENTS Rule 1 & `button.mdx`):** NEVER use `asChild`. Use `render` prop on `NavigationMenuLink`, `DropdownMenuTrigger`, `SheetTrigger`, `Badge`, etc.; for `<a>` / `<Link>` styled as buttons, ALWAYS apply `buttonVariants(...)` directly on `<a>` / `<Link>` (never `<Button render={<a />} />`, because Base UI `Button` forces `role="button"`).
- **No Call-Site Restyling (`@shadcn/lint`):** `shadcn/no-restyle` allows only `layout` utilities at call sites. Brand variants (`beige`, `navy-outline`, `editorial`) MUST live in `src/components/ui/button.tsx` and `src/components/ui/badge.tsx`.
- **Zero Direct DB on Client (AGENTS Rule 2):** Browser components never import `db`. Business logic (`getLandingDataLogic`) is separated from `createServerFn` (`getLandingData`).
- **Scope Guardrails (DESIGN Rule 4 & PRD Section 3):** Designer cards show cover image (zero floating overlays), avatar, name, city/bio excerpt, style/room badges, optional `"Mulai dari Rp ..."` starting price, and `"Lihat Profil"` CTA — NO fake star ratings/review counts. Deliverables grid features `Visual 2D/3D`, `Gambar Kerja Teknis`, and `Revisi Terstruktur` — NO `RAB / BoQ` calculator.
- **Zero Emoji & Strict Lucide Icons (AGENTS Rule 9):** Replace all raw SVG paths and Unicode glyphs (`★`, `←`, `→`) from `referrences/landing.tsx` with `lucide-react` icons.
- **Route Resilience (AGENTS Rule 8):** `src/routes/index.tsx` declares both `pendingComponent` (`Skeleton`) and `errorComponent` (`Alert` + retry).
- **Clean Git Commits (AGENTS Rule 10):** `type(scope): description`, zero AI attribution lines.

## Review Focus

- **Empty catalog (`featuredDesigners: []`) or missing cover photo:** UI renders `<Empty>` state cleanly when zero designers exist, and falls back to an architectural placeholder container when a designer has no portfolio cover image.
- **Optional starting price (`startingPrice: null`):** PRD FR-05 allows designers to omit starting price; `formatStartingPrice(null)` renders `"Harga sesuai penawaran"`, never `"Rp 0"` or `"Rp null"`.
- **Long text & tag overflow in 3-column designer grid:** Designer bio/name truncates with `line-clamp-*` and style tags cap at 3 pills so card footers stay horizontally aligned.
- **Unconfigured Google OAuth or DB failure during local dev:** Auth trigger handles missing OAuth config with non-crashing `Alert` feedback; database errors bubble cleanly to `LandingErrorBoundary` with a working `"Coba Lagi"` reset action.
- **Theme persistence & XSS-safe `ScriptOnce`:** `ThemeProvider` handles invalid `localStorage` values (`"light" | "dark" | "system"` fallback) without FOUC or script injection.

## Component Manifest & File Structure

**shadcn Base UI Components (from `/home/muzaaqi/Obsidian/Docs/shadcn-ui/apps/v4/content/docs/components/base/`):**
- Installed: `button` (`src/components/ui/button.tsx` — extend with `beige`, `navy-outline`)
- Add via CLI: `card`, `badge`, `avatar`, `sheet`, `carousel`, `navigation-menu`, `aspect-ratio`, `separator`, `skeleton`, `alert`, `empty`, `dropdown-menu`, `tooltip`

**Files Created / Modified:**
- `package.json`, `tsconfig.json` — add `@types/bun`, `"test": "bun test"`, include `tests/**/*`
- `src/components/ui/*` — install shadcn Base UI primitives + extend `button.tsx` & `badge.tsx`
- `src/components/theme-provider.tsx` — `ScriptOnce` + `ThemeProvider` + `useTheme`
- `src/lib/schema/landing.ts` — Zod schemas (`FeaturedDesigner`, `RoomCategoryItem`, `LandingData`) + `formatStartingPrice`
- `src/server/functions/landing.ts` — `getLandingDataLogic` + `getLandingData` (`createServerFn`)
- `src/integrations/better-auth/header-user.tsx` — refactor to shadcn `Avatar`, `DropdownMenu`, `Button`
- `src/components/landing/brand-logo.tsx` — Ruang Desain geometric pillar mark & wordmark
- `src/components/landing/section-head.tsx` — shared editorial eyebrow, serif H2, description, and action link
- `src/components/landing/landing-navbar.tsx` — sticky dark navbar with `NavigationMenu`, theme toggle (`Tooltip`), auth controls, and mobile `Sheet`
- `src/components/landing/hero-section.tsx` — hero copy, `Badge` kicker, `buttonVariants` primary CTA, `AvatarGroup` trust row, arched hero photo
- `src/components/landing/rooms-section.tsx` — room category `Carousel` + `Card` + `AspectRatio`
- `src/components/landing/designers-section.tsx` — featured designer 3-col grid (`Card`, `AspectRatio`, `Avatar`, `Badge`, `Empty`)
- `src/components/landing/how-it-works-section.tsx` — 4-step workflow matrix (`Card`, `Separator`, Lucide step icons)
- `src/components/landing/testimonial-section.tsx` — dark navy spotlight + `Carousel` (`CarouselApi` `01 / 04` counter) + `Avatar`
- `src/components/landing/services-section.tsx` — 3-column deliverables grid (`Separator`, Lucide icons)
- `src/components/landing/landing-footer.tsx` — dark footer with `BrandLogo`, social `Tooltip` links, 4 link columns, `Separator`
- `src/components/landing/landing-skeleton.tsx` — `Skeleton` matching landing layout
- `src/components/landing/landing-error-boundary.tsx` — `Alert` + retry `Button`
- `src/routes/__root.tsx` — `lang="id"`, SEO defaults, `ThemeProvider`, `TooltipProvider`
- `src/routes/index.tsx` — route loader, `head()` SEO tags, `LandingSkeleton`, `LandingErrorBoundary`
- `tests/landing.test.ts` — unit tests for schemas, formatting, `getLandingDataLogic`, `ThemeProvider` script helper, and UI variant helpers

---

### Task 1: Install Test Tooling, shadcn Base UI Components, ThemeProvider & Brand Variants

**Files:**
- Modify: `package.json:8-22,56-72`
- Modify: `tsconfig.json:1-29`
- Create: `src/components/ui/{card,badge,avatar,sheet,carousel,navigation-menu,aspect-ratio,separator,skeleton,alert,empty,dropdown-menu,tooltip}.tsx`
- Modify: `src/components/ui/button.tsx:9-39`
- Modify: `src/components/ui/badge.tsx`
- Create: `src/components/theme-provider.tsx`
- Modify: `src/routes/__root.tsx:19-67`
- Test: `tests/landing.test.ts`

**Interfaces:**
- Produces: `buttonVariants` (`variant`: `'default' | 'outline' | 'secondary' | 'ghost' | 'destructive' | 'link' | 'beige' | 'navy-outline'`), `badgeVariants` (`variant`: `'default' | 'secondary' | 'destructive' | 'outline' | 'ghost' | 'link' | 'editorial'`), `ThemeProvider`, `useTheme`, `getThemeScript(storageKey: string, defaultTheme: Theme): string`

- [ ] **Step 1: Add `@types/bun`, test script, and install shadcn Base UI components**

Run:
```bash
bun add -D @types/bun && bunx --bun shadcn add card badge avatar sheet carousel navigation-menu aspect-ratio separator skeleton alert empty dropdown-menu tooltip -y
```
Update `package.json` scripts to add `"test": "bun test"` and update `tsconfig.json` `"include"` to include `"tests/**/*"` and `"compilerOptions.types"` to `["vite/client", "@types/bun"]`.
Note: If ESLint reports `import/consistent-type-specifier-style` in any generated `src/components/ui/*.tsx` file, run `bunx eslint --fix src/components/ui` or split inline `type` imports to top-level `import type`.

- [ ] **Step 2: Write the failing test for brand variants and theme script**

Create `tests/landing.test.ts` (initial suite):
```ts
import { describe, expect, it } from 'bun:test'
import { buttonVariants } from '@/components/ui/button'
import { badgeVariants } from '@/components/ui/badge'
import { getThemeScript } from '@/components/theme-provider'

describe('Task 1: Design System Primitives & ThemeProvider', () => {
  it('buttonVariants exposes beige and navy-outline brand variants', () => {
    const beigeClasses = buttonVariants({ variant: 'beige', size: 'lg' })
    expect(beigeClasses).toContain('bg-beige')
    expect(beigeClasses).toContain('text-beige-foreground')

    const navyOutlineClasses = buttonVariants({ variant: 'navy-outline' })
    expect(navyOutlineClasses).toContain('border-primary')
    expect(navyOutlineClasses).toContain('text-primary')
  })

  it('badgeVariants exposes editorial variant for hero kicker', () => {
    const editorialClasses = badgeVariants({ variant: 'editorial' })
    expect(editorialClasses).toContain('text-beige')
  })

  it('getThemeScript safely serializes storage key and escapes closing script tags', () => {
    const script = getThemeScript('ruang-desain-theme</script>', 'system')
    expect(script).not.toContain('</script>')
    expect(script).toContain('prefers-color-scheme: dark')
  })
})
```

- [ ] **Step 3: Run test to verify it fails**

Run: `bun test tests/landing.test.ts`
Expected: FAIL (missing `beige` / `navy-outline` / `editorial` variants and `@/components/theme-provider`).

- [ ] **Step 4: Extend `button.tsx`, `badge.tsx`, create `theme-provider.tsx`, and wire `__root.tsx`**

- In `src/components/ui/button.tsx`: add variants inside `buttonVariants`:
  - `beige: "bg-beige text-beige-foreground hover:bg-beige-hover shadow-sm"`
  - `"navy-outline": "border border-primary bg-card text-primary hover:bg-primary hover:text-primary-foreground"`
- In `src/components/ui/badge.tsx`: add variant inside `badgeVariants`:
  - `editorial: "border border-white/15 bg-white/5 text-beige"`
- In `src/components/theme-provider.tsx`: implement `ThemeProvider`, `useTheme`, and exported `getThemeScript(storageKey, defaultTheme)` following `/home/muzaaqi/Obsidian/Docs/shadcn-ui/apps/v4/content/docs/dark-mode/tanstack-start.mdx` (`ScriptOnce` from `@tanstack/react-router`, safe JSON serialization replacing `<` with `\u003c` to prevent `</script>` injection, `localStorage` fallback to `defaultTheme` when invalid).
- In `src/routes/__root.tsx`: set `<html lang="id" suppressHydrationWarning>`, update default meta title to `'Ruang Desain — Marketplace Desainer Interior Terkurasi'`, and wrap `{children}` with `<ThemeProvider defaultTheme="light" storageKey="ruang-desain-theme">` and `<TooltipProvider>`. (Default `"light"` matches Atelier Daylight landing palette while respecting user toggle to `"dark"` Evening Studio).

- [ ] **Step 5: Run tests, lint, and typecheck to verify Task 1 passes**

Run: `bun test tests/landing.test.ts && bun run lint && bun x tsc --noEmit`
Expected: PASS, 0 lint errors, 0 type errors.

- [ ] **Step 6: Commit**

```bash
git add package.json bun.lock tsconfig.json src/components/ui/ src/components/theme-provider.tsx src/routes/__root.tsx tests/landing.test.ts
git commit -m "chore(ui): add shadcn base-ui landing primitives and theme provider"
```

---

### Task 2: Landing Page Zod Schemas & Server Data Layer (`getLandingData`)

**Files:**
- Create: `src/lib/schema/landing.ts`
- Create: `src/server/functions/landing.ts`
- Modify: `tests/landing.test.ts`

**Interfaces:**
- Produces:
  - `RoomCategorySlug`: `'bedroom' | 'bathroom' | 'kitchen' | 'living_room' | 'home_office' | 'corridor' | 'balcony'`
  - `roomCategoryItemSchema`, `featuredDesignerSchema`, `landingDataSchema` (types: `RoomCategoryItem`, `FeaturedDesigner`, `LandingData`)
  - `formatStartingPrice(price: number | null): string`
  - `getLandingDataLogic(deps?: { fetchDesigners?: () => Promise<FeaturedDesigner[]> }): Promise<LandingData>`
  - `getLandingData` (`createServerFn({ method: 'GET' })`)

- [ ] **Step 1: Append failing tests for landing schemas, price formatter, and `getLandingDataLogic` to `tests/landing.test.ts`**

Add test cases covering:
1. `featuredDesignerSchema` validates valid designer (with nullable `startingPrice` and nullable `coverUrl`) and rejects negative `startingPrice`.
2. `formatStartingPrice(3500000)` returns `'Mulai dari Rp 3.500.000'`, and `formatStartingPrice(null)` returns `'Harga sesuai penawaran'`.
3. `getLandingDataLogic({ fetchDesigners: async () => [] })` returns valid `LandingData` with empty `featuredDesigners: []` and the 3 default `roomCategories` (`Kamar Tidur`, `Kamar Mandi`, `Dapur`).
4. `getLandingDataLogic` preserves max 3 tags or clean ordering when designers exist, and propagates injected DB errors cleanly so `errorComponent` can catch hard failures.

- [ ] **Step 2: Run tests to verify failure**

Run: `bun test tests/landing.test.ts`
Expected: FAIL (`Cannot find module '@/lib/schema/landing'`).

- [ ] **Step 3: Implement `src/lib/schema/landing.ts` and `src/server/functions/landing.ts`**

- `src/lib/schema/landing.ts`:
  - Define Zod schemas matching `PRD.md` Section 3 (NO star ratings/review counts).
  - Export `formatStartingPrice(price: number | null): string` using `Intl.NumberFormat('id-ID')`.
  - Export `DEFAULT_ROOM_CATEGORIES: RoomCategoryItem[]` (`Kamar Tidur`, `Kamar Mandi`, `Dapur` with curated Unsplash architectural photos matching `referrences/landing.tsx`).
- `src/server/functions/landing.ts`:
  - Query `designerProfiles` joined with `user` (`where(eq(user.role, 'designer'))`) and left-joined cover `portfolioItems` (preferring `isCover = true`, falling back to latest item), limit 6, ordered by `designerProfiles.updatedAt` desc.
  - Wrap pure `getLandingDataLogic` with `createServerFn({ method: 'GET' }).handler(async () => getLandingDataLogic())`.

- [ ] **Step 4: Run tests, lint, and typecheck**

Run: `bun test tests/landing.test.ts && bun run lint && bun x tsc --noEmit`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit**

```bash
git add src/lib/schema/landing.ts src/server/functions/landing.ts tests/landing.test.ts
git commit -m "feat(landing): add landing zod schemas and featured designer query"
```

---

### Task 3: Brand Logo, Navbar, Mobile Sheet & Better Auth Header Refactor

**Files:**
- Create: `src/components/landing/brand-logo.tsx`
- Create: `src/components/landing/section-head.tsx`
- Create: `src/components/landing/landing-navbar.tsx`
- Modify: `src/integrations/better-auth/header-user.tsx:1-37`
- Modify: `tests/landing.test.ts`

**Interfaces:**
- Consumes: `Button`, `buttonVariants`, `NavigationMenu*`, `Sheet*`, `Avatar*`, `DropdownMenu*`, `Separator`, `Tooltip*`, `useTheme`, `authClient`
- Produces:
  - `BrandLogo({ light?: boolean }: { light?: boolean })`
  - `SectionHead({ eyebrow?: string; title: string; description?: string; actionLabel?: string; actionHref?: string })`
  - `LandingNavbar()`
  - `LANDING_NAV_ITEMS: ReadonlyArray<{ label: string; href: string }>`

- [ ] **Step 1: Add test for `LANDING_NAV_ITEMS` and auth sign-in handler safety in `tests/landing.test.ts`**

Assert `LANDING_NAV_ITEMS` contains `#rooms`, `#designers`, `#how`, `#about` with human-centered labels matching `referrences/landing.tsx`, and verify `SectionHead` / `BrandLogo` helpers export properly.

- [ ] **Step 2: Run test to verify failure**

Run: `bun test tests/landing.test.ts`
Expected: FAIL (`Cannot find module '@/components/landing/landing-navbar'`).

- [ ] **Step 3: Implement `BrandLogo`, `SectionHead`, `LandingNavbar`, and update `header-user.tsx`**

- `BrandLogo`: Architectural 3-pillar mark (`border-terracotta` & `border-beige`) + two-line `"Ruang / Desain"` wordmark (`a` linking to `#top` with `aria-label="Ruang Desain"`).
- `SectionHead`: Reusable header with optional `eyebrow` (`text-terracotta uppercase tracking-[0.17em]`), editorial serif `<h2>`, muted description, and optional `actionHref` underline link with `ArrowRightIcon`.
- `src/integrations/better-auth/header-user.tsx`: Refactor to use `Skeleton` while pending, `DropdownMenu` triggered by `Avatar` (`AvatarImage` + `AvatarFallback`) when authenticated (showing user name, email/role, and `Sign out` `DropdownMenuItem` with `LogOutIcon`), and returning `null` or unauthenticated slot cleanly.
- `LandingNavbar`:
  - Full-width `bg-navy-dark text-white border-b border-white/10`.
  - Desktop nav via `NavigationMenu` (`NavigationMenuList`, `NavigationMenuItem`, `NavigationMenuLink` with `render={<a href={item.href} />}`).
  - Right actions: Theme toggle `Button` (`variant="ghost" size="icon"`, wrapped in `Tooltip`, toggling `SunIcon` / `MoonIcon`), plus either `<BetterAuthHeader />` (when signed in) or `"Masuk"` (`Button variant="ghost"`, triggers `authClient.signIn.social({ provider: 'google' })` with non-crashing error alert state if OAuth fails) + `"Gabung Desainer"` (`buttonVariants({ variant: 'beige' })`).
  - Mobile trigger: `Sheet` (`side="right"`) triggered by `Button` (`variant="outline" size="icon"` with `MenuIcon`), containing `SheetHeader` (`SheetTitle` `"Navigasi Ruang Desain"`), anchor links wrapped in `SheetClose`, `Separator`, and auth action buttons.

- [ ] **Step 4: Run tests, lint, and typecheck**

Run: `bun test tests/landing.test.ts && bun run lint && bun x tsc --noEmit`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit**

```bash
git add src/components/landing/brand-logo.tsx src/components/landing/section-head.tsx src/components/landing/landing-navbar.tsx src/integrations/better-auth/header-user.tsx tests/landing.test.ts
git commit -m "feat(landing): build responsive navbar sheet, brand logo, and auth menu"
```

---

### Task 4: Hero Section & Popular Room Categories Carousel

**Files:**
- Create: `src/components/landing/hero-section.tsx`
- Create: `src/components/landing/rooms-section.tsx`

**Interfaces:**
- Consumes: `Badge`, `buttonVariants`, `Avatar`, `AvatarGroup`, `AvatarImage`, `AvatarFallback`, `Card`, `AspectRatio`, `Carousel*`, `SectionHead`, `RoomCategoryItem`
- Produces: `HeroSection()`, `RoomsSection({ categories }: { categories: RoomCategoryItem[] })`

- [ ] **Step 1: Implement `HeroSection` in `src/components/landing/hero-section.tsx`**

- Dark canvas (`bg-navy-dark text-white overflow-hidden relative`), container `max-w-[1180px]`.
- Left column:
  - `<Badge variant="editorial"><SparklesIcon data-icon="inline-start" /> Marketplace desainer interior terkurasi</Badge>`
  - `<h1>` in `font-serif-editorial`: `Temukan Desainer & Inspirasi <em className="text-beige">Ruangan Impian</em> Anda`
  - Lead paragraph (`text-white/70`).
  - Primary CTA `<a href="#designers" className={buttonVariants({ variant: 'beige', size: 'lg' })}>Jelajahi Desainer <ArrowRightIcon data-icon="inline-end" /></a>` (semantic `<a>`, zero `<Button render={<a />} />`).
  - Trust row: `<AvatarGroup>` with 3 `<Avatar size="sm">` items + `"500+ desainer unggulan"` + Lucide `StarIcon` (`fill-warning text-warning`) `"4.9"` (NO Unicode `★`).
- Right column: clean architectural photography inside `rounded-tl-[75px] md:rounded-tl-[140px] overflow-hidden` with subtle bottom caption `"Featured project · Bandung"` and zero floating overlay cards.

- [ ] **Step 2: Implement `RoomsSection` in `src/components/landing/rooms-section.tsx`**

- Section `#rooms` on `bg-background`.
- `<SectionHead eyebrow="Jelajahi berdasarkan ruang" title="Gaya Populer untuk Setiap Ruangan" description="Temukan referensi yang sesuai dengan karakter dan kebutuhan ruang Anda." actionLabel="Lihat semua kategori" actionHref="#designers" />`.
- `<Carousel opts={{ align: 'start' }}>` with top-right `<CarouselPrevious />` / `<CarouselNext />` visible on mobile/tablet (`lg:hidden`) and `<CarouselContent>` wrapping `<CarouselItem className="basis-[82%] sm:basis-1/2 lg:basis-1/3">`.
- Each item renders a `<Card className="relative overflow-hidden border-0 p-0 group">` with `<AspectRatio ratio={3 / 4}>`, zoom hover photo, bottom dark scrim, serif title + inspiration count, and a clean `<a href="#designers" aria-label={...} className={buttonVariants({ variant: 'outline', size: 'icon' })}>` with `ArrowRightIcon` in the bottom-right corner.

- [ ] **Step 3: Run lint and typecheck**

Run: `bun run lint && bun x tsc --noEmit`
Expected: PASS, 0 errors (`shadcn/no-restyle` clean!).

- [ ] **Step 4: Commit**

```bash
git add src/components/landing/hero-section.tsx src/components/landing/rooms-section.tsx
git commit -m "feat(landing): build hero section and rooms carousel with base-ui primitives"
```

---

### Task 5: Featured Designers Grid, How It Works, Editorial Spotlight, Deliverables & Footer

**Files:**
- Create: `src/components/landing/designers-section.tsx`
- Create: `src/components/landing/how-it-works-section.tsx`
- Create: `src/components/landing/testimonial-section.tsx`
- Create: `src/components/landing/services-section.tsx`
- Create: `src/components/landing/landing-footer.tsx`
- Modify: `tests/landing.test.ts`

**Interfaces:**
- Consumes: `Card*`, `AspectRatio`, `Avatar*`, `Badge`, `buttonVariants`, `Empty*`, `Separator`, `Carousel*`, `Tooltip*`, `BrandLogo`, `SectionHead`, `FeaturedDesigner`, `formatStartingPrice`
- Produces:
  - `DesignersSection({ designers }: { designers: FeaturedDesigner[] })`
  - `HowItWorksSection()`
  - `TestimonialSection()`
  - `ServicesSection()`
  - `LandingFooter()`

- [ ] **Step 1: Add unit test verifying testimonial slides count (4) and deliverable items exclude out-of-scope BoQ/RAB in `tests/landing.test.ts`**

Assert `LANDING_DELIVERABLES` contains exactly `Visual 2D/3D`, `Gambar Kerja Teknis`, and `Revisi Terstruktur` (matching `DESIGN.md` Rule 4), and `TESTIMONIAL_STORIES` has 4 entries with valid quote/client/location strings.

- [ ] **Step 2: Run test to verify failure**

Run: `bun test tests/landing.test.ts`
Expected: FAIL (`Cannot find module '@/components/landing/services-section'`).

- [ ] **Step 3: Implement the 5 landing page sections**

- `DesignersSection` (`#designers`, `bg-card`):
  - If `designers.length === 0`, render `<Empty className="border">` (`EmptyHeader`, `EmptyMedia variant="icon"` with `CompassIcon`, `EmptyTitle` `"Belum ada desainer terpublikasi"`, `EmptyDescription`, and `EmptyContent` action).
  - Otherwise render 3-column grid (`grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5`) of `<Card className="pt-0 overflow-hidden">`:
    - Unobstructed cover image inside `<AspectRatio ratio={16 / 10}>` (placeholder architectural tile when `coverUrl` is null; ZERO floating badges/hearts).
    - `<CardHeader>` with `<Avatar>` (`AvatarImage`, `AvatarFallback` initials), `CardTitle` (designer name), `CardDescription` (`line-clamp-2` bio or city).
    - `<CardContent>`: up to 3 `<Badge variant="secondary">` style pills (plus `+N` badge if >3) and `formatStartingPrice(designer.startingPrice)`.
    - `<CardFooter>`: full-width `<a href="#how" className={buttonVariants({ variant: 'navy-outline' })}>Lihat Profil <ArrowRightIcon data-icon="inline-end" /></a>`.
- `HowItWorksSection` (`#how`, `bg-surface-warm`):
  - Centered `SectionHead` + `<Card>` 4-column workflow matrix (`Brief Ruangan`, `Estimasi & Paket`, `Konsultasi & Escrow`, `Serah Terima & Revisi`) with Lucide icons (`BriefcaseIcon`, `FileTextIcon`, `ShieldCheckIcon`, `CheckIcon`) inside `bg-beige-light text-terracotta` circles, editorial `01`–`04` serif numerals, `Separator` dividers, and `ChevronRightIcon` step flow indicators.
- `TestimonialSection` (`bg-navy text-white`):
  - Left column: clean interior photo with bottom-right `Card` (`98% klien merekomendasikan` + `HeartIcon`).
  - Right column: `<Carousel setApi={setApi}>` displaying the 4 `TESTIMONIAL_STORIES` slides with `QuoteIcon`, `Avatar`, `StarIcon` rating row (Lucide, zero Unicode `★`), `<CarouselPrevious />` / `<CarouselNext />`, and live `01 / 04` counter.
- `ServicesSection` (`#services`, `bg-background`):
  - Intro row (`eyebrow`, serif `<h2>`, helper paragraph) + `<Separator />` + 3-column deliverables grid (`Visual 2D/3D`, `Gambar Kerja Teknis`, `Revisi Terstruktur`) using `BoxIcon`, `LayersIcon`, `RefreshCwIcon` in `text-terracotta`, separated by vertical `<Separator orientation="vertical" />` on desktop and horizontal on mobile.
- `LandingFooter` (`#about`, `bg-navy-dark text-white`):
  - `<BrandLogo light />`, summary copy, social icon links (`InstagramIcon`, `MessageSquareIcon`) wrapped in `<Tooltip>`, 4 link columns (`Sitemap`, `Browse by Room`, `Legal`, `Contact`), `<Separator className="bg-white/10" />`, copyright row (`© 2026 Ruang Desain.`).

- [ ] **Step 4: Run tests, lint, and typecheck**

Run: `bun test tests/landing.test.ts && bun run lint && bun x tsc --noEmit`
Expected: PASS, 0 errors.

- [ ] **Step 5: Commit**

```bash
git add src/components/landing/designers-section.tsx src/components/landing/how-it-works-section.tsx src/components/landing/testimonial-section.tsx src/components/landing/services-section.tsx src/components/landing/landing-footer.tsx tests/landing.test.ts
git commit -m "feat(landing): build designer grid, workflow, testimonial, deliverables, and footer"
```

---

### Task 6: Wire `/` Route, Skeleton Pending State, Error Boundary & End-to-End Verification

**Files:**
- Create: `src/components/landing/landing-skeleton.tsx`
- Create: `src/components/landing/landing-error-boundary.tsx`
- Modify: `src/routes/index.tsx:1-14`

**Interfaces:**
- Consumes: `getLandingData`, `Skeleton`, `Alert*`, `Button`, `LandingNavbar`, `HeroSection`, `RoomsSection`, `DesignersSection`, `HowItWorksSection`, `TestimonialSection`, `ServicesSection`, `LandingFooter`
- Produces: `Route` (`/`), `LandingSkeleton()`, `LandingErrorBoundary({ error, reset })`

- [ ] **Step 1: Implement `LandingSkeleton` and `LandingErrorBoundary`**

- `LandingSkeleton`: Uses shadcn `<Skeleton>` to mirror the Navbar bar, 2-column Hero block, and 3-column Room & Designer Card grid placeholders.
- `LandingErrorBoundary`: Centered operational container (`max-w-4xl`) rendering shadcn `<Alert variant="destructive">` with `AlertCircleIcon`, `AlertTitle` (`"Gagal memuat beranda Ruang Desain"`), clear Indonesian copy in `AlertDescription`, and `<AlertAction>` containing `<Button variant="outline" onClick={handleRetry}>Coba Lagi</Button>` calling `reset()` + `router.invalidate()`.

- [ ] **Step 2: Update `src/routes/index.tsx`**

Configure `createFileRoute('/')`:
- `loader: async () => await getLandingData()`
- `pendingComponent: LandingSkeleton`
- `errorComponent: LandingErrorBoundary`
- `head`: SEO meta tags (`title`, `description`, `og:title`, `og:description`) for **Ruang Desain**.
- `LandingPage`: reads `const data = Route.useLoaderData()` and renders `<LandingNavbar />` + `<main id="top">` wrapping `HeroSection`, `RoomsSection`, `DesignersSection`, `HowItWorksSection`, `TestimonialSection`, `ServicesSection`, and `<LandingFooter />`.

- [ ] **Step 3: Run full quality gate suite & production build verification**

Run:
```bash
bun test && bun run lint && bun x tsc --noEmit && bun run build
```
Expected: All tests PASS, ESLint + `@shadcn/lint` PASS (0 errors), TypeScript check PASS (0 errors), Vite client & Nitro SSR build PASS.

- [ ] **Step 4: Commit**

```bash
git add src/components/landing/landing-skeleton.tsx src/components/landing/landing-error-boundary.tsx src/routes/index.tsx
git commit -m "feat(landing): integrate landing page route with loader, skeleton, and error boundary"
```
