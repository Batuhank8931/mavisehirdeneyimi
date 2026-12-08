/**
 * models/FoliageModels.js — Prosedürel Ege/Akdeniz bitki örtüsü.
 *
 * Hurma (washingtonia/date palm), çınar, kızılçam, servi (cypress), süs çalısı
 * ve düzenli budanmış çit koşusu üretir. Harici model/doku yok; her şey kodla
 * kurulur ve deterministik bir LCG PRNG ile tohumlanır (`seed`).
 *
 * Performans kuralları:
 *  - Her dönüş değeri, malzeme anahtarı başına TEK birleşik BufferGeometry içerir.
 *  - Yalnızca `position`, `normal`, `uv` öznitelikleri bulunur.
 *  - Geometriler indekssizdir → `computeVertexNormals()` yüzey başına normal
 *    üretir, yani düz gölgeli (flat-shaded) low-poly görünüm elde edilir.
 *  - Her model `y = 0` zeminine basar, X/Z'de orijine göre ortalanır.
 */

import * as THREE from 'three'

/** Modelin kullanabileceği malzeme anahtarları (dışa açık sözleşme). */
export const FOLIAGE_MATERIAL_KEYS = ['trunk', 'frond', 'leaf', 'leafDark', 'bush', 'hedge', 'soil']

/* ================================================================ yardımcılar */

/**
 * Tohumdan türetilen deterministik LCG (sayısal taşma denetimli 32 bit).
 * `Math.random` hiçbir yerde kullanılmaz.
 * @param {number} seed
 */
function makeRng(seed) {
  let s = (Math.floor(Math.abs(Number(seed) || 1) * 1000003) ^ 0x2545f491) >>> 0
  if (s === 0) s = 0x1a2b3c4d
  return {
    /** 0..1 arası rastgele */
    next() {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0
      return s / 4294967296
    },
    /** a..b arası rastgele */
    range(a, b) {
      return a + (b - a) * this.next()
    },
    /** -a..+a arası rastgele */
    sym(a) {
      return (2 * this.next() - 1) * a
    }
  }
}

/**
 * İndekssiz üçgen biriktirici. Yalnızca position + uv toplar, normaller
 * `build()` içinde bir kez hesaplanır.
 */
class GeoBuilder {
  constructor() {
    /** @type {number[]} */
    this.pos = []
    /** @type {number[]} */
    this.uv = []
  }

  _vert(v) {
    this.pos.push(v[0], v[1], v[2])
    this.uv.push((v[0] + v[2]) * 0.4, v[1] * 0.4)
  }

  /** Üçgen (saat yönünün tersi = dışa bakan yüz). */
  tri(a, b, c) {
    this._vert(a)
    this._vert(b)
    this._vert(c)
  }

  /** Dörtgen: a→b→c→d çevre sırası. */
  quad(a, b, c, d) {
    this.tri(a, b, c)
    this.tri(a, c, d)
  }

  /** Yüz normalini `dir` yönüne çevirerek dörtgen ekler. */
  quadDir(a, b, c, d, dir) {
    const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1])
    const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])
    const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    if (nx * dir[0] + ny * dir[1] + nz * dir[2] < 0) this.quad(a, d, c, b)
    else this.quad(a, b, c, d)
  }

  /** Yüzü `o` noktasından uzağa bakacak biçimde dörtgen ekler. */
  quadOut(a, b, c, d, o) {
    this.quadDir(a, b, c, d, [
      (a[0] + b[0] + c[0] + d[0]) * 0.25 - o[0],
      (a[1] + b[1] + c[1] + d[1]) * 0.25 - o[1],
      (a[2] + b[2] + c[2] + d[2]) * 0.25 - o[2]
    ])
  }

  /** Yüzü `o` noktasından uzağa bakacak biçimde üçgen ekler. */
  triOut(a, b, c, o) {
    const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1])
    const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])
    const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    const mx = (a[0] + b[0] + c[0]) / 3 - o[0]
    const my = (a[1] + b[1] + c[1]) / 3 - o[1]
    const mz = (a[2] + b[2] + c[2]) / 3 - o[2]
    if (nx * mx + ny * my + nz * mz < 0) this.tri(a, c, b)
    else this.tri(a, b, c)
  }

  /** Hazır bir THREE geometrisini (matris uygulanmış) biriktiriciye aktarır. */
  add(geo, matrix) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone()
    if (matrix) g.applyMatrix4(matrix)
    const p = g.attributes.position.array
    for (let i = 0; i < p.length; i += 3) this._vert([p[i], p[i + 1], p[i + 2]])
    g.dispose()
  }

  /** @returns {number} biriken üçgen sayısı */
  get triangleCount() {
    return this.pos.length / 9
  }

  /** @returns {THREE.BufferGeometry|null} birleşik, düz gölgeli geometri */
  build() {
    if (!this.pos.length) return null
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    geo.computeVertexNormals()
    this.pos = []
    this.uv = []
    return geo
  }
}

