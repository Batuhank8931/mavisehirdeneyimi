/**
 * traffic.js — Mavişehir 1. Etap ana arteri üzerinde ortam trafiği.
 *
 * • Araçlar `src/models/CarModel.js` ile prosedürel üretilir (sedan/hatchback/suv).
 * • Güzergâh, `world.js` içinde site yolları üretilirken kaydedilen ANA ÇEVRE
 *   HALKA'sıdır (kapalı çoklu çizgi). Araçlar şerit ofsetiyle sağdan akar.
 * • Çizim maliyeti: stil × parça başına TEK `InstancedMesh` → ~24 draw call.
 * • Oyuncu güvenliği: araç, önünde duran oyuncuya yaklaştıkça yavaşlar ve
 *   durur; asla oyuncunun üstünden geçmez, onu sıkıştırmaz.
 */

import * as THREE from 'three'
import { createCarModel, CAR_COLORS, CAR_STYLES } from './models/CarModel.js'

/* ────────────────────────────────────────────────────── paylaşımlı materyaller */
let MATS = null

/**
 * Oyuncu güvenliği mesafeleri (metre).
 * STOP: bu mesafenin altında araç ANINDA durur.
 * SLOW: bu mesafeden itibaren kademeli fren başlar.
 * MIN : araç asla oyuncuya bu mesafeden fazla yaklaşmaz.
 */
const PLAYER_STOP_DIST = 7.0
const PLAYER_SLOW_DIST = 18.0
const PLAYER_MIN_DIST = 5.0

/** Araç parçaları için tek seferlik materyal seti (tüm araçlar paylaşır). */
function carMaterials() {
  if (MATS) return MATS
  MATS = {
    // boya: örnek başına renk (instanceColor) — taban rengi beyaz bırakılır
    paint: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      metalness: 0.72,
      roughness: 0.34
    }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x17212b,
      metalness: 0.55,
      roughness: 0.12
    }),
    tire: new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.95 }),
    rim: new THREE.MeshStandardMaterial({
      color: 0xb9bec5,
      metalness: 0.85,
      roughness: 0.32
    }),
    trim: new THREE.MeshStandardMaterial({ color: 0x24272b, roughness: 0.7, metalness: 0.25 }),
    headLight: new THREE.MeshStandardMaterial({
      color: 0xfff2cf,
      emissive: 0xffe6b0,
      emissiveIntensity: 0.55,
      roughness: 0.35
    }),
    tailLight: new THREE.MeshStandardMaterial({
      color: 0xd6323a,
      emissive: 0x8e1118,
      emissiveIntensity: 0.5,
      roughness: 0.4
    }),
    plate: new THREE.MeshStandardMaterial({ color: 0xf2f3f0, roughness: 0.75 })
  }
  return MATS
}

/* ────────────────────────────────────────────────────────────── yardımcılar */

/** Deterministik PRNG. */
function rng(seed) {
  let s = (seed >>> 0) || 1
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

/**
 * Kapalı çoklu çizgiyi örneklemeye hazırlar: kümülatif uzunluklar.
 * @param {Array<[number,number]>} points
 */
function preparePath(points) {
  const pts = points.map((p) => [p[0], p[1]])
  const segs = []
  let total = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (len < 1e-4) continue
    segs.push({ a, b, len, start: total })
    total += len
  }
  return { segs, total }
}

/**
 * Yol üzerinde `s` mesafesindeki konum + teğet yönü.
 * @returns {{x:number, z:number, dx:number, dz:number, segIndex:number, segRemain:number}}
 */
function samplePath(path, s) {
  const total = path.total
  let u = s % total
  if (u < 0) u += total
  const segs = path.segs
  // İkili arama yerine lineer tarama: segment sayısı ~8, kare başına maliyeti yok.
  let seg = segs[segs.length - 1]
  for (let i = 0; i < segs.length; i++) {
    if (u < segs[i].start + segs[i].len) {
      seg = segs[i]
      break
    }
  }
  const t = (u - seg.start) / seg.len
  const x = seg.a[0] + (seg.b[0] - seg.a[0]) * t
  const z = seg.a[1] + (seg.b[1] - seg.a[1]) * t
  const dx = (seg.b[0] - seg.a[0]) / seg.len
  const dz = (seg.b[1] - seg.a[1]) / seg.len
  return {
    x,
    z,
    dx,
    dz,
    segIndex: segs.indexOf(seg),
    segRemain: seg.len * (1 - t)
  }
}

