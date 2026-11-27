// =====================================================================
// Banka ekstresi (xlsx) parser — generic Turk banka formatlari.
//
// Ilk satirlari tarar, "Tarih / Aciklama / Tutar" baslik satirini
// bulur. Sonraki satirlarda data vardir. Tutar tek kolonda (+ /
// -) ya da ayri "Borc" ve "Alacak" kolonlarinda olabilir — her ikisi
// de desteklenir.
//
// Her satiri {date, amount (negatif=gider), description, raw} seklinde
// doner. `amount > 0` gelir, `amount < 0` gider. Gider satirlarini
// pozitif tutara ceviririz cagiran tarafta (type='expense' olacagi
// icin).
// =====================================================================

let ExcelJS = null
async function loadExcelJS() {
  if (!ExcelJS) ExcelJS = (await import('exceljs/dist/exceljs.min.js')).default
  return ExcelJS
}

// Baslik eslestirme: hangi kolonda ne var
const BASLIK = {
  date: ['tarih', 'islem tarihi', 'valor tarihi', 'valör tarihi', 'valor', 'valör'],
  description: ['aciklama', 'açıklama', 'islem', 'işlem', 'detay', 'adres', 'karsi hesap', 'karşı hesap'],
  amount: ['tutar', 'islem tutari', 'işlem tutarı', 'miktar'],
  debit: ['borc', 'borç', 'cikan', 'çıkan', 'gider', 'odeme', 'ödeme'],
  credit: ['alacak', 'giren', 'gelir', 'tahsilat'],
}

function norm(s) {
  return String(s ?? '').toLowerCase().trim()
    .replace(/[ıİ]/g, 'i').replace(/[şŞ]/g, 's').replace(/[ğĞ]/g, 'g')
    .replace(/[çÇ]/g, 'c').replace(/[öÖ]/g, 'o').replace(/[üÜ]/g, 'u')
    .replace(/\s+/g, ' ')
}

function cellText(cell) {
  const v = cell?.value
  if (v == null) return ''
  if (typeof v === 'object') {
    if (v.text) return v.text
    if (v.result != null) return String(v.result)
    if (v.richText) return v.richText.map(r => r.text || '').join('')
    if (v instanceof Date) return v.toISOString()
    return ''
  }
  return String(v).trim()
}

function cellNumber(cell) {
  const v = cell?.value
  if (v == null || v === '') return null
  if (typeof v === 'number') return v
  if (typeof v === 'object') {
    if (typeof v.result === 'number') return v.result
    if (v instanceof Date) return null
  }
  let s = String(v).trim()
  if (!s) return null
  // "1.234,56" veya "1,234.56" formatlari — nokta/virgulu normalize et
  // Son ayirici ne ise ondalik odur.
  const lastDot = s.lastIndexOf('.')
  const lastComma = s.lastIndexOf(',')
  if (lastComma > lastDot) {
    s = s.replace(/\./g, '').replace(',', '.')
  } else if (lastDot > lastComma) {
    s = s.replace(/,/g, '')
  } else {
    s = s.replace(',', '.')
  }
  // Para birimi sembollerini temizle
  s = s.replace(/[^\d.-]/g, '')
  const n = parseFloat(s)
  return isNaN(n) ? null : n
}

function cellDate(cell) {
  const v = cell?.value
  if (v == null || v === '') return null
  if (v instanceof Date) {
    const y = v.getUTCFullYear()
    const m = String(v.getUTCMonth() + 1).padStart(2, '0')
    const d = String(v.getUTCDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }
  if (typeof v === 'number') {
    // Excel seri numarasi (1900 epoch)
    const base = new Date(Date.UTC(1899, 11, 30))
    const dt = new Date(base.getTime() + v * 86400000)
    const y = dt.getUTCFullYear()
    const m = String(dt.getUTCMonth() + 1).padStart(2, '0')
    const d = String(dt.getUTCDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }
  const s = String(v).trim()
  // "DD.MM.YYYY" veya "DD/MM/YYYY"
  const trMatch = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/)
  if (trMatch) {
    let [, d, m, y] = trMatch
    if (y.length === 2) y = '20' + y
    return `${y}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`
  }
  // "YYYY-MM-DD"
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (isoMatch) return isoMatch[0]
  return null
}

function detectHeaders(row) {
  const cols = {}
  row.eachCell({ includeEmpty: true }, (cell, idx) => {
    const label = norm(cellText(cell))
    if (!label) return
    for (const [field, patterns] of Object.entries(BASLIK)) {
      if (patterns.some(p => label.includes(norm(p)))) {
        if (!cols[field]) cols[field] = idx
      }
    }
  })
  // En az tarih + (tutar veya borc/alacak) lazim
  const hasAmount = cols.amount != null || (cols.debit != null || cols.credit != null)
  if (cols.date != null && hasAmount) return cols
  return null
}

export async function parseBankStatement(file) {
  const E = await loadExcelJS()
  const wb = new E.Workbook()
  await wb.xlsx.load(await file.arrayBuffer())
  const sheet = wb.worksheets[0]
  if (!sheet) throw new Error('Excel dosyasinda sayfa yok')

  let cols = null
  let headerRowNo = 0
  // Ilk 20 satirda header'i ara
  for (let r = 1; r <= Math.min(sheet.rowCount, 20); r++) {
    const row = sheet.getRow(r)
    const c = detectHeaders(row)
    if (c) { cols = c; headerRowNo = r; break }
  }
  if (!cols) {
    throw new Error('Baslik satiri bulunamadi. Excel\'de "Tarih" ve "Tutar" (ya da "Borc"/"Alacak") kolonlari olmali.')
  }

  const rows = []
  for (let r = headerRowNo + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r)
    const date = cellDate(row.getCell(cols.date))
    if (!date) continue

    let amount = null
    if (cols.amount != null) {
      amount = cellNumber(row.getCell(cols.amount))
    } else {
      const debit  = cellNumber(row.getCell(cols.debit))
      const credit = cellNumber(row.getCell(cols.credit))
      if (credit && credit > 0) amount = credit
      else if (debit && debit > 0) amount = -debit
    }
    if (amount == null || amount === 0) continue

    const description = cols.description != null ? cellText(row.getCell(cols.description)) : ''

    rows.push({
      date,
      amount,
      description: description.trim(),
      type: amount > 0 ? 'income' : 'expense',
      amountAbs: Math.abs(amount),
    })
  }

  return {
    headers: cols,
    headerRow: headerRowNo,
    rows,
    rowCount: rows.length,
    totalIncome: rows.filter(r => r.amount > 0).reduce((s, r) => s + r.amount, 0),
    totalExpense: rows.filter(r => r.amount < 0).reduce((s, r) => s - r.amount, 0),
  }
}
