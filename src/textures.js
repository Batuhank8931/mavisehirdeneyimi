/**
 * textures.js — prosedürel PBR cephe dokuları.
 *
 * Tüm dokular `CanvasTexture` olarak bir kez üretilir ve PAYLAŞILIR.
 * Her renk dokusu için parlaklıktan türetilmiş tek bir gri tonlama haritası
 * hem `bumpMap` hem `roughnessMap` olarak kullanılır:
 *
 *   koyu pikseller (cam)      → girinti (bump düşük) + pürüzsüz (roughness düşük)
 *   açık pikseller (sıva)     → çıkıntı (bump yüksek) + pürüzlü (roughness yüksek)
 *
 * Bu, gerçek cephe davranışına yakın ve tek ek doku ile ucuz bir çözümdür.
 */

import * as THREE from 'three'

/** Metre cinsinden döşeme boyu — UV ölçeklemesi buna göre yapılır. */
export const TILE_M = 12        // kule cephe döşemesi (3 koy × 4 kat)
export const TILE_FLOORS = 4
export const FLOOR_M = TILE_M / TILE_FLOORS

/* ------------------------------------------------------------------ renkler */
export const PALETTES = {
  // Kuzey sıra: gül kurusu / kiremit kırmızısı bantlar
  rose: {
    wall: '#f0e9dc',      // krem sıva
    column: '#fbf7ee',    // beyaz düşey kolon
    band: '#a3706a',      // gül kurusu yatay parapet bandı
    bandDark: '#8d5c57',
    frame: '#e8e3d7',
    glass: '#2a3138',
    glassLit: '#3c4a56',
    shutter: '#f6f3ea',
    ac: '#e9e7e0'
  },
  // Güney sıra: mavi-gri / çelik mavisi bantlar
  blue: {
    wall: '#f2f4f6',
    column: '#ffffff',
    band: '#7e99b2',      // çelik mavisi
    bandDark: '#6a8298',
    frame: '#eef1f4',
    glass: '#232d36',
    glassLit: '#31414f',
    shutter: '#f8fafb',
    ac: '#eceef0'
  },
  // Yan cephe: beyaz sağır duvar + dar dikey pencere şeridi
  side: {
    wall: '#efeade',
    column: '#f8f4ea',
    band: '#d9d3c5',
    bandDark: '#c4bdad',
    frame: '#e4dfd2',
    glass: '#2b333a',
    glassLit: '#3a4650',
    shutter: '#f2eee4',
    ac: '#e7e4dc'
  },
  // Villa: beyaz sıva
  villa: {
    wall: '#f6f3ec',
    column: '#fdfbf6',
    band: '#e8e2d5',
    bandDark: '#d5cec0',
    frame: '#ffffff',
    glass: '#28303a',
    glassLit: '#38454f',
    shutter: '#fbf8f1',
    ac: '#eeebe3'
  }
}

/* --------------------------------------------------------------- yardımcılar */
function makeCanvas(size) {
  const c = document.createElement('canvas')
  c.width = size
  c.height = size
  return c
}

/** Deterministik PRNG (doku deseni her yüklemede aynı olsun). */
function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

/**
 * Renk dokusundan gri tonlama detay haritası türetir (bump + roughness).
 */
function deriveDetail(colorCanvas, maxAniso, contrast = 1.6) {
  const size = colorCanvas.width
  const out = makeCanvas(size)
  const src = colorCanvas.getContext('2d').getImageData(0, 0, size, size)
  const oCtx = out.getContext('2d')
  const dst = oCtx.createImageData(size, size)

  for (let i = 0; i < src.data.length; i += 4) {
    const l = 0.299 * src.data[i] + 0.587 * src.data[i + 1] + 0.114 * src.data[i + 2]
    // 110 merkezli kontrast: sıva açık, cam koyu kalsın
    let v = (l - 110) * contrast + 122
    v = v < 0 ? 0 : v > 255 ? 255 : v
    dst.data[i] = dst.data[i + 1] = dst.data[i + 2] = v
    dst.data[i + 3] = 255
  }
  oCtx.putImageData(dst, 0, 0)

  const tex = new THREE.CanvasTexture(out)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = maxAniso
  tex.colorSpace = THREE.NoColorSpace
  return tex
}

