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
 * VILLA_LAYOUT — 64 VİLLANIN GERÇEK KOORDİNATLARI
 * ═══════════════════════════════════════════════════════════════════
 *
 * • Her 4 villa yan yana BİTİŞİKTİR (dx = 7.2m = VILLA_SIZE.w).
 * • Her 4'lü blok arasında NET 6.2m açık yaya geçiş koridoru vardır.
 * • 1 kanat toplam genişliği: 4 * (4 * 7.2) + 3 * 6.2 = 115.2 + 18.6 = 133.8m
 *   - Batı Kanadı : X = 103.5 .. 237.3 (merkez park X = 270'ten 32.7m uzakta)
 *   - Doğu Kanadı : X = 302.7 .. 436.5
 * ═══════════════════════════════════════════════════════════════════
 */

const W = 7.2   // Tek villa genişliği (bitişik adım)
const GAP = 6.2 // 4'lü bloklar arası açık geçiş koridoru (m)

function buildRowVillas(startX, zLevels, rotDeg) {
  const list = []
  let curX = startX
  for (let g = 0; g < 4; g++) {
    for (let i = 0; i < 4; i++) {
      list.push({
        x: Number((curX + i * W).toFixed(2)),
        z: zLevels[g][i],
        rot: rotDeg,
        adjLeft: i > 0,
        adjRight: i < 3
      })
    }
    curX += 4 * W + GAP
  }
  return list
}

export const VILLA_LAYOUT = [
  // ── BATI KANADI - KUZEY SIRASI (16 Villa, rot: 180 → Ön/Otopark Kuzeye bakar) ──
  ...buildRowVillas(
    103.5,
    [
      [-141.0, -146.5, -152.0, -152.0], // 1. Dörtlü (103.5 .. 125.1) -> Koridor: 128.7..134.9
      [-146.5, -141.0, -135.5, -135.5], // 2. Dörtlü (138.5 .. 160.1) -> Koridor: 163.7..169.9
      [-141.0, -146.5, -152.0, -152.0], // 3. Dörtlü (173.5 .. 195.1) -> Koridor: 198.7..204.9
      [-146.5, -141.0, -135.5, -135.5]  // 4. Dörtlü (208.5 .. 230.1)
    ],
    180
  ),

  // ── BATI KANADI - GÜNEY SIRASI (16 Villa, rot: 0 → Ön/Otopark Güneye bakar) ──
  ...buildRowVillas(
    103.5,
    [
      [-96.0, -90.5, -85.0, -85.0],
      [-90.5, -96.0, -101.5, -101.5],
      [-96.0, -90.5, -85.0, -85.0],
      [-90.5, -96.0, -101.5, -101.5]
    ],
    0
  ),

  // ── DOĞU KANADI - KUZEY SIRASI (16 Villa, rot: 180 → Ön/Otopark Kuzeye bakar) ──
  ...buildRowVillas(
    309.9,
    [
      [-135.5, -135.5, -141.0, -146.5], // 5. Dörtlü (309.9 .. 331.5) -> Koridor: 335.1..341.3
      [-152.0, -152.0, -146.5, -141.0], // 6. Dörtlü (344.9 .. 366.5) -> Koridor: 370.1..376.3
      [-135.5, -135.5, -141.0, -146.5], // 7. Dörtlü (379.9 .. 401.5) -> Koridor: 405.1..411.3
      [-152.0, -152.0, -146.5, -141.0]  // 8. Dörtlü (414.9 .. 436.5)
    ],
    180
  ),

  // ── DOĞU KANADI - GÜNEY SIRASI (16 Villa, rot: 0 → Ön/Otopark Güneye bakar) ──
  ...buildRowVillas(
    309.9,
    [
      [-101.5, -101.5, -96.0, -90.5],
      [-85.0, -85.0, -90.5, -96.0],
      [-101.5, -101.5, -96.0, -90.5],
      [-85.0, -85.0, -90.5, -96.0]
    ],
    0
  )
]

/** Villa ev ölçüsü (m) — W değeriyle birebir aynı. */
export const VILLA_SIZE = { w: 7.2, d: 13.5 }

/** Villa toplam yüksekliği (m). */
export const VILLA_HEIGHT = 7.6

/** Bahçe ve ön otopark üretilsin mi. */
export const VILLA_GARDEN = true

/** Toplam villa sayısı. */
export const VILLA_COUNT = VILLA_LAYOUT.length

/**
 * Merkez park / sosyal tesis — Batı ve Doğu villa kanatlarının TAM ORTASINDA.
 */
export const CENTER_PARK = {
  cx: 270,
  cz: -118.5,
  w: 50,
  d: 82,
  pool: { r: 5.5 },
  club: { w: 14, d: 8 }
}

/**
 * Villa konumlarını `VILLA_LAYOUT` listesinden üretir.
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
      adjLeft: Boolean(it.adjLeft),
      adjRight: Boolean(it.adjRight),
      row: Math.floor(n / 16),
      col: n % 16,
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