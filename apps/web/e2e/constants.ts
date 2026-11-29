import path from "node:path"

export const MAIL_DIR = path.resolve(import.meta.dirname, "../.mail/e2e")

// Every e2e account uses this domain so global setup can delete them.
export const E2E_DOMAIN = "e2e.test"

export const users = {
  verify: `verify@${E2E_DOMAIN}`,
  unverified: `unverified@${E2E_DOMAIN}`,
  signOut: `sign-out@${E2E_DOMAIN}`,
  reset: `reset@${E2E_DOMAIN}`,
  twoFactor: `two-factor@${E2E_DOMAIN}`,
  stranger: `stranger@${E2E_DOMAIN}`,
  vault: `vault@${E2E_DOMAIN}`,
  vaultRecover: `vault-recover@${E2E_DOMAIN}`,
  vaultEntries: `vault-entries@${E2E_DOMAIN}`,
  vaultFiles: `vault-files@${E2E_DOMAIN}`,
  backupUserA: `backup-a@${E2E_DOMAIN}`,
  backupUserB: `backup-b@${E2E_DOMAIN}`,
  clipboard: `clipboard@${E2E_DOMAIN}`,
  clipboardOverwrite: `clipboard-overwrite@${E2E_DOMAIN}`,
}

export const E2E_ALLOWLIST = [
  users.verify,
  users.unverified,
  users.signOut,
  users.reset,
  users.twoFactor,
  users.vault,
  users.vaultRecover,
  users.vaultEntries,
  users.vaultFiles,
  users.backupUserA,
  users.backupUserB,
  users.clipboard,
  users.clipboardOverwrite,
]

export const PASSWORD = "correct-horse-battery-1"
export const NEW_PASSWORD = "another-long-password-2"
export const MASTER_PASSWORD = "master-horse-battery-99!"
export const NEW_MASTER_PASSWORD = "brand-new-master-secret-77!"