/** Malzeme anahtarı başına tembel GeoBuilder yuvası. */
function createSlots() {
  /** @type {Map<string, GeoBuilder>} */
  const slots = new Map()
  return {
    get(key) {
      let b = slots.get(key)
      if (!b) {
        b = new GeoBuilder()
        slots.set(key, b)
      }
      return b
    },
    /** @returns {{key:string, geo:THREE.BufferGeometry}[]} */
    finish() {
      const parts = []
      for (const [key, b] of slots) {
        const geo = b.build()
        if (geo) parts.push({ key, geo })
      }
      return parts
    }
  }
}

/** Parçaların en yüksek tepe noktası (metre). */
function measureHeight(parts) {
  let top = 0
  for (const p of parts) {
    const a = p.geo.attributes.position.array
    for (let i = 1; i < a.length; i += 3) if (a[i] > top) top = a[i]
  }
  return top
}

/**
 * Modelin gerçek yüksekliğini istenen değere oturtur (±%0,5 tolerans; aşılırsa
 * tüm parçalar tek tip oranla ölçeklenir → oranlar bozulmaz).
 * @param {{geo:THREE.BufferGeometry}[]} parts
 * @param {number|null} target
 */
function fitHeight(parts, target) {
  let h = measureHeight(parts)
  if (!target || h < 1e-4) return h
  const k = target / h
  if (Math.abs(k - 1) >= 0.005) {
    for (const p of parts) {
      p.geo.scale(k, k, k)
      p.geo.computeVertexNormals()
    }
    h = measureHeight(parts)
  }
  return h
}

/** Sonuç nesnesini kurar (sözleşmedeki tek şekil). */
function makeResult(parts, { targetHeight = null, colliderRadius = 0, colliderSize = null } = {}) {
  const height = fitHeight(parts, targetHeight)
  return { parts, height, colliderRadius, colliderSize }
}

/**
 * Parçaları zemine oturtur: en alt nokta `y = 0`'ın altındaysa yukarı kaydırır.
 * @param {{geo:THREE.BufferGeometry}[]} parts
 */
function seatOnGround(parts) {
  let minY = Infinity
  for (const p of parts) {
    const a = p.geo.attributes.position.array
    for (let i = 1; i < a.length; i += 3) if (a[i] < minY) minY = a[i]
  }
  if (!Number.isFinite(minY) || minY >= 0) return
  for (const p of parts) {
    p.geo.translate(0, -minY, 0)
    p.geo.computeVertexNormals()
  }
}

/* ------------------------------------------------------- ortak geometri parçaları */

/**
 * Nokta zinciri boyunca konik boru (ince gövde, dal, taç yuvası).
 * @param {GeoBuilder} b
 * @param {number[][]} pts merkez noktaları [x,y,z]
 * @param {number[]} radii her halka yarıçapı
 * @param {number} sides çevre kenar sayısı
 * @param {boolean} capTop üst kapağı kapat
 */
