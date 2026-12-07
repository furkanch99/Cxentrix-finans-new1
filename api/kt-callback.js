// GET /api/kt-callback?code=xxx&state=yyy
// Kuveyt Turk redirect'i buraya doner. Code'u alir, token'a cevirir,
// Supabase'e saklar. Kullaniciyi uygulamaya geri gonderir.

import { exchangeCodeForToken, supabaseAdmin } from './_lib/kt.js'

export default async function handler(req, res) {
  const { code, error, error_description } = req.query || {}

  // Banka kullanici reddettiyse
  if (error) {
    return res.redirect(302, `/?tab=bank&kt=denied&error=${encodeURIComponent(error_description || error)}`)
  }
  if (!code) {
    return res.redirect(302, `/?tab=bank&kt=error&error=${encodeURIComponent('code eksik')}`)
  }

  try {
    const token = await exchangeCodeForToken(code)
    const expiresAt = new Date(Date.now() + (token.expires_in || 3600) * 1000).toISOString()

    const sb = supabaseAdmin()
    const { error: upErr } = await sb.from('kt_tokens').upsert({
      id:            1,
      access_token:  token.access_token,
      refresh_token: token.refresh_token || null,
      scope:         token.scope || null,
      expires_at:    expiresAt,
      updated_at:    new Date().toISOString(),
    }, { onConflict: 'id' })
    if (upErr) throw upErr

    return res.redirect(302, `/?tab=bank&kt=ok`)
  } catch (err) {
    console.error('kt-callback error:', err)
    return res.redirect(302, `/?tab=bank&kt=error&error=${encodeURIComponent(err.message || String(err))}`)
  }
}
