/**
 * models/CarModel.js — Mavişehir trafiği için prosedürel düşük poligonlu araç üreteci.
 *
 * Tasarım notları
 *  - Araç uzunluk ekseni Z'dir; ÖN +Z yönüne bakar (farlar max Z'de, stoplar min Z'de).
 *  - Tekerlekler y = 0 zeminine basar; model X ve Z'de orijine ortalanmıştır.
 *  - Her malzeme yuvası TEK bir birleşik BufferGeometry'dir (yalnızca position/normal/uv).
 *    Böylece onlarca araç sahnede az çizim çağrısıyla kalır (60 FPS hedefi).
 *  - Deterministik: Math.random() kullanılmaz; küçük varyasyonlar `seed` ile tohumlanan
 *    LCG'den gelir. Aynı seed → aynı geometri.
 *  - Gövde, kesit "loft"ları ile kurulur: her kesit pahlanmış bir enine profildir,
 *    iki kesit arası kuşak dörtgenleri döşenir. Bu yaklaşım hem ucuz hem de
 *    klasik düşük poligonlu "faceted" görünümü verir.
 */

import * as THREE from 'three'

/* --------------------------------------------------------------- genel API */

/** Desteklenen gövde tipleri. */
export const CAR_STYLES = ['sedan', 'hatchback', 'suv']

/**
 * İzmir trafiğinde gerçekçi metalik araç renkleri.
 * `hex` boya yuvasına (paint) çarpılacak ana renktir, `name` Türkçe adıdır.
 */
export const CAR_COLORS = [
  { name: 'Beyaz', hex: 0xe8e9ea },
  { name: 'İnci Siyahı', hex: 0x1b1d20 },
  { name: 'Gümüş Gri', hex: 0xb8bcc0 },
  { name: 'Antrasit Gri', hex: 0x4a4f55 },
  { name: 'Lacivert', hex: 0x1f2a4a },
  { name: 'Ege Mavisi', hex: 0x24557f },
  { name: 'Buz Mavisi', hex: 0x8fb6cc },
  { name: 'Bordo', hex: 0x6a1420 },
  { name: 'Kırmızı', hex: 0xb3202a },
  { name: 'Şampanya', hex: 0xb9a689 },
  { name: 'Haki Yeşil', hex: 0x4c5b48 },
  { name: 'Taksi Sarısı', hex: 0xd8b23a }
]

/* ------------------------------------------------------- küçük yardımcılar */

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v)
const lerp = (a, b, t) => a + (b - a) * t

/**
 * Tohumlu LCG (sayısal tarif: Numerical Recipes sabitleri).
 * @param {number} seed
 * @returns {() => number} 0..1 arası deterministik değer üretir
 */
function createRng(seed) {
  let s = (Math.floor(seed) || 1) >>> 0
  s = (Math.imul(s ^ 0x9e3779b9, 2654435761) >>> 0) || 0x1badb002
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
]
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

/* ------------------------------------------------------------ yüz kurucu */
/**
 * Üçgenleri düz (flat) normalle biriktiren basit yapıcı.
 * Vertex'ler paylaşılmaz → her yüz sert gölgelenir (low-poly görünüm).
 */
class PartBuilder {
  constructor() {
    this.buf = []
  }

  tri(a, b, c) {
    this.buf.push(
      a[0], a[1], a[2],
      b[0], b[1], b[2],
      c[0], c[1], c[2]
    )
  }

  quad(a, b, c, d) {
    this.tri(a, b, c)
    this.tri(a, c, d)
  }

  /** position + normal + uv dışında öznitelik içermeyen birleşik geometri. */
  geometry() {
    const pos = new Float32Array(this.buf)
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2))
    g.computeVertexNormals()
    g.computeBoundingSphere()
    return g
  }
}

/** Yüz normali `ref` noktasından uzağa bakacak biçimde üçgen ekler. */
function triAuto(b, p0, p1, p2, ref) {
  const n = cross(sub(p1, p0), sub(p2, p0))
  const c = [(p0[0] + p1[0] + p2[0]) / 3, (p0[1] + p1[1] + p2[1]) / 3, (p0[2] + p1[2] + p2[2]) / 3]
  if (dot(n, sub(c, ref)) < 0) b.tri(p0, p2, p1)
  else b.tri(p0, p1, p2)
}

