import {
  EXPORT_BLOB_MAX_BYTES,
  EXPORT_ENTRY_MAX_BYTES,
  EXPORT_FORMAT_VERSION,
  EXPORT_MAX_ENTRIES,
} from "@cipher/crypto"
import { z } from "zod"

// ── Plaintext Header ─────────────────────────────────────────────────────────

export const cipherHeaderSchema = z.object({
  format: z.literal("cipher-vault-export"),
  version: z.number().int().min(1).max(EXPORT_FORMAT_VERSION),
  createdAt: z.string().datetime(),
  kdf: z.object({
    algorithm: z.literal("argon2id"),
    salt: z.string().regex(/^[0-9a-fA-F]{32}$/, "Salt must be 16 bytes hex"),
    memoryKiB: z.number().int().min(65536).max(262144),
    iterations: z.number().int().min(3).max(10),
    parallelism: z.number().int().min(1).max(4),
  }),
})

export type CipherHeader = z.infer<typeof cipherHeaderSchema>

// ── Manifest Entry Types ─────────────────────────────────────────────────────

export const customFieldSchema = z.object({
  id: z.string(),
  label: z.string().max(100),
  value: z.string().max(5000),
  isMasked: z.boolean(),
})

export const exportPasswordEntryDataSchema = z.object({
  title: z.string().min(1).max(256),
  username: z.string().max(256),
  password: z.string().max(1024),
  // Strict URL validation: must start with http:// or https:// (rejection of javascript:, data:, etc.)
  url: z
    .string()
    .max(2048)
    .refine((val) => !val || /^https?:\/\//i.test(val), {
      message: "URL must use http or https scheme",
    })
    .optional(),
  notes: z.string().max(10000).optional(),
  customFields: z.array(customFieldSchema).max(50).optional(),
})

export const exportSecureNoteEntryDataSchema = z.object({
  title: z.string().min(1).max(256),
  notes: z.string().max(50000),
  customFields: z.array(customFieldSchema).max(50).optional(),
})

export const exportFileEntryDataSchema = z.object({
  fileName: z
    .string()
    .min(1)
    .max(256)
    .refine((val) => !/[\\/]/.test(val), {
      message: "Filename cannot contain directory separators",
    }),
  mimeType: z.string().min(1).max(128),
  fileSize: z.number().int().min(1).max(EXPORT_BLOB_MAX_BYTES),
})

export type ExportPasswordEntryData = z.infer<typeof exportPasswordEntryDataSchema>
export type ExportSecureNoteEntryData = z.infer<typeof exportSecureNoteEntryDataSchema>
export type ExportFileEntryData = z.infer<typeof exportFileEntryDataSchema>

export const exportEntryItemSchema = z
  .object({
    exportId: z.string().regex(/^entry_\d{4,}$/, "Invalid exportId format"),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
  })
  .and(
    z.discriminatedUnion("type", [
      z.object({
        type: z.literal("password"),
        data: exportPasswordEntryDataSchema,
      }),
      z.object({
        type: z.literal("secure_note"),
        data: exportSecureNoteEntryDataSchema,
      }),
      z.object({
        type: z.literal("file"),
        data: exportFileEntryDataSchema,
        blobExportId: z.string().regex(/^blob_\d{4,}$/, "Invalid blobExportId format"),
      }),
    ])
  )
  .refine(
    (item) => {
      const serialized = JSON.stringify(item.data)
      return new TextEncoder().encode(serialized).byteLength <= EXPORT_ENTRY_MAX_BYTES
    },
    { message: "Entry data payload exceeds 64 KiB" }
  )

export type ExportEntryItem = z.infer<typeof exportEntryItemSchema>

// ── Export Manifest ──────────────────────────────────────────────────────────

export const exportManifestSchema = z.object({
  exportVersion: z.number().int().min(1).max(EXPORT_FORMAT_VERSION),
  createdAt: z.string().datetime(),
  entries: z.array(exportEntryItemSchema).max(EXPORT_MAX_ENTRIES),
})

export type ExportManifest = z.infer<typeof exportManifestSchema>

// ── Audit Report & Quota Types ───────────────────────────────────────────────

export interface VaultUsage {
  entryCount: number
  maxEntries: number
  ciphertextBytes: number
  maxCiphertextBytes: number
  storageBytes: number
  maxStorageBytes: number
}

export interface BackupAuditReport {
  valid: boolean
  header: CipherHeader
  manifest: ExportManifest
  entryCount: number
  fileCount: number
  totalFileBytes: number
  issues: string[]
}

