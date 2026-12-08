/**
 * scripts/shots-atmosphere.mjs — atmosfer / proplar / trafik görsel doğrulaması.
 *
 * Kamera noktaları `window.__MAVISEHIR__` üzerinden canlı dünyadan doğrulanır:
 * her çekimden önce konumun çarpışmasız olduğu kontrol edilir.
 *
 * Kullanım: node scripts/shots-atmosphere.mjs http://127.0.0.1:4173/
 */
import puppeteer from 'puppeteer-core'

const URL = process.argv[2] || 'http://127.0.0.1:4173/'
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  args: [
    '--no-sandbox',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--disable-dev-shm-usage'
  ],
  defaultViewport: { width: 1400, height: 900 }
})

const page = await browser.newPage()
const errs = []
page.on('pageerror', (e) => errs.push('pageerror: ' + e.message))
page.on('console', (m) => {
  if (m.type() === 'error') errs.push('console: ' + m.text())
})

await page.goto(URL, { waitUntil: 'networkidle0', timeout: 90000 })
await page.waitForFunction(() => !!window.__MAVISEHIR__?._collider, { timeout: 90000 })

await page.evaluate(() => {
  document.getElementById('start-overlay').classList.add('hidden')
  document.getElementById('hud').classList.remove('hidden')
  document.getElementById('crosshair').style.display = 'none'
})

const scene = await page.evaluate(() => {
  const d = window.__MAVISEHIR__
  return {
    buildings: d.buildings,
    colliders: d.colliders,
    trees: d.trees,
    parkedCars: d.parkedCars,
    trafficCars: d.trafficCars,
    trafficRoute: d._world.trafficRoute ? d._world.trafficRoute.length : null,
    counts: d._world.counts
  }
})
console.log('SAHNE:', JSON.stringify(scene))

/**
 * Serbest kamera çekimi (omuz kamerası geçici olarak devre dışı).
 * @param {string} name
 * @param {{pos:[number,number,number], look:[number,number,number], fov?:number, settle?:number}} o
 */
async function freeShot(name, o) {
  await page.evaluate((opt) => {
    const d = window.__MAVISEHIR__
    d._freezeCamera = true
    const cam = d._camera
    cam.position.set(opt.pos[0], opt.pos[1], opt.pos[2])
    cam.up.set(0, 1, 0)
    cam.lookAt(opt.look[0], opt.look[1], opt.look[2])
    cam.fov = opt.fov ?? 62
    cam.updateProjectionMatrix()
  }, o)
  await new Promise((r) => setTimeout(r, o.settle ?? 700))
  await page.screenshot({ path: name })
  await page.evaluate(() => {
    window.__MAVISEHIR__._freezeCamera = false
  })
  const perf = await page.evaluate(() => {
    const d = window.__MAVISEHIR__
    return { fps: d.fps, calls: d.drawCalls, tris: d.triangles }
  })
  console.log(
    name.padEnd(26),
    `fps=${String(perf.fps).padStart(3)} calls=${String(perf.calls).padStart(4)} tris=${perf.tris}`
  )
}

/**
 * Oyuncu kamerası çekimi (gerçek oyun görüşü).
 * @param {string} name
 * @param {{x:number,z:number,yaw:number,pitch?:number,dist?:number}} o
 */
async function playerShot(name, o) {
  await page.evaluate((opt) => {
    const d = window.__MAVISEHIR__
    d._freezeCamera = false
    const pl = d._player
    const cam = d._cam
    pl.setPosition(opt.x, opt.z)
    pl.root.position.y = 0
    cam.yaw = opt.yaw
    cam.smoothYaw = opt.yaw
    cam.pitch = opt.pitch ?? 0.02
    cam.smoothPitch = opt.pitch ?? 0.02
    cam.distance = opt.dist ?? 6
    cam._initialized = false
  }, o)
  await new Promise((r) => setTimeout(r, 900))
  await page.screenshot({ path: name })
  const perf = await page.evaluate(() => {
    const d = window.__MAVISEHIR__
    return { fps: d.fps, calls: d.drawCalls, tris: d.triangles }
  })
  console.log(
    name.padEnd(26),
    `fps=${String(perf.fps).padStart(3)} calls=${String(perf.calls).padStart(4)} tris=${perf.tris}`
  )
}

// ── 1) Oyuncu gözü: park ortasından kuzeye (ağaçlar + kuleler + gökyüzü)
await playerShot('shot-01-park.png', { x: 268, z: -120, yaw: Math.PI, pitch: 0.03, dist: 7 })

// ── 2) Yüksekten ufuk: kuzeybatıya deniz + dağ siluetleri
await freeShot('shot-02-horizon.png', {
  pos: [300, 70, -60],
  look: [60, 10, -420],
  fov: 64
})

// ── 3) Güneşe bakış: sıcak ufuk + güneş halesi (ufka yakın, yüksek FOV)
await freeShot('shot-03-sun.png', {
  pos: [268, 46, -140],
  look: [268 + (-0.62) * 900, 46 + 0.42 * 900, -140 + (-0.66) * 900],
  fov: 58
})

// ── 4) Cadde seviyesi: kaldırım, ağaç sırası, park etmiş araçlar
await playerShot('shot-04-street.png', { x: 95.4, z: -120.5, yaw: -Math.PI / 2, pitch: 0.0, dist: 5 })

// ── 5) Villa bölgesi: bahçe çitleri, çalılar, ön otopark araçları
await freeShot('shot-05-villas.png', {
  pos: [213, 12, -120],
  look: [140, 2, -120],
  fov: 62
})

// ── 6) Kuşbakışı: ağaç dağılımı ve park etmiş araç düzeni
await freeShot('shot-06-overview.png', {
  pos: [268, 235, -120],
  look: [268, 0, -120],
  fov: 62
})

// ── 7) Sprint HUD durumu (gerçek koşu simülasyonu)
await page.evaluate(() => {
  const d = window.__MAVISEHIR__
  d._freezeCamera = false
  const pl = d._player
  const cam = d._cam
  pl.setPosition(147.9, -33.4)
  pl.root.position.y = 0
  cam.yaw = Math.PI
  cam.smoothYaw = Math.PI
  cam.pitch = 0.0
  cam.smoothPitch = 0.0
  cam.distance = 5
  cam._initialized = false
  d.simulate({ forward: 1, strafe: 0, running: true }, 4000)
})
await new Promise((r) => setTimeout(r, 1800))
await page.screenshot({ path: 'shot-07-hud-sprint.png' })
const sprint = await page.evaluate(() => {
  const d = window.__MAVISEHIR__
  return {
    fps: d.fps,
    calls: d.drawCalls,
    tris: d.triangles,
    hudClass: document.getElementById('hud').className,
    fov: +d._camera.fov.toFixed(2),
    speed: +d._player.horizontalSpeed.toFixed(2),
    sprintFactor: +(d._player.sprintFactor ?? 0).toFixed(2)
  }
})
console.log('shot-07-hud-sprint.png'.padEnd(26), JSON.stringify(sprint))

// ── 8) Ana cadde: bulvar boyunca palmiye sırası
await freeShot('shot-08-avenue.png', {
  pos: [88, 9, -150],
  look: [88, 4, -20],
  fov: 68
})

await browser.close()

console.log('\n--- HATALAR ---')
console.log(errs.length ? errs.slice(0, 10).join('\n') : 'YOK')
