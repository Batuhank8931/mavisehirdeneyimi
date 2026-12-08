/**
 * main.js — Mavişehir 3D açık dünya motoru.
 *
 * Render döngüsü, oyuncu-kamera-çarpışma entegrasyonu ve HUD.
 */

import * as THREE from 'three'
import { Input } from './input.js'
import { Collider } from './collision.js'
import { Player } from './player.js'
import { ShoulderCamera } from './camera.js'
import { Minimap } from './minimap.js'
import { buildWorld, setMaxAnisotropy } from './world.js'
import { createTraffic } from './traffic.js'
import { createDayNightCycle } from './dayNight.js'

const MAP_URL = './data/mavisehir_map_streets.json'

/* ------------------------------------------------------------------ DOM */
const canvas = document.getElementById('scene')
const loaderEl = document.getElementById('loader')
const loaderStatus = document.getElementById('loader-status')
const startOverlay = document.getElementById('start-overlay')
const startBtn = document.getElementById('start-btn')
const hud = document.getElementById('hud')
const fpsEl = document.getElementById('fps')
const speedEl = document.getElementById('speed')
const coordsEl = document.getElementById('coords')
const districtEl = document.getElementById('district')
const clockEl = document.getElementById('clock')

/* --------------------------------------------------------------- renderer */
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  powerPreference: 'high-performance'
})
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75))
renderer.setSize(window.innerWidth, window.innerHeight)
renderer.shadowMap.enabled = true
renderer.shadowMap.type = THREE.PCFShadowMap
renderer.toneMapping = THREE.ACESFilmicToneMapping
renderer.toneMappingExposure = 1.02
renderer.outputColorSpace = THREE.SRGBColorSpace

const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(
  68,
  window.innerWidth / window.innerHeight,
  0.1,
  4200
)

/* -------------------------------------------------------------- durumlar */
let world = null
let collider = null
let player = null
let traffic = null
let dayNight = null
const shoulderCam = new ShoulderCamera(camera)
const input = new Input(canvas)
let minimap = null
let running = false
let lastTime = performance.now()

/** Kameranın "hissiyat" verisi — head-bob ve sprint FOV için. */
const feel = { speed01: 0, sprintFactor: 0, gaitPhase: 0, onGround: true }

/** HUD durum sınıflarını yalnızca değiştiğinde yaz (DOM churn yok). */
const hudState = { sprinting: null, airborne: null, phase: null }
function syncHudState() {
  const sprinting = (feel.sprintFactor ?? 0) > 0.35
  const airborne = !player.onGround
  if (sprinting !== hudState.sprinting) {
    hudState.sprinting = sprinting
    hud.classList.toggle('sprinting', sprinting)
  }
  if (airborne !== hudState.airborne) {
    hudState.airborne = airborne
    hud.classList.toggle('airborne', airborne)
  }
  // Gün evresi: gece / şafak / gündüz / alacakaranlık
  if (dayNight) {
    const phase = dayNight.getState().phase
    if (phase !== hudState.phase) {
      hudState.phase = phase
      hud.classList.remove('is-night', 'is-dawn', 'is-day', 'is-dusk')
      hud.classList.add('is-' + phase)
    }
  }
}

/** Saat göstergesini güncelle (yalnızca dakika değişince). */
let lastClockText = ''
function syncClock() {
  if (!dayNight) return
  const h = dayNight.getHour()
  const hh = Math.floor(h) % 24
  const mm = Math.floor((h - Math.floor(h)) * 60)
  const text =
    String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0')
  if (text !== lastClockText) {
    lastClockText = text
    clockEl.textContent = text
  }
}

/* ----------------------------------------------- kuşbakışı (M tuşu) durumu */
let overviewMode = false
const overviewPos = { x: 270, y: 310, z: -120 }
let timeToastTimer = 0

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyM' && world && player) {
    overviewMode = !overviewMode
    if (overviewMode) {
      // Kuşbakışı açıldığında haritanın tam merkezine konumlan
      overviewPos.x = world.center?.x ?? 270
      overviewPos.y = 310
      overviewPos.z = world.center?.z ?? -120
      districtEl.textContent = 'MAVİŞEHİR · KUŞBAKIŞI HARİTA (M: Çıkış)'
    } else {
      districtEl.textContent = 'MAVİŞEHİR · PAMUKKALE'
    }
  }

  /* T: saati iki saat ileri al (gündüz ↔ gece arasında hızlı geçiş) */
  if (e.code === 'KeyT' && dayNight) {
    dayNight.setHour(dayNight.getHour() + 2)
    const st = dayNight.getState()
    const hh = String(Math.floor(st.hour) % 24).padStart(2, '0')
    const mm = String(Math.floor((st.hour % 1) * 60)).padStart(2, '0')
    districtEl.textContent = `MAVİŞEHİR · ${hh}:${mm}`
    clearTimeout(timeToastTimer)
    timeToastTimer = setTimeout(() => {
      districtEl.textContent = overviewMode
        ? 'MAVİŞEHİR · KUŞBAKIŞI HARİTA (M: Çıkış)'
        : 'MAVİŞEHİR · PAMUKKALE'
    }, 1400)
  }
})

