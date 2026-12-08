import * as THREE from 'three'
import { CENTER_PARK } from '../stage1Config.js'
import { box, plane } from './geometryUtils.js'

/**
 * Mavişehir 1. Etap Orta Park Modeli (src/models/CenterPark.js)
 *
 * Düzen:
 *  - Ortada dairesel süs havuzu + üst (-Z) tarafında 2 m yüksekliğinde yarım daire çardak
 *    ve altında havuz merkezine bakan banklar
 *  - Artı (+) ana yürüyüş aksları + çapraz yollar
 *  - Güneybatı (-X, +Z) kısmında havuz boyutuna yakın kare satranç sahası
 *  - 4 çeyrekte çim zemin üzerinde salıncak, dönmedolap, kaydırak ve tahterevalli
 *
 * @param {object} config CENTER_PARK nesnesi
 * @returns {{ parts: Array<{geo: THREE.BufferGeometry, mat: string}>, colliders: Array<object> }}
 */
export function createCenterPark(config = CENTER_PARK) {
  const parts = []
  const colliders = []

  const { w, d, pool } = config
  const poolR = pool?.r || 6.2
  const pathW = 3.2

  /** Parça ekle; isteğe bağlı çarpışma kutusu. */
  const addBox = (bx, by, bz, bw, bh, bd, matKey, withCollider = false) => {
    const g = box(bw, bh, bd, { x: 1, y: 1, z: 1 })
    g.applyMatrix4(new THREE.Matrix4().makeTranslation(bx, by, bz))
    parts.push({ geo: g, mat: matKey })

    if (withCollider) {
      colliders.push({
        minX: bx - bw / 2,
        maxX: bx + bw / 2,
        minZ: bz - bd / 2,
        maxZ: bz + bd / 2,
        height: by + bh
      })
    }
  }

  /** Döndürülmüş kutu (eğimli kaydırak, tahterevalli kolu, çapraz yol, çardak kirişi/bankı). */
  const addRotBox = (bx, by, bz, bw, bh, bd, matKey, rotY = 0, rotX = 0, withCollider = false) => {
    const g = box(bw, bh, bd, { x: 1, y: 1, z: 1 })
    const m = new THREE.Matrix4()
    if (rotX) m.makeRotationX(rotX)
    if (rotY) m.premultiply(new THREE.Matrix4().makeRotationY(rotY))
    m.setPosition(bx, by, bz)
    g.applyMatrix4(m)
    parts.push({ geo: g, mat: matKey })

    if (withCollider) {
      g.computeBoundingBox()
      const bb = g.boundingBox
      colliders.push({
        minX: bb.min.x,
        maxX: bb.max.x,
        minZ: bb.min.z,
        maxZ: bb.max.z,
        height: bb.max.y
      })
    }
  }

  /** Yatay döşeme. */
  const addPad = (bx, bz, bw, bd, matKey, y = 0.06) => {
    const g = plane(bw, bd, 4, y)
    g.translate(bx, 0, bz)
    parts.push({ geo: g, mat: matKey })
  }

  /** Silindir. */
  const addCyl = (bx, by, bz, radius, height, matKey, seg = 36, withCollider = false) => {
    const g = new THREE.CylinderGeometry(radius, radius, height, seg)
    g.translate(bx, by + height / 2, bz)
    parts.push({ geo: g, mat: matKey })

    if (withCollider) {
      colliders.push({
        minX: bx - radius,
        maxX: bx + radius,
        minZ: bz - radius,
        maxZ: bz + radius,
        height: by + height
      })
    }
  }

  // ── 1. ANA ÇİM ZEMİN ──
  parts.push({ geo: plane(w, d, 6, 0.02), mat: 'lawn' })

  // ── 2. ARTI (+) ANA YÜRÜYÜŞ AKSI ──
  addBox(0, 0.05, 0, pathW, 0.06, d, 'concrete', false)
  addBox(0, 0.05, 0, w, 0.06, pathW, 'concrete', false)

  // ── 3. HAVUZ MEYDANI ──
  const rimOuter = poolR + 0.6
  const plazaR = poolR + 3.4
  addCyl(0, 0.05, 0, plazaR, 0.065, 'concrete')

  // ── 4. ÇAPRAZ YÜRÜYÜŞ YOLLARI: meydandan dört köşeye ──
  const diagStart = plazaR - 0.4
  const cornerX = w / 2 - 5.0
  const cornerZ = d / 2 - 5.0
  const cornerDist = Math.hypot(cornerX, cornerZ)
  const diagLen = cornerDist - diagStart
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const ux = sx * cornerX
      const uz = sz * cornerZ
      const ul = Math.hypot(ux, uz)
      const nx = ux / ul
      const nz = uz / ul
      const midR = diagStart + diagLen / 2
      addRotBox(nx * midR, 0.048, nz * midR, 1.9, 0.055, diagLen, 'concrete', Math.atan2(nx, nz))
    }
  }

  // ── 5. HAVUZ: bordür + su + fıskiye ──
  addCyl(0, 0.02, 0, rimOuter, 0.36, 'curb')
  addCyl(0, 0.18, 0, poolR, 0.30, 'poolWater')
  addCyl(0, 0.36, 0, 1.0, 0.55, 'curb', 20)

  colliders.push({
    minX: -rimOuter,
    maxX: rimOuter,
    minZ: -rimOuter,
    maxZ: rimOuter,
    height: 0.45
  })

  // ── 5b. 90 DERECE DÖNDÜRÜLMÜŞ (-Z YÖNÜ) 2 M YÜKSEKLİĞİNDE YARIM DAİRE ÇARDAK + HAVUZA BAKAN BANKLAR ──
  buildNorthPergola(rimOuter, plazaR, pathW, { addBox, addRotBox })

  // ── 6. DÖRT ÇEYREK ──
  const marginOuter = 2.0
  const marginInner = pathW / 2 + 1.4
  const quadW = w / 2 - marginOuter - marginInner
  const quadD = d / 2 - marginOuter - marginInner
  const offsetX = marginInner + quadW / 2
  const offsetZ = marginInner + quadD / 2

  const quadrants = [
    { x: -offsetX, z: -offsetZ, kind: 'swing', hasChess: false },
    { x: offsetX, z: -offsetZ, kind: 'carousel', hasChess: false },
    { x: -offsetX, z: offsetZ, kind: 'slide', hasChess: true },
    { x: offsetX, z: offsetZ, kind: 'seesaw', hasChess: false }
  ]

  for (const q of quadrants) {
    buildQuadrant(q, quadW, quadD, poolR, { addBox, addPad, addRotBox, addCyl })
  }

  return { parts, colliders }
}