/** Dörtgeni, ortalama normali `ref` noktasından uzağa bakacak biçimde ekler. */
function quadAuto(b, p0, p1, p2, p3, ref) {
  const n = cross(sub(p2, p0), sub(p3, p1))
  const c = [
    (p0[0] + p1[0] + p2[0] + p3[0]) / 4,
    (p0[1] + p1[1] + p2[1] + p3[1]) / 4,
    (p0[2] + p1[2] + p2[2] + p3[2]) / 4
  ]
  if (dot(n, sub(c, ref)) < 0) b.quad(p0, p3, p2, p1)
  else b.quad(p0, p1, p2, p3)
}

/** Noktayı merkezden dışa doğru `d` kadar iter (cam kaplamaları için). */
function pushOut(p, c, d) {
  const vx = p[0] - c[0]
  const vy = p[1] - c[1]
  const vz = p[2] - c[2]
  const len = Math.hypot(vx, vy, vz) || 1
  return [p[0] + (vx / len) * d, p[1] + (vy / len) * d, p[2] + (vz / len) * d]
}

/* ------------------------------------------------------------- kesit / loft */

/**
 * Pahlanmış enine kesit (CCW, +Z'den bakıldığında).
 * Alt ve üst genişlikler ayrı verilebilir → içeri yatık cam/yeşil ev elde edilir.
 *
 * @returns {number[][]} 8 adet [x, y] noktası
 */
function sectPts(hwBot, hwTop, y0, y1, chB, chT) {
  const h = y1 - y0
  const cb = clamp(chB, 0.004, Math.min(h * 0.3, hwBot * 0.3))
  const ct = clamp(chT, 0.004, Math.min(h * 0.3, hwTop * 0.3))
  return [
    [-hwBot, y0 + cb], [-hwBot + cb, y0], [hwBot - cb, y0], [hwBot, y0 + cb],
    [hwTop, y1 - ct], [hwTop - ct, y1], [-hwTop + ct, y1], [-hwTop, y1 - ct]
  ]
}

/** Kesit listesini kabuk olarak döşer (yan kuşaklar + iki kapak). */
function addLoft(b, secs) {
  for (let i = 0; i < secs.length - 1; i++) {
    const a = secs[i]
    const n2 = secs[i + 1]
    const ref = [0, (a.y0 + a.y1 + n2.y0 + n2.y1) / 4, (a.z + n2.z) / 2]
    const n = a.pts.length
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n
      quadAuto(
        b,
        [a.pts[k][0], a.pts[k][1], a.z],
        [a.pts[k2][0], a.pts[k2][1], a.z],
        [n2.pts[k2][0], n2.pts[k2][1], n2.z],
        [n2.pts[k][0], n2.pts[k][1], n2.z],
        ref
      )
    }
  }
  addCap(b, secs[0], false)
  addCap(b, secs[secs.length - 1], true)
}

/** Kesit kapağı (yayvan poligon → yelpaze). */
function addCap(b, sec, front) {
  const ref = [0, (sec.y0 + sec.y1) / 2, sec.z + (front ? -0.6 : 0.6)]
  const P = (k) => [sec.pts[k][0], sec.pts[k][1], sec.z]
  for (let k = 1; k < sec.pts.length - 1; k++) {
    triAuto(b, P(0), P(k), P(k + 1), ref)
  }
}

/** Verilen z'de iki kesit arasında enterpolasyon yapar (cam yerleşimi için). */
function sampleSec(secs, z) {
  if (z <= secs[0].z) return secs[0]
  const last = secs[secs.length - 1]
  if (z >= last.z) return last
  for (let i = 0; i < secs.length - 1; i++) {
    const a = secs[i]
    const b = secs[i + 1]
    if (z >= a.z && z <= b.z) {
      const t = (z - a.z) / (b.z - a.z)
      return {
        z,
        hwBot: lerp(a.hwBot, b.hwBot, t),
        hwTop: lerp(a.hwTop, b.hwTop, t),
        y0: lerp(a.y0, b.y0, t),
        y1: lerp(a.y1, b.y1, t)
      }
    }
  }
  return last
}

