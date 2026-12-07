/**
 * models/VillaModel.js
 * ─────────────────────────────────────────────────────────────────────────────
 * MAVİŞEHİR 1. ETAP — BİTİŞİK NİZAM VİLLA + ÖN OTOPARK + ARKA BAHÇE MODELİ
 *
 * Önemli:
 *   • 4'lü bloklar arasındaki yaya koridoru taraflarında çit/engel üretilmez;
 *     karakter aradaki 6.2m boşluktan serbestçe geçebilir.
 *   • Yan parsel ayırıcı çitler yalnızca iki bitişik villanın ortak sınırında
 *     (ön otopark ve arka bahçe bölgesinde) oluşturulur.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import * as THREE from 'three'
import { box, plane, gableRoof, gableEnd } from './geometryUtils.js'
import { VILLA_TILE_M, ROOF_TILE_M } from '../textures.js'

/* ═══════════════════════════════════════════════════════════════════════════
   1) EV STİLİ
   ═══════════════════════════════════════════════════════════════════════════ */
export const VILLA_STYLE = {
  roofRise: 2.0,
  parapetLip: 0.30,
  gableWallThick: 0.32,

  entryWidthRatio: 0.40,
  entryRecess: 0.55,
  bayProjection: 0.72,
  bayGableRise: 0.90,

  defaultWidth: 7.2,
  defaultDepth: 13.5,
  defaultHeight: 7.6
}

/* ═══════════════════════════════════════════════════════════════════════════
   2) ÖN OTOPARK & ARKA BAHÇE STİLİ
   ═══════════════════════════════════════════════════════════════════════════ */
export const PARCEL_STYLE = {
  frontParkingDepth: 5.4,
  backGardenDepth: 4.8,
  groundY: 0.05,
  fenceHeight: 0.95,
  fenceThickness: 0.10,
  postThickness: 0.24,
  drivewayGateWidth: 3.2
}

/* ═══════════════════════════════════════════════════════════════════════════
   3) GEOMETRİ ÜRETİCİ — EV
   ═══════════════════════════════════════════════════════════════════════════ */
