import * as THREE from 'three'
import {
  createStarField,
  setBackdropAtmosphere
} from './models/HorizonBackdrop.js'

/**
 * dayNight.js — Mavişehir 3B / gündüz–gece döngüsü ve atmosfer
 *
 * Bu modül tek başına sahneyi KURMAZ; var olan nesneleri (`sky`, `backdrop`,
 * `sun`, `hemi`, `fill`, `fog`, `renderer`, `windowMaterials`) her karede sürer.
 * Entegratör `world.sky` konumlandırmasını yapmaya devam eder, ayrıca
 * `cycle.stars` nesnesini sahneye ekler.
 *
 * Tasarım ilkeleri:
 *   • Deterministik: Math.random() yok (yıldızlar da tohumlu LCG ile üretilir).
 *   • Kare başına sıfır ayırma: tüm Color/Vector3 yazma alanları modül
 *     kapsamında bir kez oluşturulur, her karede yalnızca `.copy()` / `.lerpColors()`.
 *   • Kare hızından bağımsız: `hour` saniye cinsinden dt ile ilerler,
 *     dt 0.1 s ile sınırlanır (sekme değişimi günü atlatmasın).
 *   • Gece okunaklı: ay ışığı + yükseltilmiş pozlama, zifiri karanlık yok.
 */

/* ══════════════════════════════════════════════════════ SABİTLER */

/** Tam 24 saatlik döngünün varsayılan süresi (saniye). */
export const DEFAULT_DAY_LENGTH = 480

/** Tek karede ilerletilebilecek en büyük zaman adımı (saniye). */
const MAX_DT = 0.1

const DEG = Math.PI / 180

/** İzmir enlemi (Mavişehir / Karşıyaka). */
const LATITUDE = 38.47 * DEG

/**
 * Sabit güneş sapması (declination) ≈ 8.5°.
 * Bu değerle öğlen tepe yüksekliği ≈ 90 − 38.47 + 8.5 ≈ 60° olur
 * (İzmir'de geç ilkbahar / yaz başı). Gerçek mevsimsel salınımı modellemedik;
 * amaç görsel olarak hoş, kararlı bir yay.
 */
const DECLINATION = 8.5 * DEG

/**
 * Gerçek güneş öğlesi (saat). 12.75 seçildi: yaz saati kayması sayesinde
 * gün doğumu ≈ 06:15, gün batımı ≈ 19:05 olur — istenen "altın saat" penceresi
 * (18:00–20:00) gerçekten alçak güneşle örtüşür.
 */
const SOLAR_NOON_HOUR = 12.75

/** Ay ışığı tonu — güneş ışığı gece bu renge doğru kaydırılır. */
const MOON_COLOR_HEX = 0x9ab4dc

/**
 * Ay ışığının güç tavanı. Gece oynanabilirliği için yüksek tutulur
 * (gerçek ay ışığından çok daha güçlü; stilistik bir tercih).
 */
const MOON_INTENSITY_CAP = 1.0

/** Gece pencere ışıma tepe yoğunluğu. */
const WINDOW_GLOW_PEAK = 1.65

/* ══════════════════════════════════════ 1. ATMOSFER ANAHTAR KARELERİ */

function makePreset(hour, o) {
  return {
    hour,
    skyTop: new THREE.Color(o.skyTop),
    skyMid: new THREE.Color(o.skyMid),
    skyHorizon: new THREE.Color(o.skyHorizon),
    sunColor: new THREE.Color(o.sunColor),
    sunIntensity: o.sunIntensity,
    hemiSky: new THREE.Color(o.hemiSky),
    hemiGround: new THREE.Color(o.hemiGround),
    hemiIntensity: o.hemiIntensity,
    fillColor: new THREE.Color(o.fillColor),
    fillIntensity: o.fillIntensity,
    fogColor: new THREE.Color(o.fogColor),
    fogDensity: o.fogDensity,
    exposure: o.exposure,
    backdropTint: new THREE.Color(o.backdropTint),
    nightness: o.nightness,
    starOpacity: o.starOpacity,
    hazeStrength: o.hazeStrength
  }
}

