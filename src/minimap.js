/**
 * minimap.js — sol alt köşede canlı dairesel mini-map (radar).
 *
 * Statik katman (zemin, parklar, ağaçlar, yollar, binalar) bir kez offscreen
 * canvas'a çizilir; her karede sadece kırpma, ızgara, koni ve oyuncu oku
 * çizilir. Harita kuzey-yukarı sabittir, oyuncu oku döner.
 *
 * Performans notu: draw() içinde yol/park yolu (path) kurulmaz, büyük dizi
 * ayrılmaz; gradyanlar tembel olarak bir kez oluşturulup önbelleğe alınır.
 */

const Colors = {
  bg: '#101720',
  groundTint: 'rgba(36,50,62,0.55)',
  // Yeşil alanlar haritanın "okunur" katmanı: yeterince parlak olmalı.
  park: '#3f6440',
  parkEdge: 'rgba(24,42,26,0.9)',
  parkDot: 'rgba(28,54,29,0.6)',
  tree: 'rgba(52,92,50,0.95)',
  bulvarCasing: 'rgba(10,16,22,0.92)',
  bulvar: '#5d666f',
  bulvarDash: 'rgba(233,238,244,0.28)',
  siteCasing: 'rgba(10,16,22,0.88)',
  site: '#4a525a',
  yaya: 'rgba(90,99,109,0.78)',
  // Binalar en üstte ama yeşili/yolu ezmesin diye düşük alfa.
  villa: 'rgba(128,138,150,0.28)',
  highrise: 'rgba(160,173,188,0.38)',
  player: '#ffb347',
  accent: 'rgba(255,179,71,1)'
}

/** Deterministik minik PRNG (mulberry32) — Math.random kullanılmaz. */
function mulberry32(seed) {
  let a = seed | 0
  return function () {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Nokta çokgenin içinde mi (ray casting). */
function pointInPoly(x, z, poly) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0]
    const zi = poly[i][1]
    const xj = poly[j][0]
    const zj = poly[j][1]
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi || 1e-9) + xi) {
      inside = !inside
    }
  }
  return inside
}

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v)

