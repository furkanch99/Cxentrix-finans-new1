// POST /api/kt-sync
// Kuveyt Turk'tan hesap hareketlerini cekip transactions tablosuna yazar.
//
// Body (JSON, hepsi opsiyonel):
//   { days: 30, signVariant: 'path' | 'pathOnly' | 'methodPath' | 'full' }
//
// days: kac gun geriden baslasin (default: 30)
// signVariant: signature algoritmasi varyanti (default: 'path')
//              — dokumanda tam yazilmamis, ilk denemede calismazsa diger
//                varyantlarla dene

import { callApi, getValidToken, supabaseAdmin } from './_lib/kt.js'

function ymd(d) {
  return d.toISOString().slice(0, 10)
}

function categorize(description) {
  const d = String(description || '').toLowerCase()
    .replace(/ş/g,'s').replace(/ı/g,'i').replace(/ğ/g,'g')
    .replace(/ç/g,'c').replace(/ö/g,'o').replace(/ü/g,'u')
  const rules = [
    { k: ['kira'],                                        c: 'Kira' },
    { k: ['aidat'],                                       c: 'Aidat' },
    { k: ['sgk', 'sosyal guvenlik'],                      c: 'SGK' },
    { k: ['vergi', 'katma deger', 'kdv', 'stopaj'],       c: 'Vergi' },
    { k: ['multinet', 'multisport', 'multigift'],         c: 'Çalışan Giderleri' },
    { k: ['bes', 'katilim emeklilik'],                    c: 'Çalışan Giderleri' },
    { k: ['aws', 'amazon web', 'chatgpt', 'openai',
          'github', 'vercel', 'cloudflare', 'supabase'],  c: 'Yazılım Hizmetleri' },
    { k: ['kredi karti', 'kuveyt turk kredi'],            c: 'Kredi Kartı Ödemesi' },
  ]
  for (const r of rules) if (r.k.some(w => d.includes(w))) return r.c
  return 'Kategorisiz'
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' })

  const { days = 30, beginDate: beginDateStr, signVariant = 'path', suffix: onlySuffix } = req.body || {}
  const endDate = new Date()
  // beginDate verilirse onu kullan, yoksa days geri git
  const beginDate = beginDateStr
    ? new Date(beginDateStr + 'T00:00:00Z')
    : new Date(endDate.getTime() - days * 86400000)

  const sb = supabaseAdmin()
  const stats = { accountsFetched: 0, transactionsFetched: 0, inserted: 0, skipped: 0, errors: [] }

  try {
    const token = await getValidToken(sb)

    // 1. Hesap listesini al
    const accRes = await callApi('/v2/accounts', token, { signVariant })
    if (!accRes.ok) {
      return res.status(502).json({ error: 'Account list failed', status: accRes.status, body: accRes.text.slice(0, 500), signVariant })
    }
    const accounts = accRes.body?.value?.accounts || accRes.body?.accounts || []
    stats.accountsFetched = accounts.length
    if (accounts.length === 0) {
      return res.status(200).json({ ok: true, note: 'Hic hesap donmedi', raw: accRes.body, stats })
    }

    // Opsiyonel: sadece belirli suffix
    const targetAccounts = onlySuffix
      ? accounts.filter(a => Number(a.suffix) === Number(onlySuffix))
      : accounts

    // 2. Her hesap icin transactions
    for (const acc of targetAccounts) {
      const suffix = acc.suffix
      const path = `/v2/accounts/${suffix}/transactions?beginDate=${ymd(beginDate)}&endDate=${ymd(endDate)}&itemCount=1000`
      const txRes = await callApi(path, token, { signVariant })
      if (!txRes.ok) {
        stats.errors.push({ suffix, status: txRes.status, body: txRes.text.slice(0, 300) })
        continue
      }
      const activities = txRes.body?.value?.accountActivities || []
      stats.transactionsFetched += activities.length

      // 3. Supabase'e yaz (duplicate check: kt_transaction_id)
      for (const t of activities) {
        const amount = Number(t.amount || 0)
        if (!amount || !t.date) { stats.skipped++; continue }
        const type = amount >= 0 ? 'income' : 'expense'
        const amountAbs = Math.abs(amount)
        const row = {
          type,
          date:              t.date.slice(0, 10),
          amount:            amountAbs,
          category:          categorize(t.description),
          customer:          null,
          payment_type:      'Kuveyt Türk - Kredi K.',
          description:       t.description || null,
          kt_transaction_id: t.transactionReference || t.transactionId || null,
          kt_suffix:         suffix,
          source:            'kuveyt-turk-api',
        }
        if (!row.kt_transaction_id) { stats.skipped++; continue }
        // Duplicate kontrol: transactions_kt_txid_uniq index var, upsert:
        const { error: insErr } = await sb.from('transactions').upsert(row, {
          onConflict: 'kt_transaction_id',
          ignoreDuplicates: true,
        })
        if (insErr) {
          stats.errors.push({ suffix, txid: row.kt_transaction_id, err: insErr.message })
        } else {
          stats.inserted++
        }
      }
    }

    await sb.from('kt_tokens').update({ last_sync_at: new Date().toISOString() }).eq('id', 1)

    return res.status(200).json({ ok: true, stats, period: { beginDate: ymd(beginDate), endDate: ymd(endDate) }, signVariant })
  } catch (err) {
    console.error('kt-sync error:', err)
    return res.status(500).json({ error: String(err.message || err), stats })
  }
}
