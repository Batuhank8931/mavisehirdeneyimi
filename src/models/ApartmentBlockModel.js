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
 * İÇ DOLAŞIM: Orta bel (waist) çekirdeği, dış cephe formu birebir korunarak
 * "dolu kütle → çevre duvarı + merdiven kuyusu" olarak yeniden kurulur. Kuyunun
 * içinde Z ekseni boyunca iki kollu (U/dönel) bir iç merdiven + ara sahanlık +
 * kat sahanlıkları 19 kat boyunca (y = 0 → 57.0 m) yükselir; çatı döşemesi kuyu
 * ağzı çevresinde halka şeklinde bırakılıp teras olarak korkulukla çevrilir.
 * Giriş, ±X cephesindeki diş arası boşlukla aynı hizada açılan kapıdan sağlanır.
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

  /** ── İç dolaşım çekirdeği: bel kütlesi içindeki merdiven kuyusu ── */
  coreShellThickness: 0.32,   // Bel çekirdeği çevre duvarı kalınlığı (m)
  hallHalfWidthX: 5.20,       // Merdiven salonu yarı genişliği, X (m)
  hallHalfLengthZ: 3.60,      // Merdiven salonu yarı uzunluğu, Z (m)
  flightWidth: 1.40,          // Tek merdiven kolu genişliği (m)
  flightGap: 0.24,            // İki kol arası boşluk (m)
  risersPerFloor: 16,         // Kat başına rıht sayısı (8 + 8, iki kol)
  treadDepth: 0.28,           // Basamak burun derinliği (m)
  landingDepth: 1.40,         // Kat/ara sahanlık derinliği (m)
  landingThickness: 0.18,     // Sahanlık plaka kalınlığı (m)
  entranceHeight: 2.35,       // Giriş kapısı boşluğu yüksekliği (m)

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

  /* ---- 4. Orta Bel Çekirdeği: İç Merdiven Kuyusu + Sağ/Sol Simetrik Dişler ---- */
  const waistCoreW = w * S.waistWidthRatio
  const halfCoreW = waistCoreW / 2
  const halfCoreD = waistD / 2

  // Diş ritmi (giriş kapısı, iki diş arasındaki boşluğa hizalanır)
  const count = S.waistToothCount
  const totalGaps = (count + 1) * S.shaftGapWidth
  const toothD = Math.max(1.2, (waistD - totalGaps) / count)
  const toothW = S.waistToothDepth
  const toothX = halfCoreW + toothW / 2

  /* ── 4a. Merdiven salonu (kuyu) ölçüleri — dış kütle birebir korunur ── */
  const hallHW = Math.min(S.hallHalfWidthX, halfCoreW - S.coreShellThickness - 0.4)
  const hallHL = Math.min(S.hallHalfLengthZ, halfCoreD - S.coreShellThickness - 0.4)
  const wallThickX = halfCoreW - hallHW
  const wallThickZ = halfCoreD - hallHL

  /* ── 4b. Kuyu çevresi çevre duvarları (dış yüzler eskisiyle aynı) ── */
  // ±Z duvarlar: tam X genişliğinde (köşeleri kapatır, eski dolu kütlenin dış yüzü)
  for (const sz of [-1, 1]) {
    addBox(
      waistCoreW,
      blockH,
      wallThickZ,
      0,
      0,
      sz * (hallHL + wallThickZ / 2),
      pal.shaft
    )
  }

  // −X duvar (sağır)
  addBox(wallThickX, blockH, hallHL * 2, -halfCoreW + wallThickX / 2, 0, 0, pal.shaft)

  /* ── 4c. +X duvar: diş arası boşlukla hizalı giriş kapısı boşluğu ── */
  // Boşluk 1 merkezi: -halfCoreD + gap + toothD + gap/2
  const doorZ = -halfCoreD + S.shaftGapWidth + toothD + S.shaftGapWidth / 2
  const doorW = Math.max(0.7, S.shaftGapWidth - 0.2)
  const doorZ0 = doorZ - doorW / 2
  const doorZ1 = doorZ + doorW / 2
  const wallXCenter = halfCoreW - wallThickX / 2

  // Kapı aralığının altında/üstünde kalan duvar parçaları
  addBox(
    wallThickX,
    blockH,
    doorZ0 + hallHL,
    wallXCenter,
    0,
    (-hallHL + doorZ0) / 2,
    pal.shaft
  )
  addBox(
    wallThickX,
    blockH,
    hallHL - doorZ1,
    wallXCenter,
    0,
    (doorZ1 + hallHL) / 2,
    pal.shaft
  )
  // Kapı üstü lento (boşluğun üstünü kapatır)
  addBox(
    wallThickX,
    blockH - S.entranceHeight,
    doorW,
    wallXCenter,
    S.entranceHeight,
    doorZ,
    pal.shaft
  )

  /* ── 4d. Çatı (57.0 m) döşemesi: merdiven kuyusu ağzı açık halka ── */
  const flightX = (S.flightWidth + S.flightGap) / 2
  const riser = S.floorHeight / S.risersPerFloor
  const perFlight = Math.round(S.risersPerFloor / 2)
  const treadsPerFlight = Math.max(2, perFlight - 1)
  const runLength = treadsPerFlight * S.treadDepth

  const flightZ0 = -hallHL + S.landingDepth          // ilk basamak ön yüzü
  const midZ0 = flightZ0 + runLength                 // ara sahanlık başlangıcı
  const midZ1 = midZ0 + S.landingDepth               // ara sahanlık bitişi

  // Açık kuyu ağzı: çatı terasına bakan, çıkış sahanlığını ve merdiven başını
  // serbest bırakan boşluk. Karşı yöndeki (midZ1 → +Z) halka teras olarak kalır.
  const holeX = flightX + S.flightWidth / 2 + 0.2
  const holeZ0 = -halfCoreD
  const holeZ1 = midZ1

  // Halka döşeme — kuyu ağzını serbest bırakan 3 parça (üst yüzey: 57.28 m)
  addBox(waistCoreW, S.deckThickness, halfCoreD - holeZ1, 0, blockH, (holeZ1 + halfCoreD) / 2, 'deck')
  for (const sx of [-1, 1]) {
    addBox(
      halfCoreW - holeX,
      S.deckThickness,
      holeZ1 - holeZ0,
      sx * (holeX + (halfCoreW - holeX) / 2),
      blockH,
      (holeZ0 + holeZ1) / 2,
      'deck'
    )
  }

  // Kuyu ağzı korkuluğu YOK: döşemenin yan parçaları (|x| > holeX) tam kat
  // kotu (57.0 m) üzerine oturduğundan, çıkış sahanlığından terasa 0.28 m'lik
  // yürünebilir bir basamak oluşur. Kuyu ağzının kuzey kenarını ise bel
  // çekirdeğinin ±Z duvarı (üst kot 57.0 m) doğal bordür olarak kapatır.

  /* ── 4e. 19 kat boyunca iki kollu (dönel) iç merdiven + sahanlıklar ── */
  for (let f = 0; f < S.floors; f++) {
    const base = f * S.floorHeight          // kat kotu
    const half = base + S.floorHeight / 2   // ara sahanlık kotu

    // Kat sahanlığı (giriş/çıkış): üst yüzey tam kat kotunda
    addBox(
      hallHW * 2,
      S.landingThickness,
      S.landingDepth,
      0,
      base - S.landingThickness,
      -hallHL + S.landingDepth / 2,
      'concrete'
    )

    // Ara sahanlık (yarım kat)
    addBox(
      hallHW * 2,
      S.landingThickness,
      S.landingDepth,
      0,
      half - S.landingThickness,
      midZ0 + S.landingDepth / 2,
      'concrete'
    )

    // A kolu (−X): giriş kotundan +Z yönünde ara sahanlığa tırmanır
    for (let k = 0; k < treadsPerFlight; k++) {
      addBox(
        S.flightWidth,
        (k + 1) * riser,
        S.treadDepth,
        -flightX,
        base,
        flightZ0 + (k + 0.5) * S.treadDepth,
        'concrete'
      )
    }

    // B kolu (+X): ara sahanlıktan −Z yönünde üst kat sahanlığına tırmanır
    for (let k = 0; k < treadsPerFlight; k++) {
      addBox(
        S.flightWidth,
        (k + 1) * riser,
        S.treadDepth,
        flightX,
        half,
        midZ0 - (k + 0.5) * S.treadDepth,
        'concrete'
      )
    }
  }

  // Çatı kotundaki (57.0 m) nihai çıkış sahanlığı — son kolun 8. rıhtını tamamlar
  // ve kuyu ağzından çatı terasına (57.28 m) geçişi sağlar.
  addBox(
    hallHW * 2,
    S.landingThickness,
    S.landingDepth,
    0,
    blockH - S.landingThickness,
    -hallHL + S.landingDepth / 2,
    'concrete'
  )

  // Orta belin hem sağına (+X) hem soluna (-X) simetrik ritmik modüller (dişler)
  for (let i = 0; i < count; i++) {
    const tz =
      -halfCoreD + S.shaftGapWidth + toothD / 2 + i * (toothD + S.shaftGapWidth)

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