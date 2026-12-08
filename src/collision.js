/**
 * collision.js — eksen ayrıştırmalı (sliding) çarpışma + YÜKSEKLİK ALANI.
 *
 * Binalar eksen hizalı kutular (AABB) olarak tutulur. Bir kare içinde
 * hareket X ve Z eksenlerinde AYRI AYRI denenir: bir eksen çarpışırsa
 * sadece o eksen iptal edilir, diğeri uygulanır. Bu, duvar boyunca
 * "kayma" davranışını (sliding collision) doğal olarak üretir.
 *
 * ── YÜKSEKLİK (minY / maxY) ──────────────────────────────────────────────
 * Her kutu artık dikey bir aralık taşır:
 *
 *     { minX, maxX, minZ, maxZ, minY, maxY, height, walkable? }
 *
 *   • `minY` → kutunun ALT yüzü (parapet, çatı döşemesi, sahanlık, üst kat
 *     kütlesi…). Eski kutular için varsayılan 0'dır, bu yüzden mevcut
 *     villa / park / yol / prop / trafik çarpışmaları aynı davranır.
 *   • `maxY` → kutunun ÜST yüzü. Eski `height` alanı geriye dönük uyumluluk
 *     için `maxY` ile eşit tutulur (kamera `hitsAt` bunu kullanır).
 *   • `walkable` → üst yüzünde yürünebilir (çatı döşemesi, sahanlık, basamak
 *     bloğu). Bu işaretli kutuların üst yüzü otomatik olarak zemin yüzeyi
 *     olarak kaydedilir.
 *
 * Yatay çarpışma testi (`hits`) artık ayak yüksekliğine duyarlıdır:
 *   • üst yüzü ayağın `STEP_UP` kadar üstünde kalan kutu → basılabilir, engel değil
 *   • alt yüzü baş hizasının üstünde kalan kutu → altından geçilir, engel değil
 *
 * Zemin/çatı sorgusu için `Collider.groundHeightAt(x, z, ayakY, stepUp)`
 * kullanılır; merdiven kolları eğimli yüzey (ramp) olarak tanımlanır.
 */

/* ------------------------------------------------------------------ sabitler */

/** Oyuncunun üzerinden basamakla çıkabileceği yükseklik (m). */
export const STEP_UP = 0.45

/** Oyuncu gövde yüksekliği — baş hizası (m). */
export const BODY_CLEARANCE = 1.85

/* ═══════════════════════════════════════════════════════════════════════════
   ÇARPIŞMA KUTUSU ÜRETİCİLERİ
   Yeni katı proplar (ağaç gövdeleri, park etmiş araçlar, çalı/çitler…)
   dünyaya eklenirken bu yardımcılar üzerinden kaydedilir. Böylece tüm
   katı nesneler tek bir AABB sözleşmesini paylaşır.
   ═══════════════════════════════════════════════════════════════════════════ */

/**
 * Dikey aralığı verilen katı kutu.
 * @param {number} cx merkez X
 * @param {number} cz merkez Z
 * @param {number} w X boyutu
 * @param {number} d Z boyutu
 * @param {number} bottomY alt yüz (minY)
 * @param {number} topY üst yüz (maxY)
 * @param {string|null} kind teşhis türü ('highrise', 'stair', 'roof'…)
 * @param {boolean} walkable üst yüzünde yürünebilir mi?
 */
export function makeSolidBox(
  cx,
  cz,
  w,
  d,
  bottomY,
  topY,
  kind = null,
  walkable = false
) {
  const minY = Math.min(bottomY, topY)
  const maxY = Math.max(bottomY, topY)
  const box = {
    minX: cx - w / 2,
    maxX: cx + w / 2,
    minZ: cz - d / 2,
    maxZ: cz + d / 2,
    minY,
    maxY,
    // Geriye dönük uyumluluk: eski kod `height` alanını üst yüz sanıyor.
    height: maxY
  }
  // Teşhis/doğrulama için kaynak türü (bina, ağaç, araç, çit…).
  // `Object.defineProperty` ile numaralandırılmaz → mevcut kod etkilenmez.
  if (kind) {
    Object.defineProperty(box, '__kind', {
      value: kind,
      enumerable: false,
      writable: true
    })
  }
  if (walkable) markWalkable(box)
  return box
}

