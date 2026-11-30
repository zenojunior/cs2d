// Loads `ops/tournaments/.env` (git-ignored) into process.env, without ever
// printing a value. Variables already set in the environment win, so CI or a
// one-off `R2_ACCESS_KEY_ID=... node cli.mjs` works without the file.
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const OPS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..')
export const REPO_ROOT = join(OPS_DIR, '../..')

const envFile = join(OPS_DIR, '.env')
if (existsSync(envFile)) process.loadEnvFile(envFile)

export const PUBLIC_BASE = (process.env.R2_PUBLIC_BASE || 'https://replays.cs2d.app/').replace(/\/?$/, '/')
export const BUCKET = process.env.R2_BUCKET || 'cs2d-replays'

const CRED_VARS = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY']

export function hasCredentials() {
  return CRED_VARS.every((name) => process.env[name])
}

/** The R2 keys, or a clear error naming (never showing) what is missing. */
export function credentials() {
  const missing = CRED_VARS.filter((name) => !process.env[name])
  if (missing.length) {
    throw new Error(
      `missing ${missing.join(', ')}. Copy ops/tournaments/.env.example to ops/tournaments/.env and fill it in.`,
    )
  }
  return {
    accountId: process.env.R2_ACCOUNT_ID,
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
    bucket: BUCKET,
  }
}