function buildHouse(w, d, h) {
  const S = VILLA_STYLE
  const wallTile = { x: VILLA_TILE_M, y: VILLA_TILE_M, z: VILLA_TILE_M }
  // Dokunun sadece düz beyaz köşesini tüm yüzeye yaymak için çok büyük ölçek veriyoruz (UV'yi 0'a yaklaştırır)
  const plainWhiteTile = { x: 9999, y: 9999, z: 9999 }
  const parts = []

  const addBox = (bw, bh, bd, bx, by, bz, mat, tile = wallTile) => {
    const g = box(bw, bh, bd, tile)
    if (bx !== 0 || by !== 0 || bz !== 0) {
      g.applyMatrix4(new THREE.Matrix4().makeTranslation(bx, by, bz))
    }
    parts.push({ geo: g, mat })
  }

  const bodyH = h - S.roofRise
  const firstFloorH = bodyH * 0.48
  const secondFloorH = bodyH - firstFloorH

  /* ---- 1. Sağ ve Sol Dümdüz Beyaz Kalkan Duvarları (±X) ---- */
  const gwThick = S.gableWallThick
  const innerW = w - gwThick * 2

  for (const sx of [-1, 1]) {
    const gx = sx * (w / 2 - gwThick / 2)

    // Alt kat mermer/taş süpürgelik
    addBox(gwThick + 0.01, 0.95, d + 0.01, gx, 0, 0, 'curb')

    // Dikdörtgen ana yan duvar (villaWall materyali ama penceresiz düz beyaz UV)
    addBox(gwThick, bodyH + S.parapetLip - 0.95, d, gx, 0.95, 0, 'villaWall', plainWhiteTile)

    // Dış kalkan üçgeni
    const end = gableEnd(d, S.roofRise + S.parapetLip, 9999)
    const m = new THREE.Matrix4().makeRotationY(sx * (Math.PI / 2))
    m.setPosition(sx * (w / 2), bodyH + S.parapetLip, 0)
    end.applyMatrix4(m)
    parts.push({ geo: end, mat: 'villaWall' })

    // İç kalkan üçgeni
    const innerEnd = gableEnd(d, S.roofRise + S.parapetLip, 9999)
    const mIn = new THREE.Matrix4().makeRotationY(-sx * (Math.PI / 2))
    mIn.setPosition(sx * (w / 2 - gwThick), bodyH + S.parapetLip, 0)
    innerEnd.applyMatrix4(mIn)
    parts.push({ geo: innerEnd, mat: 'villaWall' })
  }

  /* ---- 2. Ana Çekirdek Gövde ---- */
  const coreD = d - S.entryRecess * 2
  addBox(innerW, bodyH, coreD, 0, 0, 0, 'villaWall')

  /* ---- 3. Ana Beşik Kiremit Çatı ---- */
  // Kalkan üçgenlerinin dışına taşmaması için iç genişliğe göre ayarlandı
  const roof = gableRoof(innerW - 0.04, d - 0.04, S.roofRise, ROOF_TILE_M, 0.12)
  roof.applyMatrix4(new THREE.Matrix4().makeTranslation(0, bodyH, 0))
  parts.push({ geo: roof, mat: 'villaRoof' })

  /* ---- 4. Ön (+Z) ve Arka (-Z) Cephe Tasarımı ---- */
  const entryW = innerW * S.entryWidthRatio
  const baySideW = innerW - entryW
  const entryCenterX = -innerW / 2 + entryW / 2
  const bayCenterX = innerW / 2 - baySideW / 2

  for (const sz of [-1, 1]) {
    addBox(
      baySideW,
      bodyH,
      S.entryRecess,
      bayCenterX,
      0,
      sz * (coreD / 2 + S.entryRecess / 2),
      'villaWall'
    )

    // Üst kat cumbası
    const bayW = baySideW * 0.86
    const bayD = S.bayProjection
    const bayZ = sz * (d / 2 + bayD / 2)
    const bayY = firstFloorH + 0.12
    const bayH = secondFloorH - 0.12

    addBox(bayW, bayH, bayD, bayCenterX, bayY, bayZ, 'villaWall')

    // Cumba çerçeve pervazı
    const frameThick = 0.22
    addBox(bayW + 0.14, frameThick, bayD + 0.06, bayCenterX, bayY, bayZ, 'villaRoof')
    for (const fx of [-1, 1]) {
      addBox(
        frameThick,
        bayH,
        bayD + 0.05,
        bayCenterX + fx * (bayW / 2 - frameThick / 2 + 0.03),
        bayY,
        bayZ,
        'villaRoof'
      )
    }

    // Cumba üstü üçgen alınlık
    const bayGable = gableEnd(bayW + 0.14, S.bayGableRise, 9999)
    const gm = new THREE.Matrix4()
    if (sz === -1) gm.makeRotationY(Math.PI)
    gm.setPosition(bayCenterX, bodyH, sz * (d / 2 + bayD + 0.03))
    bayGable.applyMatrix4(gm)
    parts.push({ geo: bayGable, mat: 'villaWall' })

    // Cumba üstü kiremit çatı
    const bayRoof = gableRoof(
      bayD + S.entryRecess + 0.55,
      bayW + 0.22,
      S.bayGableRise + 0.08,
      ROOF_TILE_M,
      0.08
    )
    const rm = new THREE.Matrix4().makeRotationY(Math.PI / 2)
    rm.setPosition(
      bayCenterX,
      bodyH,
      sz * (d / 2 + bayD / 2 - S.entryRecess / 2)
    )
    bayRoof.applyMatrix4(rm)
    parts.push({ geo: bayRoof, mat: 'villaRoof' })

    // Giriş kapısı sundurması
    const porchW = entryW * 0.78
    const porchD = 0.85
    const porchZ = sz * (coreD / 2 + porchD / 2)
    const porchY = firstFloorH * 0.82
    addBox(porchW, 0.20, porchD, entryCenterX, porchY, porchZ, 'villaRoof')

    // Giriş basamağı
    addBox(
      porchW + 0.25,
      0.26,
      porchD + 0.35,
      entryCenterX,
      0,
      sz * (coreD / 2 + (porchD + 0.35) / 2),
      'curb'
    )
  }

  /* ---- 5. Çatı Sırtındaki İkiz Baca Kütleleri ---- */
  for (const bx of [-innerW * 0.24, innerW * 0.24]) {
    addBox(0.85, 1.35, 0.70, bx, bodyH + S.roofRise - 0.15, 0, 'villaWall', plainWhiteTile)
    addBox(1.00, 0.16, 0.85, bx, bodyH + S.roofRise + 1.20, 0, 'curb')
  }

  return parts
}

