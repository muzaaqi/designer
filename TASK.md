# TASK.md — Daftar Pekerjaan Ruang Desain

> Peta pengerjaan lengkap dari kondisi `main` saat ini hingga seluruh fitur pada [`PRD.md`](PRD.md), [`DESIGN.md`](DESIGN.md), dan [`AGENTS.md`](AGENTS.md) selesai.  
> **Aturan pembaruan:** Centang `[x]` hanya setelah implementasi selesai dan seluruh verifikasi (`bun run lint`, `bun test`, `bun x tsc --noEmit`, `bun run build`, serta `bun run db:generate` jika menyentuh skema) benar-benar lolos. Gunakan teks biasa tanpa emoji.

---

## Fase 0 — Fondasi, Konfigurasi & Landing Page (Selesai di `main`)

- [x] Menyusun dan menyelaraskan dokumen acuan: [`PRD.md`](PRD.md), [`DESIGN.md`](DESIGN.md), [`AGENTS.md`](AGENTS.md)
- [x] Menyiapkan tema OKLCH Light/Dark (`src/styles.css`, `src/components/theme-provider.tsx`)
- [x] Menyiapkan ESLint + seluruh 6 rule `@shadcn/lint` (`eslint.config.js`)
- [x] Menyiapkan komponen primitives Base UI & `bottom-navigation.tsx` (`src/components/ui/*`)
- [x] Menyiapkan fondasi server: validator env (`src/server/env.ts`), Neon pool + Drizzle (`src/server/db/index.ts`), Better Auth (`src/server/auth.ts`), helper R2 (`src/server/services/r2.ts`), dan helper DOKU Checkout (`src/server/services/doku.ts`)
- [x] Membangun Landing Page (`src/routes/index.tsx` + `src/components/landing/*`): Hero, Kategori Ruang, Desainer Pilihan, Alur Kerja, Cerita Klien, Hasil Desain, Footer, Skeleton, Error Boundary, dan 17 unit test (`tests/landing.test.ts`)

---

## Fase 1 — Sinkronisasi Skema Database, Migrasi & Seed

- [x] Perbarui `src/server/db/schema/designers.ts`: tambah `city` dan `lastSeenAt` di `designer_profiles`, tambah kolom opsional `completionYear` di `portfolio_items`, dan buat tabel `favorites` (inspirasi tersimpan client)
- [x] Perbarui `src/server/db/schema/orders.ts`: tambah status `'rejected'` pada `OrderStatus`, kolom opsional `declineReason` pada `orders`, dan buat tabel `reviews` (`orderId`, `clientId`, `designerId`, `rating` 1–5, `comment`)
- [x] Perbarui `src/server/db/schema/chat.ts`: tambah `messageType` `'file'`, metadata lampiran R2 (`attachmentKey`, `attachmentName`, `attachmentMime`, `attachmentSize`), serta kolom `readAt` (*read receipts*)
- [x] Generate migrasi Drizzle (`bun run db:generate` menghasilkan `drizzle/0001_misty_sway.sql` & `drizzle/0002_eager_silver_surfer.sql`)
- [x] Terapkan migrasi & jalankan seed ke database Neon setelah `DATABASE_URL` live diisi di `.env.local` (`bun run db:migrate && bun run db:seed`)
- [x] Lengkapi `.env.example` dengan seluruh variabel yang dipakai `src/server/env.ts` (Better Auth, Google OAuth, DOKU sandbox, Cloudflare R2, Neon)
- [x] Buat script seed data contoh (`src/server/db/seed.ts` + `bun run db:seed`) untuk pengujian lokal
- [x] Tambah unit test skema & jalankan quality gate (`tests/schema.test.ts`)

---

## Fase 2 — Auth Guard, App Navigation Shell & Onboarding (`/onboarding`)

- [x] Buat helper sesi & proteksi akses server (`getSessionUser`, `requireAuthenticatedUser`, validasi role `'client' | 'designer'`) serta update `lastSeenAt`
- [x] Buat layout navigasi aplikasi terpadu sesuai role:
  - Navbar atas untuk tablet (`md`) & desktop + `BottomNavigation` smartphone (`< md`) berlabel **1 kata** (`Beranda`, `Cari`, `Pesanan`, `Profil` untuk Client; `Beranda`, `Pesanan`, `Profil` untuk Designer — tanpa `Cari` di Designer dan tanpa `Favorit` di navigasi global)
  - Pastikan `BottomNavigation` tidak dipasang di `/`, `/onboarding`, `/designers/$designerId`, `/apply/$designerId`, `/orders/$orderId`, maupun `/orders/$orderId/payment`
- [x] Bangun halaman `/onboarding` (`FR-01`–`FR-02`): pemilihan peran (`client` vs `designer`) dengan validasi server satu role per akun, dilengkapi `pendingComponent` dan `errorComponent`
- [x] Atur redirect pasca-login Google: akun tanpa role diarahkan ke `/onboarding`; Designer baru ke `/profile`, Client ke `/explore` atau `/orders`
- [x] Tambah unit test logika onboarding & role guard

---

