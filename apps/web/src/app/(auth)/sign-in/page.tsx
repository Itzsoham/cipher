import { safeNext } from "@/lib/validation"
import { SignInForm } from "./sign-in-form"

export default async function SignInPage({
  searchParams,
}: PageProps<"/sign-in">) {
  const params = await searchParams
  const one = (key: string) => {
    const value = params[key]
    return Array.isArray(value) ? value[0] : value
  }

  let notice: string | null = null
  let error: string | null = null
  if (one("error")) {
    error = "That link is invalid or has expired. Request a new one."
  } else if (one("verified")) {
    notice = "Email verified. You can sign in now."
  } else if (one("reset")) {
    notice = "Password updated. Sign in with your new password."
  }

  return <SignInForm next={safeNext(one("next"))} notice={notice} initError={error} />
}
