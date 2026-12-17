"use client"

import {
  deriveRecoveryKek,
  importKek,
  unwrapVaultKey,
  validateKdfParams,
  wrapVaultKey,
} from "@cipher/crypto"
import type { SerializedVaultConfig } from "@/contexts/vault-context"
import { bytesToBase64, base64ToBytes } from "./base64"
import { hexToBytes } from "./hex"
import { deriveKeyWithWorker } from "./worker-client"

const DB_NAME = "cipher-device-unlock"
const STORE_NAME = "biometric_wraps"
const DB_VERSION = 1

/** 48-hour trusted device window before requiring Master Password again. */
export const BIOMETRIC_TTL_MS = 48 * 60 * 60 * 1000

export interface StoredBiometricWrap {
  userId: string
  credentialId: string
  prfSalt: string
  hkdfSalt: string
  wrappedKey: string
  iv: string
  createdAt: number
  expiresAt: number
}

export interface BiometricStatus {
  enrolled: boolean
  expired?: boolean
  expiresAt?: number
  remainingHours?: number
}

function openDeviceDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "userId" })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error("IndexedDB unavailable"))
  })
}

async function readRecord(userId: string): Promise<StoredBiometricWrap | null> {
  if (typeof window === "undefined" || !window.indexedDB) return null
  const db = await openDeviceDb()
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly")
      const store = tx.objectStore(STORE_NAME)
      const req = store.get(userId)
      req.onsuccess = () =>
        resolve((req.result as StoredBiometricWrap | undefined) ?? null)
      req.onerror = () => reject(req.error)
    })
  } finally {
    db.close()
  }
}

async function writeRecord(record: StoredBiometricWrap): Promise<void> {
  const db = await openDeviceDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite")
      const store = tx.objectStore(STORE_NAME)
      const req = store.put(record)
      req.onsuccess = () => resolve()
      req.onerror = () => reject(req.error)
    })
  } finally {
    db.close()
  }
}

export async function clearBiometricUnlock(userId: string): Promise<void> {
  if (typeof window === "undefined" || !window.indexedDB) return
  const db = await openDeviceDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite")
      const store = tx.objectStore(STORE_NAME)
      const req = store.delete(userId)
      req.onsuccess = () => resolve()
      req.onerror = () => reject(req.error)
    })
  } finally {
    db.close()
  }
}

export async function isBiometricSupported(): Promise<boolean> {
  if (
    typeof window === "undefined" ||
    !window.PublicKeyCredential ||
    !window.indexedDB
  ) {
    return false
  }
  try {
    if (
      typeof PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable ===
      "function"
    ) {
      return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()
    }
    return true
  } catch {
    return false
  }
}

export async function getBiometricStatus(
  userId: string
): Promise<BiometricStatus> {
  try {
    const rec = await readRecord(userId)
    if (!rec) return { enrolled: false }
    const now = Date.now()
    if (now >= rec.expiresAt) {
      await clearBiometricUnlock(userId)
      return { enrolled: false, expired: true }
    }
    const remainingHours = Math.max(
      1,
      Math.ceil((rec.expiresAt - now) / (60 * 60 * 1000))
    )
    return {
      enrolled: true,
      expiresAt: rec.expiresAt,
      remainingHours,
    }
  } catch {
    return { enrolled: false }
  }
}

type PrfExtensionResults = AuthenticationExtensionsClientOutputs & {
  prf?: {
    enabled?: boolean
    results?: {
      first?: ArrayBuffer
    }
  }
}

function toArrayBuffer(u8: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(u8.byteLength)
  copy.set(u8)
  return copy.buffer
}

/**
 * Enrolls a WebAuthn passkey with PRF key derivation for this device,
 * wrapping the Vault Key under a PRF-derived KEK for 48 hours.
 */