export class Minimap {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} world  buildWorld() çıktısı
   * @param {object} map    ham JSON (yollar/parklar için)
   */
  constructor(canvas, world, map) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    this.size = canvas.width
    this.r = this.size / 2

    this.world = world
    this.map = map

    // Dünya sınırları
    const b = world.bounds
    this.bx0 = b.xmin
    this.bx1 = b.xmax
    this.bz0 = b.zmin
    this.bz1 = b.zmax

    // Görüş yarıçapı (metre) — oyuncu merkezde, bu yarıçapta dünya görünür
    this.viewRadius = 125

    // piksel/metre (statik katman için tam harita ölçeği)
    this.pxPerM = 2.0

    // tembel gradyanlar (kare başına yeniden üretilmez)
    this._coneGrad = null
    this._vignetteGrad = null

    this._buildStatic()
  }

  /** Dünya (x,z) → statik katman pikseli. */
  _toStatic(x, z) {
    const w = (this.bx1 - this.bx0) * this.pxPerM
    const h = (this.bz1 - this.bz0) * this.pxPerM
    // merkez ofseti: katman tam haritayı kapsar
    const ox = (this.size - w) / 2
    const oz = (this.size - h) / 2
    return [ox + (x - this.bx0) * this.pxPerM, oz + (z - this.bz0) * this.pxPerM]
  }

  /** Statik katman: zemin → park → yollar → ağaçlar → binalar. */
  _buildStatic() {
    const pad = 8
    const w = Math.ceil((this.bx1 - this.bx0) * this.pxPerM) + pad * 2
    const h = Math.ceil((this.bz1 - this.bz0) * this.pxPerM) + pad * 2

    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const g = c.getContext('2d')

    this.staticW = w
    this.staticH = h
    this.staticOx = pad
    this.staticOz = pad

    /* --- 1) zemin / basemap tonu --- */
    g.fillStyle = Colors.bg
    g.fillRect(0, 0, w, h)

    const groundGrad = g.createLinearGradient(0, 0, 0, h)
    groundGrad.addColorStop(0, 'rgba(40,55,68,0.55)')
    groundGrad.addColorStop(1, 'rgba(18,26,34,0.45)')
    g.fillStyle = groundGrad
    g.fillRect(0, 0, w, h)

    const P = (x, z) => [
      pad + (x - this.bx0) * this.pxPerM,
      pad + (z - this.bz0) * this.pxPerM
    ]
    const polyPath = (poly) => {
      g.beginPath()
      const [sx, sz] = P(poly[0][0], poly[0][1])
      g.moveTo(sx, sz)
      for (let i = 1; i < poly.length; i++) {
        const [px, pz] = P(poly[i][0], poly[i][1])
        g.lineTo(px, pz)
      }
      g.closePath()
    }

    /* --- 2) park yeşili --- */
    const parks = (this.map && this.map.parks) || []
    let parkIndex = 0
    for (const p of parks) {
      const poly = p && p.polygon
      if (!poly || poly.length < 3) continue
      polyPath(poly)
      g.fillStyle = Colors.park
      g.fill()
      g.strokeStyle = Colors.parkEdge
      g.lineWidth = 1
      g.stroke()

      // çokgen içine dağınık küçük koyu noktalar (çalı / ağaç dokusu)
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
      const area = Math.max(0, (maxX - minX) * (maxZ - minZ))
      const count = clamp(Math.round(area / 260), 4, 42)
      const rnd = mulberry32(1337 + parkIndex * 7919)
      for (let i = 0; i < count; i++) {
        let dx = 0
        let dz = 0
        let ok = false
        for (let t = 0; t < 8 && !ok; t++) {
          const x = minX + rnd() * (maxX - minX)
          const z = minZ + rnd() * (maxZ - minZ)
          if (pointInPoly(x, z, poly)) {
            dx = x
            dz = z
            ok = true
          }
        }
        if (!ok) continue
        const [sx, sz] = P(dx, dz)
        g.beginPath()
        g.arc(sx, sz, 0.9 + rnd() * 0.9, 0, Math.PI * 2)
        g.fillStyle = Colors.parkDot
        g.fill()
      }
      parkIndex++
    }

    /* --- 2b) world.parkZones dikdörtgenleri (poligonsuz park alanları) ---
       map.parks içinde yer almayan üretilmiş yeşil alanlar (ör. Orta Parkın
       çim sahası) HER ZAMAN çizilir; böylece mini-haritada yeşil görünür. */
    if (Array.isArray(this.world.parkZones)) {
      g.fillStyle = Colors.park
      g.strokeStyle = Colors.parkEdge
      g.lineWidth = 1
      for (const z0 of this.world.parkZones) {
        if (!z0) continue
        const [sx, sz] = P(z0.x - z0.w / 2, z0.z - z0.d / 2)
        const ww = z0.w * this.pxPerM
        const hh = z0.d * this.pxPerM
        g.beginPath()
        g.rect(sx, sz, ww, hh)
        g.fill()
        g.stroke()
      }
    }

    /* --- 3) yollar: geniş → orta → ince, net ağ görünümü --- */
    const roads = (this.map && this.map.roads) || []

    // sınıfa göre grupla — önce bulvar, sonra site, en son yaya
    const layers = [
      {
        cls: 'bulvar',
        casing: Colors.bulvarCasing,
        core: Colors.bulvar,
        factor: 0.34,
        minW: 3.4,
        maxW: 12
      },
      {
        cls: 'site',
        casing: Colors.siteCasing,
        core: Colors.site,
        factor: 0.32,
        minW: 2.2,
        maxW: 7
      },
      {
        cls: 'yaya',
        casing: null,
        core: Colors.yaya,
        factor: 0.26,
        minW: 1.2,
        maxW: 3.4
      }
    ]

    g.lineCap = 'round'
    g.lineJoin = 'round'

    for (const layer of layers) {
      const list = roads.filter((r) => {
        const cls = r && r.class
        if (layer.cls === 'site') return cls !== 'bulvar' && cls !== 'yaya'
        return cls === layer.cls
      })

      // kılıf (casing): koyu alt çizgi → yollar birbirine yapışmaz
      if (layer.casing) {
        g.strokeStyle = layer.casing
        for (const r of list) {
          const line = r.centerline
          if (!line || line.length < 2) continue
          const lw = clamp((r.width || 7) * this.pxPerM * layer.factor, layer.minW, layer.maxW)
          g.lineWidth = lw + 2.2
          g.beginPath()
          const [sx, sz] = P(line[0][0], line[0][1])
          g.moveTo(sx, sz)
          for (let i = 1; i < line.length; i++) {
            const [px, pz] = P(line[i][0], line[i][1])
            g.lineTo(px, pz)
          }
          g.stroke()
        }
      }

      // gövde
      g.strokeStyle = layer.core
      for (const r of list) {
        const line = r.centerline
        if (!line || line.length < 2) continue
        const lw = clamp((r.width || 7) * this.pxPerM * layer.factor, layer.minW, layer.maxW)
        g.lineWidth = lw
        g.beginPath()
        const [sx, sz] = P(line[0][0], line[0][1])
        g.moveTo(sx, sz)
        for (let i = 1; i < line.length; i++) {
          const [px, pz] = P(line[i][0], line[i][1])
          g.lineTo(px, pz)
        }
        g.stroke()
      }

      // bulvar: kesikli orta şerit
      if (layer.cls === 'bulvar') {
        g.strokeStyle = Colors.bulvarDash
        g.setLineDash([5, 6])
        for (const r of list) {
          const line = r.centerline
          if (!line || line.length < 2) continue
          g.lineWidth = 1
          g.beginPath()
          const [sx, sz] = P(line[0][0], line[0][1])
          g.moveTo(sx, sz)
          for (let i = 1; i < line.length; i++) {
            const [px, pz] = P(line[i][0], line[i][1])
            g.lineTo(px, pz)
          }
          g.stroke()
        }
        g.setLineDash([])
      }
    }

    /* --- 3b) dünyadaki gerçek ağaçlar (varsa) --- */
    if (Array.isArray(this.world.trees) && this.world.trees.length > 0) {
      g.fillStyle = Colors.tree
      for (const t of this.world.trees) {
        if (!t) continue
        const [sx, sz] = P(t.x, t.z)
        if (sx < -4 || sz < -4 || sx > w + 4 || sz > h + 4) continue
        const rad = clamp((t.r || 2) * this.pxPerM, 0.7, 2.5)
        g.beginPath()
        g.arc(sx, sz, rad, 0, Math.PI * 2)
        g.fill()
      }
    }

    /* --- 4) binalar (en üstte, soluk ve yarı saydam) --- */
    const buildings = (this.map && this.map.buildings) || []
    for (const b of buildings) {
      const fp = b && b.footprint
      if (!fp || fp.length < 3) continue
      polyPath(fp)
      g.fillStyle = b.kind === 'highrise' ? Colors.highrise : Colors.villa
      g.fill()
    }

    this.staticCanvas = c
  }

  /**
   * @param {number} px  oyuncu x
   * @param {number} pz  oyuncu z
   * @param {number} yaw kamera yaw (radyan)
   * @param {number} speed m/s (halka üzerindeki küçük hız yayı için)
   */
  draw(px, pz, yaw, speed) {
    const ctx = this.ctx
    const S = this.size
    const R = this.r
    const zoomPxPerM = R / this.viewRadius // piksel/metre (ekranda)

    const spd = Number.isFinite(speed) ? speed : 0
    const yawA = Number.isFinite(yaw) ? yaw : 0

    ctx.save()
    ctx.clearRect(0, 0, S, S)

    // dairesel kırpma
    ctx.beginPath()
    ctx.arc(R, R, R - 2, 0, Math.PI * 2)
    ctx.clip()

    ctx.fillStyle = Colors.bg
    ctx.fillRect(0, 0, S, S)

    // statik katmanı oyuncu merkezde olacak şekilde çiz
    const scale = zoomPxPerM / this.pxPerM
    ctx.save()
    ctx.translate(R, R)
    ctx.scale(scale, scale)
    // oyuncunun statik katmandaki konumu
    const spx = this.staticOx + (px - this.bx0) * this.pxPerM
    const spz = this.staticOz + (pz - this.bz0) * this.pxPerM
    ctx.drawImage(this.staticCanvas, -spx, -spz)
    ctx.restore()

    // --- overlay ---
    // 25 m ızgara: hareket okunabilirliği için çok düşük kontrast
    const step = 25 * zoomPxPerM
    if (step > 5) {
      const n = Math.min(24, Math.ceil(R / step) + 1)
      ctx.strokeStyle = 'rgba(255,255,255,0.055)'
      ctx.lineWidth = 1
      ctx.beginPath()
      for (let k = -n; k <= n; k++) {
        const gx = R + (k * 25 - px) * zoomPxPerM
        const gz = R + (k * 25 - pz) * zoomPxPerM
        ctx.moveTo(gx, 0)
        ctx.lineTo(gx, S)
        ctx.moveTo(0, gz)
        ctx.lineTo(S, gz)
      }
      ctx.stroke()
    }

    // görüş konisi (gradyan bir kez üretilir)
    if (!this._coneGrad) {
      const cg = ctx.createRadialGradient(0, 0, 8, 0, 0, R)
      cg.addColorStop(0, 'rgba(255,179,71,0.22)')
      cg.addColorStop(1, 'rgba(255,179,71,0)')
      this._coneGrad = cg
    }
    ctx.save()
    ctx.translate(R, R)
    ctx.rotate(-yawA)
    ctx.fillStyle = this._coneGrad
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.arc(0, 0, R, -Math.PI / 2 - 0.52, -Math.PI / 2 + 0.52)
    ctx.closePath()
    ctx.fill()
    ctx.restore()

    // hız yayı: halkaya yakın, çok soluk amber — merkez temiz kalır.
    // Dururken alfa 0 olur ama çizim yine yapılır: kare başına çağrı sabit kalsın.
    const spdNorm = clamp(spd / 12, 0, 1)
    ctx.save()
    ctx.strokeStyle = Colors.accent
    ctx.globalAlpha = spdNorm > 0.02 ? 0.14 + spdNorm * 0.34 : 0
    ctx.lineWidth = 2
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.arc(R, R, R - 7, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.max(spdNorm, 0.001))
    ctx.stroke()
    ctx.restore()

    // oyuncu oku
    ctx.save()
    ctx.translate(R, R)
    ctx.rotate(-yawA)
    ctx.fillStyle = Colors.player
    ctx.strokeStyle = 'rgba(0,0,0,0.65)'
    ctx.lineWidth = 2.2
    ctx.beginPath()
    ctx.moveTo(0, -11)
    ctx.lineTo(7.5, 8)
    ctx.lineTo(0, 4)
    ctx.lineTo(-7.5, 8)
    ctx.closePath()
    ctx.stroke()
    ctx.fill()
    ctx.restore()

    // kardinal çentikler (N/E/S/W) — halkanın iç yüzünde, ince
    ctx.save()
    ctx.strokeStyle = 'rgba(255,255,255,0.34)'
    ctx.lineWidth = 1.5
    ctx.lineCap = 'round'
    ctx.beginPath()
    // N (uzun)
    ctx.moveTo(R, 3)
    ctx.lineTo(R, 9)
    // S
    ctx.moveTo(R, S - 3)
    ctx.lineTo(R, S - 8)
    // W
    ctx.moveTo(3, R)
    ctx.lineTo(8, R)
    // E
    ctx.moveTo(S - 3, R)
    ctx.lineTo(S - 8, R)
    ctx.stroke()
    ctx.restore()

    // iç gölge (vinyet, önbellekli)
    if (!this._vignetteGrad) {
      const vg = ctx.createRadialGradient(R, R, R * 0.55, R, R, R)
      vg.addColorStop(0, 'rgba(0,0,0,0)')
      vg.addColorStop(1, 'rgba(0,0,0,0.55)')
      this._vignetteGrad = vg
    }
    ctx.fillStyle = this._vignetteGrad
    ctx.fillRect(0, 0, S, S)

    ctx.restore()

    // ölçek çubuğu (50 m) — mevcut zoom'a göre doğru uzunlukta
    const barM = 50
    const barPx = barM * zoomPxPerM
    const bx = R - barPx / 2
    const by = S - 16
    ctx.save()
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'
    ctx.lineWidth = 1.5
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(bx, by)
    ctx.lineTo(bx + barPx, by)
    ctx.moveTo(bx, by - 3)
    ctx.lineTo(bx, by + 3)
    ctx.moveTo(bx + barPx, by - 3)
    ctx.lineTo(bx + barPx, by + 3)
    ctx.stroke()
    ctx.fillStyle = 'rgba(255,255,255,0.62)'
    ctx.font = '600 9px Segoe UI, sans-serif'
    ctx.textAlign = 'center'
    ctx.fillText(barM + ' m', R, by - 6)
    ctx.restore()
  }
}
