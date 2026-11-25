# PRD: Interior Design Marketplace (Frontend Course Project)

Draft v1. Stack: TanStack Start on Render (Node.js / Nitro), Neon + Drizzle, Doku sandbox.

## 1. Overview

### 1.1 Problem

Generic freelance marketplaces do not fit interior design work. Clients struggle to describe a room in plain text, deliverables are vague (2D layout, 3D render or technical drawings), and both sides worry about money: clients about paying for a result they may not get, designers about not being paid after delivering.

### 1.2 Solution

A vertical two-sided marketplace connecting clients with freelance interior designers. It offers a structured **Spatial Brief Builder**, an offer-based pricing flow where each designer quotes their own price and duration, a payment flow where funds are held until the client approves, and a per-order workspace with versioned deliveries, revision requests and chat.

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
| Designer catalog, profile, self-managed portfolio | Auto-release of funds, withdrawals, platform commission |
| Spatial Brief Builder and Brief Card | Designer identity verification (KYC) |
| Designer offer (price, duration, deliverables); client accepts or declines before payment | Reviews and ratings |
| Doku Checkout (sandbox) and append-only ledger | Notifications (email, WhatsApp, push) |
| Order workspace: versions, revisions, approval | Material estimate calculator, in-browser 3D modeler |
| Order chat with polling (TanStack Query) | Contractor or construction management |
| Designer dashboard |  |

## 4. Screens and functional requirements

### 4.1 Auth and onboarding

- **FR-01:** Sign in with Google through Better Auth.
- **FR-02:** On first sign-in the user must choose a role: *Client* or *Designer*. The role is validated on the server and limited to these two values.

### 4.2 Designer catalog

- **FR-03:** Grid of designers with filters: room type, design style, starting price range.
- **FR-04:** Loading skeletons and empty states for every list.

### 4.3 Designer profile

- **FR-05:** Bio, image-led gallery, and an optional "starting from" price set by the designer (used for catalog filtering).
- **FR-06:** "Apply" action that opens the application form.

### 4.4 Application form (Spatial Brief Builder)

- **FR-07:** Multi-step application form (TanStack Form + Zod):
  1. Room: category (bedroom, bathroom, kitchen, living room, home office, corridor or balcony) and dimensions (length × width × ceiling height in meters) with live floor area.
  2. Photos: at least 2 photos of the existing room, optional sketch or floor plan.
  3. Preferences: style, optional budget range, constraints and notes, optional saved inspiration.
- **FR-08:** The system compiles the answers into a one-page **Brief Card**, visible to the chosen designer.
- **FR-09:** No price is shown at this step. The designer quotes the price after reviewing the brief (see 4.5).

### 4.5 Offer and negotiation

- **FR-10:** The designer sees incoming applications with the Brief Card and responds within the response window: **Decline** or **Send offer**.
- **FR-11:** An offer contains the final price (whole rupiah, greater than zero), the estimated duration in days, the list of promised deliverables (for example 2D layout, 3D renders, technical drawings), and an optional maximum number of revisions.
- **FR-12:** The client reviews the offer and can **Accept** or **Decline**. Accepting moves the order to payment. An offer is valid for a limited time.
- **FR-13:** A chat room opens as soon as the application is sent, so client and designer can ask questions and negotiate. If terms change, the designer sends a new offer, which supersedes the previous one.

### 4.6 Order workspace

- **FR-14:** One page with the status timeline, Brief Card, accepted offer (price, duration, deliverables), version list (v1, v2, Final), and chat panel.
- **FR-15:** After payment the order enters a consultation phase (chat only). The designer clicks **Start work** when ready; the estimated duration counts from that moment.
- **FR-16:** Client actions on a delivered version: **Request revision** (note required) or **Approve design**.
- **FR-17:** The platform sets no revision quota. If the offer states a maximum, a counter shows revisions used and allowed; once it is reached, the client can only approve or continue in chat.
- **FR-18:** Approval unlocks permanent download of the original, uncompressed final files and releases the funds in the ledger.

### 4.7 Checkout

- **FR-19:** After the client accepts the offer, an order summary and a **Pay** button open Doku Checkout for the offered price.
- **FR-20:** The return page polls the order status until the payment notification is processed.

### 4.8 Designer dashboard

- **FR-21:** Incoming applications (send offer or decline), active orders with a duration countdown, portfolio manager (add, remove, categorize, set cover), and an optional "starting from" price.
- **FR-22:** Balance summary: *In escrow* and *Available*, derived from the ledger. Withdrawal is not included.