/** Kapalı çoklu çizgiyi sağa doğru `offset` metre kaydırır (sağdan trafik). */
function offsetPath(points, offset) {
  const n = points.length
  const out = []
  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n]
    const next = points[(i + 1) % n]
    let dx = next[0] - prev[0]
    let dz = next[1] - prev[1]
    const l = Math.hypot(dx, dz) || 1
    dx /= l
    dz /= l
    // Teğet (dx,dz) → sağ normal (-dz, dx)  [XZ düzleminde, +Y yukarı]
    out.push([points[i][0] - dz * offset, points[i][1] + dx * offset])
  }
  return out
}

/** Açı farkını -PI..PI aralığına indirger. */
function wrapPi(a) {
  while (a > Math.PI) a -= Math.PI * 2
  while (a < -Math.PI) a += Math.PI * 2
  return a
}

/* ═══════════════════════════════════════════════════════════════════════════
   ANA FABRİKA
   ═══════════════════════════════════════════════════════════════════════════ */

/**
 * @param {object} opts
 * @param {Array<[number,number]>} opts.route  kapalı güzergâh (merkez çizgisi)
 * @param {number} [opts.count]                araç sayısı
 * @param {number} [opts.laneOffset]           şerit ofseti (m)
 * @param {number} [opts.seed]
 * @param {number} [opts.speed]                hedef hız (m/s)
 * @returns {{group:THREE.Group, cars:Array<object>, update:Function, stats:object}}
 */