/* ------------------------------------------------------- tanılama kancası */
const diag = {
  buildings: 0,
  roads: 0,
  parks: 0,
  colliders: 0,
  meshCount: 0,
  kinds: {},
  highriseHeights: [],
  villaHeights: [],
  spawn: null,
  webgl: null,
  drawCalls: null,
  triangles: null,
  fps: null,
  minimapDrawn: false,
  trees: 0,
  parkedCars: 0,
  trafficCars: 0,
  /** Görsel doğrulama/ekran görüntüsü için kamerayı dondurur. */
  _freezeCamera: false,
  _simulation: null,
  _player: null,
  _cam: null,
  _collider: null,
  _world: null,
  _scene: null,
  _renderer: null,
  _camera: null,
  _traffic: null,
  _THREE: THREE,

  simulate(axis, ms) {
    this._simulation = { axis, until: performance.now() + ms }
  },

  getPlayerState() {
    if (!player) return { x: 0, y: 0, z: 0, speed: 0 }
    return {
      x: player.root.position.x,
      y: player.root.position.y,
      z: player.root.position.z,
      speed: player.horizontalSpeed
    }
  },

  getPerf() {
    return { fps: this.fps, drawCalls: this.drawCalls, triangles: this.triangles }
  }
}
window.__MAVISEHIR__ = diag

/* ----------------------------------------------------------------- yükleme */
async function loadMap() {
  loaderStatus.textContent = 'Harita verisi alınıyor…'
  const res = await fetch(MAP_URL)
  if (!res.ok) throw new Error(`Harita yüklenemedi (HTTP ${res.status})`)
  return res.json()
}

