/**
 * props.js — Mavişehir 1. Etap ÇEVRE PROPLARI (bitkilendirme + park etmiş araçlar).
 *
 * Bu modül `world.js` tarafından, yol/kaldırım geometrisi ve bina yerleşimi
 * hazır olduktan sonra çağrılır. Sorumlulukları:
 *
 *   • Yol kenarlarına, park alanlarına ve villa bahçelerine prosedürel
 *     Akdeniz/Ege bitki örtüsü yerleştirmek (palmiye, çınar, çam, servi,
 *     çalı, budanmış çit).
 *   • Villa ön otoparklarındaki mevcut park yerlerine ve yol kenarı park
 *     ceplerine statik araç koymak.
 *   • Katı olan her propu `src/collision.js` yardımcılarıyla çarpışma
 *     listesine kaydetmek.
 *
 * Performans: tüm bitki örtüsü ve park etmiş araçlar tür başına TEK
 * `InstancedMesh` (bitkiler) veya malzeme başına TEK birleşik mesh (araçlar)
 * olarak çizilir → kare başına birkaç düzine draw call.
 */

import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {
  createPalmTree,
  createPlaneTree,
  createPineTree,
  createCypressTree,
  createShrub,
  createHedgeRun
} from './models/FoliageModels.js'
import { createCarModel, CAR_COLORS } from './models/CarModel.js'
import {
  makeCircleCollider,
  makeBoxCollider,
  overlapsExisting
} from './collision.js'

/* ═══════════════════════════════════════════════════════════════ materyaller */

let FOLIAGE_MATS = null

/** Bitki örtüsü materyalleri (tüm örnekler paylaşır). */
export function foliageMaterials() {
  if (FOLIAGE_MATS) return FOLIAGE_MATS
  FOLIAGE_MATS = {
    trunk: new THREE.MeshStandardMaterial({ color: 0x6b5747, roughness: 0.95 }),
    frond: new THREE.MeshStandardMaterial({ color: 0x4a7434, roughness: 0.88 }),
    leaf: new THREE.MeshStandardMaterial({ color: 0x44702f, roughness: 0.92 }),
    leafDark: new THREE.MeshStandardMaterial({ color: 0x2f5226, roughness: 0.94 }),
    bush: new THREE.MeshStandardMaterial({ color: 0x3f6a30, roughness: 0.95 }),
    hedge: new THREE.MeshStandardMaterial({ color: 0x3a5f2c, roughness: 0.96 }),
    soil: new THREE.MeshStandardMaterial({ color: 0x4a3b2c, roughness: 1.0 })
  }
  return FOLIAGE_MATS
}

let CAR_MATS = null

/** Araç materyalleri — park etmiş araçlar için (tek birleşik mesh'ler). */
export function parkedCarMaterials() {
  if (CAR_MATS) return CAR_MATS
  CAR_MATS = {
    paint: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      metalness: 0.7,
      roughness: 0.35,
      vertexColors: true
    }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x17212b,
      metalness: 0.55,
      roughness: 0.12
    }),
    tire: new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.95 }),
    rim: new THREE.MeshStandardMaterial({ color: 0xb9bec5, metalness: 0.85, roughness: 0.32 }),
    trim: new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.7, metalness: 0.25 }),
    headLight: new THREE.MeshStandardMaterial({
      color: 0xfff2cf,
      emissive: 0xffe6b0,
      emissiveIntensity: 0.45,
      roughness: 0.35
    }),
    tailLight: new THREE.MeshStandardMaterial({
      color: 0xd6323a,
      emissive: 0x8e1118,
      emissiveIntensity: 0.45,
      roughness: 0.4
    }),
    plate: new THREE.MeshStandardMaterial({ color: 0xf2f3f0, roughness: 0.75 })
  }
  return CAR_MATS
}

/* ═══════════════════════════════════════════════════════════════════ yardımcı */

/** Deterministik PRNG (aynı harita her yüklemede aynı görünsün). */
export function rng(seed) {
  let s = (seed >>> 0) || 1
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** Nokta çokgen içinde mi? (dışbükey olmayan poligonlar için ışın testi) */
function pointInPolygon(x, z, poly) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0]
    const zi = poly[i][1]
    const xj = poly[j][0]
    const zj = poly[j][1]
    const intersect = (zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi
    if (intersect) inside = !inside
  }
  return inside
}