export const ATMOSPHERE_PRESETS = [
  makePreset(0.0, {
    skyTop: 0x0a1226, skyMid: 0x141f38, skyHorizon: 0x2c2b3d,
    sunColor: 0xadc2e0, sunIntensity: 0.85,
    hemiSky: 0x3c5480, hemiGround: 0x1c2230, hemiIntensity: 1.05,
    fillColor: 0x40567c, fillIntensity: 0.34,
    fogColor: 0x0b1220, fogDensity: 0.00082,
    exposure: 1.42,
    backdropTint: 0x48536e, nightness: 1.00,
    starOpacity: 1.00, hazeStrength: 0.55
  }),

  makePreset(4.5, {
    skyTop: 0x14203c, skyMid: 0x2b3355, skyHorizon: 0x4a4152,
    sunColor: 0x9aacc8, sunIntensity: 0.72,
    hemiSky: 0x44557c, hemiGround: 0x24242e, hemiIntensity: 1.00,
    fillColor: 0x4a5e82, fillIntensity: 0.32,
    fogColor: 0x141b2c, fogDensity: 0.00078,
    exposure: 1.36,
    backdropTint: 0x57607a, nightness: 0.94,
    starOpacity: 0.85, hazeStrength: 0.72
  }),

  makePreset(6.0, {
    skyTop: 0x33538f, skyMid: 0x9aa8c8, skyHorizon: 0xffbd8a,
    sunColor: 0xffb277, sunIntensity: 0.85,
    hemiSky: 0x7d93b8, hemiGround: 0x4a4038, hemiIntensity: 0.88,
    fillColor: 0x6b7fa0, fillIntensity: 0.18,
    fogColor: 0xc9b3a6, fogDensity: 0.00068,
    exposure: 1.12,
    backdropTint: 0x9c9298, nightness: 0.55,
    starOpacity: 0.18, hazeStrength: 1.25
  }),

  makePreset(7.5, {
    skyTop: 0x2f6bb5, skyMid: 0xa2c3dc, skyHorizon: 0xf2dcc2,
    sunColor: 0xffe0b8, sunIntensity: 1.70,
    hemiSky: 0x9fbcdc, hemiGround: 0x605848, hemiIntensity: 1.12,
    fillColor: 0x93a9c4, fillIntensity: 0.28,
    fogColor: 0xc2cbd2, fogDensity: 0.00058,
    exposure: 1.02,
    backdropTint: 0xece7e0, nightness: 0.12,
    starOpacity: 0.00, hazeStrength: 1.05
  }),

  makePreset(12.0, {
    skyTop: 0x2f79c9, skyMid: 0xa8cfe8, skyHorizon: 0xe6eef2,
    sunColor: 0xfff6e2, sunIntensity: 2.90,
    hemiSky: 0xb0cbea, hemiGround: 0x736b58, hemiIntensity: 1.42,
    fillColor: 0xa8bdd4, fillIntensity: 0.34,
    fogColor: 0xd2dce4, fogDensity: 0.00042,
    exposure: 0.98,
    backdropTint: 0xfbf7f2, nightness: 0.00,
    starOpacity: 0.00, hazeStrength: 0.85
  }),

  makePreset(16.5, {
    skyTop: 0x2f6bb5, skyMid: 0x9fc6dd, skyHorizon: 0xf6dcbb,
    sunColor: 0xffe3bd, sunIntensity: 2.35,
    hemiSky: 0xa8c6e4, hemiGround: 0x6b6353, hemiIntensity: 1.28,
    fillColor: 0x9fb4c9, fillIntensity: 0.32,
    fogColor: 0xc9d2d8, fogDensity: 0.00052,
    exposure: 1.02,
    backdropTint: 0xffffff, nightness: 0.00,
    starOpacity: 0.00, hazeStrength: 1.00
  }),

  makePreset(18.75, {
    skyTop: 0x2a5a94, skyMid: 0xd3b9a8, skyHorizon: 0xffb877,
    sunColor: 0xffa955, sunIntensity: 1.35,
    hemiSky: 0x9b9ab0, hemiGround: 0x6a5641, hemiIntensity: 0.95,
    fillColor: 0x8c94ac, fillIntensity: 0.24,
    fogColor: 0xe0c2a8, fogDensity: 0.00072,
    exposure: 1.06,
    backdropTint: 0xe8cfae, nightness: 0.18,
    starOpacity: 0.00, hazeStrength: 1.45
  }),

  makePreset(19.75, {
    skyTop: 0x272a5e, skyMid: 0x53507e, skyHorizon: 0xefb98c,
    sunColor: 0xff9a5a, sunIntensity: 0.55,
    hemiSky: 0x6a6a9e, hemiGround: 0x3a3138, hemiIntensity: 0.92,
    fillColor: 0x6a7298, fillIntensity: 0.30,
    fogColor: 0x4a4560, fogDensity: 0.00068,
    exposure: 1.24,
    backdropTint: 0x6a5572, nightness: 0.60,
    starOpacity: 0.25, hazeStrength: 1.70
  }),

  makePreset(21.0, {
    skyTop: 0x0d1630, skyMid: 0x1a2440, skyHorizon: 0x33304a,
    sunColor: 0xadc2e0, sunIntensity: 0.80,
    hemiSky: 0x384e78, hemiGround: 0x1a1f2c, hemiIntensity: 1.00,
    fillColor: 0x3c4e72, fillIntensity: 0.32,
    fogColor: 0x101a2c, fogDensity: 0.00080,
    exposure: 1.40,
    backdropTint: 0x424c66, nightness: 0.96,
    starOpacity: 1.00, hazeStrength: 0.60
  })
]

