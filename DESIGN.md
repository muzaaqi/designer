# DESIGN.md — Ruang Desain Design System

> **This document is the design system single source of truth.**  
> Every user interface component, page route, button, and layout in this repository must strictly conform to the craft standards, tokens, and rules defined here.  
> Never use hardcoded hex values, arbitrary inline styles, or decorative AI gradients at component call sites.  
> All colors are formulated in **OKLCH** and exposed via Tailwind CSS v4 `@theme inline` in [`src/styles.css`](src/styles.css).

---

## 1. Visual Philosophy: The Architectural Atelier & Editorial Gallery

**Ruang Desain** connects discerning clients with independent interior designers. The interface must inspire aesthetic trust, evoke the physical tactility of an architect's studio, and function like a calm, uncluttered editorial gallery where interior photography dominates.

### Core Craft Pillars

1. **Tactile Editorial Warmth:**  
   Rooted in real architectural materials: **Alabaster Canvas** (`#f7f6f2`), **Warm Putty** (`#eeeae2`), **Deep Architectural Navy** (`#202b3c` / `#172130`), **Linen Sand / Beige** (`#d8c5a7` / `#eee5d7`), and **Burnt Terracotta** (`#b77b55`).
2. **Unobstructed Photography (Zero Cover Clutter):**  
   Interior photography and designer cover visuals remain clean and unobstructed. Do **not** overlay floating action pills, save/heart buttons, or verification badges on top of cover cards. Reserve image framing for clean edges (`rounded-tl-[140px]` architectural arch on hero visual) and subtle bottom readability scrims when text sits directly inside category cards.
3. **Dual First-Class Lighting (Atelier Daylight vs. Evening Studio):**  
   - **Light Mode (Atelier Daylight):** Clean, sunlit alabaster and warm putty surfaces with deep navy typography and white elevated cards.
   - **Dark Mode (Evening Studio):** Modeled directly after the dark architectural sections (`#172130` & `#202b3c`), pairing deep midnight slate surfaces with luminous Warm Sand (`#d8c5a7`) primary actions and lifted terracotta accents. Never pitch black (`#000000`).
4. **Dual Typography Harmony:**  
   - **Editorial Serif (`Noto Serif Variable`):** Evokes architectural monographs. Used for hero display (`<h1>`), section headers (`<h2>`), card headings (`<h3>`), quote blocks, and editorial numerals (`01`, `02`).
   - **Technical Sans (`Inter Variable`):** High legibility for room dimensions ($P \times L \times T$ in meters), live floor area calculations, form controls, rupiah prices, and workspace chat.
5. **Zero Gradients & Flat Material Authenticity:**  
   Decorative AI gradients are forbidden. Depth is achieved via alternating section surfaces, 1px stone borders (`--border`), and soft navy-tinted elevation shadows.
6. **Universal Zero Emoji Policy & Strict Lucide Icons:**  
   Emojis are strictly prohibited across the entire project (documentation, code, comments, buttons, and status indicators). Visual meaning is communicated via official **Lucide React icons (`*Icon`)**.

---

## 2. Color Palette & shadcn Theme Mapping (OKLCH)

All colors are formulated in **OKLCH** to guarantee perceptually uniform contrast across displays.

### 2.1 Reference Swatch Palette

| Name | Hex Equivalent | OKLCH Value | Architectural Role |
| :--- | :--- | :--- | :--- |
| **Deep Navy** | `#202b3c` | `oklch(0.287 0.035 258.9)` | Light mode primary buttons, light section headings, editorial spotlight surface |
| **Midnight Slate** | `#172130` | `oklch(0.246 0.032 258.3)` | Navbar, dark hero & footer backdrop, primary body foreground in light mode |
| **Warm Sand / Beige** | `#d8c5a7` | `oklch(0.831 0.046 79.2)` | Primary CTA on dark surfaces (navbar, hero, `.dark` mode), hero italic highlight |
| **Beige Hover** | `#e2d1b6` | `oklch(0.868 0.041 79.4)` | Hover state for primary buttons on dark surfaces |
| **Linen Sand Light** | `#eee5d7` | `oklch(0.925 0.021 79.1)` | Secondary surface, circular step icon tiles, interactive hover highlight |
| **Warm Putty** | `#eeeae2` | `oklch(0.938 0.012 84.6)` | Muted surface & process/timeline section alternating canvas |
| **Burnt Terracotta** | `#b77b55` | `oklch(0.636 0.092 52.7)` | Editorial accent only: eyebrow kickers, step icons, step flow connectors, focus rings |
| **Warm Alabaster** | `#f7f6f2` | `oklch(0.973 0.005 95.1)` | Main light mode page canvas & tag pill background |
| **Pure White** | `#ffffff` | `oklch(1.000 0.000 89.9)` | Elevated cards, step matrix, dialog overlays |
| **Warm Stone Border** | `#e5e1da` | `oklch(0.911 0.010 81.8)` | 1px card dividers, input borders, section hairlines |
| **Muted Stone Gray** | `#777777` | `oklch(0.569 0.005 89.9)` | Descriptions, metadata, dimension units |