/**
 * Havuzun üst (-Z) tarafında 2.0 m yüksekliğinde yarım daire kahverengi çardak ve
 * altında her biri (0, 0, 0) havuz merkezine bakan banklar üretir.
 */
function buildNorthPergola(rimOuter, plazaR, pathW, api) {
  const { addBox, addRotBox } = api

  const woodMain = 'fencePost'
  const woodDark = 'villaRoof'

  const baseY = 0.08
  const pergolaHeight = 2.0
  const roofY = baseY + pergolaHeight
  const postH = pergolaHeight - 0.1

  const arcR = (rimOuter + plazaR) * 0.5
  const startAngle = Math.PI * 1.08
  const endAngle = Math.PI * 1.92
  const arcSpan = endAngle - startAngle
  const segments = 20

  // 1) Kavisli çardak ana taşıyıcı kirişleri ve yatay kuşak kayıtları (2.0 m yükseklik)
  for (let i = 0; i < segments; i++) {
    const a0 = startAngle + (i / segments) * arcSpan
    const a1 = startAngle + ((i + 1) / segments) * arcSpan
    const aMid = (a0 + a1) * 0.5

    const x0 = Math.cos(a0) * arcR
    const z0 = Math.sin(a0) * arcR
    const x1 = Math.cos(a1) * arcR
    const z1 = Math.sin(a1) * arcR

    const segLen = Math.hypot(x1 - x0, z1 - z0) + 0.06
    const mx = (x0 + x1) * 0.5
    const mz = (z0 + z1) * 0.5

    // Teğet doğrultusu
    const tx = -(z1 - z0)
    const tz = x1 - x0
    const rotY = Math.atan2(tx, tz)

    // Üst ana hat kirişi
    addRotBox(mx, roofY - 0.05, mz, 0.24, 0.14, segLen, woodMain, rotY)

    // İç ve dış yatay kuşak kirişleri
    const innerR = arcR - 0.42
    const outerR = arcR + 0.42
    const ix = Math.cos(aMid) * innerR
    const iz = Math.sin(aMid) * innerR
    const ox = Math.cos(aMid) * outerR
    const oz = Math.sin(aMid) * outerR

    addRotBox(ix, roofY - 0.03, iz, 0.11, 0.1, segLen * 0.98, woodDark, rotY)
    addRotBox(ox, roofY - 0.03, oz, 0.11, 0.1, segLen * 0.98, woodDark, rotY)

    // Ara yükseklikte yatay korkuluk / kuşak kaydı (ana yürüyüş aksını kapatmadan)
    if (Math.abs(mx) > pathW / 2 + 0.45) {
      addRotBox(mx, baseY + 1.15, mz, 0.08, 0.08, segLen * 0.96, woodDark, rotY)
    }

    // Üst gölgelik radyal kirişleri
    const radialRotY = Math.atan2(-Math.cos(aMid), -Math.sin(aMid))
    addRotBox(mx, roofY + 0.06, mz, 0.08, 0.11, 1.15, woodMain, radialRotY)
    addRotBox(mx, roofY + 0.13, mz, 0.06, 0.06, 1.25, woodDark, radialRotY)
  }

  // 2) Çardak dikmeleri (ana aks açık kalacak şekilde)
  const postCount = 13
  for (let p = 0; p < postCount; p++) {
    const t = p / (postCount - 1)
    const ang = startAngle + t * arcSpan
    const px = Math.cos(ang) * arcR
    const pz = Math.sin(ang) * arcR
    if (Math.abs(px) < pathW / 2 + 0.45) continue
    addBox(px, baseY, pz, 0.18, postH, 0.18, woodMain, true)
  }

  // 3) Çardağın altında, her biri havuz merkezine (0,0,0) bakan kahverengi banklar
  const benchR = arcR - 0.05
  const benchAngles = [
    Math.PI * 1.18,
    Math.PI * 1.32,
    Math.PI * 1.44,
    Math.PI * 1.56,
    Math.PI * 1.68,
    Math.PI * 1.82
  ]
  for (const ang of benchAngles) {
    const bx = Math.cos(ang) * benchR
    const bz = Math.sin(ang) * benchR
    if (Math.abs(bx) < pathW / 2 + 0.5) continue

    // Havuz merkezine (-cos(ang), -sin(ang)) bakan yönelim
    const faceCenterRotY = Math.atan2(-Math.cos(ang), -Math.sin(ang))

    // Oturma yüzeyi
    addRotBox(bx, baseY + 0.22, bz, 1.55, 0.1, 0.52, woodDark, faceCenterRotY, 0, true)
    // Arkalık
    const backOffset = 0.22
    const backX = bx - (-Math.cos(ang)) * backOffset
    const backZ = bz - (-Math.sin(ang)) * backOffset
    addRotBox(backX, baseY + 0.42, backZ, 1.55, 0.32, 0.08, woodMain, faceCenterRotY, 0, false)
  }
}