function addTube(b, pts, radii, sides, capTop = false) {
  const rings = []
  for (let i = 0; i < pts.length; i++) {
    const x = pts[i][0]
    const y = pts[i][1]
    const z = pts[i][2]
    const r = radii[i]
    const ring = []
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2
      ring.push([x + Math.cos(a) * r, y, z + Math.sin(a) * r])
    }
    rings.push(ring)
  }
  for (let i = 0; i < rings.length - 1; i++) {
    const ax = (pts[i][0] + pts[i + 1][0]) * 0.5
    const ay = (pts[i][1] + pts[i + 1][1]) * 0.5
    const az = (pts[i][2] + pts[i + 1][2]) * 0.5
    for (let j = 0; j < sides; j++) {
      const j2 = (j + 1) % sides
      b.quadOut(rings[i][j], rings[i][j2], rings[i + 1][j2], rings[i + 1][j], [ax, ay, az])
    }
  }
  if (capTop) {
    const last = rings[rings.length - 1]
    const c = pts[pts.length - 1]
    const hub = [c[0], c[1], c[2]]
    const o = [c[0], c[1] + 1, c[2]]
    for (let j = 0; j < sides; j++) b.triOut(last[j], last[(j + 1) % sides], hub, o)
  }
  return rings
}

/**
 * Dar ve düzensiz koni — ince çam katları için.
 * @param {GeoBuilder} b
 * @param {number} cx @param {number} y0 @param {number} cz
 * @param {number} R taban yarıçapı @param {number} hgt yükseklik
 * @param {number} sides @param {{sym:(a:number)=>number}} rng @param {number} lump
 */
function addIrregularCone(b, cx, y0, cz, R, hgt, sides, rng, lump = 0.12) {
  const base = []
  const shoulder = []
  const upper = []
  for (let j = 0; j < sides; j++) {
    const a = (j / sides) * Math.PI * 2
    const r = R * (1 + rng.sym(lump))
    base.push([cx + Math.cos(a) * r, y0 + rng.sym(hgt * 0.04), cz + Math.sin(a) * r])
    shoulder.push([
      cx + Math.cos(a) * r * 0.72,
      y0 + hgt * (0.36 + rng.sym(0.04)),
      cz + Math.sin(a) * r * 0.72
    ])
    upper.push([
      cx + Math.cos(a) * r * 0.36,
      y0 + hgt * (0.74 + rng.sym(0.04)),
      cz + Math.sin(a) * r * 0.36
    ])
  }
  const apex = [cx, y0 + hgt, cz]
  const band = (lo, hi, yLo, yHi) => {
    for (let j = 0; j < sides; j++) {
      const j2 = (j + 1) % sides
      const oy = yLo + (yHi - yLo) * 0.5
      b.quadOut(lo[j], lo[j2], hi[j2], hi[j], [cx, oy, cz])
    }
  }
  band(base, shoulder, y0, y0 + hgt * 0.36)
  band(shoulder, upper, y0 + hgt * 0.36, y0 + hgt * 0.74)
  for (let j = 0; j < sides; j++) {
    const j2 = (j + 1) % sides
    b.triOut(upper[j], upper[j2], apex, [cx, y0 + hgt * 0.86, cz])
  }
}

/**
 * Düşük poligonlu, hafif tümsekli yaprak topağı (ikosahedron).
 * @param {GeoBuilder} b
 * @param {number} cx @param {number} cy @param {number} cz
 * @param {number} rx @param {number} ry @param {number} rz
 * @param {number} detail
 * @param {number} phase
 * @param {number} lump
 */
function addBlob(b, cx, cy, cz, rx, ry, rz, detail, phase = 0, lump = 0.14) {
  const g = new THREE.IcosahedronGeometry(1, detail)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i)
    const y = p.getY(i)
    const z = p.getZ(i)
    const k =
      1 +
      lump *
        (Math.sin(x * 5.7 + y * 3.1 + z * 7.3 + phase) * 0.55 +
          Math.sin(x * 11.3 - y * 7.9 + z * 4.7 + phase * 2.1) * 0.45)
    p.setXYZ(i, x * k, y * k, z * k)
  }
  p.needsUpdate = true
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(cx, cy, cz),
    new THREE.Quaternion(),
    new THREE.Vector3(rx, ry, rz)
  )
  b.add(g, m)
  g.dispose()
}

/* ==================================================================== hurma */

/**
 * İnce gövdeli, alçak/orta boylu Akdeniz hurması.
 * @param {{seed?:number, height?:number}} [opts]
 */
