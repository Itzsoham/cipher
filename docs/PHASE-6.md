# Phase 6: Encrypted Full-Vault Backup, Export & Disaster Recovery

## Context & Purpose

Phase 5 delivered zero-knowledge file attachments and direct Cloudflare R2 object storage. However, **the vault currently has no disaster recovery or backup path**:
- Neon holds vault configs and encrypted entry metadata.
- Cloudflare R2 holds encrypted file blobs.
- Both systems are separate, and neither has an export/restore mechanism.
- If a database instance is corrupted, or if a user migrates to a fresh deployment, point-in-time database snapshots cannot guarantee synchronization with R2, and cannot restore without the original database state.

**Phase 6 implements complete, portable, zero-knowledge full-vault export and disaster recovery.**

> [!IMPORTANT]
> **Scope Boundary:** Phase 6 is strictly scoped to **Encrypted Backup, Export, and Restore**. Vault Key rotation and chunked multi-part streaming for files > 25 MB are post-v1 roadmap items and are explicitly deferred until needed.

---

## 1. The Core Cryptographic Problem: AAD Portability

In Cipher's architecture, every ciphertext in Neon and every blob in Cloudflare R2 is bound with Authenticated Additional Data (AAD):
- **Entry AAD:** `["cipher-entry", cryptoVersion, entryId, userId, type, vaultKeyVersion]`
- **File Blob AAD:** `["cipher-file-blob", cryptoVersion, entryId, userId, r2Key, vaultKeyVersion]`

### Why Raw Database / Storage Snapshots Cannot Restore
If raw database rows and raw R2 blobs were copied to a fresh database or a new account with a different `userId` (or if entry IDs were re-assigned):
- The AES-256-GCM authentication tag verification will fail immediately.
- The ciphertext would be permanently unreadable because `userId`, `entryId`, and `r2Key` are immutable byte inputs to the MAC.

### The Architectural Solution: In-Browser Re-Encryption Under a Dedicated Export Key
1. **Export:** Performed client-side while the source vault is unlocked (when the source Vault Key `vk` is in memory).
   - The user must re-authenticate with their Master Password before initiating export.
   - Each entry and file blob is decrypted in the browser using the source `vk` and verified against its source AAD.
   - If any entry or blob fails decryption or download, the export aborts immediately (never silently skipping items).
   - The user provides a **Dedicated Export Passphrase** (distinct from their Master Password, enforced $\ge 16$ characters, zxcvbn $\ge 3$).
   - An **Export Key** (`exportKek`) is derived using hardened Argon2id ($m=256\text{ MiB}, t=4, p=1$).
   - All entries and file blobs are re-encrypted under `exportKek` using **Portable Export AAD** that contains **NO `userId`** and **NO storage keys**.
   - The package is bundled into a uncompressed `.cipher` ZIP archive.
