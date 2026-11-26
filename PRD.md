# PRD: Interior Design Marketplace (Frontend Course Project)

Draft v1. Stack: TanStack Start on Render (Node.js / Nitro), Neon + Drizzle, Doku sandbox.

## 1. Overview

### 1.1 Problem

Generic freelance marketplaces do not fit interior design work. Clients struggle to describe a room in plain text, deliverables are vague (2D layout, 3D render or technical drawings), and both sides worry about money: clients about paying for a result they may not get, designers about not being paid after delivering.

### 1.2 Solution

A vertical two-sided marketplace connecting clients with freelance interior designers. It offers a dual-mode **Explore / Cari** discovery view (designers and room inspirations with search & saved favorites), a unified **Designer Profile** (bio, past portfolio works section, and verified reviews), a structured **Spatial Brief Builder**, an offer-based pricing flow where each designer quotes their own price and duration, DOKU escrow payments held until client approval, a unified **Orders hub** (`/orders`), completed-order **reviews & ratings**, and an **Order Detail Workspace** (`/orders/$orderId`) combining versioned deliveries, revision requests, and an integrated **Chat button/panel (real-time WebSocket + R2 file attachments)**.

### 1.3 Course context

This is a frontend design course project. The goal is a polished, working interface with a real (sandbox) payment flow. Business operations (disputes, refunds, KYC, commission) are intentionally out of scope.

## 2. Personas

| Persona | Needs | Pain points on generic platforms |
| :-- | :-- | :-- |
| **Client** | Clear price, a result that fits the real room, safe payment | Overbudget, designs that ignore real dimensions, fear of paying upfront |
| **Designer** | A clear brief from day one, guaranteed payment | Unclear scope, unpaid work after sending renders |

## 3. Scope

| In scope | Out of scope |
| :-- | :-- |
| Google sign-in with role selection (client or designer) | Disputes, refunds, admin panel |
| Dual-mode Explore / Cari (`/explore`: Designers, Room Inspirations & dedicated **Favorit** sub-navigation) with search & filters | Auto-release of funds, withdrawals, platform commission |
| Unified Designer Profile (`/designers/$designerId` & `/profile`): bio, city/location, online status, starting price, past portfolio works section & verified reviews | Designer identity verification (KYC) |
| Saved Inspirations (**Favorit** inside `/explore`) attached directly into Spatial Brief Builder | External notifications (email, WhatsApp, push) |
| Spatial Brief Builder (`/apply/$designerId`) and Brief Card | Material estimate calculator, in-browser 3D modeler |
| Designer offer (price, duration, deliverables); client accepts or rejects before payment | Contractor or construction management |
| Doku Checkout (sandbox) and append-only ledger | Standalone `/chat` route or `Favorit` entry in global app navigation |
| Unified Orders hub (`/orders`) and per-order Detail & Chat Workspace (`/orders/$orderId`: versions, revisions, approval, reviews & integrated WebSocket chat with R2 file attachments) | Standalone admin-curated `RoomModels` entity separate from designer profiles |
| Smartphone `BottomNavigation` & matching tablet/desktop topbar on top-level app pages (`Beranda`, `Cari`, `Pesanan`, `Profil` by role) | Smartphone bottom navigation or hamburger drawer on landing page (`/`) |

## 4. Screens and functional requirements

### 4.1 Auth and onboarding

- **FR-01:** Sign in with Google through Better Auth.
- **FR-02:** On first sign-in the user must choose a role: *Client* or *Designer*. The role is validated on the server and limited to these two values.

### 4.2 Explore / Cari desainer, inspirasi & favorit (`/explore`)

