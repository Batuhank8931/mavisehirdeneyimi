/**
 * world.js — 1. ETAP sahnesini kurar.
 *
 * SADECE Mavişehir 1. Etap dikdörtgeni render edilir; 2. Etap tamamen
 * gizlidir (bkz. src/stage1Config.js).
 *
 * Bina görünümü ayrı modüllere ayrılmıştır:
 *   • 12 büyük konut bloğu → src/models/ApartmentBlockModel.js
 *   • 64 villa + bahçe     → src/models/VillaModel.js
 *   • Orta Park + 4 Oyun Alanı → src/models/CenterPark.js
 *
 * Bu dosya yalnızca sahne kurulumu, yol/çim geometrisi ve YERLEŞİM yapar.
 */

import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { createFacadeMaterials, TILE_M } from './textures.js'
import { createApartmentBlock, BLOCK_STYLE } from './models/ApartmentBlockModel.js'
import { box } from './models/geometryUtils.js'
import {
  makeSolidBox,
  makeRampSurface
} from './collision.js'
import { createVilla } from './models/VillaModel.js'
import { createCenterPark } from './models/CenterPark.js'
import { createCoastalSky, createHorizonBackdrop } from './models/HorizonBackdrop.js'
import { buildLandscaping, buildParkedCars } from './props.js'
import {
  STAGE1_BOUNDS,
  CENTER_PARK,
  expandBlockRows,
  expandVillaGrid
} from './stage1Config.js'

/* ------------------------------------------------------------------ renkler */
const PALETTE = {
  haze: 0xc8cdd2,
  ground: 0x6d6f63,
  grass: 0x4f6b39,
  asphalt: 0x35383d,
  asphaltWide: 0x2e3136,
  walk: 0x9a9a92,
  walkYaya: 0xa8a49a
}

/**
 * Ege kıyısı (İzmir Mavişehir) geç öğleden sonra atmosferi.
 * Sis rengi ufuk dekorunun tonuyla uyumlu seçilir; `FogExp2` yoğunluğu
 * haritanın kenarlarını ufka yumuşakça karıştıracak kadar düşüktür.
 */
const ATMOSPHERE = {
  haze: 0xc9d2d8,
  fogDensity: 0.00052,
  sunColor: 0xffe3bd,
  sunDir: new THREE.Vector3(-0.62, 0.42, -0.66).normalize(),
  hemiSky: 0xa8c6e4,
  hemiGround: 0x6b6353,
  hemiIntensity: 1.28
}

/** Anizotropi — renderer'dan gelir. */
let MAX_ANISO = 4
export function setMaxAnisotropy(v) {
  MAX_ANISO = Math.max(1, v | 0)
}

/** Aktif sahne sınırları (1. Etap). */
export let STAGE_BOUNDS = null

/**
 * 1. Etap GPS sınırlarını yerel metreye çevirir.
 * @param {object} map mavisehir_map_streets.json
 */
export function stage1LocalBounds(map) {
  const lat0 = map.projection.origin_lat
  const lon0 = map.projection.origin_lon
  const mLat = map.projection.m_per_deg_lat
  const mLon = map.projection.m_per_deg_lon

  const proj = (lat, lon) => [(lon - lon0) * mLon, -(lat - lat0) * mLat]

  const pts = [
    proj(STAGE1_BOUNDS.north, STAGE1_BOUNDS.west),
    proj(STAGE1_BOUNDS.north, STAGE1_BOUNDS.east),
    proj(STAGE1_BOUNDS.south, STAGE1_BOUNDS.west),
    proj(STAGE1_BOUNDS.south, STAGE1_BOUNDS.east)
  ]
  const xs = pts.map((p) => p[0])
  const zs = pts.map((p) => p[1])
  return {
    xmin: Math.min(...xs),
    xmax: Math.max(...xs),
    zmin: Math.min(...zs),
    zmax: Math.max(...zs)
  }
}

/* ------------------------------------------------------- şerit (ribbon) */
function pushRibbon(line, halfWidth, y, positions, indices) {
  const n = line.length
  if (n < 2) return

  const left = []
  const right = []

  for (let i = 0; i < n; i++) {
    const prev = line[i === 0 ? 0 : i - 1]
    const next = line[i === n - 1 ? n - 1 : i + 1]
    let dx = next[0] - prev[0]
    let dz = next[1] - prev[1]
    const len = Math.hypot(dx, dz) || 1
    dx /= len
    dz /= len
    const nx = -dz
    const nz = dx
    left.push([line[i][0] + nx * halfWidth, line[i][1] + nz * halfWidth])
    right.push([line[i][0] - nx * halfWidth, line[i][1] - nz * halfWidth])
  }

  const base = positions.length / 3
  for (let i = 0; i < n; i++) {
    positions.push(left[i][0], y, left[i][1])
    positions.push(right[i][0], y, right[i][1])
  }
  for (let i = 0; i < n - 1; i++) {
    const a = base + i * 2
    indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
  }
}

function pushJunctionPad(cx, cz, halfW, halfD, y, positions, indices) {
  const base = positions.length / 3
  positions.push(
    cx - halfW, y, cz - halfD,
    cx + halfW, y, cz - halfD,
    cx - halfW, y, cz + halfD,
    cx + halfW, y, cz + halfD
  )
  indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3)
}

function offsetLine(line, offset) {
  const n = line.length
  const out = []
  for (let i = 0; i < n; i++) {
    const prev = line[i === 0 ? 0 : i - 1]
    const next = line[i === n - 1 ? n - 1 : i + 1]
    let dx = next[0] - prev[0]
    let dz = next[1] - prev[1]
    const len = Math.hypot(dx, dz) || 1
    dx /= len
    dz /= len
    out.push([line[i][0] - dz * offset, line[i][1] + dx * offset])
  }
  return out
}

function makeMesh(positions, indices, material, name) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  const m = new THREE.Mesh(g, material)
  m.name = name
  m.frustumCulled = false
  return m
}

