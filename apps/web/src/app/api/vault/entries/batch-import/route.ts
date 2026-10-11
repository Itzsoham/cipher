import { auth } from "@/lib/auth"
import { checkRateLimit } from "@/lib/rate-limit"
import { storage } from "@/lib/storage"
import { AES_GCM_IV_BYTES } from "@cipher/crypto"
import { prisma } from "@cipher/db"
import { headers } from "next/headers"
import { z } from "zod"

const MAX_USER_ENTRIES = 5000
const MAX_TOTAL_CIPHERTEXT_BYTES = 20 * 1024 * 1024 // 20 MiB
const MAX_ENTRY_CIPHERTEXT_BYTES = 64 * 1024 // 64 KiB
const MAX_BASE64_LENGTH = Math.ceil(MAX_ENTRY_CIPHERTEXT_BYTES / 3) * 4 + 4
const MAX_FILE_CIPHERTEXT_BYTES = 25 * 1024 * 1024 + 16 // 25 MB + 16 bytes tag
const MAX_USER_FILE_QUOTA_BYTES = 250 * 1024 * 1024 // 250 MiB

const baseEntryFields = {
  id: z.string().uuid(),
  encryptedData: z
    .string()
    .min(1)
    .max(MAX_BASE64_LENGTH)
    .refine(
      (val) => {
        try {
          const buf = Buffer.from(val, "base64")
          return buf.length <= MAX_ENTRY_CIPHERTEXT_BYTES
        } catch {
          return false
        }
      },
      { message: "encryptedData exceeds 64 KiB" }
    ),
  iv: z
    .string()
    .length(
      AES_GCM_IV_BYTES * 2,
      `iv must be ${AES_GCM_IV_BYTES * 2} hex characters`
    )
    .regex(/^[0-9a-fA-F]+$/),
  cryptoVersion: z.number().int().positive().default(1),
  vaultKeyVersion: z.number().int().positive().default(1),
}

const fileFields = z.object({
  type: z.literal("file"),
  r2Key: z
    .string()
    .regex(/^u\/[^/]+\/[0-9a-fA-F-]{36}$/, "Invalid r2Key format"),
  blobIv: z
    .string()
    .length(
      AES_GCM_IV_BYTES * 2,
      `blobIv must be ${AES_GCM_IV_BYTES * 2} hex characters`
    )
    .regex(/^[0-9a-fA-F]+$/),
  blobSize: z.number().int().min(17).max(MAX_FILE_CIPHERTEXT_BYTES),
})

const passwordOrNoteFields = z.object({
  type: z.enum(["password", "secure_note"]),
  r2Key: z.undefined().optional(),
  blobIv: z.undefined().optional(),
  blobSize: z.undefined().optional(),
})

const batchImportEntrySchema = z.discriminatedUnion("type", [
  z.object({ ...baseEntryFields, ...fileFields.shape }),
  z.object({ ...baseEntryFields, ...passwordOrNoteFields.shape }),
])

const batchImportSchema = z.object({
  entries: z.array(batchImportEntrySchema).min(1).max(100),
})