/** Merkez + boyut'tan, zeminden başlayan AABB (eski imza; korunur). */
export function makeBoxCollider(cx, cz, w, d, height, kind = null) {
  return makeSolidBox(cx, cz, w, d, 0, height, kind, false)
}

/** Dairesel tabanlı prop (ağaç gövdesi) → kareye yakın AABB. */
export function makeCircleCollider(cx, cz, radius, height, kind = null) {
  const s = radius * 1.7
  return makeBoxCollider(cx, cz, s, s, height, kind)
}

/**
 * Listeye kutu ekler ve eklenen kutuyu döndürür.
 * `margin` kutusunu büyütmek için kullanılır (oyuncu yarıçapı payı).
 */
export function pushBoxCollider(list, cx, cz, w, d, height, margin = 0) {
  const box = makeBoxCollider(cx, cz, w + margin * 2, d + margin * 2, height + margin)
  list.push(box)
  return box
}

/**
 * Kutunun üst yüzünü "yürünebilir zemin" olarak işaretler.
 * `walkable` numaralandırılmaz → mevcut kod/DTO'lar etkilenmez.
 */
export function markWalkable(box) {
  Object.defineProperty(box, 'walkable', {
    value: true,
    enumerable: false,
    writable: true
  })
  return box
}

/** Kutu yürünebilir mi? (minY/maxY'li yeni kutular için de güvenli) */
export function isWalkable(box) {
  return box.walkable === true
}

/** Yeni kutu, verilen mevcut kutulardan biriyle çakışıyor mu? */
export function overlapsExisting(box, boxes, margin = 0) {
  for (const b of boxes) {
    if (
      box.minX - margin < b.maxX &&
      box.maxX + margin > b.minX &&
      box.minZ - margin < b.maxZ &&
      box.maxZ + margin > b.minZ
    ) {
      return true
    }
  }
  return false
}

/* ═══════════════════════════════════════════════════════════════════════════
   ZEMİN / ÇATI YÜZEYLERİ (walkable surfaces)
   Düz yüzeyler (sahanlık, çatı döşemesi, teras) ve eğimli yüzeyler
   (merdiven kolları) aynı sözleşmeyi paylaşır:

     { minX, maxX, minZ, maxZ, y, y2, axis, kind }

   `y`   → yüzeyin `axis` boyunca ALT ucundaki yükseklik (min taraf).
   `y2`  → `axis` boyunca ÜST uçtaki yükseklik. `y2 === y` ise düz yüzey.
   `axis`→ eğimin aktığı eksen: 'x' | 'z'.
   ═══════════════════════════════════════════════════════════════════════════ */

/** Düz yürünebilir yüzey (sahanlık / çatı döşemesi / teras). */
export function makeSurface(cx, cz, w, d, y, kind = null, axis = 'z') {
  return makeRampSurface(cx, cz, w, d, y, y, axis, kind)
}

/**
 * Eğimli yürünebilir yüzey (merdiven kolu).
 * `yStart`, `yEnd` → verilen eksenin min tarafından max tarafına doğru.
 */
export function makeRampSurface(
  cx,
  cz,
  w,
  d,
  yStart,
  yEnd,
  axis = 'z',
  kind = null
) {
  const surface = {
    minX: cx - w / 2,
    maxX: cx + w / 2,
    minZ: cz - d / 2,
    maxZ: cz + d / 2,
    y: yStart,
    y2: yEnd,
    axis: axis === 'x' ? 'x' : 'z'
  }
  if (kind) {
    Object.defineProperty(surface, '__kind', {
      value: kind,
      enumerable: false,
      writable: true
    })
  }
  return surface
}

/** Listeye düz yüzey ekler ve döndürür. */
export function pushSurface(list, cx, cz, w, d, y, kind = null) {
  const s = makeSurface(cx, cz, w, d, y, kind)
  list.push(s)
  return s
}

