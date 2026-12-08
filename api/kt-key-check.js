// GET /api/kt-key-check
// KT_PRIVATE_KEY'in formatini guvenli sekilde kontrol eder.
// Hem naive parse hem de production loadPrivateKey (auto-wrap) sonucunu gosterir.

import crypto from 'node:crypto'

export default async function handler(req, res) {
  const key = process.env.KT_PRIVATE_KEY || ''

  const info = {
    exists:              key.length > 0,
    length:              key.length,
    first30:             key.slice(0, 30),
    last30:              key.slice(-30),
    hasBeginRsa:         key.includes('BEGIN RSA PRIVATE KEY'),
    hasBeginPkcs8:       key.includes('BEGIN PRIVATE KEY'),
    hasBeginEc:          key.includes('BEGIN EC PRIVATE KEY'),
    hasEndPrivate:       key.includes('END PRIVATE KEY') || key.includes('END RSA PRIVATE KEY') || key.includes('END EC PRIVATE KEY'),
    hasEscapedNewlines:  key.includes('\\n'),
    hasRealNewlines:     key.includes('\n'),
    lineCount:           key.split('\n').length,
    naiveParseError:     null,
    autoWrap: {
      pkcs1: { ok: false, error: null, asymmetricKeyType: null },
      pkcs8: { ok: false, error: null, asymmetricKeyType: null },
    },
  }

  try {
    let pem = key
    if (!pem.includes('\n')) pem = pem.replace(/\\n/g, '\n')
    crypto.createPrivateKey(pem)
  } catch (e) {
    info.naiveParseError = String(e.message || e)
  }

  // Auto-wrap deneme
  const body = key.replace(/-----[^-]+-----/g, '').replace(/\s/g, '')
  const wrapped = body.match(/.{1,64}/g)?.join('\n') || ''

  try {
    const p1 = `-----BEGIN RSA PRIVATE KEY-----\n${wrapped}\n-----END RSA PRIVATE KEY-----\n`
    const k1 = crypto.createPrivateKey(p1)
    info.autoWrap.pkcs1.ok = true
    info.autoWrap.pkcs1.asymmetricKeyType = k1.asymmetricKeyType
  } catch (e) {
    info.autoWrap.pkcs1.error = String(e.message || e)
  }

  try {
    const p8 = `-----BEGIN PRIVATE KEY-----\n${wrapped}\n-----END PRIVATE KEY-----\n`
    const k8 = crypto.createPrivateKey(p8)
    info.autoWrap.pkcs8.ok = true
    info.autoWrap.pkcs8.asymmetricKeyType = k8.asymmetricKeyType
  } catch (e) {
    info.autoWrap.pkcs8.error = String(e.message || e)
  }

  res.status(200).json(info)
}
