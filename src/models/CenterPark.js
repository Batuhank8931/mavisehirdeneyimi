import * as THREE from 'three'
import { CENTER_PARK } from '../stage1Config.js'
import { box, plane } from './geometryUtils.js'

/**
 * Mavişehir 1. Etap Orta Park Modeli (src/models/CenterPark.js)
 * - Ortadaki dairesel süs havuzu + artı (+) şeklindeki ana yürüyüş yolları
 * - Yolların 4'e böldüğü alanlarda (NW, NE, SW, SE) 4 adet oyun parkı bölgesi
 *   (İleride basketbol sahası, halı saha, L-bina ve çocuk parkları olarak detaylandırılacak)
 *
 * @param {object} config CENTER_PARK nesnesi
 * @returns {{ parts: Array<{geo: THREE.BufferGeometry, mat: string}>, colliders: Array<object> }}
 */
export function createCenterPark(config = CENTER_PARK) {
  const parts = []
  const colliders = []

  const { w, d, pool } = config
  const poolR = pool?.r || 6.2
  const pathW = 3.2

  // Yardımcı: Lokal (x, y, z) konumunda kutu ekleyip isteğe bağlı collider tanımlar
  const addBox = (bx, by, bz, bw, bh, bd, matKey, withCollider = false) => {
    const g = box(bw, bh, bd, { x: 1, y: 1, z: 1 })
    g.applyMatrix4(new THREE.Matrix4().makeTranslation(bx, by, bz))
    parts.push({ geo: g, mat: matKey })

    if (withCollider) {
      colliders.push({
        minX: bx - bw / 2,
        maxX: bx + bw / 2,
        minZ: bz - bd / 2,
        maxZ: bz + bd / 2,
        height: by + bh
      })
    }
  }

  // ── 1. ANA ÇİM ZEMİN ──
  parts.push({ geo: plane(w, d, 6, 0.06), mat: 'lawn' })

  // ── 2. + ŞEKLİNDE 4'E BÖLEN ANA YÜRÜYÜŞ YOLLARI ──
  // Kuzey - Güney aksı
  addBox(0, 0.065, 0, pathW, 0.03, d, 'concrete', false)
  // Doğu - Batı aksı
  addBox(0, 0.065, 0, w, 0.03, pathW, 'concrete', false)

  // ── 3. ORTADAKİ HAVUZ VE MEYDAN ÇEVRESİ ──
  const plazaR = poolR + 2.6

  // Havuz çevresi dairesel meydan taşı
  const plazaGeo = new THREE.CylinderGeometry(plazaR, plazaR, 0.04, 36)
  plazaGeo.translate(0, 0.07, 0)
  parts.push({ geo: plazaGeo, mat: 'concrete' })

  // Havuz dış bordürü
  const rimOuter = poolR + 0.6
  const rimGeo = new THREE.CylinderGeometry(rimOuter, rimOuter, 0.36, 36)
  rimGeo.translate(0, 0.18, 0)
  parts.push({ geo: rimGeo, mat: 'curb' })

  // Havuz suyu
  const poolGeo = new THREE.CylinderGeometry(poolR, poolR, 0.40, 36)
  poolGeo.translate(0, 0.20, 0)
  parts.push({ geo: poolGeo, mat: 'poolWater' })

  // Ortadaki fıskiye kaidesi
  const fountainGeo = new THREE.CylinderGeometry(1.0, 1.3, 0.75, 20)
  fountainGeo.translate(0, 0.375, 0)
  parts.push({ geo: fountainGeo, mat: 'curb' })

  // Havuz çarpışma sınırı
  colliders.push({
    minX: -rimOuter,
    maxX: rimOuter,
    minZ: -rimOuter,
    maxZ: rimOuter,
    height: 0.45
  })

  // ── 4. 4 ADET OYUN PARKI / AKTİVİTE ALANI (QUADRANT) ──
  const marginOuter = 2.0 // Dış park kenarı çim payı
  const marginInner = pathW / 2 + 1.2 // Orta yoldan ayrılma payı
  const quadW = w / 2 - marginOuter - marginInner
  const quadD = d / 2 - marginOuter - marginInner

  const offsetX = marginInner + quadW / 2
  const offsetZ = marginInner + quadD / 2

  const quadrants = [
    { id: 'playground_NW', x: -offsetX, z: -offsetZ }, // 1. Kuzeybatı Oyun Parkı
    { id: 'playground_NE', x:  offsetX, z: -offsetZ }, // 2. Kuzeydoğu Oyun Parkı
    { id: 'playground_SW', x: -offsetX, z:  offsetZ }, // 3. Güneybatı Oyun Parkı
    { id: 'playground_SE', x:  offsetX, z:  offsetZ }  // 4. Güneydoğu Oyun Parkı
  ]

  for (const q of quadrants) {
    buildPlaygroundPlaceholder(q.x, q.z, quadW, quadD, addBox)
  }

  return { parts, colliders }
}

/**
 * Tek bir çeyrek dilim için oyun parkı zemini, bordürü ve ileride detaylandırılacak yer tutucu oyun grupları
 */
function buildPlaygroundPlaceholder(qx, qz, qw, qd, addBox) {
  // 1. Oyun alanı zemini (kauçuk/kum zemin yer tutucu)
  addBox(qx, 0.068, qz, qw, 0.025, qd, 'deck', false)

  // 2. Çevre bordürü (4 kenar)
  const bH = 0.16
  const bT = 0.24
  addBox(qx, 0.08, qz - qd / 2, qw, bH, bT, 'curb', false)
  addBox(qx, 0.08, qz + qd / 2, qw, bH, bT, 'curb', false)
  addBox(qx - qw / 2, 0.08, qz, bT, bH, qd, 'curb', false)
  addBox(qx + qw / 2, 0.08, qz, bT, bH, qd, 'curb', false)

  // 3. Oyun Kulesi + Kaydırak Yer Tutucu (Merkeze yakın)
  const tx = qx - qw * 0.16
  const tz = qz - qd * 0.14
  addBox(tx, 0.08, tz, 2.4, 2.8, 2.4, 'villaRoof', true)
  // Kaydırak eğimi yer tutucu
  addBox(tx + 1.8, 0.08, tz, 1.6, 1.3, 0.9, 'trim', true)

  // 4. Salıncak İskelesi Yer Tutucu
  const sx = qx + qw * 0.18
  const sz = qz + qd * 0.14
  addBox(sx - 1.7, 0.08, sz, 0.2, 2.3, 0.2, 'fencePost', true)
  addBox(sx + 1.7, 0.08, sz, 0.2, 2.3, 0.2, 'fencePost', true)
  addBox(sx, 2.25, sz, 3.6, 0.18, 0.18, 'villaRoof', false)

  // 5. Oturma Bankları (Kuzey ve Güney kenar içi)
  addBox(qx, 0.08, qz - qd / 2 + 0.9, 2.2, 0.5, 0.65, 'fence', true)
  addBox(qx, 0.08, qz + qd / 2 - 0.9, 2.2, 0.5, 0.65, 'fence', true)
}