function toTexture(canvas, maxAniso) {
  const tex = new THREE.CanvasTexture(canvas)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.anisotropy = maxAniso
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/* ------------------------------------------------------- KULE CEPHE ÇİZİMİ */
/**
 * 3 koy × 4 kat döşemesi çizer.
 * @param {CanvasRenderingContext2D} g
 * @param {number} size
 * @param {object} pal
 * @param {boolean} sideMode  true → yan cephe (sağır duvar + dar şerit)
 */
function drawFacade(g, size, pal, sideMode = false) {
  const S = size / TILE_M // piksel/metre
  const rand = rng(sideMode ? 7331 : 4242)

  g.fillStyle = pal.wall
  g.fillRect(0, 0, size, size)

  // hafif sıva dokusu (ince gürültü)
  for (let i = 0; i < size * 1.2; i++) {
    const x = rand() * size
    const y = rand() * size
    g.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)'
    g.fillRect(x, y, 2, 2)
  }

  if (sideMode) {
    drawSideWall(g, size, pal, S, rand)
  } else {
    drawMainFacade(g, size, pal, S, rand)
  }
}

/** Ana (uzun) cephe: düşey kolonlar + yatay bantlar + cam + balkon. */
function drawMainFacade(g, size, pal, S, rand) {
  const BAYS = 3
  const BAY_M = TILE_M / BAYS           // 4 m
  const colW = 1.35 * S                 // kolon genişliği (beyaz düşey şerit)
  const floors = TILE_FLOORS
  const fmt = (m) => m * S              // metre → piksel

  // ---- yatay parapet bantları (her kat sınırında) ----
  // Fotoğraflarda bu bantlar kütleyi yatay olarak bölen EN belirgin öğedir;
  // bu yüzden kalın ve doygun tutulur.
  const bandH = 0.62
  const bandTop = (f) => fmt(f * FLOOR_M) - fmt(bandH)
  for (let f = 0; f <= floors; f++) {
    const y = bandTop(f)
    g.fillStyle = pal.band
    g.fillRect(0, y, size, fmt(bandH))
    // alt gölge çizgisi → kütleye derinlik
    g.fillStyle = pal.bandDark
    g.fillRect(0, y + fmt(bandH) - 4, size, 4)
    // üst ışık çizgisi
    g.fillStyle = 'rgba(255,255,255,0.55)'
    g.fillRect(0, y, size, 3)
  }

  // ---- pencere + balkon blokları (koy koy) ----
  for (let b = 0; b < BAYS; b++) {
    const bx0 = fmt(b * BAY_M) + colW
    const bx1 = fmt((b + 1) * BAY_M) - colW
    const bw = bx1 - bx0

    for (let f = 0; f < floors; f++) {
      const fy0 = fmt(f * FLOOR_M) + fmt(0.78)
      const fy1 = fmt((f + 1) * FLOOR_M) - fmt(0.55)
      const fh = fy1 - fy0
      if (fh <= 4) continue

      // balkon nişi (hafif girinti gölgesi — fotoğraflarda cephe ağırlıklı
      // beyaz kalır, gölge sadece derinlik verir)
      g.fillStyle = 'rgba(24,30,36,0.13)'
      g.fillRect(bx0 - 2, fy0 - 2, bw + 4, fh + 4)

      // cam yüzeyi — GENİŞ yatay şerit (fotoğraflarda pencere neredeyse
      // koy genişliğinin tamamını kaplar)
      const glassH = fh * 0.66
      const gx = bx0 + bw * 0.04
      const gw = bw * 0.92
      const gy = fy0 + fh * 0.06

      // beyaz doğrama çerçevesi (ince)
      g.fillStyle = pal.frame
      g.fillRect(gx - 2, gy - 2, gw + 4, glassH + 4)

      // cam (dikey gradyan → yansıma)
      const grad = g.createLinearGradient(0, gy, 0, gy + glassH)
      grad.addColorStop(0, pal.glassLit)
      grad.addColorStop(0.45, pal.glass)
      grad.addColorStop(1, '#1a2129')
      g.fillStyle = grad
      g.fillRect(gx, gy, gw, glassH)

      // orta kayıt + kasa
      g.fillStyle = pal.frame
      g.fillRect(gx + gw * 0.5 - 2, gy, 4, glassH)
      g.fillRect(gx, gy + glassH * 0.52, gw, 3)

      // balkon korkuluk gölgesi
      g.fillStyle = 'rgba(20,26,32,0.28)'
      g.fillRect(bx0 + bw * 0.04, fy0 + fh * 0.78, bw * 0.92, fh * 0.12)

      // beyaz panjur / doğrama detayı (bazı katlarda)
      if ((f + b) % 3 !== 1) {
        g.fillStyle = pal.shutter
        const sw = Math.max(4, bw * 0.055)
        g.fillRect(gx + gw + 4, gy, sw, glassH)
        g.fillRect(gx - 4 - sw, gy, sw, glassH)
      }
    }
  }

  // ---- düşey beyaz kolonlar (bandların ÜSTÜNE, en son) ----
  // Kolonlar bantların üzerinden geçer: fotoğraflardaki "beyaz düşey kolonlar
  // arasında renkli yatay bantlar" görünümünü bu sıralama üretir.
  for (let b = 0; b <= BAYS; b++) {
    const x = fmt(b * BAY_M) - colW / 2
    const grad = g.createLinearGradient(x, 0, x + colW, 0)
    grad.addColorStop(0, 'rgba(0,0,0,0.14)')
    grad.addColorStop(0.30, pal.column)
    grad.addColorStop(0.72, pal.column)
    grad.addColorStop(1, 'rgba(0,0,0,0.16)')
    g.fillStyle = grad
    g.fillRect(x, 0, colW, size)
  }

  // ---- klima dış üniteleri ----
  drawAcUnits(g, size, pal, S, rand, 16)
}

