/**
 * scripts/shots-timeofday.mjs — gün/gece döngüsü + park düzeltmesi görsel doğrulaması.
 *
 * Kullanım: node scripts/shots-timeofday.mjs http://127.0.0.1:4173/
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
    colliders: d.colliders,
    trees: d.trees,
    hour: d._dayNight ? +d._dayNight.getHour().toFixed(2) : null,
    phase: d._dayNight ? d._dayNight.getState().phase : null
  }
})
console.log('SAHNE:', JSON.stringify(scene))

/** Oyuncu kamerası çekimi (gerçek oyun görüşü). */
async function playerShot(name, o) {
  await page.evaluate((opt) => {
    const d = window.__MAVISEHIR__
    d._freezeCamera = false
    if (d._dayNight && opt.hour != null) d._dayNight.setHour(opt.hour)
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
  const info = await page.evaluate(() => {
    const d = window.__MAVISEHIR__
    const st = d._dayNight.getState()
    return {
      calls: d.drawCalls,
      tris: d.triangles,
      hour: +st.hour.toFixed(2),
      phase: st.phase,
      elev: +st.sunElevation.toFixed(1),
      stars: +d._dayNight.stars.material.opacity.toFixed(2),
      clock: document.getElementById('clock').textContent,
      hudClass: document.getElementById('hud').className
    }
  })
  console.log(name.padEnd(28), JSON.stringify(info))
}

// ── 1) PARK: oyuncunun altında gri alan OLMAMALI (asıl hata)
await playerShot('tod-01-park-day.png', { x: 268, z: -120, yaw: Math.PI, pitch: 0.05, dist: 7, hour: 16.5 })

// ── 2) Park: yüksek açı — çeyreklerin çim olduğu net görünsün
await page.evaluate(() => {
  const d = window.__MAVISEHIR__
  d._freezeCamera = true
  d._dayNight.setHour(13)
  const cam = d._camera
  cam.position.set(268, 95, -120)
  cam.up.set(0, 1, 0)
  cam.lookAt(268, 0, -120)
  cam.fov = 66
  cam.updateProjectionMatrix()
})
await new Promise((r) => setTimeout(r, 700))
await page.screenshot({ path: 'tod-02-park-top.png' })

// ── 3) Alacakaranlık (referans fotoğrafa en yakın saat)
await playerShot('tod-03-dusk.png', { x: 268, z: -120, yaw: Math.PI, pitch: 0.04, dist: 7, hour: 19.6 })

// ── 4) Gece
await playerShot('tod-04-night.png', { x: 268, z: -120, yaw: Math.PI, pitch: 0.04, dist: 7, hour: 22 })

// ── 5) Öğlen
await playerShot('tod-05-noon.png', { x: 268, z: -120, yaw: Math.PI, pitch: 0.04, dist: 7, hour: 12 })

// ── 6) Villa çapraz yolları: yoğun yeşillik
await page.evaluate(() => {
  const d = window.__MAVISEHIR__
  d._freezeCamera = true
  d._dayNight.setHour(16)
  const cam = d._camera
  cam.position.set(168, 42, -120)
  cam.up.set(0, 1, 0)
  cam.lookAt(168, 0, -150)
  cam.fov = 70
  cam.updateProjectionMatrix()
})
await new Promise((r) => setTimeout(r, 700))
await page.screenshot({ path: 'tod-06-villa-paths.png' })

await browser.close()

console.log('\n--- HATALAR ---')
console.log(errs.length ? errs.slice(0, 8).join('\n') : 'YOK')