---

### 2.2 Semantic Theme Tokens (Light vs. Dark Mode)

Mapped to Tailwind utilities (`bg-background`, `text-primary`, `border-border`, etc.):

| Semantic Token | Light Mode (Atelier Daylight) | Dark Mode (Evening Studio) | Application |
| :--- | :--- | :--- | :--- |
| `--background` | `oklch(0.973 0.005 95.1)` *(Alabaster)* | `oklch(0.210 0.030 258.3)` *(Midnight)* | Page shell & outer layout |
| `--foreground` | `oklch(0.246 0.032 258.3)` *(Navy)* | `oklch(0.958 0.012 85.2)` *(Linen)* | Primary text & titles |
| `--card` | `oklch(1.000 0.000 89.9)` *(White)* | `oklch(0.265 0.034 258.8)` *(Navy)* | Designer cards, brief card, workspace panels |
| `--card-foreground` | `oklch(0.246 0.032 258.3)` | `oklch(0.958 0.012 85.2)` | Text inside cards |
| `--popover` | `oklch(1.000 0.000 89.9)` *(White)* | `oklch(0.246 0.032 258.3)` *(Slate)* | Dropdowns, menus, popovers |
| `--popover-foreground`| `oklch(0.246 0.032 258.3)` | `oklch(0.958 0.012 85.2)` | Text inside popovers |
| `--primary` | `oklch(0.287 0.035 258.9)` *(Navy)* | `oklch(0.831 0.046 79.2)` *(Beige)* | Primary actions, active tabs |
| `--primary-foreground`| `oklch(0.990 0.000 0.0)` *(White)* | `oklch(0.246 0.032 258.3)` *(Navy)* | Text/icon on primary buttons |
| `--secondary` | `oklch(0.925 0.021 79.1)` *(Linen)* | `oklch(0.310 0.032 258.8)` *(Slate)* | Secondary buttons, inactive pills |
| `--secondary-foreground`| `oklch(0.287 0.035 258.9)` *(Navy)* | `oklch(0.945 0.015 84.0)` *(Linen)* | Text on secondary surfaces |
| `--muted` | `oklch(0.938 0.012 84.6)` *(Putty)* | `oklch(0.287 0.035 258.9)` *(Navy)* | Subdued backdrops, process section, tags |
| `--muted-foreground` | `oklch(0.569 0.005 89.9)` *(Stone)* | `oklch(0.735 0.014 82.0)` *(Stone)* | Helper copy, timestamps, empty states |
| `--accent` | `oklch(0.925 0.021 79.1)` *(Linen)* | `oklch(0.315 0.032 258.8)` *(Slate)* | Hover states on ghost buttons & lists |
| `--accent-foreground` | `oklch(0.287 0.035 258.9)` *(Navy)* | `oklch(0.958 0.012 85.2)` *(Linen)* | Text on hover state |
| `--destructive` | `oklch(0.585 0.195 28.5)` *(Crimson)* | `oklch(0.665 0.185 26.5)` *(Coral)* | Decline offer, request revision warning, cancel |
| `--border` | `oklch(0.911 0.010 81.8)` *(Line)* | `oklch(1 0 0 / 12%)` | 1px card borders, dividers, table rules |
| `--input` | `oklch(0.911 0.010 81.8)` *(Line)* | `oklch(1 0 0 / 16%)` | Input and select control borders |
| `--ring` | `oklch(0.636 0.092 52.7)` *(Terra)* | `oklch(0.695 0.105 52.0)` *(Terra)* | Focus ring outlines |

---

### 2.3 Atelier Brand & Status Tokens

Exposed via `@theme inline`:

