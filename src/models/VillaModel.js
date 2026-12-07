/**
 * models/VillaModel.js
 * ─────────────────────────────────────────────────────────────────────────────
 * MAVİŞEHİR 1. ETAP — VİLLA + BAHÇE MODELİ (TEK ŞABLON)
 *
 * Gerçek mimariye göre revize edilmiş sıra/kademeli villa kütlesi:
 *   • Sağ / Sol Yan Cepheler (±X): Dümdüz sağır kalkan duvarları (çatı bu
 *     duvarların arasına gömülüdür, yanlarda parapet gibi yükselir).
 *   • Ön / Arka Cepheler (±Z): İki bölmeli asimetrik tasarım:
 *       1) Giriş kanadı (sol): İçeri çekik cephe, sundurmalı giriş kapısı, dar pencere.
 *       2) Cumba kanadı (sağ): Üst katta dışarı taşan, üçgen alınlıklı çıkma (erkel).
 *   • Çatı: Ana kiremit beşik çatı + cumba üstü üçgen çatı + baca kütlesi.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import * as THREE from 'three'
import { box, plane, gableRoof, gableEnd } from './geometryUtils.js'
import { VILLA_TILE_M, ROOF_TILE_M } from '../textures.js'

/* ═══════════════════════════════════════════════════════════════════════════
   1) EV STİLİ
   ═══════════════════════════════════════════════════════════════════════════ */
export const VILLA_STYLE = {
  /** Çatının kapladığı yükseklik (m) — gövde = h - roofRise */
  roofRise: 2.1,
  /** Yan kalkan duvarlarının çatı eğiminin üzerine taşma yüksekliği (m) */
  parapetLip: 0.28,
  /** Yan kalkan duvarı kalınlığı (m) */
  gableWallThick: 0.35,

  /** Ön/Arka cephe bölmeleri */
  entryWidthRatio: 0.42,    // Sol taraftaki giriş girintisi genişlik oranı
  entryRecess: 0.55,        // Giriş bölümünün içeri çekilme derinliği (m)
  bayProjection: 0.75,      // Sağ taraftaki üst kat cumbasının dışa taşma miktarı (m)
  bayGableRise: 0.95,       // Cumba üstü küçük üçgen alınlık yüksekliği (m)

  /** Varsayılan ölçüler (m) */
  defaultWidth: 11,
  defaultDepth: 13,
  defaultHeight: 7.5
}

/* ═══════════════════════════════════════════════════════════════════════════
   2) BAHÇE STİLİ
   ═══════════════════════════════════════════════════════════════════════════ */
export const GARDEN_STYLE = {
  margin: 2.4,
  lawnY: 0.06,
  fenceHeight: 0.95,
  fenceThickness: 0.10,
  postSpacing: 4.5,
  postThickness: 0.22,
  parcelGap: 1.2,
  gateWidth: 1.8
}

/* ═══════════════════════════════════════════════════════════════════════════
   3) GEOMETRİ ÜRETİCİ — EV
   ═══════════════════════════════════════════════════════════════════════════ */
