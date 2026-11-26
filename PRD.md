# PRD: Interior Design Marketplace (Frontend Course Project)

Draft v1. Stack: TanStack Start on Render (Node.js / Nitro), Neon + Drizzle, Doku sandbox.

## 1. Overview

### 1.1 Problem

Generic freelance marketplaces do not fit interior design work. Clients struggle to describe a room in plain text, deliverables are vague (2D layout, 3D render or technical drawings), and both sides worry about money: clients about paying for a result they may not get, designers about not being paid after delivering.

### 1.2 Solution

A vertical two-sided marketplace connecting clients with freelance interior designers. It offers a dual-mode **Explore catalog** (designers and room inspirations with search & saved favorites), a structured **Spatial Brief Builder**, an offer-based pricing flow where each designer quotes their own price and duration, DOKU escrow payments held until client approval, a **client & designer dashboard**, completed-order **reviews & ratings**, and a per-order workspace with versioned deliveries, revision requests, and **real-time WebSocket chat with R2 file attachments**.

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
| Dual-mode Explore (Designers & Room Inspirations from portfolio) with search & filters | Auto-release of funds, withdrawals, platform commission |
| Designer profile (bio, city/location, online status, portfolio, starting price) & Saved Inspirations / Favorites | Designer identity verification (KYC) |
| Spatial Brief Builder and Brief Card (with optional saved inspirations) | External notifications (email, WhatsApp, push) |
| Designer offer (price, duration, deliverables); client accepts or declines before payment | Material estimate calculator, in-browser 3D modeler |
| Doku Checkout (sandbox) and append-only ledger | Contractor or construction management |
| Order workspace: versions, revisions, approval & completed-order reviews/ratings | Standalone admin-curated `RoomModels` entity separate from designer portfolios |
| Real-time WebSocket order chat (presence online/offline, read receipts, R2 image & file attachments) |  |
| Client dashboard ("Pesanan Saya" + Favorites) & Designer dashboard |  |

## 4. Screens and functional requirements

### 4.1 Auth and onboarding

- **FR-01:** Sign in with Google through Better Auth.
- **FR-02:** On first sign-in the user must choose a role: *Client* or *Designer*. The role is validated on the server and limited to these two values.

### 4.2 Explore & Designer catalog

- **FR-03:** Dual-mode Explore page (`/catalog`) switching between **Designers** (default) and **Room Inspirations** (portfolio items), paired with a search bar (designer name, style, city/location) and filters: room type, design style, starting price range, minimum rating, city/location, and designer online status.
- **FR-04:** Designer cards display avatar, name, city/location, online/offline indicator, bio/specialty, average rating & review count (from completed orders), portfolio previews, style/room tags, and optional "starting from" price. Portfolio/inspiration cards include a **Save / Favorite** action. Every list provides loading skeletons and empty states.

### 4.3 Designer profile

- **FR-05:** Bio, city/location, online/offline status, image-led portfolio gallery (categorized by room type with optional completion year), verified client reviews & average rating summary, and an optional "starting from" price set by the designer (used for catalog filtering).
- **FR-06:** "Apply" action that opens the application form (Spatial Brief Builder), plus portfolio item **Favorite** bookmarking so clients can attach saved inspirations later.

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

### 4.6 Order workspace & reviews

- **FR-14:** One page with the status timeline, Brief Card, accepted offer (price, duration, deliverables), version list (v1, v2, Final), and **real-time WebSocket chat panel** (with online/offline status, read receipts, and R2 image/file attachments).
- **FR-15:** After payment the order enters a consultation phase (chat only). The designer clicks **Start work** when ready; the estimated duration counts from that moment.
- **FR-16:** Client actions on a delivered version: **Request revision** (note required) or **Approve design**.
- **FR-17:** The platform sets no revision quota. If the offer states a maximum, a counter shows revisions used and allowed; once it is reached, the client can only approve or continue in chat.
- **FR-18:** Approval unlocks permanent download of the original, uncompressed final files and releases the funds in the ledger.
- **FR-18b:** Once an order reaches `completed`, the client can submit **one verified review (1–5 star rating and comment)** for that order. Uncompleted orders cannot be reviewed.

### 4.7 Checkout

- **FR-19:** After the client accepts the offer, an order summary and a **Pay** button open Doku Checkout for the offered price.
- **FR-20:** The return page polls the order status until the payment notification is processed.

### 4.8 Client dashboard ("Pesanan Saya")

- **FR-21:** Order summary counts (active, awaiting payment, pending offer, completed) and order history list showing designer, room category, offered price, payment & order status, and direct links to checkout or the order workspace.
- **FR-22:** **Saved Inspirations / Favorites** tab listing bookmarked portfolio items so clients can revisit or attach them directly inside the Spatial Brief Builder (`FR-07`).

### 4.9 Designer dashboard

- **FR-23:** Incoming applications (send offer or decline), active orders with a duration countdown, portfolio manager (add, remove, categorize, completion year, set cover), city/location, and an optional "starting from" price.
- **FR-24:** **Reviews & Ratings summary** displaying verified client feedback and average rating from completed orders.
- **FR-25:** Balance summary: *In escrow* and *Available*, derived from the ledger. Withdrawal is not included.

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

## 7. Order chat (Real-Time WebSocket + R2 Files)

- Chat uses **real-time WebSockets** via Nitro (`features: { websocket: true }` / `defineWebSocketHandler` on Render Node.js), hydrated with initial history via TanStack Query and persisted in PostgreSQL (`messages`).
- A chat room opens as soon as the application is sent (`applied` order), so it serves pre-payment negotiation, post-payment consultation, and revision discussion.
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
| Pricing | Designer quotes a custom final price per order in an offer (Option B: pure offer-based; fixed tiers & auto per-m² estimation removed) | Brief Builder shows no calculated estimate before submit; catalog uses optional "starting from" price only |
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

1. Foundation: auth, role onboarding, schema, dual-mode Explore (designers & room inspirations + search/filters), designer profile, favorites, and portfolio management.
2. Order intake & communication: Spatial Brief Builder, real-time WebSocket chat (+ R2 files, online status, read receipts), designer offer, client accept or decline.
3. Payments: Doku checkout, notification handling, ledger.
4. Workspace & reputation: deliverable uploads, versions, revisions, approval, completed-order reviews & ratings.
5. Client ("Pesanan Saya") & designer dashboards and visual polish.
