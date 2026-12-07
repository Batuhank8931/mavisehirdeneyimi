/**
 * stage1Config.js — MAVİŞEHİR 1. ETAP sınırları ve yerleşim planı.
 *
 * Harita SADECE bu dikdörtgenin içini render eder. 2. Etap tamamen gizlidir.
 *
 * Köşe koordinatları (kullanıcı tarafından verildi):
 *   Kuzeybatı : 38.472285973088184, 27.075354485620707
 *   Kuzeydoğu : 38.472317469365294, 27.079635294358557
 *   Güneybatı : 38.46944891461255,  27.07538131104788
 *   Güneydoğu : 38.469465714679664, 27.07933488693872
 */

/* ══════════════════════════════════════════════════ 1. ETAP GPS SINIRI */
export const STAGE1_CORNERS = {
  NW: { lat: 38.472285973088184, lon: 27.075354485620707 },
  NE: { lat: 38.472317469365294, lon: 27.079635294358557 },
  SW: { lat: 38.46944891461255, lon: 27.07538131104788 },
  SE: { lat: 38.469465714679664, lon: 27.07933488693872 }
}

/** Kenar uzunluklarından türetilen eksen hizalı GPS kutusu. */
export const STAGE1_BOUNDS = {
  south: Math.min(STAGE1_CORNERS.SW.lat, STAGE1_CORNERS.SE.lat),
  north: Math.max(STAGE1_CORNERS.NW.lat, STAGE1_CORNERS.NE.lat),
  west: Math.min(STAGE1_CORNERS.NW.lon, STAGE1_CORNERS.SW.lon),
  east: Math.max(STAGE1_CORNERS.NE.lon, STAGE1_CORNERS.SE.lon)
}

/* ══════════════════════════════════════════ YERLEŞİM PLANI (modüler) */
/**
 * 12 büyük konut bloğu: 2 sıra × 6 blok.
 *
 * Sıra konumları YEREL metredir ve `mavisehir_map_streets.json` içindeki
 * gerçek Pamukkale blok merkezlerinden TÜRETİLMİŞTİR (OSM verisi).
 * Palet: kuzey sıra = pembe (gül kurusu), güney sıra = mavi.
 */
export const BLOCK_ROWS = [
  {
    id: 'kuzey',
    palette: 'pink',
    z: -208.5,
    // Pamukkale 07, 8, 9, 10, 11, 12 merkezlerinin X değerleri
    xs: [119.1, 178.2, 238.7, 300.5, 362.1, 421.3],
    // OSM gerçek ayak izi: 28.4 m (X) × 59.4 m (Z)
    size: { w: 28.4, d: 59.4 },
    height: 48.8
  },
  {
    id: 'guney',
    palette: 'blue',
    z: -32.0,
    // Pamukkale 06, 5, 4, 3, 2, 1 merkezlerinin X değerleri
    xs: [117.2, 178.5, 238.1, 300.5, 358.3, 421.6],
    size: { w: 28.4, d: 59.4 },
    height: 49.4
  }
]

/**
 * VILLA_LAYOUT — 64 VİLLANIN KALDIRIM ÇİZGİLERİNE OTURAN KESİN KONUMLARI
 * ═══════════════════════════════════════════════════════════════════
 *
 * Merkez yatay yaya yolu ekseni : Z = -118.5
 * Villa boyutu                  : w = 6.5m, d = 13.5m (bahçe ile ~11.3m × 18.3m)
 *
 * 3 Basamaklı Kademe (Z Merkezleri):
 *   Kuzey Sırası : -133.5 (en iç / yola yakın) → -141.5 (orta) → -149.5 (en dış / apartmana yakın)
 *   Güney Sırası : -103.5 (en iç / yola yakın) →  -95.5 (orta) →  -87.5 (en dış / apartmana yakın)
 *
 * Bu Z değerleri sayesinde kuzey ve güneydeki en iç villalar arasında
 * sadece kaldırım + elmas uç boşluğu (~16.5m net bina aralığı) kalır.
 * ═══════════════════════════════════════════════════════════════════
 */