function buildHouse(w, d, h) {
  const S = VILLA_STYLE
  const wallTile = { x: VILLA_TILE_M, y: VILLA_TILE_M, z: VILLA_TILE_M }
  const parts = []

  const addBox = (bw, bh, bd, bx, by, bz, mat) => {
    const g = box(bw, bh, bd, wallTile)
    if (bx !== 0 || by !== 0 || bz !== 0) {
      g.applyMatrix4(new THREE.Matrix4().makeTranslation(bx, by, bz))
    }
    parts.push({ geo: g, mat })
  }

  const bodyH = h - S.roofRise
  const firstFloorH = bodyH * 0.48
  const secondFloorH = bodyH - firstFloorH

  /* ---- 1. Sağ ve Sol Dümdüz Beyaz Kalkan Duvarları (±X) ---- */
  // Görsel 2 ve 3'te görüldüğü gibi yan duvarlar dümdüz yükselir ve çatıyı çerçeveler
  const gwThick = S.gableWallThick
  const innerW = w - gwThick * 2

  for (const sx of [-1, 1]) {
    const gx = sx * (w / 2 - gwThick / 2)
    // Dikdörtgen ana yan duvar (çatı parapet payı dahil)
    addBox(gwThick, bodyH + S.parapetLip, d, gx, 0, 0, 'villaWall')

    // Çatı eğimini takip eden kalkan üçgeni
    const end = gableEnd(d, S.roofRise + S.parapetLip, VILLA_TILE_M)
    const m = new THREE.Matrix4().makeRotationY(sx * (Math.PI / 2))
    m.setPosition(sx * (w / 2), bodyH + S.parapetLip, 0)
    end.applyMatrix4(m)
    parts.push({ geo: end, mat: 'villaWall' })

    // Kalkan duvarın iç yüzünü kapatan ters üçgen (boşluk kalmaması için)
    const innerEnd = gableEnd(d, S.roofRise + S.parapetLip, VILLA_TILE_M)
    const mIn = new THREE.Matrix4().makeRotationY(-sx * (Math.PI / 2))
    mIn.setPosition(sx * (w / 2 - gwThick), bodyH + S.parapetLip, 0)
    innerEnd.applyMatrix4(mIn)
    parts.push({ geo: innerEnd, mat: 'villaWall' })
  }

  /* ---- 2. Ana Çekirdek Gövde ---- */
  // Giriş girintisi kadar içeri çekilmiş ana kütle
  const coreD = d - S.entryRecess * 2
  addBox(innerW, bodyH, coreD, 0, 0, 0, 'villaWall')

  /* ---- 3. Ana Beşik Kiremit Çatı ---- */
  // Kalkan duvarların arasında (innerW) yer alır, yanlardan taşmaz
  const roof = gableRoof(innerW + 0.08, d, S.roofRise, ROOF_TILE_M, 0.15)
  roof.applyMatrix4(new THREE.Matrix4().makeTranslation(0, bodyH, 0))
  parts.push({ geo: roof, mat: 'villaRoof' })

  /* ---- 4. Ön (+Z) ve Arka (-Z) Cephe Tasarımı ---- */
  // Sol taraf (-X): İçeri çekik giriş holü + kapı üstü küçük sundurma
  // Sağ taraf (+X): İleri çıkıntılı oda kütlesi + 2. katta cumbalı üçgen alınlık
  const entryW = innerW * S.entryWidthRatio
  const baySideW = innerW - entryW
  const entryCenterX = -innerW / 2 + entryW / 2
  const bayCenterX = innerW / 2 - baySideW / 2

  for (const sz of [-1, 1]) {
    // 4a. Sağ taraf ana cephe kütlesi (giriş girintisinden öne doğru normal hizaya gelir)
    addBox(
      baySideW,
      bodyH,
      S.entryRecess,
      bayCenterX,
      0,
      sz * (coreD / 2 + S.entryRecess / 2),
      'villaWall'
    )

    // 4b. Üst kat cumbası (erkel çıkması — görseldeki kiremit/terakota çerçeveli çıkma)
    const bayW = baySideW * 0.84
    const bayD = S.bayProjection
    const bayZ = sz * (d / 2 + bayD / 2)
    const bayY = firstFloorH + 0.15
    const bayH = secondFloorH - 0.15

    addBox(bayW, bayH, bayD, bayCenterX, bayY, bayZ, 'villaWall')

    // Cumba çerçeve pervazı (görsellerdeki belirgin kiremit/turuncu çerçeve hattı)
    const frameThick = 0.22
    addBox(bayW + 0.16, frameThick, bayD + 0.08, bayCenterX, bayY, bayZ, 'villaRoof') // Alt tabla
    for (const fx of [-1, 1]) {
      addBox(
        frameThick,
        bayH,
        bayD + 0.06,
        bayCenterX + fx * (bayW / 2 - frameThick / 2 + 0.04),
        bayY,
        bayZ,
        'villaRoof'
      )
    }

    // Cumba üstü üçgen alınlık ve küçük beşik çatı (görseldeki sivri tepe)
    const bayGable = gableEnd(bayW + 0.16, S.bayGableRise, VILLA_TILE_M)
    const gm = new THREE.Matrix4()
    if (sz === -1) gm.makeRotationY(Math.PI)
    gm.setPosition(bayCenterX, bodyH, sz * (d / 2 + bayD + 0.04))
    bayGable.applyMatrix4(gm)
    parts.push({ geo: bayGable, mat: 'villaWall' })

    // Cumba üçgen alınlık üstü kiremit çerçeve / şapka
    const bayRoof = gableRoof(
      bayD + S.entryRecess + 0.6,
      bayW + 0.24,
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

    // 4c. Sol taraf giriş kapısı üstü küçük kiremit sundurma (görsel 2)
    const porchW = entryW * 0.72
    const porchD = 0.85
    const porchZ = sz * (coreD / 2 + porchD / 2)
    const porchY = firstFloorH * 0.82
    addBox(porchW, 0.22, porchD, entryCenterX, porchY, porchZ, 'villaRoof')

    // Giriş basamağı / sahanlık
    addBox(
      porchW + 0.3,
      0.24,
      porchD + 0.35,
      entryCenterX,
      0,
      sz * (coreD / 2 + (porchD + 0.35) / 2),
      'curb'
    )
  }

  /* ---- 5. Çatı Sırtındaki Baca Kütlesi ---- */
  // Görsel 3'te her villanın çatısında belirgin dikey baca bulunuyor
  addBox(0.95, 1.35, 0.75, -innerW * 0.18, bodyH + S.roofRise - 0.2, 0, 'villaWall')
  addBox(1.1, 0.16, 0.9, -innerW * 0.18, bodyH + S.roofRise + 1.15, 0, 'curb')

  return parts
}

/* ═══════════════════════════════════════════════════════════════════════════
   4) GEOMETRİ ÜRETİCİ — BAHÇE
   ═══════════════════════════════════════════════════════════════════════════ */
function buildGarden(w, d) {
  const G = GARDEN_STYLE
  const parts = []

  const gw = w + G.margin * 2
  const gd = d + G.margin * 2

  /* ---- çim ---- */
  parts.push({
    geo: plane(gw, gd, 6, G.lawnY),
    mat: 'lawn'
  })

  /* ---- ön ve arka giriş yürüyüş yolu ---- */
  const pathW = 2.2
  const pathLen = G.margin
  for (const sz of [-1, 1]) {
    const p = box(pathW, 0.08, pathLen, { x: 1, y: 1, z: 1 })
    p.applyMatrix4(
      new THREE.Matrix4().makeTranslation(
        -w * 0.22,
        0.04,
        sz * (d / 2 + pathLen / 2)
      )
    )
    parts.push({ geo: p, mat: 'curb' })
  }

  /* ---- çit ---- */
  const fh = G.fenceHeight
  const ft = G.fenceThickness
  const halfW = gw / 2
  const halfD = gd / 2
  const gate = G.gateWidth / 2

  // arka çit
  const back = box(gw, fh, ft, { x: 1, y: 1, z: 1 })
  back.applyMatrix4(new THREE.Matrix4().makeTranslation(0, 0, -halfD))
  parts.push({ geo: back, mat: 'fence' })

  // sol / sağ çitler
  for (const sign of [-1, 1]) {
    const side = box(ft, fh, gd, { x: 1, y: 1, z: 1 })
    side.applyMatrix4(new THREE.Matrix4().makeTranslation(sign * halfW, 0, 0))
    parts.push({ geo: side, mat: 'fence' })
  }

  // ön çit
  const segW = halfW - gate
  if (segW > 0.2) {
    for (const sign of [-1, 1]) {
      const seg = box(segW, fh, ft, { x: 1, y: 1, z: 1 })
      seg.applyMatrix4(
        new THREE.Matrix4().makeTranslation(sign * (gate + segW / 2), 0, halfD)
      )
      parts.push({ geo: seg, mat: 'fence' })
    }
  }

  /* ---- çit direkleri ---- */
  const pth = G.postThickness
  const addPost = (x, z) => {
    const p = box(pth, fh + 0.16, pth, { x: 1, y: 1, z: 1 })
    p.applyMatrix4(new THREE.Matrix4().makeTranslation(x, 0, z))
    parts.push({ geo: p, mat: 'fencePost' })
  }

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addPost(sx * halfW, sz * halfD)
    }
  }
  const nx = Math.max(1, Math.round(gw / G.postSpacing))
  for (let i = 1; i < nx; i++) {
    const x = -halfW + (gw / nx) * i
    addPost(x, -halfD)
    if (Math.abs(x) > gate) addPost(x, halfD)
  }
  const nz = Math.max(1, Math.round(gd / G.postSpacing))
  for (let i = 1; i < nz; i++) {
    const z = -halfD + (gd / nz) * i
    addPost(-halfW, z)
    addPost(halfW, z)
  }

  /* ---- parsel sınır bordürü ---- */
  const curbH = 0.09
  const curbW = 0.35
  for (const sz of [-1, 1]) {
    const c = box(gw, curbH, curbW, { x: 1, y: 1, z: 1 })
    c.applyMatrix4(
      new THREE.Matrix4().makeTranslation(0, 0.02, sz * (halfD - curbW / 2))
    )
    parts.push({ geo: c, mat: 'curb' })
  }
  for (const sx of [-1, 1]) {
    const c = box(curbW, curbH, gd - curbW * 2, { x: 1, y: 1, z: 1 })
    c.applyMatrix4(
      new THREE.Matrix4().makeTranslation(sx * (halfW - curbW / 2), 0.02, 0)
    )
    parts.push({ geo: c, mat: 'curb' })
  }

  return parts
}

/* ═══════════════════════════════════════════════════════════════════════════
   5) DIŞA AÇILAN — EV + BAHÇE BİRLİKTE
   ═══════════════════════════════════════════════════════════════════════════ */
export function createVilla({
  w = VILLA_STYLE.defaultWidth,
  d = VILLA_STYLE.defaultDepth,
  h = VILLA_STYLE.defaultHeight,
  garden = true,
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
  if (garden) parts.push(...buildGarden(bw, bd))

  return { parts, height: h }
}

export default createVilla