/* ═══════════════════════════════════════════════════════════════════════════
   KONUT BLOĞU — KATMANLI ÇARPIŞMA & İÇ MERDİVEN KURGUSU
   ───────────────────────────────────────────────────────────────────────────
   Bloklar tek bir tam yükseklikli katı kutu değildir. Her blok şu
   elemanlardan oluşur:

     • KABUK (shell)  : dört çevre duvarı (kalınlık 1.4 m), 0 → blockH.
                        +X cephesinde zemin kat kapı boşluğu (3.2 × 2.6 m).
     • ÇEKİRDEK       : iç merdiven kuyusu (8.4 × 26 m), iki yan duvar +
                        iki uç duvar (biri zemin kat girişi için boşluklu).
     • MERDİVEN       : 15 eğimli kol (ramp) + 15 sahanlık; her kol
                        3.8 m yükselir, 18 m koşar (eğim ≈ 0.21).
     • ÇATI           : 57.10 m'de dolgu döşemesi (walkable surface) +
                        katman çatı döşemeleri (57.28) + çevre parapeti
                        (57.10 → 58.25, yatay engel) + 2 makine dairesi.
     • Havalandırma bacası çevresinde çatı korkulukları (kuyu boşluğu).

   Tüm yükseklikler `minY` / `maxY` çiftiyle taşınır; böylece aynı XZ
   izdüşümünde üst üste binen katmanlar (basamak / sahanlık / çatı)
   birbirini engellemez.
   ═══════════════════════════════════════════════════════════════════════════ */

export const BLOCK_SHELL = {
  /** Çevre duvar kalınlığı (m). */
  wallThickness: 1.4,
  /** Zemin kat giriş boşluğu. */
  doorWidth: 3.2,
  doorHeight: 2.6,
  /** İç merdiven kuyusu: X yarı genişlik / Z yarı uzunluk. */
  shaftHalfWidth: 4.2,
  shaftHalfLength: 13,
  shaftWallThickness: 0.35,
  /** Merdiven: kol koşusu, kol sayısı ve sahanlık derinliği. */
  flightRun: 18,
  flightCount: 15,
  landingDepth: 4,
  /** Merdiven kolu levha kalınlığı (görsel). */
  flightSlab: 0.18,
  /** Çatı parapeti. */
  parapetHeight: 1.15,
  parapetThickness: 0.45,
  /** Çatı dolgu döşemesi: blockH üstünden kalınlık. */
  roofFill: 0.1
}

/** Yerel koordinatta, tabanı y=0'da olan kutu geometrisini eğip konumlandırır. */
function tiltedSlabGeometry(sw, th, len, cx, cz, yMid, tiltX = 0) {
  const g = box(sw, th, len, { x: TILE_M, y: TILE_M, z: TILE_M })
  g.translate(0, -th / 2, 0)
  if (tiltX) g.rotateX(tiltX)
  g.translate(cx, yMid, cz)
  return g
}

/**
 * Bir blok için katmanlı çarpışma elemanlarını üretir.
 * Dönen `cx`/`cz` değerleri BLOK MERKEZİNE GÖRE yereldir; çağıran taraf
 * `b.x` / `b.z` ekleyerek dünyaya taşır.
 *
 * @param {{w:number,d:number,blockH:number}} spec
 * @returns {{
 *   solids: Array<{cx:number,cz:number,w:number,d:number,minY:number,maxY:number,walkable:boolean,kind:string}>,
 *   surfaces: Array<{cx:number,cz:number,w:number,d:number,y:number,y2:number,axis:string,kind:string}>,
 *   slabs: Array<import('three').BufferGeometry>
 * }}
 */
