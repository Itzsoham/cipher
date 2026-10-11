import { auth } from "@/lib/auth"
import { checkRateLimit } from "@/lib/rate-limit"
import { storage } from "@/lib/storage"
import { prisma } from "@cipher/db"
import { headers } from "next/headers"
import { z } from "zod"

const MAX_FILE_CIPHERTEXT_BYTES = 25 * 1024 * 1024 + 16 // 25 MB + 16 bytes tag
const MAX_USER_FILE_QUOTA_BYTES = 250 * 1024 * 1024 // 250 MiB total per user

const uploadFileItemSchema = z.object({
  entryId: z.string().uuid(),
  blobSize: z.number().int().min(17).max(MAX_FILE_CIPHERTEXT_BYTES),
  r2Key: z
    .string()
    .regex(/^u\/[^/]+\/[0-9a-fA-F-]{36}$/)
    .optional(),
})

const downloadFileItemSchema = z.object({
  entryId: z.string().uuid(),
})

const batchPresignSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("upload"),
    files: z.array(uploadFileItemSchema).min(1).max(50),
  }),
  z.object({
    action: z.literal("download"),
    files: z.array(downloadFileItemSchema).min(1).max(50),
  }),
])

export async function POST(req: Request) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) {
    return Response.json({ error: "Unauthorized" }, { status: 401 })
  }

  // 1. Dedicated rate limit: 10 batch presign requests / 5 minutes
  const rateCheck = await checkRateLimit({
    key: `batch-presign:${session.user.id}`,
    limit: 10,
    windowMs: 300_000,
  })
  if (!rateCheck.success) {
    return Response.json(
      { error: "Batch presign rate limit exceeded" },
      { status: 429 }
    )
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 })
  }

  const parsed = batchPresignSchema.safeParse(body)
  if (!parsed.success) {
    return Response.json(
      { error: "Invalid input", details: parsed.error.issues },
      { status: 400 }
    )
  }

  const { data } = parsed

  if (data.action === "upload") {
    // 2. Check cumulative quota for the entire upload batch
    const fileEntries = await prisma.vaultEntry.findMany({
      where: {
        userId: session.user.id,
        type: "file",
        blobSize: { not: null },
      },
      select: { blobSize: true },
    })

    const currentTotalBytes = fileEntries.reduce(
      (acc, e) => acc + (e.blobSize ?? 0),
      0
    )

    const batchTotalBytes = data.files.reduce((acc, f) => acc + f.blobSize, 0)

    if (currentTotalBytes + batchTotalBytes > MAX_USER_FILE_QUOTA_BYTES) {
      return Response.json(
        {
          error: "Storage quota exceeded",
          message: "Batch upload would exceed your 250 MiB file storage quota.",
        },
        { status: 413 }
      )
    }

    // 3. Generate presigned upload URLs for all files
    const results = await Promise.all(
      data.files.map(async (file) => {
        const expectedPrefix = `u/${session.user.id}/`
        const r2Key =
          file.r2Key && file.r2Key.startsWith(expectedPrefix)
            ? file.r2Key
            : `u/${session.user.id}/${crypto.randomUUID()}`

        const { uploadUrl } = await storage.getPresignedUploadUrl({
          key: r2Key,
          contentLength: file.blobSize,
          expiresInSeconds: 300,
        })

        return {
          entryId: file.entryId,
          r2Key,
          uploadUrl,
        }
      })
    )

    return Response.json({ files: results })
  }

  // data.action === "download"
  const entryIds = data.files.map((f) => f.entryId)
  const entries = await prisma.vaultEntry.findMany({
    where: {
      userId: session.user.id,
      id: { in: entryIds },
      type: "file",
      r2Key: { not: null },
    },
    select: {
      id: true,
      r2Key: true,
    },
  })

  const results = await Promise.all(
    entries.map(async (entry) => {
      const { downloadUrl } = await storage.getPresignedDownloadUrl({
        key: entry.r2Key!,
        expiresInSeconds: 300,
      })

      return {
        entryId: entry.id,
        downloadUrl,
      }
    })
  )

  return Response.json({ files: results })
}