/* ══════════════════════════════════ 2. YAZMA ALANLARI (kare başına ayırma yok) */

const _skyTop = new THREE.Color()
const _skyMid = new THREE.Color()
const _skyHorizon = new THREE.Color()
const _sunColor = new THREE.Color()
const _hemiSky = new THREE.Color()
const _hemiGround = new THREE.Color()
const _fillColor = new THREE.Color()
const _fogColor = new THREE.Color()
const _backdropTint = new THREE.Color()
const _moonColor = new THREE.Color(MOON_COLOR_HEX)
const _lightColor = new THREE.Color()
const _lightDir = new THREE.Vector3()

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

function smoothstep01(t) {
  const x = clamp01(t)
  return x * x * (3 - 2 * x)
}

function wrapHour(h) {
  const m = h % 24
  return m < 0 ? m + 24 : m
}

function computeSunDirection(hour, out) {
  const H = ((hour - SOLAR_NOON_HOUR) * Math.PI) / 12
  const cosH = Math.cos(H)
  const sinH = Math.sin(H)

  const peakElev = 58 * DEG
  const elevWave = Math.cos(H)

  const up = Math.sin(peakElev) * elevWave - 0.14 * (1 - elevWave)
  const east = sinH * 0.72
  const north = -(0.52 + cosH * 0.48)

  out.set(east, up, north)
  const len = Math.hypot(out.x, out.y, out.z) || 1
  out.multiplyScalar(1 / len)
  return out
}

function phaseForHour(h) {
  if (h < 5 || h >= 21) return 'night'
  if (h < 8) return 'dawn'
  if (h < 17.5) return 'day'
  return 'dusk'
}

/* ══════════════════════════════════════════════════════ 3. DÖNGÜ */

/**
 * Gündüz/gece döngüsünü kurar.
 *
 * @param {object} opts
 * @param {THREE.Mesh} [opts.sky]
 * @param {THREE.Group} [opts.backdrop]
 * @param {THREE.DirectionalLight} [opts.sun]
 * @param {THREE.HemisphereLight} [opts.hemi]
 * @param {THREE.DirectionalLight} [opts.fill]
 * @param {THREE.FogExp2} [opts.fog]
 * @param {THREE.WebGLRenderer} [opts.renderer]
 * @param {{xmin:number,xmax:number,zmin:number,zmax:number}} [opts.bounds]
 * @param {number} [opts.startHour=16.5]
 * @param {number} [opts.dayLengthSeconds=DEFAULT_DAY_LENGTH]
 * @param {boolean} [opts.paused=false]
 * @param {THREE.Material[]} [opts.windowMaterials]
 */