export async function POST(req: Request) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) {
    return Response.json({ error: "Unauthorized" }, { status: 401 })
  }

  // 1. Dedicated rate limit: 10 batch import requests / 5 minutes
  const rateCheck = await checkRateLimit({
    key: `batch-import:${session.user.id}`,
    limit: 10,
    windowMs: 300_000,
  })
  if (!rateCheck.success) {
    return Response.json(
      { error: "Batch import rate limit exceeded" },
      { status: 429 }
    )
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const parsed = batchImportSchema.safeParse(body)
  if (!parsed.success) {
    return Response.json(
      { error: "Invalid input", details: parsed.error.issues },
      { status: 400 }
    )
  }

  const { entries } = parsed.data

  // 2. Storage & Ownership verification for all file entries
  const expectedPrefix = `u/${session.user.id}/`
  for (const entry of entries) {
    if (entry.type === "file") {
      if (!entry.r2Key.startsWith(expectedPrefix)) {
        return Response.json(
          { error: "Forbidden: r2Key does not belong to session user" },
          { status: 403 }
        )
      }

      const head = await storage.headObject(entry.r2Key)
      if (!head.exists) {
        return Response.json(
          {
            error: `Storage object not found for ${entry.r2Key}. Upload may have failed.`,
          },
          { status: 422 }
        )
      }

      if (head.contentLength !== entry.blobSize) {
        return Response.json(
          {
            error: `Storage size mismatch for ${entry.r2Key}: declared ${entry.blobSize} bytes, but stored object is ${head.contentLength} bytes.`,
          },
          { status: 422 }
        )
      }
    }
  }

  // 3. Pre-calculate incoming batch payload sizes
  let incomingCiphertextBytes = 0
  let incomingFileBytes = 0

  for (const entry of entries) {
    const buf = Buffer.from(entry.encryptedData, "base64")
    incomingCiphertextBytes += buf.length
    if (entry.type === "file" && entry.blobSize) {
      incomingFileBytes += entry.blobSize
    }
  }

  // 4. Atomic transaction with combined quota verification
  try {
    const result = await prisma.$transaction(async (tx) => {
      // A. Entry count quota check
      const currentCount = await tx.vaultEntry.count({
        where: { userId: session.user.id },
      })
      if (currentCount + entries.length > MAX_USER_ENTRIES) {
        throw new Error("ENTRY_COUNT_EXCEEDED")
      }

      // B. Total ciphertext quota check
      const existingEntries = await tx.vaultEntry.findMany({
        where: { userId: session.user.id },
        select: { encryptedData: true },
      })
      const currentCiphertextBytes = existingEntries.reduce(
        (acc, curr) => acc + curr.encryptedData.length,
        0
      )
      if (
        currentCiphertextBytes + incomingCiphertextBytes >
        MAX_TOTAL_CIPHERTEXT_BYTES
      ) {
        throw new Error("CIPHERTEXT_QUOTA_EXCEEDED")
      }

      // C. Total file storage quota check
      if (incomingFileBytes > 0) {
        const existingFiles = await tx.vaultEntry.findMany({
          where: {
            userId: session.user.id,
            type: "file",
            blobSize: { not: null },
          },
          select: { blobSize: true },
        })
        const currentFileBytes = existingFiles.reduce(
          (acc, curr) => acc + (curr.blobSize ?? 0),
          0
        )
        if (currentFileBytes + incomingFileBytes > MAX_USER_FILE_QUOTA_BYTES) {
          throw new Error("FILE_QUOTA_EXCEEDED")
        }
      }

      // D. Insert entries atomically
      return await tx.vaultEntry.createMany({
        data: entries.map((entry) => ({
          id: entry.id,
          userId: session.user.id,
          type: entry.type,
          cryptoVersion: entry.cryptoVersion,
          vaultKeyVersion: entry.vaultKeyVersion,
          entryVersion: 1,
          encryptedData: new Uint8Array(
            Buffer.from(entry.encryptedData, "base64")
          ),
          iv: new Uint8Array(Buffer.from(entry.iv, "hex")),
          r2Key: entry.type === "file" ? entry.r2Key : null,
          blobIv:
            entry.type === "file"
              ? new Uint8Array(Buffer.from(entry.blobIv, "hex"))
              : null,
          blobSize: entry.type === "file" ? entry.blobSize : null,
        })),
      })
    })

    return Response.json({
      success: true,
      count: result.count,
    })
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "ENTRY_COUNT_EXCEEDED") {
        return Response.json(
          {
            error: "Entry quota exceeded",
            message:
              "Batch import would exceed the maximum limit of 5,000 entries.",
          },
          { status: 413 }
        )
      }
      if (error.message === "CIPHERTEXT_QUOTA_EXCEEDED") {
        return Response.json(
          {
            error: "Ciphertext quota exceeded",
            message:
              "Batch import would exceed the 20 MiB total ciphertext storage limit.",
          },
          { status: 413 }
        )
      }
      if (error.message === "FILE_QUOTA_EXCEEDED") {
        return Response.json(
          {
            error: "Storage quota exceeded",
            message:
              "Batch import would exceed your 250 MiB file storage quota.",
          },
          { status: 413 }
        )
      }
    }
    console.error("Batch import transaction error:", error)
    return Response.json({ error: "Failed to import entries" }, { status: 500 })
  }
}
