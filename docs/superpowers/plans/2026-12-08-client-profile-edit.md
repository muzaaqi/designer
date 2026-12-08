# Edit Profile Client (`/profile`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Menambahkan fitur edit profil Client (ubah nama lengkap, unggah foto profil WebP langsung ke Cloudflare R2, atau hapus foto profil) pada halaman `/profile` beserta kontrak schema, service layer, dan server function-nya.

**Architecture:** Menggunakan alur upload R2 presigned PUT URL bertipe publik baru (`purpose: 'avatar'`) yang mengompres gambar di browser ke WebP (`512px`, `quality: 0.85`), menyimpannya ke prefix `avatars/{userId}/...`, lalu memperbarui kolom `name`, `image`, dan `updated_at` pada tabel `user` melalui `updateClientProfileFn`. Setelah simpan berhasil, client memperbarui state lokal, memanggil `refetchSession()` dari `authClient.useSession()`, dan `router.invalidate()` agar navbar dan profil langsung sinkron.

**Tech Stack:** TanStack Start (`createServerFn`), TanStack Form / React 19, Better Auth (`user` table + `authClient.useSession`), Drizzle ORM (`PostgreSQL` / Neon), Cloudflare R2 (`@aws-sdk/s3-request-presigner`), Zod v4, shadcn Base UI (`@base-ui/react`), Tailwind CSS v4, Bun Test.

**Spec:** User prompt request (`Edit Profile Client (/profile)` — tambah server function & form edit nama serta upload foto profil WebP ke R2 di `ClientProfileView`) & [AGENTS.md](../../../AGENTS.md).

## Global Constraints

- Base UI primitives (`@base-ui/react`) ONLY — NEVER use `asChild`; always use `render` prop (`AGENTS.md` Rule 1).
- Client components NEVER import `db` or server env/services directly; all server mutations run via `createServerFn` with pure `*Logic` functions separated for unit tests (`AGENTS.md` Rule 2).
- Profile/avatar images MUST be browser-compressed to WebP before direct `PUT` to R2 presigned URL and require `R2_PUBLIC_URL` (`AGENTS.md` Rule 7).
- Zero emojis everywhere; use Lucide React icons exclusively (`AGENTS.md` Rule 9).
- All edits must pass `bun run lint` (`@shadcn/lint` rules: `no-restyle`, `no-raw-colors`, `no-arbitrary-values`, `no-inline-styles`, `no-unknown-classes`, `require-static-classes`), `bun x tsc --noEmit`, `bun test`, and `bun run build`.
- Clean git commits `type(scope): description` with zero AI attribution (`AGENTS.md` Rule 10), and keep commits local unless push is requested.

## Review Focus

- Whitespace-only or `< 2`-character `name` submitted to client profile update must fail validation cleanly with an Indonesian message without touching the database.
- Non-client caller (`designer` or un-onboarded `null` role) invoking `updateClientProfileLogic` / `updateClientProfileFn` must receive `403 FORBIDDEN`.
- Requesting `'avatar'` R2 upload when `R2_PUBLIC_URL` is missing/invalid or when uploading a non-image file (`application/pdf`) must fail cleanly (`503 R2_NOT_CONFIGURED` / `400 BAD_REQUEST`) without saving a broken avatar URL.
- Malformed or non-HTTP(S) avatar URLs (`javascript:`, `data:`) passed to `clientProfileUpdateInputSchema` must be rejected, while existing `https://` Google OAuth avatars and explicit `null` (photo removal) remain valid.
- Editing only the name when the user already has a Google avatar must preserve `user.image`, clicking remove-photo sets `image: null`, and canceling or replacing an uploaded/selected image before saving must not leave broken state or error banners behind.

---

### Task 1: Avatar R2 Upload Purpose & Browser WebP Helper

**Files:**
- Modify: `src/lib/schema/media.ts:4-14,193-221`
- Modify: `src/server/services/media.ts:112-132`
- Create: `src/lib/media/avatar-upload.ts`
- Test: `tests/media.test.ts`

**Interfaces:**
- Consumes: `compressImageToWebp` and `uploadFileToPresignedPutUrl` from `@/lib/media/image-compress`; `requestUploadUrlFn` from `@/server/functions/media`; `MEDIA_ALLOWED_IMAGE_MIMES` and `MAX_IMAGE_UPLOAD_BYTES` from `@/lib/schema/media`.
- Produces:
  - `'avatar'` member in `MEDIA_UPLOAD_PURPOSES` (`src/lib/schema/media.ts`) mapped to `avatars/${safeUserId}/${uuid}-${slug}.${ext}` with `requirePublicUrl = true` (`src/server/services/media.ts`).
  - `uploadProfileAvatar(params: { file: File; deps?: AvatarUploadDeps }): Promise<{ publicUrl: string; objectKey: string; mimeType: string; sizeBytes: number }>` (`src/lib/media/avatar-upload.ts`).