/* ------------------------------------------------------- kutu / tekerlekler */

/** Eksen hizalı kutu (yüzler dışa bakar). */
function addBox(b, cx, cy, cz, w, h, d) {
  const x0 = cx - w / 2
  const x1 = cx + w / 2
  const y0 = cy - h / 2
  const y1 = cy + h / 2
  const z0 = cz - d / 2
  const z1 = cz + d / 2
  b.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]) // +X
  b.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]) // -X
  b.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]) // +Y
  b.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]) // -Y
  b.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]) // +Z
  b.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]) // -Z
}

/**
 * Tek tekerlek lastiği: silindir gövde + dış yanak halkası.
 * @param {number} xOut dış yüzey (X), @param {number} xIn iç yüzey (X)
 */
function addTyre(b, xOut, xIn, cy, cz, r, rimR, segs) {
  const ref = [(xOut + xIn) / 2, cy, cz]
  // Açılar π'den başlar: en alt nokta tam olarak y = cy - r (yani zemin) olur,
  // böylece lastik her zaman y = 0'a basar.
  const ring = (x, rad, k) => {
    const a = Math.PI + (k / segs) * Math.PI * 2
    return [x, cy + Math.cos(a) * rad, cz + Math.sin(a) * rad]
  }
  for (let k = 0; k < segs; k++) {
    const k2 = (k + 1) % segs
    // yan yüzey
    quadAuto(b, ring(xIn, r, k), ring(xOut, r, k), ring(xOut, r, k2), ring(xIn, r, k2), ref)
    // dış yanak (jant ile lastik arası)
    quadAuto(b, ring(xOut, rimR, k), ring(xOut, r, k), ring(xOut, r, k2), ring(xOut, rimR, k2), ref)
  }
}

/** Jant kapağı: dış yüzeyde disk. */
function addRim(b, planeX, cy, cz, radius, segs, side) {
  const center = [planeX, cy, cz]
  const ref = [planeX - side * 0.4, cy, cz]
  const ring = (k) => {
    const a = Math.PI + (k / segs) * Math.PI * 2
    return [planeX, cy + Math.cos(a) * radius, cz + Math.sin(a) * radius]
  }
  for (let k = 0; k < segs; k++) {
    triAuto(b, center, ring(k), ring((k + 1) % segs), ref)
  }
}

/**
 * Çamurluk kaşı (tekerlek davlumbazı izlenimi): gövde yanına binen ince yay bandı.
 * Araç yan düzleminde (Y-Z) rIn..rOut yarıçapları arasında üst yarım halka.
 */
function addArch(b, x, cy, cz, rIn, rOut, segs, side) {
  const ref = [x - side * 0.5, cy, cz]
  const a0 = 0.03
  const a1 = Math.PI - 0.03
  const pt = (rad, k) => {
    const a = a0 + (k / segs) * (a1 - a0)
    return [x, cy + Math.sin(a) * rad, cz + Math.cos(a) * rad]
  }
  for (let k = 0; k < segs; k++) {
    quadAuto(b, pt(rIn, k), pt(rOut, k), pt(rOut, k + 1), pt(rIn, k + 1), ref)
  }
}

/* ------------------------------------------------------------- stil verisi */
/**
 * Gerçek dünya oranları (metre). `body` kesitleri arka → ön sırasındadır:
 * [z, yarıGenişlikOranı(genişlik/2'ye göre), altY, üstY]
 * `cabin` kesitleri arka → ön sırasındadır:
 * [z, altYarıGenişlik, üstYarıGenişlik, altY, üstY]
 */
