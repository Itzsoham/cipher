import { describe, expect, it } from "vitest"
import {
  AAD_LABEL_EXPORT_BLOB,
  AAD_LABEL_EXPORT_MANIFEST,
  EXPORT_FORMAT_VERSION,
  EXPORT_KDF_CEILING,
  EXPORT_KDF_DEFAULTS,
  EXPORT_KDF_FLOOR,
  decryptExportBlob,
  decryptExportManifest,
  encryptExportBlob,
  encryptExportManifest,
  exportBlobAad,
  exportManifestAad,
  importExportKey,
  validateExportKdfParams,
} from "../src"

describe("Phase 6: Backup & Export Cryptographic Primitives", () => {
  const dummySalt = new Uint8Array(16).fill(42)
  const dummyKeyBytes = new Uint8Array(32).fill(7)

  // ── AAD Tests ─────────────────────────────────────────────────────────────

  describe("Export AAD", () => {
    it("serializes exportManifestAad deterministically without userId", () => {
      const aad = exportManifestAad()
      const text = new TextDecoder().decode(aad)
      expect(text).toBe(JSON.stringify([AAD_LABEL_EXPORT_MANIFEST, EXPORT_FORMAT_VERSION]))
    })

    it("serializes exportBlobAad deterministically with blobExportId and no userId", () => {
      const aad = exportBlobAad("blob_0001")
      const text = new TextDecoder().decode(aad)
      expect(text).toBe(JSON.stringify([AAD_LABEL_EXPORT_BLOB, EXPORT_FORMAT_VERSION, "blob_0001"]))
    })

    it("rejects empty or invalid blobExportId in exportBlobAad", () => {
      expect(() => exportBlobAad("")).toThrow(TypeError)
      // @ts-expect-error test invalid types
      expect(() => exportBlobAad(null)).toThrow(TypeError)
    })
  })

  // ── KDF Parameter Validation Tests ────────────────────────────────────────

  describe("validateExportKdfParams", () => {
    it("accepts valid export KDF parameters matching defaults", () => {
      expect(() =>
        validateExportKdfParams({
          algorithm: "argon2id",
          memoryCost: EXPORT_KDF_DEFAULTS.memoryCost,
          timeCost: EXPORT_KDF_DEFAULTS.timeCost,
          parallelism: EXPORT_KDF_DEFAULTS.parallelism,
          salt: dummySalt,
        })
      ).not.toThrow()
    })

    it("rejects non-argon2id algorithms", () => {
      expect(() =>
        validateExportKdfParams({
          algorithm: "pbkdf2",
          memoryCost: EXPORT_KDF_DEFAULTS.memoryCost,
          timeCost: EXPORT_KDF_DEFAULTS.timeCost,
          parallelism: EXPORT_KDF_DEFAULTS.parallelism,
          salt: dummySalt,
        })
      ).toThrow(TypeError)
    })

    it("rejects salts of invalid length", () => {
      expect(() =>
        validateExportKdfParams({
          algorithm: "argon2id",
          memoryCost: EXPORT_KDF_DEFAULTS.memoryCost,
          timeCost: EXPORT_KDF_DEFAULTS.timeCost,
          parallelism: EXPORT_KDF_DEFAULTS.parallelism,
          salt: new Uint8Array(8),
        })
      ).toThrow(TypeError)
    })

    it("rejects memoryCost below floor (< 64 MiB)", () => {
      expect(() =>
        validateExportKdfParams({
          algorithm: "argon2id",
          memoryCost: EXPORT_KDF_FLOOR.memoryCost - 1,
          timeCost: 4,
          parallelism: 1,
          salt: dummySalt,
        })
      ).toThrow(/below the floor/)
    })

    it("rejects memoryCost above ceiling (> 256 MiB)", () => {
      expect(() =>
        validateExportKdfParams({
          algorithm: "argon2id",
          memoryCost: EXPORT_KDF_CEILING.memoryCost + 1,
          timeCost: 4,
          parallelism: 1,
          salt: dummySalt,
        })
      ).toThrow(/exceeds the ceiling/)
    })

    it("rejects timeCost below floor (< 3)", () => {
      expect(() =>
        validateExportKdfParams({
          algorithm: "argon2id",
          memoryCost: 65536,
          timeCost: 2,
          parallelism: 1,
          salt: dummySalt,
        })
      ).toThrow(/timeCost 2 is below/)
    })

    it("rejects timeCost above ceiling (> 10)", () => {
      expect(() =>
        validateExportKdfParams({
          algorithm: "argon2id",
          memoryCost: 65536,
          timeCost: 11,
          parallelism: 1,
          salt: dummySalt,
        })
      ).toThrow(/timeCost 11 exceeds/)
    })

    it("rejects parallelism below floor (< 1) or above ceiling (> 4)", () => {
      expect(() =>
        validateExportKdfParams({
          algorithm: "argon2id",
          memoryCost: 65536,
          timeCost: 3,
          parallelism: 0,
          salt: dummySalt,
        })
      ).toThrow(/parallelism 0 is below/)

      expect(() =>
        validateExportKdfParams({
          algorithm: "argon2id",
          memoryCost: 65536,
          timeCost: 3,
          parallelism: 5,
          salt: dummySalt,
        })
      ).toThrow(/parallelism 5 exceeds/)
    })
  })

  // ── Key Import & Encryption Roundtrips ────────────────────────────────────

  describe("importExportKey and manifest encryption", () => {
    it("rejects raw key bytes of length != 32", async () => {
      await expect(importExportKey(new Uint8Array(16))).rejects.toThrow(RangeError)
    })

    it("encrypts and decrypts export manifest round-trip", async () => {
      const key = await importExportKey(dummyKeyBytes)
      const manifestJson = JSON.stringify({
        exportVersion: 1,
        entries: [{ exportId: "entry_1", type: "password", data: { title: "Test" } }],
      })

      const container = await encryptExportManifest(manifestJson, key)
      // Must have at least 12 bytes IV + 16 bytes tag + plaintext
      expect(container.byteLength).toBeGreaterThanOrEqual(12 + 16 + manifestJson.length)

      const decrypted = await decryptExportManifest(container, key)
      expect(decrypted).toBe(manifestJson)
    })

    it("fails decryption when manifest container is truncated", async () => {
      const key = await importExportKey(dummyKeyBytes)
      const truncated = new Uint8Array(20) // < 28 bytes
      await expect(decryptExportManifest(truncated, key)).rejects.toThrow(RangeError)
    })

    it("fails decryption when manifest ciphertext or tag is modified", async () => {
      const key = await importExportKey(dummyKeyBytes)
      const manifestJson = '{"test":true}'
      const container = await encryptExportManifest(manifestJson, key)

      // Flip one bit in ciphertext
      const lastIdx = container.length - 1
      container[lastIdx] = (container[lastIdx] ?? 0) ^ 0x01
      await expect(decryptExportManifest(container, key)).rejects.toThrow()
    })

    it("fails decryption when format version in AAD does not match", async () => {
      const key = await importExportKey(dummyKeyBytes)
      const manifestJson = '{"test":true}'
      const container = await encryptExportManifest(manifestJson, key, 1)

      // Try decrypting with version 2 AAD
      await expect(decryptExportManifest(container, key, 2)).rejects.toThrow()
    })
  })

  describe("File blob export encryption", () => {
    it("encrypts and decrypts file blob round-trip with prepended IV", async () => {
      const key = await importExportKey(dummyKeyBytes)
      const fileBytes = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])

      const container = await encryptExportBlob(fileBytes, key, "blob_0001")
      expect(container.byteLength).toBe(12 + 10 + 16)

      const decrypted = await decryptExportBlob(container, key, "blob_0001", 10)
      expect(decrypted).toEqual(fileBytes)
    })

    it("fails decryption when blobExportId does not match AAD", async () => {
      const key = await importExportKey(dummyKeyBytes)
      const fileBytes = new Uint8Array([1, 2, 3])

      const container = await encryptExportBlob(fileBytes, key, "blob_0001")
      // Decrypting under different blobExportId must throw due to AAD MAC failure
      await expect(decryptExportBlob(container, key, "blob_0002", 3)).rejects.toThrow()
    })

    it("fails decryption when expected size does not match decrypted size", async () => {
      const key = await importExportKey(dummyKeyBytes)
      const fileBytes = new Uint8Array([1, 2, 3])

      const container = await encryptExportBlob(fileBytes, key, "blob_0001")
      await expect(decryptExportBlob(container, key, "blob_0001", 4)).rejects.toThrow(
        RangeError
      )
    })

    it("fails decryption on truncated blob container", async () => {
      const key = await importExportKey(dummyKeyBytes)
      const truncated = new Uint8Array(15)
      await expect(decryptExportBlob(truncated, key, "blob_0001")).rejects.toThrow(
        RangeError
      )
    })
  })
})
