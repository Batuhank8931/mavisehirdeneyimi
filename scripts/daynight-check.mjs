/**
 * scripts/daynight-check.mjs — gün/gece döngüsü doğrulaması.
 *
 * Gerçek sahne nesneleriyle döngüyü kurar, saatleri gezer ve ölçümleri yazdırır.
 */
import * as THREE from 'three'
import {
  createCoastalSky,
  createHorizonBackdrop,
  createStarField
} from '../src/models/HorizonBackdrop.js'
import { createDayNightCycle } from '../src/dayNight.js'

const BOUNDS = { xmin: 70, xmax: 443, zmin: -286, zmax: 33 }

const sky = createCoastalSky()
const backdrop = createHorizonBackdrop({ bounds: BOUNDS })
const starField = createStarField()
const sun = new THREE.DirectionalLight(0xffffff, 2)
const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1)
const fill = new THREE.DirectionalLight(0xffffff, 0.3)
const sunTarget = new THREE.Object3D()
const fog = new THREE.FogExp2(0xffffff, 0.0005)
const renderer = { toneMappingExposure: 1.0 }

const cycle = createDayNightCycle({
  sky,
  backdrop,
  sun,
  sunTarget,
  hemi,
  fill,
  fog,
  renderer,
  stars: starField,
  bounds: BOUNDS,
  startHour: 16.5,
  dayLengthSeconds: 480
})

const fmt = (n, d = 2) => Number(n).toFixed(d)
const hex = (c) => '#' + c.getHexString()

console.log('\n─'.repeat(60))
console.log(
  'saat  yükseklik  faz         güneş#    yoğunluk  gökyüzü#  yıldız  sis#'
)
console.log('─'.repeat(78))

let maxSunDelta = 0
let maxFogDelta = 0
let maxSkyDelta = 0
let maxElevDelta = 0
let prev = null

for (const hour of [0, 3, 4.5, 6, 7.5, 12, 16.5, 18.75, 19.75, 21, 23]) {
  cycle.setHour(hour)
  const s = cycle.getState()
  const top = sky.userData.uniforms.topColor.value
  console.log(
    fmt(hour, 2).padStart(5),
    fmt(s.sunElevation, 1).padStart(9) + '°',
    String(s.phase).padEnd(11),
    hex(sun.color),
    fmt(sun.intensity, 2).padStart(9),
    hex(top),
    fmt(cycle.stars.material.opacity, 2).padStart(7),
    hex(fog.color)
  )
}

/* --- süreklilik: tam 24 saat, 1/60 sn adımlarla --- */
console.log('\n─ SÜREKLİLİK (tam 24 saat, 1/60 sn adım) ─')
cycle.setHour(0)
const skyUniforms = ['topColor', 'midColor', 'horizonColor', 'sunColor']
for (let i = 0; i < 60 * 500; i++) {
  cycle.update(1 / 60)
  const top = sky.userData.uniforms.topColor.value
  const cur = {
    sun: sun.intensity,
    fog: fog.density,
    elev: cycle.getState().sunElevation,
    top: [top.r, top.g, top.b]
  }
  if (prev) {
    maxSunDelta = Math.max(maxSunDelta, Math.abs(cur.sun - prev.sun))
    maxFogDelta = Math.max(maxFogDelta, Math.abs(cur.fog - prev.fog))
    maxElevDelta = Math.max(maxElevDelta, Math.abs(cur.elev - prev.elev))
    for (let k = 0; k < 3; k++) {
      maxSkyDelta = Math.max(maxSkyDelta, Math.abs(cur.top[k] - prev.top[k]))
    }
  }
  prev = cur
}
console.log('maks kare-başı güneş yoğunluk farkı :', maxSunDelta.toFixed(6))
console.log('maks kare-başı sis yoğunluk farkı   :', maxFogDelta.toFixed(8))
console.log('maks kare-başı güneş yükseklik farkı:', maxElevDelta.toFixed(6), '°')
console.log('maks kare-başı gökyüzü renk farkı   :', maxSkyDelta.toFixed(6))

/* --- NaN / sarmalama testi --- */
console.log('\n─ DAYANIKLILIK ─')
cycle.setHour(23.99)
for (let i = 0; i < 100; i++) cycle.update(0.1)
const afterWrap = cycle.getState()
console.log('23.99 sonrası saat:', fmt(cycle.getHour(), 2), 'faz:', afterWrap.phase)
console.log(
  'güneş yönü sonlu:',
  [cycle.sunDirection.x, cycle.sunDirection.y, cycle.sunDirection.z].every(Number.isFinite),
  '| uzunluk:',
  fmt(cycle.sunDirection.length(), 6)
)

for (const bad of [0, -1, NaN, Infinity, undefined, 1e-9]) {
  cycle.update(bad)
}
console.log(
  'geçersiz dt sonrası sonlu:',
  Number.isFinite(cycle.getHour()) && Number.isFinite(sun.intensity)
)

/* --- 5000 kare kararlılık --- */
for (let i = 0; i < 5000; i++) cycle.update(1 / 60)
console.log(
  '5000 kare sonrası saat:',
  fmt(cycle.getHour(), 3),
  'sonlu:',
  Number.isFinite(cycle.getHour())
)

/* --- dikey ölçümler --- */
console.log('\n─ ÖNEMLİ SAATLER ─')
for (const h of [12, 19.75, 0]) {
  cycle.setHour(h)
  const s = cycle.getState()
  console.log(
    `  ${fmt(h, 2).padStart(5)} → yükseklik ${fmt(s.sunElevation, 1)}°, ` +
      `güneş ${fmt(sun.intensity, 2)}, yıldız ${fmt(starField.material.opacity, 2)}, ` +
      `pozlama ${fmt(renderer.toneMappingExposure, 3)}, gölge ${sun.castShadow}`
  )
}

console.log('\n─ Math.random kontrolü ─')
import('node:fs').then(async (fs) => {
  for (const f of ['../src/dayNight.js', '../src/models/HorizonBackdrop.js']) {
    const src = fs.readFileSync(new URL(f, import.meta.url), 'utf8')
    console.log(' ', f.split('/').pop(), 'Math.random:', /[^/*]Math\.random\(/.test(src.replace(/\/\*[\s\S]*?\*\//g,'')))
  }
  console.log('\nTamamlandı.')
})