/** Yan cephe: iki geniş beyaz sağır duvar arasında dar pencere şeridi. */
function drawSideWall(g, size, pal, S, rand) {
  const fmt = (m) => m * S
  const stripHalf = 0.55 * S // şerit yarı genişliği (dar tutulur)
  const cx = size / 2

  // hafif girinti gölgesi
  g.fillStyle = 'rgba(28,34,42,0.10)'
  g.fillRect(cx - stripHalf - 8, 0, stripHalf * 2 + 16, size)

  for (let f = 0; f < TILE_FLOORS; f++) {
    const fy0 = fmt(f * FLOOR_M) + fmt(1.15)
    const fh = fmt(FLOOR_M) - fmt(2.3)
    if (fh <= 4) continue

    // çerçeve
    g.fillStyle = pal.frame
    g.fillRect(cx - stripHalf, fy0 - 3, stripHalf * 2, fh + 6)
    // cam — yansımalı gradyan (düz siyah değil)
    const grad = g.createLinearGradient(0, fy0, 0, fy0 + fh)
    grad.addColorStop(0, pal.glassLit)
    grad.addColorStop(0.5, pal.glass)
    grad.addColorStop(1, '#2c3843')
    g.fillStyle = grad
    g.fillRect(cx - stripHalf + 2, fy0, stripHalf * 2 - 4, fh)

    // yatay kayıt
    g.fillStyle = pal.frame
    g.fillRect(cx - stripHalf + 2, fy0 + fh * 0.5, stripHalf * 2 - 4, 3)
  }

  // kat silmeleri (sağır duvarlarda ince yatay çizgi)
  g.strokeStyle = 'rgba(0,0,0,0.055)'
  g.lineWidth = 1
  for (let f = 0; f <= TILE_FLOORS; f++) {
    const y = (f / TILE_FLOORS) * size
    g.beginPath()
    g.moveTo(0, y)
    g.lineTo(size, y)
    g.stroke()
  }

  drawAcUnits(g, size, pal, S, rand, 8, true)
}

/** Klima dış üniteleri (küçük beyaz kutular + ızgara çizgileri). */
function drawAcUnits(g, size, pal, S, rand, count, keepOffStrip = false) {
  const w = Math.max(5, 0.62 * S)
  const h = Math.max(4, 0.42 * S)
  const cx = size / 2
  const stripHalf = 0.95 * S

  for (let i = 0; i < count; i++) {
    const x = rand() * (size - w)
    const y = rand() * (size - h)
    if (keepOffStrip && Math.abs(x + w / 2 - cx) < stripHalf) continue

    // gövde
    g.fillStyle = pal.ac
    g.fillRect(x, y, w, h)
    // gölge kenarı
    g.fillStyle = 'rgba(0,0,0,0.22)'
    g.fillRect(x, y + h - 2, w, 2)
    g.fillRect(x + w - 2, y, 2, h)
    // ızgara
    g.strokeStyle = 'rgba(0,0,0,0.16)'
    g.lineWidth = 1
    for (let k = 1; k < 4; k++) {
      const yy = y + (h / 4) * k
      g.beginPath()
      g.moveTo(x + 1, yy)
      g.lineTo(x + w - 1, yy)
      g.stroke()
    }
  }
}

/* ------------------------------------------------------- VİLLA CEPHE ÇİZİMİ */
/**
 * 2 katlı villa duvarı: beyaz sıva, pencereler, panjurlar, kapı.
 * Döşeme 6 m × 6 m (2 kat).
 */
