// Minimal client for R2's S3-compatible API (AWS Signature V4), so the scripts
// need no SDK. Keys come from env.mjs and are only used to sign requests; they
// are never logged or written anywhere.
import { createHash, createHmac } from 'node:crypto'
import { credentials } from './env.mjs'

const sha256 = (data) => createHash('sha256').update(data).digest('hex')
const hmac = (key, data) => createHmac('sha256', key).update(data).digest()

// RFC 3986 encoding per path segment, as SigV4 expects.
const encodeKey = (key) =>
  key
    .split('/')
    .map((seg) => encodeURIComponent(seg).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`))
    .join('/')

/**
 * SigV4 `authorization` header for a request. `headers` must hold every header
 * to sign, lowercase (host, x-amz-date, x-amz-content-sha256, ...). Exported
 * for the signature self-test.
 */
export function signRequest({ method, path, query = '', headers, payloadHash, region, accessKeyId, secretAccessKey }) {
  const amzDate = headers['x-amz-date']
  const day = amzDate.slice(0, 8)
  const scope = `${day}/${region}/s3/aws4_request`
  const names = Object.keys(headers).sort()
  const canonical = [
    method,
    path,
    query,
    names.map((n) => `${n}:${String(headers[n]).trim()}\n`).join(''),
    names.join(';'),
    payloadHash,
  ].join('\n')
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n')
  const kSigning = hmac(hmac(hmac(hmac(`AWS4${secretAccessKey}`, day), region), 's3'), 'aws4_request')
  const signature = createHmac('sha256', kSigning).update(toSign).digest('hex')
  return `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`
}

async function request(method, key, { body, headers = {}, query = '' } = {}) {
  const { accountId, accessKeyId, secretAccessKey, bucket } = credentials()
  const host = `${accountId}.r2.cloudflarestorage.com`
  const path = `/${bucket}/${encodeKey(key)}`
  const payloadHash = sha256(body ?? '')
  const signed = {
    ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)])),
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': new Date().toISOString().replace(/[-:]|\.\d{3}/g, ''),
  }
  const authorization = signRequest({ method, path, query, headers: signed, payloadHash, region: 'auto', accessKeyId, secretAccessKey })
  const { host: _host, ...sent } = signed
  return fetch(`https://${host}${path}${query ? `?${query}` : ''}`, {
    method,
    headers: { ...sent, authorization },
    body: body ?? undefined,
  })
}

async function fail(res, what) {
  const text = await res.text().catch(() => '')
  const code = text.match(/<Code>([^<]+)<\/Code>/)?.[1]
  throw new Error(`R2 ${what}: HTTP ${res.status}${code ? ` (${code})` : ''}`)
}

/** Uploads an object. `body` is a Buffer or string. */
export async function putObject(key, body, { contentType, cacheControl } = {}) {
  const headers = {}
  if (contentType) headers['content-type'] = contentType
  if (cacheControl) headers['cache-control'] = cacheControl
  const res = await request('PUT', key, { body, headers })
  if (!res.ok) await fail(res, `PUT ${key}`)
}

/** The object's bytes, or null when it does not exist. */
export async function getObject(key) {
  const res = await request('GET', key)
  if (res.status === 404) return null
  if (!res.ok) await fail(res, `GET ${key}`)
  return Buffer.from(await res.arrayBuffer())
}

/** Whether the object exists (and its size). */
export async function headObject(key) {
  const res = await request('HEAD', key)
  if (res.status === 404) return null
  if (!res.ok) await fail(res, `HEAD ${key}`)
  return { size: Number(res.headers.get('content-length') ?? 0) }
}

/** Lists up to `max` object keys under `prefix` (ListObjectsV2). Read-only. */
export async function listObjects(prefix = '', max = 1000) {
  const enc = (v) => encodeURIComponent(v).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
  // SigV4 wants the query sorted by name.
  const query = [`list-type=2`, `max-keys=${max}`, ...(prefix ? [`prefix=${enc(prefix)}`] : [])].sort().join('&')
  const res = await request('GET', '', { query })
  if (!res.ok) await fail(res, `LIST ${prefix || '/'}`)
  const xml = await res.text()
  return [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1])
}