function boot() {
  loadMap()
    .then((map) => {
      loaderStatus.textContent = 'Dünya kuruluyor…'
      const stats = map.stats || {}

      requestAnimationFrame(() => {
        try {
          setMaxAnisotropy(renderer.capabilities.getMaxAnisotropy())
          world = buildWorld(scene, map)
          collider = new Collider(world.colliders, world.bounds)

          player = new Player()
          const spawn = findSpawn(world, collider)
          player.setPosition(spawn.x, spawn.z)
          player.facing = Math.PI
          player.root.rotation.y = player.facing
          scene.add(player.root)

          /* --- ortam trafiği: mevcut ana yol halkasında dolaşan araçlar --- */
          if (world.trafficRoute) {
            traffic = createTraffic({
              route: world.trafficRoute.route,
              laneOffset: world.trafficRoute.laneOffset ?? 2.1,
              count: 10,
              seed: 2024,
              speed: 8.5
            })
            scene.add(traffic.group)
            console.info(
              `[Trafik] ${traffic.stats.cars} araç · ` +
              `halka ${traffic.stats.routeLength} m · ` +
              `${traffic.stats.drawMeshes} çizim meshi`
            )
          }

          minimap = new Minimap(document.getElementById('minimap'), world, map)

          /* --- gün/gece döngüsü: gökyüzü + ışıklar + sis --- */
          dayNight = createDayNightCycle({
            sky: world.sky,
            backdrop: world.backdrop,
            sun: world.lights.sun,
            hemi: world.lights.hemi,
            fill: world.lights.fill,
            fog: world.fog,
            renderer,
            bounds: world.bounds,
            windowMaterials: world.windowMaterials,
            startHour: 16.5,
            dayLengthSeconds: 480
          })
          scene.add(dayNight.stars)
          dayNight.update(0)

          shoulderCam.yaw = 0
          shoulderCam.pitch = -0.05
          shoulderCam.update(1 / 60, player.root.position, collider)

          districtEl.textContent = 'MAVİŞEHİR · PAMUKKALE'

          /* --- tanılama verileri --- */
          diag._player = player
          diag._cam = shoulderCam
          diag._collider = collider
          diag._world = world
          diag._scene = scene
          diag._renderer = renderer
          diag._camera = camera
          diag._traffic = traffic
          diag._dayNight = dayNight
          diag.trees = world.counts?.trees ?? 0
          diag.parkedCars = world.counts?.parkedCars ?? 0
          diag.trafficCars = traffic ? traffic.stats.cars : 0
          diag.buildings = world.buildings.length
          diag.roads = (map.roads || []).length
          diag.parks = (map.parks || []).length
          diag.colliders = world.colliders.length
          diag.meshCount = scene.children.length
          diag.spawn = { x: Math.round(spawn.x), z: Math.round(spawn.z) }

          const byKind = {}
          for (const b of map.buildings || []) {
            byKind[b.kind] = (byKind[b.kind] || 0) + 1
          }
          diag.kinds = byKind

          for (const m of world.buildings) {
            if (m.userData.kind === 'highrise') diag.highriseHeights.push(m.userData.height)
            if (m.userData.kind === 'villa') diag.villaHeights.push(m.userData.height)
          }

          try {
            const gl = renderer.getContext()
            diag.webgl = gl.getParameter(gl.VERSION) + ' | ' + gl.getParameter(gl.RENDERER)
          } catch {
            diag.webgl = 'alınamadı'
          }

          loaderStatus.textContent = 'Hazır'
          console.info(
            `[Mavişehir 3D] ${world.counts.buildings} bina, ` +
            `${world.counts.roads} yol, ${world.counts.parks} park · ` +
            `istatistik: ${JSON.stringify(stats.buildings_by_kind || {})}`
          )

          setTimeout(() => {
            loaderEl.classList.add('fade')
            setTimeout(() => loaderEl.classList.add('hidden'), 620)
            startOverlay.classList.remove('hidden')
          }, 220)
        } catch (err) {
          console.error(err)
          loaderStatus.textContent = 'Hata: ' + err.message
        }
      })
    })
    .catch((err) => {
      console.error(err)
      loaderStatus.textContent = 'Hata: ' + err.message
    })
}

/** Bina içine düşmeyen bir başlangıç noktası seçer. */
function findSpawn(worldRef, colliderRef) {
  const cx = worldRef.center.x
  const cz = worldRef.center.z
  const candidates = []

  for (let ring = 0; ring < 60; ring++) {
    const rad = ring * 8
    const steps = ring === 0 ? 1 : Math.max(8, Math.floor(ring * 6))
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2
      candidates.push([cx + Math.cos(a) * rad, cz + Math.sin(a) * rad])
    }
  }

  for (const [x, z] of candidates) {
    if (!colliderRef.hits(x, z, 1.4)) return { x, z }
  }
  return { x: cx, z: cz }
}

/* ------------------------------------------------------------- pointerlock */
function beginPlay() {
  startOverlay.classList.add('hidden')
  hud.classList.remove('hidden')
  input.requestLock()
}

startBtn.addEventListener('click', (e) => {
  e.stopPropagation()
  beginPlay()
})
startOverlay.addEventListener('click', beginPlay)

canvas.addEventListener('click', () => {
  if (!input.locked && player) input.requestLock()
})

input.onLockChange = (locked) => {
  running = locked
  if (locked) {
    hud.classList.remove('hidden')
    startOverlay.classList.add('hidden')
  } else if (player) {
    startOverlay.classList.remove('hidden')
  }
}

/* ------------------------------------------------------------------- resize */
function onResize() {
  const w = window.innerWidth
  const h = window.innerHeight
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75))
  renderer.setSize(w, h)
}
window.addEventListener('resize', onResize)
/* -------------------------------------------------------------- ana döngü */
let fpsAccum = 0
let fpsFrames = 0

function safeAxis(a) {
  return {
    forward: Number.isFinite(a?.forward) ? a.forward : 0,
    strafe: Number.isFinite(a?.strafe) ? a.strafe : 0
  }
}

