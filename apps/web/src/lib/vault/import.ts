import {
  decryptExportBlob,
  decryptExportManifest,
  encryptEntry,
  encryptFileBlob,
  importExportKey,
  validateExportKdfParams,
} from "@cipher/crypto"
import { unzipSync } from "fflate"
import { bytesToBase64 } from "./base64"
import { bytesToHex, hexToBytes } from "./hex"
import { deriveKeyWithWorker } from "./worker-client"
import {
  cipherHeaderSchema,
  exportManifestSchema,
  type BackupAuditReport,
  type CipherHeader,
  type ExportManifest,
  type VaultUsage,
} from "./backup-types"

/**
 * Executes Phase 1 of restore: Verification Pass.
 * Validates header, KDF bounds, manifest schema, URL schemes, archive integrity,
 * and verifies MAC tags on EVERY blob in the archive with ZERO database or storage writes.
 */
export async function verifyBackup(
  archiveBytes: Uint8Array,
  exportPassphrase: string,
  onProgress?: (status: string, percent: number) => void
): Promise<BackupAuditReport> {
  onProgress?.("Unpacking backup archive...", 10)

  // 1. Unzip archive
  let unzipped: Record<string, Uint8Array>
  try {
    unzipped = unzipSync(archiveBytes)
  } catch {
    throw new Error("Invalid or corrupted backup archive file.")
  }

  // 2. Validate cipher-header.json
  const headerBytes = unzipped["cipher-header.json"]
  if (!headerBytes) {
    throw new Error("Backup archive is missing cipher-header.json.")
  }

  let rawHeader: unknown
  try {
    rawHeader = JSON.parse(new TextDecoder().decode(headerBytes))
  } catch {
    throw new Error("Invalid JSON in cipher-header.json.")
  }

  const headerParsed = cipherHeaderSchema.safeParse(rawHeader)
  if (!headerParsed.success) {
    throw new Error(
      `Invalid cipher-header.json: ${headerParsed.error.issues.map((i) => i.message).join(", ")}`
    )
  }
  const header: CipherHeader = headerParsed.data

  // 3. Validate export KDF parameters against strict bounds
  validateExportKdfParams({
    algorithm: header.kdf.algorithm,
    salt: hexToBytes(header.kdf.salt),
    memoryCost: header.kdf.memoryKiB,
    timeCost: header.kdf.iterations,
    parallelism: header.kdf.parallelism,
  })

  onProgress?.("Deriving export key...", 25)

  // 4. Derive export key
  const exportKekBytes = await deriveKeyWithWorker({
    password: exportPassphrase,
    salt: hexToBytes(header.kdf.salt),
    iterations: header.kdf.iterations,
    memorySize: header.kdf.memoryKiB,
    parallelism: header.kdf.parallelism,
    hashLength: 32,
  })
  const exportKey = await importExportKey(exportKekBytes)

  onProgress?.("Decrypting and validating manifest...", 40)

  // 5. Decrypt manifest.json.enc
  const manifestContainer = unzipped["manifest.json.enc"]
  if (!manifestContainer) {
    throw new Error("Backup archive is missing manifest.json.enc.")
  }

  let manifestJson: string
  try {
    manifestJson = await decryptExportManifest(
      manifestContainer,
      exportKey,
      header.version
    )
  } catch {
    throw new Error("Incorrect export passphrase or corrupted manifest authentication tag.")
  }

  let rawManifest: unknown
  try {
    rawManifest = JSON.parse(manifestJson)
  } catch {
    throw new Error("Corrupted manifest JSON payload.")
  }

  // 6. Strict Zod schema validation (URL schemes, payload sizes, blob sizes)
  const manifestParsed = exportManifestSchema.safeParse(rawManifest)
  if (!manifestParsed.success) {
    throw new Error(
      `Manifest schema validation failed: ${manifestParsed.error.issues.map((i) => i.message).join(", ")}`
    )
  }
  const manifest: ExportManifest = manifestParsed.data

  // 7. Verify archive structure & filenames
  const blobExportIds = new Set<string>()
  for (const filename of Object.keys(unzipped)) {
    if (filename === "cipher-header.json" || filename === "manifest.json.enc") {
      continue
    }
    if (!/^blobs\/blob_\d{4,}\.enc$/.test(filename)) {
      throw new Error(`Archive contains invalid or unsafe file path: "${filename}".`)
    }
  }

  // 8. Decrypt and check MAC tag for EVERY blob declared in the manifest
  let fileCount = 0
  let totalFileBytes = 0

  const fileEntries = manifest.entries.filter((e) => e.type === "file")
  const totalFiles = fileEntries.length

  for (let i = 0; i < totalFiles; i++) {
    const entry = fileEntries[i]!
    const blobExportId = entry.blobExportId!
    blobExportIds.add(blobExportId)

    const blobPath = `blobs/${blobExportId}.enc`
    const blobContainer = unzipped[blobPath]
    if (!blobContainer) {
      throw new Error(
        `Archive integrity failure: blob "${blobExportId}" declared in manifest is missing from archive.`
      )
    }

    const pct = 40 + Math.floor(((i + 1) / totalFiles) * 40)
    onProgress?.(`Verifying blob integrity ${i + 1} of ${totalFiles}...`, pct)

    try {
      // Decrypt and verify tag + expected size
      await decryptExportBlob(
        blobContainer,
        exportKey,
        blobExportId,
        entry.data.fileSize,
        header.version
      )
    } catch {
      throw new Error(
        `Authentication failed for blob "${blobExportId}". Archive may be tampered with or corrupted.`
      )
    }

    fileCount++
    totalFileBytes += entry.data.fileSize
  }

  // 9. Check for orphaned blobs in ZIP
  for (const filename of Object.keys(unzipped)) {
    if (filename.startsWith("blobs/")) {
      const id = filename.replace(/^blobs\//, "").replace(/\.enc$/, "")
      if (!blobExportIds.has(id)) {
        throw new Error(`Archive contains unreferenced orphaned blob: "${filename}".`)
      }
    }
  }

  onProgress?.("Checking storage quotas...", 85)

  // 10. Upfront Quota Verification against server usage
  const usageRes = await fetch("/api/vault/usage")
  if (usageRes.ok) {
    const usage: VaultUsage = await usageRes.json()

    if (usage.entryCount + manifest.entries.length > usage.maxEntries) {
      throw new Error(
        `Import would exceed the 5,000 entry quota (current: ${usage.entryCount}, importing: ${manifest.entries.length}).`
      )
    }

    if (usage.storageBytes + totalFileBytes > usage.maxStorageBytes) {
      throw new Error(
        `Import would exceed the 250 MiB storage quota (current: ${(usage.storageBytes / (1024 * 1024)).toFixed(1)} MB, importing: ${(totalFileBytes / (1024 * 1024)).toFixed(1)} MB).`
      )
    }
  }

  onProgress?.("Backup verification successful!", 100)

  return {
    valid: true,
    header,
    manifest,
    entryCount: manifest.entries.length,
    fileCount,
    totalFileBytes,
    issues: [],
  }
}

/**
 * Executes Phase 2 of restore: Execution Pass.
 * Uploads file blobs via batch presign, re-encrypts all entries under target VK,
 * and commits them in atomic batches to Neon.
 */
export async function executeRestore(
  manifest: ExportManifest,
  archiveBytes: Uint8Array,
  exportPassphrase: string,
  vk: CryptoKey,
  targetUserId: string,
  onProgress?: (status: string, percent: number) => void
): Promise<{ success: boolean; count: number }> {
  onProgress?.("Preparing restoration pipeline...", 5)

  const unzipped = unzipSync(archiveBytes)
  const headerBytes = unzipped["cipher-header.json"]
  if (!headerBytes) throw new Error("Missing cipher-header.json")

  const header: CipherHeader = JSON.parse(new TextDecoder().decode(headerBytes))

  // Derive export key
  const exportKekBytes = await deriveKeyWithWorker({
    password: exportPassphrase,
    salt: hexToBytes(header.kdf.salt),
    iterations: header.kdf.iterations,
    memorySize: header.kdf.memoryKiB,
    parallelism: header.kdf.parallelism,
    hashLength: 32,
  })
  const exportKey = await importExportKey(exportKekBytes)

  // 1. Process and upload all file attachments
  const fileEntries = manifest.entries.filter((e) => e.type === "file")
  const fileMetadataMap = new Map<
    string,
    { newEntryId: string; r2Key: string; blobIv: string; blobSize: number }
  >()

  if (fileEntries.length > 0) {
    onProgress?.("Requesting batch upload URLs...", 10)

    // Decrypt all files from archive and assign fresh entry UUIDs
    const preparedFiles: Array<{
      entry: (typeof fileEntries)[0]
      newEntryId: string
      fileBytes: Uint8Array
      blobSize: number
    }> = []

    for (const entry of fileEntries) {
      const blobContainer = unzipped[`blobs/${entry.blobExportId}.enc`]!
      const fileBytes = await decryptExportBlob(
        blobContainer,
        exportKey,
        entry.blobExportId!,
        entry.data.fileSize,
        header.version
      )

      preparedFiles.push({
        entry,
        newEntryId: crypto.randomUUID(),
        fileBytes,
        blobSize: fileBytes.byteLength + 16, // plaintext + tag
      })
    }

    // Request batch presigned upload URLs (in batches of up to 50)
    const BATCH_PRESIGN_CHUNK = 50
    for (let c = 0; c < preparedFiles.length; c += BATCH_PRESIGN_CHUNK) {
      const chunk = preparedFiles.slice(c, c + BATCH_PRESIGN_CHUNK)
      const presignRes = await fetch("/api/vault/files/batch-presign", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "upload",
          files: chunk.map((f) => ({
            entryId: f.newEntryId,
            blobSize: f.blobSize,
          })),
        }),
      })

      if (!presignRes.ok) {
        const err = await presignRes.json().catch(() => ({}))
        throw new Error(err.error || "Failed to obtain batch upload URLs.")
      }

      const { files: presignedUrls } = await presignRes.json()

      // Upload each file blob sequentially
      for (let j = 0; j < chunk.length; j++) {
        const fileItem = chunk[j]!
        const presignInfo = presignedUrls[j]!
        const overallIndex = c + j + 1
        const pct = 10 + Math.floor((overallIndex / preparedFiles.length) * 50)
        onProgress?.(
          `Uploading file attachment ${overallIndex} of ${preparedFiles.length}...`,
          pct
        )

        // Encrypt blob under target Vault Key with target userId and target r2Key
        const encrypted = await encryptFileBlob(fileItem.fileBytes, vk, {
          entryId: fileItem.newEntryId,
          userId: targetUserId,
          r2Key: presignInfo.r2Key,
          vaultKeyVersion: 1,
        })

        // Upload to storage via presigned PUT
        const uploadRes = await fetch(presignInfo.uploadUrl, {
          method: "PUT",
          headers: {
            "Content-Type": "application/octet-stream",
          },
          body: encrypted.encryptedBlob as BodyInit,
        })

        if (!uploadRes.ok) {
          throw new Error(
            `Failed to upload file blob for entry "${fileItem.entry.exportId}".`
          )
        }

        fileMetadataMap.set(fileItem.entry.exportId, {
          newEntryId: fileItem.newEntryId,
          r2Key: presignInfo.r2Key,
          blobIv: bytesToHex(encrypted.blobIv),
          blobSize: encrypted.encryptedBlob.byteLength,
        })
      }
    }
  }

  // 2. Re-encrypt all entries under target Vault Key and commit in batches of up to 100
  onProgress?.("Re-encrypting and committing entries...", 65)

  const BATCH_IMPORT_CHUNK = 100
  const allEntries = manifest.entries
  let committedCount = 0

  for (let c = 0; c < allEntries.length; c += BATCH_IMPORT_CHUNK) {
    const chunk = allEntries.slice(c, c + BATCH_IMPORT_CHUNK)
    const preparedBatchEntries = []

    for (const item of chunk) {
      let entryId: string
      let r2Key: string | undefined
      let blobIv: string | undefined
      let blobSize: number | undefined

      if (item.type === "file") {
        const fileMeta = fileMetadataMap.get(item.exportId)!
        entryId = fileMeta.newEntryId
        r2Key = fileMeta.r2Key
        blobIv = fileMeta.blobIv
        blobSize = fileMeta.blobSize
      } else {
        entryId = crypto.randomUUID()
      }

      // Re-encrypt entry metadata with target VK and target userId
      const encrypted = await encryptEntry(item.data, vk, {
        entryId,
        userId: targetUserId,
        type: item.type,
        vaultKeyVersion: 1,
      })

      preparedBatchEntries.push({
        id: entryId,
        type: item.type,
        cryptoVersion: 1,
        vaultKeyVersion: 1,
        entryVersion: 1,
        encryptedData: bytesToBase64(encrypted.encryptedData),
        iv: bytesToHex(encrypted.iv),
        r2Key,
        blobIv,
        blobSize,
      })
    }

    const batchRes = await fetch("/api/vault/entries/batch-import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entries: preparedBatchEntries }),
    })

    if (!batchRes.ok) {
      const err = await batchRes.json().catch(() => ({}))
      throw new Error(err.message || err.error || "Batch import commit failed.")
    }

    committedCount += chunk.length
    const pct = 65 + Math.floor((committedCount / allEntries.length) * 35)
    onProgress?.(`Committed ${committedCount} of ${allEntries.length} entries...`, pct)
  }

  onProgress?.("Vault restore completed successfully!", 100)

  return { success: true, count: committedCount }
}

