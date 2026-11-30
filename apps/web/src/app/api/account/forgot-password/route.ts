import { prisma } from "@cipher/db"
import { NextResponse } from "next/server"
import { z } from "zod"

import { auth } from "@/lib/auth"
import { checkRateLimit } from "@/lib/rate-limit"
import { email } from "@/lib/validation"

const bodySchema = z.object({ email })

export async function POST(request: Request) {
  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "unknown"
  const e2e = process.env.E2E === "1"

  const limitRes = await checkRateLimit({
    key: `forgot-password:${ip}`,
    limit: e2e ? 300 : 5,
    windowMs: 300_000,
  })
  if (!limitRes.success) {
    return NextResponse.json(
      { error: "Too many reset requests. Please wait a few minutes and try again." },
      { status: 429 }
    )
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 })
  }

  const parsed = bodySchema.safeParse(body)
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Enter a valid email address." },
      { status: 400 }
    )
  }

  const normalizedEmail = parsed.data.email
  const existingUser = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: { id: true },
  })

  if (!existingUser) {
    return NextResponse.json(
      { error: "No account found with that email address." },
      { status: 404 }
    )
  }

  await auth.api.requestPasswordReset({
    body: {
      email: normalizedEmail,
      redirectTo: "/reset-password",
    },
    headers: request.headers,
  })

  return NextResponse.json({ ok: true })
}
