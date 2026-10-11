import { describe, expect, it } from "vitest"
import {
  cipherHeaderSchema,
  exportManifestSchema,
  exportPasswordEntryDataSchema,
} from "@/lib/vault/backup-types"
import { zipSync, unzipSync } from "fflate"
import {
  encryptExportBlob,
  encryptExportManifest,
  importExportKey,
} from "@cipher/crypto"

describe("Phase 6: Backup Engine & Schema Hardening", () => {
  const dummyKeyBytes = new Uint8Array(32).fill(9)

  describe("Manifest Schema Validation & Security Guards", () => {
    it("accepts valid password entry with https URL", () => {
      const validEntry = {
        title: "Test",
        username: "user",
        password: "secret-password",
        url: "https://example.com/login",
      }
      expect(exportPasswordEntryDataSchema.safeParse(validEntry).success).toBe(
        true
      )
    })

    it("accepts valid password entry with http URL", () => {
      const validEntry = {
        title: "Test",
        username: "user",
        password: "secret-password",
        url: "http://localhost:3000",
      }
      expect(exportPasswordEntryDataSchema.safeParse(validEntry).success).toBe(
        true
      )
    })

    it("rejects javascript: URL in password entry (stored XSS defense)", () => {
      const hostileEntry = {
        title: "Test",
        username: "user",
        password: "secret-password",
        url: "javascript:alert(1)",
      }
      const parsed = exportPasswordEntryDataSchema.safeParse(hostileEntry)
      expect(parsed.success).toBe(false)
    })

    it("rejects data: URL in password entry", () => {
      const hostileEntry = {
        title: "Test",
        username: "user",
        password: "secret-password",
        url: "data:text/html,<script>alert(1)</script>",
      }
      const parsed = exportPasswordEntryDataSchema.safeParse(hostileEntry)
      expect(parsed.success).toBe(false)
    })

    it("rejects file entry with directory traversal in fileName", () => {
      const manifest = {
        exportVersion: 1,
        createdAt: new Date().toISOString(),
        entries: [
          {
            exportId: "entry_0001",
            type: "file",
            data: {
              fileName: "../../../etc/passwd",
              mimeType: "text/plain",
              fileSize: 100,
            },
            blobExportId: "blob_0001",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
      }
      expect(exportManifestSchema.safeParse(manifest).success).toBe(false)
    })

    it("rejects file entry with size exceeding 25 MB limit", () => {
      const manifest = {
        exportVersion: 1,
        createdAt: new Date().toISOString(),
        entries: [
          {
            exportId: "entry_0001",
            type: "file",
            data: {
              fileName: "huge.bin",
              mimeType: "application/octet-stream",
              fileSize: 30 * 1024 * 1024,
            },
            blobExportId: "blob_0001",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
      }
      expect(exportManifestSchema.safeParse(manifest).success).toBe(false)
    })

    it("rejects entry data exceeding 64 KiB payload limit", () => {
      const hugeNote = "A".repeat(70 * 1024)
      const manifest = {
        exportVersion: 1,
        createdAt: new Date().toISOString(),
        entries: [
          {
            exportId: "entry_0001",
            type: "secure_note",
            data: {
              title: "Huge Note",
              notes: hugeNote,
            },
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
      }
      expect(exportManifestSchema.safeParse(manifest).success).toBe(false)
    })
  })

  describe("Cipher Header Schema", () => {
    it("accepts valid header matching argon2id specs", () => {
      const header = {
        format: "cipher-vault-export",
        version: 1,
        createdAt: new Date().toISOString(),
        kdf: {
          algorithm: "argon2id",
          salt: "a1b2c3d4e5f60718293a4b5c6d7e8f90",
          memoryKiB: 262144,
          iterations: 4,
          parallelism: 1,
        },
      }
      expect(cipherHeaderSchema.safeParse(header).success).toBe(true)
    })

    it("rejects header with unsupported format or out-of-bounds parameters", () => {
      const header = {
        format: "unsupported-export",
        version: 1,
        createdAt: new Date().toISOString(),
        kdf: {
          algorithm: "argon2id",
          salt: "a1b2c3d4e5f60718293a4b5c6d7e8f90",
          memoryKiB: 500000, // > 256 MiB ceiling
          iterations: 4,
          parallelism: 1,
        },
      }
      expect(cipherHeaderSchema.safeParse(header).success).toBe(false)
    })
  })

  describe("Store-mode Archive Assembly & Integrity", () => {
    it("packages and unzips encrypted manifest and blob cleanly", async () => {
      const exportKey = await importExportKey(dummyKeyBytes)

      const manifestPayload = JSON.stringify({
        exportVersion: 1,
        createdAt: new Date().toISOString(),
        entries: [
          {
            exportId: "entry_0001",
            type: "file",
            data: {
              fileName: "doc.txt",
              mimeType: "text/plain",
              fileSize: 5,
            },
            blobExportId: "blob_0001",
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ],
      })

      const manifestContainer = await encryptExportManifest(
        manifestPayload,
        exportKey
      )
      const blobContainer = await encryptExportBlob(
        new Uint8Array([1, 2, 3, 4, 5]),
        exportKey,
        "blob_0001"
      )

      const header = {
        format: "cipher-vault-export",
        version: 1,
        createdAt: new Date().toISOString(),
        kdf: {
          algorithm: "argon2id",
          salt: "a1b2c3d4e5f60718293a4b5c6d7e8f90",
          memoryKiB: 262144,
          iterations: 4,
          parallelism: 1,
        },
      }
      const headerBytes = new TextEncoder().encode(JSON.stringify(header))

      const zipBytes = zipSync({
        "cipher-header.json": [headerBytes, { level: 0 }],
        "manifest.json.enc": [manifestContainer, { level: 0 }],
        "blobs/blob_0001.enc": [blobContainer, { level: 0 }],
      })

      expect(zipBytes.byteLength).toBeGreaterThan(0)

      const unzipped = unzipSync(zipBytes)
      expect(unzipped["cipher-header.json"]).toBeDefined()
      expect(unzipped["manifest.json.enc"]).toBeDefined()
      expect(unzipped["blobs/blob_0001.enc"]).toBeDefined()
    })
  })
})
