import React, { useState, useRef } from 'react'
import { Icon, fmtTL, monthFull } from '../utils'
import { addTransaction } from '../dataService'
import { parseBankStatement } from '../bankStatement'
import { kategoriBul } from '../categoryMatching'
import { useToast } from '../Toast'

export default function BankStatementModal({ data, reload, onClose }) {
  const toast = useToast()
  const inputRef = useRef(null)
  const [fileName, setFileName] = useState('')
  const [parsing, setParsing] = useState(false)
  const [rows, setRows] = useState([])
  const [summary, setSummary] = useState(null)
  const [saving, setSaving] = useState(false)
  const [progress, setProgress] = useState(0)
  const [defaultPaymentType, setDefaultPaymentType] = useState('Kuveyt Türk - Kredi K.')

  const handleFile = async (e) => {
    const file = e.target.files?.[0]
    if (!file) return
    setFileName(file.name)
    setParsing(true)
    setRows([])
    try {
      const parsed = await parseBankStatement(file)
      // Her satıra kategori eşlemesi uygula + kullanıcı değişebilsin diye state'e al
      const enriched = parsed.rows.map((r, i) => ({
        ...r,
        key: i,
        selected: true,
        category: kategoriBul(r.description),
      }))
      setRows(enriched)
      setSummary({
        count: parsed.rowCount,
        income: parsed.totalIncome,
        expense: parsed.totalExpense,
      })
      toast.success(`${parsed.rowCount} satır okundu`)
    } catch (err) {
      console.error(err)
      toast.error('Okuma hatası: ' + err.message)
    } finally {
      setParsing(false)
    }
  }

  const toggleRow = (key) => {
    setRows(rs => rs.map(r => r.key === key ? { ...r, selected: !r.selected } : r))
  }
  const toggleAll = (val) => {
    setRows(rs => rs.map(r => ({ ...r, selected: val })))
  }
  const setRowCategory = (key, category) => {
    setRows(rs => rs.map(r => r.key === key ? { ...r, category } : r))
  }

  const selectedRows = rows.filter(r => r.selected)

  const submit = async () => {
    if (selectedRows.length === 0) {
      toast.error('Hiç satır seçilmedi')
      return
    }
    setSaving(true)
    setProgress(0)
    let ok = 0, fail = 0
    for (const [idx, r] of selectedRows.entries()) {
      try {
        await addTransaction({
          type: r.type,
          date: r.date,
          amount: r.amountAbs,
          category: r.category || 'Kategorisiz',
          customer: null,
          paymentType: defaultPaymentType,
          description: r.description || null,
        })
        ok++
      } catch (err) {
        console.error('Satir ekleme hatasi:', err, r)
        fail++
      }
      setProgress(idx + 1)
    }
    setSaving(false)
    if (fail === 0) toast.success(`${ok} işlem eklendi`)
    else toast.error(`${ok} eklendi, ${fail} başarısız`)
    await reload()
    onClose()
  }

  // Mevcut kategoriler (dropdown icin) — expense kategorileri, income ise income'lar
  const allCategories = data.categories.map(c => c.name)

  return (
    <div onClick={onClose} style={{
      position: 'fixed', inset: 0, background: 'rgba(15, 17, 23, 0.65)',
      backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center',
      justifyContent: 'center', zIndex: 100, padding: 20
    }}>
      <div onClick={e => e.stopPropagation()} className="fade-in" style={{
        background: 'var(--bg-card)', borderRadius: 16, padding: 24,
        width: '100%', maxWidth: 1100, maxHeight: '92vh',
        display: 'flex', flexDirection: 'column', boxShadow: 'var(--shadow-lg)'
      }}>
        {/* Başlık */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
          <div>
            <h2 className="display" style={{ fontSize: 22, marginBottom: 2 }}>Banka Ekstresi Yükle</h2>
            <p style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
              xlsx dosyası seç → satırları kontrol et → işlem olarak ekle
            </p>
          </div>
          <button onClick={onClose} style={{
            width: 32, height: 32, borderRadius: 8, background: 'var(--bg-input)',
            border: 'none', cursor: 'pointer', color: 'var(--ink-muted)'
          }}>
            <Icon name="x" size={16}/>
          </button>
        </div>

        {/* Dosya seçimi */}
        {rows.length === 0 && (
          <div style={{
            background: 'var(--bg-input)', border: '2px dashed var(--line)',
            borderRadius: 12, padding: 40, textAlign: 'center'
          }}>
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.xls"
              onChange={handleFile}
              style={{ display: 'none' }}
            />
            <div style={{ marginBottom: 14 }}>
              <Icon name="upload" size={36} style={{ color: 'var(--accent)' }}/>
            </div>
            <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 6 }}>
              {parsing ? 'Okunuyor…' : 'Excel dosyasını seç'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginBottom: 14 }}>
              Küveyt Türk ya da benzer Türk bankaları (.xlsx)
            </div>
            <button
              onClick={() => inputRef.current?.click()}
              disabled={parsing}
              style={{
                background: 'var(--accent)', color: 'white',
                padding: '10px 20px', borderRadius: 9, fontSize: 13,
                fontWeight: 600, border: 'none', cursor: parsing ? 'wait' : 'pointer'
              }}
            >
              {parsing ? 'Lütfen bekleyin…' : 'Dosya Seç'}
            </button>
          </div>
        )}

        {/* Özet + satır listesi */}
        {rows.length > 0 && (
          <>
            {/* Özet */}
            <div style={{
              display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10,
              marginBottom: 14
            }}>
              <Kpi label="DOSYA" value={fileName || '—'} />
              <Kpi label="SATIR" value={`${selectedRows.length} / ${summary?.count}`} color="var(--accent)" />
              <Kpi label="GELİR" value={fmtTL(selectedRows.filter(r=>r.type==='income').reduce((s,r)=>s+r.amountAbs,0))} color="var(--green)" />
              <Kpi label="GİDER" value={fmtTL(selectedRows.filter(r=>r.type==='expense').reduce((s,r)=>s+r.amountAbs,0))} color="var(--red)" />
            </div>

            {/* Varsayılan ödeme türü */}
            <div style={{ marginBottom: 10, display: 'flex', gap: 10, alignItems: 'center', fontSize: 12 }}>
              <span style={{ color: 'var(--ink-muted)' }}>Varsayılan Ödeme Türü:</span>
              <select
                value={defaultPaymentType}
                onChange={e => setDefaultPaymentType(e.target.value)}
                style={{ padding: '6px 10px', fontSize: 12, flex: '0 0 220px' }}
              >
                {data.paymentTypes.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
              <span style={{ flex: 1 }}/>
              <button onClick={() => toggleAll(true)} style={smallBtn}>Hepsini seç</button>
              <button onClick={() => toggleAll(false)} style={smallBtn}>Hiçbirini seçme</button>
            </div>

            {/* Satır tablosu */}
            <div style={{ flex: 1, overflow: 'auto', border: '1px solid var(--line)', borderRadius: 8 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead style={{ position: 'sticky', top: 0, background: 'var(--bg-card)', zIndex: 1 }}>
                  <tr style={{ borderBottom: '2px solid var(--accent)' }}>
                    <th style={th}>✓</th>
                    <th style={{...th, textAlign: 'left'}}>Tarih</th>
                    <th style={{...th, textAlign: 'left'}}>Açıklama</th>
                    <th style={{...th, textAlign: 'left'}}>Kategori</th>
                    <th style={{...th, textAlign: 'right', width: 80}}>Tip</th>
                    <th style={{...th, textAlign: 'right', width: 110}}>Tutar</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(r => (
                    <tr key={r.key} style={{
                      borderBottom: '1px solid var(--line-soft)',
                      opacity: r.selected ? 1 : 0.4
                    }}>
                      <td style={td}>
                        <input type="checkbox" checked={r.selected} onChange={() => toggleRow(r.key)}/>
                      </td>
                      <td style={td}>{r.date.slice(8,10) + '.' + r.date.slice(5,7) + '.' + r.date.slice(0,4)}</td>
                      <td style={{...td, maxWidth: 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}} title={r.description}>
                        {r.description || '—'}
                      </td>
                      <td style={td}>
                        <select
                          value={r.category}
                          onChange={e => setRowCategory(r.key, e.target.value)}
                          style={{ fontSize: 11, padding: '3px 6px', maxWidth: 170 }}
                        >
                          {!allCategories.includes(r.category) && <option value={r.category}>{r.category}</option>}
                          {allCategories.map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </td>
                      <td style={{...td, textAlign: 'right'}}>
                        <span style={{
                          fontSize: 10, padding: '2px 6px', borderRadius: 4,
                          background: r.type === 'income' ? 'var(--green-soft)' : 'var(--red-soft)',
                          color: r.type === 'income' ? 'var(--green)' : 'var(--red)',
                          fontWeight: 600
                        }}>{r.type === 'income' ? 'GELİR' : 'GİDER'}</span>
                      </td>
                      <td style={{...td, textAlign: 'right', fontWeight: 600, color: r.type === 'income' ? 'var(--green)' : 'var(--red)'}}>
                        {r.type === 'income' ? '+' : '−'}{fmtTL(r.amountAbs)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Alt butonlar */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 }}>
              <button onClick={onClose} disabled={saving} style={{
                padding: '10px 18px', borderRadius: 8, fontSize: 13,
                background: 'var(--bg-input)', border: '1px solid var(--line)',
                color: 'var(--ink)', cursor: saving ? 'wait' : 'pointer'
              }}>İptal</button>
              <button onClick={submit} disabled={saving || selectedRows.length === 0} style={{
                padding: '10px 18px', borderRadius: 8, fontSize: 13,
                background: 'var(--accent)', border: 'none', color: 'white',
                cursor: saving ? 'wait' : 'pointer', fontWeight: 600,
                opacity: (saving || selectedRows.length === 0) ? 0.6 : 1
              }}>
                {saving
                  ? `Ekleniyor… ${progress}/${selectedRows.length}`
                  : `${selectedRows.length} işlem ekle`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function Kpi({ label, value, color }) {
  return (
    <div style={{ background: 'var(--bg-input)', padding: '10px 12px', borderRadius: 8, border: '1px solid var(--line)' }}>
      <div style={{ fontSize: 9, letterSpacing: '0.08em', color: 'var(--ink-muted)', fontWeight: 700 }}>{label}</div>
      <div className="mono" style={{ fontSize: 13, fontWeight: 700, color: color || 'var(--ink)', marginTop: 4, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {value}
      </div>
    </div>
  )
}

const th = { padding: '8px 10px', fontSize: 10, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--ink-muted)', fontWeight: 700 }
const td = { padding: '6px 10px' }
const smallBtn = { padding: '5px 10px', fontSize: 11, background: 'var(--bg-input)', border: '1px solid var(--line)', borderRadius: 6, cursor: 'pointer', color: 'var(--ink-soft)' }