export function createDayNightCycle({
  sky = null,
  backdrop = null,
  sun = null,
  hemi = null,
  fill = null,
  fog = null,
  renderer = null,
  bounds = null,
  startHour = 16.5,
  dayLengthSeconds = DEFAULT_DAY_LENGTH,
  paused = false,
  windowMaterials = null
} = {}) {
  const dayLength =
    Number.isFinite(Number(dayLengthSeconds)) && Number(dayLengthSeconds) > 0
      ? Number(dayLengthSeconds)
      : DEFAULT_DAY_LENGTH
  const hoursPerSecond = 24 / dayLength

  let hour = Number.isFinite(Number(startHour)) ? wrapHour(Number(startHour)) : 16.5
  let isPaused = paused === true

  const b = bounds && Number.isFinite(bounds.xmin) ? bounds : null
  const centerX = b ? (b.xmin + b.xmax) / 2 : 0
  const centerZ = b ? (b.zmin + b.zmax) / 2 : 0
  const spanX = b ? Math.abs(b.xmax - b.xmin) : 373
  const spanZ = b ? Math.abs(b.zmax - b.zmin) : 319
  const sunDistance = Math.max(spanX, spanZ, 1) * 1.15

  if (sun && sun.target && sun.target.position) {
    sun.target.position.set(centerX, 0, centerZ)
  }

  const uniforms = sky && sky.userData ? sky.userData.uniforms || null : null

  const stars = createStarField({
    radius: 2400,
    count: 900,
    seed: 7
  })

  const sunDirection = new THREE.Vector3(0, 1, 0)

  let sunElevation = 90
  let curSunIntensity = 0
  let curNightness = 0
  let curHaze = 1
  let curStarOpacity = 0

  let presetA = ATMOSPHERE_PRESETS[0]
  let presetB = ATMOSPHERE_PRESETS[0]
  let blend = 0
  let disposed = false

  function locatePresets(h) {
    const list = ATMOSPHERE_PRESETS
    const n = list.length
    const first = list[0]
    const last = list[n - 1]

    if (h >= last.hour || h < first.hour) {
      const span = 24 - last.hour + first.hour
      const t = span > 0 ? (h >= last.hour ? h - last.hour : 24 - last.hour + h) / span : 0
      presetA = last
      presetB = first
      blend = smoothstep01(t)
      return
    }

    let i = 0
    while (i < n - 2 && list[i + 1].hour <= h) i++
    const a = list[i]
    const c = list[i + 1]
    const span = c.hour - a.hour
    presetA = a
    presetB = c
    blend = smoothstep01(span > 0 ? (h - a.hour) / span : 0)
  }

  function apply() {
    locatePresets(hour)
    const a = presetA
    const c = presetB
    const t = blend

    /* ── 1) Güneş yönü ── */
    computeSunDirection(hour, sunDirection)
    sunElevation =
      (Math.asin(Math.max(-1, Math.min(1, sunDirection.y))) * 180) / Math.PI

    /* ── 2) Renk / sayı geçişleri ── */
    _skyTop.lerpColors(a.skyTop, c.skyTop, t)
    _skyMid.lerpColors(a.skyMid, c.skyMid, t)
    _skyHorizon.lerpColors(a.skyHorizon, c.skyHorizon, t)
    _sunColor.lerpColors(a.sunColor, c.sunColor, t)
    _hemiSky.lerpColors(a.hemiSky, c.hemiSky, t)
    _hemiGround.lerpColors(a.hemiGround, c.hemiGround, t)
    _fillColor.lerpColors(a.fillColor, c.fillColor, t)
    _fogColor.lerpColors(a.fogColor, c.fogColor, t)
    _backdropTint.lerpColors(a.backdropTint, c.backdropTint, t)

    const sunIntensity = a.sunIntensity + (c.sunIntensity - a.sunIntensity) * t
    const hemiIntensity = a.hemiIntensity + (c.hemiIntensity - a.hemiIntensity) * t
    const fillIntensity = a.fillIntensity + (c.fillIntensity - a.fillIntensity) * t
    const fogDensity = a.fogDensity + (c.fogDensity - a.fogDensity) * t
    const exposure = a.exposure + (c.exposure - a.exposure) * t
    const nightness = a.nightness + (c.nightness - a.nightness) * t
    const starOpacity = a.starOpacity + (c.starOpacity - a.starOpacity) * t
    const haze = a.hazeStrength + (c.hazeStrength - a.hazeStrength) * t

    curNightness = nightness
    curHaze = haze
    curStarOpacity = starOpacity

    /* ── 3) Işık yönü ── */
    const belowHorizon = sunDirection.y < 0
    if (belowHorizon) {
      _lightDir.set(sunDirection.x, -sunDirection.y, sunDirection.z)
    } else {
      _lightDir.copy(sunDirection)
    }

    /* ── 4) Güneş / ay ışığı ── */
    if (sun) {
      const moonness = belowHorizon ? smoothstep01(-sunElevation / 8) : 0
      _lightColor.copy(_sunColor).lerp(_moonColor, moonness * 0.9)

      let intensity = sunIntensity
      if (belowHorizon && intensity > MOON_INTENSITY_CAP) {
        intensity = MOON_INTENSITY_CAP + (intensity - MOON_INTENSITY_CAP) * (1 - moonness)
      }
      curSunIntensity = intensity

      if (sun.color && sun.color.copy) sun.color.copy(_lightColor)
      sun.intensity = intensity
      if (sun.position && sun.position.set) {
        sun.position.set(
          centerX + _lightDir.x * sunDistance,
          _lightDir.y * sunDistance,
          centerZ + _lightDir.z * sunDistance
        )
      }
      const wantShadow = intensity >= 0.05
      if (sun.castShadow !== wantShadow) sun.castShadow = wantShadow
    } else {
      curSunIntensity = sunIntensity
    }

    /* ── 5) Ortam + dolgu ışıkları ── */
    if (hemi) {
      if (hemi.color && hemi.color.copy) hemi.color.copy(_hemiSky)
      if (hemi.groundColor && hemi.groundColor.copy) hemi.groundColor.copy(_hemiGround)
      hemi.intensity = hemiIntensity
    }
    if (fill) {
      if (fill.color && fill.color.copy) fill.color.copy(_fillColor)
      fill.intensity = fillIntensity
    }

    /* ── 6) Sis (FogExp2) ── */
    if (fog) {
      if (fog.color && fog.color.copy) fog.color.copy(_fogColor)
      fog.density = fogDensity
    }

    /* ── 7) Pozlama ── */
    if (renderer && typeof renderer.toneMappingExposure === 'number') {
      renderer.toneMappingExposure = exposure
    }

    /* ── 8) Gökyüzü kubbesi ── */
    if (uniforms) {
      if (uniforms.topColor && uniforms.topColor.value && uniforms.topColor.value.copy) {
        uniforms.topColor.value.copy(_skyTop)
      }
      if (uniforms.midColor && uniforms.midColor.value && uniforms.midColor.value.copy) {
        uniforms.midColor.value.copy(_skyMid)
      }
      if (
        uniforms.horizonColor && uniforms.horizonColor.value &&
        uniforms.horizonColor.value.copy
      ) {
        uniforms.horizonColor.value.copy(_skyHorizon)
      }
      if (uniforms.sunColor && uniforms.sunColor.value && uniforms.sunColor.value.copy) {
        uniforms.sunColor.value.copy(_sunColor)
      }
      if (uniforms.sunDir && uniforms.sunDir.value && uniforms.sunDir.value.copy) {
        uniforms.sunDir.value.copy(sunDirection)
      }
      if (uniforms.hazeStrength) uniforms.hazeStrength.value = haze
    }

    /* ── 9) Ufuk dekorunun tonlanması ── */
    if (backdrop) {
      setBackdropAtmosphere(backdrop, {
        tint: _backdropTint,
        nightness,
        sunDir: sunDirection,
        hazeStrength: haze
      })
    }

    /* ── 9b) Bina pencere ışıkları (nightness 0 → 1) ── */
    if (Array.isArray(windowMaterials) && windowMaterials.length > 0) {
      const windowGlow = smoothstep01((nightness - 0.25) / 0.5) * WINDOW_GLOW_PEAK
      for (let i = 0; i < windowMaterials.length; i++) {
        const mat = windowMaterials[i]
        if (mat && typeof mat.emissiveIntensity === 'number') {
          mat.emissiveIntensity = windowGlow
        }
      }
    }

    /* ── 10) Yıldızlar ── */
    if (stars && stars.material) {
      stars.material.opacity = starOpacity
      const visible = starOpacity > 0.01
      if (stars.visible !== visible) stars.visible = visible
    }
  }

  apply()

  function update(dt) {
    const step = Number(dt)
    if (!isPaused && Number.isFinite(step) && step > 0) {
      const clamped = step > MAX_DT ? MAX_DT : step
      hour = wrapHour(hour + clamped * hoursPerSecond)
    }
    apply()
  }

  function setHour(h) {
    const v = Number(h)
    if (!Number.isFinite(v)) return
    hour = wrapHour(v)
    apply()
  }

  function getHour() {
    return hour
  }

  function getState() {
    return {
      hour,
      phase: phaseForHour(hour),
      sunElevation,
      sunDirection: sunDirection.clone(),
      presetA,
      presetB,
      blend
    }
  }

  function setPaused(value) {
    isPaused = value === true
  }

  function dispose() {
    if (disposed) return
    disposed = true
    if (stars) {
      if (stars.geometry && stars.geometry.dispose) stars.geometry.dispose()
      if (stars.material && stars.material.dispose) stars.material.dispose()
      stars.visible = false
    }
  }

  return {
    update,
    setHour,
    getHour,
    getState,
    setPaused,
    sunDirection,
    stars,
    dispose
  }
}