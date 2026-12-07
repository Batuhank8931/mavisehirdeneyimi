/**
 * scripts/final-shots.mjs — son doğrulama kareleri.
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
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()) })
await page.goto(URL, { waitUntil: 'networkidle0', timeout: 60000 })
await page.waitForFunction(() => !!window.__MAVISEHIR__?._collider, { timeout: 30000 })

await page.evaluate(() => {
  document.getElementById('start-overlay').classList.add('hidden')
  document.getElementById('hud').classList.remove('hidden')
})

async function shot(file, fn) {
  await page.evaluate(fn)
  await new Promise((r) => setTimeout(r, 1600))
  await page.screenshot({ path: file })
}

// 1) Villa sırası — kiremit çatılar net görünsün (gerçek villa ölçeği)
await shot('f-villa.png', () => {
  const d = window.__MAVISEHIR__
  const pl = d._player
  const cam = d._cam
  const vs = d._world.buildings
    .filter((m) => m.userData.kind === 'villa')
    .sort((a, b) => {
      const sa = Math.abs(a.userData.size[0] - 12) + Math.abs(a.userData.size[1] - 14)
      const sb = Math.abs(b.userData.size[0] - 12) + Math.abs(b.userData.size[1] - 14)
      return sa - sb
    })
  const t = vs[0]
  const [cx, cz] = t.userData.center
  pl.setPosition(cx + 22, cz + 22)
  pl.root.position.y = 0
  cam.yaw = Math.PI * 0.75
  cam.smoothYaw = Math.PI * 0.75
  cam.pitch = 0.16
  cam.smoothPitch = 0.16
  cam.distance = 7.0
  cam._initialized = false
})

// 2) Kuzey (gül kurusu) sıra
await shot('f-rose.png', () => {
  const d = window.__MAVISEHIR__
  const pl = d._player
  const cam = d._cam
  const centerZ = (d._world.bounds.zmin + d._world.bounds.zmax) / 2
  const ts = d._world.buildings.filter(
    (m) => m.userData.kind === 'highrise' && m.userData.center[1] < centerZ
  )
  const t = ts[0]
  const [cx, cz] = t.userData.center
  pl.setPosition(cx, cz + 52)
  pl.root.position.y = 0
  cam.yaw = 0
  cam.smoothYaw = 0
  cam.pitch = 0.30
  cam.smoothPitch = 0.30
  cam.distance = 6
  cam._initialized = false
})

// 3) Güney (çelik mavisi) sıra — gerçek Pamukkale kulesi ölçeğinde
await shot('f-blue.png', () => {
  const d = window.__MAVISEHIR__
  const pl = d._player
  const cam = d._cam
  const centerZ = (d._world.bounds.zmin + d._world.bounds.zmax) / 2
  const ts = d._world.buildings
    .filter((m) => m.userData.kind === 'highrise' && m.userData.center[1] > centerZ)
    .sort((a, b) => {
      const sa = Math.abs(a.userData.size[0] - 28) + Math.abs(a.userData.size[1] - 28)
      const sb = Math.abs(b.userData.size[0] - 28) + Math.abs(b.userData.size[1] - 28)
      return sa - sb
    })
  const t = ts[0]
  const [cx, cz] = t.userData.center
  pl.setPosition(cx, cz + 46)
  pl.root.position.y = 0
  cam.yaw = 0
  cam.smoothYaw = 0
  cam.pitch = 0.30
  cam.smoothPitch = 0.30
  cam.distance = 6
  cam._initialized = false
})

const m = await page.evaluate(() => {
  const d = window.__MAVISEHIR__
  return {
    drawCalls: d.drawCalls,
    fps: d.fps,
    buildings: d.buildings,
    colliders: d.colliders
  }
})

await browser.close()
console.log('\nSon durum:', JSON.stringify(m))
console.log('Hatalar  :', errs.length ? errs.slice(0, 4) : 'YOK')
