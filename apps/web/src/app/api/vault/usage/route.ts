import { auth } from "@/lib/auth"
import { prisma } from "@cipher/db"
import { headers } from "next/headers"

const MAX_USER_ENTRIES = 5000
const MAX_TOTAL_CIPHERTEXT_BYTES = 20 * 1024 * 1024 // 20 MiB
const MAX_USER_FILE_QUOTA_BYTES = 250 * 1024 * 1024 // 250 MiB

export async function GET() {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) {
    return Response.json({ error: "Unauthorized" }, { status: 401 })
  }

  const entries = await prisma.vaultEntry.findMany({
    where: { userId: session.user.id },
    select: {
      type: true,
      encryptedData: true,
      blobSize: true,
    },
  })

  const entryCount = entries.length
  const ciphertextBytes = entries.reduce(
    (acc, e) => acc + e.encryptedData.length,
    0
  )
  const storageBytes = entries.reduce((acc, e) => acc + (e.blobSize ?? 0), 0)

  return Response.json({
    entryCount,
    maxEntries: MAX_USER_ENTRIES,
    ciphertextBytes,
    maxCiphertextBytes: MAX_TOTAL_CIPHERTEXT_BYTES,
    storageBytes,
    maxStorageBytes: MAX_USER_FILE_QUOTA_BYTES,
  })
}
