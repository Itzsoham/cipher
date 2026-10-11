import {
  decryptEntry,
  decryptFileBlob,
  encryptExportBlob,
  encryptExportManifest,
  importExportKey,
  importKek,
  unwrapVaultKey,
  validateKdfParams,
} from "@cipher/crypto"
import { zipSync } from "fflate"
import { base64ToBytes } from "./base64"
import { bytesToHex, hexToBytes } from "./hex"
import { evaluatePasswordStrength } from "./password-strength"
import { deriveKeyWithWorker } from "./worker-client"
import type {
  CipherHeader,
  ExportEntryItem,
  ExportFileEntryData,
  ExportManifest,
  ExportPasswordEntryData,
  ExportSecureNoteEntryData,
} from "./backup-types"
import type { RawServerEntry } from "./entry-client"

export interface ExportVaultOptions {
  masterPassword: string
  exportPassphrase: string
  onProgress?: (status: string, percent: number) => void
  abortSignal?: AbortSignal
}

/**
 * Re-authenticates master password by deriving KEK_m and unwrapping the stored Vault Key.
 * Throws if the master password is incorrect.
 */
async function reauthenticateMasterPassword(
  masterPassword: string,
  userId: string
): Promise<CryptoKey> {
  const configRes = await fetch("/api/vault/config", {
    headers: { Accept: "application/json" },
  })
  if (!configRes.ok) {
    throw new Error("Failed to fetch vault configuration for verification.")
  }

  const config = await configRes.json()
  const salt = hexToBytes(config.kdfSalt)
  const masterWrappedKey = hexToBytes(config.masterWrappedKey)
  const masterWrapIv = hexToBytes(config.masterWrapIv)

  validateKdfParams({
    algorithm: config.kdfAlgorithm,
    salt,
    memoryCost: config.kdfMemoryKiB,
    timeCost: config.kdfIterations,
    parallelism: config.kdfParallelism,
  })

  const kekBytes = await deriveKeyWithWorker({
    password: masterPassword,
    salt,
    iterations: config.kdfIterations,
    memorySize: config.kdfMemoryKiB,
    parallelism: config.kdfParallelism,
    hashLength: 32,
  })

  const kek = await importKek(kekBytes)

  try {
    const vk = await unwrapVaultKey({
      wrappedKey: masterWrappedKey,
      iv: masterWrapIv,
      kek,
      mode: "master",
      userId,
      extractable: false,
    })
    return vk
  } catch {
    throw new Error("Incorrect master password. Please verify your master password and try again.")
  }
}

/**
 * Exports the complete zero-knowledge vault into an uncompressed .cipher ZIP archive.
 */