export function createPalmTree({ seed = 1, height = 6.4 } = {}) {
  const rng = makeRng(seed)
  const S = Math.max(2.6, Number(height) || 6.4)
  const slots = createSlots()
  const trunk = slots.get('trunk')
  const frondB = slots.get('frond')

  const trunkH = S * 0.76
  const leanDir = rng.range(0, Math.PI * 2)
  const lean = S * rng.range(0.01, 0.04)
  const phase = rng.range(0, Math.PI * 2)
  // Daha ince gövde tabanı
  const rb = 0.095 + S * 0.01
  const rings = 7
  const pts = []
  const radii = []
  for (let i = 0; i <= rings; i++) {
    const t = i / rings
    const lat = lean * Math.pow(t, 1.9) + Math.sin(t * 2.4 + phase) * 0.025 * S * t * t
    const wob = Math.sin(t * 5.2 + phase * 1.7) * 0.015 * S * t
    pts.push([
      Math.cos(leanDir) * lat + Math.cos(leanDir + 1.57) * wob,
      trunkH * t,
      Math.sin(leanDir) * lat + Math.sin(leanDir + 1.57) * wob
    ])
    radii.push(rb * (1 - 0.52 * t) * (i % 2 === 0 ? 1 : 0.93))
  }
  addTube(trunk, pts, radii, 8, true)

  const top = pts[pts.length - 1]
  const crownY = top[1]

  addTube(
    trunk,
    [
      [top[0], crownY - S * 0.015, top[2]],
      [top[0], crownY + S * 0.025, top[2]]
    ],
    [rb * 0.55, rb * 1.1],
    8
  )

  // Daha dar ve kısa palmiye yaprakları
  const nF = 9 + (rng.next() < 0.5 ? 0 : 1)
  const Lbase = S * 0.24
  const w0 = S * 0.02 + 0.028
  const nodes = 5
  const crownPhase = rng.range(0, Math.PI * 2)
  for (let f = 0; f < nF; f++) {
    const ang = (f / nF) * Math.PI * 2 + rng.sym(0.14)
    const len = Lbase * (1 + 0.2 * Math.sin(ang * 2 + crownPhase)) * rng.range(0.95, 1.05)
    const upK = rng.range(0.45, 0.9)
    const droopK = rng.range(0.85, 1.35)
    const ca = Math.cos(ang)
    const sa = Math.sin(ang)
    const px = -sa
    const pz = ca
    const ringList = []
    for (let i = 0; i <= nodes; i++) {
      const u = i / nodes
      const r = len * u
      const y = crownY + len * (upK * u - droopK * u * u * 0.9)
      const cx = top[0] + ca * r
      const cz = top[2] + sa * r
      const w = w0 * Math.pow(1 - u, 0.82)
      ringList.push([
        [cx, y + w * 0.55, cz],
        [cx + px * w, y + w * 0.04, cz + pz * w],
        [cx, y - w * 0.35, cz],
        [cx - px * w, y + w * 0.04, cz - pz * w]
      ])
    }
    for (let i = 0; i < nodes; i++) {
      const o = [
        (ringList[i][0][0] + ringList[i + 1][0][0]) * 0.5,
        (ringList[i][0][1] + ringList[i + 1][0][1]) * 0.5,
        (ringList[i][0][2] + ringList[i + 1][0][2]) * 0.5
      ]
      for (let j = 0; j < 4; j++) {
        const j2 = (j + 1) % 4
        frondB.quadOut(ringList[i][j], ringList[i][j2], ringList[i + 1][j2], ringList[i + 1][j], o)
      }
    }
  }

  const nCluster = rng.next() < 0.75 ? 2 : 1
  for (let i = 0; i < nCluster; i++) {
    const ang = rng.range(0, Math.PI * 2)
    const off = S * rng.range(0.025, 0.05)
    const rr = S * rng.range(0.018, 0.026) + 0.035
    addBlob(
      trunk,
      top[0] + Math.cos(ang) * off,
      crownY - S * 0.06,
      top[2] + Math.sin(ang) * off,
      rr,
      rr * 1.7,
      rr,
      0,
      rng.range(0, 6)
    )
  }

  return makeResult(slots.finish(), { targetHeight: S, colliderRadius: 0.24 })
}