export function buildBlockShell({ w, d, blockH }) {
  const S = BLOCK_STYLE
  const C = BLOCK_SHELL

  const hw = w / 2
  const hd = d / 2
  const t = C.wallThickness
  /** Çatı yürüme kotu — model çatı döşemesiyle aynı (blockH + deckThickness). */
  const roofY = blockH + S.deckThickness

  const solids = []
  const surfaces = []
  const slabs = []

  /** Yerel katı kutu (dikey aralık). */
  const solid = (cx, cz, sw, sd, minY, maxY, walkable = false, kind = 'highrise') => {
    solids.push({ cx, cz, w: sw, d: sd, minY, maxY, walkable, kind })
  }
  /** Yerel yürünebilir yüzey (y == y2 → düz, aksi eğimli). */
  const surface = (cx, cz, sw, sd, y, y2 = y, axis = 'z', kind = 'roof') => {
    surfaces.push({ cx, cz, w: sw, d: sd, y, y2, axis, kind })
  }
  /** Yatay döşeme levhası (görsel). */
  const pad = (cx, cz, sw, sd, topY, th, kind = 'deck') => {
    slabs.push({
      geo: tiltedSlabGeometry(sw, th, sd, cx, cz, topY - th / 2, 0),
      kind
    })
  }

  /* ── 1) KABUK: dört çevre duvarı ─────────────────────────────────────── */
  // Kuzey / güney (Z kenarları)
  for (const sz of [-1, 1]) {
    solid(0, sz * (hd - t / 2), w, t, 0, blockH, false, 'shell')
  }

  // Batı kenarı: tam duvar
  solid(-(hw - t / 2), 0, t, d - t * 2, 0, blockH, false, 'shell')

  // Doğu kenarı: zemin kat kapı boşluğu (z ∈ [-1.6, 1.6], y ∈ [0, 2.6])
  const doorHalf = C.doorWidth / 2
  const eastX = hw - t / 2
  const eastSpanD = d - t * 2
  const segNorth = hd - t - doorHalf
  const segSouth = hd - t - doorHalf
  if (segNorth > 0.2) {
    solid(eastX, doorHalf + segNorth / 2, t, segNorth, 0, blockH, false, 'shell')
    solid(eastX, -(doorHalf + segSouth / 2), t, segSouth, 0, blockH, false, 'shell')
  } else {
    solid(eastX, 0, t, eastSpanD, 0, blockH, false, 'shell')
  }
  // Kapı lentosu (boşluğun üstünde kalan duvar)
  solid(eastX, 0, t, C.doorWidth, C.doorHeight, blockH, false, 'shell')

  /* ── 2) İÇ MERDİVEN KUVUSU (core) ────────────────────────────────────── */
  const shW = C.shaftHalfWidth
  const shL = C.shaftHalfLength
  const swt = C.shaftWallThickness

  // İki yan duvar (X = ±shW)
  for (const sx of [-1, 1]) {
    solid(sx * (shW + swt / 2), 0, swt, shL * 2, 0, blockH, false, 'shaft-wall')
  }
  // +Z uç duvarı (tam) — en üst sahanlık üstünden çatıya çıkış serbest kalır
  solid(0, shL + swt / 2, shW * 2 + swt * 2, swt, 0, blockH, false, 'shaft-wall')
  // -Z uç duvarı: zemin kat girişi için 2.6 m'ye kadar boş
  solid(0, -(shL + swt / 2), shW * 2 + swt * 2, swt, C.doorHeight, blockH, false, 'shaft-wall')

  /* ── 3) MERDİVEN KOLLARI + SAHANLIKLAR ───────────────────────────────── */
  const flights = C.flightCount
  const run = Math.min(C.flightRun, shL * 2 - C.landingDepth)
  const rise = roofY / flights
  const innerW = shW * 2 - swt
  const landDepth = C.landingDepth

  /**
   * İki şerit: çift kollar +X şeridinde, tek kollar -X şeridinde çalışır.
   * Şerit ayrımı şart — aksi hâlde aynı XZ noktasında birbirine yakın
   * (STEP_UP'tan az farklı) iki kol yüzeyi çakışır ve oyuncu yanlış kola
   * biner. Sahanlıklar tam genişlikte olup iki şeridi birbirine bağlar.
   */
  const laneHalf = (innerW - 0.15) / 4
  const laneGap = 0.075
  const laneEvenX = laneGap + laneHalf
  const laneOddX = -(laneGap + laneHalf)
  const laneW = laneHalf * 2

  for (let k = 0; k < flights; k++) {
    const yLow = k * rise
    const yHigh = (k + 1) * rise
    const risingToPlusZ = k % 2 === 0
    const laneX = risingToPlusZ ? laneEvenX : laneOddX

    // Kol yüzeyi: z ∈ [-run/2, +run/2], kendi şeridinde
    surface(
      laneX,
      0,
      laneW,
      run,
      risingToPlusZ ? yLow : yHigh,
      risingToPlusZ ? yHigh : yLow,
      'z',
      'stair'
    )

    // Kol görseli (eğimli levha)
    const dy = yHigh - yLow
    const tilt = (risingToPlusZ ? -1 : 1) * Math.atan2(dy, run)
    const len = Math.hypot(run, dy)
    slabs.push({
      geo: tiltedSlabGeometry(laneW, C.flightSlab, len, laneX, 0, (yLow + yHigh) / 2, tilt),
      kind: 'deck'
    })

    // Sahanlık: kolun bittiği uçta, TAM genişlikte (şeritleri bağlar)
    const landCz = risingToPlusZ ? shL - landDepth / 2 : -(shL - landDepth / 2)
    surface(0, landCz, innerW, landDepth, yHigh, yHigh, 'z', 'landing')
    pad(0, landCz, innerW, landDepth, yHigh, 0.22, 'deck')
  }

  /* ── 4) ÇATI: dolgu döşemesi + katman döşemeleri + korkuluklar ────────── */
  // Dolgu döşemesi — merdiven kuyusu boşluğu hariç tüm izdüşüm
  const fillPieces = [
    { cx: (-hw + -shW) / 2, cz: 0, w: hw - shW, d: d },          // batı bloğu
    { cx: (hw + shW) / 2, cz: 0, w: hw - shW, d: d },            // doğu bloğu
    { cx: 0, cz: (-hd + -shL) / 2, w: shW * 2, d: hd - shL },    // kuzey şerit
    { cx: 0, cz: (hd + shL) / 2, w: shW * 2, d: hd - shL }       // güney şerit
  ]
  for (const p of fillPieces) {
    if (p.w <= 0.1 || p.d <= 0.1) continue
    surface(p.cx, p.cz, p.w, p.d, roofY, roofY, 'z', 'roof')
    // Görsel çatı döşemesi — model katman döşemelerinin 2 cm altında kalır
    // (z-fighting yok), böylece ayakta durulan yüzey gerçekten görünür.
    pad(p.cx, p.cz, p.w, p.d, roofY - 0.02, S.deckThickness, 'deck')
  }

  // Katman çatı döşemeleri (ApartmentBlockModel ile aynı ölçüler, üst kot deckTop)
  const noseD = Math.min(S.endNoseLength, d * 0.05)
  const bodyD = d - noseD * 2
  const headD = bodyD * S.headLengthRatio
  const shoulderD = bodyD * S.shoulderLengthRatio
  const waistD = bodyD - (headD + shoulderD) * 2
  const headCenterZ = bodyD / 2 - headD / 2
  const shoulderCenterZ = bodyD / 2 - headD - shoulderD / 2
  const waistCoreW = w * S.waistWidthRatio
  const shoulderW = w * S.shoulderWidthRatio
  const noseW = w * S.endNoseWidthRatio

  for (const sz of [-1, 1]) {
    surface(0, sz * headCenterZ, w - 0.2, headD - 0.2, roofY, roofY, 'z', 'roof')
    surface(0, sz * shoulderCenterZ, shoulderW - 0.2, shoulderD, roofY, roofY, 'z', 'roof')
    surface(0, sz * (bodyD / 2 + noseD / 2), noseW, noseD, roofY, roofY, 'z', 'roof')
  }
  surface(0, 0, waistCoreW, waistD, roofY, roofY, 'z', 'roof')

  // Çevre parapeti — çatı seviyesinde yatay engel (düşmeyi önler)
  const pTop = blockH + C.parapetHeight
  const pt = C.parapetThickness
  for (const sz of [-1, 1]) {
    solid(0, sz * (hd - pt / 2), w, pt, blockH, pTop, false, 'parapet')
  }
  for (const sx of [-1, 1]) {
    solid(sx * (hw - pt / 2), 0, pt, d - pt * 2, blockH, pTop, false, 'parapet')
  }

  // Merdiven boşluğu korkulukları (çatıda kuyuya düşmeyi önler)
  const railTop = roofY + 0.55
  for (const sx of [-1, 1]) {
    solid(sx * (shW + 0.15), 0, 0.3, shL * 2, roofY, railTop, false, 'railing')
  }
  solid(0, -(shL + 0.15), shW * 2 + 0.6, 0.3, roofY, railTop, false, 'railing')

  /* ── 5) ÇATI MAKİNE DAİRELERİ (katı) ─────────────────────────────────── */
  const machW = Math.min(S.machineWidth, w * 0.36)
  const machD = Math.min(S.machineDepth, headD * 0.65)
  for (const sz of [-1, 1]) {
    solid(
      0,
      sz * headCenterZ,
      machW + 0.3,
      machD + 0.3,
      roofY,
      roofY + S.machineHeight + S.machineParapetHeight,
      false,
      'machine'
    )
  }

  return { solids, surfaces, slabs, roofY }
}

/* ---------------------------------------------------------------- gökyüzü */
const SKY_RADIUS = 2600

