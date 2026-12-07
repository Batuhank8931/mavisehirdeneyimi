/**
 * scripts/verify.mjs — palet dağılımı + çatı kütlesi + 3/4 görünüm.
 */
import puppeteer from 'puppeteer-core'

const URL = process.argv[2] || 'http://127.0.0.1:5173/'
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  userDataDir: process.env.SMOKE_PROFILE || undefined,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  defaultViewport: { width: 1400, height: 900 }
})
const page = await browser.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(e.message))
await page.goto(URL, { waitUntil: 'networkidle0', timeout: 60000 })
await page.waitForFunction(() => !!window.__MAVISEHIR__?._collider, { timeout: 30000 })

await page.evaluate(() => {
  document.getElementById('start-overlay').classList.add('hidden')
  document.getElementById('hud').classList.remove('hidden')
})

// --- palet dağılımı ---
const pal = await page.evaluate(() => {
  const d = window.__MAVISEHIR__
  const centerZ = (d._world.bounds.zmin + d._world.bounds.zmax) / 2
  let north = 0
  let south = 0
  for (const m of d._world.buildings) {
    if (m.userData.kind !== 'highrise') continue
    const cz = m.userData.center[1]
    if (cz < centerZ) north++
    else south++
  }
  // geometri bütçesi
  let tris = 0
  let meshes = 0
  d._scene.traverse((o) => {
    if (o.isMesh && o.name && o.name.startsWith('bldg-')) {
      meshes++
      const g = o.geometry
      tris += (g.index ? g.index.count : g.attributes.position.count) / 3
    }
  })
  return { north, south, bldgMeshes: meshes, bldgTris: Math.round(tris) }
})

// --- 3/4 kule görünümü (çatı + parapet + makine dairesi) ---
await page.evaluate(() => {
  const d = window.__MAVISEHIR__
  const pl = d._player
  const cam = d._cam
  // 28 m'lik bir kuleye 55 m mesafeden çaprazdan bak
  const towers = d._world.buildings.filter(
    (m) => m.userData.kind === 'highrise' && Math.abs(m.userData.size[0] - 28) < 3
  )
  const t = towers[0]
  const [cx, cz] = t.userData.center
  pl.setPosition(cx + 30, cz + 48)
  pl.root.position.y = 0
  cam.yaw = -0.55
  cam.smoothYaw = -0.55
  cam.pitch = 0.42
  cam.smoothPitch = 0.42
  cam.distance = 7
  cam._initialized = false
})
await new Promise((r) => setTimeout(r, 1600))
await page.screenshot({ path: 'final-mass.png' })

// --- cadde seviyesi: gül + mavi sıra birlikte ---
await page.evaluate(() => {
  const d = window.__MAVISEHIR__
  const pl = d._player
  const cam = d._cam
  pl.setPosition(-330, -40)
  pl.root.position.y = 0
  cam.yaw = Math.PI * 0.78
  cam.smoothYaw = Math.PI * 0.78
  cam.pitch = 0.18
  cam.smoothPitch = 0.18
  cam.distance = 6
  cam._initialized = false
})
await new Promise((r) => setTimeout(r, 1600))
await page.screenshot({ path: 'final-street.png' })

await browser.close()
console.log('\n---- DOĞRULAMA ----')
console.log('Kule kuzey (gül kurusu):', pal.north)
console.log('Kule güney (çelik mavi):', pal.south)
console.log('Bina mesh grubu        :', pal.bldgMeshes)
console.log('Bina üçgeni            :', pal.bldgTris)
console.log('Hata                   :', errs.length ? errs.slice(0, 3) : 'YOK')
console.log('-------------------\n')