const STYLE_CONFIG = {
  sedan: {
    length: 4.55,
    width: 1.80,
    height: 1.45,
    wheelRadius: 0.32,
    tyreWidth: 0.21,
    rimRatio: 0.60,
    axleFront: 1.35,
    axleRear: -1.35,
    sillY: 0.26,
    beltY: 0.99,
    hoodY: 0.86,
    deckY: 0.96,
    wheelSegs: 12,
    endInset: 0.10,
    body: [
      [-2.175, 0.88, 0.34, 0.905], // bagaj kapağı ucu
      [-1.960, 0.965, 0.27, 0.955],
      [-0.150, 1.00, 0.26, 0.995],
      [1.610, 0.975, 0.27, 0.895],
      [1.990, 0.935, 0.28, 0.868],
      [2.175, 0.855, 0.33, 0.815]
    ],
    cabin: [
      [-1.620, 0.700, 0.700, 0.88, 0.950],
      [-1.050, 0.745, 0.640, 0.90, 1.435],
      [0.550, 0.745, 0.630, 0.90, 1.450],
      [1.020, 0.735, 0.715, 0.88, 0.950]
    ],
    win: { y0: 1.02, y1: 1.34, frontZ: 0.42, rearZ: -0.95, bZ: -0.12, gap: 0.10 },
    roofRails: false
  },
  hatchback: {
    length: 4.05,
    width: 1.76,
    height: 1.50,
    wheelRadius: 0.31,
    tyreWidth: 0.20,
    rimRatio: 0.60,
    axleFront: 1.25,
    axleRear: -1.25,
    sillY: 0.27,
    beltY: 1.01,
    hoodY: 0.90,
    deckY: 1.02,
    wheelSegs: 12,
    endInset: 0.09,
    body: [
      [-1.935, 0.885, 0.35, 0.965],
      [-1.720, 0.965, 0.28, 1.010],
      [-0.150, 1.00, 0.27, 1.020],
      [1.400, 0.975, 0.28, 0.925],
      [1.760, 0.935, 0.29, 0.895],
      [1.935, 0.865, 0.34, 0.845]
    ],
    cabin: [
      [-1.900, 0.680, 0.680, 0.92, 1.010],
      [-1.720, 0.720, 0.615, 0.94, 1.470],
      [0.420, 0.720, 0.610, 0.94, 1.500],
      [0.920, 0.715, 0.695, 0.90, 0.990]
    ],
    win: { y0: 1.05, y1: 1.40, frontZ: 0.30, rearZ: -1.56, bZ: -0.10, gap: 0.10 },
    roofRails: false
  },
  suv: {
    length: 4.70,
    width: 1.90,
    height: 1.78,
    wheelRadius: 0.36,
    tyreWidth: 0.24,
    rimRatio: 0.58,
    axleFront: 1.40,
    axleRear: -1.40,
    sillY: 0.42,
    beltY: 1.17,
    hoodY: 1.10,
    deckY: 1.20,
    wheelSegs: 12,
    endInset: 0.10,
    body: [
      [-2.250, 0.92, 0.50, 1.125],
      [-2.040, 0.98, 0.42, 1.190],
      [-0.150, 1.00, 0.42, 1.205],
      [1.700, 0.985, 0.42, 1.135],
      [2.100, 0.945, 0.44, 1.075],
      [2.250, 0.885, 0.50, 1.010]
    ],
    cabin: [
      [-2.100, 0.800, 0.800, 1.02, 1.215],
      [-1.950, 0.880, 0.790, 1.05, 1.700],
      [0.620, 0.880, 0.785, 1.05, 1.725],
      [1.160, 0.870, 0.845, 1.05, 1.145]
    ],
    win: { y0: 1.23, y1: 1.60, frontZ: 0.48, rearZ: -1.80, bZ: -0.06, gap: 0.10 },
    roofRails: true
  }
}

/* ---------------------------------------------------------------- üretici */
/**
 * Prosedürel araç modeli üretir.
 *
 * @param {{style?: 'sedan'|'hatchback'|'suv', seed?: number}} [opts]
 * @returns {{
 *   parts: {key: string, geo: THREE.BufferGeometry}[],
 *   size: {length: number, width: number, height: number},
 *   wheelRadius: number
 * }}
 */