/** Listeye eğimli yüzey ekler ve döndürür. */
export function pushRamp(list, cx, cz, w, d, yStart, yEnd, axis = 'z', kind = null) {
  const s = makeRampSurface(cx, cz, w, d, yStart, yEnd, axis, kind)
  list.push(s)
  return s
}

/**
 * Yüzeyin (x, z) noktasındaki üst kotu. Nokta yüzeyin dışındaysa -Infinity.
 * Düz yüzeyde `y`, eğimde eksen boyunca doğrusal ara değer döner.
 */
export function surfaceTopAt(surface, x, z) {
  if (
    x < surface.minX ||
    x > surface.maxX ||
    z < surface.minZ ||
    z > surface.maxZ
  ) {
    return -Infinity
  }
  const y2 = surface.y2 === undefined ? surface.y : surface.y2
  if (y2 === surface.y) return surface.y

  const span =
    surface.axis === 'x'
      ? surface.maxX - surface.minX
      : surface.maxZ - surface.minZ
  if (span <= 1e-6) return surface.y

  const t =
    surface.axis === 'x'
      ? (x - surface.minX) / span
      : (z - surface.minZ) / span

  return surface.y + (y2 - surface.y) * Math.min(1, Math.max(0, t))
}

/* ═══════════════════════════════════════════════════════════════════════════
   COLLIDER — yatay çarpışma + zemin yüksekliği
   ═══════════════════════════════════════════════════════════════════════════ */

export class Collider {
  /**
   * @param {Array<{minX:number,maxX:number,minZ:number,maxZ:number,minY?:number,maxY?:number,height:number,walkable?:boolean}>} boxes
   * @param {{xmin:number,xmax:number,zmin:number,zmax:number}} bounds
   * @param {Array<object>|null} surfaces eğimli/düz yürünebilir yüzeyler.
   *        Verilmezse `boxes.surfaces` (world.js tarafından diziye eklenen
   *        özellik) okunur; böylece `new Collider(colliders, bounds)` çağrısı
   *        değişmeden zemin verisini de alır.
   */
  constructor(boxes, bounds, surfaces = null) {
    this.boxes = boxes
    this.bounds = bounds // { xmin, xmax, zmin, zmax }

    // Yürünebilir yüzeyler: (a) açıkça verilenler, (b) walkable kutuların üstü.
    this.surfaces = surfaces || (boxes && boxes.surfaces) || []
    this.walkSurfaces = []

    // Basit uzamsal ızgara — 200+ kutu için lineer tarama da yeterli ama
    // ızgara ile kare başına kontrol sayısı ~10'a düşer.
    this.cell = 40
    this.grid = new Map()
    this.walkGrid = new Map()
    this._buildGrid()
    this._buildWalkGrid()
  }

  _key(cx, cz) {
    return cx + ',' + cz
  }

