import { prisma } from "@cipher/db"
import { betterAuth } from "better-auth"
import { prismaAdapter } from "better-auth/adapters/prisma"
import { APIError } from "better-auth/api"
import { nextCookies } from "better-auth/next-js"
import { twoFactor } from "better-auth/plugins"

import { sendMail } from "@/lib/mailer"

function signupAllowlist() {
  return new Set(
    (process.env.SIGNUP_ALLOWLIST ?? "")
      .split(",")
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean)
  )
}

// The Playwright suite runs every test from 127.0.0.1, so the per-IP limiter
// counts the whole suite as one attacker. E2E raises the ceilings instead of
// disabling the limiter, so the rate-limit code path still runs.
const e2e = process.env.E2E === "1"
const rate = (max: number) => (e2e ? { window: 60, max: max * 100 } : { window: 60, max })
const rateLong = (max: number) =>
  e2e ? { window: 300, max: max * 100 } : { window: 300, max }

function getTrustedOrigins(): string[] {
  const origins = new Set<string>()
  const addOrigin = (val?: string) => {
    if (!val) return
    const trimmed = val.trim().replace(/\/+$/, "")
    if (!trimmed) return
    origins.add(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`)
  }
  addOrigin(process.env.BETTER_AUTH_URL)
  addOrigin(process.env.VERCEL_URL)
  addOrigin(process.env.VERCEL_BRANCH_URL)
  addOrigin(process.env.VERCEL_PROJECT_PRODUCTION_URL)
  return Array.from(origins)
}

export const auth = betterAuth({
  appName: "Cipher",
  trustedOrigins: getTrustedOrigins(),
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 12,
    requireEmailVerification: true,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      await sendMail({
        to: user.email,
        subject: "Reset your Cipher password",
        text: `Reset your account password: ${url}\n\nThis does not change your master password or your vault.`,
        url,
      })
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: false,
    sendVerificationEmail: async ({ user, url }) => {
      await sendMail({
        to: user.email,
        subject: "Verify your Cipher email",
        text: `Verify your email address: ${url}`,
        url,
      })
    },
  },
  databaseHooks: {
    user: {
      create: {
        // S1: sign-up is limited to SIGNUP_ALLOWLIST, enforced on the server.
        before: async (user) => {
          if (!signupAllowlist().has(user.email.toLowerCase())) {
            throw new APIError("FORBIDDEN", {
              message: "Sign-up is not open for this email.",
            })
          }
          return { data: user }
        },
      },
    },
  },
  rateLimit: {
    enabled: true,
    // In-memory storage does not survive serverless cold starts.
    storage: "database",
    customRules: {
      "/sign-in/*": rate(5),
      "/two-factor/*": rate(5),
      "/request-password-reset": rateLong(3),
      "/send-verification-email": rateLong(3),
    },
  },
  plugins: [twoFactor({ issuer: "Cipher" }), nextCookies()],
})
