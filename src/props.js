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

let FOLIAGE_MATS = null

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

export function rng(seed) {
  let s = (seed >>> 0) || 1
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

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

function distToSegment(px, pz, x1, z1, x2, z2) {
  const dx = x2 - x1
  const dz = z2 - z1
  const len2 = dx * dx + dz * dz
  let t = len2 > 0 ? ((px - x1) * dx + (pz - z1) * dz) / len2 : 0
  if (t < 0) t = 0
  else if (t > 1) t = 1
  return Math.hypot(px - (x1 + dx * t), pz - (z1 + dz * t))
}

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

class FoliageCollector {
  constructor(speciesGeo, mats) {
    this.speciesGeo = speciesGeo
    this.mats = mats
    this.bySlot = new Map()
    this.trees = []
  }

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
  const margin = 3.5

  const drivableAxes = roadSegments.map((s) => ({
    x1: s.x1,
    z1: s.z1,
    x2: s.x2,
    z2: s.z2,
    half: s.kind === 'yaya' ? s.width / 2 + 0.5 : s.width / 2 + (s.walkW || 0)
  }))

  if (trafficRoute && trafficRoute.route) {
    const ring = trafficRoute.route
    const ringHalf = (trafficRoute.width || 8) / 2 + 2.2
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]
      const b = ring[(i + 1) % ring.length]
      drivableAxes.push({ x1: a[0], z1: a[1], x2: b[0], z2: b[1], half: ringHalf })
    }
  }

  const ROAD_CLEAR = 0.45

  const onRoad = (x, z, extra = 0) => {
    for (const ax of drivableAxes) {
      if (distToSegment(x, z, ax.x1, ax.z1, ax.x2, ax.z2) < ax.half + extra) return true
    }
    return false
  }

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

  const canPlace = (x, z, trunkR) => {
    if (!inBounds(x, z)) return false
    if (onRoad(x, z, ROAD_CLEAR + trunkR)) return false
    if (blocked(x, z, keepClear, 0.8)) return false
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

  const placeRoadside = (seg, spacing, speciesPick, offsetExtra) => {
    const dx = seg.x2 - seg.x1
    const dz = seg.z2 - seg.z1
    const len = Math.hypot(dx, dz)
    if (len < 12) return
    const ux = dx / len
    const uz = dz / len
    const nx = -uz
    const nz = ux
    const off = seg.width / 2 + (seg.walkW || 0) + ROAD_CLEAR + 0.75 + (offsetExtra ?? 0)
    const trim = 7.0
    const start = trim
    const end = len - trim
    if (end - start < spacing) return

    let n = 0
    for (let d = start; d <= end; d += spacing, n++) {
      for (const sign of [1, -1]) {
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
    if (seg.kind === 'yaya') continue
    if (seg.kind === 'bulvar' || seg.kind === 'boundary') {
      placeRoadside(seg, 15, (n) => (n % 2 === 0 ? 'palm0' : 'palm1'), 0.9)
    } else if (seg.kind === 'connector') {
      placeRoadside(seg, 19, () => 'pine0', 0.5)
    } else {
      placeRoadside(seg, 17, (n) => (n % 3 === 0 ? 'plane0' : n % 3 === 1 ? 'plane1' : 'cypress0'), 0)
    }
  }

  const placePathside = (seg, spacing) => {
    const dx = seg.x2 - seg.x1
    const dz = seg.z2 - seg.z1
    const len = Math.hypot(dx, dz)
    if (len < 10) return
    const ux = dx / len
    const uz = dz / len
    const nx = -uz
    const nz = ux
    const off = seg.width / 2 + 0.5 + ROAD_CLEAR + 0.8
    const trim = 3.5
    const start = trim
    const end = len - trim
    if (end - start < spacing) return

    let n = 0
    for (let d = start; d <= end; d += spacing, n++) {
      for (const sign of [1, -1]) {
        const x = seg.x1 + ux * d + nx * off * sign
        const z = seg.z1 + uz * d + nz * off * sign
        const species =
          n % 4 === 0 ? 'plane0' : n % 4 === 1 ? 'cypress0' : n % 4 === 2 ? 'plane1' : 'pine0'
        const trunkR = species === 'cypress0' ? 0.3 : 0.45
        if (canPlace(x, z, trunkR)) {
          const rot = rand() * Math.PI * 2
          const sc = 0.82 + rand() * 0.34
          fc.add(species, x, z, rot, sc, { canopyR: 2.2 * sc })
          registerTrunk(x, z, trunkR, 9 * sc)
        }

        const sd = d + spacing * 0.5
        if (sd >= start && sd <= end) {
          const sx = seg.x1 + ux * sd + nx * (off - 0.55) * sign
          const sz = seg.z1 + uz * sd + nz * (off - 0.55) * sign
          const r = 0.62 + rand() * 0.3
          if (canPlace(sx, sz, 0.28)) {
            fc.add('shrub0', sx, sz, rand() * 6.28, r * 0.9, { canopyR: 0.9 })
          }
        }
      }
    }
  }

  for (const seg of roadSegments) {
    if (seg.kind !== 'yaya') continue
    placePathside(seg, 6.5)
  }

  const parkTrees = (poly, areaSeed) => {
    if (!poly || poly.length < 3) return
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

  const P = { front: 5.4, back: 4.8 }
  const villasSeeded = rng(seed ^ 0x5bc4)

  for (const v of villas) {
    const halfW = v.w / 2
    const halfD = v.d / 2
    const rot = v.rot || 0
    const cos = Math.cos(rot)
    const sin = Math.sin(rot)
    const toWorld = (lx, lz) => [v.x + lx * cos + lz * sin, v.z - lx * sin + lz * cos]

    const backZ = -(halfD + P.back) + 0.62
    const gate = 1.4
    const segW = (v.w - gate) / 2 - 0.5
    if (segW > 1.2) {
      for (const sign of [-1, 1]) {
        const lx = sign * (gate / 2 + segW / 2 + 0.25)
        const [wx, wz] = toWorld(lx, backZ)
        const box = makeBoxCollider(wx, wz, segW, 0.9, 0.95, 'hedge')
        if (overlapsExisting(box, colliders, 0.05)) continue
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

    if (villasSeeded() > 0.55) {
      const lx = -(halfW - 0.85)
      const lz = halfD + P.front * 0.72
      const [wx, wz] = toWorld(lx, lz)
      const box = makeCircleCollider(wx, wz, 0.42, 6, 'tree')
      if (!(boxOnRoad(box, 0.25) || overlapsExisting(box, colliders, 0.1))) {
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
   PARK ETMİŞ ARAÇLAR (DİK / YAN YANA BLOK OTOPARKLARI + VİLLA/YOL CEPLERİ)
   ═══════════════════════════════════════════════════════════════════════════ */

export function buildParkedCars({
  villas = [],
  parkingBays = [],
  roadSegments = [],
  colliders = [],
  seed = 404
} = {}) {
  const group = new THREE.Group()
  group.name = 'parked-cars'
  const rand = rng(seed)

  const styles = ['sedan', 'hatchback', 'suv']
  const models = new Map()
  for (const st of styles) models.set(st, createCarModel({ style: st, seed: st.length * 7 + 3 }))

  const buckets = new Map()
  const placed = []
  const addedColliders = []

  const color = new THREE.Color()

  const onDrivewayCenter = (x, z) => {
    for (const s of roadSegments) {
      if (s.kind === 'yaya') continue
      const halfLane = (s.width || 7.5) * 0.22
      if (distToSegment(x, z, s.x1, s.z1, s.x2, s.z2) < halfLane) return true
    }
    return false
  }

  const placeCar = (style, x, z, rotY, hex, checkOverlap = true) => {
    const model = models.get(style)
    if (!model) return false

    const cos = Math.abs(Math.cos(rotY))
    const sin = Math.abs(Math.sin(rotY))
    const cw = model.size.width * cos + model.size.length * sin
    const cd = model.size.width * sin + model.size.length * cos
    const box = makeBoxCollider(x, z, cw, cd, model.size.height, 'car')

    if (checkOverlap && (overlapsExisting(box, colliders, 0.02) || overlapsExisting(box, addedColliders, 0.03))) {
      return false
    }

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

      if (!g.attributes.uv) {
        const n = g.attributes.position.count
        g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2))
      }
      for (const name of Object.keys(g.attributes)) {
        if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name)
      }

      if (part.key === 'paint') {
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

    colliders.push(box)
    addedColliders.push(box)
    placed.push({ x, z, style, rot: rotY })
    return true
  }

  /* ---- 1) villa ön otoparkları ---- */
  const P = { front: 5.4 }
  for (const v of villas) {
    if (rand() > 0.42) continue
    const rot = v.rot || 0
    const cos = Math.cos(rot)
    const sin = Math.sin(rot)
    const toWorld = (lx, lz) => [v.x + lx * cos + lz * sin, v.z - lx * sin + lz * cos]

    const lx = v.w / 2 - 1.55
    const lz = v.d / 2 + P.front / 2 + 0.1
    const [wx, wz] = toWorld(lx, lz)

    const style = styles[Math.floor(rand() * styles.length)]
    const hex = CAR_COLORS[Math.floor(rand() * CAR_COLORS.length)].hex
    const carRot = rot + (rand() > 0.45 ? Math.PI : 0)
    placeCar(style, wx, wz, carRot, hex, true)
  }

  /* ---- 2) park cepleri (blok yanlarında binaya dik + yol cepleri) ---- */
  for (const bay of parkingBays) {
    if (onDrivewayCenter(bay.x, bay.z)) continue
    const chance = bay.perpendicular ? 0.72 : 0.55
    if (rand() > chance) continue
    const style = styles[Math.floor(rand() * styles.length)]
    const hex = CAR_COLORS[Math.floor(rand() * CAR_COLORS.length)].hex
    placeCar(style, bay.x, bay.z, bay.rot || 0, hex, true)
  }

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