2. **Import / Disaster Recovery:** The **only** disaster recovery path.
   - Performed client-side while unlocked inside the target vault (where the target user's `vk` and target `userId` are in memory).
   - Employs a **Two-Phase Transactional Import** (Verification Phase $\to$ Execution Phase) to ensure no half-restored state is ever created.
   - In Phase 1, verifies all KDF parameters, manifest Zod schema, URL schemes, file limits, archive integrity, and every blob MAC tag with **zero database or R2 writes**.
   - In Phase 2, uploads blobs via batched presigns and commits entries via atomic batched transactions.

---

## 2. Cryptographic Specification

### A. Export Key Derivation (Hardened Argon2id for Cold Storage)
Unlike interactive vault unlocking which happens frequently during daily usage, backups are stored in cold storage (USB drives, external hard drives, third-party cloud storage) where the primary threat is **offline dictionary and brute-force attacks**. Therefore, the Export KDF parameters are substantially heavier:

$$\text{exportKek} = \text{Argon2id}(\text{passphrase}, \text{salt}_{\text{export}}, m=262144, t=4, p=1, \text{keyLength}=32)$$

- **Salt:** 16 cryptographically random bytes (`crypto.getRandomValues`).
- **Memory ($m$):** 256 MiB ($262,144\text{ KiB}$).
- **Passes ($t$):** 4 iterations.
- **Parallelism ($p$):** 1 lane.
- **Output Key Length:** 32 bytes (256-bit AES-GCM key).

### B. Strict KDF Bounds Enforcement
To prevent a malicious or hostile `.cipher` file from causing Denial of Service (e.g. requesting 16 GiB of RAM to crash the browser) or using dangerously weak parameters, the import engine verifies the header's KDF parameters before executing Argon2id:

- **Memory Floor:** $64\text{ MiB}$ ($65,536\text{ KiB}$)
- **Memory Ceiling:** $256\text{ MiB}$ ($262,144\text{ KiB}$)
- **Iterations Floor:** $3$
- **Iterations Ceiling:** $10$
- **Parallelism Floor:** $1$
- **Parallelism Ceiling:** $4$

Any archive specifying parameters outside these ranges is rejected immediately with an explicit error.

### C. Portable Export AAD Schemes
Export ciphertexts never bind `userId`, `r2Key`, or account-specific identifiers:

1. **Export Manifest AAD:**
   $$\text{AAD}_{\text{manifest}} = \text{utf8}(\text{JSON}([\text{"cipher-export-manifest"}, \text{exportFormatVersion}]))$$
   *Example:* `["cipher-export-manifest", 1]`

2. **Export File Blob AAD:**
   $$\text{AAD}_{\text{blob}} = \text{utf8}(\text{JSON}([\text{"cipher-export-blob"}, \text{exportFormatVersion}, \text{blobExportId}]))$$
   *Example:* `["cipher-export-blob", 1, "blob_0001"]`

### D. IV Placement & Encrypted Container Layout
Every encryption operation uses a fresh, random 12-byte IV (`AES_GCM_IV_BYTES = 12`).
- **Manifest:** `manifest.json.enc` contains `[12-byte IV || ciphertext || 16-byte AES-GCM tag]`.
- **Blobs:** Each `blobs/blob_XXXX.enc` contains `[12-byte IV || ciphertext || 16-byte AES-GCM tag]`.
This guarantees that every file in the archive is self-contained with no external IV lookup tables required.

---

## 3. Container Format & Honest Memory Management

### A. Archive Layout (`.cipher` ZIP Container)
The `.cipher` file is a standard ZIP container stored **uncompressed** (`compression: 0` / store mode):
- **Why Store Mode:** AES-256-GCM ciphertext has maximum cryptographic entropy and is mathematically incompressible. Applying DEFLATE wastes CPU cycles and memory without saving a single byte.

```
cipher-backup-20261011.cipher (ZIP container, uncompressed)
├── cipher-header.json       (Plaintext JSON header: format, version, KDF params)
├── manifest.json.enc        (Encrypted manifest: 12-byte IV + AES-GCM ciphertext + tag)
└── blobs/
    ├── blob_0001.enc        (Encrypted blob: 12-byte IV + AES-GCM ciphertext + tag)
    ├── blob_0002.enc
    └── ...
```

#### 1. `cipher-header.json` (Plaintext Header)
```json
{
  "format": "cipher-vault-export",
  "version": 1,
  "createdAt": "2026-10-11T16:00:00.000Z",
  "kdf": {
    "algorithm": "argon2id",
    "salt": "a1b2c3d4e5f60718293a4b5c6d7e8f90",
    "memoryKiB": 262144,
    "iterations": 4,
    "parallelism": 1
  }
}
```

#### 2. `manifest.json.enc` (Encrypted Manifest)
Plaintext structure before encryption under `exportKek` with $\text{AAD}_{\text{manifest}}$:
```json
{
  "exportVersion": 1,
  "createdAt": "2026-10-11T16:00:00.000Z",
  "entries": [
    {
      "exportId": "entry_0001",
      "type": "password",
      "data": {
        "title": "GitHub",
        "username": "alice",
        "password": "super-secret-password",
        "url": "https://github.com",
        "notes": "Work account",
        "customFields": []
      },
      "createdAt": "2026-09-01T10:00:00.000Z",
      "updatedAt": "2026-09-15T12:00:00.000Z"
    },
    {
      "exportId": "entry_0002",
      "type": "file",
      "data": {
        "fileName": "tax_2025.pdf",
        "mimeType": "application/pdf",
        "fileSize": 1048576
      },
      "blobExportId": "blob_0001",
      "createdAt": "2026-09-10T08:00:00.000Z",
      "updatedAt": "2026-09-10T08:00:00.000Z"
    }
  ]
}
```

#### 3. `blobs/blob_XXXX.enc`
- Filename pattern strictly enforced: `^blobs/blob_\d{4,}\.enc$`
- Binary content: `[12-byte IV || ciphertext || 16-byte AES-GCM tag]`
- Encrypted under `exportKek` with $\text{AAD}_{\text{blob}}$ where `blobExportId = "blob_0001"`.

### B. Memory Realities & Streaming Architecture (250 MiB Vaults)
A user's vault can contain up to 5,000 entries and up to 250 MiB of total file attachments.

#### Operational Memory vs Archive Assembly
1. **Operational Heap Budget ($\le 25\text{ MB}$):**
   - Files are processed **strictly sequentially**:
     $$\text{Download single blob from R2} \longrightarrow \text{Decrypt with VK} \longrightarrow \text{Re-encrypt with exportKek} \longrightarrow \text{Write to ZIP entry}$$
   - The memory buffer for each file is discarded before processing the next file. At no point are multiple 25 MB blobs held in JavaScript heap simultaneously.
2. **Archive Assembly Realities:**
   - **Modern Desktop (Chrome / Edge):** If the browser supports the **File System Access API** (`window.showSaveFilePicker`), the ZIP stream is piped directly to the file system handle on disk with zero memory buffering of the full archive.
   - **Fallback (Safari / Firefox / Mobile):** When the File System Access API is unavailable, the browser must assemble the uncompressed ZIP into a final in-memory `Blob` before triggering download (`URL.createObjectURL`).
   - For a maximum 250 MiB vault, this will require ~250 MiB of transient browser memory during archive creation. Because store mode (no compression) is used, memory expansion is 1:1 without CPU spike or compression buffering.
   - The UI includes an explicit memory notice on mobile devices advising users of device memory requirements.

---

## 4. Import-Side Validation & Security Hardening

Importing a `.cipher` file accepts an untrusted binary archive. To prevent malicious backups from compromising the vault or app, rigorous validation is enforced before any data is processed:

### A. Manifest Size Guard & Pre-Parse Cap
- The unencrypted `manifest.json.enc` ciphertext size is capped at $15\text{ MB}$.
- If the decrypted manifest JSON exceeds $15\text{ MB}$, parsing is aborted immediately to prevent JSON bomb / CPU exhaustion attacks.

### B. Strict Zod Schema Validation
The manifest payload is validated against a strict Zod schema:
- **Allowed Types:** `password`, `secure_note`, `file`.
- **URL Scheme Validation:** Every URL in `password` entries must strictly match `^https?://`. Any entry containing `javascript:`, `data:`, `file:`, or other dangerous schemes is **rejected immediately** (preventing stored XSS).
- **Size Enforcements:**
  - Decrypted entry JSON payload $\le 64\text{ KiB}$.
  - Single file blob size $\le 25\text{ MB}$.
  - Total entries count in manifest $\le 5,000$.
- **Filename Sanitization:** Filenames in file entries are stripped of path separators and control characters.

### C. Archive Integrity & Filename Regex
- Every file inside the ZIP must match either `cipher-header.json`, `manifest.json.enc`, or `^blobs/blob_\d{4,}\.enc$`.
- Any entry containing directory traversal characters (`..`, `/`, `\`) outside `blobs/` is rejected.
- **Reference Integrity:** Every `blobExportId` referenced in the manifest must exist in the ZIP. Any orphaned or missing blob results in immediate verification failure.

---

## 5. Two-Phase Transactional Import & Upfront Quotas

To eliminate the risk of leaving a vault in a corrupted or half-restored state (e.g. failing on file 40 of 80 with the first 39 files and entries already written), import is strictly divided into two phases:

### Phase 1: Verification Pass (Zero Database / Zero R2 Writes)
1. Read `cipher-header.json`, validate KDF bounds.
2. Derive `exportKek` using Argon2id.
3. Decrypt `manifest.json.enc`, verify AES-GCM MAC tag against $\text{AAD}_{\text{manifest}}$.
4. Validate decrypted manifest against Zod schema (URL schemes, sizes, counts).
5. Verify archive structure (all blobs present, no invalid filenames).
6. **Decrypt and check MAC tags for EVERY blob in the ZIP:**
   - Sequentially read each blob, verify 12-byte IV + 16-byte tag against $\text{AAD}_{\text{blob}}$.
   - Immediately discard decrypted bytes.
7. **Upfront Server Quota Verification:**
   - Client queries the server for the user's current vault usage:
     - `existingEntryCount`
     - `existingStorageBytes`
     - `existingCiphertextBytes`
   - Client verifies that after import:
     - $\text{existingEntryCount} + \text{importEntryCount} \le 5,000$
     - $\text{existingStorageBytes} + \text{importStorageBytes} \le 250\text{ MiB}$
     - $\text{existingCiphertextBytes} + \text{importCiphertextBytes} \le 20\text{ MiB}$
   - If any quota would be exceeded, the entire import is aborted before writing a single byte.

> [!TIP]
> **Standalone "Verify Backup" Mode:**
> The UI provides a standalone **"Verify Backup"** button that executes Phase 1 only. Users can test and audit their `.cipher` backup files at any time with complete confidence that nothing in their live vault is touched.

### Phase 2: Execution Pass (Upload Blobs $\to$ Commit Entries)
Only after Phase 1 succeeds 100%:
1. **Upload File Blobs:**
   - Request presigned PUT URLs using the new batch presign endpoint (`POST /api/vault/files/batch-presign`).
   - For each file: decrypt from ZIP with `exportKek`, generate fresh UUID for `entryId`, generate fresh R2 key (`u/<userId>/<uuid>`), encrypt under user's Vault Key with target AAD, and upload via presigned PUT.
2. **Batch Commit Entries:**
   - For each entry: re-encrypt payload under user's Vault Key with target AAD.
   - Preserves original `createdAt` and `updatedAt` inside the encrypted JSON data, while the database records its own row-level timestamps.
   - Send entries in batches of ~100 to `POST /api/vault/entries/batch-import`.
   - Server validates quotas and commits entries within an atomic Prisma transaction.
3. **Completion:**
   - Show success toast and trigger React Query cache invalidation to reload the vault.

---

## 6. High-Performance Batch Endpoints & Dedicated Rate Limits

Standard single-entry mutations are rate-limited to 60/min, and single presigns are limited to 10/min. Restoring 5,000 entries and dozens of files would take hours and hit rate limit walls. Phase 6 introduces dedicated batch endpoints:

### A. Batch Entry Import Endpoint
- **Route:** `POST /api/vault/entries/batch-import`
- **Payload:**
  ```ts
  {
    entries: Array<{
      id: string // Client UUID
      type: "password" | "secure_note" | "file"
      encryptedData: string // Base64
      iv: string // 12 bytes Base64
      entryVersion: number // 1
      r2Key?: string // For file entries
      blobSize?: number // For file entries
    }>
  }
  ```
- **Batch Size:** Up to 100 entries per request.
- **Server Execution:**
  - Validates total user quota in a single query.
  - Verifies R2 keys belong to `u/<userId>/` prefix.
  - Inserts all 100 entries inside an atomic `prisma.$transaction`.
- **Dedicated Rate Limit:** 10 requests / 5 minutes per user (allowing 1,000 entries restored per 5 minutes).

### B. Batch Presign Endpoint
- **Route:** `POST /api/vault/files/batch-presign`
- **Payload:**
  ```ts
  {
    action: "upload" | "download",
    files: Array<{
      r2Key: string
      fileSize?: number // required for upload
    }>
  }
  ```
- **Batch Size:** Up to 50 files per request.
- **Server Execution:**
  - Validates user ownership (`u/<userId>/` prefix) for all keys.
  - For uploads, checks remaining storage quota ($\le 250\text{ MiB}$).
  - Returns array of presigned S3 URLs (5-minute expiry).
- **Dedicated Rate Limit:** 10 requests / 5 minutes per user.

---

## 7. Total-Loss Disaster Recovery Runbook

This runbook defines the exact operational procedure for completely recovering a Cipher vault from a `.cipher` backup file after total database or server infrastructure loss:

1. **Infrastructure Provisioning:**
   - Deploy clean Cipher web application to Vercel (or local instance).
   - Point to fresh Neon PostgreSQL database (with `prisma migrate deploy` applied).
   - Point to fresh Cloudflare R2 bucket with configured CORS and credentials.
2. **Account Initialization:**
   - Navigate to `/sign-up`, create user account matching the allowed email.
   - Verify email address (or dev verification link).
   - Sign in to the account.
3. **Vault Initialization:**
   - Set up Master Password and generate a fresh Vault Key.
   - Save the new Recovery Key in a secure location.
   - Vault is now in an empty, unlocked state.
4. **Backup Restoration:**
   - Navigate to **Settings** $\to$ **Backup & Disaster Recovery**.
   - Click **Import Backup**, choose the `.cipher` file.
   - Enter the dedicated Export Passphrase used when creating the backup.
   - Click **Verify Backup** (Phase 1 runs: validates manifest, MAC tags, schemas, quotas).
   - Click **Confirm Restore** (Phase 2 runs: uploads all blobs, batch-commits all entries).
5. **Validation:**
   - Confirm all entries decrypt and appear in the vault list.
   - Download an attached file and verify file integrity.
   - Lock and unlock the vault to verify state persistence.

---

## 8. Security Documentation Update (`SECURITY.md`)

The following disclosures will be added to `SECURITY.md`:

```markdown
## Backup & Archive Metadata Leakage (Phase 6)

When exporting your vault to a `.cipher` archive:
- **Encrypted Content:** All entry data (passwords, notes, filenames) and attached file contents are encrypted with AES-256-GCM under a dedicated key derived from your export passphrase via hardened Argon2id (256 MiB memory, 4 iterations).
- **Metadata Disclosures:** Like all standard ZIP archives, the outer container is unencrypted. An attacker possessing the `.cipher` file can observe:
  1. The exact count of attached file blobs.
  2. The exact encrypted byte size of each attached file blob.
  3. The approximate total entry count (derived from the encrypted manifest file size).
  4. The creation timestamp of the archive.
- **Mitigation:** The contents, filenames, credentials, and notes remain 100% confidential. Store `.cipher` files in secure locations and choose a high-entropy export passphrase (minimum 16 characters).
```

---

## 9. Comprehensive Acceptance Criteria & Test Scenarios

### Milestone 4: Phase 6 Feature Acceptance Tests (`e2e/vault-backup.spec.ts`)

1. **Cross-Identity Disaster Recovery (The "Hard Case"):**
   - User A registers, unlocks vault, creates a password entry and attaches a 2 MB text/image file.
   - User A re-authenticates with master password and exports vault with passphrase `ExportHorseBattery99!`.
   - Downloaded `.cipher` archive is saved to test temp directory.
   - User B registers on a fresh/different account.
   - User B imports `.cipher` using `ExportHorseBattery99!`.
   - User B verifies the password entry decrypts with exact title, username, and password.
   - User B downloads the attached file; asserts byte-for-byte identity with the original file.
2. **Wrong Export Passphrase Rejection:**
   - Attempting to import or verify `.cipher` with an incorrect passphrase fails in Phase 1 at Argon2id/AES-GCM unwrap.
   - Zero requests are sent to R2 or Neon.
3. **Tampered Archive Rejection:**
   - 1 bit flipped in `manifest.json.enc`: Phase 1 fails MAC tag check. Zero writes.
   - 1 bit flipped in a file blob: Phase 1 fails MAC tag check for that blob. Zero writes.
4. **Missing or Extra Blob Rejection:**
   - Deleting a referenced blob from the ZIP: Phase 1 detects missing blob and fails before writes.
   - Injecting an unreferenced or maliciously named file: Phase 1 rejects archive structure.
5. **Malicious URL Stored XSS Rejection:**
   - Manifest containing `url: "javascript:alert(1)"` fails Zod schema validation in Phase 1.
6. **Out-of-Bounds KDF Parameters Rejection:**
   - Header specifying `memoryKiB: 1048576` (1 GiB) or `memoryKiB: 16384` (16 MiB) is rejected before KDF runs.
7. **Upfront Quota Overflow Rejection:**
   - Attempting to import an archive whose entries would push the user beyond 5,000 entries, 250 MiB storage, or 20 MiB ciphertext aborts in Phase 1 with zero writes.
8. **Standalone "Verify Backup" Mode:**
   - UI "Verify Backup" button displays audit summary for valid archive and reports specific errors for tampered archive, with zero network writes.
9. **Zero Plaintext / Zero Identity Leakage Audit:**
   - Binary inspection of the `.cipher` file confirms 0 instances of user email, `userId`, master password, or entry plaintext strings.

---

### Milestone 5: Dedicated Backfill & Mutation Tests for Phases 4 & 5

To eliminate test gaps identified in prior reviews, Milestone 5 provides dedicated, isolated E2E tests:

1. **Isolated Stale CAS 409 Rejection:**
   - Create entry, edit to bump version to 2.
   - Direct API PUT sending `entryVersion: 1`. Assert response is `409 Conflict`.
   - UI verifies version conflict error banner.
2. **Total Ciphertext Quota 413 Rejection:**
   - Populate vault to quota limit; attempt POST and PUT with additional ciphertext.
   - Assert `413 Payload Too Large`.
3. **Presign Rate Limit (429) & Storage Cap:**
   - Fire 11 rapid presign requests; assert the 11th returns `429 Too Many Requests`.
   - Attempt upload exceeding 250 MiB storage cap; assert rejection.
4. **Foreign R2 Key Rejection (403):**
   - Submit `POST /api/vault/entries` using an `r2Key` prefixed with a different `userId`.
   - Assert `403 Forbidden`.
5. **HeadObject Size Mismatch (422):**
   - Commit an entry where declared `blobSize` differs from actual R2 object.
   - Assert `422 Unprocessable Entity`.
6. **Replace-File Safe Delete Order:**
   - Verify old blob remains untouched until new blob upload succeeds and DB commit completes.
7. **Clipboard Auto-Clear & Three Feedback States:**
   - Test auto-clear after 30s when tab focused.
   - Test "not cleared, tab wasn't focused" notification when switching tabs.
   - Test fallback message when clipboard read permission is denied.
8. **Cron Cleanup Authentication:**
   - Send GET to `/api/cron/cleanup-orphaned-files` without token (assert 401).
   - Send with invalid token (assert 401).
   - Send with valid `CRON_SECRET` using timing-safe comparison (assert 200).
9. **Local Storage Zero-Leak Audit:**
   - Lock vault and inspect `window.localStorage`, `window.sessionStorage`, and IndexedDB.
   - Assert zero occurrences of decrypted strings or tokens.

---

## 10. Execution Milestones

1. **Milestone 1: Cryptographic Primitives (`packages/crypto`)**
   - Export KDF derivation (`exportKek`), export manifest AAD, and export blob AAD functions.
   - Unit tests covering export KDF floor/ceiling bounds and encryption round-trips.
2. **Milestone 2: Server Batch Endpoints (`apps/web`)**
   - Implement `POST /api/vault/entries/batch-import` with atomic transactions and quota guards.
   - Implement `POST /api/vault/files/batch-presign` with dedicated rate limits.
3. **Milestone 3: Client Backup Engine (`apps/web/src/lib/vault`)**
   - Implement `export.ts`: Master password re-auth, sequential blob download/re-encrypt, uncompressed ZIP packaging.
   - Implement `import.ts`: Two-Phase import engine (Verification Phase $\to$ Execution Phase) and standalone audit tool.
4. **Milestone 4: UI Components (`apps/web/src/components/vault`)**
   - Export Dialog with master password re-auth, export passphrase strength meter, and progress indicator.
   - Import Dialog with file selector, passphrase prompt, "Verify Backup" button, audit breakdown, and restore confirmation.
5. **Milestone 5: Phase 6 Feature E2E Tests**
   - Implement `e2e/vault-backup.spec.ts` covering all Phase 6 scenarios (cross-identity restore, tamper detection, quota checks).
6. **Milestone 6: Backfill & Mutation Tests for Phases 4 & 5**
   - Implement isolated test specs for CAS 409, Quota 413, Foreign key 403, HeadObject 422, clipboard 3-state, and cron auth.
7. **Milestone 7: Verification & Staging Smoke Test**
   - Run `pnpm turbo build test lint typecheck`.
   - Run all Playwright E2E tests.