export const VILLA_TILE_M = 6

function drawVillaWall(g, size, pal) {
  const S = size / VILLA_TILE_M
  const rand = rng(9182)
  const fmt = (m) => m * S

  g.fillStyle = pal.wall
  g.fillRect(0, 0, size, size)

  // sıva gürültüsü
  for (let i = 0; i < size; i++) {
    g.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)'
    g.fillRect(rand() * size, rand() * size, 2, 2)
  }

  // zemin kat silmesi (subasman)
  g.fillStyle = 'rgba(0,0,0,0.10)'
  g.fillRect(0, size - fmt(0.5), size, fmt(0.5))

  // kat hattı silmesi
  g.fillStyle = pal.band
  g.fillRect(0, size * 0.5 - 3, size, 6)

  // --- üst kat: iki pencere ---
  for (const cxM of [1.6, 4.4]) {
    const wx = fmt(cxM) - fmt(0.55)
    const wy = fmt(1.25)
    const ww = fmt(1.1)
    const wh = fmt(1.15)
    // çerçeve
    g.fillStyle = pal.frame
    g.fillRect(wx - 4, wy - 4, ww + 8, wh + 8)
    // cam
    const grad = g.createLinearGradient(0, wy, 0, wy + wh)
    grad.addColorStop(0, pal.glassLit)
    grad.addColorStop(1, '#1d242c')
    g.fillStyle = grad
    g.fillRect(wx, wy, ww, wh)
    // kayıt
    g.fillStyle = pal.frame
    g.fillRect(wx + ww / 2 - 2, wy, 4, wh)
    // panjur kanatları
    g.fillStyle = pal.shutter
    g.fillRect(wx - 10, wy, 6, wh)
    g.fillRect(wx + ww + 4, wy, 6, wh)
    // gölge
    g.fillStyle = 'rgba(0,0,0,0.16)'
    g.fillRect(wx - 4, wy + wh + 4, ww + 8, 3)
  }

  // --- alt kat: pencere + kapı ---
  const wy2 = fmt(4.0)
  const wh2 = fmt(1.3)
  // pencere
  g.fillStyle = pal.frame
  g.fillRect(fmt(1.15), wy2 - 4, fmt(1.3) + 8, wh2 + 8)
  const grad2 = g.createLinearGradient(0, wy2, 0, wy2 + wh2)
  grad2.addColorStop(0, pal.glassLit)
  grad2.addColorStop(1, '#1d242c')
  g.fillStyle = grad2
  g.fillRect(fmt(1.25), wy2, fmt(1.1), wh2)

  // kapı
  g.fillStyle = '#6f5844'
  g.fillRect(fmt(3.55), fmt(3.85), fmt(1.0), fmt(1.65))
  g.fillStyle = 'rgba(0,0,0,0.25)'
  g.fillRect(fmt(3.55), fmt(3.85), fmt(1.0), 3)

  // çatı altı gölgesi (saçak)
  const sh = g.createLinearGradient(0, 0, 0, fmt(0.6))
  sh.addColorStop(0, 'rgba(0,0,0,0.28)')
  sh.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = sh
  g.fillRect(0, 0, size, fmt(0.6))
}

/* --------------------------------------------------------- KİREMİT ÇATI */
/** Kiremit sıraları — kırmızı-bakır tonlarında. 4 m × 4 m döşeme. */
export const ROOF_TILE_M = 4

function drawRoofTiles(g, size) {
  const S = size / ROOF_TILE_M
  const rand = rng(5150)
  const fmt = (m) => m * S

  g.fillStyle = '#a8503a'
  g.fillRect(0, 0, size, size)

  const rowH = fmt(0.42)   // kiremit sırası yüksekliği
  const tileW = fmt(0.30)  // kiremit genişliği

  for (let y = 0, r = 0; y < size; y += rowH, r++) {
    // her sıra hafif koyu oluk
    g.fillStyle = r % 2 ? '#9c4834' : '#b25a42'
    g.fillRect(0, y, size, rowH * 0.86)

    // kiremit dilimleri
    const off = (r % 2) * tileW * 0.5
    for (let x = -tileW; x < size + tileW; x += tileW) {
      const px = x + off
      // yarım daire üst kenar
      const tone = 0.82 + rand() * 0.3
      const rr = Math.min(255, Math.round(168 * tone))
      const gg = Math.min(255, Math.round(78 * tone))
      const bb = Math.min(255, Math.round(56 * tone))
      g.fillStyle = `rgb(${rr},${gg},${bb})`
      g.beginPath()
      g.ellipse(px + tileW / 2, y + rowH * 0.62, tileW * 0.52, rowH * 0.55, 0, 0, Math.PI * 2)
      g.fill()
      // dikey derz
      g.fillStyle = 'rgba(60,20,12,0.22)'
      g.fillRect(px, y, 1.5, rowH * 0.86)
    }
    // sıra gölgesi
    g.fillStyle = 'rgba(50,16,10,0.34)'
    g.fillRect(0, y + rowH * 0.86, size, rowH * 0.14)
  }
}