function animate(now) {
  requestAnimationFrame(animate)

  const raw = (now - lastTime) / 1000
  lastTime = now
  const dt = Math.min(Math.max(raw, 0), 0.05)

  if (!world || !player) return

  /* --- girdi --- */
  const mouse = input.consumeMouse()
  const wheel = input.consumeWheel()

  if (overviewMode) {
    // KUŞBAKIŞI HARİTA MODU: Karakter sabit kalır, WASD kamerayı harita üzerinde gezdirir
    const axis = safeAxis(running ? input.moveAxis() : { forward: 0, strafe: 0 })
    const panSpeed = (running && input.running ? 260 : 130) * dt
    overviewPos.x += axis.strafe * panSpeed
    overviewPos.z -= axis.forward * panSpeed

    // Fare tekerleği ile yakınlaş / uzaklaş (40m .. 650m yükseklik)
    if (wheel !== 0) {
      overviewPos.y = Math.min(650, Math.max(40, overviewPos.y + wheel * 0.25))
    }

    // Tam tepeden (uydu fotoğrafı gibi kuzey üstte olacak şekilde) bak
    camera.position.set(overviewPos.x, overviewPos.y, overviewPos.z + 0.01)
    camera.up.set(0, 0, -1)
    camera.lookAt(overviewPos.x, 0, overviewPos.z)
  } else {
    // NORMAL OYUN MODU
    camera.up.set(0, 1, 0)

    if (running) {
      shoulderCam.look(mouse.dx, mouse.dy)
      shoulderCam.zoom(wheel)
    }

    let effAxis = safeAxis(running ? input.moveAxis() : { forward: 0, strafe: 0 })
    let effRunning = running && input.running
    let jump = running && input.consumeJump()

    if (diag._simulation) {
      if (performance.now() < diag._simulation.until) {
        effAxis = safeAxis(diag._simulation.axis)
        effRunning = !!diag._simulation.axis?.running
        if (diag._simulation.axis?.jump) jump = true
      } else {
        diag._simulation = null
      }
    }

    player.update(dt, effAxis, effRunning, jump, shoulderCam.smoothYaw)

    const dx = player.hVel.x * dt
    const dz = player.hVel.z * dt
    const moved = collider.move(
      player.root.position.x,
      player.root.position.z,
      dx,
      dz,
      player.radius
    )

    if (moved.hitX) player.hVel.x = 0
    if (moved.hitZ) player.hVel.z = 0

    player.root.position.x = moved.x
    player.root.position.z = moved.z
    player.pos.x = moved.x
    player.pos.z = moved.z

    // Kameraya hissiyat verisi: head-bob + sprint FOV genişlemesi
    feel.speed01 = player.speed01 ?? 0
    feel.sprintFactor = player.sprintFactor ?? 0
    feel.gaitPhase = player.phase ?? 0
    feel.onGround = player.onGround

    if (!diag._freezeCamera) {
      shoulderCam.update(dt, player.root.position, collider, feel)
    }
  }

  /* --- ortam trafiği (normal ve kuşbakışı modda birlikte akar) --- */
  if (traffic) {
    traffic.update(dt, player ? player.root.position : null)
  }

  if (world.sky) world.sky.position.copy(camera.position)
  if (dayNight) {
    dayNight.update(dt)
    // Gökyüzü kubbesi gizlenirse arka plan sisiyle uyumlu kalsın
    if (scene.background && scene.background.isColor) {
      scene.background.copy(scene.fog.color)
    }
    syncClock()
  }
  syncHudState()

  /* --- mini-map --- */
  if (minimap) {
    minimap.draw(
      overviewMode ? overviewPos.x : player.root.position.x,
      overviewMode ? overviewPos.z : player.root.position.z,
      overviewMode ? 0 : shoulderCam.smoothYaw,
      player.horizontalSpeed
    )
  }

  /* --- HUD --- */
  fpsAccum += raw
  fpsFrames++
  if (fpsAccum >= 0.4) {
    const fps = Math.round(fpsFrames / fpsAccum)
    fpsEl.textContent = fps
    diag.fps = fps
    fpsAccum = 0
    fpsFrames = 0
  }

  speedEl.innerHTML = (player.horizontalSpeed * 3.6).toFixed(1) + '<em>km/s</em>'
  coordsEl.textContent = overviewMode
    ? `${Math.round(overviewPos.x)}, ${Math.round(overviewPos.z)} (Y:${Math.round(overviewPos.y)})`
    : `${Math.round(player.root.position.x)}, ${Math.round(player.root.position.z)}`

  renderer.render(scene, camera)

  /* --- tanılama: render istatistikleri --- */
  diag.drawCalls = renderer.info.render.calls
  diag.triangles = renderer.info.render.triangles
  diag.minimapDrawn = !!minimap
}

requestAnimationFrame(animate)
boot()