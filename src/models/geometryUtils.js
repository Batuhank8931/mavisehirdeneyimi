/**
 * models/geometryUtils.js — 3B model modüllerinin paylaştığı geometri araçları.
 *
 * Tüm modeller `y = 0` zeminine basacak biçimde üretilir.
 */

import * as THREE from 'three'

/* ------------------------------------------------------------------ UV ölçek */
/**
 * BoxGeometry yüzlerini dünya ölçeğinde doku tekrarıyla yeniden UV'ler.
 * Yüz sırası: +X, -X, +Y, -Y, +Z, -Z (her biri 4 vertex).
 *
 * @param {THREE.BufferGeometry} geo
 * @param {number} w genişlik (X)
 * @param {number} h yükseklik (Y)
 * @param {number} d derinlik (Z)
 * @param {{x:number,y:number,z:number}} tile döşeme boyu (metre)
 * @param {boolean} singleX true → yatayda doku tekrar etmez (yan cepheler)
 */
export function boxUV(geo, w, h, d, tile, offsetX = 0, offsetY = 0, singleX = false) {
  const uv = geo.attributes.uv
  const set = (i0, su, sv, ou = 0, ov = 0) => {
    const corners = [
      [ou, sv + ov],
      [su + ou, sv + ov],
      [ou, ov],
      [su + ou, ov]
    ]
    for (let k = 0; k < 4; k++) {
      uv.setXY(i0 + k, corners[k][0], corners[k][1])
    }
  }
  const sx = singleX ? 1 : w / tile.x
  const sy = h / tile.y
  const sz = singleX ? 1 : d / tile.z

  set(0, sz, sy, offsetX, offsetY)   // +X
  set(4, sz, sy, offsetX, offsetY)   // -X
  set(8, sx, sz, 0, 0)               // +Y
  set(12, sx, sz, 0, 0)              // -Y
  set(16, sx, sy, offsetX, offsetY)  // +Z
  set(20, sx, sy, offsetX, offsetY)  // -Z

  uv.needsUpdate = true
}

/** Tabanı yerel y=0'da olan kutu. */
export function box(w, h, d, tile, uvOffset = [0, 0], singleX = false) {
  const g = new THREE.BoxGeometry(w, h, d)
  g.translate(0, h / 2, 0)
  boxUV(g, w, h, d, tile, uvOffset[0], uvOffset[1], singleX)
  return g
}

/** Yatay düzlem (y=0), UV metre cinsinden. */
export function plane(w, d, tile, y = 0) {
  const g = new THREE.PlaneGeometry(w, d)
  g.rotateX(-Math.PI / 2)
  g.translate(0, y, 0)
  const uv = g.attributes.uv
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) * (w / tile), uv.getY(i) * (d / tile))
  }
  uv.needsUpdate = true
  return g
}

/* --------------------------------------------------------------------- çatı */
/** Kırma/beşik çatı: iki eğik düzlem (mahya X ekseninde). */
export function gableRoof(w, d, rise, tile, overhang = 0.35) {
  const W = w + overhang * 2
  const D = d + overhang * 2
  const hw = W / 2
  const hd = D / 2
  const verts = []
  const uvs = []
  const idx = []

  const slope = Math.hypot(hd, rise)
  const su = W / tile
  const sv = slope / tile

  const addQuad = (a, b, c, dd) => {
    const base = verts.length / 3
    verts.push(...a, ...b, ...c, ...dd)
    uvs.push(0, sv, su, sv, su, 0, 0, 0)
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3)
  }

  addQuad([-hw, 0, hd], [hw, 0, hd], [hw, rise, 0], [-hw, rise, 0])
  addQuad([hw, 0, -hd], [-hw, 0, -hd], [-hw, rise, 0], [hw, rise, 0])

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.setIndex(idx)
  geo.computeVertexNormals()
  return geo
}

/** Çatı alın üçgeni (sıva dokusu). */
export function gableEnd(w, rise, tile) {
  const hw = w / 2
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position',
    new THREE.Float32BufferAttribute([-hw, 0, 0, hw, 0, 0, 0, rise, 0], 3))
  geo.setAttribute('uv',
    new THREE.Float32BufferAttribute([0, 0, w / tile, 0, w / tile / 2, rise / tile], 2))
  geo.setIndex([0, 1, 2])
  geo.computeVertexNormals()
  return geo
}

/* ------------------------------------------------------- yoğunlaştırma yardımı */
/**
 * Geometri listesini malzeme anahtarına göre gruplar.
 * @param {{geo:THREE.BufferGeometry, mat:string}[]} parts
 * @param {THREE.Matrix4} worldMatrix
 * @returns {Map<string, THREE.BufferGeometry[]>}
 */
export function groupByMaterial(parts, worldMatrix) {
  const byMat = new Map()
  for (const { geo, mat } of parts) {
    const g = geo.clone()
    if (worldMatrix) g.applyMatrix4(worldMatrix)

    if (!g.attributes.uv) {
      const n = g.attributes.position.count
      g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2))
    }
    // Birleştirme için ortak öznitelik seti şart
    for (const name of Object.keys(g.attributes)) {
      if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name)
    }
    g.morphAttributes = {}

    let arr = byMat.get(mat)
    if (!arr) {
      arr = []
      byMat.set(mat, arr)
    }
    arr.push(g)
  }
  return byMat
}

/** Deterministik 0..1 hash (desen varyasyonu için). */
export function hash01(str) {
  let h = 2166136261
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return ((h >>> 0) % 10000) / 10000
}