- [ ] **Step 1: Write the failing tests for `'avatar'` upload purpose and `uploadProfileAvatar`**

Add tests in `tests/media.test.ts` covering:
1. `buildScopedR2ObjectKey({ purpose: 'avatar', userId: 'usr-1', fileName: 'Foto Saya.PNG', mimeType: 'image/webp', uuid: 'u-1' })` returns `'avatars/usr-1/u-1-foto-saya.webp'`.
2. `requestUploadUrlLogic` allows both `'client'` and `'designer'` for `purpose: 'avatar'`, rejects `application/pdf` with `BAD_REQUEST`, and throws `R2_NOT_CONFIGURED` (`503`) when `isConfigured(true)` returns `false` (`R2_PUBLIC_URL` missing).
3. `uploadProfileAvatar` rejects non-image MIME (`application/pdf`), rejects compressed blob `> MAX_IMAGE_UPLOAD_BYTES`, invokes `compressToWebp`, `requestUploadUrl({ purpose: 'avatar', ... })`, and `putBlobToR2`, and rejects if `publicUrl` is omitted in the signed response.

- [ ] **Step 2: Run targeted tests to verify they fail**

Run: `bun test tests/media.test.ts`
Expected: FAIL (`'avatar'` not in `mediaUploadPurposeSchema`, `uploadProfileAvatar` module not found).

- [ ] **Step 3: Add `'avatar'` purpose to `src/lib/schema/media.ts` and `src/server/services/media.ts`, and implement `src/lib/media/avatar-upload.ts`**

1. In `src/lib/schema/media.ts`:
   - Add `'avatar'` to `MEDIA_UPLOAD_PURPOSES`.
   - In `buildScopedR2ObjectKey`, add `if (params.purpose === 'avatar') { return \`avatars/\${safeUserId}/\${leaf}\` }`.
2. In `src/server/services/media.ts`:
   - Update `const requirePublicUrl = data.purpose === 'portfolio' || data.purpose === 'avatar'` inside `requestUploadUrlLogic` so public R2 URLs are required and returned for `'avatar'`.
3. Create `src/lib/media/avatar-upload.ts`:
   - Export `AvatarUploadDeps`, `UploadedAvatarResult` (`{ publicUrl: string; objectKey: string; mimeType: string; sizeBytes: number }`), and `uploadProfileAvatar({ file, deps })` validating image MIME against `MEDIA_ALLOWED_IMAGE_MIMES`, compressing to WebP (`maxDimension: 512, quality: 0.85`), verifying compressed size `> 0 && <= MAX_IMAGE_UPLOAD_BYTES`, requesting `purpose: 'avatar'` presigned URL via `requestUploadUrlFn`, uploading via `uploadFileToPresignedPutUrl`, and throwing an Indonesian error if `signed.publicUrl` is missing.

- [ ] **Step 4: Run `tests/media.test.ts` and typecheck to verify they pass**

Run: `bun test tests/media.test.ts && bun x tsc --noEmit`
Expected: PASS (`0 fail`), TypeScript exits `0`.

- [ ] **Step 5: Commit Task 1**

```bash
git add src/lib/schema/media.ts src/server/services/media.ts src/lib/media/avatar-upload.ts tests/media.test.ts
git commit -m "feat(media): add R2 avatar upload purpose and WebP upload helper"
```

---

### Task 2: Client Profile Update Schema, Pure Service Logic & Server Function

**Files:**
- Modify: `src/lib/schema/profile.ts:286-293`
- Modify: `src/server/services/profile.ts:1-20,305-380`
- Modify: `src/server/functions/profile.ts:1-50`
- Test: `tests/profile.test.ts`

**Interfaces:**
- Consumes: `SessionUser`, `sessionUserSchema` (`@/lib/schema/auth`); `user` table (`@/server/db/schema/index.ts`); `requireAuthenticatedUser` (`@/server/services/auth-guard.ts`).
- Produces:
  - `clientProfileUpdateInputSchema`, `ClientProfileUpdateInput`, `ClientProfileUpdateRawInput`, `normalizeClientProfileInput(raw: ClientProfileUpdateRawInput): ClientProfileUpdateInput` (`src/lib/schema/profile.ts`).
  - `UpdateClientProfileDependencies`, `updateClientProfileLogic(sessionUser: SessionUser, rawInput: unknown, deps: UpdateClientProfileDependencies): Promise<SessionUser>`, `updateClientProfile(headers: Headers, input: ClientProfileUpdateInput): Promise<SessionUser>` (`src/server/services/profile.ts`).
  - `updateClientProfileFn` (`createServerFn({ method: 'POST' })` in `src/server/functions/profile.ts`).

