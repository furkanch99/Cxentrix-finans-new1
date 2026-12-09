// Kuveyt Türk API icin ortak yardimcilar.
//
// ENV (Vercel Project Settings -> Environment Variables):
//   KT_CLIENT_ID          - developer portal'dan
//   KT_CLIENT_SECRET      - developer portal'dan
//   KT_PRIVATE_KEY        - PEM formatinda, \n karakterleri \\n olarak yaz
//   KT_REDIRECT_URI       - https://cxentrix-finans-new1.vercel.app/kt-callback
//   KT_IDENTITY_URL       - https://prep-identity.kuveytturk.com.tr  (prep icin)
//   KT_GATEWAY_URL        - https://prep-gateway.kuveytturk.com.tr   (prep icin)
//   KT_SCOPE              - accounts (bosluk ayirarak birden fazla)
//   SUPABASE_URL          - frontend ile ayni URL
//   SUPABASE_SERVICE_KEY  - service_role secret; sadece burada kullanilir

import crypto from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

export function env(name, required = true) {
  const v = process.env[name]
  if (!v && required) throw new Error(`Env variable missing: ${name}`)
  if (typeof v !== 'string') return v
  // Vercel bazen ayni env'i cesitli ortamlar icin kurarken degerleri \n ile
  // birlestirebiliyor. Tek-satir degerleri icin ilk satiri al, trim et.
  // KT_PRIVATE_KEY cok satirli — ozel durum: ona dokunma.
  if (name === 'KT_PRIVATE_KEY') return v
  const lines = v.split(/\r?\n/).map(s => s.trim()).filter(Boolean)
  // Hepsi aynı mı? Ozdeş tekrarlarsa tek al. Farklıysa da ilk satır.
  const unique = Array.from(new Set(lines))
  return unique[0] || v.trim()
}

export function supabaseAdmin() {
  return createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_KEY'), {
    auth: { persistSession: false }
  })
}

// Signature algoritmasi dokumanda tam yazilmamis — 3 yaklasim denenebilir.
// En yaygin: RSA-SHA256(path) base64. Calismazsa diger iki varyant asagida.
//
// Private key env'de ham base64 (PEM header yok) ya da escape'li gelebilir;
// her iki durumda da calisacak sekilde normalize et.
function loadPrivateKey() {
  let pem = env('KT_PRIVATE_KEY').trim()
  if (!pem.includes('\n')) pem = pem.replace(/\\n/g, '\n')

  // Header varsa oldugu gibi birak
  if (pem.includes('BEGIN')) return pem

  // Header yok — ham base64 olarak gelmis. 64 karakterlik satirlara sar,
  // hem PKCS#1 hem PKCS#8 header'larini dene.
  const body = pem.replace(/\s/g, '')
  const wrapped = body.match(/.{1,64}/g).join('\n')

  const pkcs1 = `-----BEGIN RSA PRIVATE KEY-----\n${wrapped}\n-----END RSA PRIVATE KEY-----\n`
  try { crypto.createPrivateKey(pkcs1); return pkcs1 } catch {}

  const pkcs8 = `-----BEGIN PRIVATE KEY-----\n${wrapped}\n-----END PRIVATE KEY-----\n`
  try { crypto.createPrivateKey(pkcs8); return pkcs8 } catch {}

  throw new Error('KT_PRIVATE_KEY parse failed in both PKCS#1 and PKCS#8 formats')
}

export function signPath(path) {
  // Varyant 1: sadece path imzala
  const key = loadPrivateKey()
  const sig = crypto.sign('RSA-SHA256', Buffer.from(path, 'utf8'), key)
  return sig.toString('base64')
}

export function signMethodPath(method, path) {
  // Varyant 2: "GET /path"
  const key = loadPrivateKey()
  const payload = `${method.toUpperCase()} ${path}`
  const sig = crypto.sign('RSA-SHA256', Buffer.from(payload, 'utf8'), key)
  return sig.toString('base64')
}

export function signFull(method, path, query = '') {
  // Varyant 3: method + path + query
  const key = loadPrivateKey()
  const payload = `${method.toUpperCase()}${path}${query || ''}`
  const sig = crypto.sign('RSA-SHA256', Buffer.from(payload, 'utf8'), key)
  return sig.toString('base64')
}

// Varyant 4 (resmi KT dokumanina gore):
//   SHA256RSA(privateKey, accessToken + queryString)
//   GET icin query string '?' karakteri dahil edilir
export function signTokenQuery(accessToken, query = '') {
  const key = loadPrivateKey()
  const payload = String(accessToken || '') + String(query || '')
  const sig = crypto.sign('RSA-SHA256', Buffer.from(payload, 'utf8'), key)
  return sig.toString('base64')
}

