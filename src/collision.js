/**
 * collision.js — eksen ayrıştırmalı (sliding) çarpışma.
 *
 * Binalar eksen hizalı kutular (AABB) olarak tutulur. Bir kare içinde
 * hareket X ve Z eksenlerinde AYRI AYRI denenir: bir eksen çarpışırsa
 * sadece o eksen iptal edilir, diğeri uygulanır. Bu, duvar boyunca
 * "kayma" davranışını (sliding collision) doğal olarak üretir.
 */

/* ═══════════════════════════════════════════════════════════════════════════
   ÇARPIŞMA KUTUSU ÜRETİCİLERİ
   Yeni katı proplar (ağaç gövdeleri, park etmiş araçlar, çalı/çitler…)
   dünyaya eklenirken bu yardımcılar üzerinden kaydedilir. Böylece tüm
   katı nesneler tek bir AABB sözleşmesini paylaşır.
   ═══════════════════════════════════════════════════════════════════════════ */

/** Merkez + boyut'tan AABB çarpışma kutusu. */
export function makeBoxCollider(cx, cz, w, d, height, kind = null) {
  const box = {
    minX: cx - w / 2,
    maxX: cx + w / 2,
    minZ: cz - d / 2,
    maxZ: cz + d / 2,
    height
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
  return box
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

export class Collider {
  /**
   * @param {Array<{minX:number,maxX:number,minZ:number,maxZ:number,height:number}>} boxes
   */
  constructor(boxes, bounds) {
    this.boxes = boxes
    this.bounds = bounds // { xmin, xmax, zmin, zmax }
    // Basit uzamsal ızgara — 200+ kutu için lineer tarama da yeterli ama
    // ızgara ile kare başına kontrol sayısı ~10'a düşer.
    this.cell = 40
    this.grid = new Map()
    this._buildGrid()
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

  /** Daire (x,z,r) herhangi bir kutuya değiyor mu? */
  hits(x, z, r) {
    for (const b of this._nearby(x, z, r)) {
      // Daire-AABB: en yakın noktaya uzaklık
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
   * `y` noktanın yüksekliği; kutunun üstündeyse çarpışma sayılmaz.
   */
  hitsAt(x, z, r, y) {
    for (const b of this._nearby(x, z, r)) {
      if (y > b.height + 0.25) continue
      const nx = Math.max(b.minX, Math.min(x, b.maxX))
      const nz = Math.max(b.minZ, Math.min(z, b.maxZ))
      const dx = x - nx
      const dz = z - nz
      if (dx * dx + dz * dz < r * r) return true
    }
    return false
  }

  /**
   * Hareketi uygular ve çarpışma varsa eksen bazında kaydırır.
   * @returns {{x:number,z:number,hitX:boolean,hitZ:boolean}}
   */
  move(x, z, dx, dz, r) {
    let nx = x
    let nz = z
    let hitX = false
    let hitZ = false

    if (dx !== 0) {
      const tx = nx + dx
      if (!this.hits(tx, nz, r)) nx = tx
      else hitX = true
    }
    if (dz !== 0) {
      const tz = nz + dz
      if (!this.hits(nx, tz, r)) nz = tz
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
