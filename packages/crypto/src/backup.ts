/**
 * Encrypted vault backup and export primitives — Phase 6.
 *
 * Implements portable zero-knowledge re-encryption under a dedicated export key.
 * All files in the `.cipher` archive use self-contained containers:
 *   [12-byte IV || ciphertext || 16-byte AES-GCM tag]
 */

import {
  AES_GCM_IV_BYTES,
  AES_GCM_TAG_BYTES,
  EXPORT_BLOB_MAX_BYTES,
  EXPORT_FORMAT_VERSION,
  EXPORT_MANIFEST_MAX_BYTES,
  VK_BYTES,
} from "./constants"
import { exportBlobAad, exportManifestAad } from "./aad"
import { ab, randomBytes } from "./utils"

const AES_GCM_ALGO = "AES-GCM" as const
const MIN_CONTAINER_BYTES = AES_GCM_IV_BYTES + AES_GCM_TAG_BYTES // 28 bytes

const encoder = new TextEncoder()
const decoder = new TextDecoder("utf-8", { fatal: true })

/**
 * Imports 32 raw bytes (derived via Argon2id) as a non-extractable AES-GCM key
 * for encrypting and decrypting backup export containers.
 */
export async function importExportKey(
  rawBytes: Uint8Array
): Promise<CryptoKey> {
  if (rawBytes.byteLength !== VK_BYTES) {
    throw new RangeError(
      `importExportKey: expected ${VK_BYTES} bytes, got ${rawBytes.byteLength}.`
    )
  }

  return crypto.subtle.importKey(
    "raw",
    ab(rawBytes),
    { name: AES_GCM_ALGO, length: 256 },
    false, // non-extractable
    ["encrypt", "decrypt"]
  )
}

/**
 * Encrypts the export manifest JSON string or bytes under the export key.
 *
 * Returns a self-contained container:
 *   [12-byte IV || ciphertext || 16-byte AES-GCM tag]
 */
export async function encryptExportManifest(
  manifestPlaintext: string | Uint8Array,
  exportKey: CryptoKey,
  exportFormatVersion: number = EXPORT_FORMAT_VERSION
): Promise<Uint8Array> {
  const iv = randomBytes(AES_GCM_IV_BYTES)
  const aad = ab(exportManifestAad(exportFormatVersion))

  const plaintextBytes =
    typeof manifestPlaintext === "string"
      ? encoder.encode(manifestPlaintext)
      : manifestPlaintext

  const ciphertext = await crypto.subtle.encrypt(
    { name: AES_GCM_ALGO, iv, additionalData: aad, tagLength: 128 },
    exportKey,
    ab(plaintextBytes)
  )

  const container = new Uint8Array(AES_GCM_IV_BYTES + ciphertext.byteLength)
  container.set(iv, 0)
  container.set(new Uint8Array(ciphertext), AES_GCM_IV_BYTES)

  return container
}

/**
 * Decrypts an encrypted export manifest container and verifies that
 * the decrypted JSON string does not exceed the 15 MB pre-parse safety ceiling.
 *
 * @throws {RangeError} if container is truncated or decrypted payload exceeds 15 MB.
 * @throws {DOMException} if AES-GCM tag verification fails.
 */