export function createTraffic({
  route,
  count = 9,
  laneOffset = 2.1,
  seed = 21,
  speed = 8.5
} = {}) {
  const group = new THREE.Group()
  group.name = 'traffic'

  if (!route || route.length < 3) {
    return {
      group,
      cars: [],
      update: () => {},
      stats: { cars: 0, routeLength: 0 }
    }
  }

  const lanePath = preparePath(offsetPath(route, laneOffset))
  const mats = carMaterials()
  const rand = rng(seed)

  /* ---- stiller için tek seferlik geometri + InstancedMesh havuzu ---- */
  const styles = CAR_STYLES
  const built = new Map() // style → { parts: [{key,geo}], size, wheelRadius }
  for (const st of styles) {
    built.set(st, createCarModel({ style: st, seed: 3 }))
  }

  /* ---- araç tanımları ---- */
  const cars = []
  const slotsByStyle = new Map(styles.map((s) => [s, []]))

  const totalLen = lanePath.total
  for (let i = 0; i < count; i++) {
    const style = styles[Math.floor(rand() * styles.length)]
    const color = CAR_COLORS[Math.floor(rand() * CAR_COLORS.length)]
    const carObj = {
      style,
      colorHex: color.hex,
      s: (totalLen / count) * i + rand() * 14,
      // kişisel hız çarpanı → trafik akışı tekdüze olmasın
      speedScale: 0.78 + rand() * 0.42,
      speed: 0,
      heading: 0,
      x: 0,
      z: 0,
      slot: i,
      instanceIndex: 0 // stil içindeki InstancedMesh indisi
    }
    cars.push(carObj)
    slotsByStyle.get(style).push(carObj)
  }

  // Her aracın kendi stili içindeki örnek indisi (instanced mesh sayacı)
  for (const list of slotsByStyle.values()) {
    for (let i = 0; i < list.length; i++) list[i].instanceIndex = i
  }

  /* ---- stil başına parça InstancedMesh'leri ---- */
  const tmpM = new THREE.Matrix4()
  const tmpQ = new THREE.Quaternion()
  const tmpV = new THREE.Vector3()
  const tmpS = new THREE.Vector3(1, 1, 1)
  const Y_AXIS = new THREE.Vector3(0, 1, 0)

  const instances = new Map() // style → { key → InstancedMesh, paint mesh }
  const col = new THREE.Color()

  for (const [style, list] of slotsByStyle) {
    if (list.length === 0) continue
    const model = built.get(style)
    const perStyle = {}
    for (const part of model.parts) {
      const mat = mats[part.key]
      if (!mat) continue
      const im = new THREE.InstancedMesh(part.geo, mat, list.length)
      im.name = `traffic-${style}-${part.key}`
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      im.castShadow = true
      im.receiveShadow = false
      im.frustumCulled = false
      if (part.key === 'paint') {
        // Boya rengi örnek başına: tüm modeller aynı geometriyi paylaşır.
        for (let i = 0; i < list.length; i++) {
          col.setHex(list[i].colorHex)
          im.setColorAt(i, col)
        }
        if (im.instanceColor) im.instanceColor.setUsage(THREE.DynamicDrawUsage)
      }
      group.add(im)
      perStyle[part.key] = im
    }
    instances.set(style, perStyle)
  }

  /* ---- başlangıç konumları ---- */
  for (const c of cars) {
    const p = samplePath(lanePath, c.s)
    c.x = p.x
    c.z = p.z
    c.heading = Math.atan2(p.dx, p.dz)
    c.speed = speed * c.speedScale
  }

  /*
   * Kare güncellemesi.
   * @param {number} dt
   * @param {{x:number,z:number}} [playerPos]
   */
  function update(dt, playerPos) {
    if (!(dt > 0)) return
    const step = Math.min(dt, 0.05)

    for (const c of cars) {
      /* --- güvenlik: önümüzdeki oyuncuya yavaşla / dur --- */
      let brake = 1
      let hardStop = false
      if (playerPos) {
        const ddx = playerPos.x - c.x
        const ddz = playerPos.z - c.z
        const dist = Math.hypot(ddx, ddz)

        if (dist < PLAYER_STOP_DIST) {
          // Çok yakın: ANINDA tam fren. Üstel fren bu mesafede geç kalır,
          // bu yüzden hız doğrudan sıfırlanır (araç oyuncunun üstünden geçmez).
          brake = 0
          hardStop = true
        } else if (dist < PLAYER_SLOW_DIST) {
          // Önümüzdeyse mesafeye göre kademeli fren; arkadaysa serbest.
          const fwdX = Math.sin(c.heading)
          const fwdZ = Math.cos(c.heading)
          const ahead = ddx * fwdX + ddz * fwdZ
          if (ahead > 0.2) {
            const t = THREE.MathUtils.clamp(
              (dist - PLAYER_STOP_DIST) / (PLAYER_SLOW_DIST - PLAYER_STOP_DIST),
              0,
              1
            )
            brake = t * t
          }
        }
      }

      /* --- öndeki araçla takip mesafesi --- */
      let followBrake = 1
      for (const o of cars) {
        if (o === c) continue
        let gap = o.s - c.s
        if (gap < 0) gap += lanePath.total
        if (gap > 0.5 && gap < 11) {
          followBrake = Math.min(followBrake, THREE.MathUtils.clamp((gap - 4) / 7, 0, 1))
        }
      }

      /* --- köşe yavaşlaması --- */
      const p = samplePath(lanePath, c.s)
      const corner = THREE.MathUtils.clamp(p.segRemain / 12, 0.35, 1)

      const targetSpeed = speed * c.speedScale * brake * followBrake * corner
      // yumuşak hızlanma / fren
      const rate = targetSpeed < c.speed ? 6.5 : 2.6
      c.speed += (targetSpeed - c.speed) * (1 - Math.exp(-rate * step))
      if (c.speed < 0.02) c.speed = 0
      if (hardStop) c.speed = 0

      /* --- ilerle (oyuncuya fazla yaklaşacaksa hiç ilerleme) --- */
      let advance = c.speed * step
      if (advance > 0 && playerPos) {
        const probe = samplePath(lanePath, c.s + advance + 0.6)
        const pd = Math.hypot(probe.x - playerPos.x, probe.z - playerPos.z)
        if (pd < PLAYER_MIN_DIST) {
          advance = 0
          c.speed = 0
        }
      }

      c.s = (c.s + advance) % lanePath.total

      const ns = samplePath(lanePath, c.s)
      c.x = ns.x
      c.z = ns.z

      /* --- yumuşatılmış yön (köşelerde doğal dönüş) --- */
      const wanted = Math.atan2(ns.dx, ns.dz)
      const diff = wrapPi(wanted - c.heading)
      const turnRate = 4.5 + c.speed * 0.22
      c.heading += diff * (1 - Math.exp(-turnRate * step))
    }

    /* --- örnek matrislerini yaz --- */
    for (const c of cars) {
      const set = instances.get(c.style)
      if (!set) continue
      tmpQ.setFromAxisAngle(Y_AXIS, c.heading)
      tmpV.set(c.x, 0, c.z)
      tmpM.compose(tmpV, tmpQ, tmpS)

      for (const key of Object.keys(set)) {
        set[key].setMatrixAt(c.instanceIndex, tmpM)
      }
      if (set.paint) {
        col.setHex(c.colorHex)
        set.paint.setColorAt(c.instanceIndex, col)
      }
    }

    for (const set of instances.values()) {
      for (const key of Object.keys(set)) {
        const im = set[key]
        im.instanceMatrix.needsUpdate = true
        if (im.instanceColor) im.instanceColor.needsUpdate = true
      }
    }
  }

  // ilk durumu hemen uygula
  update(1 / 60, null)

  return {
    group,
    cars,
    update,
    stats: {
      cars: cars.length,
      routeLength: Math.round(lanePath.total),
      drawMeshes: group.children.length
    }
  }
}
