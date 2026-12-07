/**
 * scripts/shots.mjs — cephe doğrulama ekran görüntüleri.
 * Kullanım: node scripts/shots.mjs [url]
 */
import puppeteer from 'puppeteer-core'

const URL = process.argv[2] || 'http://127.0.0.1:5173/'
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  userDataDir: process.env.SMOKE_PROFILE || undefined,
  args: [
    '--no-sandbox',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--window-size=1400,900'
  ],
  defaultViewport: { width: 1400, height: 900 }
})

const page = await browser.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') errs.push(m.text())
})

await page.goto(URL, { waitUntil: 'networkidle0', timeout: 60000 })
await page.waitForFunction(() => !!window.__MAVISEHIR__?._collider, { timeout: 30000 })

await page.evaluate(() => {
  document.getElementById('start-overlay').classList.add('hidden')
  document.getElementById('hud').classList.remove('hidden')
})

/** Kamera ve oyuncuyu konumlandırıp kare bekler. */
async function shot(name, setup) {
  await page.evaluate(setup)
  await new Promise((r) => setTimeout(r, 1300))
  await page.screenshot({ path: name })
}

// 1) Gül kurusu (kuzey sıra) kule cephesi — yakın
await shot('shot-rose.png', () => {
  const d = window.__MAVISEHIR__
  const pl = d._player
  const cam = d._cam
  pl.setPosition(300, 60)
  pl.root.position.y = 0
  cam.yaw = 0
  cam.smoothYaw = 0
  cam.pitch = 0.22
  cam.smoothPitch = 0.22
  cam.distance = 3.0
  cam._initialized = false
})

// 2) Çelik mavisi (güney sıra) kule cephesi
await shot('shot-blue.png', () => {
  const d = window.__MAVISEHIR__
  const pl = d._player
  const cam = d._cam
  pl.setPosition(-560, 250)
  pl.root.position.y = 0
  cam.yaw = Math.PI * 0.5
  cam.smoothYaw = Math.PI * 0.5
  cam.pitch = 0.24
  cam.smoothPitch = 0.24
  cam.distance = 3.0
  cam._initialized = false
})

// 3) Villalar — kiremit çatılar
await shot('shot-villa.png', () => {
  const d = window.__MAVISEHIR__
  const pl = d._player
  const cam = d._cam
  pl.setPosition(-150, 120)
  pl.root.position.y = 0
  cam.yaw = Math.PI
  cam.smoothYaw = Math.PI
  cam.pitch = 0.10
  cam.smoothPitch = 0.10
  cam.distance = 4.5
  cam._initialized = false
})

// 4) Geniş açı — bloklar + villalar birlikte
await shot('shot-wide.png', () => {
  const d = window.__MAVISEHIR__
  const pl = d._player
  const cam = d._cam
  pl.setPosition(0, 260)
  pl.root.position.y = 0
  cam.yaw = 0
  cam.smoothYaw = 0
  cam.pitch = 0.30
  cam.smoothPitch = 0.30
  cam.distance = 9.0
  cam._initialized = false
})

const metrics = await page.evaluate(() => {
  const d = window.__MAVISEHIR__
  const sc = d._scene
  let meshes = 0
  let tris = 0
  sc.traverse((o) => {
    if (o.isMesh && o.geometry) {
      meshes++
      const g = o.geometry
      tris += (g.index ? g.index.count : g.attributes.position.count) / 3
    }
  })
  return {
    sceneMeshes: meshes,
    triangles: Math.round(tris),
    drawCalls: d.drawCalls,
    fps: d.fps,
    buildings: d.buildings,
    colliders: d.colliders,
    highriseHeights: [...new Set(d.highriseHeights)],
    villaHeights: [...new Set(d.villaHeights)]
  }
})

await browser.close()

console.log('\n============= GÖRSEL DOĞRULAMA =============')
console.log('Sahne mesh sayısı :', metrics.sceneMeshes)
console.log('Üçgen            :', metrics.triangles)
console.log('Çizim çağrısı    :', metrics.drawCalls)
console.log('Bina             :', metrics.buildings)
console.log('Çarpışma kutusu  :', metrics.colliders)
console.log('Kule yükseklik   :', JSON.stringify(metrics.highriseHeights))
console.log('Villa yükseklik  :', JSON.stringify(metrics.villaHeights))
console.log('Hatalar          :', errs.length ? errs.slice(0, 5) : 'YOK')
console.log('=============================================\n')

process.exit(errs.length ? 1 : 0)