/** Nokta, AABB'lerden herhangi birinin içinde (pay ile) mi? */
function blocked(x, z, boxes, margin) {
  for (const b of boxes) {
    if (
      x > b.minX - margin &&
      x < b.maxX + margin &&
      z > b.minZ - margin &&
      z < b.maxZ + margin
    ) {
      return true
    }
  }
  return false
}

/** Noktadan doğru parçasına en kısa mesafe (XZ düzleminde). */
function distToSegment(px, pz, x1, z1, x2, z2) {
  const dx = x2 - x1
  const dz = z2 - z1
  const len2 = dx * dx + dz * dz
  let t = len2 > 0 ? ((px - x1) * dx + (pz - z1) * dz) / len2 : 0
  if (t < 0) t = 0
  else if (t > 1) t = 1
  return Math.hypot(px - (x1 + dx * t), pz - (z1 + dz * t))
}

/* ═══════════════════════════════════════════════════════════════════════════
   BİTKİ ÖRTÜSÜ
   ═══════════════════════════════════════════════════════════════════════════ */

/** Tür tanımları: her tür TEK geometri üretir, örnekler ölçek/dönüşle çeşitlenir. */
function buildSpeciesGeometry() {
  return {
    palm0: createPalmTree({ seed: 11, height: 9.6 }),
    palm1: createPalmTree({ seed: 29, height: 8.2 }),
    plane0: createPlaneTree({ seed: 17, height: 8.8 }),
    plane1: createPlaneTree({ seed: 41, height: 7.4 }),
    pine0: createPineTree({ seed: 7, height: 10.5 }),
    cypress0: createCypressTree({ seed: 23, height: 7.8 }),
    shrub0: createShrub({ seed: 13, radius: 1.0 }),
    hedge0: createHedgeRun({ length: 1, height: 0.85, seed: 5 })
  }
}

/**
 * Bitki örneği toplayıcı: tür+parça başına matris listesi tutar.
 */
class FoliageCollector {
  constructor(speciesGeo, mats) {
    this.speciesGeo = speciesGeo
    this.mats = mats
    this.bySlot = new Map() // "species|key" → { geo, mat, matrices: [] }
    this.trees = [] // minimal harita verisi
  }

  /**
   * @param {string} species
   * @param {number} x
   * @param {number} z
   * @param {number} rotY
   * @param {number} scale   düz ölçek
   * @param {object} [opts]  { sx, sy, canopyR }
   */
  add(species, x, z, rotY, scale, opts = {}) {
    const model = this.speciesGeo[species]
    if (!model) return
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY)
    const sx = opts.sx ?? scale
    const sy = opts.sy ?? scale
    const sz = opts.sz ?? scale
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, 0, z),
      q,
      new THREE.Vector3(sx, sy, sz)
    )

    for (const part of model.parts) {
      const mat = this.mats[part.key]
      if (!mat) continue
      const slotKey = species + '|' + part.key
      let slot = this.bySlot.get(slotKey)
      if (!slot) {
        slot = { geo: part.geo, mat, matrices: [] }
        this.bySlot.set(slotKey, slot)
      }
      slot.matrices.push(m)
    }

    this.trees.push({
      x,
      z,
      r: model.colliderRadius > 0 ? opts.canopyR ?? model.colliderRadius * 5 : 1.2
    })
  }

  /** InstancedMesh'leri üretir. */
  build(group) {
    let drawMeshes = 0
    for (const [slotKey, slot] of this.bySlot) {
      const list = slot.matrices
      if (list.length === 0) continue
      const im = new THREE.InstancedMesh(slot.geo, slot.mat, list.length)
      im.name = 'foliage-' + slotKey.replace('|', '-')
      im.castShadow = true
      im.receiveShadow = true
      im.frustumCulled = false
      for (let i = 0; i < list.length; i++) im.setMatrixAt(i, list[i])
      im.instanceMatrix.needsUpdate = true
      group.add(im)
      drawMeshes++
    }
    return drawMeshes
  }
}

/**
 * Tüm bitki örtüsünü yerleştirir.
 *
 * @param {object} o
 * @param {Array}  o.roadSegments  world.js'in kaydettiği yol parçaları
 *                                 `{ x1, z1, x2, z2, width, walkW, kind }`
 * @param {Array}  o.parks         map.parks (poligonlu)
 * @param {Array}  o.villas        stageVillas
 * @param {Array}  o.keepClear     korunacak dikdörtgenler `{minX,maxX,minZ,maxZ}`
 * @param {Array}  o.colliders     mevcut çarpışma kutuları (yerinde güncellenir)
 * @param {object} o.bounds        { xmin, xmax, zmin, zmax }
 * @param {number} [o.seed]
 */
