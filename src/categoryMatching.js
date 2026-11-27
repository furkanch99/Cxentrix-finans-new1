// =====================================================================
// Banka ekstresinden gelen aciklama → kategori otomatik eslemesi.
//
// Ilk uyan kural kazanir. "icerir" bir dizi string; aciklama bunlardan
// birini icerirse kategori atanir (buyuk/kucuk harf duyarsiz).
// Hicbiri uymazsa 'Kategorisiz' donulur.
//
// Kural eklemek icin asagiya satir eklemeniz yeterli. Kategoriler
// zaten DB'de varsa aynen kullanilir; yeni bir kategori yazarsaniz
// ilk kullanimda 'Kategorisiz' gibi gorunur (DB'de olmayan kategori
// icin dropdown'da gozukmez). O yuzden mevcut kategori isimleriyle
// esleme yapin.
// =====================================================================

export const KATEGORI_KURALLARI = [
  // Sabit odemeler / kira / aidat
  { icerir: ['kira'],                                 kategori: 'Kira' },
  { icerir: ['aidat'],                                kategori: 'Aidat' },

  // Vergi / sgk
  { icerir: ['sgk', 'sosyal guvenlik'],               kategori: 'SGK' },
  { icerir: ['vergi', 'katma deger', 'kdv'],          kategori: 'Vergi' },
  { icerir: ['stopaj'],                               kategori: 'Vergi' },

  // Calisan yan haklari
  { icerir: ['multinet', 'multisport', 'multigift'],  kategori: 'Çalışan Giderleri' },
  { icerir: ['bes', 'katilim emeklilik'],             kategori: 'Çalışan Giderleri' },

  // Yazilim hizmetleri
  { icerir: ['aws', 'amazon web', 'chatgpt', 'openai', 'github', 'google cloud'], kategori: 'Yazılım Hizmetleri' },
  { icerir: ['vercel', 'cloudflare', 'netlify', 'supabase'], kategori: 'Yazılım Hizmetleri' },

  // Fatura/Fatih cari
  { icerir: ['kuveyt turk kredi', 'kredi karti'],     kategori: 'Kredi Kartı Ödemesi' },
]

// Normalizasyon: kucuk harf, Turkce karakterleri ASCII'ye cevir (icerir diziside
// ASCII yaziyoruz, boylece hem 'Cafe' hem 'cafe' hem 'CAFE' yakalanir)
function normalize(s) {
  return String(s ?? '').toLowerCase()
    .replace(/ş/g, 's').replace(/ı/g, 'i').replace(/ğ/g, 'g')
    .replace(/ç/g, 'c').replace(/ö/g, 'o').replace(/ü/g, 'u')
}

export function kategoriBul(aciklama) {
  const d = normalize(aciklama)
  if (!d) return 'Kategorisiz'
  for (const k of KATEGORI_KURALLARI) {
    if (k.icerir.some(w => d.includes(w))) return k.kategori
  }
  return 'Kategorisiz'
}
