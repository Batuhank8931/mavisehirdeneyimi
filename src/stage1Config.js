/**
 * stage1Config.js — MAVİŞEHİR 1. ETAP sınırları ve yerleşim planı.
 */

/* ══════════════════════════════════════════════════ 1. ETAP GPS SINIRI */
export const STAGE1_CORNERS = {
  NW: { lat: 38.472285973088184, lon: 27.075354485620707 },
  NE: { lat: 38.472317469365294, lon: 27.079635294358557 },
  SW: { lat: 38.46944891461255, lon: 27.07538131104788 },
  SE: { lat: 38.469465714679664, lon: 27.07933488693872 }
}

export const STAGE1_BOUNDS = {
  south: Math.min(STAGE1_CORNERS.SW.lat, STAGE1_CORNERS.SE.lat),
  north: Math.max(STAGE1_CORNERS.NW.lat, STAGE1_CORNERS.NE.lat),
  west: Math.min(STAGE1_CORNERS.NW.lon, STAGE1_CORNERS.SW.lon),
  east: Math.max(STAGE1_CORNERS.NE.lon, STAGE1_CORNERS.SE.lon)
}

/* ══════════════════════════════════════════ YERLEŞİM PLANI (modüler) */
export const BLOCK_ROWS = [
  {
    id: 'kuzey',
    palette: 'pink',
    z: -208.5,
    xs: [119.1, 178.2, 238.7, 300.5, 362.1, 421.3],
    size: { w: 28.4, d: 59.4 },
    height: 48.8
  },
  {
    id: 'guney',
    palette: 'blue',
    z: -32.0,
    xs: [117.2, 178.5, 238.1, 300.5, 358.3, 421.6],
    size: { w: 28.4, d: 59.4 },
    height: 49.4
  }
]

/**
 * VILLA_LAYOUT — 48 VİLLA (4 Grup × 3'lü Merdiven Blokları)
 * Her 3'lü blok genişliği: 3 * 7.2 = 21.6m
 * Bloklar arası yaya koridoru: 10.4m (Adım = 32.0m)
 */
const W = 7.2    // Tek villa genişliği (m)
const GAP = 10.4 // 3'lü bloklar arası yaya sokağı genişliği (m)

function buildRowVillas(startX, zTriplets, rotDeg) {
  const list = []
  let curX = startX
  for (let g = 0; g < 4; g++) {
    for (let i = 0; i < 3; i++) {
      list.push({
        x: Number((curX + i * W).toFixed(2)),
        z: zTriplets[g][i],
        rot: rotDeg,
        adjLeft: i > 0,
        adjRight: i < 2
      })
    }
    curX += 3 * W + GAP
  }
  return list
}

export const VILLA_LAYOUT = [
  // ── BATI KANADI - KUZEY SIRASI (4 × 3 = 12 Villa, rot: 180 → Otopark Kuzeye bakar) ──
  ...buildRowVillas(
    112.0,
    [
      [-138.5, -143.2, -148.0], // 1. Üçlü: Merdiven yukarı (kuzeye)
      [-148.0, -143.2, -138.5], // 2. Üçlü: Merdiven aşağı (güneye)
      [-138.5, -143.2, -148.0], // 3. Üçlü
      [-148.0, -143.2, -138.5]  // 4. Üçlü
    ],
    180
  ),

  // ── BATI KANADI - GÜNEY SIRASI (4 × 3 = 12 Villa, rot: 0 → Otopark Güneye bakar) ──
  ...buildRowVillas(
    112.0,
    [
      [-102.5, -97.8, -93.0], // 1. Üçlü: Merdiven aşağı (güneye)
      [-93.0, -97.8, -102.5], // 2. Üçlü: Merdiven yukarı (kuzeye)
      [-102.5, -97.8, -93.0], // 3. Üçlü
      [-93.0, -97.8, -102.5]  // 4. Üçlü
    ],
    0
  ),

  // ── DOĞU KANADI - KUZEY SIRASI (4 × 3 = 12 Villa, rot: 180 → Otopark Kuzeye bakar) ──
  ...buildRowVillas(
    308.0,
    [
      [-138.5, -143.2, -148.0],
      [-148.0, -143.2, -138.5],
      [-138.5, -143.2, -148.0],
      [-148.0, -143.2, -138.5]
    ],
    180
  ),

  // ── DOĞU KANADI - GÜNEY SIRASI (4 × 3 = 12 Villa, rot: 0 → Otopark Güneye bakar) ──
  ...buildRowVillas(
    308.0,
    [
      [-102.5, -97.8, -93.0],
      [-93.0, -97.8, -102.5],
      [-102.5, -97.8, -93.0],
      [-93.0, -97.8, -102.5]
    ],
    0
  )
]

export const VILLA_SIZE = { w: 7.2, d: 13.5 }
export const VILLA_HEIGHT = 7.6
export const VILLA_GARDEN = true
export const VILLA_COUNT = VILLA_LAYOUT.length

export const CENTER_PARK = {
  cx: 268.0,
  cz: -120.5,
  w: 62,
  d: 82,
  pool: { r: 6.2 },
  clubNorth: { w: 18, d: 10 },
  clubSouth: { w: 14, d: 9 }
}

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
      row: Math.floor(n / 12), // 12 villa / sıra olarak güncellendi
      col: n % 12,
      rot: (deg * Math.PI) / 180
    })
    n++
  }
  return out
}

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