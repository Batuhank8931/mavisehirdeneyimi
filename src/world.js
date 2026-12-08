/**
- world.js — 1. ETAP sahnesini kurar.
 *
- SADECE Mavişehir 1. Etap dikdörtgeni render edilir; 2. Etap tamamen
- gizlidir (bkz. src/stage1Config.js).
 *
- Bina görünümü ayrı modüllere ayrılmıştır:
-   • 12 büyük konut bloğu → src/models/ApartmentBlockModel.js
-   • 64 villa + bahçe     → src/models/VillaModel.js
-   • Orta Park + 4 Oyun Alanı → src/models/CenterPark.js
 *
- Bu dosya yalnızca sahne kurulumu, yol/çim geometrisi ve YERLEŞİM yapar.
 */

import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { createFacadeMaterials } from './textures.js'
import { createApartmentBlock } from './models/ApartmentBlockModel.js'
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
- 1. Etap GPS sınırlarını yerel metreye çevirir.
- @param {object} map mavisehir_map_streets.json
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
/**
- Merkez çizgisinden verilen genişlikte üçgen şerit üretir.
 */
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

/**
- Dik kesişen kavşak noktalarında boşluk kalmaması için kare asfalt yaması ekler.
 */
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

/** Merkez çizgisini yana kaydırır (kaldırım şeritleri için). */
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

/* ---------------------------------------------------------------- gökyüzü */
const SKY_RADIUS = 2600

/* ------------------------------------------------------------------ DÜNYA */
/**
- @param {THREE.Scene} scene
- @param {object} map mavisehir_map_streets.json içeriği
 */