export async function enrollBiometricUnlock({
  userId,
  userEmail,
  masterPassword,
  config,
}: {
  userId: string
  userEmail: string
  masterPassword: string
  config: SerializedVaultConfig
}): Promise<BiometricStatus> {
  if (!(await isBiometricSupported())) {
    throw new Error(
      "Biometric / passkey authentication is not available in this browser."
    )
  }

  // 1. Verify master password & unwrap VK as short-lived extractable
  const salt = hexToBytes(config.kdfSalt)
  validateKdfParams({
    algorithm: config.kdfAlgorithm,
    memoryCost: config.kdfMemoryKiB,
    timeCost: config.kdfIterations,
    parallelism: config.kdfParallelism,
    salt,
  })
  const kekRaw = await deriveKeyWithWorker({
    password: masterPassword,
    salt,
    iterations: config.kdfIterations,
    memorySize: config.kdfMemoryKiB,
    parallelism: config.kdfParallelism,
    hashLength: 32,
  })
  const kekMaster = await importKek(kekRaw)

  let extractableVk: CryptoKey
  try {
    extractableVk = await unwrapVaultKey({
      wrappedKey: hexToBytes(config.masterWrappedKey),
      iv: hexToBytes(config.masterWrapIv),
      kek: kekMaster,
      mode: "master",
      userId,
      extractable: true,
    })
  } catch {
    throw new Error("Incorrect master password.")
  }

  // 2. Create WebAuthn credential requesting the PRF extension
  const challenge = crypto.getRandomValues(new Uint8Array(32))
  const userIdBytes = new TextEncoder().encode(userId)

  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: toArrayBuffer(challenge),
      rp: {
        name: "Cipher Vault",
        id: window.location.hostname,
      },
      user: {
        id: toArrayBuffer(userIdBytes),
        name: userEmail,
        displayName: userEmail,
      },
      pubKeyCredParams: [
        { alg: -7, type: "public-key" },
        { alg: -257, type: "public-key" },
      ],
      authenticatorSelection: {
        userVerification: "required",
        residentKey: "preferred",
      },
      extensions: {
        prf: {},
      } as AuthenticationExtensionsClientInputs,
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null

  if (!cred) {
    throw new Error("Passkey registration was cancelled.")
  }

  const createExt = cred.getClientExtensionResults() as PrfExtensionResults
  if (!createExt.prf?.enabled) {
    throw new Error(
      "This browser or device authenticator does not support WebAuthn PRF key derivation. Master password unlock remains active."
    )
  }

  // 3. Evaluate PRF with a fresh 32-byte salt to obtain 32-byte secret output
  const prfSalt = crypto.getRandomValues(new Uint8Array(32))
  const assertionChallenge = crypto.getRandomValues(new Uint8Array(32))

  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: toArrayBuffer(assertionChallenge),
      allowCredentials: [
        {
          id: cred.rawId,
          type: "public-key",
        },
      ],
      userVerification: "required",
      extensions: {
        prf: {
          eval: {
            first: toArrayBuffer(prfSalt),
          },
        },
      } as AuthenticationExtensionsClientInputs,
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null

  if (!assertion) {
    throw new Error("Biometric verification was cancelled.")
  }

  const getExt = assertion.getClientExtensionResults() as PrfExtensionResults
  const prfFirst = getExt.prf?.results?.first
  if (!prfFirst || prfFirst.byteLength < 32) {
    throw new Error(
      "Authenticator did not return PRF key material. Master password unlock remains active."
    )
  }

  // 4. Derive KEK_bio via HKDF-SHA256 and wrap VK
  const hkdfSalt = crypto.getRandomValues(new Uint8Array(32))
  const kekBioBytes = await deriveRecoveryKek(new Uint8Array(prfFirst), hkdfSalt)
  const kekBio = await importKek(kekBioBytes)
  const wrapped = await wrapVaultKey(extractableVk, kekBio, "biometric", userId)

  const now = Date.now()
  const expiresAt = now + BIOMETRIC_TTL_MS

  await writeRecord({
    userId,
    credentialId: bytesToBase64(new Uint8Array(cred.rawId)),
    prfSalt: bytesToBase64(prfSalt),
    hkdfSalt: bytesToBase64(hkdfSalt),
    wrappedKey: bytesToBase64(wrapped.wrappedKey),
    iv: bytesToBase64(wrapped.iv),
    createdAt: now,
    expiresAt,
  })

  return {
    enrolled: true,
    expiresAt,
    remainingHours: 48,
  }
}

/**
 * Unlocks the vault using the enrolled WebAuthn PRF passkey on this device.
 * Returns a non-extractable session CryptoKey.
 */
export async function unlockWithBiometricPasskey(
  userId: string
): Promise<CryptoKey> {
  const rec = await readRecord(userId)
  if (!rec) {
    throw new Error("Biometric unlock is not set up on this device.")
  }
  if (Date.now() >= rec.expiresAt) {
    await clearBiometricUnlock(userId)
    throw new Error(
      "48-hour biometric trust expired. Please unlock with your master password."
    )
  }

  const challenge = crypto.getRandomValues(new Uint8Array(32))
  const credIdBytes = base64ToBytes(rec.credentialId)
  const prfSaltBytes = base64ToBytes(rec.prfSalt)

  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: toArrayBuffer(challenge),
      allowCredentials: [
        {
          id: toArrayBuffer(credIdBytes),
          type: "public-key",
        },
      ],
      userVerification: "required",
      extensions: {
        prf: {
          eval: {
            first: toArrayBuffer(prfSaltBytes),
          },
        },
      } as AuthenticationExtensionsClientInputs,
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null

  if (!assertion) {
    throw new Error("Biometric verification was cancelled.")
  }

  const ext = assertion.getClientExtensionResults() as PrfExtensionResults
  const prfFirst = ext.prf?.results?.first
  if (!prfFirst || prfFirst.byteLength < 32) {
    throw new Error("Biometric key derivation failed. Use your master password.")
  }

  const hkdfSalt = base64ToBytes(rec.hkdfSalt)
  const kekBioBytes = await deriveRecoveryKek(new Uint8Array(prfFirst), hkdfSalt)
  const kekBio = await importKek(kekBioBytes)

  return unwrapVaultKey({
    wrappedKey: base64ToBytes(rec.wrappedKey),
    iv: base64ToBytes(rec.iv),
    kek: kekBio,
    mode: "biometric",
    userId,
    extractable: false,
  })
}
