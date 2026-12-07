// GET /api/kt-connect
// Kullaniciyi Kuveyt Turk identity server'ina yonlendiren URL doner.
// Frontend bu URL'e window.location = ... ile gider.

import { buildAuthorizeUrl } from './_lib/kt.js'

export default async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'GET only' })
  try {
    const state = Math.random().toString(36).slice(2) + Date.now().toString(36)
    const url = buildAuthorizeUrl(state)
    return res.status(200).json({ url, state })
  } catch (err) {
    console.error('kt-connect error:', err)
    return res.status(500).json({ error: String(err.message || err) })
  }
}