export const VILLA_LAYOUT = [
  // ── BATI KANADI - KUZEY SIRASI (16 Villa: X = 106.0 .. 238.0) ───────────
  { x: 106.0, z: -133.5, rot: 0 }, // #01 (iç)
  { x: 114.8, z: -141.5, rot: 0 }, // #02 (orta)
  { x: 123.6, z: -149.5, rot: 0 }, // #03 (dış - 1. elmas tepesi)
  { x: 132.4, z: -149.5, rot: 0 }, // #04 (dış - 1. elmas tepesi)
  { x: 141.2, z: -141.5, rot: 0 }, // #05 (orta)
  { x: 150.0, z: -133.5, rot: 0 }, // #06 (iç - orta boğaz)
  { x: 158.8, z: -133.5, rot: 0 }, // #07 (iç - orta boğaz)
  { x: 167.6, z: -141.5, rot: 0 }, // #08 (orta)
  { x: 176.4, z: -149.5, rot: 0 }, // #09 (dış - 2. elmas tepesi)
  { x: 185.2, z: -149.5, rot: 0 }, // #10 (dış - 2. elmas tepesi)
  { x: 194.0, z: -141.5, rot: 0 }, // #11 (orta)
  { x: 202.8, z: -133.5, rot: 0 }, // #12 (iç)
  { x: 211.6, z: -133.5, rot: 0 }, // #13 (iç)
  { x: 220.4, z: -141.5, rot: 0 }, // #14 (orta)
  { x: 229.2, z: -149.5, rot: 0 }, // #15 (dış)
  { x: 238.0, z: -141.5, rot: 0 }, // #16 (orta - park sınırı)

  // ── BATI KANADI - GÜNEY SIRASI (16 Villa: Ayna Simetrisi) ──────────────
  { x: 106.0, z: -103.5, rot: 0 }, // #17 (iç)
  { x: 114.8, z: -95.5, rot: 0 }, // #18 (orta)
  { x: 123.6, z: -87.5, rot: 0 }, // #19 (dış - 1. elmas tabanı)
  { x: 132.4, z: -87.5, rot: 0 }, // #20 (dış - 1. elmas tabanı)
  { x: 141.2, z: -95.5, rot: 0 }, // #21 (orta)
  { x: 150.0, z: -103.5, rot: 0 }, // #22 (iç - orta boğaz)
  { x: 158.8, z: -103.5, rot: 0 }, // #23 (iç - orta boğaz)
  { x: 167.6, z: -95.5, rot: 0 }, // #24 (orta)
  { x: 176.4, z: -87.5, rot: 0 }, // #25 (dış - 2. elmas tabanı)
  { x: 185.2, z: -87.5, rot: 0 }, // #26 (dış - 2. elmas tabanı)
  { x: 194.0, z: -95.5, rot: 0 }, // #27 (orta)
  { x: 202.8, z: -103.5, rot: 0 }, // #28 (iç)
  { x: 211.6, z: -103.5, rot: 0 }, // #29 (iç)
  { x: 220.4, z: -95.5, rot: 0 }, // #30 (orta)
  { x: 229.2, z: -87.5, rot: 0 }, // #31 (dış)
  { x: 238.0, z: -95.5, rot: 0 }, // #32 (orta - park sınırı)

  // ── DOĞU KANADI - KUZEY SIRASI (16 Villa: X = 302.0 .. 434.0) ───────────
  { x: 302.0, z: -141.5, rot: 0 }, // #33 (orta - park sınırı)
  { x: 310.8, z: -149.5, rot: 0 }, // #34 (dış)
  { x: 319.6, z: -141.5, rot: 0 }, // #35 (orta)
  { x: 328.4, z: -133.5, rot: 0 }, // #36 (iç)
  { x: 337.2, z: -133.5, rot: 0 }, // #37 (iç)
  { x: 346.0, z: -141.5, rot: 0 }, // #38 (orta)
  { x: 354.8, z: -149.5, rot: 0 }, // #39 (dış - 3. elmas tepesi)
  { x: 363.6, z: -149.5, rot: 0 }, // #40 (dış - 3. elmas tepesi)
  { x: 372.4, z: -141.5, rot: 0 }, // #41 (orta)
  { x: 381.2, z: -133.5, rot: 0 }, // #42 (iç - orta boğaz)
  { x: 390.0, z: -133.5, rot: 0 }, // #43 (iç - orta boğaz)
  { x: 398.8, z: -141.5, rot: 0 }, // #44 (orta)
  { x: 407.6, z: -149.5, rot: 0 }, // #45 (dış - 4. elmas tepesi)
  { x: 416.4, z: -149.5, rot: 0 }, // #46 (dış - 4. elmas tepesi)
  { x: 425.2, z: -141.5, rot: 0 }, // #47 (orta)
  { x: 434.0, z: -133.5, rot: 0 }, // #48 (iç)

  // ── DOĞU KANADI - GÜNEY SIRASI (16 Villa: Ayna Simetrisi) ──────────────
  { x: 302.0, z: -95.5, rot: 0 }, // #49 (orta - park sınırı)
  { x: 310.8, z: -87.5, rot: 0 }, // #50 (dış)
  { x: 319.6, z: -95.5, rot: 0 }, // #51 (orta)
  { x: 328.4, z: -103.5, rot: 0 }, // #52 (iç)
  { x: 337.2, z: -103.5, rot: 0 }, // #53 (iç)
  { x: 346.0, z: -95.5, rot: 0 }, // #54 (orta)
  { x: 354.8, z: -87.5, rot: 0 }, // #55 (dış - 3. elmas tabanı)
  { x: 363.6, z: -87.5, rot: 0 }, // #56 (dış - 3. elmas tabanı)
  { x: 372.4, z: -95.5, rot: 0 }, // #57 (orta)
  { x: 381.2, z: -103.5, rot: 0 }, // #58 (iç - orta boğaz)
  { x: 390.0, z: -103.5, rot: 0 }, // #59 (iç - orta boğaz)
  { x: 398.8, z: -95.5, rot: 0 }, // #60 (orta)
  { x: 407.6, z: -87.5, rot: 0 }, // #61 (dış - 4. elmas tabanı)
  { x: 416.4, z: -87.5, rot: 0 }, // #62 (dış - 4. elmas tabanı)
  { x: 425.2, z: -95.5, rot: 0 }, // #63 (orta)
  { x: 434.0, z: -103.5, rot: 0 }, // #64 (iç)
]