export async function exportVault({
  masterPassword,
  exportPassphrase,
  onProgress,
  abortSignal,
}: ExportVaultOptions): Promise<Blob> {
  if (abortSignal?.aborted) {
    throw new Error("Export operation was canceled.")
  }

  // 1. Validate export passphrase strength
  if (!exportPassphrase || exportPassphrase.length < 16) {
    throw new Error("Export passphrase must be at least 16 characters long.")
  }
  const strength = evaluatePasswordStrength(exportPassphrase)
  if (strength.score < 3) {
    throw new Error(
      `Export passphrase is too weak (strength score ${strength.score}/4). Please choose a more complex passphrase to protect against offline attacks.`
    )
  }

  onProgress?.("Authenticating master password...", 5)

  // 2. Fetch session user info
  const sessionRes = await fetch("/api/auth/get-session")
  if (!sessionRes.ok) {
    throw new Error("You must be logged in to export your vault.")
  }
  const sessionData = await sessionRes.json()
  const userId = sessionData?.user?.id
  if (!userId) {
    throw new Error("Failed to retrieve current user ID.")
  }

  // 3. Re-authenticate master password and unwrap session Vault Key
  const vk = await reauthenticateMasterPassword(masterPassword, userId)

  onProgress?.("Deriving export key...", 15)

  // 4. Derive hardened Export Key (Argon2id: 256 MiB, 4 iterations, 1 parallelism)
  const exportSalt = crypto.getRandomValues(new Uint8Array(16))
  const exportKekBytes = await deriveKeyWithWorker({
    password: exportPassphrase,
    salt: exportSalt,
    iterations: 4,
    memorySize: 262144, // 256 MiB in KiB
    parallelism: 1,
    hashLength: 32,
  })
  const exportKey = await importExportKey(exportKekBytes)

  onProgress?.("Fetching vault entries...", 25)

  // 5. Fetch all vault entries
  const entriesRes = await fetch("/api/vault/entries")
  if (!entriesRes.ok) {
    throw new Error("Failed to fetch entries for export.")
  }
  const rawEntries: RawServerEntry[] = await entriesRes.json()

  // 6. Decrypt entries and sequentially process files
  const exportItems: ExportEntryItem[] = []
  const zipFiles: Record<string, [Uint8Array, { level: 0 }]> = {}

  let blobCounter = 0
  const totalEntries = rawEntries.length

  for (let i = 0; i < totalEntries; i++) {
    if (abortSignal?.aborted) {
      throw new Error("Export operation was canceled.")
    }

    const entry = rawEntries[i]!
    const progressPct = 25 + Math.floor(((i + 1) / totalEntries) * 60)
    onProgress?.(`Processing entry ${i + 1} of ${totalEntries}...`, progressPct)

    let decryptedPlaintext
    try {
      decryptedPlaintext = await decryptEntry(
        {
          encryptedData: base64ToBytes(entry.encryptedData),
          iv: hexToBytes(entry.iv),
        },
        vk,
        {
          entryId: entry.id,
          userId,
          type: entry.type,
          vaultKeyVersion: entry.vaultKeyVersion,
        }
      )
    } catch {
      throw new Error(
        `Failed to decrypt entry "${entry.id}". Aborting export to prevent incomplete backup.`
      )
    }

    const exportId = `entry_${String(i + 1).padStart(4, "0")}`

    if (entry.type === "file") {
      blobCounter++
      const blobExportId = `blob_${String(blobCounter).padStart(4, "0")}`

      if (!entry.r2Key || !entry.blobIv || entry.blobSize === undefined) {
        throw new Error(
          `File entry "${entry.id}" is missing storage metadata. Aborting export.`
        )
      }

      // Download file blob
      const presignRes = await fetch(`/api/vault/files/${entry.id}/presign-download`)
      if (!presignRes.ok) {
        throw new Error(
          `Failed to obtain presigned download URL for file entry "${entry.id}".`
        )
      }
      const { downloadUrl } = await presignRes.json()

      const blobRes = await fetch(downloadUrl)
      if (!blobRes.ok) {
        throw new Error(`Failed to download file blob for entry "${entry.id}".`)
      }
      const encryptedBlobBytes = await blobRes.arrayBuffer()

      // Decrypt blob with session VK
      const expectedPlaintextSize = (decryptedPlaintext as { fileSize: number }).fileSize
      const fileBytes = await decryptFileBlob(
        encryptedBlobBytes,
        hexToBytes(entry.blobIv),
        vk,
        {
          entryId: entry.id,
          userId,
          r2Key: entry.r2Key,
          vaultKeyVersion: entry.vaultKeyVersion,
        },
        expectedPlaintextSize
      )

      // Re-encrypt under exportKey with portable blob AAD
      const exportBlobContainer = await encryptExportBlob(
        fileBytes,
        exportKey,
        blobExportId
      )

      // Store in ZIP uncompressed
      zipFiles[`blobs/${blobExportId}.enc`] = [exportBlobContainer, { level: 0 }]

      exportItems.push({
        exportId,
        type: "file",
        data: decryptedPlaintext as ExportFileEntryData,
        blobExportId,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
      })
    } else if (entry.type === "password") {
      exportItems.push({
        exportId,
        type: "password",
        data: decryptedPlaintext as ExportPasswordEntryData,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
      })
    } else {
      exportItems.push({
        exportId,
        type: "secure_note",
        data: decryptedPlaintext as ExportSecureNoteEntryData,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
      })
    }
  }

  onProgress?.("Packaging backup archive...", 90)

  // 7. Assemble encrypted manifest
  const manifest: ExportManifest = {
    exportVersion: 1,
    createdAt: new Date().toISOString(),
    entries: exportItems,
  }

  const manifestEncryptedContainer = await encryptExportManifest(
    JSON.stringify(manifest),
    exportKey
  )
  zipFiles["manifest.json.enc"] = [manifestEncryptedContainer, { level: 0 }]

  // 8. Assemble plaintext header
  const header: CipherHeader = {
    format: "cipher-vault-export",
    version: 1,
    createdAt: new Date().toISOString(),
    kdf: {
      algorithm: "argon2id",
      salt: bytesToHex(exportSalt),
      memoryKiB: 262144,
      iterations: 4,
      parallelism: 1,
    },
  }

  const headerBytes = new TextEncoder().encode(JSON.stringify(header, null, 2))
  zipFiles["cipher-header.json"] = [headerBytes, { level: 0 }]

  onProgress?.("Finalizing ZIP archive...", 95)

  // 9. Synchronous store-mode ZIP creation via fflate
  const zipBytes = zipSync(zipFiles)

  onProgress?.("Export complete!", 100)

  return new Blob([zipBytes as BlobPart], { type: "application/octet-stream" })
}