export async function decryptExportManifest(
  encryptedContainer: ArrayBuffer | Uint8Array,
  exportKey: CryptoKey,
  exportFormatVersion: number = EXPORT_FORMAT_VERSION
): Promise<string> {
  const u8 =
    encryptedContainer instanceof Uint8Array
      ? encryptedContainer
      : new Uint8Array(encryptedContainer)

  if (u8.byteLength < MIN_CONTAINER_BYTES) {
    throw new RangeError(
      `decryptExportManifest: container is too small (${u8.byteLength} bytes, minimum is ${MIN_CONTAINER_BYTES}).`
    )
  }

  const iv = u8.subarray(0, AES_GCM_IV_BYTES)
  const ciphertext = u8.subarray(AES_GCM_IV_BYTES)
  const aad = ab(exportManifestAad(exportFormatVersion))

  const plaintextBuffer = await crypto.subtle.decrypt(
    { name: AES_GCM_ALGO, iv: ab(iv), additionalData: aad, tagLength: 128 },
    exportKey,
    ab(ciphertext)
  )

  const plaintextBytes = new Uint8Array(plaintextBuffer)

  if (plaintextBytes.byteLength > EXPORT_MANIFEST_MAX_BYTES) {
    throw new RangeError(
      `decryptExportManifest: decrypted manifest exceeds maximum allowed size of ${EXPORT_MANIFEST_MAX_BYTES} bytes.`
    )
  }

  return decoder.decode(plaintextBytes)
}

/**
 * Encrypts a raw file blob under the export key bound to its portable `blobExportId`.
 *
 * Returns a self-contained container:
 *   [12-byte IV || ciphertext || 16-byte AES-GCM tag]
 */
export async function encryptExportBlob(
  fileBytes: ArrayBuffer | Uint8Array,
  exportKey: CryptoKey,
  blobExportId: string,
  exportFormatVersion: number = EXPORT_FORMAT_VERSION
): Promise<Uint8Array> {
  const iv = randomBytes(AES_GCM_IV_BYTES)
  const aad = ab(exportBlobAad(blobExportId, exportFormatVersion))

  const u8 =
    fileBytes instanceof Uint8Array ? fileBytes : new Uint8Array(fileBytes)
  const ciphertext = await crypto.subtle.encrypt(
    { name: AES_GCM_ALGO, iv, additionalData: aad, tagLength: 128 },
    exportKey,
    ab(u8)
  )

  const container = new Uint8Array(AES_GCM_IV_BYTES + ciphertext.byteLength)
  container.set(iv, 0)
  container.set(new Uint8Array(ciphertext), AES_GCM_IV_BYTES)

  return container
}

/**
 * Decrypts an encrypted export blob container and verifies AES-GCM tag and optional size.
 *
 * @throws {RangeError} if container is truncated, size mismatches, or exceeds 25 MB.
 * @throws {DOMException} if AES-GCM tag verification fails.
 */
export async function decryptExportBlob(
  encryptedContainer: ArrayBuffer | Uint8Array,
  exportKey: CryptoKey,
  blobExportId: string,
  expectedSize?: number,
  exportFormatVersion: number = EXPORT_FORMAT_VERSION
): Promise<Uint8Array> {
  const u8 =
    encryptedContainer instanceof Uint8Array
      ? encryptedContainer
      : new Uint8Array(encryptedContainer)

  if (u8.byteLength < MIN_CONTAINER_BYTES) {
    throw new RangeError(
      `decryptExportBlob: container is too small (${u8.byteLength} bytes, minimum is ${MIN_CONTAINER_BYTES}).`
    )
  }

  const iv = u8.subarray(0, AES_GCM_IV_BYTES)
  const ciphertext = u8.subarray(AES_GCM_IV_BYTES)
  const aad = ab(exportBlobAad(blobExportId, exportFormatVersion))

  const plaintextBuffer = await crypto.subtle.decrypt(
    { name: AES_GCM_ALGO, iv: ab(iv), additionalData: aad, tagLength: 128 },
    exportKey,
    ab(ciphertext)
  )

  const result = new Uint8Array(plaintextBuffer)

  if (expectedSize !== undefined && result.byteLength !== expectedSize) {
    throw new RangeError(
      `decryptExportBlob: decrypted size ${result.byteLength} bytes does not match expected size ${expectedSize} bytes.`
    )
  }

  if (result.byteLength > EXPORT_BLOB_MAX_BYTES) {
    throw new RangeError(
      `decryptExportBlob: decrypted blob size ${result.byteLength} bytes exceeds maximum allowed ${EXPORT_BLOB_MAX_BYTES} bytes.`
    )
  }

  return result
}
