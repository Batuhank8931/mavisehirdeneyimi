/**
 * scripts/smoke-test.mjs — gerçek Chrome'da çalışma zamanı doğrulaması.
 *
 * Opsiyonel geliştirici aracıdır; `puppeteer-core` proje bağımlılığı
 * DEĞİLDİR. Çalıştırmak için:
 *
 *   npm install --no-save puppeteer-core
 *   npm run dev
 *   node scripts/smoke-test.mjs http://127.0.0.1:5173/
 *
 * Kontroller:
 *   - sayfa yükleniyor mu, konsol hatası var mı
 *   - WebGL bağlamı kuruldu mu, sahnede kaç nesne var
 *   - bina / yol / park sayıları sahneye girdi mi
 *   - bina yükseklikleri spec'e uyuyor mu (48-50 m / 7.5 m)
 *   - karakter + kamera + mini-map çalışıyor mu (hareket simülasyonu)
 *   - kare hızı / çizim çağrısı
 */
import puppeteer from 'puppeteer-core'

const URL = process.argv[2] || 'http://127.0.0.1:5173/'
const CHROME = process.env.SMOKE_CHROME ||
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'

const errors = []
const logs = []

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  userDataDir: process.env.SMOKE_PROFILE || undefined,
  args: [
    '--no-sandbox',
    '--enable-unsafe-swiftshader',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--window-size=1280,800'
  ],
  defaultViewport: { width: 1280, height: 800 }
})

const page = await browser.newPage()

page.on('console', (m) => {
  const t = m.text()
  logs.push(`[${m.type()}] ${t}`)
  if (m.type() === 'error') errors.push(t)
})
page.on('pageerror', (e) => errors.push('PAGEERROR: ' + e.message))
page.on('requestfailed', (r) =>
  errors.push('REQFAIL: ' + r.url() + ' ' + (r.failure()?.errorText || ''))
)

await page.goto(URL, { waitUntil: 'networkidle0', timeout: 60000 })

await page.waitForFunction(
  () => !!window.__MAVISEHIR__ && !!window.__MAVISEHIR__._collider,
  { timeout: 30000 }
)

/* ---- sahne ölçümleri ---- */
const probe = await page.evaluate(() => {
  const d = window.__MAVISEHIR__
  return {
    hasDiag: !!d,
    buildings: d.buildings ?? 0,
    roads: d.roads ?? 0,
    parks: d.parks ?? 0,
    colliders: d.colliders ?? 0,
    meshCount: d.meshCount ?? 0,
    highriseHeights: d.highriseHeights ?? [],
    villaHeights: d.villaHeights ?? [],
    kinds: d.kinds ?? {},
    spawn: d.spawn ?? null,
    webgl: d.webgl ?? null
  }
})

/* ---- oyunu başlat + hareket simüle et ---- */
await page.evaluate(() => {
  document.getElementById('start-overlay').classList.add('hidden')
  document.getElementById('hud').classList.remove('hidden')
})

const motion = await page.evaluate(async () => {
  const d = window.__MAVISEHIR__
  if (!d || !d.simulate) return null
  const before = { ...d.getPlayerState() }
  d.simulate({ forward: 1, strafe: 0, running: false }, 1200)
  await new Promise((r) => setTimeout(r, 1300))
  const afterWalk = { ...d.getPlayerState() }
  d.simulate({ forward: 1, strafe: 0, running: true }, 1200)
  await new Promise((r) => setTimeout(r, 1300))
  const afterRun = { ...d.getPlayerState() }
  d.simulate({ forward: 0, strafe: 0, running: false }, 10)
  return { before, afterWalk, afterRun }
})

await new Promise((r) => setTimeout(r, 1200))

const afterProbe = await page.evaluate(() => {
  const d = window.__MAVISEHIR__ || {}
  return {
    drawCalls: d.drawCalls ?? null,
    triangles: d.triangles ?? null,
    fps: d.fps ?? null,
    minimapDrawn: d.minimapDrawn ?? false,
    camState: d._cam
      ? {
          dist: +d._cam._curDist.toFixed(2),
          camY: +d._cam.pos.y.toFixed(2)
        }
      : null
  }
})

await page.screenshot({ path: 'smoke-play.png' })
await browser.close()

/* ------------------------------- rapor ------------------------------- */
console.log('\n================ SMOKE TEST RAPORU ================')
console.log('URL                :', URL)
console.log('WebGL              :', probe.webgl ?? 'bilinmiyor')
console.log('Binalar            :', probe.buildings, JSON.stringify(probe.kinds))
console.log('Yollar             :', probe.roads)
console.log('Parklar            :', probe.parks)
console.log('Çarpışma kutusu    :', probe.colliders)
console.log('Yüksek blok (m)    :', JSON.stringify([...new Set(probe.highriseHeights)]))
console.log('Villa (m)          :', JSON.stringify([...new Set(probe.villaHeights)]))
console.log('Spawn              :', JSON.stringify(probe.spawn))
if (motion) {
  const w = Math.hypot(
    motion.afterWalk.x - motion.before.x,
    motion.afterWalk.z - motion.before.z
  )
  const r = Math.hypot(
    motion.afterRun.x - motion.afterWalk.x,
    motion.afterRun.z - motion.afterWalk.z
  )
  console.log(`Yürüme / koşma     : ${w.toFixed(2)} m / ${r.toFixed(2)} m`)
  console.log(`Koşu oranı         : ${(r / (w || 1)).toFixed(2)}`)
}
console.log('Kamera mesafe/Y    :', JSON.stringify(afterProbe.camState))
console.log('Çizim / üçgen      :', afterProbe.drawCalls, '/', afterProbe.triangles)
console.log('FPS (yazılım GPU)  :', afterProbe.fps)
console.log('Mini-map           :', afterProbe.minimapDrawn ? 'OK' : 'YOK')
console.log('\n--- Konsol hataları ---')
if (errors.length === 0) console.log('YOK')
else errors.slice(0, 20).forEach((e) => console.log('  ! ' + e))
console.log('===================================================\n')

process.exit(errors.length ? 1 : 0)
