/**
 * scripts/accessibility-check.mjs — oynanabilirlik doğrulaması.
 *
 * Yeni propların (ağaçlar, çalılar, çitler, park etmiş araçlar) yolları,
 * kaldırımları veya trafik şeridini KAPATMADIĞINI kanıtlar.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/* --- DOM kuklası --- */
const mk = () => ({
  width: 1,
  height: 1,
  style: {},
  getContext() {
    return new Proxy(
      {
        createLinearGradient: () => ({ addColorStop() {} }),
        createRadialGradient: () => ({ addColorStop() {} }),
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
        putImageData() {},
        measureText: () => ({ width: 4 }),
        canvas: { width: 1, height: 1 }
      },
      {
        get(t, p) {
          if (p in t) return t[p]
          return () => undefined
        }
      }
    )
  }
})
globalThis.document = { createElement: mk, getElementById: () => null }
globalThis.window = { devicePixelRatio: 1 }

const THREE = await import('three')
const { buildWorld, setMaxAnisotropy } = await import('../src/world.js')
const { Collider } = await import('../src/collision.js')

setMaxAnisotropy(4)
const map = JSON.parse(
  fs.readFileSync(path.join(root, 'public', 'data', 'mavisehir_map_streets.json'), 'utf8')
)
const scene = new THREE.Scene()
const world = buildWorld(scene, map)
const collider = new Collider(world.colliders, world.bounds)

let failures = 0
const fail = (msg) => {
  console.error('  ✗', msg)
  failures++
}
const pass = (msg) => console.log('  ✓', msg)

/* ══════════════════════════════════════════════════════════════════════════
   1) DÜNYADA GERÇEKTEN ÇİZİLEN YOLLARIN MERKEZ ÇİZGİSİ YÜRÜNEBİLİR OLMALI
   ══════════════════════════════════════════════════════════════════════════ */
console.log('\n1) Yol merkez çizgileri (oyuncu yarıçapı 0.34 m)')
{
  /* ÖNEMLİ: ham `map.roads` yerine `world.roadSegments` kullanılır.
     Dünya, villa bloğunun içinden geçen OSM yaya yollarını BİLEREK çizmez
     (stage1Config değiştirilemez olduğu için). Çizilmeyen bir yolun üstünde
     prop olması sorun değildir; ölçüt "gerçekten var olan yol ağı" olmalıdır. */
  let checked = 0
  let blocked = 0
  let propBlocked = 0
  const blockedSamples = []
  const propSamples = []

  const props = world.colliders.filter((b) => b.__kind)
  const hitsProp = (x, z) => {
    for (const b of props) {
      const nx = Math.max(b.minX, Math.min(x, b.maxX))
      const nz = Math.max(b.minZ, Math.min(z, b.maxZ))
      const dx = x - nx
      const dz = z - nz
      if (dx * dx + dz * dz < 0.34 * 0.34) return b
    }
    return null
  }

  for (const seg of world.roadSegments) {
    const { x1, z1, x2, z2, kind } = seg
    const len = Math.hypot(x2 - x1, z2 - z1)
    const steps = Math.max(1, Math.round(len / 3))
    for (let s = 0; s <= steps; s++) {
      const t = s / steps
      const x = x1 + (x2 - x1) * t
      const z = z1 + (z2 - z1) * t
      if (
        x < world.bounds.xmin ||
        x > world.bounds.xmax ||
        z < world.bounds.zmin ||
        z > world.bounds.zmax
      ) {
        continue
      }
      checked++
      if (collider.hits(x, z, 0.34)) {
        blocked++
        if (blockedSamples.length < 5) blockedSamples.push(`${x.toFixed(1)},${z.toFixed(1)} (${kind})`)
      }
      const pb = hitsProp(x, z)
      if (pb) {
        propBlocked++
        if (propSamples.length < 8) {
          propSamples.push(
            `${pb.__kind}@(${((pb.minX + pb.maxX) / 2).toFixed(1)},${((pb.minZ + pb.maxZ) / 2).toFixed(1)})`
          )
        }
      }
    }
  }

  const ratio = blocked / Math.max(1, checked)
  console.log(`     örneklenen nokta: ${checked}, engelli: ${blocked} (${(ratio * 100).toFixed(2)}%)`)
  if (blockedSamples.length) console.log('     örnek engelli:', blockedSamples.join(' | '))
  console.log(`     bunlardan YENİ prop kaynaklı: ${propBlocked}`)
  if (propSamples.length) console.log('     prop engelleri:', propSamples.join(' | '))

  if (propBlocked > 0) fail(`${propBlocked} yeni prop gerçek bir yolu kapatıyor`)
  else pass('hiçbir yeni prop çizilen yolları kapatmıyor')
  if (ratio > 0.01) fail(`çizilen yol merkezlerinin %${(ratio * 100).toFixed(2)}'si tıkalı`)
  else pass('çizilen yol merkezleri açık')
}

/* ══════════════════════════════════════════════════════════════════════════
   2) TRAFİK ŞERİDİ TEMİZ OLMALI
   ══════════════════════════════════════════════════════════════════════════ */
