/**
 * scripts/integration-check.mjs — Mavişehir 3D entegrasyon doğrulaması.
 *
 * Tarayıcı olmadan `buildWorld` + prop yerleşimi + trafik + çarpışma
 * zincirini çalıştırır ve 60 FPS bütçesi için ölçümler yazdırır.
 *
 * Kullanım:  node scripts/integration-check.mjs
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')

/* ── minimum DOM kuklası (textures.js canvas üretir) ─────────────────────── */
function fakeCtx(size) {
  const calls = { n: 0 }
  const handler = {
    get(target, prop) {
      if (prop in target) return target[prop]
      return (...args) => {
        calls.n++
        void args
        return undefined
      }
    },
    set(target, prop, value) {
      target[prop] = value
      return true
    }
  }
  const base = {
    canvas: { width: size, height: size },
    createLinearGradient: () => ({ addColorStop() {} }),
    createRadialGradient: () => ({ addColorStop() {} }),
    createPattern: () => ({}),
    getImageData: (x, y, w, h) => ({
      data: new Uint8ClampedArray(Math.max(4, w * h * 4)),
      width: w,
      height: h
    }),
    createImageData: (w, h) => ({
      data: new Uint8ClampedArray(Math.max(4, w * h * 4)),
      width: w,
      height: h
    }),
    putImageData: () => {},
    measureText: () => ({ width: 4 }),
    calls
  }
  return new Proxy(base, handler)
}

function installFakeDOM() {
  globalThis.document = {
    createElement(tag) {
      if (tag !== 'canvas') return { style: {} }
      const c = {
        width: 1,
        height: 1,
        style: {},
        getContext() {
          return fakeCtx(c.width)
        }
      }
      return c
    },
    getElementById() {
      return null
    }
  }
  globalThis.window = globalThis.window || { devicePixelRatio: 1 }
}

installFakeDOM()

/* ── three kurulumu ──────────────────────────────────────────────────────── */
const THREE = await import('three')
console.log('three revision:', THREE.REVISION)

const { buildWorld, setMaxAnisotropy } = await import('../src/world.js')
const { Collider } = await import('../src/collision.js')
const { createTraffic } = await import('../src/traffic.js')

setMaxAnisotropy(4)

const mapPath = path.join(root, 'public', 'data', 'mavisehir_map_streets.json')
const map = JSON.parse(fs.readFileSync(mapPath, 'utf8'))
console.log(
  'map:',
  `${(map.roads || []).length} roads, ${(map.parks || []).length} parks,`,
  `${(map.buildings || []).length} buildings`
)

/* ── dünya kurulumu ──────────────────────────────────────────────────────── */
const scene = new THREE.Scene()
const t0 = performance.now()
const world = buildWorld(scene, map)
const buildMs = performance.now() - t0

/* ── ölçümler ────────────────────────────────────────────────────────────── */
let meshes = 0
let tris = 0
let instanced = 0
const byPrefix = {}
scene.traverse((o) => {
  if (!o.isMesh && !o.isInstancedMesh) return
  meshes++
  const g = o.geometry
  const count = g.index ? g.index.count : g.attributes.position.count
  const mult = o.isInstancedMesh ? o.count : 1
  const t = (count / 3) * mult
  tris += t
  if (o.isInstancedMesh) instanced++

  const key = (o.name || 'unnamed').split('-')[0]
  if (!byPrefix[key]) byPrefix[key] = { meshes: 0, tris: 0 }
  byPrefix[key].meshes++
  byPrefix[key].tris += t
})

console.log('\n─── DÜNYA ───')
console.log('kurulum süresi      :', buildMs.toFixed(0), 'ms')
console.log('sahne mesh          :', meshes, `(${instanced} instanced)`)
console.log('toplam üçgen        :', Math.round(tris).toLocaleString('tr-TR'))
console.log('çarpışma kutusu     :', world.colliders.length)
console.log('ağaç                :', world.counts.trees)
console.log('park etmiş araç     :', world.counts.parkedCars)
console.log('yol parçası (prop)  :', world.roadSegments.length)
console.log('trafik güzergâhı    :', world.trafficRoute ? `${world.trafficRoute.length} m` : 'YOK')

console.log('\n─── KATMAN BAZINDA ───')
for (const k of Object.keys(byPrefix).sort()) {
  const v = byPrefix[k]
  console.log(
    ' ' + k.padEnd(14),
    String(v.meshes).padStart(4),
    'mesh',
    Math.round(v.tris).toLocaleString('tr-TR').padStart(10),
    'üçgen'
  )
}

