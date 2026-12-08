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
    // Basit gezegen (planar) UV: metre cinsinden, doku tekrarına uygun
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
 * (Topakların tümsek deformasyonu tabanı hafifçe aşağı taşıyabilir.)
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
 * Nokta zinciri boyunca konik boru (gövde, dal, lifli taç yuvası).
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
 * Düzensiz (kenar başına yarıçapı oynatılmış) koni — çam katları için.
 * @param {GeoBuilder} b
 * @param {number} cx @param {number} y0 @param {number} cz
 * @param {number} R taban yarıçapı @param {number} hgt yükseklik
 * @param {number} sides @param {{sym:(a:number)=>number}} rng @param {number} lump
 */
function addIrregularCone(b, cx, y0, cz, R, hgt, sides, rng, lump = 0.15) {
  const base = []
  const shoulder = []
  const upper = []
  for (let j = 0; j < sides; j++) {
    const a = (j / sides) * Math.PI * 2
    const r = R * (1 + rng.sym(lump))
    base.push([cx + Math.cos(a) * r, y0 + rng.sym(hgt * 0.05), cz + Math.sin(a) * r])
    shoulder.push([
      cx + Math.cos(a) * r * 0.78,
      y0 + hgt * (0.34 + rng.sym(0.05)),
      cz + Math.sin(a) * r * 0.78
    ])
    upper.push([
      cx + Math.cos(a) * r * 0.42,
      y0 + hgt * (0.72 + rng.sym(0.05)),
      cz + Math.sin(a) * r * 0.42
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
  band(base, shoulder, y0, y0 + hgt * 0.34)
  band(shoulder, upper, y0 + hgt * 0.34, y0 + hgt * 0.72)
  for (let j = 0; j < sides; j++) {
    const j2 = (j + 1) % sides
    b.triOut(upper[j], upper[j2], apex, [cx, y0 + hgt * 0.85, cz])
  }
}

/**
 * Düşük poligonlu, hafif tümsekli yaprak topağı (ikosahedron).
 * Deformasyon konumun fonksiyonudur → paylaşılan köşelerde çatlak oluşmaz.
 * @param {GeoBuilder} b
 * @param {number} cx @param {number} cy @param {number} cz
 * @param {number} rx @param {number} ry @param {number} rz
 * @param {number} detail 0 → 20, 1 → 80 üçgen
 * @param {number} phase desen fazı (tümsek farkı)
 */
function addBlob(b, cx, cy, cz, rx, ry, rz, detail, phase = 0, lump = 0.16) {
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
 * Akdeniz hurması (washingtonia / date palm) — sahil bulvarları için.
 * Konik, hafif eğri halkalı gövde + taçtan ışınsal uzanan kemerli palmiyeler
 * + taç altında 1-2 hurma/polen salkımı.
 *
 * @param {{seed?:number, height?:number}} [opts]
 * @returns {{parts:{key:string,geo:THREE.BufferGeometry}[], height:number,
 *            colliderRadius:number, colliderSize:null}}
 */
export function createPalmTree({ seed = 1, height = 9.5 } = {}) {
  const rng = makeRng(seed)
  const S = Math.max(3.5, Number(height) || 9.5)
  const slots = createSlots()
  const trunk = slots.get('trunk')
  const frondB = slots.get('frond')

  // ---- gövde: hafif eğri, halkalı, konik
  const trunkH = S * 0.74
  const leanDir = rng.range(0, Math.PI * 2)
  const lean = S * rng.range(0.012, 0.05)
  const phase = rng.range(0, Math.PI * 2)
  const rb = 0.15 + S * 0.015 // taban yarıçapı (~0.29 m @ 9.5 m)
  const rings = 8
  const pts = []
  const radii = []
  for (let i = 0; i <= rings; i++) {
    const t = i / rings
    const lat = lean * Math.pow(t, 1.9) + Math.sin(t * 2.4 + phase) * 0.035 * S * t * t
    const wob = Math.sin(t * 5.2 + phase * 1.7) * 0.02 * S * t
    pts.push([
      Math.cos(leanDir) * lat + Math.cos(leanDir + 1.57) * wob,
      trunkH * t,
      Math.sin(leanDir) * lat + Math.sin(leanDir + 1.57) * wob
    ])
    // halka atışı: her ikinci boğumda hafif şişkinlik
    radii.push(rb * (1 - 0.52 * t) * (i % 2 === 0 ? 1 : 0.93))
  }
  addTube(trunk, pts, radii, 9, true)

  const top = pts[pts.length - 1]
  const crownY = top[1]

  // ---- lifli taç yuvası (gövde tepesinde genişleyen yaka)
  addTube(
    trunk,
    [
      [top[0], crownY - S * 0.02, top[2]],
      [top[0], crownY + S * 0.03, top[2]]
    ],
    [rb * 0.5, rb * 1.15],
    8
  )

  // ---- palmiyeler: 10–12 kemerli yaprak
  const nF = 10 + (rng.next() < 0.5 ? 0 : 1)
  const Lbase = S * 0.33
  const w0 = S * 0.028 + 0.04
  const nodes = 6
  // taç dengesi: karşılıklı yaprakların boyu birbirini dengeler (ağırlık merkezi
  // gövdeye yakın kalsın) — yine de her yaprak kendi rastgeleliğini korur
  const crownPhase = rng.range(0, Math.PI * 2)
  for (let f = 0; f < nF; f++) {
    const ang = (f / nF) * Math.PI * 2 + rng.sym(0.14)
    const len = Lbase * (1 + 0.26 * Math.sin(ang * 2 + crownPhase)) * rng.range(0.95, 1.05)
    const upK = rng.range(0.5, 1.0)
    const droopK = rng.range(0.8, 1.35)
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
      const w = w0 * Math.pow(1 - u, 0.8)
      ringList.push([
        [cx, y + w * 0.6, cz], // üst sırt
        [cx + px * w, y + w * 0.04, cz + pz * w], // yan +
        [cx, y - w * 0.38, cz], // alt sırt
        [cx - px * w, y + w * 0.04, cz - pz * w] // yan -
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

  // ---- hurma / polen salkımı (taç altında 1–2 adet)
  const nCluster = rng.next() < 0.8 ? 2 : 1
  for (let i = 0; i < nCluster; i++) {
    const ang = rng.range(0, Math.PI * 2)
    const off = S * rng.range(0.03, 0.06)
    const rr = S * rng.range(0.022, 0.032) + 0.05
    addBlob(
      trunk,
      top[0] + Math.cos(ang) * off,
      crownY - S * 0.07,
      top[2] + Math.sin(ang) * off,
      rr,
      rr * 1.9,
      rr,
      0,
      rng.range(0, 6)
    )
  }

  return makeResult(slots.finish(), { targetHeight: S, colliderRadius: 0.4 })
}

/* ==================================================================== çınar */

/**
 * Geniş taçlı yapraklı çınar (platanus) — park ve kaldırım ağacı.
 *
 * @param {{seed?:number, height?:number}} [opts]
 */
export function createPlaneTree({ seed = 1, height = 8.5 } = {}) {
  const rng = makeRng(seed + 101)
  const S = Math.max(3, Number(height) || 8.5)
  const slots = createSlots()
  const trunkB = slots.get('trunk')
  const leafB = slots.get('leaf')
  const darkB = slots.get('leafDark')

  // ---- kısa, kalın gövde
  const trunkH = S * 0.34
  const rb = S * 0.05 + 0.06
  const leanDir = rng.range(0, Math.PI * 2)
  const lean = S * rng.range(0.006, 0.025)
  addTube(
    trunkB,
    [
      [0, 0, 0],
      [Math.cos(leanDir) * lean * 0.4, trunkH * 0.55, Math.sin(leanDir) * lean * 0.4],
      [Math.cos(leanDir) * lean, trunkH, Math.sin(leanDir) * lean]
    ],
    [rb, rb * 0.78, rb * 0.66],
    9,
    true
  )

  // ---- ana dallar
  const nB = 3 + (rng.next() < 0.5 ? 0 : 1)
  for (let i = 0; i < nB; i++) {
    const a = (i / nB) * Math.PI * 2 + rng.sym(0.55)
    const reach = S * rng.range(0.15, 0.26)
    const start = [0, trunkH * rng.range(0.72, 0.98), 0]
    const mid = [Math.cos(a) * reach * 0.5, trunkH + S * rng.range(0.1, 0.16), Math.sin(a) * reach * 0.5]
    const end = [Math.cos(a) * reach, trunkH + S * rng.range(0.2, 0.3), Math.sin(a) * reach]
    addTube(trunkB, [start, mid, end], [rb * 0.46, rb * 0.3, rb * 0.15], 6, true)
  }

  // ---- geniş, tümsekli taç: 5 büyük + 2 dolgu topağı
  const cyBase = trunkH
  const lum = rng.range(0, 6)
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + rng.sym(0.5)
    const ring = i === 0 ? S * 0.05 : S * rng.range(0.17, 0.3)
    const cy = cyBase + S * (i === 0 ? 0.42 : rng.range(0.28, 0.44))
    const rr = S * rng.range(0.2, 0.27)
    const blobB = rng.next() < 0.34 ? darkB : leafB
    addBlob(
      blobB,
      Math.cos(a) * ring,
      cy,
      Math.sin(a) * ring,
      rr,
      rr * rng.range(0.76, 0.94),
      rr * rng.range(0.9, 1.1),
      1,
      lum + i * 1.7
    )
  }
  for (let i = 0; i < 2; i++) {
    const a = rng.range(0, Math.PI * 2)
    const ring = S * rng.range(0.22, 0.34)
    const rr = S * rng.range(0.13, 0.18)
    const blobB = rng.next() < 0.4 ? darkB : leafB
    addBlob(
      blobB,
      Math.cos(a) * ring,
      cyBase + S * rng.range(0.16, 0.3),
      Math.sin(a) * ring,
      rr,
      rr * 0.9,
      rr,
      0,
      lum + 9 + i * 2.3
    )
  }

  return makeResult(slots.finish(), { targetHeight: S, colliderRadius: 0.45 })
}

/* ==================================================================== çam */

/**
 * Ege / kızılçam (calabrian pine) — düz gövde + 3–4 düzensiz konik kat.
 *
 * @param {{seed?:number, height?:number}} [opts]
 */
export function createPineTree({ seed = 1, height = 10 } = {}) {
  const rng = makeRng(seed + 313)
  const S = Math.max(4, Number(height) || 10)
  const slots = createSlots()
  const trunkB = slots.get('trunk')
  const leafB = slots.get('leaf')
  const darkB = slots.get('leafDark')

  // ---- düz, ince gövdeli direk
  const trunkH = S * 0.9
  const rb = S * 0.034
  const leanDir = rng.range(0, Math.PI * 2)
  const lean = S * rng.range(0.002, 0.014)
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

  // ---- üst üste binen, düzensiz konik katlar
  const nT = 4
  const tierH = S * 0.27
  for (let i = 0; i < nT; i++) {
    const t = i / (nT - 1)
    const topY = S * (0.4 + 0.19 * i) * rng.range(0.97, 1.03)
    const R = S * (0.25 - 0.155 * t) * rng.range(0.9, 1.12)
    const b = i % 2 === 0 ? leafB : rng.next() < 0.45 ? darkB : leafB
    addIrregularCone(
      b,
      Math.cos(leanDir) * lean * t * 0.8,
      topY - tierH,
      Math.sin(leanDir) * lean * t * 0.8,
      R,
      tierH,
      12,
      rng,
      0.16
    )
  }

  return makeResult(slots.finish(), { targetHeight: S, colliderRadius: 0.4 })
}

/* =================================================================== servi */

/**
 * İnce, koyu servi (cupressus) — bahçe vurgusu / servi sıraları.
 *
 * @param {{seed?:number, height?:number}} [opts]
 */
export function createCypressTree({ seed = 1, height = 7.5 } = {}) {
  const rng = makeRng(seed + 577)
  const S = Math.max(2.5, Number(height) || 7.5)
  const slots = createSlots()
  const trunkB = slots.get('trunk')
  const darkB = slots.get('leafDark')

  // ---- ince gövde
  const trunkH = S * 0.3
  addTube(
    trunkB,
    [
      [0, 0, 0],
      [0, trunkH * 0.6, 0],
      [0, trunkH, 0]
    ],
    [S * 0.022 + 0.04, S * 0.017 + 0.03, S * 0.012 + 0.02],
    6,
    true
  )

  // ---- iğ biçimli (spindle) tek uzun taç
  const prof = [
    [0.13, 0.28],
    [0.24, 0.62],
    [0.36, 0.88],
    [0.48, 1.0],
    [0.6, 0.92],
    [0.72, 0.72],
    [0.84, 0.46],
    [0.93, 0.24]
  ]
  const sides = 12
  const widthK = S * rng.range(0.1, 0.125)
  const phase = rng.range(0, 6)
  const rings = []
  for (let i = 0; i < prof.length; i++) {
    const ty = prof[i][0]
    const rf = prof[i][1]
    const ring = []
    const rBase = widthK * rf * rng.range(0.94, 1.08)
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2 + Math.sin(ty * 4 + phase) * 0.06
      const jit = 1 + rng.sym(0.08)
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
  // taban kapağı (aşağıdan bakıldığında boşluk kalmasın)
  const firstRing = rings[0]
  for (let j = 0; j < sides; j++) {
    darkB.triOut(firstRing[j], firstRing[(j + 1) % sides], [0, prof[0][0] * S, 0], [0, -1, 0])
  }

  return makeResult(slots.finish(), { targetHeight: S, colliderRadius: 0.3 })
}

/* ==================================================================== çalı */

/**
 * Alçak süs çalısı — 3 üst üste binmiş topak + yayvan taban örtüsü.
 *
 * @param {{seed?:number, radius?:number}} [opts]
 */
export function createShrub({ seed = 1, radius = 0.9 } = {}) {
  const rng = makeRng(seed + 707)
  const R = Math.max(0.25, Number(radius) || 0.9)
  const slots = createSlots()
  const bushB = slots.get('bush')
  const phase = rng.range(0, 6)

  // ---- yayvan, hafif daha koyu okunan taban
  addBlob(bushB, 0, R * 0.3, 0, R * 0.9, R * 0.4, R * 0.86, 0, phase, 0.1)

  // ---- üst topaklar (genişlik ~2R'yi aşmasın → colliderSize 2R ile uyumlu)
  const n = 3
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng.sym(0.6)
    const ring = R * rng.range(0.12, 0.26)
    const rr = R * rng.range(0.5, 0.62)
    addBlob(
      bushB,
      Math.cos(a) * ring,
      R * rng.range(0.42, 0.58),
      Math.sin(a) * ring,
      rr,
      rr * rng.range(0.78, 0.95),
      rr * rng.range(0.85, 1.05),
      1,
      phase + i * 2.2
    )
  }

  const parts = slots.finish()
  seatOnGround(parts)
  return makeResult(parts, {
    colliderRadius: 0,
    colliderSize: { w: R * 2, d: R * 2 }
  })
}

/* ==================================================================== çit */

/**
 * Düz budanmış çit koşusu (X ekseni boyunca `length`, `height` yüksekliğinde).
 * Üst kenar hafif dalgalı/yuvarlatılmış; tabanda ince toprak şeridi.
 *
 * @param {{length?:number, height?:number, seed?:number}} [opts]
 */
export function createHedgeRun({ length = 6, height = 0.85, seed = 1 } = {}) {
  const rng = makeRng(seed + 919)
  const L = Math.max(0.6, Number(length) || 6)
  const H = Math.max(0.25, Number(height) || 0.85)
  const HD = 0.45 // yarım derinlik (toplam 0.9 m)
  const slots = createSlots()
  const hedgeB = slots.get('hedge')
  const soilB = slots.get('soil')

  // Kesit profili (z, y) — alt köşeden başlayıp saat yönünün tersine kapanır.
  const prof = [
    [-HD, 0],
    [HD, 0],
    [HD, H * 0.58],
    [HD * 0.8, H * 0.9],
    [0, H],
    [-HD * 0.8, H * 0.9],
    [-HD, H * 0.58]
  ]
  // Profil yönü (işaretli alan) → kenar dış normalleri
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

  // X boyunca kesitler
  const seg = Math.max(3, Math.min(12, Math.round(L / 0.8)))
  const sections = []
  for (let i = 0; i <= seg; i++) {
    const t = i / seg
    const x = -L / 2 + L * t
    // kenar kesitlerinde daha az, ortada daha çok dalgalanma
    const wob = i === 0 || i === seg ? 0.35 : 1
    const hs = 1 + rng.sym(0.05) * wob
    const zs = 1 + rng.sym(0.035) * wob
    const ring = prof.map(([z, y]) => [x, y * hs, z * zs])
    sections.push(ring)
  }
  // Tepe noktasını tam `H`ye oturt: yalnızca Y ölçeklenir, uzunluk (X) korunur.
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
  // uç kapakları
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

  // ---- taban toprak şeridi
  const sw = HD + 0.12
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
    colliderSize: { w: L, d: 0.9 }
  })
}