/**
 * Tek çeyrek: oyun yastığı, oyun grubu (salıncak, dönmedolap, kaydırak, tahterevalli),
 * güneybatıda kare satranç sahası, banklar ve bitki tarhı.
 */
function buildQuadrant(q, qw, qd, poolR, api) {
  const { addBox, addPad, addRotBox, addCyl } = api
  const { x: qx, z: qz } = q

  // Güneybatı (-X, +Z) çeyreğinde havuz boyutuna yakın kare satranç sahası
  const chessSize = Math.min(poolR * 2, qw * 0.68, qd * 0.52)
  const chessX = qx - qw / 2 + chessSize / 2 + 0.5
  const chessZ = qz + qd / 2 - chessSize / 2 - 0.5

  if (q.hasChess) {
    buildChessArea(chessX, chessZ, chessSize, { addBox, addPad })
  }

  // Satranç sahası olan güneybatı çeyreğinde oyun alanını kuzey/iç kısma kaydır
  const playX = q.hasChess ? qx + 1.2 : qx
  const playZ = q.hasChess ? qz - chessSize * 0.42 : qz

  // ── 1. OYUN YASTIĞI: kum dokulu ──
  const padW = q.hasChess ? Math.min(10.5, qw * 0.48) : Math.min(12.5, qw * 0.54)
  const padD = q.hasChess ? Math.min(10.5, qd * 0.36) : Math.min(14.0, qd * 0.46)
  addPad(playX, playZ, padW, padD, 'sand', 0.062)

  const bH = 0.16
  const bT = 0.22
  addBox(playX, 0.06, playZ - padD / 2, padW, bH, bT, 'curb', false)
  addBox(playX, 0.06, playZ + padD / 2, padW, bH, bT, 'curb', false)
  addBox(playX - padW / 2, 0.06, playZ, bT, bH, padD, 'curb', false)
  addBox(playX + padW / 2, 0.06, playZ, bT, bH, padD, 'curb', false)

  // ── 2. OYUN GRUBU ──
  if (q.kind === 'swing') {
    // Salıncak
    addBox(playX - 2.1, 0.065, playZ, 0.22, 2.4, 0.22, 'fencePost', true)
    addBox(playX + 2.1, 0.065, playZ, 0.22, 2.4, 0.22, 'fencePost', true)
    addBox(playX, 2.35, playZ, 4.4, 0.18, 0.2, 'villaRoof', false)
    addBox(playX - 1.1, 1.05, playZ, 0.85, 0.1, 0.35, 'trim', false)
    addBox(playX + 1.1, 1.05, playZ, 0.85, 0.1, 0.35, 'trim', false)
  } else if (q.kind === 'carousel') {
    // Dönmedolap
    addCyl(playX, 0.065, playZ, 2.1, 0.22, 'trim', 28, true)
    addCyl(playX, 0.285, playZ, 0.28, 1.5, 'fencePost', 16)
    addRotBox(playX, 0.2, playZ, 3.8, 0.08, 0.22, 'villaRoof', 0)
    addRotBox(playX, 0.2, playZ, 3.8, 0.08, 0.22, 'villaRoof', Math.PI / 2)
  } else if (q.kind === 'slide') {
    // Kaydırak
    addBox(playX - 1.0, 0.065, playZ - 0.6, 2.1, 2.4, 2.1, 'villaRoof', true)
    addBox(playX - 1.0, 2.46, playZ - 0.6, 2.5, 0.22, 2.5, 'trim', false)
    addRotBox(playX + 1.35, 1.0, playZ - 0.6, 0.95, 0.12, 3.0, 'trim', 0, -0.38)
  } else {
    // Tahterevalli
    addBox(playX, 0.065, playZ, 0.32, 0.52, 0.32, 'fencePost', true)
    addRotBox(playX, 0.64, playZ, 4.2, 0.14, 0.45, 'villaRoof', 0, 0.1)
  }

  // ── 3. BANKLAR: oyun alanının dışında, çim üzerinde ──
  const bx = padW / 2 + 1.4
  const bz = padD / 2 + 1.4
  if (playX - bx > qx - qw / 2 + 0.4) {
    addBox(playX - bx, 0.06, playZ, 0.55, 0.45, 1.8, 'fence', true)
  }
  if (playX + bx < qx + qw / 2 - 0.4) {
    addBox(playX + bx, 0.06, playZ, 0.55, 0.45, 1.8, 'fence', true)
  }
  if (playZ - bz > qz - qd / 2 + 0.4) {
    addBox(playX, 0.06, playZ - bz, 1.8, 0.45, 0.55, 'fence', true)
  }
  if (!q.hasChess && playZ + bz < qz + qd / 2 - 0.4) {
    addBox(playX, 0.06, playZ + bz, 1.8, 0.45, 0.55, 'fence', true)
  }

  // ── 4. BİTKİ TARHI: satranç sahası olmayan çeyreklerde dış köşede ──
  if (!q.hasChess) {
    const bedW = Math.min(5.6, qw * 0.26)
    const bedD = Math.min(5.6, qd * 0.2)
    const bedX = qx + (qx > 0 ? 1 : -1) * (qw / 2 - bedW / 2 - 0.4)
    const bedZ = qz + (qz > 0 ? 1 : -1) * (qd / 2 - bedD / 2 - 0.4)
    addPad(bedX, bedZ, bedW, bedD, 'soil', 0.045)
    addBox(bedX, 0.045, bedZ - bedD / 2, bedW, 0.2, 0.14, 'curb', false)
    addBox(bedX, 0.045, bedZ + bedD / 2, bedW, 0.2, 0.14, 'curb', false)
    addBox(bedX - bedW / 2, 0.045, bedZ, 0.14, 0.2, bedD, 'curb', false)
    addBox(bedX + bedW / 2, 0.045, bedZ, 0.14, 0.2, bedD, 'curb', false)
  }
}

