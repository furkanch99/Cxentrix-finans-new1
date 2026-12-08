// GET /api/kt-key-check
// KT_PRIVATE_KEY'in formatini guvenli sekilde kontrol eder.
// Key icerigini acmaz, sadece parse edilebilir mi diye bakar.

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
    parseError:          null,
    keyType:             null,
    asymmetricKeyType:   null,
  }

  try {
    let pem = key
    if (!pem.includes('\n')) pem = pem.replace(/\\n/g, '\n')
    const parsed = crypto.createPrivateKey(pem)
    info.keyType = parsed.type
    info.asymmetricKeyType = parsed.asymmetricKeyType
  } catch (e) {
    info.parseError = String(e.message || e)
  }

  res.status(200).json(info)
}