// OAuth akisi

export function buildAuthorizeUrl(state) {
  const u = new URL(env('KT_IDENTITY_URL') + '/connect/authorize')
  u.searchParams.set('response_type', 'code')
  u.searchParams.set('client_id', env('KT_CLIENT_ID'))
  u.searchParams.set('redirect_uri', env('KT_REDIRECT_URI'))
  u.searchParams.set('scope', env('KT_SCOPE'))
  if (state) u.searchParams.set('state', state)
  return u.toString()
}

export async function exchangeCodeForToken(code) {
  const body = new URLSearchParams({
    grant_type:   'authorization_code',
    code,
    redirect_uri: env('KT_REDIRECT_URI'),
  })
  const basic = Buffer.from(`${env('KT_CLIENT_ID')}:${env('KT_CLIENT_SECRET')}`).toString('base64')
  const res = await fetch(env('KT_IDENTITY_URL') + '/connect/token', {
    method: 'POST',
    headers: {
      'Content-Type':  'application/x-www-form-urlencoded',
      'Authorization': `Basic ${basic}`,
    },
    body,
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`Token exchange failed: ${res.status} ${text}`)
  return JSON.parse(text)
}

export async function refreshAccessToken(refreshToken) {
  const body = new URLSearchParams({
    grant_type:    'refresh_token',
    refresh_token: refreshToken,
  })
  const basic = Buffer.from(`${env('KT_CLIENT_ID')}:${env('KT_CLIENT_SECRET')}`).toString('base64')
  const res = await fetch(env('KT_IDENTITY_URL') + '/connect/token', {
    method: 'POST',
    headers: {
      'Content-Type':  'application/x-www-form-urlencoded',
      'Authorization': `Basic ${basic}`,
    },
    body,
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`Refresh failed: ${res.status} ${text}`)
  return JSON.parse(text)
}

// API cagrisi. GET endpoint icin. Hangi signature varyanti kullanilacagi
// signVariant parametresi ile. Varsayilan 'tokenQuery' (KT dokumanina gore).
export async function callApi(path, accessToken, { signVariant = 'tokenQuery' } = {}) {
  const url = env('KT_GATEWAY_URL') + path
  const query = path.includes('?') ? path.slice(path.indexOf('?')) : ''
  const pathOnly = query ? path.slice(0, path.indexOf('?')) : path

  let signature
  if (signVariant === 'tokenQuery')      signature = signTokenQuery(accessToken, query)
  else if (signVariant === 'path')        signature = signPath(path)
  else if (signVariant === 'pathOnly')    signature = signPath(pathOnly)
  else if (signVariant === 'methodPath')  signature = signMethodPath('GET', pathOnly)
  else if (signVariant === 'full')        signature = signFull('GET', pathOnly, query)
  else throw new Error(`Unknown signVariant: ${signVariant}`)

  const res = await fetch(url, {
    method: 'GET',
    headers: {
      'Accept':        'application/json',
      'Content-Type':  'application/json',
      'Authorization': `Bearer ${accessToken}`,
      'Signature':     signature,
    },
  })
  const text = await res.text()
  let body = null
  try { body = JSON.parse(text) } catch {}
  return { ok: res.ok, status: res.status, text, body }
}

// Token'i DB'den al, expired ise refresh et.
export async function getValidToken(sb) {
  const { data, error } = await sb.from('kt_tokens').select('*').eq('id', 1).maybeSingle()
  if (error) throw error
  if (!data) throw new Error('Kuveyt Turk bagli degil — once /kt-callback ile baglan')
  if (!data.access_token) throw new Error('Kuveyt Turk access_token yok — yeniden bagan')

  const now = Date.now()
  const expiresAt = data.expires_at ? new Date(data.expires_at).getTime() : 0
  const isValid = expiresAt - 60_000 > now

  // Access token hala gecerli ise direkt kullan
  if (isValid) return data.access_token

  // Expired: refresh_token varsa yenile, yoksa kullaniciyi yeniden baglanmaya yolla
  if (!data.refresh_token) {
    throw new Error('Access token expired ve refresh_token yok — "Baglan" butonuna tekrar tikla')
  }

  const t = await refreshAccessToken(data.refresh_token)
  const newExpires = new Date(now + (t.expires_in || 3600) * 1000)
  const refreshToSave = t.refresh_token || data.refresh_token
  const { error: upErr } = await sb.from('kt_tokens').update({
    access_token:  t.access_token,
    refresh_token: refreshToSave,
    scope:         t.scope || data.scope,
    expires_at:    newExpires.toISOString(),
    updated_at:    new Date().toISOString(),
  }).eq('id', 1)
  if (upErr) throw upErr
  return t.access_token
}
