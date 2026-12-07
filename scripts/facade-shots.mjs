/**
 * scripts/facade-shots.mjs — cephe yakın plan doğrulama.
 * Kule cephesine dik, bina DIŞINDAN bakar.
 */
import puppeteer from 'puppeteer-core'

const URL = process.argv[2] || 'http://127.0.0.1:5173/'
const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  userDataDir: process.env.SMOKE_PROFILE || undefined,
  args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  defaultViewport: { width: 1200, height: 900 }
})
const page = await browser.newPage()
const errs = []
page.on('pageerror', (e) => errs.push(e.message))
await page.goto(URL, { waitUntil: 'networkidle0', timeout: 60000 })
await page.waitForFunction(() => !!window.__MAVISEHIR__?._collider, { timeout: 30000 })

await page.evaluate(() => {
  document.getElementById('start-overlay').classList.add('hidden')
  document.getElementById('hud').classList.add('hidden')
})

/**
 * Belirli bir bina merkezinin dışına ışınlanır, kamerayı cepheye çevirir.
 * @param {number} dz  binadan uzaklık (Z yönü)
 */
async function facadeShot(file, pick, dz, camPitch, camDist) {
  const info = await page.evaluate(
    ({ pick, dz, camPitch, camDist }) => {
      const d = window.__MAVISEHIR__
      const coll = d._collider
      const cam = d._cam
      const pl = d._player

      // İstenen türde, gerçek Pamukkale kulesi ölçüsüne (~28 m) en yakın binayı bul
      const reg = d._world.buildings.filter((m) => m.userData.kind === pick)
      let best = null
      for (const m of reg) {
        const [cx, cz] = m.userData.center
        const [w, dd] = m.userData.size
        // hedef genişlik: kule 28 m, villa 12 m
        const target = pick === 'villa' ? 12 : 28
        const score = Math.abs(w - target) + Math.abs(dd - target) * 0.4
        if (!best || score < best.score) {
          best = { score, cx, cz, w, dd, h: m.userData.height }
        }
      }
      if (!best) return null

      // Binanın DIŞINA, +Z yönünde ışınlan
      const standZ = best.cz + best.dd / 2 + dz
      pl.setPosition(best.cx, standZ)
      pl.root.position.y = 0
      pl.hVel.x = 0
      pl.hVel.z = 0

      // Kamera kuzeye (cepheye) baksın → yaw = 0 (-Z ileri)
      cam.yaw = 0
      cam.smoothYaw = 0
      cam.pitch = camPitch
      cam.smoothPitch = camPitch
      cam.distance = camDist
      cam._initialized = false

      return {
        building: best,
        stand: [Math.round(best.cx), Math.round(standZ)],
        insideBuilding: coll.hits(best.cx, standZ, 0.34)
      }
    },
    { pick, dz, camPitch, camDist }
  )
  await new Promise((r) => setTimeout(r, 1500))
  await page.screenshot({ path: file })
  return info
}

const hi = await facadeShot('facade-highrise.png', 'highrise', 34, 0.13, 6)
const vi = await facadeShot('facade-villa.png', 'villa', 16, 0.10, 5)

console.log('Kule  :', JSON.stringify(hi))
console.log('Villa :', JSON.stringify(vi))
console.log('Hatalar:', errs.length ? errs.slice(0, 4) : 'YOK')

await browser.close()