  _buildGrid() {
    for (const b of this.boxes) {
      const cx0 = Math.floor(b.minX / this.cell)
      const cx1 = Math.floor(b.maxX / this.cell)
      const cz0 = Math.floor(b.minZ / this.cell)
      const cz1 = Math.floor(b.maxZ / this.cell)
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let cz = cz0; cz <= cz1; cz++) {
          const k = this._key(cx, cz)
          let arr = this.grid.get(k)
          if (!arr) {
            arr = []
            this.grid.set(k, arr)
          }
          arr.push(b)
        }
      }
    }
  }

  /**
   * Yürünebilir yüzey ızgarası.
   * Düz yüzeyler walkable kutuların üst yüzünden, eğimli yüzeyler
   * `surfaces` listesinden gelir.
   */
  _buildWalkGrid() {
    const add = (s) => {
      this.walkSurfaces.push(s)
      const cx0 = Math.floor(s.minX / this.cell)
      const cx1 = Math.floor(s.maxX / this.cell)
      const cz0 = Math.floor(s.minZ / this.cell)
      const cz1 = Math.floor(s.maxZ / this.cell)
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let cz = cz0; cz <= cz1; cz++) {
          const k = this._key(cx, cz)
          let arr = this.walkGrid.get(k)
          if (!arr) {
            arr = []
            this.walkGrid.set(k, arr)
          }
          arr.push(s)
        }
      }
    }

    for (const b of this.boxes) {
      if (!isWalkable(b)) continue
      const top = b.maxY === undefined ? b.height : b.maxY
      add({
        minX: b.minX,
        maxX: b.maxX,
        minZ: b.minZ,
        maxZ: b.maxZ,
        y: top,
        y2: top,
        axis: 'z'
      })
    }

    for (const s of this.surfaces) {
      if (!s) continue
      const y = Number.isFinite(s.y) ? s.y : 0
      add({
        minX: s.minX,
        maxX: s.maxX,
        minZ: s.minZ,
        maxZ: s.maxZ,
        y,
        y2: Number.isFinite(s.y2) ? s.y2 : y,
        axis: s.axis === 'x' ? 'x' : 'z',
        __kind: s.__kind
      })
    }
  }

  _nearby(x, z, r) {
    const cx0 = Math.floor((x - r) / this.cell)
    const cx1 = Math.floor((x + r) / this.cell)
    const cz0 = Math.floor((z - r) / this.cell)
    const cz1 = Math.floor((z + r) / this.cell)
    const out = new Set()
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const arr = this.grid.get(this._key(cx, cz))
        if (arr) for (const b of arr) out.add(b)
      }
    }
    return out
  }

  _nearbyWalk(x, z, r = 0.6) {
    const cx0 = Math.floor((x - r) / this.cell)
    const cx1 = Math.floor((x + r) / this.cell)
    const cz0 = Math.floor((z - r) / this.cell)
    const cz1 = Math.floor((z + r) / this.cell)
    const out = new Set()
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const arr = this.walkGrid.get(this._key(cx, cz))
        if (arr) for (const s of arr) out.add(s)
      }
    }
    return out
  }

  /* ------------------------------------------------------------- sorgular */

  /**
   * Daire (x,z,r) herhangi bir kutuya değiyor mu? (yükseklik dikkate alınmaz)
   * Geriye dönük uyumluluk için korunur.
   */
  hits(x, z, r) {
    for (const b of this._nearby(x, z, r)) {
      const nx = Math.max(b.minX, Math.min(x, b.maxX))
      const nz = Math.max(b.minZ, Math.min(z, b.maxZ))
      const dx = x - nx
      const dz = z - nz
      if (dx * dx + dz * dz < r * r) return true
    }
    return false
  }

  /**
   * Yükseklik duyarlı yatay çarpışma — oyuncu hareketi.
   *
   * Ayak kotu `y` olan bir daire, dikey aralığı [y + STEP_UP, y + BODY] ile
   * kesişen kutulara çarpar. Yani:
   *   • ayak altında kalan (basılabilir) basamak/sahanlık/çatı → engel değil,
   *   • baş hizasının üstünde kalan (altından geçilen) kütle → engel değil,
   *   • arada kalan her şey (duvar, parapet, makine dairesi) → engel.
   *
   * `y` verilmezse 0 kabul edilir: eski `hits(x, z, r)` çağrıları aynı sonucu
   * verir, sadece zeminden yüksek kutular (parapet, çatı döşemesi) artık
   * zemin seviyesindeki oyuncuyu engellemez.
   */
  hits(x, z, r, y = 0, stepUp = STEP_UP) {
    const feet = Number.isFinite(y) ? y : 0
    const low = feet + stepUp
    const high = feet + BODY_CLEARANCE

    for (const b of this._nearby(x, z, r)) {
      const base = b.minY === undefined ? 0 : b.minY
      const top = b.maxY === undefined ? b.height : b.maxY

      if (top <= low) continue // basılabilir / ayak altında
      if (base >= high) continue // baş üstünde → altından geçilir

      const nx = Math.max(b.minX, Math.min(x, b.maxX))
      const nz = Math.max(b.minZ, Math.min(z, b.maxZ))
      const dx = x - nx
      const dz = z - nz
      if (dx * dx + dz * dz < r * r) return true
    }
    return false
  }

  /**
   * Yükseklik duyarlı test — kamera için.
   * `y` noktanın yüksekliği; kutunun üstündeyse ya da altındaysa çarpışma
   * sayılmaz.
   */
  hitsAt(x, z, r, y) {
    const py = Number.isFinite(y) ? y : 0
    for (const b of this._nearby(x, z, r)) {
      const base = b.minY === undefined ? 0 : b.minY
      const top = b.maxY === undefined ? b.height : b.maxY
      if (py > top + 0.25) continue
      if (base > py + 0.25) continue
      const nx = Math.max(b.minX, Math.min(x, b.maxX))
      const nz = Math.max(b.minZ, Math.min(z, b.maxZ))
      const dx = x - nx
      const dz = z - nz
      if (dx * dx + dz * dz < r * r) return true
    }
    return false
  }

  /**
   * ZEMİN YÜKSEKLİĞİ — (x, z) noktasında, ayak kotunun `stepUp` kadar
   * üstüne kadar olan en yüksek yürünebilir yüzeyin kotu.
   *
   * Sırayla: merdiven basamağı/kolu → sahanlık → çatı döşemesi/teras →
   * arazi (0). Hiçbir yüzey yoksa 0 (dünya zemini) döner.
   *
   * Kullanım: `ground = collider.groundHeightAt(px, pz, player.pos.y)`.
   *
   * @param {number} x
   * @param {number} z
   * @param {number} feetY mevcut ayak kotu (varsayılan 0 = arazi)
   * @param {number} stepUp basamak toleransı (m)
   * @param {number} probeY noktasal yerde sorgu yarıçapı (m)
   * @returns {number} zemin kotu (en az 0)
   */
  groundHeightAt(x, z, feetY = 0, stepUp = STEP_UP) {
    const feet = Number.isFinite(feetY) ? feetY : 0
    const limit = feet + stepUp
    let best = 0

    for (const s of this._nearbyWalk(x, z)) {
      const top = surfaceTopAt(s, x, z)
      if (top === -Infinity) continue
      if (top <= limit && top > best) best = top
    }

    return best
  }

  /**
   * (x, z) altında/üstünde kalan tüm yürünebilir yüzeylerin kotları —
   * teşhis ve "merdiven üstünde miyim?" kontrolleri için.
   */
  groundLayersAt(x, z) {
    const out = []
    for (const s of this._nearbyWalk(x, z)) {
      const top = surfaceTopAt(s, x, z)
      if (top !== -Infinity) out.push(top)
    }
    out.sort((a, b) => a - b)
    return out
  }

  /** Ayak kotunun üstünde, en yakın engel (tavan) kotu — yoksa Infinity. */
  ceilingAt(x, z, feetY = 0, r = 0.34) {
    const feet = Number.isFinite(feetY) ? feetY : 0
    let best = Infinity
    for (const b of this._nearby(x, z, r)) {
      const base = b.minY === undefined ? 0 : b.minY
      if (base <= feet + STEP_UP) continue
      const nx = Math.max(b.minX, Math.min(x, b.maxX))
      const nz = Math.max(b.minZ, Math.min(z, b.maxZ))
      const dx = x - nx
      const dz = z - nz
      if (dx * dx + dz * dz >= r * r) continue
      if (base < best) best = base
    }
    return best
  }

  /**
   * Hareketi uygular ve çarpışma varsa eksen bazında kaydırır.
   * @param {number} y ayak kotu (verilmezse 0 → zemin seviyesi)
   * @returns {{x:number,z:number,hitX:boolean,hitZ:boolean}}
   */
  move(x, z, dx, dz, r, y = 0) {
    let nx = x
    let nz = z
    let hitX = false
    let hitZ = false

    if (dx !== 0) {
      const tx = nx + dx
      if (!this.hits(tx, nz, r, y)) nx = tx
      else hitX = true
    }
    if (dz !== 0) {
      const tz = nz + dz
      if (!this.hits(nx, tz, r, y)) nz = tz
      else hitZ = true
    }

    // Dünya sınırları
    if (this.bounds) {
      const m = r + 1
      nx = Math.min(this.bounds.xmax - m, Math.max(this.bounds.xmin + m, nx))
      nz = Math.min(this.bounds.zmax - m, Math.max(this.bounds.zmin + m, nz))
    }

    return { x: nx, z: nz, hitX, hitZ }
  }
}