/* ==================================================================== çınar */

/**
 * İnce gövdeli, daha dar ve alçak taçlı park/kaldırım ağacı.
 * @param {{seed?:number, height?:number}} [opts]
 */
export function createPlaneTree({ seed = 1, height = 5.6 } = {}) {
  const rng = makeRng(seed + 101)
  const S = Math.max(2.4, Number(height) || 5.6)
  const slots = createSlots()
  const trunkB = slots.get('trunk')
  const leafB = slots.get('leaf')
  const darkB = slots.get('leafDark')

  // ---- daha ince gövde
  const trunkH = S * 0.38
  const rb = S * 0.028 + 0.04
  const leanDir = rng.range(0, Math.PI * 2)
  const lean = S * rng.range(0.005, 0.02)
  addTube(
    trunkB,
    [
      [0, 0, 0],
      [Math.cos(leanDir) * lean * 0.4, trunkH * 0.55, Math.sin(leanDir) * lean * 0.4],
      [Math.cos(leanDir) * lean, trunkH, Math.sin(leanDir) * lean]
    ],
    [rb, rb * 0.78, rb * 0.65],
    8,
    true
  )

  // ---- ince ana dallar
  const nB = 3
  for (let i = 0; i < nB; i++) {
    const a = (i / nB) * Math.PI * 2 + rng.sym(0.45)
    const reach = S * rng.range(0.1, 0.16)
    const start = [0, trunkH * rng.range(0.75, 0.96), 0]
    const mid = [Math.cos(a) * reach * 0.5, trunkH + S * rng.range(0.07, 0.12), Math.sin(a) * reach * 0.5]
    const end = [Math.cos(a) * reach, trunkH + S * rng.range(0.14, 0.22), Math.sin(a) * reach]
    addTube(trunkB, [start, mid, end], [rb * 0.44, rb * 0.28, rb * 0.14], 6, true)
  }

  // ---- daha dar ve kompakt taç
  const cyBase = trunkH
  const lum = rng.range(0, 6)
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + rng.sym(0.45)
    const ring = i === 0 ? S * 0.03 : S * rng.range(0.1, 0.17)
    const cy = cyBase + S * (i === 0 ? 0.32 : rng.range(0.2, 0.32))
    const rr = S * rng.range(0.135, 0.18)
    const blobB = rng.next() < 0.35 ? darkB : leafB
    addBlob(
      blobB,
      Math.cos(a) * ring,
      cy,
      Math.sin(a) * ring,
      rr,
      rr * rng.range(0.78, 0.92),
      rr * rng.range(0.92, 1.05),
      1,
      lum + i * 1.7
    )
  }
  const aFill = rng.range(0, Math.PI * 2)
  const rFill = S * rng.range(0.12, 0.18)
  const rrFill = S * rng.range(0.095, 0.13)
  addBlob(
    rng.next() < 0.4 ? darkB : leafB,
    Math.cos(aFill) * rFill,
    cyBase + S * rng.range(0.14, 0.24),
    Math.sin(aFill) * rFill,
    rrFill,
    rrFill * 0.88,
    rrFill,
    0,
    lum + 9
  )

  return makeResult(slots.finish(), { targetHeight: S, colliderRadius: 0.26 })
}

/* ==================================================================== çam */

/**
 * İnce gövdeli, dar konik katlı ve daha alçak kızılçam.
 * @param {{seed?:number, height?:number}} [opts]
 */
