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

function createSky() {
  const geo = new THREE.SphereGeometry(SKY_RADIUS, 32, 20)
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x5f86ad) },
      midColor: { value: new THREE.Color(0xa8bccd) },
      bottomColor: { value: new THREE.Color(0xd8d3c4) },
      offset: { value: 260.0 },
      exponent: { value: 0.85 }
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPosition;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPosition = wp.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 bottomColor;
      uniform float offset;
      uniform float exponent;
      varying vec3 vWorldPosition;
      void main() {
        float h = normalize(vWorldPosition + vec3(0.0, offset, 0.0)).y;
        float t = pow(max(h, 0.0), exponent);
        vec3 col = mix(bottomColor, midColor, smoothstep(0.0, 0.32, t));
        col = mix(col, topColor, smoothstep(0.32, 0.95, t));
        gl_FragColor = vec4(col, 1.0);
      }
    `
  })
  const sky = new THREE.Mesh(geo, mat)
  sky.name = 'sky'
  sky.frustumCulled = false
  return sky
}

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
  const sky = createSky()
  scene.add(sky)
  scene.fog = new THREE.Fog(PALETTE.haze, 320, 1750)
  scene.background = new THREE.Color(PALETTE.haze)

  scene.add(new THREE.HemisphereLight(0xbcd0e4, 0x5d5b4e, 1.15))

  const sun = new THREE.DirectionalLight(0xfff0d8, 2.0)
  sun.position.set(centerX - 420, 520, centerZ - 360)
  sun.target.position.set(centerX, 0, centerZ)
  sun.castShadow = true
  const sc = sun.shadow.camera
  const half = Math.max(spanX, spanZ) * 0.72
  sc.left = -half
  sc.right = half
  sc.top = half
  sc.bottom = -half
  sc.near = 1
  sc.far = 2400
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.bias = -0.0008
  sun.shadow.normalBias = 0.6
  scene.add(sun)
  scene.add(sun.target)

  const fill = new THREE.DirectionalLight(0x9fb4c9, 0.35)
  fill.position.set(centerX + 380, 260, centerZ + 420)
  scene.add(fill)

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

  const addSiteRoadSegment = (
    x1,
    z1,
    x2,
    z2,
    width = 7.5,
    withWalk = true,
    trimWalkStart = 0,
    trimWalkEnd = 0
  ) => {
    const dx = x2 - x1
    const dz = z2 - z1
    const len = Math.hypot(dx, dz)
    if (len < 0.5) return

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

    for (const cx of [w.x0, w.xW1, w.xMid, w.xW2, w.xEnd]) {
      pushRibbon([[cx, -162], [cx, -79]], 0.90, 0.03, roadGroups.yaya.pos, roadGroups.yaya.idx)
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

  return {
    bounds,
    center: { x: centerX, z: centerZ },
    colliders,
    buildings: buildingsMesh,
    sky,
    drawGroups,
    counts: {
      buildings: buildingsMesh.length,
      blocks: placedBlocks,
      villas: placedVillas,
      roads: (map.roads || []).length,
      parks: (map.parks || []).length
    }
  }
}