* `bg-navy` / `bg-navy-dark`: Architectural dark framing for header, hero, spotlight sections, and footer.
* `bg-beige` / `hover:bg-beige-hover`: Signature Warm Sand action fill on dark surfaces.
* `bg-surface-warm`: `#eeeae2` alternating section surface for workflow timelines and process matrices.
* `text-terracotta` / `bg-terracotta`: Reserved strictly for editorial eyebrows (`tracking-[0.17em] uppercase`), step icons, step flow connector badges, and brand mark accents.
* `text-success` / `bg-success` (`oklch(0.560 0.068 154.0)`): Active escrow, verified status, approved design.
* `text-warning` / `bg-warning` (`oklch(0.755 0.138 74.5)`): Offer expiry timer, designer response countdown.
* `text-info` / `bg-info` (`oklch(0.655 0.110 242.0)`): Consultation phase, awaiting client feedback.

---

## 3. Typography & Alternating Section Cadence

```
Display Titles / Section Headings -> Noto Serif Variable (font-serif-editorial / h1, h2, h3)
Body / UI / Metrics / Dimensions  -> Inter Variable (font-sans)
```

### 3.1 Type Hierarchy

1. **Hero Display (H1):** `font-serif-editorial text-4xl sm:text-5xl lg:text-6xl font-normal tracking-[-0.025em] leading-[1.06]` (italic `<em>` accent uses `text-beige not-italic` or editorial italic in `text-beige`).
2. **Section Headings (H2):** `font-serif-editorial text-3xl sm:text-4xl lg:text-[47px] font-normal tracking-[-0.015em] leading-[1.13]`.
3. **Card Titles (H3):** `font-serif-editorial text-xl sm:text-2xl font-normal`.
4. **Eyebrow / Kicker:** `font-sans text-[10px] sm:text-xs uppercase tracking-[0.17em] font-bold text-terracotta`.
5. **Body Text:** `font-sans text-sm leading-[1.7] text-muted-foreground`.
6. **Spatial Metrics & Currency:** `font-sans font-semibold tabular-nums` for dimensions ($3.5 \times 4.2 \text{ m}$), floor area ($14.7 \text{ m}^2$), and whole rupiah amounts (`Rp 4.500.000`).

### 3.2 Landing Page Alternating Surface Rhythm

To prevent flat monotony without gradients, public landing sections alternate surfaces cleanly:
1. **Navbar & Hero:** `bg-navy-dark text-white` (with arched right visual `rounded-tl-[75px] md:rounded-tl-[140px]`)
2. **Room Categories:** `bg-background` (`#f7f6f2` Warm Alabaster)
3. **Designer Discovery Spotlight:** `bg-card` (`#ffffff` Pure White)
4. **How It Works (4-Step Flow):** `bg-surface-warm` (`#eeeae2` Warm Putty) with white step matrix
5. **Client Story / Editorial Band:** `bg-navy text-white` (`#202b3c`)
6. **Deliverables / Services Grid:** `bg-background` (`#f7f6f2`)
7. **Footer:** `bg-navy-dark text-white`

---

## 4. Container Geometry Standard

1. **Wide Gallery Canvas (`max-w-7xl` / `1180px`):**  
   Reserved for visual-led discovery and showcase routes:
   - Landing Page (`src/routes/index.tsx`)
   - Explore / Cari (`/explore` — Designers, Room Inspirations & dedicated Saved **Favorit** tab, plus search & filters)
   - Public Designer Profile (`/designers/$designerId` — bio, past works/portfolio section, and client reviews)
   ```tsx
   <div className="mx-auto w-full max-w-[1180px] px-4 sm:px-6">...</div>
   ```

2. **Operational Focused Canvas (`max-w-4xl`):**  
   Strictly required for all form-heavy and workspace routes:
   - Role Onboarding (`/onboarding`)
   - Spatial Brief Builder (`/apply/$designerId`)
   - Orders Hub (`/orders` — unified client & designer order list + ledger balance summary; clicking any order opens `/orders/$orderId`)
   - Order Detail & Chat Workspace (`/orders/$orderId` — status timeline, brief, offers, versions, revisions, reviews, and an integrated **Chat** button/panel via real-time WebSocket + R2 attachments; never split into a separate `/chat` page)
   - Unified Profile & Account Management (`/profile` — bio, city, starting price, **Portfolio / Past Works section**, client reviews, and account controls)
   ```tsx
   <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6 lg:py-12">...</div>
   ```