- [ ] **Step 1: Write the failing tests for client profile validation and update logic**

Add tests in `tests/profile.test.ts` covering:
1. `normalizeClientProfileInput` trims `name`, maps blank `image` strings (`''` / `'   '`) to `null`, preserves valid `https://` URLs (including Google OAuth avatars and R2 public URLs), rejects whitespace-only or `< 2`-char `name`, rejects `> 80`-char `name`, and rejects unsafe URL protocols (`javascript:alert(1)`, `data:image/png;base64,...`).
2. `updateClientProfileLogic` rejects `designer` and `null` roles with `ProfileError('FORBIDDEN', ..., 403)` without calling `saveClientIdentity`.
3. `updateClientProfileLogic` persists trimmed `name` + `image` (both updated URL and explicit `null` photo removal) via `deps.saveClientIdentity(userId, normalized, now)` and returns validated `SessionUser` with `role: 'client'`.

- [ ] **Step 2: Run targeted tests to verify they fail**

Run: `bun test tests/profile.test.ts`
Expected: FAIL (`normalizeClientProfileInput` and `updateClientProfileLogic` not exported).

- [ ] **Step 3: Implement schemas in `src/lib/schema/profile.ts`, service logic in `src/server/services/profile.ts`, and `updateClientProfileFn` in `src/server/functions/profile.ts`**

1. In `src/lib/schema/profile.ts`:
   - Define `clientProfileUpdateInputSchema = z.object({ name: z.string().trim().min(2, 'Nama lengkap minimal 2 karakter.').max(80, 'Nama lengkap maksimal 80 karakter.'), image: z.url({ protocol: /^https?$/ }, 'Tautan foto profil harus berupa URL HTTP atau HTTPS yang valid.').max(500, 'Tautan foto profil terlalu panjang.').nullable() })`.
   - Export `ClientProfileUpdateInput`, `ClientProfileUpdateRawInput`, and `normalizeClientProfileInput(raw: ClientProfileUpdateRawInput): ClientProfileUpdateInput`.
2. In `src/server/services/profile.ts`:
   - Import `user` from `@/server/db/schema/index.ts` and `sessionUserSchema` from `@/lib/schema/auth.ts`.
   - Implement `updateClientProfileLogic(sessionUser, rawInput, deps)` enforcing `sessionUser.role === 'client'` (else `ProfileError('FORBIDDEN', 'Hanya akun client yang dapat mengubah profil client.', 403)`), validating via `clientProfileUpdateInputSchema`, calling `deps.saveClientIdentity(sessionUser.id, parsed.data, now)`, throwing `NOT_FOUND` if missing, and returning `sessionUserSchema.parse(...)`.
   - Implement `updateClientProfile(headers, input)` updating `user` (`name`, `image`, `updatedAt: now`) with `.returning({ id: user.id, name: user.name, email: user.email, image: user.image, role: user.role })`.
3. In `src/server/functions/profile.ts`:
   - Export `updateClientProfileFn = createServerFn({ method: 'POST' }).validator((data: unknown) => clientProfileUpdateInputSchema.parse(data)).handler(...)` delegating cleanly to `updateClientProfile(getRequestHeaders(), data)` and `rethrowProfileDomainError(err)`.

- [ ] **Step 4: Run `tests/profile.test.ts` and typecheck to verify they pass**

Run: `bun test tests/profile.test.ts && bun x tsc --noEmit`
Expected: PASS (`0 fail`), TypeScript exits `0`.

- [ ] **Step 5: Commit Task 2**

```bash
git add src/lib/schema/profile.ts src/server/services/profile.ts src/server/functions/profile.ts tests/profile.test.ts
git commit -m "feat(profile): add client profile update schema, service logic, and server function"
```

---

### Task 3: Edit Profile Form & R2 Avatar Upload UI in `ClientProfileView`

**Files:**
- Modify: `src/components/profile/client-profile-view.tsx:1-133`
- Test: `tests/profile.test.ts`