export function createPineTree({ seed = 1, height = 6.2 } = {}) {
  const rng = makeRng(seed + 313)
  const S = Math.max(2.6, Number(height) || 6.2)
  const slots = createSlots()
  const trunkB = slots.get('trunk')
  const leafB = slots.get('leaf')
  const darkB = slots.get('leafDark')

  // ---- ince gövde
  const trunkH = S * 0.9
  const rb = S * 0.022
  const leanDir = rng.range(0, Math.PI * 2)
  const lean = S * rng.range(0.002, 0.012)
  addTube(
    trunkB,
    [
      [0, 0, 0],
      [Math.cos(leanDir) * lean * 0.4, trunkH * 0.45, Math.sin(leanDir) * lean * 0.4],
      [Math.cos(leanDir) * lean, trunkH, Math.sin(leanDir) * lean]
    ],
    [rb, rb * 0.72, rb * 0.34],
    8,
    true
  )

  // ---- dar ve kompakt konik katlar
  const nT = 3
  const tierH = S * 0.28
  for (let i = 0; i < nT; i++) {
    const t = i / Math.max(1, nT - 1)
    const topY = S * (0.46 + 0.25 * i) * rng.range(0.97, 1.03)
    const R = S * (0.175 - 0.08 * t) * rng.range(0.92, 1.08)
    const b = i % 2 === 0 ? leafB : rng.next() < 0.45 ? darkB : leafB
    addIrregularCone(
      b,
      Math.cos(leanDir) * lean * t * 0.7,
      topY - tierH,
      Math.sin(leanDir) * lean * t * 0.7,
      R,
      tierH,
      10,
      rng,
      0.13
    )
  }

  return makeResult(slots.finish(), { targetHeight: S, colliderRadius: 0.24 })
}

/* =================================================================== servi */

/**
 * İnce, zarif servi.
 * @param {{seed?:number, height?:number}} [opts]
 */
export function createCypressTree({ seed = 1, height = 5.2 } = {}) {
  const rng = makeRng(seed + 577)
  const S = Math.max(2.0, Number(height) || 5.2)
  const slots = createSlots()
  const trunkB = slots.get('trunk')
  const darkB = slots.get('leafDark')

  const trunkH = S * 0.32
  addTube(
    trunkB,
    [
      [0, 0, 0],
      [0, trunkH * 0.6, 0],
      [0, trunkH, 0]
    ],
    [S * 0.016 + 0.025, S * 0.012 + 0.02, S * 0.009 + 0.015],
    6,
    true
  )

  const prof = [
    [0.14, 0.26],
    [0.25, 0.58],
    [0.37, 0.82],
    [0.49, 0.94],
    [0.61, 0.86],
    [0.73, 0.66],
    [0.84, 0.42],
    [0.93, 0.22]
  ]
  const sides = 10
  const widthK = S * rng.range(0.075, 0.095)
  const phase = rng.range(0, 6)
  const rings = []
  for (let i = 0; i < prof.length; i++) {
    const ty = prof[i][0]
    const rf = prof[i][1]
    const ring = []
    const rBase = widthK * rf * rng.range(0.94, 1.06)
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2 + Math.sin(ty * 4 + phase) * 0.06
      const jit = 1 + rng.sym(0.07)
      ring.push([Math.cos(a) * rBase * jit, ty * S, Math.sin(a) * rBase * jit])
    }
    rings.push(ring)
  }
  const apex = [0, S, 0]
  for (let i = 0; i < rings.length - 1; i++) {
    const oy = (prof[i][0] + prof[i + 1][0]) * 0.5 * S
    for (let j = 0; j < sides; j++) {
      const j2 = (j + 1) % sides
      darkB.quadOut(rings[i][j], rings[i][j2], rings[i + 1][j2], rings[i + 1][j], [0, oy, 0])
    }
  }
  const lastRing = rings[rings.length - 1]
  for (let j = 0; j < sides; j++) {
    darkB.triOut(lastRing[j], lastRing[(j + 1) % sides], apex, [0, S * 0.82, 0])
  }
  const firstRing = rings[0]
  for (let j = 0; j < sides; j++) {
    darkB.triOut(firstRing[j], firstRing[(j + 1) % sides], [0, prof[0][0] * S, 0], [0, -1, 0])
  }

  return makeResult(slots.finish(), { targetHeight: S, colliderRadius: 0.2 })
}

/* ==================================================================== çalı */

/**
 * Alçak süs çalısı.
 * @param {{seed?:number, radius?:number}} [opts]
 */