/** Villa ev ölçüsü (m) — uzun ince form. */
export const VILLA_SIZE = { w: 6.5, d: 13.5 }

/** Villa toplam yüksekliği (m). */
export const VILLA_HEIGHT = 7.5

/** Bahçe üretilsin mi (false → sadece ev). */
export const VILLA_GARDEN = true

/** Toplam villa sayısı. */
export const VILLA_COUNT = VILLA_LAYOUT.length

/**
 * Merkez park / sosyal tesis — Batı ve Doğu villa kanatlarının TAM ORTASINDA.
 * (3. ve 4. apartman bloklarının arasına denk gelen X = 270 ekseni)
 */
export const CENTER_PARK = {
  cx: 270,
  cz: -118.5,
  w: 44,
  d: 96,
  /** Havuz (parkın ortasında) */
  pool: { r: 7.5 },
  /** Sosyal tesis binası */
  club: { w: 18, d: 10 }
}

/**
 * Villa konumlarını `VILLA_LAYOUT` listesinden üretir.
 * Liste elle düzenlenebilir; kod hiçbir hesap yapmaz.
 *
 * @returns {{x:number, z:number, w:number, d:number, h:number,
 *            row:number, col:number, rot:number}[]}
 */
export function expandVillaGrid() {
  const out = []
  let n = 0
  for (const it of VILLA_LAYOUT) {
    const deg = Number(it.rot) || 0
    out.push({
      x: it.x,
      z: it.z,
      w: it.w ?? VILLA_SIZE.w,
      d: it.d ?? VILLA_SIZE.d,
      h: it.h ?? VILLA_HEIGHT,
      garden: it.garden ?? VILLA_GARDEN,
      // satır/sütun yalnızca bilgi amaçlı (sıra 16'lı varsayılır)
      row: Math.floor(n / 16),
      col: n % 16,
      // derece → radyan
      rot: (deg * Math.PI) / 180
    })
    n++
  }
  return out
}

/** 12 bloğu somut konum listesine açar. */
export function expandBlockRows() {
  const out = []
  for (const row of BLOCK_ROWS) {
    for (let i = 0; i < row.xs.length; i++) {
      out.push({
        x: row.xs[i],
        z: row.z,
        w: row.size.w,
        d: row.size.d,
        h: row.height,
        palette: row.palette,
        row: row.id,
        index: i
      })
    }
  }
  return out
}