export function buildWorld(scene, map) {
  /* ═══════════════ 1. ETAP SINIRI — dünya buna kırpılır ═══════════════ */
  const st = stage1LocalBounds(map)
  const bounds = { xmin: st.xmin, xmax: st.xmax, zmin: st.zmin, zmax: st.zmax }
  STAGE_BOUNDS = bounds

  const centerX = (bounds.xmin + bounds.xmax) / 2
  const centerZ = (bounds.zmin + bounds.zmax) / 2
  const spanX = bounds.xmax - bounds.xmin
  const spanZ = bounds.zmax - bounds.zmin

  /** Nokta 1. Etap içinde mi? */
  const inStage = (x, z, margin = 0) =>
    x >= bounds.xmin - margin && x <= bounds.xmax + margin &&
    z >= bounds.zmin - margin && z <= bounds.zmax + margin

  /** Halka/çizgi çoğunlukla 1. Etap içinde mi? */
  const ringInStage = (ring) => {
    if (!ring || ring.length === 0) return false
    let inside = 0
    for (const [x, z] of ring) if (inStage(x, z, 0)) inside++
    return inside / ring.length >= 0.5
  }

  /* ---- gökyüzü + sis + ışıklar ---- */
  const sky = createCoastalSky({ radius: SKY_RADIUS })
  scene.add(sky)

  // Sis: haritanın kenarları ufuk dekoruna yumuşakça karışsın.
  scene.fog = new THREE.FogExp2(ATMOSPHERE.haze, ATMOSPHERE.fogDensity)
  scene.background = new THREE.Color(ATMOSPHERE.haze)

  // Ortam dolgusu: gökyüzünden gelen soğuk mavi + zeminden sıcak yansıma.
  scene.add(
    new THREE.HemisphereLight(ATMOSPHERE.hemiSky, ATMOSPHERE.hemiGround, ATMOSPHERE.hemiIntensity)
  )

  // Ana güneş: geç öğleden sonra, batı-kuzeybatıdan sıcak ışık.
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

  // Karşı yönden serin dolgu: gölgelerin ölü siyaha düşmesini engeller.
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

  /**
   * Bitkilendirme ve park cepleri için kaydedilen yol parçaları.
   * `props.js` bu listeyi kullanarak kaldırım dışına ağaç diker.
   * @type {Array<{x1:number,z1:number,x2:number,z2:number,width:number,walkW:number,kind:string}>}
   */
  const roadSegments = []
  const recordSegment = (x1, z1, x2, z2, width, walkW, kind) => {
    roadSegments.push({ x1, z1, x2, z2, width, walkW, kind })
  }

  /** Ortam trafiği için kapalı güzergâh (blok çevresi halkası). */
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
    kind = 'site'
  ) => {
    const dx = x2 - x1
    const dz = z2 - z1
    const len = Math.hypot(dx, dz)
    if (len < 0.5) return

    recordSegment(x1, z1, x2, z2, width, withWalk ? 2.0 : 0, kind)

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

    if (withWalk) {
      const ux = dx / len
      const uz = dz / len
      const wx1 = x1 + ux * trimWalkStart
      const wz1 = z1 + uz * trimWalkStart
      const wx2 = x2 - ux * trimWalkEnd
      const wz2 = z2 - uz * trimWalkEnd

      if (Math.hypot(wx2 - wx1, wz2 - wz1) > 0.5) {
        const walkW = 2.0
        const off = half + walkW / 2
        const walkSeg = [
          [wx1, wz1],
          [wx2, wz2]
        ]
        for (const sign of [1, -1]) {
          const shifted = offsetLine(walkSeg, off * sign)
          pushRibbon(shifted, walkW / 2, 0.11, walkGroups.pos, walkGroups.idx)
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

    // Bitkilendirme için merkez çizgisini parçalara bölerek kaydet.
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

    const roadClearance = 8.5
    const mainRoadW = 8.0
    const walkW = 2.0
    const alleyRoadW = 8.5
    const edgeRoadW = 7.5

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

        addSiteRoadSegment(vx1, zNorth, vx2, zNorth, mainRoadW, true, w1, w2)
        addSiteRoadSegment(vx1, zSouth, vx2, zSouth, mainRoadW, true, w1, w2)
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
          mainRoadW / 2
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

      addSiteRoadSegment(xLeft - 14, zNorth, xLeft, zNorth, mainRoadW, false)
      addSiteRoadSegment(xLeft - 14, zSouth, xLeft, zSouth, mainRoadW, false)
      addSiteRoadSegment(xRight, zNorth, xRight + 14, zNorth, mainRoadW, false)
      addSiteRoadSegment(xRight, zSouth, xRight + 14, zSouth, mainRoadW, false)
    }

    for (let r = 0; r < rowBoundsList.length - 1; r++) {
      const upper = rowBoundsList[r]
      const lower = rowBoundsList[r + 1]
      if (Math.abs(lower.zNorth - upper.zSouth) < 120) {
        addSiteRoadSegment(upper.xLeft, upper.zSouth, lower.xLeft, lower.zNorth, edgeRoadW, true)
        addSiteRoadSegment(upper.xRight, upper.zSouth, lower.xRight, lower.zNorth, edgeRoadW, true)
      }
    }

    /* ═══════════════════════════════════════════════════════════════════════
       ORTAM TRAFİĞİ GÜZERGÂHI
       Blok çevresindeki GERÇEK kenar yollarından oluşan kapalı halka.
       (Yeni yol üretilmez — yalnızca mevcut yolların koordinatları kullanılır.)
       ═══════════════════════════════════════════════════════════════════════ */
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
    { x0: 103.2, xW1: 135.2, xMid: 167.2, xW2: 199.2, xEnd: 231.2 }, // Batı Kanadı
    { x0: 299.2, xW1: 331.2, xMid: 363.2, xW2: 395.2, xEnd: 427.2 }  // Doğu Kanadı
  ]

  for (const w of wingLines) {
    pushRibbon([[w.x0 - 8, midZ], [w.xEnd + 8, midZ]], 0.85, 0.03, roadGroups.yaya.pos, roadGroups.yaya.idx)
    // Bitkilendirme için kaydet (yarım genişlik 0.85 → tam genişlik 1.7)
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
  const buildingGroup = new THREE.Group()
  buildingGroup.name = 'buildings'

  const M = createFacadeMaterials(MAX_ANISO)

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
    poolWater: M.poolWater
  }

  const buckets = new Map()
  const buildingsMesh = []

  /** Parçaları malzeme grubuna ekler. */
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

  const addCollider = (cx, cz, w, d, h) => {
    colliders.push({
      minX: cx - w / 2,
      maxX: cx + w / 2,
      minZ: cz - d / 2,
      maxZ: cz + d / 2,
      height: h
    })
  }

  const tmpMat = new THREE.Matrix4()

  /* ─────────────── 12 BÜYÜK KONUT BLOĞU ─────────────── */
  let placedBlocks = 0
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
    addCollider(b.x, b.z, b.w, b.d, b.h)

    buildingsMesh.push({
      userData: {
        kind: 'highrise',
        name: `Pamukkale ${b.index + 1}`,
        height: b.h,
        levels: Math.round(b.h / 3.1),
        center: [b.x, b.z],
        size: [b.w, b.d],
        palette: b.palette,
        row: b.row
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
      colliders.push({
        minX: cp.cx + c.minX,
        maxX: cp.cx + c.maxX,
        minZ: cp.cz + c.minZ,
        maxZ: cp.cz + c.maxZ,
        height: c.height
      })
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
     Bina/yol yerleşimi bittikten sonra çalışır: mevcut çarpışma kutularını
     okur, yeni katı propların kutularını aynı listeye ekler.
     ═══════════════════════════════════════════════════════════════════════ */

  // Ağaçların dikilmemesi gereken alanlar: villa parselleri (ön otopark + ev +
  // arka bahçe) ve merkez park yapıları. Yol kenarına dikim ayrıca kaldırım
  // dışına ofsetlenir, bu yüzden yolları ayrıca yasaklamak gerekmez.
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
  // Orta park: havuz ve çevresindeki meydan korunur; oyun grupları, banklar ve
  // yürüyüş aksları zaten `colliders` içinde olduğu için ağaçlar onlardan
  // otomatik olarak kaçınır. Böylece parkın çim alanları da ağaçlanabilir.
  const poolClear = cp.pool?.r ? cp.pool.r + 5.0 : 11.0
  keepClear.push({
    minX: cp.cx - poolClear,
    maxX: cp.cx + poolClear,
    minZ: cp.cz - poolClear,
    maxZ: cp.cz + poolClear
  })
  // Yürüyüş aksları (artı şeklindeki ana yollar) ağaçlardan muaf tutulur.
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

  const landscaping = buildLandscaping({
    roadSegments,
    parks: [
      // Orta parkın çim alanı map.parks içinde gelmiyor (CenterPark.js üretir),
      // bu yüzden elle poligon olarak eklenir → hem ağaçlanır hem mini-haritada
      // yeşil görünür.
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

  /** Mini-harita için yeşil alan dikdörtgenleri (poligonsuz parklar dahil). */
  const parkZones = [
    { x: cp.cx, z: cp.cz, w: cp.w, d: cp.d }
  ]

  /* --- park etmiş araçlar: villa ön otoparkları + yol kenarı cepler --- */
  const parkingBays = []
  for (const seg of roadSegments) {
    if (seg.kind !== 'bulvar' && seg.kind !== 'site') continue
    const dx = seg.x2 - seg.x1
    const dz = seg.z2 - seg.z1
    const len = Math.hypot(dx, dz)
    if (len < 40) continue
    const ux = dx / len
    const uz = dz / len
    // Yol eksenine paralel park: kaldırımın hemen dışında, 12 m aralıkla
    const off = seg.width / 2 + (seg.walkW || 0) + 1.35
    for (let d = 14; d < len - 14; d += 12.5) {
      const bay = {
        x: seg.x1 + ux * d - uz * off,
        z: seg.z1 + uz * d + ux * off,
        rot: Math.atan2(ux, uz)
      }
      // Villa parsellerine ve mevcut katı nesnelere girmesin
      if (
        bay.x < bounds.xmin + 4 ||
        bay.x > bounds.xmax - 4 ||
        bay.z < bounds.zmin + 4 ||
        bay.z > bounds.zmax - 4
      ) {
        continue
      }
      const inParcel = keepClear.some(
        (k) => bay.x > k.minX && bay.x < k.maxX && bay.z > k.minZ && bay.z < k.maxZ
      )
      if (inParcel) continue
      // Park cebi başka bir yolun sürüş şeridine girmesin
      const onOtherRoad = roadSegments.some((o) => {
        if (o === seg) return false
        if (o.kind === 'yaya') return false
        const ox1 = o.x1
        const oz1 = o.z1
        const odx = o.x2 - ox1
        const odz = o.z2 - oz1
        const olen2 = odx * odx + odz * odz
        if (olen2 < 1) return false
        let t = ((bay.x - ox1) * odx + (bay.z - oz1) * odz) / olen2
        t = t < 0 ? 0 : t > 1 ? 1 : t
        const d = Math.hypot(bay.x - (ox1 + odx * t), bay.z - (oz1 + odz * t))
        return d < o.width / 2 + (o.walkW || 0) + 2.4
      })
      if (onOtherRoad) continue
      parkingBays.push(bay)
    }
  }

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
      `toplam ${colliders.length} çarpışma kutusu`
  )

  return {
    bounds,
    center: { x: centerX, z: centerZ },
    colliders,
    buildings: buildingsMesh,
    sky,
    backdrop,
    drawGroups,
    // katman referansları (main.js / minimap.js kullanır)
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
      parkedCars: parked.stats.cars
    }
  }
}