export function buildLandscaping({
  roadSegments = [],
  parks = [],
  villas = [],
  keepClear = [],
  colliders = [],
  bounds,
  trafficRoute = null,
  seed = 909
} = {}) {
  const group = new THREE.Group()
  group.name = 'foliage'

  const mats = foliageMaterials()
  const speciesGeo = buildSpeciesGeometry()
  const fc = new FoliageCollector(speciesGeo, mats)
  const rand = rng(seed)

  const addedColliders = []
  const margin = 3.5 // dünya kenarı payı

  /**
   * Yürünebilir/sürülebilir eksenler: `{ x1, z1, x2, z2, half }`.
   * Ağaç/çit/çalı propları bunlara `ROAD_CLEAR` mesafesinden fazla yaklaşamaz.
   *
   * ÖNEMLİ: `yaya` (yaya yolu) eksenleri de dahildir. Villa arka bahçelerinin
   * üzerinden geçen çapraz yaya yolları (baklava aksları) yüzünden bahçe
   * çitleri/çalıları yürüyüş yolunu kapatabiliyordu. Villa ve yol koordinatları
   * DEĞİŞTİRİLEMEZ olduğu için çözüm propları yoldan uzak tutmaktır.
   */
  const drivableAxes = roadSegments.map((s) => ({
    x1: s.x1,
    z1: s.z1,
    x2: s.x2,
    z2: s.z2,
    half: s.kind === 'yaya' ? s.width / 2 + 0.5 : s.width / 2 + (s.walkW || 0)
  }))

  // Trafik halkası da ekilmez: araçların döndüğü koridor temiz kalır.
  // Halka, mevcut kenar yollarının merkez çizgisidir; tam genişliğiyle korunur
  // (dönüş köşelerinde araç gövdesi şeritten taşabildiği için geniş tutulur).
  if (trafficRoute && trafficRoute.route) {
    const ring = trafficRoute.route
    const ringHalf = (trafficRoute.width || 8) / 2 + 2.2
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]
      const b = ring[(i + 1) % ring.length]
      drivableAxes.push({ x1: a[0], z1: a[1], x2: b[0], z2: b[1], half: ringHalf })
    }
  }

  const ROAD_CLEAR = 0.45 // gövde ile sürülebilir alan (kaldırım dahil) arası pay

  /** Nokta herhangi bir sürülebilir yolun (kaldırım dahil) içinde mi? */
  const onRoad = (x, z, extra = 0) => {
    for (const ax of drivableAxes) {
      if (distToSegment(x, z, ax.x1, ax.z1, ax.x2, ax.z2) < ax.half + extra) return true
    }
    return false
  }

  /**
   * Bir AABB, herhangi bir yol eksenine değiyor mu?
   * Kutu köşeleri + kenar orta noktaları örneklenir — çit/çalı gibi geniş
   * proplar için nokta testi yetersizdir.
   */
  const boxOnRoad = (box, extra = 0) => {
    const cx = (box.minX + box.maxX) / 2
    const cz = (box.minZ + box.maxZ) / 2
    if (onRoad(cx, cz, extra)) return true
    const pts = [
      [box.minX, box.minZ],
      [box.maxX, box.minZ],
      [box.minX, box.maxZ],
      [box.maxX, box.maxZ],
      [cx, box.minZ],
      [cx, box.maxZ],
      [box.minX, cz],
      [box.maxX, cz]
    ]
    for (const [px, pz] of pts) {
      if (onRoad(px, pz, extra)) return true
    }
    return false
  }

  const inBounds = (x, z) =>
    !bounds ||
    (x > bounds.xmin + margin &&
      x < bounds.xmax - margin &&
      z > bounds.zmin + margin &&
      z < bounds.zmax - margin)

  /** Bir ağaç adayı yerleştirilebilir mi? */
  const canPlace = (x, z, trunkR) => {
    if (!inBounds(x, z)) return false
    // Sürülebilir yol / kaldırım üstüne dikilmez
    if (onRoad(x, z, ROAD_CLEAR + trunkR)) return false
    // Bina / çit / park yeri gibi korunacak alanlar
    if (blocked(x, z, keepClear, 0.8)) return false
    // Mevcut ve eklenen çarpışma kutularıyla çakışma
    const box = makeCircleCollider(x, z, trunkR, 2, 'tree')
    if (overlapsExisting(box, colliders, 0.5)) return false
    if (overlapsExisting(box, addedColliders, 0.5)) return false
    return true
  }

  const registerTrunk = (x, z, r, height) => {
    const box = makeCircleCollider(x, z, r, height, 'tree')
    colliders.push(box)
    addedColliders.push(box)
  }

  /* ─────────────────────────────── 1) YOL KENARI AĞAÇLARI ───────────────── */
  // Bulvar / ana arter → palmiye; site yolları → çınar; servis yolları → çınar/çam
  const placeRoadside = (seg, spacing, speciesPick, offsetExtra) => {
    const dx = seg.x2 - seg.x1
    const dz = seg.z2 - seg.z1
    const len = Math.hypot(dx, dz)
    if (len < 12) return
    const ux = dx / len
    const uz = dz / len
    const nx = -uz
    const nz = ux
    // Kaldırımın hemen dışındaki yeşil şerit. Mesafe, `canPlace` içindeki yol
    // payı kuralıyla AYNI formülden türetilir; aksi hâlde ağaçlar kendi
    // kurulum kuralına takılıp hiç dikilmez.
    const off = seg.width / 2 + (seg.walkW || 0) + ROAD_CLEAR + 0.75 + (offsetExtra ?? 0)
    const trim = 7.0 // kavşaklara pay
    const start = trim
    const end = len - trim
    if (end - start < spacing) return

    let n = 0
    for (let d = start; d <= end; d += spacing, n++) {
      for (const sign of [1, -1]) {
        // Şerit kenarının iki yanına sıralı dikim
        const x = seg.x1 + ux * d + nx * off * sign
        const z = seg.z1 + uz * d + nz * off * sign
        const species = speciesPick(n, sign, seg)
        if (!species) continue
        const trunkR = species.startsWith('palm') ? 0.4 : species.startsWith('cypress') ? 0.3 : 0.45
        if (!canPlace(x, z, trunkR)) continue

        const rot = rand() * Math.PI * 2
        const sc = 0.88 + rand() * 0.3
        fc.add(species, x, z, rot, sc, { canopyR: 2.4 * sc })
        registerTrunk(x, z, trunkR, 9 * sc)
      }
    }
  }

  for (const seg of roadSegments) {
    if (seg.kind === 'yaya') continue // yaya yollarına ağaç dikilmez (yürüyüş aksı)
    if (seg.kind === 'bulvar' || seg.kind === 'boundary') {
      // Ana arterlerde palmiye sıraları
      placeRoadside(seg, 15, (n) => (n % 2 === 0 ? 'palm0' : 'palm1'), 0.9)
    } else if (seg.kind === 'connector') {
      placeRoadside(seg, 19, () => 'pine0', 0.5)
    } else {
      placeRoadside(seg, 17, (n) => (n % 3 === 0 ? 'plane0' : n % 3 === 1 ? 'plane1' : 'cypress0'), 0)
    }
  }

  /* ───────────────────────────────────── 2) PARK AĞAÇLARI ────────────────── */
  const parkTrees = (poly, areaSeed) => {
    if (!poly || poly.length < 3) return
    // Poligon sınırları
    let minX = Infinity
    let maxX = -Infinity
    let minZ = Infinity
    let maxZ = -Infinity
    for (const [x, z] of poly) {
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (z < minZ) minZ = z
      if (z > maxZ) maxZ = z
    }
    const w = maxX - minX
    const d = maxZ - minZ
    if (w < 6 || d < 6) return

    const pr = rng(areaSeed)
    const target = Math.min(52, Math.max(5, Math.round((w * d) / 190)))
    let placed = 0
    for (let attempt = 0; attempt < target * 12 && placed < target; attempt++) {
      const x = minX + pr() * w
      const z = minZ + pr() * d
      if (!pointInPolygon(x, z, poly)) continue
      const species =
        pr() < 0.46 ? 'plane0' : pr() < 0.6 ? 'plane1' : pr() < 0.82 ? 'pine0' : 'cypress0'
      const trunkR = species === 'cypress0' ? 0.32 : 0.46
      if (!canPlace(x, z, trunkR + 0.9)) continue
      const rot = pr() * Math.PI * 2
      const sc = 0.85 + pr() * 0.35
      fc.add(species, x, z, rot, sc, { canopyR: 3.0 * sc })
      registerTrunk(x, z, trunkR, 10 * sc)
      placed++
    }
  }

  parks.forEach((p, i) => parkTrees(p.polygon, 1000 + i * 37))

  /* ─────────────────────── 3) VİLLA BAHÇELERİ: ÇALI + ÇİT ────────────────── */
  const P = { front: 5.4, back: 4.8 } // VillaModel PARCEL_STYLE ile aynı
  const villasSeeded = rng(seed ^ 0x5bc4)

  for (const v of villas) {
    const halfW = v.w / 2
    const halfD = v.d / 2
    const rot = v.rot || 0
    const cos = Math.cos(rot)
    const sin = Math.sin(rot)

    /** Villa yerel (lx,lz) → dünya (x,z) */
    const toWorld = (lx, lz) => [v.x + lx * cos + lz * sin, v.z - lx * sin + lz * cos]

    /* --- arka bahçe arka kenarı boyunca alçak çit (bahçe kapısı hariç) --- */
    const backZ = -(halfD + P.back) + 0.62
    const gate = 1.4
    const segW = (v.w - gate) / 2 - 0.5
    if (segW > 1.2) {
      for (const sign of [-1, 1]) {
        const lx = sign * (gate / 2 + segW / 2 + 0.25)
        const [wx, wz] = toWorld(lx, backZ)
        const box = makeBoxCollider(wx, wz, segW, 0.9, 0.95, 'hedge')
        // Çit, villa ve komşu parsellerin kutularıyla çakışmasın
        if (overlapsExisting(box, colliders, 0.05)) continue
        // Villa arka bahçesinden geçen yaya yollarını KAPATMASIN
        if (boxOnRoad(box, 0.25)) continue
        fc.add('hedge0', wx, wz, rot, 1, {
          sx: segW,
          sy: 0.9 + villasSeeded() * 0.25,
          sz: 1,
          canopyR: 0.9
        })
        colliders.push(box)
        addedColliders.push(box)
      }
    }

    /* --- arka bahçe köşelerinde süs çalıları --- */
    for (const sign of [-1, 1]) {
      if (villasSeeded() > 0.62) continue
      const lx = sign * (halfW - 1.15)
      const lz = -(halfD + P.back * 0.55)
      const [wx, wz] = toWorld(lx, lz)
      const r = 0.85 + villasSeeded() * 0.35
      const box = makeCircleCollider(wx, wz, r, 1, 'shrub')
      if (boxOnRoad(box, 0.25)) continue
      fc.add('shrub0', wx, wz, villasSeeded() * 6.28, r, { canopyR: 1.0 })
      colliders.push(box)
      addedColliders.push(box)
    }

    /* --- ön bahçe / otopark kenarında bodur servi (bahçe aksanı) --- */
    if (villasSeeded() > 0.55) {
      const lx = -(halfW - 0.85)
      const lz = halfD + P.front * 0.72
      const [wx, wz] = toWorld(lx, lz)
      const box = makeCircleCollider(wx, wz, 0.42, 6, 'tree')
      if (boxOnRoad(box, 0.25) || overlapsExisting(box, colliders, 0.1)) {
        // servis ağacını atla
      } else {
        fc.add('cypress0', wx, wz, villasSeeded() * 6.28, 0.72 + villasSeeded() * 0.2, {
          canopyR: 1.1
        })
        colliders.push(box)
        addedColliders.push(box)
      }
    }
  }

  const drawMeshes = fc.build(group)

  return {
    group,
    trees: fc.trees,
    colliderCount: addedColliders.length,
    stats: {
      trees: fc.trees.length,
      drawMeshes
    }
  }
}

