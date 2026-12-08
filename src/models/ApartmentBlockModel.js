/**
 * models/ApartmentBlockModel.js
 * ─────────────────────────────────────────────────────────────────────────────
 * MAVİŞEHİR 1. ETAP — BÜYÜK KONUT BLOĞU MODELİ (TEK ŞABLON - 19 KAT)
 *
 * Kuşbakışı uydu planına göre (Z = uzun eksen, X = kısa eksen) çift eksenli simetrik kütle:
 *
 *               ┌───────┐                  <-- 1. Dar Uç Burun (+Z / -Z)
 *           ┌───┤       ├───┐
 *           │   └───────┘   │              <-- 2. Geniş Uç Kanatlar (tam genişlik w)
 *           └───┐       ┌───┘
 *               ├─┐   ┌─┤                  <-- 3. Orta Geçiş Kademesi (omuz)
 *               │ └─┬─┘ │
 *               │ ░ │ ░ │                  <-- 4. Orta Bel (sağ/sol dişli çıkıntılar + şaftlar)
 *               │ └─┴─┘ │
 *               ├─┐   ┌─┤                  <-- 3. Orta Geçiş Kademesi (simetrik)
 *           ┌───┘       └───┐
 *           │   ┌───────┐   │              <-- 2. Geniş Uç Kanatlar (simetrik)
 *           └───┤       ├───┘
 *               └───────┘                  <-- 1. Dar Uç Burun (simetrik)
 * ─────────────────────────────────────────────────────────────────────────────
 */

import * as THREE from 'three'
import { box } from './geometryUtils.js'
import { TILE_M } from '../textures.js'

/* ═══════════════════════════════════════════════════════════════════════════
   1) STİL — Mavişehir 1. Etap simetrik I-Blok oranları (Z uzun eksen)
   ═══════════════════════════════════════════════════════════════════════════ */
export const BLOCK_STYLE = {
  /** Kat adedi ve yüksekliği (19 kat * 3.0m = 57.0m) */
  floors: 19,
  floorHeight: 3.0,

  /** Uçlardaki (kısa cephe) çıkıntılı pencere burnu (4 pencere sırası için genişletildi) */
  endNoseLength: 1.4,       // Z yönünde dışarı taşma (m)
  endNoseWidthRatio: 0.58,  // X yönünde toplam genişliğe (w) oranı (3 yerine 4 pencere)

  /** 1. Kademe: İki uçtaki en geniş kanat başları */
  headLengthRatio: 0.21,    // Toplam uzunluğun (d) %21'i üst baş, %21'i alt baş
  headWingWallThick: 2.2,   // Uçlardaki beyaz sağır perde duvar kalınlığı (m)

  /** 2. Kademe: Uç başlardan ortaya geçiş basamağı */
  shoulderLengthRatio: 0.12,// Her iki tarafta %12'lik ara kademe
  shoulderWidthRatio: 0.76, // Genişlik (w) %76'ya düşer

  /** 3. Kademe: Ortadaki en dar bel kısmı (kalan %34'lük orta bölge) */
  waistWidthRatio: 0.56,    // Ana bel çekirdeği genişliği (%56)
  waistToothDepth: 1.2,     // Sağ (+X) ve sol (-X) dişli çıkıntıların derinliği (m)
  waistToothCount: 3,       // Orta belde uzun cephedeki çıkıntı dişi sayısı
  shaftGapWidth: 0.9,       // Dişler arasındaki koyu şaft/havalandırma boşluğu (m)

  /** Parapet ve çatı */
  parapetHeight: 1.15,
  parapetThickness: 0.35,
  deckThickness: 0.28,

  /** Çatı üstü simetrik çift makine dairesi */
  machineHeight: 3.2,
  machineWidth: 4.2,
  machineDepth: 4.8,
  machineParapetHeight: 0.55,

  bays: 3
}

/* ═══════════════════════════════════════════════════════════════════════════
   2) PALET
   ═══════════════════════════════════════════════════════════════════════════ */
export const PALETTES = {
  pink: {
    name: 'pembe',
    bandColor: 0xa3706a,
    facade: 'rose',
    side: 'side',
    shaft: 'concrete'
  },
  blue: {
    name: 'mavi',
    bandColor: 0x7e99b2,
    facade: 'blue',
    side: 'side',
    shaft: 'concrete'
  }
}

export const PALETTE_KEYS = Object.keys(PALETTES)

/* ═══════════════════════════════════════════════════════════════════════════
   3) GEOMETRİ ÜRETİCİ
   ═══════════════════════════════════════════════════════════════════════════ */