export function createShrub({ seed = 1, radius = 0.75 } = {}) {
  const rng = makeRng(seed + 707)
  const R = Math.max(0.25, Number(radius) || 0.75)
  const slots = createSlots()
  const bushB = slots.get('bush')
  const phase = rng.range(0, 6)

  addBlob(bushB, 0, R * 0.28, 0, R * 0.86, R * 0.36, R * 0.82, 0, phase, 0.1)

  const n = 3
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng.sym(0.6)
    const ring = R * rng.range(0.1, 0.22)
    const rr = R * rng.range(0.45, 0.56)
    addBlob(
      bushB,
      Math.cos(a) * ring,
      R * rng.range(0.38, 0.52),
      Math.sin(a) * ring,
      rr,
      rr * rng.range(0.76, 0.9),
      rr * rng.range(0.84, 0.98),
      1,
      phase + i * 2.2
    )
  }

  const parts = slots.finish()
  seatOnGround(parts)
  return makeResult(parts, {
    colliderRadius: 0,
    colliderSize: { w: R * 1.8, d: R * 1.8 }
  })
}

/* ==================================================================== çit */

/**
 * Düz budanmış çit koşusu.
 * @param {{length?:number, height?:number, seed?:number}} [opts]
 */
export function createHedgeRun({ length = 6, height = 0.75, seed = 1 } = {}) {
  const rng = makeRng(seed + 919)
  const L = Math.max(0.6, Number(length) || 6)
  const H = Math.max(0.25, Number(height) || 0.75)
  const HD = 0.4
  const slots = createSlots()
  const hedgeB = slots.get('hedge')
  const soilB = slots.get('soil')

  const prof = [
    [-HD, 0],
    [HD, 0],
    [HD, H * 0.58],
    [HD * 0.8, H * 0.9],
    [0, H],
    [-HD * 0.8, H * 0.9],
    [-HD, H * 0.58]
  ]
  let area = 0
  for (let i = 0; i < prof.length; i++) {
    const a = prof[i]
    const b = prof[(i + 1) % prof.length]
    area += a[0] * b[1] - b[0] * a[1]
  }
  const ccw = area > 0
  const edgeDirs = prof.map((a, i) => {
    const b = prof[(i + 1) % prof.length]
    const dz = b[0] - a[0]
    const dy = b[1] - a[1]
    return ccw ? [0, dy, -dz] : [0, -dy, dz]
  })

  const seg = Math.max(3, Math.min(12, Math.round(L / 0.8)))
  const sections = []
  for (let i = 0; i <= seg; i++) {
    const t = i / seg
    const x = -L / 2 + L * t
    const wob = i === 0 || i === seg ? 0.35 : 1
    const hs = 1 + rng.sym(0.05) * wob
    const zs = 1 + rng.sym(0.035) * wob
    const ring = prof.map(([z, y]) => [x, y * hs, z * zs])
    sections.push(ring)
  }
  let peak = 0
  for (const ring of sections) for (const v of ring) if (v[1] > peak) peak = v[1]
  if (peak > 1e-6) {
    const ky = H / peak
    for (const ring of sections) for (const v of ring) v[1] *= ky
  }

  for (let i = 0; i < sections.length - 1; i++) {
    for (let j = 0; j < prof.length; j++) {
      const j2 = (j + 1) % prof.length
      hedgeB.quadDir(sections[i][j], sections[i][j2], sections[i + 1][j2], sections[i + 1][j], edgeDirs[j])
    }
  }
  const capEnd = (ring, sx) => {
    const cxm = ring.reduce((s, v) => s + v[1], 0) / ring.length
    const czm = ring.reduce((s, v) => s + v[2], 0) / ring.length
    for (let j = 0; j < ring.length; j++) {
      const j2 = (j + 1) % ring.length
      hedgeB.triOut(ring[j], ring[j2], [ring[j][0], cxm, czm], [sx * 2, cxm, czm])
    }
  }
  capEnd(sections[0], -1)
  capEnd(sections[sections.length - 1], 1)

  const sw = HD + 0.1
  soilB.quadDir(
    [-L / 2, 0.02, -sw],
    [L / 2, 0.02, -sw],
    [L / 2, 0.02, sw],
    [-L / 2, 0.02, sw],
    [0, 1, 0]
  )

  return makeResult(slots.finish(), {
    targetHeight: H,
    colliderRadius: 0,
    colliderSize: { w: L, d: 0.8 }
  })
}