/**
 * Kare satranç sahası (8x8 karo ve çevresel bordür).
 */
function buildChessArea(cx, cz, size, api) {
  const { addBox, addPad } = api
  const borderT = 0.26
  const borderH = 0.16

  // Zemin tabanı ve çevre bordürü
  addPad(cx, cz, size + borderT * 2, size + borderT * 2, 'concrete', 0.062)
  addBox(cx, 0.06, cz - size / 2 - borderT / 2, size + borderT * 2, borderH, borderT, 'curb', true)
  addBox(cx, 0.06, cz + size / 2 + borderT / 2, size + borderT * 2, borderH, borderT, 'curb', true)
  addBox(cx - size / 2 - borderT / 2, 0.06, cz, borderT, borderH, size, 'curb', true)
  addBox(cx + size / 2 + borderT / 2, 0.06, cz, borderT, borderH, size, 'curb', true)

  // 8x8 kare satranç tahtası (uzaktan da net seçilebilecek kalınlık ve kot)
  const cells = 8
  const cellSize = size / cells
  const startX = cx - size / 2 + cellSize / 2
  const startZ = cz - size / 2 + cellSize / 2

  for (let r = 0; r < cells; r++) {
    for (let c = 0; c < cells; c++) {
      const isDark = (r + c) % 2 === 1
      const wx = startX + c * cellSize
      const wz = startZ + r * cellSize
      addBox(wx, 0.075, wz, cellSize * 0.94, 0.06, cellSize * 0.94, isDark ? 'fencePost' : 'trim', false)
    }
  }
}