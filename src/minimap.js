/**
 * minimap.js — sol alt köşede canlı dairesel mini-map.
 *
 * Statik katman (yollar, parklar, binalar) bir kez offscreen canvas'a
 * çizilir; her karede sadece döndürme/ötelenme + oyuncu oku çizilir.
 * Harita kuzey-yukarı sabittir, oyuncu oku döner.
 */

const COLORS = {
  bg: '#0e141a',
  park: '#2f4a2c',
  roadBulvar: '#4a5058',
  roadSite: '#3d434a',
  roadYaya: '#5a5f66',
  building: '#767d86',
  buildingHi: '#9aa4b0',
  player: '#ffb347',
  ring: 'rgba(255,255,255,0.22)'
}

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

    g.fillStyle = COLORS.bg
    g.fillRect(0, 0, w, h)

    const P = (x, z) => [
      pad + (x - this.bx0) * this.pxPerM,
      pad + (z - this.bz0) * this.pxPerM
    ]

    // --- parklar / çim ---
    g.fillStyle = COLORS.park
    for (const p of this.map.parks || []) {
      const poly = p.polygon
      if (!poly || poly.length < 3) continue
      g.beginPath()
      const [sx, sz] = P(poly[0][0], poly[0][1])
      g.moveTo(sx, sz)
      for (let i = 1; i < poly.length; i++) {
        const [px, pz] = P(poly[i][0], poly[i][1])
        g.lineTo(px, pz)
      }
      g.closePath()
      g.fill()
    }

    // --- yollar ---
    for (const r of this.map.roads || []) {
      const line = r.centerline
      if (!line || line.length < 2) continue
      g.strokeStyle =
        r.class === 'bulvar'
          ? COLORS.roadBulvar
          : r.class === 'yaya'
            ? COLORS.roadYaya
            : COLORS.roadSite
      g.lineWidth = Math.max(1.2, (r.width || 7) * this.pxPerM * 0.42)
      g.lineCap = 'round'
      g.lineJoin = 'round'
      g.beginPath()
      const [sx, sz] = P(line[0][0], line[0][1])
      g.moveTo(sx, sz)
      for (let i = 1; i < line.length; i++) {
        const [px, pz] = P(line[i][0], line[i][1])
        g.lineTo(px, pz)
      }
      g.stroke()
    }

    // --- binalar ---
    for (const b of this.map.buildings || []) {
      const fp = b.footprint
      if (!fp || fp.length < 3) continue
      g.fillStyle = b.kind === 'highrise' ? COLORS.buildingHi : COLORS.building
      g.beginPath()
      const [sx, sz] = P(fp[0][0], fp[0][1])
      g.moveTo(sx, sz)
      for (let i = 1; i < fp.length; i++) {
        const [px, pz] = P(fp[i][0], fp[i][1])
        g.lineTo(px, pz)
      }
      g.closePath()
      g.fill()
    }

    this.staticCanvas = c
  }

  /**
   * @param {number} px  oyuncu x
   * @param {number} pz  oyuncu z
   * @param {number} yaw kamera yaw (radyan)
   * @param {number} speed m/s (hız göstergesi için)
   */
  draw(px, pz, yaw, speed) {
    const ctx = this.ctx
    const S = this.size
    const R = this.r
    const zoomPxPerM = R / this.viewRadius // piksel/metre (ekranda)

    ctx.save()
    ctx.clearRect(0, 0, S, S)

    // dairesel kırpma
    ctx.beginPath()
    ctx.arc(R, R, R - 2, 0, Math.PI * 2)
    ctx.clip()

    ctx.fillStyle = COLORS.bg
    ctx.fillRect(0, 0, S, S)

    // statik katmanı oyuncu merkezde olacak şekilde çiz
    const scale = zoomPxPerM / this.pxPerM
    ctx.translate(R, R)
    ctx.scale(scale, scale)
    // oyuncunun statik katmandaki konumu
    const spx = this.staticOx + (px - this.bx0) * this.pxPerM
    const spz = this.staticOz + (pz - this.bz0) * this.pxPerM
    ctx.drawImage(this.staticCanvas, -spx, -spz)
    ctx.restore()

    // --- overlay ---
    ctx.save()
    ctx.beginPath()
    ctx.arc(R, R, R - 2, 0, Math.PI * 2)
    ctx.clip()

    // görüş konisi
    ctx.save()
    ctx.translate(R, R)
    ctx.rotate(-yaw)
    const coneGrad = ctx.createRadialGradient(0, 0, 8, 0, 0, R)
    coneGrad.addColorStop(0, 'rgba(255,179,71,0.22)')
    coneGrad.addColorStop(1, 'rgba(255,179,71,0)')
    ctx.fillStyle = coneGrad
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.arc(0, 0, R, -Math.PI / 2 - 0.52, -Math.PI / 2 + 0.52)
    ctx.closePath()
    ctx.fill()
    ctx.restore()

    // oyuncu oku
    ctx.save()
    ctx.translate(R, R)
    ctx.rotate(-yaw)
    ctx.fillStyle = COLORS.player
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

    // iç gölge (vinyet)
    const vg = ctx.createRadialGradient(R, R, R * 0.55, R, R, R)
    vg.addColorStop(0, 'rgba(0,0,0,0)')
    vg.addColorStop(1, 'rgba(0,0,0,0.55)')
    ctx.fillStyle = vg
    ctx.fillRect(0, 0, S, S)

    ctx.restore()

    // ölçek çubuğu (50 m)
    const barM = 50
    const barPx = barM * zoomPxPerM
    const bx = R - barPx / 2
    const by = S - 16
    ctx.save()
    ctx.strokeStyle = 'rgba(255,255,255,0.5)'
    ctx.lineWidth = 1.5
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
    ctx.fillText(barM + ' m', R, by - 5)
    ctx.restore()
  }
}