3. **Responsive Navigation (Top Navbar & Smartphone Bottom Navigation):**
   - **Landing Page (`/`):** Never uses smartphone bottom navigation or a mobile hamburger drawer; tablet (`md`) and desktop display concise top navigation links (`Beranda`, `Ruang`, `Desainer`, `Cara Kerja`, `Tentang`), while smartphone shows a clean top bar (brand mark, theme toggle, and `Masuk` / `Daftar`).
   - **Application Topbar (`md:`+) & Bottom Navigation (`< md`):**
     Both tablet/desktop top navbar and smartphone [`src/components/ui/bottom-navigation.tsx`](src/components/ui/bottom-navigation.tsx) stay consistent across top-level app pages with strictly **1-word labels** and relevant Lucide icons (never sparkles):
     - **Client:** `Beranda` (`/` · `HomeIcon`), `Cari` (`/explore` · `SearchIcon`), `Pesanan` (`/orders` · `ClipboardListIcon`), `Profil` (`/profile` · `UserIcon`) — **`Favorit`** lives as dedicated sub-navigation inside `/explore`, not in global navigation.
     - **Designer:** `Beranda` (`/` · `HomeIcon`), `Pesanan` (`/orders` · `ClipboardListIcon`), `Profil` (`/profile` · `UserIcon`) — no `Cari` or `Favorit` tab in Designer navigation; portfolio works and reviews live inside `Profil`.
   - **Focus / Detail Routes:** Omit bottom navigation on `/onboarding`, `/designers/$designerId`, `/apply/$designerId`, `/orders/$orderId`, and `/orders/$orderId/payment` so forms and the integrated order chat composer have full vertical viewport room.

---

## 5. Component Craft, PRD Alignment & Base UI Rules

### Rule 1 — Base UI Render Prop Polymorphism (No `asChild`)
Components use `@base-ui/react`:
```tsx
// BENAR:
<Button render={<Link to="/explore" />}>Cari Desainer</Button>

// SALAH:
<Button asChild><Link to="/explore">Cari Desainer</Link></Button>
```

### Rule 2 — Modify at Source, Never Inline Override
Custom styling must live in `src/components/ui/*.tsx`. Do not bypass variants with utility soup at call sites. Statically enforced by `@shadcn/lint` (`shadcn/no-restyle: ['error', { allow: ['layout'] }]`).

### Rule 3 — Surface-Aware Button Hierarchy
1. **Primary Action (on Light Surfaces):** `default` (`bg-primary text-primary-foreground` — Deep Navy).
2. **Primary Action (on Dark Surfaces / Hero / Navbar):** Warm Beige (`bg-beige text-navy hover:bg-beige-hover`). Note: in `.dark` mode, `--primary` automatically resolves to Warm Beige!
3. **Secondary Action:** `variant="secondary"` (Linen Sand `#eee5d7` in light mode, Slate in dark mode).
4. **Card / Subtle Action:** `variant="outline"` (1px navy/border outline, matching `.portfolio-button`) or `variant="ghost"`.

### Rule 4 — Reference-to-PRD Scope Guardrails
While `referrences/landing.tsx` serves as the visual north star, live data and landing components must honor [`PRD.md`](PRD.md) Section 3 scope boundaries:
- **Designer Cards & Explore:** Display cover image, designer avatar/name, city/location, subtle online/offline presence dot, bio excerpt, verified average rating & review count (computed strictly from completed-order database `reviews`; omit or show *"Belum ada ulasan"* when unreviewed — never fabricate mock ratings), style/room tags, optional *"Mulai dari Rp ..."* starting price, **Save / Favorite** toggle on inspirations, and *"Lihat Profil"* CTA.
- **Honest Marketing Copy:** Public landing sections (Hero, Testimonial Spotlight) must never display fabricated metrics (no invented `500+` counts, fake `4.9` scores, or fake percentage badges).
- **Deliverables Copy:** Focus on `Visual 2D/3D`, `Gambar Kerja Teknis`, and `Revisi Terstruktur` (avoid `RAB / BoQ` material calculator claims as material calculation is out of scope).

### Rule 5 — Mandatory Route Resilience
Every route in `src/routes/` must declare:
- `pendingComponent`: Base UI Skeletons mirroring the layout geometry.
- `errorComponent`: Resilient error UI with clear Indonesian copy and a `"Coba Lagi"` retry button.