## Fase 3 — Profil Terpadu & Upload Media R2 (`/profile` & `/designers/$designerId`)

- [x] Buat server function pembuatan Presigned PUT URL (`generateR2PresignedPutUrl`) & helper kompresi WebP di browser (`AGENTS.md` Rule 7), plus endpoint/server function Presigned GET URL untuk aset privat
- [x] Bangun halaman `/profile` (`max-w-4xl`, `FR-24`):
  - **Mode Designer:** pengaturan bio, kota (`city`), ketersediaan/status online, gaya desain, kategori ruang, opsional harga mulai (`startingPrice`), **Section Karya / Portofolio** (tambah, edit kategori/tahun pengerjaan, set cover, hapus), **Section Ulasan Klien**, pengatur tema, dan keluar
  - **Mode Client:** info akun, pintasan ke tab **Favorit** di `/explore`, pengatur tema, dan keluar
- [x] Bangun halaman profil publik `/designers/$designerId` (`max-w-7xl`, `FR-05`–`FR-06`): info lengkap desainer, status online/offline, kota, harga mulai, **Section Karya / Portofolio** (+ tombol simpan **Favorit** untuk Client), **Section Ulasan Klien** terverifikasi, dan CTA **Ajukan Desain** (`/apply/$designerId`)
- [x] Tambah `pendingComponent`, `errorComponent`, serta unit test validasi profil & portofolio

---

## Fase 4 — Halaman Cari (`/explore`: Desainer, Inspirasi & Favorit)

- [x] Buat pure logic & server function `src/server/services/explore.ts` (`getExploreDesignersLogic`, `getExploreInspirationsLogic`, `getClientFavoritesLogic`) beserta skema filter Zod di `src/lib/schema/explore.ts`
- [x] Bangun halaman `/explore` (`max-w-7xl`, `FR-03`–`FR-04`, `FR-23`) dengan sub-navigasi **Desainer** (default), **Inspirasi** (dari karya pada profil desainer), dan **Favorit** (khusus Client tersimpan)
- [x] Implementasikan search bar (nama desainer, gaya, kota) serta filter (kategori ruangan, gaya desain, rentang harga awal, rating minimum, kota, status online)
- [x] Implementasikan toggle **Simpan / Hapus Favorit** pada karya inspirasi, empty state, dan loading skeleton sesuai layout
- [x] Tambah unit test filter, pencarian, kalkulasi rating dari `reviews` asli, dan bookmark favorit

---

## Fase 5 — Spatial Brief Builder (`/apply/$designerId`)

- [x] Buat skema Zod isomorfik untuk form 3 langkah di `src/lib/schema/brief.ts` (`FR-07`–`FR-09`)
- [x] Bangun route `/apply/$designerId` (`max-w-4xl`, fokus tanpa bottom navigation) memakai TanStack Form:
  - Langkah 1: Kategori ruangan + dimensi `panjang × lebar × tinggi` (meter) dengan hitung luas lantai otomatis
  - Langkah 2: Upload minimal 2 foto kondisi ruang asli ke R2 (kompresi WebP browser) + sketsa/denah opsional
  - Langkah 3: Gaya desain, rentang anggaran opsional, catatan/kendala ruangan, serta pemilih inspirasi tersimpan dari **Favorit**
- [x] Buat mutasi transaksi server untuk menyimpan `briefs` dan `orders` (`applied`), lalu mengarahkan Client ke `/orders/$orderId`
- [x] Tambah unit test validasi 3 langkah, kalkulasi luas, dan inisialisasi order `applied`

---

## Fase 6 — Pesanan Terpadu (`/orders`) & Workspace Detail Order (`/orders/$orderId`)

- [x] Bangun halaman `/orders` (`max-w-4xl`, `FR-21`–`FR-22`):
  - **Client:** ringkasan jumlah status, filter status order, kartu pesanan (desainer, kategori ruang, status, harga penawaran, penanda pesan belum dibaca) → klik membuka `/orders/$orderId`
  - **Designer:** ringkasan saldo (*In escrow* & *Available*) dari ledger + tab brief masuk, penawaran, proyek berjalan (hitung mundur durasi), dan selesai → klik membuka `/orders/$orderId`
- [x] Bangun halaman `/orders/$orderId` (`max-w-4xl`, `FR-10`–`FR-13`):
  - Header status timeline lengkap (13 status di `PRD.md` Section 5) + tombol **Chat** terintegrasi di dalam halaman order
  - **Brief Card** membaca dimensi, foto ruang (presigned GET URL), sketsa, catatan, dan inspirasi
  - **Penawaran Desainer:** form *Kirim Penawaran* (harga final rupiah bulat > 0, estimasi hari, daftar deliverables, batas revisi opsional) + *Tolak* dengan alasan opsional (`declined`)
  - **Keputusan Client:** *Terima & Bayar* (`awaiting_payment`), *Tolak Penawaran* (`rejected`), atau *Batalkan* sebelum bayar (`cancelled`); dukungan kirim penawaran baru (`superseded`) saat masih negosiasi
  - Penegakan aturan masa berlaku (`48 jam` respons desainer, `24 jam` penawaran) serta penguncian harga dan lingkup setelah pembayaran masuk
