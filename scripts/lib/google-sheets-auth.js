/**
 * Google Sheets access token from a service account (JWT bearer flow).
 *
 * Reads GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL and GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY.
 * GitHub Secrets sometimes deliver the key with literal "\n", wrapping quotes or
 * no PEM headers, so the key is normalised first (same handling as fetch-resi.js).
 */

import { createPrivateKey, createSign } from 'crypto'

function parsePrivateKey(rawKey) {
  let key = rawKey.replace(/^["']|["']$/g, '').replace(/\\n/g, '\n').trim()
  if (!key.includes('-----BEGIN')) key = `-----BEGIN PRIVATE KEY-----\n${key}\n-----END PRIVATE KEY-----`
  const body = () => Buffer.from(key.replace(/-----[^-]+-----/g, '').replace(/\s/g, ''), 'base64')
  const attempts = [
    () => createPrivateKey({ key, format: 'pem' }),
    () => createPrivateKey({ key: body(), format: 'der', type: 'pkcs8' }),
    () => createPrivateKey({ key: body(), format: 'der', type: 'pkcs1' }),
  ]
  for (const attempt of attempts) {
    try { return attempt() } catch { /* try the next format */ }
  }
  throw new Error('Could not parse GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY')
}

export async function getSheetsToken() {
  const email = process.env.GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL
  const rawKey = process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY
  if (!email || !rawKey) {
    throw new Error('GOOGLE_SERVICE_ACCOUNT_CLIENT_EMAIL and GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY are required')
  }

  const now = Math.floor(Date.now() / 1000)
  const enc = obj => Buffer.from(JSON.stringify(obj)).toString('base64url')
  const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({
    iss: email,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token',
    exp: now + 3600,
    iat: now,
  })}`
  const signature = createSign('RSA-SHA256').update(unsigned).sign(parsePrivateKey(rawKey), 'base64url')

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${signature}`,
    }),
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok || !json.access_token) {
    throw new Error(`Google token request failed (${res.status}): ${json.error_description ?? json.error ?? res.statusText}`)
  }
  return json.access_token
}
