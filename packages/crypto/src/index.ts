/**
 * @cipher/crypto — Phase 2 public surface.
 *
 * All cryptographic operations run in the browser against WebCrypto (or in a
 * Vitest environment that polyfills it). No Node.js crypto is used.
 */

// ── Constants ─────────────────────────────────────────────────────────────────
export {
  CRYPTO_VERSION,
  AES_GCM_IV_BYTES,
  AES_GCM_TAG_BYTES,
  VK_BYTES,
  KDF_SALT_BYTES,
  KEK_BYTES,
  KDF_FLOOR,
  KDF_CEILING,
  RECOVERY_KEY_BYTES,
  RECOVERY_HKDF_SALT_BYTES,
  RECOVERY_HKDF_INFO,
  PADDING_HEADER_BYTES,
  PADDING_BUCKET_BYTES,
  PADDING_MIN_BYTES,
  AAD_LABEL_VK_WRAP,
  AAD_LABEL_ENTRY,
  AAD_LABEL_FILE_BLOB,
  AAD_LABEL_EXPORT_MANIFEST,
  AAD_LABEL_EXPORT_BLOB,
  EXPORT_FORMAT_VERSION,
  EXPORT_KDF_DEFAULTS,
  EXPORT_KDF_FLOOR,
  EXPORT_KDF_CEILING,
  EXPORT_MANIFEST_MAX_BYTES,
  EXPORT_ENTRY_MAX_BYTES,
  EXPORT_BLOB_MAX_BYTES,
  EXPORT_MAX_ENTRIES,
} from "./constants"

// ── KDF parameter validation ──────────────────────────────────────────────────
export {
  type KdfParams,
  validateKdfParams,
  validateExportKdfParams,
} from "./kdf-params"

// ── Padding ───────────────────────────────────────────────────────────────────
export { paddedSize, pad, unpad } from "./padding"

// ── AAD ───────────────────────────────────────────────────────────────────────
export {
  type VkWrapMode,
  type EntryAadFields,
  type FileBlobAadFields,
  vkWrapAad,
  entryAad,
  fileBlobAad,
  exportManifestAad,
  exportBlobAad,
} from "./aad"

// ── Vault Key lifecycle ───────────────────────────────────────────────────────
export {
  importKek,
  generateVaultKey,
  type WrappedVaultKey,
  type UnwrapVaultKeyOptions,
  wrapVaultKey,
  unwrapVaultKey,
  deriveRecoveryKek,
} from "./vault-key"

// ── Entry encryption ──────────────────────────────────────────────────────────
export {
  type CustomField,
  type PasswordEntryPayload,
  type SecureNoteEntryPayload,
  type FileEntryPayload,
  type EntryPlaintext,
  type EncryptedEntry,
  encryptEntry,
  decryptEntry,
} from "./entries"

// ── File blob encryption (Phase 5) ───────────────────────────────────────────
export {
  type EncryptedFileBlob,
  encryptFileBlob,
  decryptFileBlob,
} from "./files"

// ── Export and Disaster Recovery (Phase 6) ───────────────────────────────────
export {
  importExportKey,
  encryptExportManifest,
  decryptExportManifest,
  encryptExportBlob,
  decryptExportBlob,
} from "./backup"