## 5. Order lifecycle

| Status | Trigger | Next |
| :-- | :-- | :-- |
| `applied` | Client submits the application (chat opens) | `offered`, `declined`, `expired`, `cancelled` |
| `offered` | Designer sends an offer (price, duration, deliverables) | `awaiting_payment` (client accepts), `rejected`, `expired`, `cancelled`, or a new `offered` that supersedes it |
| `awaiting_payment` | Client accepts; Doku checkout created | `consultation`, `payment_expired`, `cancelled` |
| `consultation` | Verified Doku success notification (funds held) | `in_progress` |
| `in_progress` | Designer clicks Start work (duration counts from here) | `delivered` |
| `delivered` | Designer uploads a version | `revision_requested` or `completed` |
| `revision_requested` | Client submits a revision note | `delivered` |
| `completed` | Client approves | End. Funds released in ledger |

Cancellation is allowed only before payment. After payment there is no refund flow (known limitation, see section 11).

## 6. Payments and ledger

- **Doku Checkout (sandbox, hosted page).** The server creates the checkout request, signs it with HMAC-SHA256 using the Doku secret key (WebCrypto / Node crypto), and returns the payment URL to the client. The secret key never reaches the browser.
- **Notification endpoint** verifies the Doku signature against the **raw request body**, then marks the order paid. It must be idempotent because Doku can redeliver notifications.
- **Full payment upfront** of the accepted offer price, one invoice per order.
- **Ledger (append-only).** Balances are never edited directly; they are sums of entries written inside a database transaction.

| Entry type | Escrow | Designer available |
| :-- | :-- | :-- |
| `payment_received` | + amount |  |
| `escrow_release` | − amount | + amount |

## 7. Order chat

- Chat uses **polling with TanStack Query**: the message list refetches every 3–5 seconds while the order workspace is open and the browser tab is visible.
- A chat room is created as soon as the application is sent, so it serves negotiation before payment and consultation after payment.
- Each poll asks only for messages newer than the last one received, using the last message id as a cursor.
- Messages are written to Neon through a server endpoint; only the order's client and designer can read or send.
- Sending uses an optimistic update, so the message appears immediately.
- Message types: text, image attachment, and **revision note** (created when the client requests a revision).
- Excluded: WebSockets, typing indicators, read receipts, presence.

## 8. Files and media

- Storage: **Cloudflare R2**.
- Portfolio images, room photos, draft previews and chat images are compressed and converted to **WebP in the browser** before upload.
- Final deliverables (ZIP, PDF, high-resolution images) are uploaded **untouched**.
- Uploads use **presigned PUT URLs** issued by the server (client uploads straight to R2; bucket CORS required).
- Reads: portfolio images are public; room photos, drafts and finals are served through an authorized server route.

## 9. Architecture

| Layer | Choice |
| :-- | :-- |
| App | TanStack Start on Render (Node.js / Nitro) |
| UI | shadcn/ui, TanStack Form, TanStack Query, Zod (shared schemas) |
| Auth | Better Auth, Google provider, `role` field |
| Database | Neon with Drizzle, serverless driver in WebSocket mode, one Pool per request (transactions for the ledger) |
| Chat | Polling with TanStack Query (3–5 s) |
| Files | R2 (or any S3-compatible object storage) |
| Payments | Doku Checkout sandbox |
| Webhook testing | Render public staging/preview URL or tunnel (e.g. ngrok) for local dev |

Main tables: `users`, `designer_profiles`, `portfolio_items`, `offers`, `orders`, `briefs`, `deliveries`, `messages`, `payments`, `ledger_entries`.

## 10. Visual direction

Minimal monochrome gallery. Imagery dominates; the interface stays neutral (grayscale tokens on shadcn), with color reserved for status. Mobile and desktop layouts both required.

## 11. Assumptions and open decisions

These defaults were applied where the decision was missing or needs confirmation.

| Topic | Default used | Why it needs a look |
| :-- | :-- | :-- |
| Pricing | Designer quotes a price per order in an offer; fixed tiers removed | The catalog cannot show exact prices, only an optional "starting from" price |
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

1. Foundation: auth, role onboarding, schema, catalog, designer profile and portfolio management.
2. Order intake: application form, chat, designer offer, client accept or decline.
3. Payments: Doku checkout, notification handling, ledger.
4. Workspace: file uploads, versions, revisions, approval.
5. Designer dashboard and visual polish.