**Interfaces:**
- Consumes: `MyClientProfileData`, `normalizeClientProfileInput` (`@/lib/schema/profile`); `SessionUser` (`@/lib/schema/auth`); `MEDIA_ALLOWED_IMAGE_MIMES` (`@/lib/schema/media`); `uploadProfileAvatar` (`@/lib/media/avatar-upload`); `updateClientProfileFn` (`@/server/functions/profile`); `authClient` (`#/lib/auth-client`).
- Produces: Enhanced `ClientProfileView` supporting inline edit mode (`Ubah Profil` / form edit nama + unggah/hapus foto WebP R2 + `Simpan Perubahan` + `Batal`), updating local state and syncing `authClient.useSession().refetch()` + `router.invalidate()`. Optional test-friendly prop `onUploadAvatar?: (file: File) => Promise<string>` and `onSaveProfile?: (input: ClientProfileUpdateInput) => Promise<SessionUser>` (matching `PortfolioWorkDialog`'s DI pattern) if needed for isolated unit testing.

- [ ] **Step 1: Write the failing tests for `ClientProfileView` edit profile UI & client bundle isolation**

Add tests in `tests/profile.test.ts` verifying:
1. SSR rendering of `ClientProfileView` displays current client identity (`name`, `email`, `Client` badge) plus edit trigger (`Ubah Profil`) and zero emojis inside `src/components/profile/client-profile-view.tsx`.
2. `ClientProfileView` source uses `updateClientProfileFn`, `uploadProfileAvatar`, `normalizeClientProfileInput`, and `refetch`, uses `AppShell` (`maxWidth="focused"`), and never imports `@/server/db` or `@/server/services` directly.

- [ ] **Step 2: Run targeted tests to verify they fail**

Run: `bun test tests/profile.test.ts`
Expected: FAIL (`Ubah Profil` button / edit form not yet rendered in `ClientProfileView`).

- [ ] **Step 3: Implement edit profile form & R2 avatar upload in `src/components/profile/client-profile-view.tsx`**

1. Keep `clientUser` (`useState(data.user)`), `isEditing` (`useState(false)`), `nameInput`, `avatarUrl` (`string | null`), `isUploadingAvatar`, `isSaving`, `saveMessage`, and `errorMessage`.
2. In view mode inside the identity `Card`, show the existing `Avatar` + name + `Client` badge + email, plus an outline button `Ubah Profil` (with Lucide `PencilIcon`) that opens the edit form cleanly.
3. In edit mode inside the identity `Card`:
   - Preview `Avatar` reflecting `avatarUrl`, with a hidden `<input type="file" accept="image/webp,image/jpeg,image/png,image/avif">` and buttons:
     - `Ganti Foto` / `Unggah Foto` (`ImagePlusIcon` / `LoaderCircleIcon` when uploading via `uploadProfileAvatar`)
     - `Hapus Foto` (`Trash2Icon`, sets `avatarUrl` to `null` when `avatarUrl !== null`)
   - `Label` + `Input` for `Nama Lengkap` (`minLength={2}`, `maxLength={80}`)
   - Inline `Alert variant="destructive"` for upload/validation/save errors and `Alert` / status feedback on save success
   - `Batal` button (restores `nameInput` & `avatarUrl` to `clientUser` values, clears error, closes edit mode) and `Simpan Perubahan` submit button (normalizes via `normalizeClientProfileInput`, calls `updateClientProfileFn`, updates `clientUser`, awaits `refetchSession()` and `router.invalidate()`, closes edit mode with success message).
4. Strictly follow Base UI (`render` prop only, zero `asChild`), Lucide icons, and `@shadcn/lint` static utility classes.

- [ ] **Step 4: Run full quality gates (lint, typecheck, all unit tests, and production build)**

Run: `bun run lint && bun x tsc --noEmit && bun test && NITRO_PRESET=render-com bun run build`
Expected:
- `eslint` exits `0`
- `tsc --noEmit` exits `0`
- `bun test` reports all suites passing (`0 fail`)
- `NITRO_PRESET=render-com bun run build` exits `0`

- [ ] **Step 5: Commit Task 3**

```bash
git add src/components/profile/client-profile-view.tsx tests/profile.test.ts
git commit -m "feat(profile): add edit name and R2 WebP avatar upload in ClientProfileView"
```

---

## Self-Review Checklist

- [x] Every requirement from the request (`Edit Profile Client`, server function, edit nama, upload foto WebP ke R2 di `ClientProfileView`) maps to Tasks 1–3.
- [x] Every failure mode in `Review Focus` has explicit test coverage across `tests/media.test.ts` and `tests/profile.test.ts`.
- [x] Interfaces match across Tasks 1 → 2 → 3 (`'avatar'` purpose, `uploadProfileAvatar`, `clientProfileUpdateInputSchema`, `normalizeClientProfileInput`, `updateClientProfileFn`).
- [x] No placeholders (`TBD`, "appropriate validation") and no full implementation transcripts inside steps.