/* ── çarpışma dumanı testi ───────────────────────────────────────────────── */
const collider = new Collider(world.colliders, world.bounds)
let blockedHits = 0
let freeSamples = 0
let seed = 12345
const rand = () => {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
  return seed / 4294967296
}
for (let i = 0; i < 4000; i++) {
  const x = world.bounds.xmin + rand() * (world.bounds.xmax - world.bounds.xmin)
  const z = world.bounds.zmin + rand() * (world.bounds.zmax - world.bounds.zmin)
  if (collider.hits(x, z, 0.34)) blockedHits++
  else freeSamples++
}
const freeRatio = freeSamples / 4000
console.log('\n─── ÇARPIŞMA ───')
console.log('engelli örnek oranı :', ((blockedHits / 4000) * 100).toFixed(1) + '%')
console.log('yürünebilir oran    :', (freeRatio * 100).toFixed(1) + '%')
if (freeRatio < 0.45) {
  console.error('HATA: haritanın %55\'inden fazlası tıkalı — proplar yolu kapatmış olabilir!')
  process.exitCode = 1
}
if (freeRatio > 0.995) {
  console.error('UYARI: engel oranı çok düşük — proplar kaydedilmemiş olabilir.')
}

/* ── trafik dumanı testi ─────────────────────────────────────────────────── */
console.log('\n─── TRAFİK ───')
if (world.trafficRoute) {
  const traffic = createTraffic({
    route: world.trafficRoute.route,
    laneOffset: world.trafficRoute.laneOffset,
    count: 10,
    seed: 2024
  })
  scene.add(traffic.group)

  const startPos = traffic.cars.map((c) => ({ x: c.x, z: c.z }))
  // 5 saniye simüle et
  for (let i = 0; i < 300; i++) traffic.update(1 / 60, { x: 250, z: -120 })
  const endPos = traffic.cars.map((c) => ({ x: c.x, z: c.z }))

  let moved = 0
  let nan = 0
  for (let i = 0; i < startPos.length; i++) {
    const d = Math.hypot(endPos[i].x - startPos[i].x, endPos[i].z - startPos[i].z)
    if (!Number.isFinite(d)) nan++
    else if (d > 5) moved++
  }
  console.log('araç sayısı         :', traffic.stats.cars)
  console.log('çizim meshi         :', traffic.stats.drawMeshes)
  console.log('5 sn\'de hareket eden :', moved, '/', startPos.length)
  console.log('NaN konum           :', nan)

  // Oyuncu güvenliği: araç hızla yaklaşırken önüne oyuncu koy → araç durmalı
  const c0 = traffic.cars[0]
  // Aracı sıfırla: sabit hızda ilerlerken 14 m ileride oyuncu belirsin
  for (let i = 0; i < 120; i++) traffic.update(1 / 60, null)
  let minDist = Infinity
  let passedThrough = false
  for (let i = 0; i < 600; i++) {
    const ahead = {
      x: c0.x + Math.sin(c0.heading) * 14,
      z: c0.z + Math.cos(c0.heading) * 14
    }
    traffic.update(1 / 60, ahead)
    const d = Math.hypot(c0.x - ahead.x, c0.z - ahead.z)
    if (d < minDist) minDist = d
    if (d < 2.0) passedThrough = true
  }
  console.log('yaklaşma testinde min mesafe :', minDist.toFixed(2), 'm')
  console.log('oyuncunun içinden geçti mi   :', passedThrough ? 'EVET (HATA)' : 'hayır')

  if (nan > 0) {
    console.error('HATA: trafik NaN konum üretti')
    process.exitCode = 1
  }
  if (moved === 0) {
    console.error('HATA: hiçbir araç hareket etmedi')
    process.exitCode = 1
  }
  if (passedThrough) {
    console.error('HATA: araç oyuncunun üzerinden geçti')
    process.exitCode = 1
  }
} else {
  console.log('güzergâh yok — trafik atlandı')
}

/* ── sahne özeti ─────────────────────────────────────────────────────────── */
console.log('\n─── SAHNE KÖKLERİ ───')
for (const c of scene.children) {
  const n = c.isMesh || c.isInstancedMesh ? c.children.length : c.children.length
  console.log(' •', c.name || c.type, `(${c.type}, ${n} çocuk)`)
}

console.log('\nTamamlandı. Çıkış kodu:', process.exitCode ?? 0)