/* ------------------------------------------------------------ DIŞA AÇILAN */
/**
 * Tüm paylaşımlı dokuları ve materyalleri üretir.
 * @param {number} maxAniso renderer.capabilities.getMaxAnisotropy()
 */
export function createFacadeMaterials(maxAniso = 4) {
  const mk = (size, pal, sideMode, needsDetail = true) => {
    const cv = makeCanvas(size)
    const g = cv.getContext('2d')
    drawFacade(g, size, pal, sideMode)
    const map = toTexture(cv, maxAniso)
    const detail = needsDetail ? deriveDetail(cv, maxAniso) : null
    return { map, detail }
  }

  // --- kule: gül kurusu ---
  const rose = mk(1024, PALETTES.rose, false)
  // --- kule: çelik mavisi ---
  const blue = mk(1024, PALETTES.blue, false)
  // --- kule yan cephe ---
  const side = mk(512, PALETTES.side, true)
  // --- villa duvarı ---
  const vcv = makeCanvas(512)
  drawVillaWall(vcv.getContext('2d'), 512, PALETTES.villa)
  const villaMap = toTexture(vcv, maxAniso)
  const villaDetail = deriveDetail(vcv, maxAniso)

  // --- kiremit çatı ---
  const rcv = makeCanvas(512)
  drawRoofTiles(rcv.getContext('2d'), 512)
  const roofMap = toTexture(rcv, maxAniso)
  const roofDetail = deriveDetail(rcv, maxAniso, 1.3)

  const std = (map, detail, opts) => {
    const m = new THREE.MeshStandardMaterial({
      map,
      roughness: 1.0,
      metalness: 0.0,
      ...opts
    })
    if (detail) {
      m.bumpMap = detail
      m.bumpScale = opts.bumpScale ?? 0.55
      m.roughnessMap = detail
    }
    return m
  }

  return {
    // kule ana cepheleri
    highriseRose: std(rose.map, rose.detail, { bumpScale: 0.7 }),
    highriseBlue: std(blue.map, blue.detail, { bumpScale: 0.7 }),
    // kule yan cepheleri (sağır duvar)
    highriseSide: std(side.map, side.detail, { bumpScale: 0.5 }),
    // villa gövdesi
    villaWall: std(villaMap, villaDetail, { bumpScale: 0.42 }),
    // kiremit çatı
    villaRoof: std(roofMap, roofDetail, { bumpScale: 0.85 }),
    // beton: parapet, makine dairesi, çatı düzlemi
    concrete: new THREE.MeshStandardMaterial({
      color: 0xd6d2c6,
      roughness: 0.94,
      metalness: 0.0
    }),
    // koyu çatı örtüsü (kule tepesi)
    roofDeck: new THREE.MeshStandardMaterial({
      color: 0x9a978d,
      roughness: 0.98,
      metalness: 0.0
    }),
    // pencere camı parlaması için (balkon nişleri)
    trim: new THREE.MeshStandardMaterial({
      color: 0xf7f4ec,
      roughness: 0.85,
      metalness: 0.0
    }),

    /* --- villa bahçesi --- */
    // bakımlı çim
    lawn: new THREE.MeshStandardMaterial({
      color: 0x5a7c3e,
      roughness: 1.0,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    }),
    // bahçe çiti (ahşap/beyaz panel)
    fence: new THREE.MeshStandardMaterial({
      color: 0xdcd6c8,
      roughness: 0.95,
      metalness: 0.0
    }),
    // çit direkleri
    fencePost: new THREE.MeshStandardMaterial({
      color: 0xc9c2b2,
      roughness: 0.95,
      metalness: 0.0
    }),
    // parsel sınırı (ince beton kaldırım)
    curb: new THREE.MeshStandardMaterial({
      color: 0xb4b0a6,
      roughness: 1.0,
      metalness: 0.0
    }),
    // havuz suyu
    poolWater: new THREE.MeshStandardMaterial({
      color: 0x3f8ba8,
      roughness: 0.18,
      metalness: 0.35
    })
  }
}