- **FR-03:** Multi-mode **Explore / Cari** page (`/explore`, labeled `Cari` in client navigation with `SearchIcon`) switching between **Desainer** (default), **Inspirasi** (room works from designer profiles), and dedicated **Favorit** sub-navigation (`Client`'s saved inspirations), paired with a search bar (designer name, style, city/location) and filters: room type, design style, starting price range, minimum rating, city/location, and designer online status.
- **FR-04:** Designer cards display avatar, name, city/location, online/offline indicator, bio/specialty, average rating & review count (from completed orders), preview of completed works, style/room tags, and optional "starting from" price. Inspiration cards include a **Save / Favorite** action and link to the designer's profile; saved items appear directly in `/explore`'s dedicated **Favorit** view. Every list provides loading skeletons and empty states.

### 4.3 Designer profile (`/designers/$designerId` & `/profile`)

- **FR-05:** Presented under **Profil** (not split into a separate "Portofolio" page/tab). Contains: bio, city/location, online/offline status, optional "starting from" price (used for `/explore` filtering), **Section: Past Works / Portfolio** (categorized by room type with optional completion year — managed directly inside `/profile` for designers), and **Section: Verified Client Reviews** & average rating summary.
- **FR-06:** "Apply" CTA opening the Spatial Brief Builder (`/apply/$designerId`), plus **Favorite** bookmarking on each showcased work so clients can save inspirations to reuse later in briefs.

### 4.4 Application form (Spatial Brief Builder)

- **FR-07:** Multi-step application form (TanStack Form + Zod):
  1. Room: category (bedroom, bathroom, kitchen, living room, home office, corridor or balcony) and dimensions (length × width × ceiling height in meters) with live floor area.
  2. Photos: at least 2 photos of the existing room, optional sketch or floor plan.
  3. Preferences: style, optional budget range, constraints and notes, optional saved inspiration.
- **FR-08:** The system compiles the answers into a one-page **Brief Card**, visible to the chosen designer.
- **FR-09:** No price is shown at this step. The designer quotes the price after reviewing the brief (see 4.5).

### 4.5 Offer and negotiation

- **FR-10:** The designer sees incoming applications with the Brief Card and responds within the response window (48 hours): **Decline** (optional reason) or **Send offer**.
- **FR-11:** An offer contains the final price (whole rupiah, greater than zero), the estimated duration in days, the list of promised deliverables (for example 2D layout, 3D renders, technical drawings), and an optional maximum number of revisions.
- **FR-12:** The client reviews the offer within its validity window (24 hours) and can **Accept** (moves order to `awaiting_payment`) or **Reject** (moves order to `rejected` and closes the order). If the client wants adjustments before deciding, they negotiate in chat first so the designer can send a new offer that supersedes the previous one.
- **FR-13:** A chat room opens as soon as the application (`applied`) is sent, serving pre-payment negotiation, post-payment consultation, and revision feedback in one thread. Once paid, the accepted offer's price, duration, and deliverables are **locked**; major scope changes mid-project require a separate new order.

### 4.6 Order detail & integrated chat workspace (`/orders/$orderId`)

- **FR-14:** Clicking any order in `/orders` opens its dedicated `/orders/$orderId` detail page containing the status timeline, Brief Card, offer actions/terms (price, duration, deliverables), version list (`v1`, `v2`, `Final`), and a prominent **Chat** button/panel integrated inside that order (real-time WebSocket chat with online/offline status, read receipts, and R2 image/file attachments). Chat is never detached into a separate top-level inbox route.
- **FR-15:** After payment the order enters a consultation phase (chat only). The designer clicks **Start work** when ready; the estimated duration counts from that moment.
- **FR-16:** Client actions on a delivered version: **Request revision** (note required) or **Approve design**.
- **FR-17:** The platform sets no revision quota. If the offer states a maximum, a counter shows revisions used and allowed; once it is reached, the client can only approve or continue in chat.
- **FR-18:** Approval unlocks permanent download of the original, uncompressed final files and releases the funds in the ledger.
- **FR-18b:** Once an order reaches `completed`, the client can submit **one verified review (1–5 star rating and comment)** for that order. Uncompleted orders cannot be reviewed.

### 4.7 Checkout

- **FR-19:** After the client accepts the offer, an order summary and a **Pay** button open Doku Checkout for the offered price.
- **FR-20:** The return page polls the order status until the payment notification is processed.

### 4.8 Unified Orders hub (`/orders`)

- **FR-21:** Serves as the central order list for both roles (no split between "Orders" and "Chat"). Every order card summarizes designer/client name, room category, current status, offered price (once quoted), unread chat badge, and links straight to **`/orders/$orderId`** (where the order's **Chat** button & workspace live).
- **FR-22:** For **Designers**, `/orders` also displays incoming briefs (ready to review in `/orders/$orderId`), active orders with duration countdowns, and the ledger **Balance summary** (*In escrow* and *Available*; withdrawal excluded). For **Clients**, `/orders` summarizes active, awaiting-payment, pending-offer, and completed orders.

### 4.9 Saved favorites (inside `/explore`) & Unified Profile (`/profile`)

- **FR-23:** **Saved Favorites (Client):** Accessed via dedicated **Favorit** sub-navigation inside `/explore` (never as a separate global navbar/bottom-bar slot), allowing clients to review bookmarked room inspirations or attach them directly inside the Spatial Brief Builder (`FR-07`).
- **FR-24:** **Unified `/profile`:** For **Designers**, serves as the single **Profil** management screen containing bio, city/location, availability/online status, specialty styles/room types, optional "starting from" price, **Section: Past Works / Portfolio** (add, remove, categorize, completion year, set cover), **Section: Client Reviews**, theme preference, and sign-out (plus a secondary preview link to view public profile). For **Clients**, displays account identity, theme preference, quick shortcut to `/explore`'s **Favorit** tab, and sign-out.

### 4.10 Responsive & mobile app navigation

- **FR-25:** On landing (`/`), smartphone omits both hamburger drawers and bottom navigation, while tablet (`md`) and desktop show concise top navigation links (`Beranda`, `Ruang`, `Desainer`, `Cara Kerja`, `Tentang`). Inside the application, tablet (`md`) and desktop topbar links match smartphone `BottomNavigation` (`< md`) on top-level screens with strict **1-word labels** and relevant Lucide icons (no sparkles):
  - **Client:** `Beranda` (`/` · `HomeIcon`), `Cari` (`/explore` · `SearchIcon`), `Pesanan` (`/orders` · `ClipboardListIcon`), `Profil` (`/profile` · `UserIcon`)
  - **Designer:** `Beranda` (`/` · `HomeIcon`), `Pesanan` (`/orders` · `ClipboardListIcon`), `Profil` (`/profile` · `UserIcon`) — neither `Cari` nor `Favorit` appears in Designer navigation.
  - Focus/detail routes (`/onboarding`, `/designers/$designerId`, `/apply/$designerId`, `/orders/$orderId`, `/orders/$orderId/payment`) omit the bottom bar.

## 5. Order lifecycle

| Status | Trigger | Next |
| :-- | :-- | :-- |
| `applied` | Client submits the Brief (chat opens immediately) | `offered`, `declined`, `expired`, `cancelled` |
| `offered` | Designer sends an offer (price, duration, deliverables, optional max revisions) | `awaiting_payment` (client accepts), `rejected`, `expired`, `cancelled`, or a new `offered` that supersedes it |
| `awaiting_payment` | Client accepts offer; Doku Checkout created (24h window) | `consultation`, `payment_expired`, `cancelled` |
| `consultation` | Verified Doku success notification (funds held in escrow; pre-work chat) | `in_progress` |
| `in_progress` | Designer clicks **Start work** (duration countdown starts here; price & scope locked) | `delivered` |
| `delivered` | Designer uploads a version (`v1`, `v2`, etc.) | `revision_requested` or `completed` |
| `revision_requested` | Client submits a mandatory revision note | `delivered` |
| `completed` | Client clicks **Approve design** | End. Funds released in ledger (`escrow_release`); unlocks final files & review |
| `declined` | Designer declines incoming Brief (optional reason) | End |
| `rejected` | Client declines offer without accepting | End |
| `expired` | Designer does not respond in 48h (`applied`) or client does not respond in 24h (`offered`) | End |
| `payment_expired` | Doku Checkout invoice expires after 24h without payment | End |
| `cancelled` | Client cancels before payment (`applied`, `offered`, `awaiting_payment`) | End |

Funds remain **in escrow** from verified payment (`consultation`) through `in_progress`, `delivered`, and `revision_requested` until `completed`. Cancellation is allowed only before payment. After payment there is no refund or price-editing flow (scope changes require a new order; see section 11).

## 6. Payments and ledger

- **Doku Checkout (sandbox, hosted page).** The server creates the checkout request, signs it with HMAC-SHA256 using the Doku secret key (WebCrypto / Node crypto), and returns the payment URL to the client. The secret key never reaches the browser.
- **Notification endpoint** verifies the Doku signature against the **raw request body**, then marks the payment paid and transitions the order from `awaiting_payment` to `consultation` (holding funds in escrow). It must be idempotent because Doku can redeliver notifications.
- **Full payment upfront & price lock.** The client pays the accepted offer's final price in full (one invoice per order). Once paid, the offer price is locked and cannot be edited.
- **Ledger (append-only).** Balances are never edited directly; they are sums of entries written inside a database transaction.

| Entry type | Escrow | Designer available |
| :-- | :-- | :-- |
| `payment_received` | + amount |  |
| `escrow_release` | − amount | + amount |

## 7. Order chat (Integrated inside `/orders/$orderId`, WebSocket + R2 Files)

- Chat is **strictly order-scoped** inside each order's detail page (`/orders/$orderId`, accessed via the **Chat** button/panel on that order) — there is **no standalone `/chat` route** so negotiation, consultation, and revision feedback never fragment away from the order timeline. Unread message counts appear on each order card inside `/orders`.
- Transport uses **real-time WebSockets** via Nitro (`features: { websocket: true }` / `defineWebSocketHandler` on Render Node.js), hydrated with initial history via TanStack Query and persisted in PostgreSQL (`messages`).
- A chat room opens as soon as the application is sent (`applied` order) and stays inside `/orders/$orderId` through negotiation, consultation, and revision loops.
- **Presence & read receipts:** Each peer connection updates `online/offline` status (`last_seen_at` when disconnected) and broadcasts message **read receipts** (`read_at`) and unread indicators per order.
- **Authorization:** Both WebSocket upgrade and REST/server-function queries verify Better Auth session and enforce that only the order's `clientId` and `designerId` can join, read, send, or download chat attachments.
- **Optimistic UI:** Sending renders immediately on the client with server ack + broadcast on persistence.
- **Message types:**
  1. `text` — standard conversation messages
  2. `image` — chat images pre-compressed to **WebP** in browser and uploaded to Cloudflare R2
  3. `file` — reference documents, floor plans, PDFs, or archives uploaded untouched to **Cloudflare R2** via presigned PUT URLs (downloaded via authorized presigned GET URLs)
  4. `revision_note` — system/structured message created when the client requests a revision
- Excluded: typing indicators and external push/WhatsApp/email alerts.

## 8. Files and media

- Storage: **Cloudflare R2**.
- Portfolio images, room photos, draft previews, and **chat preview images** are compressed and converted to **WebP in the browser** before upload.
- **Chat file attachments** (PDFs, documents, sketches, ZIP references) and final deliverables (ZIP, PDF, high-resolution images) are uploaded **untouched**.
- Uploads use **presigned PUT URLs** issued by the server (client uploads straight to R2; bucket CORS required).
- Reads: portfolio images are public; room photos, chat image/file attachments, drafts, and final deliverables are served through an authorized server route (`presigned GET URL`).

## 9. Architecture

| Layer | Choice |
| :-- | :-- |
| App | TanStack Start on Render (Node.js / Nitro) |
| UI | shadcn/ui, TanStack Form, TanStack Query, Zod (shared schemas) |
| Auth | Better Auth, Google provider, `role` field |
| Database | Neon with Drizzle, serverless driver in WebSocket mode, one Pool per request (transactions for the ledger) |
| Chat | Real-time WebSocket (Nitro `defineWebSocketHandler` on Node.js) + PostgreSQL persistence, presence & read receipts |
| Files | R2 (or any S3-compatible object storage) for portfolio, brief photos, chat files/images & deliverables |
| Payments | Doku Checkout sandbox |
| Webhook testing | Render public staging/preview URL or tunnel (e.g. ngrok) for local dev |

Main tables: `users`, `designer_profiles`, `portfolio_items`, `favorites`, `offers`, `orders`, `briefs`, `deliveries`, `messages`, `reviews`, `payments`, `ledger_entries`.

## 10. Visual direction

Minimal monochrome gallery. Imagery dominates; the interface stays neutral (grayscale tokens on shadcn), with color reserved for status. Mobile and desktop layouts both required.

## 11. Assumptions and open decisions

These defaults were applied where the decision was missing or needs confirmation.

| Topic | Default used | Why it needs a look |
| :-- | :-- | :-- |
| Pricing | Designer quotes a custom final price per order in an offer (Option B: pure offer-based; fixed tiers & auto per-m² estimation removed) | Brief Builder shows no calculated estimate before submit; `/explore` uses optional "starting from" price only |
| Post-payment scope changes | Locked after payment; major changes require a new order | Prevents mid-project offer price edits after funds enter escrow |
| Revisions | No platform quota; designer may set a maximum in the offer | Without a maximum, revisions can loop; the client can always approve |
| Brief Builder | 3 steps | Step count was not chosen |
| Chat | Opens when the application is sent | Needed for questions and negotiation before payment |
| Offer validity | 24 hours | Not specified |
| Designer response window | 48 hours, then `expired` | Not specified |
| Payment window | 24 hours, then `payment_expired` | Not specified |
| Duration | Counts from Start work | Not specified |
| Auto-release | None | A client who never responds blocks the designer |
| Commission | 0% | No business model in scope |
| Roles | One role per account | Original PRD mentioned dual-role accounts |
| Post-payment failure | Out of scope | If a designer never delivers, there is no refund or dispute path |

## 12. Delivery order

1. Foundation: auth, role onboarding (`/onboarding`), schema, `/explore` (`Desainer`, `Inspirasi` & dedicated `Favorit` sub-nav), and unified Designer Profile (`/designers/$designerId` & `/profile` with past portfolio works section).
2. Order intake & unified workspace: Spatial Brief Builder (`/apply/$designerId`), `/orders` hub, per-order `/orders/$orderId` detail page with integrated **Chat** (WebSocket + R2 files, online status, read receipts) and designer offers.
3. Payments: Doku checkout (`/orders/$orderId/payment`), notification handling, ledger.
4. Deliverables & reputation: versioned uploads (`v1`, `v2`, `Final`), revisions, approval, completed-order reviews & ratings inside `/orders/$orderId` and `/profile`.
5. Smartphone `BottomNavigation` on top-level app screens, ledger balance polish on `/orders`, and end-to-end UX polish.