export function createApartmentBlock({
  w,
  d,
  h,
  palette = 'blue',
  seed = 0
} = {}) {
  const S = BLOCK_STYLE
  const pal = PALETTES[palette] || PALETTES.blue

  // Config'den farklı h gelse bile 19 kat (57m) olarak sabitler
  const blockH = S.floors * S.floorHeight

  // Orijinal TILE_M ölçüsü korunur (dokular sıkışmaz)
  const tile = { x: TILE_M, y: TILE_M, z: TILE_M }
  const parts = []

  const addBox = (bw, bh, bd, bx, by, bz, mat) => {
    const g = box(bw, bh, bd, tile)
    if (bx !== 0 || by !== 0 || bz !== 0) {
      g.applyMatrix4(new THREE.Matrix4().makeTranslation(bx, by, bz))
    }
    parts.push({ geo: g, mat })
  }

  const addTier = (tw, td, tx, tz, mat, withParapet = true) => {
    addBox(tw, blockH, td, tx, 0, tz, mat)
    if (withParapet) {
      addBox(tw + 0.06, S.parapetHeight, td + 0.06, tx, blockH, tz, mat)
    }
  }

  /* ---- Ölçü Dağılımı (Z ekseni uzun eksen, X ekseni kısa eksen) ---- */
  const noseD = Math.min(S.endNoseLength, d * 0.05)
  const bodyD = d - noseD * 2

  const headD = bodyD * S.headLengthRatio
  const shoulderD = bodyD * S.shoulderLengthRatio
  const waistD = bodyD - (headD + shoulderD) * 2

  const headCenterZ = bodyD / 2 - headD / 2
  const shoulderCenterZ = bodyD / 2 - headD - shoulderD / 2

  /* ---- 1. En Uçtaki Dar Pencere Burnu (Z = ±(bodyD/2 + noseD/2)) ---- */
  const noseW = w * S.endNoseWidthRatio
  for (const sz of [-1, 1]) {
    const nz = sz * (bodyD / 2 + noseD / 2)
    addTier(noseW, noseD, 0, nz, pal.facade, true)
  }

  /* ---- 2. Geniş Uç Kanat Başları (En geniş X genişliği = w) ---- */
  const pierD = Math.min(S.headWingWallThick, headD * 0.35)
  const headInnerD = headD - pierD

  for (const sz of [-1, 1]) {
    // Dış kenardaki tam boy beyaz sağır perde duvar
    const pierZ = sz * (bodyD / 2 - pierD / 2)
    addTier(w, pierD, 0, pierZ, pal.side, true)

    // Hemen içindeki geniş kanat pencere/balkon gövdesi
    const innerZ = sz * (bodyD / 2 - pierD - headInnerD / 2)
    addTier(w, headInnerD, 0, innerZ, pal.facade, true)
  }

  /* ---- 3. Orta Geçiş Kademeleri (Omuzlar - X simetrik daralma) ---- */
  const shoulderW = w * S.shoulderWidthRatio
  for (const sz of [-1, 1]) {
    addTier(shoulderW, shoulderD, 0, sz * shoulderCenterZ, pal.facade, true)
  }

  /* ---- 4. Orta Bel Çekirdeği ve Sağ/Sol Simetrik Dişli Çıkıntılar ---- */
  const waistCoreW = w * S.waistWidthRatio
  // İçeride kalan çekirdek gövde (şaft diplerini oluşturur)
  addBox(waistCoreW, blockH, waistD, 0, 0, 0, pal.shaft)
  addBox(waistCoreW, S.deckThickness, waistD, 0, blockH, 0, 'deck')

  // Orta belin hem sağına (+X) hem soluna (-X) simetrik ritmik modüller (dişler)
  const count = S.waistToothCount
  const totalGaps = (count + 1) * S.shaftGapWidth
  const toothD = Math.max(1.2, (waistD - totalGaps) / count)
  const toothW = S.waistToothDepth
  const toothX = waistCoreW / 2 + toothW / 2

  for (let i = 0; i < count; i++) {
    const tz =
      -waistD / 2 + S.shaftGapWidth + toothD / 2 + i * (toothD + S.shaftGapWidth)

    // Sağ cephe (+X) ve sol cephe (-X) tam simetrik çıkıntılar
    for (const sx of [-1, 1]) {
      addTier(toothW, toothD, sx * toothX, tz, pal.facade, true)
    }
  }

  /* ---- 5. Çatı Döşemeleri (Uç başlar ve omuzlar için) ---- */
  for (const sz of [-1, 1]) {
    addBox(w - 0.2, S.deckThickness, headD - 0.2, 0, blockH, sz * headCenterZ, 'deck')
    addBox(
      shoulderW - 0.2,
      S.deckThickness,
      shoulderD,
      0,
      blockH,
      sz * shoulderCenterZ,
      'deck'
    )
  }

  /* ---- 6. Çatı Üstü Simetrik Çift Makine Dairesi (Uç kanat başları üzerinde) ---- */
  const machW = Math.min(S.machineWidth, w * 0.36)
  const machD = Math.min(S.machineDepth, headD * 0.65)

  for (const sz of [-1, 1]) {
    const mz = sz * headCenterZ
    addBox(machW, S.machineHeight, machD, 0, blockH + S.deckThickness, mz, pal.facade)
    addBox(
      machW + 0.3,
      S.machineParapetHeight,
      machD + 0.3,
      0,
      blockH + S.deckThickness + S.machineHeight,
      mz,
      'concrete'
    )
  }

  return { parts, height: blockH }
}

export default createApartmentBlock