/* ═══════════════════════════════════════════════════════════════════════════
   4) GEOMETRİ ÜRETİCİ — ÖN OTOPARK (+Z) VE ARKA ÇİM BAHÇE (-Z)
   ═══════════════════════════════════════════════════════════════════════════ */
function buildParcel(w, d, { adjRight = false } = {}) {
  const P = PARCEL_STYLE
  const parts = []

  const halfW = w / 2
  const halfD = d / 2
  const frontEndZ = halfD + P.frontParkingDepth
  const backEndZ = -(halfD + P.backGardenDepth)

  const fh = P.fenceHeight
  const ft = P.fenceThickness
  const pth = P.postThickness

  const addPost = (x, z) => {
    const p = box(pth, fh + 0.18, pth, { x: 1, y: 1, z: 1 })
    p.applyMatrix4(new THREE.Matrix4().makeTranslation(x, 0, z))
    parts.push({ geo: p, mat: 'fencePost' })
  }

  /* =========================================================================
     A) ÖN CEPHE (+Z): OTOPARK + YAYA YOLU + ÖN PARSEL ÇİTİ
     ========================================================================= */
  const parkingFloor = box(w, P.groundY, P.frontParkingDepth, { x: 2, y: 1, z: 2 })
  parkingFloor.applyMatrix4(
    new THREE.Matrix4().makeTranslation(0, 0, halfD + P.frontParkingDepth / 2)
  )
  parts.push({ geo: parkingFloor, mat: 'curb' })

  // Ev giriş kapısına giden yaya yürüyüş yolu
  const walkW = w * 0.34
  const walkX = -halfW + walkW / 2 + 0.25
  const walkStrip = box(walkW, 0.04, P.frontParkingDepth - 0.3, { x: 1, y: 1, z: 1 })
  walkStrip.applyMatrix4(
    new THREE.Matrix4().makeTranslation(walkX, P.groundY, halfD + P.frontParkingDepth / 2)
  )
  parts.push({ geo: walkStrip, mat: 'villaWall' })

  // Cumba önü çiçeklik
  const planterW = w * 0.48
  const planterD = 0.75
  const planter = box(planterW, 0.32, planterD, { x: 1, y: 1, z: 1 })
  planter.applyMatrix4(
    new THREE.Matrix4().makeTranslation(
      halfW - planterW / 2 - 0.25,
      P.groundY,
      halfD + P.bayProjection + planterD / 2 + 0.1
    )
  )
  parts.push({ geo: planter, mat: 'villaRoof' })

  // Ön otopark sınırı çiti (sağ tarafta araç giriş açıklığı)
  const gateW = Math.min(P.drivewayGateWidth, w * 0.52)
  const leftFenceW = w - gateW - 0.3
  if (leftFenceW > 0.4) {
    const frontFence = box(leftFenceW, fh * 0.85, ft, { x: 1, y: 1, z: 1 })
    frontFence.applyMatrix4(
      new THREE.Matrix4().makeTranslation(
        -halfW + leftFenceW / 2,
        0,
        frontEndZ - ft / 2
      )
    )
    parts.push({ geo: frontFence, mat: 'fence' })
    addPost(-halfW + pth / 2, frontEndZ - pth / 2)
    addPost(-halfW + leftFenceW, frontEndZ - pth / 2)
  }
  addPost(halfW - pth / 2, frontEndZ - pth / 2)

  // Komşu otopark ayırıcı çit: YALNIZCA sağda bitişik komşu varsa çizilir.
  if (adjRight) {
    const divFence = box(ft, fh * 0.85, P.frontParkingDepth, { x: 1, y: 1, z: 1 })
    divFence.applyMatrix4(
      new THREE.Matrix4().makeTranslation(halfW, 0, halfD + P.frontParkingDepth / 2)
    )
    parts.push({ geo: divFence, mat: 'fence' })
  }

  /* =========================================================================
     B) ARKA CEPHE (-Z): ÇİM BAHÇE + ARKA ÇİT
     ========================================================================= */
  const lawnGeo = plane(w, P.backGardenDepth, 4, P.groundY)
  lawnGeo.applyMatrix4(
    new THREE.Matrix4().makeTranslation(0, 0, -(halfD + P.backGardenDepth / 2))
  )
  parts.push({ geo: lawnGeo, mat: 'lawn' })

  // Arka bahçe yürüyüş taşı
  const backPath = box(1.6, 0.06, P.backGardenDepth, { x: 1, y: 1, z: 1 })
  backPath.applyMatrix4(
    new THREE.Matrix4().makeTranslation(-w * 0.22, 0.03, -(halfD + P.backGardenDepth / 2))
  )
  parts.push({ geo: backPath, mat: 'curb' })

  // Arka çit (parka bakan sınır)
  const backGate = 1.4
  const backSegW = (w - backGate) / 2
  if (backSegW > 0.2) {
    for (const sign of [-1, 1]) {
      const bSeg = box(backSegW, fh, ft, { x: 1, y: 1, z: 1 })
      bSeg.applyMatrix4(
        new THREE.Matrix4().makeTranslation(
          sign * (backGate / 2 + backSegW / 2),
          0,
          backEndZ + ft / 2
        )
      )
      parts.push({ geo: bSeg, mat: 'fence' })
    }
  }
  addPost(-halfW + pth / 2, backEndZ + pth / 2)
  addPost(halfW - pth / 2, backEndZ + pth / 2)

  // Komşu arka bahçe ayırıcı çit: YALNIZCA sağda bitişik komşu varsa çizilir.
  if (adjRight) {
    const backDiv = box(ft, fh, P.backGardenDepth, { x: 1, y: 1, z: 1 })
    backDiv.applyMatrix4(
      new THREE.Matrix4().makeTranslation(halfW, 0, -(halfD + P.backGardenDepth / 2))
    )
    parts.push({ geo: backDiv, mat: 'fence' })
  }

  return parts
}

/* ═══════════════════════════════════════════════════════════════════════════
   5) DIŞA AÇILAN — EV + ÖN OTOPARK + ARKA BAHÇE BİRLİKTE
   ═══════════════════════════════════════════════════════════════════════════ */
export function createVilla({
  w = VILLA_STYLE.defaultWidth,
  d = VILLA_STYLE.defaultDepth,
  h = VILLA_STYLE.defaultHeight,
  garden = true,
  adjLeft = false,
  adjRight = false,
  rotate = false,
  seed = 0
} = {}) {
  let bw = w
  let bd = d
  if (rotate) {
    bw = d
    bd = w
  }

  const parts = []
  parts.push(...buildHouse(bw, bd, h))
  if (garden) {
    parts.push(...buildParcel(bw, bd, { adjRight }))
  }

  return { parts, height: h }
}

export default createVilla