export function createCarModel({ style = 'sedan', seed = 1 } = {}) {
  const C = STYLE_CONFIG[style] || STYLE_CONFIG.sedan
  const rnd = createRng(seed * 7919 + 13)

  const halfL = C.length / 2
  // Gövde yarı genişliği; dış aynalar genişlik ölçüsünü (size.width) tamamlar.
  const mirrorReach = 0.055
  const hw = C.width / 2 - mirrorReach
  // Gövde kabuğu uçlardan içeri çekilir; tampon/far/plaka gerçek uç düzlemini
  // (z = ±halfL) oluşturur. Böylece uçlar düz bir "raf" gibi görünmez.
  const frontZ = halfL
  const rearZ = -halfL
  const bodyFrontZ = halfL - C.endInset

  /* --- seed'e bağlı küçük varyasyonlar (boyut sınırları içinde) --- */
  const chB = 0.042 + rnd() * 0.026 // alt pah
  const chT = 0.050 + rnd() * 0.026 // üst pah
  const rimVar = (rnd() - 0.5) * 0.03 // jant oranı oynaması
  const grilleW = 0.44 + (rnd() - 0.5) * 0.10
  const cabTopVar = (rnd() - 0.5) * 0.03 // tavan genişliği
  const roofZVar = (rnd() - 0.5) * 0.05 // tavan boyu
  const wheelSegs = clamp(C.wheelSegs + Math.round((rnd() - 0.5) * 4), 10, 14)

  const paint = new PartBuilder()
  const glass = new PartBuilder()
  const tire = new PartBuilder()
  const rim = new PartBuilder()
  const trim = new PartBuilder()
  const headLight = new PartBuilder()
  const tailLight = new PartBuilder()
  const plate = new PartBuilder()

  /* ------------------------------------------------------------- gövde */
  const bodySecs = C.body.map(([z, wf, y0, y1]) => {
    const w = hw * wf
    return { z, y0, y1, hwBot: w, hwTop: w, pts: sectPts(w, w, y0, y1, chB, chT) }
  })
  addLoft(paint, bodySecs)

  /* -------------------------------------------------------- yeşil ev/kabin */
  const cabSecs = C.cabin.map(([z0, wb, wt, y0, y1], i) => {
    const z = i === 1 || i === 2 ? z0 + roofZVar : z0
    const topW = i === 1 || i === 2 ? wt + cabTopVar : wt
    return {
      z,
      y0,
      y1,
      hwBot: wb,
      hwTop: topW,
      pts: sectPts(wb, topW, y0, y1, chB, chT)
    }
  })
  addLoft(paint, cabSecs)

  const cabC = [
    0,
    (cabSecs[1].y0 + cabSecs[2].y1) / 2,
    (cabSecs[0].z + cabSecs[3].z) / 2
  ]

  /* ----------------------------------------------------------- camlar */
  // Ön cam (tavan ön kenarı → ön panel)
  {
    const zT = cabSecs[2].z + 0.012
    const yT = cabSecs[2].y1 - 0.018
    const xT = cabSecs[2].hwTop - 0.030
    const zB = cabSecs[3].z - 0.020
    const yB = cabSecs[3].y1 - 0.020
    const xB = cabSecs[3].hwTop - 0.032
    const q = [[-xT, yT, zT], [xT, yT, zT], [xB, yB, zB], [-xB, yB, zB]]
      .map((p) => pushOut(p, cabC, 0.010))
    quadAuto(glass, q[0], q[1], q[2], q[3], cabC)
  }
  // Arka cam (tavan arka kenarı → bagaj/kapak)
  {
    const zT = cabSecs[1].z - 0.012
    const yT = cabSecs[1].y1 - 0.018
    const xT = cabSecs[1].hwTop - 0.030
    const zB = cabSecs[0].z + 0.022
    const yB = cabSecs[0].y1 - 0.016
    const xB = cabSecs[0].hwTop - 0.030
    const q = [[-xT, yT, zT], [xT, yT, zT], [xB, yB, zB], [-xB, yB, zB]]
      .map((p) => pushOut(p, cabC, 0.010))
    quadAuto(glass, q[0], q[1], q[2], q[3], cabC)
  }

  // Yarı profilli yan camlar: verilen z'de kabin yüzeyinin x'ini verir
  const sideX = (z, y, off) => {
    const s = sampleSec(cabSecs, z)
    const t = clamp((y - s.y0) / Math.max(1e-4, s.y1 - s.y0), 0, 1)
    return lerp(s.hwBot, s.hwTop, t) + off
  }
  const W = C.win
  for (const s of [-1, 1]) {
    const bands = [
      [W.bZ + W.gap / 2, W.frontZ], // ön kapı camı
      [W.rearZ, W.bZ - W.gap / 2] // arka kapı camı
    ]
    for (const [zA, zB] of bands) {
      const lxA = sideX(zA, W.y0, 0.008)
      const uxA = sideX(zA, W.y1, 0.008)
      const lxB = sideX(zB, W.y0, 0.008)
      const uxB = sideX(zB, W.y1, 0.008)
      quadAuto(
        glass,
        [s * lxA, W.y0, zA],
        [s * uxA, W.y1, zA],
        [s * uxB, W.y1, zB],
        [s * lxB, W.y0, zB],
        cabC
      )
    }
  }

  /* ------------------------------------------------------- tekerlekler */
  const segs = wheelSegs
  const rimR = C.wheelRadius * (C.rimRatio + rimVar)
  const outerX = hw - 0.03
  for (const s of [-1, 1]) {
    const xOut = s * outerX
    const xIn = xOut - s * C.tyreWidth
    for (const az of [C.axleFront, C.axleRear]) {
      addTyre(tire, xOut, xIn, C.wheelRadius, az, C.wheelRadius, rimR, segs)
      addRim(rim, xOut + s * 0.005, C.wheelRadius, az, rimR + 0.006, segs, s)
    }
  }

  /* ------------------------------------------------------------ trim */
  /** Verilen z'de gövde yarı genişliği (tampon/kaş yerleşimi için). */
  const bodyHwAt = (z) => sampleSec(bodySecs, z).hwBot

  const noseHw = bodyHwAt(bodyFrontZ) // gövde uç yüzü yarı genişliği
  const bumperH = 0.21
  const bumperY = C.sillY - 0.01 + bumperH / 2
  const bumperW = 2 * noseHw - 0.03
  // Tampon gövde ucundan ±endInset kadar dışarı taşar → uzunluk ölçüsünü tamamlar.
  const bumperD = C.endInset - 0.008
  const bumperZ = frontZ - 0.004 - bumperD / 2
  addBox(trim, 0, bumperY, bumperZ, bumperW, bumperH, bumperD)
  addBox(trim, 0, bumperY, -bumperZ, bumperW, bumperH, bumperD)

  // çamurluk kaşları (davlumbaz izlenimi)
  for (const s of [-1, 1]) {
    for (const az of [C.axleFront, C.axleRear]) {
      addArch(trim, s * (hw + 0.004), C.wheelRadius, az,
        C.wheelRadius + 0.018, C.wheelRadius + 0.072, 5, s)
    }
  }

  // marşpiyel (rocker) çıtaları
  const rockerLen = (Math.abs(C.axleFront) - 0.46) * 2
  for (const s of [-1, 1]) {
    addBox(trim, s * (hw - 0.012), C.sillY + 0.006, 0, 0.05, 0.075, rockerLen)
  }

  // ön panel üstü: ızgara + alt hava girişi
  const grilleTopY = C.hoodY - 0.06
  const grilleBotY = bumperY + bumperH / 2 + 0.02
  addBox(trim, 0, (grilleTopY + grilleBotY) / 2, frontZ - 0.043,
    grilleW, grilleTopY - grilleBotY, 0.07)
  addBox(trim, 0, bumperY - 0.045, frontZ - 0.053,
    grilleW * 0.9, 0.09, 0.06)

  // kapı kolları
  const handleY = C.beltY - 0.13
  for (const s of [-1, 1]) {
    addBox(trim, s * (hw + 0.004), handleY, 0.02, 0.035, 0.045, 0.16)
  }

  // yan aynalar (A sütunu dibinde: kol + gövde) — en dış nokta size.width'i verir.
  // Kol, kabin yan yüzeyinden ayna gövdesine kadar uzanır; havada asılı kalmaz.
  const mirrorZ = cabSecs[2].z - 0.10
  const mirrorY = W.y0 + 0.055
  const mirrorHeadW = 0.068
  const mirrorOuter = C.width / 2 - 0.002
  const mirrorHeadX = mirrorOuter - mirrorHeadW / 2
  const mirrorRootX = sideX(mirrorZ, mirrorY, -0.004) // kabin yan yüzeyi
  const stalkX0 = mirrorRootX
  const stalkX1 = mirrorHeadX + mirrorHeadW / 2 - 0.02
  for (const s of [-1, 1]) {
    addBox(trim, s * ((stalkX0 + stalkX1) / 2), mirrorY, mirrorZ,
      Math.max(0.04, stalkX1 - stalkX0), 0.026, 0.05)
    addBox(trim, s * mirrorHeadX, mirrorY + 0.024, mirrorZ,
      mirrorHeadW, 0.072, 0.112)
  }

  // cam çerçevesi / bel hattı çıtaları
  const beltZ0 = cabSecs[1].z + 0.02
  const beltZ1 = cabSecs[2].z - 0.02
  const beltX = cabSecs[2].hwBot + 0.004
  for (const s of [-1, 1]) {
    addBox(trim, s * beltX, W.y0 - 0.022, (beltZ0 + beltZ1) / 2, 0.03, 0.028, beltZ1 - beltZ0)
  }

  // egzoz
  addBox(trim, bumperW * 0.28, bumperY - 0.02, rearZ + 0.07, 0.09, 0.065, 0.12)

  // SUV tavan barları (yükseklik ölçüsünü tamamlar)
  if (C.roofRails) {
    const railX = cabSecs[2].hwTop - 0.07
    const railZ0 = cabSecs[1].z + 0.22
    const railZ1 = cabSecs[2].z - 0.22
    const railY = C.height - 0.026
    for (const s of [-1, 1]) {
      addBox(trim, s * railX, railY, (railZ0 + railZ1) / 2, 0.055, 0.052, railZ1 - railZ0)
    }
  }

  /* ----------------------------------------------------------- farlar */
  // Far yuvaları: ızgaranın iki yanında, gövde uç yüzünün hemen önünde.
  const headH = 0.115
  const headY = C.hoodY - 0.145
  const headX = noseHw - 0.20
  const headD = 0.075
  for (const s of [-1, 1]) {
    addBox(headLight, s * headX, headY, frontZ - 0.006 - headD / 2, 0.27, headH, headD)
  }

  /* ------------------------------------------------------------ stoplar */
  const tailH = 0.115
  const tailY = C.deckY - 0.115
  const tailX = noseHw - 0.21
  for (const s of [-1, 1]) {
    addBox(tailLight, s * tailX, tailY, rearZ + 0.006 + headD / 2, 0.29, tailH, headD)
  }

  /* ------------------------------------------------------------ plakalar */
  // Plaka tam uç düzlemde; tampon 4 mm geride olduğu için z-fighting yok.
  const plateY = bumperY
  const plateW = 0.42
  const plateH = 0.10
  const plateZf = frontZ
  const plateZr = rearZ
  quadAuto(
    plate,
    [-plateW / 2, plateY - plateH / 2, plateZf],
    [plateW / 2, plateY - plateH / 2, plateZf],
    [plateW / 2, plateY + plateH / 2, plateZf],
    [-plateW / 2, plateY + plateH / 2, plateZf],
    [0, plateY, frontZ - 0.4]
  )
  quadAuto(
    plate,
    [-plateW / 2, plateY - plateH / 2, plateZr],
    [plateW / 2, plateY - plateH / 2, plateZr],
    [plateW / 2, plateY + plateH / 2, plateZr],
    [-plateW / 2, plateY + plateH / 2, plateZr],
    [0, plateY, rearZ + 0.4]
  )

  /* ------------------------------------------------------------ çıktı */
  const parts = []
  const slots = [
    ['paint', paint],
    ['glass', glass],
    ['tire', tire],
    ['rim', rim],
    ['trim', trim],
    ['headLight', headLight],
    ['tailLight', tailLight],
    ['plate', plate]
  ]
  for (const [key, b] of slots) {
    if (b.buf.length === 0) continue
    parts.push({ key, geo: b.geometry() })
  }

  return {
    parts,
    size: { length: C.length, width: C.width, height: C.height },
    wheelRadius: C.wheelRadius
  }
}