/* ═══════════════════════════════════════════════════════════════════════════
   PARK ETMİŞ ARAÇLAR
   ═══════════════════════════════════════════════════════════════════════════ */

/**
 * Villa ön otoparklarına ve yol kenarı park ceplerine statik araç yerleştirir.
 *
 * Statik oldukları için her araç parçası (boya, cam, lastik…) tüm araçlar için
 * TEK birleşik geometriye dökülür: 3 farklı stil × stil başına 1 çizim grubu
 * yerine malzeme başına 1 mesh → 8 draw call.
 *
 * @param {object} o
 * @param {Array}  o.villas
 * @param {Array}  [o.parkingBays] `{ x, z, rot }` hazır park cepleri
 * @param {Array}  o.colliders
 * @param {number} [o.seed]
 */
export function buildParkedCars({ villas = [], parkingBays = [], colliders = [], seed = 404 } = {}) {
  const group = new THREE.Group()
  group.name = 'parked-cars'
  const rand = rng(seed)

  const styles = ['sedan', 'hatchback', 'suv']
  const models = new Map()
  for (const st of styles) models.set(st, createCarModel({ style: st, seed: st.length * 7 + 3 }))

  /** key → { geos: [], } */
  const buckets = new Map()
  const placed = []
  const addedColliders = []

  const color = new THREE.Color()

  /**
   * @param {string} style
   * @param {number} x
   * @param {number} z
   * @param {number} rotY    araç yönü (+Z = ön)
   * @param {number} hex
   */
  const placeCar = (style, x, z, rotY, hex) => {
    const model = models.get(style)
    if (!model) return
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY)
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, 0, z),
      q,
      new THREE.Vector3(1, 1, 1)
    )

    color.setHex(hex)

    for (const part of model.parts) {
      const g = part.geo.clone()
      g.applyMatrix4(m)

      // Birleştirme için ortak öznitelik seti
      if (!g.attributes.uv) {
        const n = g.attributes.position.count
        g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2))
      }
      for (const name of Object.keys(g.attributes)) {
        if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name)
      }

      if (part.key === 'paint') {
        // Boya rengi köşe rengi olarak gömülür → tek mesh'te çok renk
        const n = g.attributes.position.count
        const arr = new Float32Array(n * 3)
        for (let i = 0; i < n; i++) {
          arr[i * 3] = color.r
          arr[i * 3 + 1] = color.g
          arr[i * 3 + 2] = color.b
        }
        g.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3))
      }

      let arr = buckets.get(part.key)
      if (!arr) {
        arr = []
        buckets.set(part.key, arr)
      }
      arr.push(g)
    }

    // Çarpışma: araç gövdesi boyunca AABB (dönüşe göre boyut değişir)
    const isQuarter = Math.abs(Math.sin(rotY)) > 0.5
    const cw = isQuarter ? model.size.length : model.size.width
    const cd = isQuarter ? model.size.width : model.size.length
    const box = makeBoxCollider(x, z, cw, cd, model.size.height, 'car')
    colliders.push(box)
    addedColliders.push(box)

    placed.push({ x, z, style, rot: rotY })
  }

  const paints = [CAR_COLORS]

  /* ---- 1) villa ön otoparkları ---- */
  const P = { front: 5.4 }
  for (const v of villas) {
    // Her villaya araç değil — gerçekçi doluluk
    if (rand() > 0.42) continue
    const rot = v.rot || 0
    const cos = Math.cos(rot)
    const sin = Math.sin(rot)
    const toWorld = (lx, lz) => [v.x + lx * cos + lz * sin, v.z - lx * sin + lz * cos]

    // Otoparkın sağ tarafı (bahçe kapısı hizası), yürüyüş şerhini boş bırakır
    const lx = v.w / 2 - 1.55
    const lz = v.d / 2 + P.front / 2 + 0.1
    const [wx, wz] = toWorld(lx, lz)

    const style = styles[Math.floor(rand() * styles.length)]
    const colorSet = paints[0]
    const hex = colorSet[Math.floor(rand() * colorSet.length)].hex

    const carRot = rot + (rand() > 0.45 ? Math.PI : 0)
    placeCar(style, wx, wz, carRot, hex)
  }

  /* ---- 2) hazır park cepleri (yol kenarı paralel park) ---- */
  for (const bay of parkingBays) {
    if (rand() > 0.62) continue
    const style = styles[Math.floor(rand() * styles.length)]
    const hex = paints[0][Math.floor(rand() * paints[0].length)].hex
    placeCar(style, bay.x, bay.z, bay.rot || 0, hex)
  }

  /* ---- malzeme başına tek birleşik mesh ---- */
  const mats = parkedCarMaterials()
  let drawMeshes = 0
  for (const [key, geos] of buckets) {
    const material = mats[key]
    if (!material || geos.length === 0) continue

    const indexed = geos.filter((g) => g.index !== null)
    const normalized =
      indexed.length === geos.length ? geos : geos.map((g) => (g.index ? g.toNonIndexed() : g))

    const merged = mergeGeometries(normalized, false)
    for (const g of normalized) g.dispose()
    if (!merged) continue
    merged.computeBoundingSphere()

    const mesh = new THREE.Mesh(merged, material)
    mesh.name = 'parked-' + key
    mesh.castShadow = true
    mesh.receiveShadow = true
    group.add(mesh)
    drawMeshes++
  }

  return {
    group,
    cars: placed,
    colliderCount: addedColliders.length,
    stats: { cars: placed.length, drawMeshes }
  }
}