/* ------------------------------------------------------------------ DÜNYA */
export function buildWorld(scene, map) {
  /* ═══════════════ 1. ETAP SINIRI — dünya buna kırpılır ═══════════════ */
  const st = stage1LocalBounds(map)
  const bounds = { xmin: st.xmin, xmax: st.xmax, zmin: st.zmin, zmax: st.zmax }
  STAGE_BOUNDS = bounds

  const centerX = (bounds.xmin + bounds.xmax) / 2
  const centerZ = (bounds.zmin + bounds.zmax) / 2
  const spanX = bounds.xmax - bounds.xmin
  const spanZ = bounds.zmax - bounds.zmin

  const inStage = (x, z, margin = 0) =>
    x >= bounds.xmin - margin && x <= bounds.xmax + margin &&
    z >= bounds.zmin - margin && z <= bounds.zmax + margin

  const ringInStage = (ring) => {
    if (!ring || ring.length === 0) return false
    let inside = 0
    for (const [x, z] of ring) if (inStage(x, z, 0)) inside++
    return inside / ring.length >= 0.5
  }

  /* ---- gökyüzü + sis + ışıklar ---- */
  const sky = createCoastalSky({ radius: SKY_RADIUS })
  scene.add(sky)

  scene.fog = new THREE.FogExp2(ATMOSPHERE.haze, ATMOSPHERE.fogDensity)
  scene.background = new THREE.Color(ATMOSPHERE.haze)

  const hemi = new THREE.HemisphereLight(
    ATMOSPHERE.hemiSky,
    ATMOSPHERE.hemiGround,
    ATMOSPHERE.hemiIntensity
  )
  scene.add(hemi)

  const sunDistance = Math.max(spanX, spanZ) * 1.15
  const sun = new THREE.DirectionalLight(ATMOSPHERE.sunColor, 2.35)
  sun.position.set(
    centerX + ATMOSPHERE.sunDir.x * sunDistance,
    ATMOSPHERE.sunDir.y * sunDistance,
    centerZ + ATMOSPHERE.sunDir.z * sunDistance
  )
  sun.target.position.set(centerX, 0, centerZ)
  sun.castShadow = true
  const sc = sun.shadow.camera
  const half = Math.max(spanX, spanZ) * 0.72
  sc.left = -half
  sc.right = half
  sc.top = half
  sc.bottom = -half
  sc.near = 1
  sc.far = sunDistance * 3
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.bias = -0.0006
  sun.shadow.normalBias = 0.45
  scene.add(sun)
  scene.add(sun.target)

  const fill = new THREE.DirectionalLight(0x9fb4c9, 0.32)
  fill.position.set(
    centerX - ATMOSPHERE.sunDir.x * 380,
    240,
    centerZ - ATMOSPHERE.sunDir.z * 380
  )
  scene.add(fill)

  /* ---- uzak ufuk dekoru: deniz + dağ siluetleri + uzak şehir ---- */
  const backdrop = createHorizonBackdrop({ bounds, seaLevel: -0.9, seed: 1337 })
  scene.add(backdrop)

  /* ---- zemin ---- */
  const groundGeo = new THREE.PlaneGeometry(spanX + 260, spanZ + 260)
  groundGeo.rotateX(-Math.PI / 2)
  const ground = new THREE.Mesh(
    groundGeo,
    new THREE.MeshStandardMaterial({ color: PALETTE.ground, roughness: 1.0 })
  )
  ground.position.set(centerX, -0.02, centerZ)
  ground.receiveShadow = true
  ground.name = 'ground'
  scene.add(ground)

  /* ---- parklar / çim — SADECE 1. Etap içindekiler ---- */
  for (const p of map.parks || []) {
    const poly = p.polygon
    if (!poly || poly.length < 3) continue
    if (!ringInStage(poly)) continue

    const shape = new THREE.Shape()
    shape.moveTo(poly[0][0], -poly[0][1])
    for (let i = 1; i < poly.length; i++) shape.lineTo(poly[i][0], -poly[i][1])
    shape.closePath()

    const g = new THREE.ShapeGeometry(shape)
    g.rotateX(-Math.PI / 2)

    const mat = new THREE.MeshStandardMaterial({
      color: p.kind === 'pitch' ? 0x7d6a4a : PALETTE.grass,
      roughness: 1.0,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    })
    const mesh = new THREE.Mesh(g, mat)
    mesh.position.y = 0.05
    mesh.receiveShadow = true
    mesh.name = 'park'
    scene.add(mesh)
  }

  /* ---- BİNA LİSTELERİNİ ÖNCE HESAPLA (Yolları binalara hizalamak için) ---- */
  const stageBlocks = expandBlockRows().filter((b) => inStage(b.x, b.z, 0))
  const stageVillas = expandVillaGrid().filter((v) => inStage(v.x, v.z, 0))

  /* ---- yollar + kaldırımlar — SADECE 1. Etap içindekiler ---- */
  const roadGroups = {
    bulvar: { pos: [], idx: [] },
    site: { pos: [], idx: [] },
    yaya: { pos: [], idx: [] }
  }
  const walkGroups = { pos: [], idx: [] }
  const roadClassWidth = { bulvar: 14, site: 7.5, yaya: 3 }

  const roadSegments = []
  const recordSegment = (x1, z1, x2, z2, width, walkW, kind) => {
    roadSegments.push({ x1, z1, x2, z2, width, walkW, kind })
  }

  let trafficRoute = null
  let trafficRouteMeta = null

  const addSiteRoadSegment = (
    x1,
    z1,
    x2,
    z2,
    width = 7.5,
    withWalk = true,
    trimWalkStart = 0,
    trimWalkEnd = 0,
    kind = 'site',
    sidewalkWidth = 0.85
  ) => {
    const dx = x2 - x1
    const dz = z2 - z1
    const len = Math.hypot(dx, dz)
    if (len < 0.5) return

    const effectiveWalkW = withWalk ? sidewalkWidth : 0
    recordSegment(x1, z1, x2, z2, width, effectiveWalkW, kind)

    const half = width / 2
    pushRibbon(
      [
        [x1, z1],
        [x2, z2]
      ],
      half,
      0.025,
      roadGroups.site.pos,
      roadGroups.site.idx
    )

    if (withWalk && sidewalkWidth > 0) {
      const ux = dx / len
      const uz = dz / len
      const wx1 = x1 + ux * trimWalkStart
      const wz1 = z1 + uz * trimWalkStart
      const wx2 = x2 - ux * trimWalkEnd
      const wz2 = z2 - uz * trimWalkEnd

      if (Math.hypot(wx2 - wx1, wz2 - wz1) > 0.5) {
        const off = half + sidewalkWidth / 2
        const walkSeg = [
          [wx1, wz1],
          [wx2, wz2]
        ]
        for (const sign of [1, -1]) {
          const shifted = offsetLine(walkSeg, off * sign)
          pushRibbon(shifted, sidewalkWidth / 2, 0.11, walkGroups.pos, walkGroups.idx)
        }
      }
    }
  }

  let complexMinX = 80
  let complexMaxX = 460
  let complexMinZ = -290
  let complexMaxZ = -75

  if (stageBlocks.length > 0) {
    complexMinX = Math.min(...stageBlocks.map((b) => b.x - b.w / 2)) - 16
    complexMaxX = Math.max(...stageBlocks.map((b) => b.x + b.w / 2)) + 16
    complexMinZ = Math.min(...stageBlocks.map((b) => b.z - b.d / 2)) - 16
  }

  for (const r of map.roads || []) {
    const line = r.centerline
    if (!line || line.length < 2) continue
    if (!ringInStage(line)) continue

    if (r.class === 'yaya' || r.class === 'site') {
      const inComplexZone = line.some(
        ([x, z]) =>
          x > complexMinX &&
          x < complexMaxX &&
          z > complexMinZ &&
          z < complexMaxZ
      )
      if (inComplexZone) continue
    }

    const cls = roadGroups[r.class] ? r.class : 'site'
    const width = r.width || roadClassWidth[cls] || 7
    const half = width / 2

    pushRibbon(line, half, 0.02, roadGroups[cls].pos, roadGroups[cls].idx)

    {
      const walkW = cls !== 'yaya' && width >= 5 ? 2.4 : 0
      for (let i = 0; i < line.length - 1; i++) {
        const [ax, az] = line[i]
        const [bx, bz] = line[i + 1]
        recordSegment(ax, az, bx, bz, width, walkW, cls)
      }
    }

    if (cls !== 'yaya' && width >= 5) {
      const walkW = 2.4
      const off = half + walkW / 2
      for (const sign of [1, -1]) {
        const shifted = offsetLine(line, off * sign)
        pushRibbon(shifted, walkW / 2, 0.12, walkGroups.pos, walkGroups.idx)
      }
    }
  }

  /* ---- 12 BÜYÜK BLOK ÇEVRESİ & ARASI SİTE İÇİ ARABA YOLLARI ---- */
  if (stageBlocks.length > 0) {
    const rowsMap = new Map()
    for (const b of stageBlocks) {
      const rKey = b.row ?? Math.round(b.z / 25)
      if (!rowsMap.has(rKey)) rowsMap.set(rKey, [])
      rowsMap.get(rKey).push(b)
    }

    const roadClearance = 10.2
    const mainRoadW = 9.5
    const walkW = 0.55
    const alleyRoadW = 13.0
    const edgeRoadW = 9.5

    const sortedRowKeys = [...rowsMap.keys()].sort((a, b) => a - b)
    const rowBoundsList = []

    for (let idx = 0; idx < sortedRowKeys.length; idx++) {
      const rKey = sortedRowKeys[idx]
      const rowBlocks = rowsMap.get(rKey)
      rowBlocks.sort((a, b) => a.x - b.x)

      const first = rowBlocks[0]
      const last = rowBlocks[rowBlocks.length - 1]

      let zNorth = Math.min(...rowBlocks.map((b) => b.z - b.d / 2)) - roadClearance
      let zSouth = Math.max(...rowBlocks.map((b) => b.z + b.d / 2)) + roadClearance

      if (idx === 0) {
        zSouth = -162 - (mainRoadW / 2 + walkW)
      }
      if (idx === sortedRowKeys.length - 1 && sortedRowKeys.length > 1) {
        zNorth = -79 + (mainRoadW / 2 + walkW)
      }

      const xLeft = first.x - first.w / 2 - roadClearance
      const xRight = last.x + last.w / 2 + roadClearance

      const verticalXs = [xLeft]
      for (let i = 0; i < rowBlocks.length - 1; i++) {
        const bCurr = rowBlocks[i]
        const bNext = rowBlocks[i + 1]
        const midX = (bCurr.x + bCurr.w / 2 + (bNext.x - bNext.w / 2)) / 2
        verticalXs.push(midX)
      }
      verticalXs.push(xRight)

      rowBoundsList.push({ zNorth, zSouth, xLeft, xRight, verticalXs })

      for (let i = 0; i < verticalXs.length - 1; i++) {
        const vx1 = verticalXs[i]
        const vx2 = verticalXs[i + 1]
        const w1 = i === 0 ? edgeRoadW / 2 : alleyRoadW / 2
        const w2 = i === verticalXs.length - 2 ? edgeRoadW / 2 : alleyRoadW / 2

        addSiteRoadSegment(vx1, zNorth, vx2, zNorth, mainRoadW, true, w1, w2, 'site', walkW)
        addSiteRoadSegment(vx1, zSouth, vx2, zSouth, mainRoadW, true, w1, w2, 'site', walkW)
      }

      for (let i = 0; i < verticalXs.length; i++) {
        const vx = verticalXs[i]
        const isOuter = i === 0 || i === verticalXs.length - 1
        const vWidth = isOuter ? edgeRoadW : alleyRoadW

        addSiteRoadSegment(
          vx,
          zNorth,
          vx,
          zSouth,
          vWidth,
          true,
          mainRoadW / 2,
          mainRoadW / 2,
          'site',
          walkW
        )

        pushJunctionPad(
          vx,
          zNorth,
          vWidth / 2,
          mainRoadW / 2,
          0.026,
          roadGroups.site.pos,
          roadGroups.site.idx
        )
        pushJunctionPad(
          vx,
          zSouth,
          vWidth / 2,
          mainRoadW / 2,
          0.026,
          roadGroups.site.pos,
          roadGroups.site.idx
        )
      }

      addSiteRoadSegment(xLeft - 14, zNorth, xLeft, zNorth, mainRoadW, false, 0, 0, 'site', 0)
      addSiteRoadSegment(xLeft - 14, zSouth, xLeft, zSouth, mainRoadW, false, 0, 0, 'site', 0)
      addSiteRoadSegment(xRight, zNorth, xRight + 14, zNorth, mainRoadW, false, 0, 0, 'site', 0)
      addSiteRoadSegment(xRight, zSouth, xRight + 14, zSouth, mainRoadW, false, 0, 0, 'site', 0)
    }

    for (let r = 0; r < rowBoundsList.length - 1; r++) {
      const upper = rowBoundsList[r]
      const lower = rowBoundsList[r + 1]
      if (Math.abs(lower.zNorth - upper.zSouth) < 120) {
        addSiteRoadSegment(
          upper.xLeft,
          upper.zSouth,
          lower.xLeft,
          lower.zNorth,
          edgeRoadW,
          true,
          0,
          0,
          'site',
          walkW
        )
        addSiteRoadSegment(
          upper.xRight,
          upper.zSouth,
          lower.xRight,
          lower.zNorth,
          edgeRoadW,
          true,
          0,
          0,
          'site',
          walkW
        )
      }
    }

    if (rowBoundsList.length >= 2) {
      const first = rowBoundsList[0]
      const last = rowBoundsList[rowBoundsList.length - 1]
      const ringWest = (first.xLeft + last.xLeft) / 2
      const ringEast = (first.xRight + last.xRight) / 2
      trafficRoute = [
        [ringWest, first.zNorth],
        [ringEast, first.zNorth],
        [ringEast, last.zSouth],
        [ringWest, last.zSouth]
      ]
      trafficRouteMeta = {
        width: mainRoadW,
        laneOffset: 2.1,
        length: Math.round(
          2 * (ringEast - ringWest + (last.zSouth - first.zNorth))
        )
      }
    }
  }

  /* ---- VİLLA ARASI SİMETRİK BAKLAVA & GEÇİŞ YAYA YOLLARI ---- */
  const midZ = -120.5
  const topDiamondZ = -132.5
  const botDiamondZ = -108.5
  const armOffset = 5.5

  const wingLines = [
    { x0: 103.2, xW1: 135.2, xMid: 167.2, xW2: 199.2, xEnd: 231.2 },
    { x0: 299.2, xW1: 331.2, xMid: 363.2, xW2: 395.2, xEnd: 427.2 }
  ]

  for (const w of wingLines) {
    pushRibbon([[w.x0 - 8, midZ], [w.xEnd + 8, midZ]], 0.85, 0.03, roadGroups.yaya.pos, roadGroups.yaya.idx)
    recordSegment(w.x0 - 8, midZ, w.xEnd + 8, midZ, 1.7, 0, 'yaya')

    for (const cx of [w.x0, w.xW1, w.xMid, w.xW2, w.xEnd]) {
      pushRibbon([[cx, -162], [cx, -79]], 0.90, 0.03, roadGroups.yaya.pos, roadGroups.yaya.idx)
      recordSegment(cx, -162, cx, -79, 1.8, 0, 'yaya')
    }

    pushRibbon(
      [
        [w.x0 + armOffset, midZ],
        [w.xW1, topDiamondZ],
        [w.xMid - armOffset, midZ],
        [w.xW1, botDiamondZ],
        [w.x0 + armOffset, midZ]
      ],
      0.80,
      0.03,
      roadGroups.yaya.pos,
      roadGroups.yaya.idx
    )
    recordSegment(w.x0 + armOffset, midZ, w.xW1, topDiamondZ, 1.6, 0, 'yaya')
    recordSegment(w.xW1, topDiamondZ, w.xMid - armOffset, midZ, 1.6, 0, 'yaya')
    recordSegment(w.xMid - armOffset, midZ, w.xW1, botDiamondZ, 1.6, 0, 'yaya')
    recordSegment(w.xW1, botDiamondZ, w.x0 + armOffset, midZ, 1.6, 0, 'yaya')

    pushRibbon(
      [
        [w.xMid + armOffset, midZ],
        [w.xW2, topDiamondZ],
        [w.xEnd - armOffset, midZ],
        [w.xW2, botDiamondZ],
        [w.xMid + armOffset, midZ]
      ],
      0.80,
      0.03,
      roadGroups.yaya.pos,
      roadGroups.yaya.idx
    )
    recordSegment(w.xMid + armOffset, midZ, w.xW2, topDiamondZ, 1.6, 0, 'yaya')
    recordSegment(w.xW2, topDiamondZ, w.xEnd - armOffset, midZ, 1.6, 0, 'yaya')
    recordSegment(w.xEnd - armOffset, midZ, w.xW2, botDiamondZ, 1.6, 0, 'yaya')
    recordSegment(w.xW2, botDiamondZ, w.xMid + armOffset, midZ, 1.6, 0, 'yaya')
  }

  const roadMats = {
    bulvar: new THREE.MeshStandardMaterial({ color: PALETTE.asphaltWide, roughness: 0.95 }),
    site: new THREE.MeshStandardMaterial({ color: PALETTE.asphalt, roughness: 0.95 }),
    yaya: new THREE.MeshStandardMaterial({ color: PALETTE.walkYaya, roughness: 1.0 })
  }

  for (const cls of Object.keys(roadGroups)) {
    const g = roadGroups[cls]
    if (!g.idx.length) continue
    const mesh = makeMesh(g.pos, g.idx, roadMats[cls], 'road-' + cls)
    mesh.receiveShadow = true
    scene.add(mesh)
  }

  if (walkGroups.idx.length) {
    const walkMat = new THREE.MeshStandardMaterial({ color: PALETTE.walk, roughness: 1.0 })
    const mesh = makeMesh(walkGroups.pos, walkGroups.idx, walkMat, 'sidewalks')
    mesh.receiveShadow = true
    scene.add(mesh)
  }

  /* ═══════════════════════════════════════════════════════════════════
     BİNALAR — 1. ETAP MODÜLER YERLEŞİM
     Görünüm ilgili model dosyasında; burada yalnızca yerleştirme var.
     ═══════════════════════════════════════════════════════════════════ */
  const colliders = []
  /**
   * Eğimli / düz yürünebilir yüzeyler (merdiven kolları, sahanlıklar, çatı).
   * `Collider` bunları `colliders.surfaces` üzerinden okur; böylece
   * `new Collider(world.colliders, world.bounds)` çağrısı değişmeden
   * zemin yüksekliği verisine de sahip olur.
   */
  const stairSurfaces = []
  Object.defineProperty(colliders, 'surfaces', {
    value: stairSurfaces,
    enumerable: false,
    writable: true
  })
  const buildingGroup = new THREE.Group()
  buildingGroup.name = 'buildings'

  const M = createFacadeMaterials(MAX_ANISO)

  // Akşam/gece pencere ışıkları: emissiveMap rengi doğrudan dokuda tanımlı
  const windowMaterials = [
    M.highriseRose,
    M.highriseBlue,
    M.highriseSide,
    M.villaWall
  ].filter(Boolean)
  for (const mat of windowMaterials) {
    if (!mat.emissiveMap) {
      mat.emissive.setHex(0xffcf75)
    }
    mat.emissiveIntensity = 0
    mat.needsUpdate = true
  }

  const MAT_BY_KEY = {
    rose: M.highriseRose,
    blue: M.highriseBlue,
    side: M.highriseSide,
    villaWall: M.villaWall,
    villaRoof: M.villaRoof,
    concrete: M.concrete,
    deck: M.roofDeck,
    trim: M.trim,
    lawn: M.lawn,
    fence: M.fence,
    fencePost: M.fencePost,
    curb: M.curb,
    poolWater: M.poolWater,
    sand: M.sand,
    soil: M.soil
  }

  const buckets = new Map()
  const buildingsMesh = []

  const collect = (parts, matrix) => {
    for (const { geo, mat } of parts) {
      const g = geo.clone()
      g.applyMatrix4(matrix)
      if (!g.attributes.uv) {
        const n = g.attributes.position.count
        g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2))
      }
      for (const name of Object.keys(g.attributes)) {
        if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name)
      }
      let arr = buckets.get(mat)
      if (!arr) {
        arr = []
        buckets.set(mat, arr)
      }
      arr.push(g)
      geo.dispose()
    }
  }

  /**
   * Zeminden başlayan katı kutu (villa, park, prop — eski davranış).
   * Yükseklik aralığı `minY`/`maxY` olarak da yazılır.
   */
  const addCollider = (cx, cz, w, d, h) => {
    colliders.push(makeSolidBox(cx, cz, w, d, 0, h))
  }

  /**
   * Katmanlı katı kutu (kabuk duvarı, parapet, makine dairesi, korkuluk).
   * Aynı XZ izdüşümünde üst üste binen katmanlar birbirini engellemez.
   */
  const addLayeredCollider = (cx, cz, w, d, minY, maxY, walkable = false, kind = null) => {
    colliders.push(makeSolidBox(cx, cz, w, d, minY, maxY, kind, walkable))
  }

  /** Yürünebilir yüzey (ramp/düz) — Collider'a `colliders.surfaces` ile geçer. */
  const addSurface = (cx, cz, w, d, y0, y1 = y0, axis = 'z', kind = null) => {
    stairSurfaces.push(makeRampSurface(cx, cz, w, d, y0, y1, axis, kind))
  }

  const tmpMat = new THREE.Matrix4()

  /* ─────────────── 12 BÜYÜK KONUT BLOĞU ───────────────
     Tek katı kutu yerine: kabuk duvarları + iç merdiven çekirdeği
     (eğimli kollar & sahanlıklar) + çatı döşemesi/parapeti. */
  let placedBlocks = 0
  const blockStairInfo = []
  for (const b of stageBlocks) {
    placedBlocks++

    const built = createApartmentBlock({
      w: b.w,
      d: b.d,
      h: b.h,
      palette: b.palette,
      seed: b.index
    })

    tmpMat.identity().setPosition(b.x, 0, b.z)
    collect(built.parts, tmpMat)

    // Görsel yükseklik modelden gelir (19 kat = 57 m); çatı kotu buna göre.
    const blockH = built.height

    const shell = buildBlockShell({ w: b.w, d: b.d, blockH })

    for (const s of shell.solids) {
      addLayeredCollider(
        b.x + s.cx,
        b.z + s.cz,
        s.w,
        s.d,
        s.minY,
        s.maxY,
        s.walkable,
        s.kind
      )
    }

    for (const s of shell.surfaces) {
      addSurface(
        b.x + s.cx,
        b.z + s.cz,
        s.w,
        s.d,
        s.y,
        s.y2,
        s.axis,
        s.kind
      )
    }

    // İç merdiven / sahanlık görselleri (çatı döşemesi ve kabuk modelden gelir).
    for (const slab of shell.slabs) {
      tmpMat.identity().setPosition(b.x, 0, b.z)
      const g = slab.geo.clone()
      g.applyMatrix4(tmpMat)
      slab.geo.dispose()
      let arr = buckets.get(slab.kind)
      if (!arr) {
        arr = []
        buckets.set(slab.kind, arr)
      }
      arr.push(g)
    }

    blockStairInfo.push({
      seed: b.index,
      center: [b.x, b.z],
      size: [b.w, b.d],
      roofY: shell.roofY,
      flights: BLOCK_SHELL.flightCount
    })

    buildingsMesh.push({
      userData: {
        kind: 'highrise',
        name: `Pamukkale ${b.index + 1}`,
        height: blockH,
        roofY: shell.roofY,
        levels: Math.round(blockH / 3.0),
        center: [b.x, b.z],
        size: [b.w, b.d],
        palette: b.palette,
        row: b.row,
        climbable: true,
        entrance: [b.x + b.w / 2, b.z]
      }
    })
  }

  /* ─────────────── 64 VİLLA + BAHÇE ─────────────── */
  let placedVillas = 0
  for (const v of stageVillas) {
    placedVillas++

    const built = createVilla({
      w: v.w,
      d: v.d,
      h: v.h,
      garden: v.garden !== false,
      adjLeft: v.adjLeft,
      adjRight: v.adjRight,
      seed: v.row * 100 + v.col
    })

    const rot = v.rot || 0
    tmpMat.identity()
    if (rot) tmpMat.makeRotationY(rot)
    tmpMat.setPosition(v.x, 0, v.z)
    collect(built.parts, tmpMat)

    const isQuarterTurn = Math.abs(Math.sin(rot)) > 0.5
    const cw = isQuarterTurn ? v.d : v.w
    const cd = isQuarterTurn ? v.w : v.d
    addCollider(v.x, v.z, cw, cd, v.h)

    buildingsMesh.push({
      userData: {
        kind: 'villa',
        name: null,
        height: v.h,
        levels: 2,
        center: [v.x, v.z],
        size: [cw, cd],
        row: v.row,
        col: v.col
      }
    })
  }

  /* ─────────────── MERKEZ PARK & 4 OYUN PARKI (CenterPark.js) ─────────────── */
  const cp = CENTER_PARK
  {
    const builtPark = createCenterPark(cp)
    tmpMat.identity().setPosition(cp.cx, 0, cp.cz)
    collect(builtPark.parts, tmpMat)

    for (const c of builtPark.colliders) {
      colliders.push(
        makeSolidBox(
          cp.cx + (c.minX + c.maxX) / 2,
          cp.cz + (c.minZ + c.maxZ) / 2,
          c.maxX - c.minX,
          c.maxZ - c.minZ,
          0,
          c.height
        )
      )
    }

    buildingsMesh.push({
      userData: {
        kind: 'park',
        name: 'Mavişehir 1. Etap Orta Park',
        height: 3.0,
        levels: 1,
        center: [cp.cx, cp.cz],
        size: [cp.w, cp.d]
      }
    })
  }

  /* ---- malzeme grubu başına tek birleşik mesh ---- */
  let drawGroups = 0
  for (const [matKey, geos] of buckets) {
    const material = MAT_BY_KEY[matKey]
    if (!material || geos.length === 0) continue

    const indexed = geos.filter((g) => g.index !== null)
    const normalized = indexed.length === geos.length
      ? geos
      : geos.map((g) => (g.index ? g.toNonIndexed() : g))

    const mergedGeo = mergeGeometries(normalized, false)
    for (const g of normalized) g.dispose()
    if (!mergedGeo) continue

    mergedGeo.computeBoundingSphere()

    const mesh = new THREE.Mesh(mergedGeo, material)
    mesh.name = 'bldg-' + matKey
    mesh.castShadow = true
    mesh.receiveShadow = true
    buildingGroup.add(mesh)
    drawGroups++
  }

  scene.add(buildingGroup)
  console.info(
    `[1. Etap] ${placedBlocks} blok + ${placedVillas} villa + Orta Park → ` +
    `${drawGroups} birleşik çizim grubu`
  )

  /* ═══════════════════════════════════════════════════════════════════════
     ÇEVRE PROPLARI — BİTKİLENDİRME + PARK ETMİŞ ARAÇLAR (props.js)
     ═══════════════════════════════════════════════════════════════════════ */
  const keepClear = []
  const parcelDepthFront = 5.4
  const parcelDepthBack = 4.8
  for (const v of stageVillas) {
    const isQuarter = Math.abs(Math.sin(v.rot || 0)) > 0.5
    const pw = isQuarter ? v.d : v.w
    const pd = isQuarter ? v.w : v.d
    keepClear.push({
      minX: v.x - pw / 2,
      maxX: v.x + pw / 2,
      minZ: v.z - pd / 2 - parcelDepthBack,
      maxZ: v.z + pd / 2 + parcelDepthFront
    })
  }

  const poolClear = cp.pool?.r ? cp.pool.r + 5.0 : 11.0
  keepClear.push({
    minX: cp.cx - poolClear,
    maxX: cp.cx + poolClear,
    minZ: cp.cz - poolClear,
    maxZ: cp.cz + poolClear
  })

  const axisHalf = 3.4
  keepClear.push({
    minX: cp.cx - axisHalf,
    maxX: cp.cx + axisHalf,
    minZ: cp.cz - cp.d / 2,
    maxZ: cp.cz + cp.d / 2
  })
  keepClear.push({
    minX: cp.cx - cp.w / 2,
    maxX: cp.cx + cp.w / 2,
    minZ: cp.cz - axisHalf,
    maxZ: cp.cz + axisHalf
  })

  const parkingBays = []

  for (const b of stageBlocks) {
    const halfW = b.w / 2
    const halfD = b.d / 2
    const zStart = b.z - halfD + 2.4
    const zEnd = b.z + halfD - 2.4
    const stepZ = 2.85

    for (const side of [-1, 1]) {
      const bayX = b.x + side * (halfW + 5.1)
      const carRot = side === -1 ? Math.PI / 2 : -Math.PI / 2

      for (let z = zStart; z <= zEnd; z += stepZ) {
        if (
          bayX < bounds.xmin + 4 ||
          bayX > bounds.xmax - 4 ||
          z < bounds.zmin + 4 ||
          z > bounds.zmax - 4
        ) {
          continue
        }
        const inOtherKeepClear = keepClear.some(
          (k) => bayX > k.minX && bayX < k.maxX && z > k.minZ && z < k.maxZ
        )
        if (inOtherKeepClear) continue

        parkingBays.push({
          x: bayX,
          z,
          rot: carRot,
          perpendicular: true
        })
      }
    }
  }

  for (const b of stageBlocks) {
    const halfW = b.w / 2
    const halfD = b.d / 2
    keepClear.push({
      minX: b.x - halfW - 6.8,
      maxX: b.x - halfW - 0.5,
      minZ: b.z - halfD - 1.0,
      maxZ: b.z + halfD + 1.0
    })
    keepClear.push({
      minX: b.x + halfW + 0.5,
      maxX: b.x + halfW + 6.8,
      minZ: b.z - halfD - 1.0,
      maxZ: b.z + halfD + 1.0
    })
  }

  const landscaping = buildLandscaping({
    roadSegments,
    parks: [
      {
        kind: 'park',
        polygon: [
          [cp.cx - cp.w / 2, cp.cz - cp.d / 2],
          [cp.cx + cp.w / 2, cp.cz - cp.d / 2],
          [cp.cx + cp.w / 2, cp.cz + cp.d / 2],
          [cp.cx - cp.w / 2, cp.cz + cp.d / 2]
        ]
      },
      ...(map.parks || []).filter((p) => p.polygon && ringInStage(p.polygon))
    ],
    villas: stageVillas,
    keepClear,
    colliders,
    bounds,
    trafficRoute:
      trafficRoute && trafficRouteMeta
        ? { route: trafficRoute, ...trafficRouteMeta }
        : null,
    seed: 909
  })
  scene.add(landscaping.group)

  const parkZones = [
    { x: cp.cx, z: cp.cz, w: cp.w, d: cp.d }
  ]

  const parked = buildParkedCars({
    villas: stageVillas,
    parkingBays,
    colliders,
    seed: 404
  })
  scene.add(parked.group)

  console.info(
    `[Çevre] ${landscaping.stats.trees} ağaç · ` +
    `${landscaping.stats.drawMeshes} bitki çizim grubu · ` +
    `${parked.stats.cars} park etmiş araç (${parked.stats.drawMeshes} çizim) · ` +
    `toplam ${colliders.length} çarpışma kutusu · ` +
    `${stairSurfaces.length} merdiven/çatı yüzeyi`
  )

  return {
    bounds,
    center: { x: centerX, z: centerZ },
    colliders,
    /** Merdiven/sahanlık/çatı yürünebilir yüzeyleri (ramp + düz). */
    stairSurfaces,
    /** Blok başına çatı kotu ve merdiven bilgisi. */
    stairs: blockStairInfo,
    buildings: buildingsMesh,
    sky,
    backdrop,
    lights: { sun, hemi, fill },
    windowMaterials,
    fog: scene.fog,
    drawGroups,
    roadSegments,
    trees: landscaping.trees,
    parkZones,
    parkedCars: parked.cars,
    trafficRoute:
      trafficRoute && trafficRouteMeta
        ? { route: trafficRoute, ...trafficRouteMeta }
        : null,
    counts: {
      buildings: buildingsMesh.length,
      blocks: placedBlocks,
      villas: placedVillas,
      roads: (map.roads || []).length,
      parks: (map.parks || []).length,
      trees: landscaping.stats.trees,
      parkedCars: parked.stats.cars,
      stairSurfaces: stairSurfaces.length
    }
  }
}