- [x] Tambah unit test state machine transisi order, masa berlaku, dan *superseding offer*

---

## Fase 7 — Pembayaran DOKU Checkout, Webhook & Append-Only Ledger (`/orders/$orderId/payment`)

- [x] Sinkronkan masa berlaku invoice di `src/server/services/doku.ts` dengan aturan `24 jam` (`payment_expired`) dan siapkan mutasi pembuatan invoice untuk order `awaiting_payment` (`FR-19`)
- [x] Bangun endpoint webhook `/api/payments/webhook/doku` (`AGENTS.md` Rule 6): verifikasi raw request body, drift timestamp `< 300s`, perbandingan HMAC-SHA256 via `crypto.timingSafeEqual`, dan idempoten terhadap redelivery DOKU
- [x] Pastikan webhook mengupdate `payments.status = 'paid'`, memindahkan order `awaiting_payment` → `consultation` (dana ditahan di escrow), dan menulis `payment_received` ke `ledger_entries` secara atomik dalam `db.transaction`
- [x] Bangun halaman `/orders/$orderId/payment` (`FR-20`): ringkasan tagihan + buka DOKU Checkout dan return page dengan polling status pembayaran hingga masuk `consultation`
- [x] Tambah unit test verifikasi signature webhook, idempotensi, payment expiry, dan agregasi SQL saldo ledger

---

## Fase 8 — Real-Time WebSocket Chat + Lampiran File R2 (Di Dalam `/orders/$orderId`)

- [x] Aktifkan `features: { websocket: true }` pada plugin Nitro di `vite.config.ts` (`AGENTS.md` Rule 11)
- [x] Buat WebSocket handler (`defineWebSocketHandler`) untuk room chat per `orderId` dengan autentikasi Better Auth dan pengecekan keanggotaan (`order.clientId` atau `order.designerId`)
- [x] Implementasikan persistensi pesan ke tabel `messages`, status online/offline (`last_seen_at`), *read receipts* (`read_at`), riwayat awal via TanStack Query, dan optimistic UI saat kirim pesan
- [x] Implementasikan pengiriman gambar (dikompresi WebP) dan dokumen/file (PDF, sketsa, ZIP diunggah utuh via presigned PUT URL ke R2 dan diunduh lewat presigned GET URL terotorisasi) di panel **Chat** pada `/orders/$orderId`
- [x] Tambah unit test otorisasi WebSocket/file chat, tipe pesan (`text`, `image`, `file`, `revision_note`), dan `read_at`

---

## Fase 9 — Pengiriman Hasil, Revisi, Approval & Ulasan

- [x] Implementasikan aksi **Mulai Kerjakan** (`consultation` → `in_progress`, menghitung `deadlineAt` dari `workStartedAt` + `durationDays`, `FR-15`)
- [x] Implementasikan unggah versi desain oleh Designer (`v1`, `v2`, `Final`) ke R2: preview WebP + file final resolusi penuh/ZIP/PDF (`FR-16`)
- [x] Implementasikan aksi Client pada `delivered`: **Minta Revisi** (catatan wajib tersimpan sebagai `revision_note` + counter revisi, `FR-16`–`FR-17`) dan **Setujui Desain** (selalu tersedia sekalipun batas revisi tercapai)
- [x] Dalam `db.transaction` saat approval: ubah order menjadi `completed`, tulis entri `escrow_release` di `ledger_entries`, dan buka akses unduh permanen file final asli via presigned GET URL (`FR-18`)
- [x] Implementasikan form & tampilan **Ulasan & Rating** (1–5 bintang + komentar, maksimal 1 per order `completed`, `FR-18b`) serta tampilannya di `/orders/$orderId`, `/profile`, `/designers/$designerId`, dan `/explore`
- [x] Tambah unit test approval atomik + `escrow_release`, penguncian file final sebelum `completed`, kuota revisi, dan validasi review

---

## Fase 10 — QA End-to-End, Keamanan & Kesiapan Deploy Render

- [x] Audit responsivitas & kontras seluruh halaman di viewport smartphone (`360px`–`390px`), tablet (`768px`), dan desktop (`1280px+`) pada Light & Dark mode
- [x] Uji alur penuh end-to-end: Onboarding → Profil & Karya → Cari & Favorit → Brief 3 Langkah → Penawaran & WebSocket Chat (+ R2 file) → DOKU Checkout Sandbox (via tunnel/staging) → Pengiriman Versi & Revisi → Approval & Escrow Release → Ulasan
- [x] Audit keamanan & isolasi bundle: cek aset client `.output/public/assets/` bebas env/db server, validasi akses R2 presigned URL, signature webhook, dan proteksi role pada seluruh server functions
- [x] Jalankan seluruh quality gates (`bun run lint`, `bun test`, `bun x tsc --noEmit`, `bun run build`, `bun run db:generate`) dan pastikan konfigurasi `render.yaml` (`NITRO_PRESET=render-com`) siap deploy
