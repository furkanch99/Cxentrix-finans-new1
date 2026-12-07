// GET /api/kt-cron-sync
// Vercel Cron her sabah 05:00 UTC (08:00 TR) tetikler.
// Son senk tarihinden (kt_tokens.last_sync_at) itibaren son ay'i baz al,
// cakisma olmasin diye 7 gun overlap ekle (unique index duplicate'leri engeller).
//
// Guvenlik: Vercel cron istegine 'Authorization: Bearer <CRON_SECRET>' header
// ekler (eger env'de CRON_SECRET varsa). Simdilik basit: requesti sadece
// Vercel'den geldi mi diye user-agent uzerinden kontrol et.

import { callApi, getValidToken, supabaseAdmin } from './_lib/kt.js'

function ymd(d) { return d.toISOString().slice(0, 10) }

function categorize(description) {
  const d = String(description || '').toLowerCase()
    .replace(/ş/g,'s').replace(/ı/g,'i').replace(/ğ/g,'g')
    .replace(/ç/g,'c').replace(/ö/g,'o').replace(/ü/g,'u')
  const rules = [
    { k: ['kira'],                                                     c: 'Kira' },
    { k: ['aidat'],                                                    c: 'Aidat' },
    { k: ['sgk', 'sosyal guvenlik'],                                   c: 'SGK' },
    { k: ['vergi', 'katma deger', 'kdv', 'stopaj'],                    c: 'Vergi' },
    { k: ['multinet', 'multisport', 'multigift'],                      c: 'Çalışan Giderleri' },
    { k: ['bes', 'katilim emeklilik'],                                 c: 'Çalışan Giderleri' },
    { k: ['aws', 'amazon web', 'chatgpt', 'openai',
          'github', 'vercel', 'cloudflare', 'supabase'],               c: 'Yazılım Hizmetleri' },
    { k: ['kredi karti', 'kuveyt turk kredi'],                         c: 'Kredi Kartı Ödemesi' },
  ]
  for (const r of rules) if (r.k.some(w => d.includes(w))) return r.c
  return 'Kategorisiz'
}

export default async function handler(req, res) {
  // Vercel cron isteklerinin kaynagini kontrol et (opsiyonel ama guvenlik icin iyi)
  const secret = process.env.CRON_SECRET
  if (secret) {
    const auth = req.headers.authorization || ''
    if (auth !== `Bearer ${secret}`) {
      return res.status(401).json({ error: 'unauthorized' })
    }
  }

  const stats = { accountsFetched: 0, transactionsFetched: 0, inserted: 0, skipped: 0, errors: [] }
  const sb = supabaseAdmin()

  try {
    // Son senk tarihinden 7 gun geri (overlap, duplicate zaten engelleniyor)
    const { data: tokens } = await sb.from('kt_tokens').select('last_sync_at').eq('id', 1).maybeSingle()
    const endDate = new Date()
    let beginDate
    if (tokens?.last_sync_at) {
      beginDate = new Date(new Date(tokens.last_sync_at).getTime() - 7 * 86400000)
    } else {
      // Ilk senk — kullanicinin istedigi tarih
      beginDate = new Date('2026-12-01T00:00:00Z')
    }

    const token = await getValidToken(sb)
    const signVariant = 'path'

    const accRes = await callApi('/v2/accounts', token, { signVariant })
    if (!accRes.ok) {
      return res.status(502).json({ error: 'Account list failed', status: accRes.status, body: accRes.text.slice(0, 500) })
    }
    const accounts = accRes.body?.value?.accounts || accRes.body?.accounts || []
    stats.accountsFetched = accounts.length

    for (const acc of accounts) {
      const suffix = acc.suffix
      const path = `/v2/accounts/${suffix}/transactions?beginDate=${ymd(beginDate)}&endDate=${ymd(endDate)}&itemCount=1000`
      const txRes = await callApi(path, token, { signVariant })
      if (!txRes.ok) {
        stats.errors.push({ suffix, status: txRes.status })
        continue
      }
      const activities = txRes.body?.value?.accountActivities || []
      stats.transactionsFetched += activities.length

      for (const t of activities) {
        const amount = Number(t.amount || 0)
        if (!amount || !t.date) { stats.skipped++; continue }
        const kt_transaction_id = t.transactionReference || t.transactionId || null
        if (!kt_transaction_id) { stats.skipped++; continue }
        const row = {
          type:              amount >= 0 ? 'income' : 'expense',
          date:              t.date.slice(0, 10),
          amount:            Math.abs(amount),
          category:          categorize(t.description),
          customer:          null,
          payment_type:      'Kuveyt Türk - Kredi K.',
          description:       t.description || null,
          kt_transaction_id,
          kt_suffix:         suffix,
          source:            'kuveyt-turk-cron',
        }
        const { error: insErr } = await sb.from('transactions').upsert(row, {
          onConflict: 'kt_transaction_id',
          ignoreDuplicates: true,
        })
        if (insErr) stats.errors.push({ suffix, txid: kt_transaction_id, err: insErr.message })
        else stats.inserted++
      }
    }

    await sb.from('kt_tokens').update({ last_sync_at: new Date().toISOString() }).eq('id', 1)
    return res.status(200).json({ ok: true, stats, period: { beginDate: ymd(beginDate), endDate: ymd(endDate) } })
  } catch (err) {
    console.error('kt-cron-sync error:', err)
    return res.status(500).json({ error: String(err.message || err), stats })
  }
}