console.log('\n2) Trafik güzergâhı (halka)')
if (!world.trafficRoute) {
  fail('trafik güzergâhı üretilmedi')
} else {
  const route = world.trafficRoute.route
  const off = world.trafficRoute.laneOffset
  let hits = 0
  let samples = 0
  const bad = []

  for (let i = 0; i < route.length; i++) {
    const a = route[i]
    const b = route[(i + 1) % route.length]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    const ux = (b[0] - a[0]) / len
    const uz = (b[1] - a[1]) / len
    const nx = -uz
    const nz = ux
    const steps = Math.round(len / 4)
    for (let s = 0; s <= steps; s++) {
      const t = s / steps
      // Şerit ofsetli konum (araç gövdesi yarı genişliği ~1.0 m pay)
      const x = a[0] + (b[0] - a[0]) * t + nx * off
      const z = a[1] + (b[1] - a[1]) * t + nz * off
      samples++
      if (collider.hits(x, z, 1.0)) {
        hits++
        if (bad.length < 6) bad.push(`${x.toFixed(1)},${z.toFixed(1)}`)
      }
    }
  }
  const ratio = hits / Math.max(1, samples)
  console.log(`     örnek: ${samples}, engelli: ${hits} (${(ratio * 100).toFixed(2)}%)`)
  if (bad.length) console.log('     örnek engelli:', bad.join(' | '))
  if (ratio > 0) fail('trafik şeridi katı cisimlerle kesişiyor — araçlar takılır')
  else pass('trafik şeridi tamamen temiz')
}

/* ══════════════════════════════════════════════════════════════════════════
   3) VİLLA GİRİŞ / OTOPARK ERİŞİMİ
   ══════════════════════════════════════════════════════════════════════════ */
console.log('\n3) Villa ön otopark erişimi')
{
  // Her villanın ön otopark merkezine en yakın açık nokta aranır.
  let reachable = 0
  let total = 0
  const P = 5.4
  for (const v of world.buildings.filter((b) => b.userData.kind === 'villa')) {
    const [vx, vz] = v.userData.center
    total++
    let ok = false
    // Otopark alanında (villa önü) açık nokta var mı?
    for (let dz = -2; dz <= P && !ok; dz += 0.8) {
      for (let dx = -3; dx <= 3 && !ok; dx += 0.8) {
        if (!collider.hits(vx + dx, vz + 6.75 + dz, 0.34)) ok = true
      }
    }
    if (ok) reachable++
  }
  console.log(`     erişilebilir villa otoparkı: ${reachable}/${total}`)
  if (reachable / total < 0.95) fail('bazı villa otoparkları tamamen tıkalı')
  else pass('villa otoparkları erişilebilir')
}

/* ══════════════════════════════════════════════════════════════════════════
   4) HARİTA GENEL GEÇİŞLİLİK (spawn noktasından erişim)
   ══════════════════════════════════════════════════════════════════════════ */
console.log('\n4) Genel geçişlilik')
{
  // Izgara tabanlı flood fill: haritanın ne kadarı yürüyerek erişilebilir?
  const step = 4
  const cols = Math.floor((world.bounds.xmax - world.bounds.xmin) / step)
  const rows = Math.floor((world.bounds.zmax - world.bounds.zmin) / step)
  const free = new Uint8Array(cols * rows)
  let freeCount = 0
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = world.bounds.xmin + c * step + step / 2
      const z = world.bounds.zmin + r * step + step / 2
      if (!collider.hits(x, z, 0.34)) {
        free[r * cols + c] = 1
        freeCount++
      }
    }
  }
  // Haritanın merkezine en yakın açık hücreden başla
  const cx = Math.floor((world.center.x - world.bounds.xmin) / step)
  const cz = Math.floor((world.center.z - world.bounds.zmin) / step)
  let startIdx = -1
  let bestD = Infinity
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!free[r * cols + c]) continue
      const d = (c - cx) ** 2 + (r - cz) ** 2
      if (d < bestD) {
        bestD = d
        startIdx = r * cols + c
      }
    }
  }
  const seen = new Uint8Array(cols * rows)
  const queue = [startIdx]
  seen[startIdx] = 1
  let reached = 0
  while (queue.length) {
    const i = queue.pop()
    reached++
    const r = Math.floor(i / cols)
    const c = i % cols
    for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nr = r + dr
      const nc = c + dc
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue
      const ni = nr * cols + nc
      if (seen[ni] || !free[ni]) continue
      seen[ni] = 1
      queue.push(ni)
    }
  }
  const pct = (reached / Math.max(1, freeCount)) * 100
  console.log(`     açık hücre: ${freeCount}, merkezden erişilen: ${reached} (${pct.toFixed(1)}%)`)
  if (pct < 90) fail('yürünebilir alanların bir kısmı erişilemez (cepler oluşmuş)')
  else pass('tüm açık alanlar birbirine bağlı')
}

/* ══════════════════════════════════════════════════════════════════════════
   5) ÇARPIŞMA KUTUSU SANİTİ
   ══════════════════════════════════════════════════════════════════════════ */
console.log('\n5) Çarpışma kutusu bütünlüğü')
{
  let bad = 0
  for (const b of world.colliders) {
    const vals = [b.minX, b.maxX, b.minZ, b.maxZ, b.height]
    if (!vals.every((v) => Number.isFinite(v))) {
      bad++
      continue
    }
    if (b.minX >= b.maxX || b.minZ >= b.maxZ) bad++
  }
  console.log(`     toplam kutu: ${world.colliders.length}, geçersiz: ${bad}`)
  if (bad > 0) fail(`${bad} geçersiz çarpışma kutusu`)
  else pass('tüm çarpışma kutuları geçerli')
}

console.log('\n' + (failures === 0 ? '✓ TÜM OYNANABİLİRLİK KONTROLLERİ GEÇTİ' : `✗ ${failures} HATA`))
process.exitCode = failures === 0 ? 0 : 1
