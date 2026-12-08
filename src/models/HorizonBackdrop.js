import * as THREE from 'three'

/**
 * HorizonBackdrop.js — Mavişehir 3B / gökyüzü kubbesi + uzak ufuk dekoru
 *
 * Bu modül iki şeyi üretir:
 *   1) createCoastalSky()      → kameraya göre konumlanan prosedürel kıyı gökyüzü kubbesi
 *   2) createHorizonBackdrop() → deniz düzlemi + 4 katmanlı dağ silueti + uzak şehir şeridi
 *
 * Tüm değerler deterministiktir (kendi LCG PRNG'miz + hash tabanlı value-noise).
 * Math.random() KULLANILMAZ. Hiçbir ek dosya (doku/görsel) yüklenmez.
 *
 * Not: Tüm dekor malzemelerinde `fog: false` ve renkler SİS İLE ÖNCEDEN KARIŞTIRILMIŞTIR
 * (pre-mixed haze). Bu bilinçli bir tercihtir: sahne hangi FogExp2/Fog yoğunluğunu
 * kullanırsa kullansın ufuk ve gökyüzü okunaklı kalır.
 */

/* ══════════════════════════════════════════════════════ SABİTLER */

// world.js'teki sis rengiyle aynı (ufuk dekorunun karıştırılacağı pus rengi)
const HAZE_HEX = 0xc8cdd2

// bounds verilmezse 1. Etap oyun alanının varsayılan sınırları
const DEFAULT_BOUNDS = { xmin: 70, xmax: 443, zmin: -286, zmax: 33 }

// world.js'teki yön ışığıyla aynı yönde güneş (kuzeybatı / gün batımına yakın)
const DEFAULT_SUN_DIR = new THREE.Vector3(-420, 520, -360).normalize()

/* ══════════════════════════════ YARDIMCILAR: PRNG, HASH, VALUE NOISE */

/** Deterministik LCG PRNG (0..1). Math.random() yerine kullanılır. */
function makeRng(seed) {
  let s = (seed | 0) >>> 0
  if (s === 0) s = 0x9e3779b9
  return function next() {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

/** Tamsayı hash → 0..1 (value-noise'ın köşe değerleri için). */
function hash2i(ix, iy) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

/** 2B value-noise (bilineer, smoothstep yumuşatmalı) → 0..1 */
function valueNoise2(x, y) {
  const xi = Math.floor(x)
  const yi = Math.floor(y)
  const xf = x - xi
  const yf = y - yi
  const u = xf * xf * (3 - 2 * xf)
  const v = yf * yf * (3 - 2 * yf)
  const a = hash2i(xi, yi)
  const b = hash2i(xi + 1, yi)
  const c = hash2i(xi, yi + 1)
  const d = hash2i(xi + 1, yi + 1)
  const top = a + (b - a) * u
  const bot = c + (d - c) * u
  return top + (bot - top) * v
}

/** Çok oktavlı value-noise (fbm) → 0..1 */
function fbm2(x, y, octaves = 3) {
  let sum = 0
  let norm = 0
  let amp = 0.5
  let fx = x
  let fy = y
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise2(fx, fy) * amp
    norm += amp
    fx = fx * 2.03 + 17.3
    fy = fy * 2.03 + 9.1
    amp *= 0.5
  }
  return sum / norm
}

/** Açıyı (-PI, PI] aralığına indirger. */
function wrapAngle(a) {
  let r = a % (Math.PI * 2)
  if (r > Math.PI) r -= Math.PI * 2
  if (r <= -Math.PI) r += Math.PI * 2
  return r
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

/* ══════════════════════════════════════════════════ 1. GÖKYÜZÜ KUBBESİ */

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;

  void main() {
    // Küre yerel uzayında: normalize(position) = bakış yönü
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const SKY_FRAG = /* glsl */ `
  uniform vec3 topColor;      // zenit: derin, temiz mavi
  uniform vec3 midColor;      // orta bant: soluk camgöbeği
  uniform vec3 horizonColor;  // ufuk: sıcak kayısı / krem
  uniform vec3 sunColor;      // güneş halesi ve diski
  uniform vec3 sunDir;        // güneşe doğru birim vektör
  uniform float hazeStrength; // bulut/pus bantlarının şiddeti

  varying vec3 vDir;

  // Ucuz hash (doku yok, sinüs yok)
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  // Tek oktav value-noise
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  void main() {
    vec3 d = normalize(vDir);
    float t = clamp(d.y, 0.0, 1.0);

    // ── 1) Dikey gradyan: kayısı ufuk → soluk camgöbeği → derin zenit mavisi
    vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.20, t));
    col = mix(col, topColor, smoothstep(0.12, 0.82, t));

    // Ufuk bandında ekstra sıcaklık (gün batımına yakın saatler)
    float horizonBand = pow(1.0 - t, 5.0);
    col = mix(col, horizonColor, horizonBand * 0.42);

    // ── 2) Ufkun altında kalan kubbe kısmı: boşluk değil, pus rengi
    col = mix(col, horizonColor * 0.72, smoothstep(0.0, 0.30, -d.y));

    // ── 3) İnce yatay bulut / pus bantları (3 oktav, çok düşük kontrast, dikişsiz)
    float proj = 1.0 / (0.45 + t * 2.6);
    vec2 cp = d.xz * proj * 1.35;
    float n = vnoise(cp) * 0.62
            + vnoise(cp * 2.17 + vec2(11.3, 5.7)) * 0.27
            + vnoise(cp * 4.41 + vec2(3.1, 19.2)) * 0.11;
    float band = smoothstep(0.02, 0.26, t) * (1.0 - smoothstep(0.55, 1.0, t));
    col = mix(col, mix(col, horizonColor, 0.55), (n - 0.5) * 0.20 * band * hazeStrength);
    col *= 1.0 + (n - 0.5) * 0.05 * band;

    // ── 4) Sıcak öğleden sonra güneşi: geniş hale + dar hale + küçük parlak disk
    vec3 sdir = normalize(sunDir);
    float cosA = clamp(dot(d, sdir), -1.0, 1.0);
    float glowWide = pow(max(cosA, 0.0), 2.2) * 0.30;
    float glowTight = pow(max(cosA, 0.0), 14.0) * 0.55;
    float disc = smoothstep(0.99865, 0.99945, cosA);
    col += sunColor * (glowWide + glowTight) * hazeStrength;
    col = mix(col, sunColor * 1.45, disc);

    gl_FragColor = vec4(col, 1.0);
    // Sahne ACESFilmic + sRGB kullanıyor; kubbe de aynı hattan geçsin ki
    // ufuktaki pus zemin/sis ile birebir aynı tonda kalsın.
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

/**
 * Kıyı gökyüzü kubbesi (Ege öğleden sonrası).
 * Döndürülen mesh sahnenin merkezine DEĞİL, her karede KAMERAYA göre konumlandırılır
 * (`mesh.position.copy(camera.position)` — entegrasyon tarafında yapılır).
 *
 * @param {{ radius?: number, sunDir?: THREE.Vector3, hazeStrength?: number }} [opts]
 * @returns {THREE.Mesh} userData.uniforms === material.uniforms olan, 'sky' adlı mesh
 */
export function createCoastalSky({ radius = 2600, sunDir, hazeStrength = 1.0 } = {}) {
  const uniforms = {
    topColor: { value: new THREE.Color(0x2f6bb5) },      // zenit: derin mavi
    midColor: { value: new THREE.Color(0x9fc6dd) },      // orta: soluk camgöbeği
    horizonColor: { value: new THREE.Color(0xf6dcbb) },  // ufuk: sıcak krem / kayısı
    sunColor: { value: new THREE.Color(0xfff2d2) },      // güneş: sıcak beyaz
    sunDir: {
      value: (sunDir instanceof THREE.Vector3
        ? sunDir.clone()
        : DEFAULT_SUN_DIR.clone()).normalize()
    },
    hazeStrength: { value: hazeStrength }
  }

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    // Renk uzayı / ton eşlemesi shader içinde include ile uygulanır
    toneMapped: true
  })

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 20), material)
  mesh.name = 'sky'
  mesh.frustumCulled = false
  mesh.renderOrder = -1
  mesh.castShadow = false
  mesh.receiveShadow = false

  // Entegrasyon modülü uniform'lara buradan erişir (aynı nesne!)
  mesh.userData.uniforms = uniforms
  // Kubbeyi her karede kameraya taşı (CPU maliyeti: tek position kopyası)
  mesh.userData.followCamera = true

  return mesh
}

/* ══════════════════════════════════════ 2. UZAK UFUK DEKORU (deniz + dağ + şehir) */

/**
 * Dağ katmanları. `radius` merkezden uzaklık (m), `haze` atmosferik perspektif
 * karışım oranı (1 = tamamen pus rengi), `boost` o katmanın belirgin zirvesi,
 * `notch` ise güneşin battığı açık deniz yönünde sırtı alçaltan çentik.
 */
const RIDGE_LAYERS = [
  {
    name: 'horizon-ridge-far',
    radius: 2420, jitter: 150,
    hMin: 78, hAmp: 150, freq: 2.1,
    haze: 0.80, color: 0x9db2c6, seed: 11,
    boost: null,
    // Açık denizde ufukta yalnızca çok alçak, çok puslu bir silüet kalsın
    notch: { dir: -0.86, width: 0.62, amount: 0.55 }
  },
  {
    name: 'horizon-ridge-mid',
    radius: 2060, jitter: 120,
    hMin: 62, hAmp: 158, freq: 3.0,
    haze: 0.62, color: 0x8aa2b8, seed: 37,
    boost: null,
    notch: { dir: -0.86, width: 0.56, amount: 0.78 }
  },
  {
    name: 'horizon-ridge-near',
    radius: 1720, jitter: 100,
    hMin: 42, hAmp: 132, freq: 4.2,
    haze: 0.44, color: 0x6f8a86, seed: 63,
    boost: null,
    // Kuzeybatıda (güneş azimutu) deniz ufka kadar açık kalsın
    notch: { dir: -0.86, width: 0.50, amount: 0.88 }
  },
  {
    name: 'horizon-ridge-yamanlar',
    radius: 1330, jitter: 78,
    hMin: 38, hAmp: 142, freq: 5.1,
    haze: 0.30, color: 0x5d7a6f, seed: 89,
    // Yamanlar sırtı: kuzey / kuzeydoğu yönünde (a ≈ 0.34 rad) belirgin yükselti
    boost: { dir: 0.34, width: 0.46, amp: 236 },
    notch: { dir: -0.86, width: 0.46, amount: 0.92 }
  }
]

/**
 * Bir dağ katmanını "perde" (triangle-strip curtain) olarak kurar.
 * Taban y = -60'ta başlar; böylece zemin/demin denizle birleşimde boşluk kalmaz.
 */
function buildRidgeLayer(opts, centerX, centerZ, segments = 200) {
  const {
    name, radius, jitter, hMin, hAmp, freq, haze, color, seed, boost, notch
  } = opts

  const count = segments + 1
  const positions = new Float32Array(count * 2 * 3)
  const colors = new Float32Array(count * 2 * 3)
  const indices = new Uint32Array(segments * 6)

  const baseY = -60
  const layerColor = new THREE.Color(color)
  const hazeColor = new THREE.Color(HAZE_HEX)
  // Tepede daha az pus, tabanda daha çok pus (atmosferik perspektif)
  const topColor = layerColor.clone().lerp(hazeColor, haze)
  const botColor = layerColor.clone().lerp(hazeColor, Math.min(1, haze + 0.30))
  // Yüksek kesimlerde hafif sıcak kaya tonu (yumuşak vurgu)
  const rockColor = new THREE.Color(0x8a7b6a).lerp(hazeColor, haze * 0.7)

  let maxH = 1
  const heights = new Float32Array(count)
  const radii = new Float32Array(count)

  // 1. geçiş: yarıçap ve yükseklik profili (çember üzerinde periyodik gürültü → dikişsiz)
  for (let i = 0; i < count; i++) {
    const a = (i / segments) * Math.PI * 2
    const ca = Math.cos(a)
    const sa = Math.sin(a)

    const rj = (fbm2(ca * 2.7 + seed * 3.1, sa * 2.7 + seed * 1.7, 2) - 0.5) * jitter
    radii[i] = radius + rj

    // Sırt çizgisi: kosinüs/sinüs üzerinden örneklenen fbm → 360° boyunca sürekli
    let h = hMin + fbm2(ca * freq + seed * 5.3, sa * freq + seed * 2.9, 3) * hAmp
    if (boost) {
      const dA = wrapAngle(a - boost.dir)
      h += Math.exp(-(dA * dA) / (2 * boost.width * boost.width)) * boost.amp
    }
    // Çentik: güneşin battığı açık deniz yönünde sırtı alçalt (deniz ufku görünsün)
    if (notch) {
      const dA = wrapAngle(a - notch.dir)
      h *= 1 - Math.exp(-(dA * dA) / (2 * notch.width * notch.width)) * notch.amount
    }
    h = Math.max(h, 4)
    heights[i] = h
    if (h > maxH) maxH = h
  }

  // 2. geçiş: köşe + renk yazımı
  for (let i = 0; i < count; i++) {
    const a = (i / segments) * Math.PI * 2
    // a = 0 → kuzey (-Z), a = PI/2 → doğu (+X), a = PI → güney (+Z)
    const x = centerX + Math.sin(a) * radii[i]
    const z = centerZ - Math.cos(a) * radii[i]
    const h = heights[i]

    const p = i * 6
    positions[p] = x
    positions[p + 1] = baseY
    positions[p + 2] = z
    positions[p + 3] = x
    positions[p + 4] = baseY + h
    positions[p + 5] = z

    const rockMix = clamp01((h / maxH - 0.72) / 0.28) * 0.45
    const top = topColor.clone().lerp(rockColor, rockMix)
    colors[p] = botColor.r
    colors[p + 1] = botColor.g
    colors[p + 2] = botColor.b
    colors[p + 3] = top.r
    colors[p + 4] = top.g
    colors[p + 5] = top.b
  }

  // 3. indeksler: iki köşeli şerit → üçgenler
  for (let i = 0; i < segments; i++) {
    const b0 = i * 2
    const t0 = i * 2 + 1
    const b1 = i * 2 + 2
    const t1 = i * 2 + 3
    const q = i * 6
    indices[q] = b0
    indices[q + 1] = b1
    indices[q + 2] = t0
    indices[q + 3] = t0
    indices[q + 4] = b1
    indices[q + 5] = t1
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geo.setIndex(new THREE.BufferAttribute(indices, 1))
  geo.computeBoundingSphere()

  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    fog: false,
    depthWrite: true
  })

  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = name
  return mesh
}

/** Uzak kara pusu: zemin düzleminin bittiği yerde sert kenar / boşluk görünmesin. */
function buildFarLand(centerX, centerZ, size, y) {
  const seg = 26
  const geo = new THREE.PlaneGeometry(size, size, seg, seg)
  geo.rotateX(-Math.PI / 2)
  geo.translate(centerX, y, centerZ)

  const pos = geo.attributes.position
  const colors = new Float32Array(pos.count * 3)
  const near = new THREE.Color(0x7d8071).lerp(new THREE.Color(HAZE_HEX), 0.22)
  const far = new THREE.Color(HAZE_HEX)
  const tmp = new THREE.Color()

  for (let i = 0; i < pos.count; i++) {
    const dx = pos.getX(i) - centerX
    const dz = pos.getZ(i) - centerZ
    const d = Math.hypot(dx, dz)
    // Uzaklaştıkça pusa karış (yerel renk değişimi de hafifçe kırılır)
    const k = clamp01((d - 320) / 2000) * 0.82
    const wobble = (fbm2(dx * 0.0026 + 7.1, dz * 0.0026 + 3.4, 2) - 0.5) * 0.10
    tmp.copy(near).lerp(far, clamp01(k + wobble))
    colors[i * 3] = tmp.r
    colors[i * 3 + 1] = tmp.g
    colors[i * 3 + 2] = tmp.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))

  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = 'horizon-far-land'
  return mesh
}

/**
 * Deniz yüzeyi — kuzeybatı/batıya açılan geniş bir DAİRE DİLİMİ (ring sector).
 *
 * Neden dilim? Düz bir kuaterin köşeleri gökyüzü kubbesi yarıçapının (2600 m)
 * dışına taşardı. Dilim, merkezden 520 m'de başlar (oyun alanının çok dışında,
 * zemin düzleminin bittiği yerin ardında) ve 2380 m'de biter; yani yarıçapı
 * kubbenin altında kalır ve uzak dağ sırtının (2420 m) arkasında kaybolur.
 * Deniz y = seaLevel < 0'da durur; kara tarafında zemin düzleminin ALTINA dalar,
 * dolayısıyla oyun alanında hiç görünmez ve birleşimde kesişim olmaz.
 */
function buildSea(centerX, centerZ, seaLevel, sunDir, seed) {
  const INNER = 520    // kıyı çizgisi (harita merkezinden uzaklık, m)
  const OUTER = 2380   // denizin uzak kenarı — dağ sırtının arkasında
  // a = 0 kuzey (-Z), a = PI/2 doğu (+X), a = PI güney (+Z)
  // Körfez batıya / kuzeybatıya açılır: dilim BGB'den (a≈-144°) kuzeyin
  // hemen batısına (a≈-5°) kadar uzanır. Böylece güneybatıdaki Karşıyaka
  // şehir sırtı ve kuzeydoğudaki Yamanlar karası denize taşmaz.
  const A_START = -Math.PI * 0.80
  const A_END = -Math.PI * 0.03

  // RingGeometry XY düzleminde θ üretir: (cosθ·r, sinθ·r, 0).
  // rotateX(-90°) sonrası (x, y, z) → (x, z, -y) ⇒ dünya x = r·cosθ, z = -r·sinθ.
  // a ile eşleşme: θ = PI/2 - a ⇒ thetaStart = PI/2 - A_END, uzunluk = A_END - A_START
  const thetaStart = Math.PI / 2 - A_END
  const thetaLength = A_END - A_START

  const geo = new THREE.RingGeometry(
    INNER, OUTER, 72, 18, thetaStart, thetaLength
  )
  geo.rotateX(-Math.PI / 2)
  geo.translate(centerX, seaLevel, centerZ)

  // Güneşin yatay (azimut) yönü → parıltı şeridi bu doğrultuda uzanır
  const sLen = Math.hypot(sunDir.x, sunDir.z) || 1
  const sx = sunDir.x / sLen
  const sz = sunDir.z / sLen

  const deep = new THREE.Color(0x2e5f74)      // derin Ege mavisi
  const open = new THREE.Color(0x84adba)      // açık, puslu deniz
  const glitter = new THREE.Color(0xf1e0c4)   // güneş yansıması
  const shore = new THREE.Color(0x7f8578)     // kıyı şeridi (kara ile yumuşak geçiş)
  const haze = new THREE.Color(HAZE_HEX)

  const pos = geo.attributes.position
  const colors = new Float32Array(pos.count * 3)
  const tmp = new THREE.Color()

  for (let i = 0; i < pos.count; i++) {
    const dx = pos.getX(i) - centerX
    const dz = pos.getZ(i) - centerZ
    const d = Math.max(Math.hypot(dx, dz), 1)

    // 1) Uzun dalga boylu renk değişimi: kıyıya yakın koyu, açıkta puslu
    const k = clamp01((d - 700) / 1600) * 0.72
    const n = fbm2(dx * 0.0021 + seed * 0.7, dz * 0.0021 + seed * 1.3, 3)
    tmp.copy(deep).lerp(open, clamp01(k + (n - 0.5) * 0.14))

    // 2) Uzak kenar: pusa tamamen karış (deniz bir duvar gibi bitmesin)
    tmp.lerp(haze, clamp01((d - 1900) / 520) * 0.85)

    // 3) Güneş azimutuna doğru parıltı şeridi
    const toward = clamp01((dx * sx + dz * sz) / d)
    const glitterAmt = Math.pow(toward, 22) * (0.5 + 0.5 * n) * 0.8
    tmp.lerp(glitter, clamp01(glitterAmt))

    // 4) Kıyı geçişi: iç kenarda karaya yumuşak bağlan (sert bir halka görünmesin)
    const shoreMix = 1 - clamp01((d - INNER) / 220)
    tmp.lerp(shore, shoreMix * 0.85)

    // 5) Dilimin yan (radyal) kenarları: karaya doğru eriyerek keskin hat olmasın
    const a = Math.atan2(dx, -dz) // a = 0 → kuzey
    const edgeA = Math.min(a - A_START, A_END - a)
    const edgeMix = 1 - clamp01(edgeA / 0.30)
    tmp.lerp(shore, edgeMix * 0.9)

    colors[i * 3] = tmp.r
    colors[i * 3 + 1] = tmp.g
    colors[i * 3 + 2] = tmp.b
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geo.computeBoundingSphere()

  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.FrontSide,
    fog: false
  })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.name = 'horizon-sea'
  mesh.renderOrder = 0
  return mesh
}

/**
 * Uzak şehir şeridi (güney / güneybatı): çok sayıda küçük kutu (tek InstancedMesh)
 * + üzerlerinde minik pencere ışığı noktaları (tek Points). Hafif ve puslu.
 */
function buildCity(centerX, centerZ, seaLevel, rng, seed) {
  const COUNT = 108
  const baseY = seaLevel - 0.4
  const geo = new THREE.BoxGeometry(1, 1, 1)
  geo.translate(0, 0.5, 0) // taban y = 0 olsun, ölçek ile büyüsün

  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: false, fog: false })
  const mesh = new THREE.InstancedMesh(geo, mat, COUNT)
  mesh.name = 'horizon-city'
  mesh.renderOrder = 1

  const hazeColor = new THREE.Color(HAZE_HEX)
  const blockColor = new THREE.Color(0x5c6472)
  const dummy = new THREE.Object3D()
  const col = new THREE.Color()

  // Pencere noktaları için konum listesi
  const dots = []

  for (let i = 0; i < COUNT; i++) {
    // Güneydoğu → güney → güneybatı yayı (a: 0 = kuzey, PI = güney)
    const a = Math.PI * 0.60 + rng() * Math.PI * 0.62
    const r = 1440 + rng() * 260
    // Kümelenme: arazi parçaları arasında boşluklar olsun
    const cluster = 0.55 + 0.45 * fbm2(Math.cos(a) * 3.4 + seed * 2.2, Math.sin(a) * 3.4, 2)

    const x = centerX + Math.sin(a) * r
    const z = centerZ - Math.cos(a) * r
    const w = 14 + rng() * 18
    const d = 14 + rng() * 18
    const h = (10 + Math.pow(rng(), 1.7) * 46) * cluster

    dummy.position.set(x, baseY, z)
    dummy.rotation.set(0, a + (rng() - 0.5) * 0.5, 0)
    dummy.scale.set(w, h, d)
    dummy.updateMatrix()
    mesh.setMatrixAt(i, dummy.matrix)

    // Renk: pusla önceden karıştırılmış koyu mavi-gri (kümelenmeye göre hafif değişir)
    col.copy(blockColor).lerp(hazeColor, 0.34 + rng() * 0.22)
    mesh.setColorAt(i, col)

    // Pencere ışıkları: kutunun merkeze bakan yüzünde birkaç küçük nokta
    const tx = Math.cos(a)   // teğet yön (yatay)
    const tz = Math.sin(a)
    const inX = -Math.sin(a) // merkeze bakan yön
    const inZ = Math.cos(a)
    const dotsPerBox = 2 + Math.floor(rng() * 3)
    for (let k = 0; k < dotsPerBox; k++) {
      const fy = baseY + 4 + rng() * Math.max(h - 8, 2)
      const along = (rng() - 0.5) * w * 0.8
      dots.push(
        x + inX * (d * 0.52) + tx * along,
        fy,
        z + inZ * (d * 0.52) + tz * along
      )
    }
  }
  mesh.instanceMatrix.needsUpdate = true
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true

  // ── pencere ışıkları (tek Points çizimi) ──
  const dotGeo = new THREE.BufferGeometry()
  dotGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(dots), 3))
  const dotMat = new THREE.PointsMaterial({
    color: 0xffd9a0,
    size: 2.0,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    fog: false
  })
  const lights = new THREE.Points(dotGeo, dotMat)
  lights.name = 'horizon-city-lights'
  lights.renderOrder = 1

  return { city: mesh, lights }
}

/**
 * Uzak ufuk dekoru — deniz + dağ siluetleri + uzak şehir.
 * Konum SABİTTİR (kameraya bağlı değildir), yalnızca görseldir, çarpışması yoktur.
 *
 * @param {{ bounds?: {xmin:number,xmax:number,zmin:number,zmax:number},
 *           seaLevel?: number, seed?: number, sunDir?: THREE.Vector3 }} [opts]
 * @returns {THREE.Group} 'horizon-backdrop' adlı grup
 */
export function createHorizonBackdrop({
  bounds = DEFAULT_BOUNDS,
  seaLevel = -0.9,
  seed = 1337,
  sunDir = DEFAULT_SUN_DIR
} = {}) {
  const b = bounds || DEFAULT_BOUNDS
  const centerX = (b.xmin + b.xmax) / 2
  const centerZ = (b.zmin + b.zmax) / 2

  const group = new THREE.Group()
  group.name = 'horizon-backdrop'

  /* ── 1. Deniz (kuzeybatı / batı) ──
     Kıyı çizgisi harita merkezinden 520 m uzakta başlar ve 2380 m'de biter:
     oyun alanının çok dışında, gökyüzü kubbesinin yarıçapının altında.
     Deniz y < 0'da olduğu için kara tarafında zemin düzleminin altına dalar. */
  const sea = buildSea(centerX, centerZ, seaLevel, sunDir, seed)
  group.add(sea)

  /* ── 2. Uzak kara pusesi (zeminin bittiği yerde sert kenarı gizler) ── */
  const farLand = buildFarLand(centerX, centerZ, 5800, -1.35)
  group.add(farLand)

  /* ── 3. Dağ siluetleri: 4 derinlik katmanı, kuzey doğu ve güney çevresini sarar ── */
  for (const layer of RIDGE_LAYERS) {
    group.add(buildRidgeLayer(layer, centerX, centerZ, 200))
  }

  /* ── 4. Uzak şehir şeridi (güney / güneybatı, ufukta alçak) ── */
  const rng = makeRng(seed)
  const { city, lights } = buildCity(centerX, centerZ, seaLevel, rng, seed)
  group.add(city)
  group.add(lights)

  /* ── 5. Ortak ayarlar: çarpışma yok, gölge yok, frustum culling yok ── */
  group.traverse((child) => {
    if (!child.isMesh && !child.isPoints) return
    child.frustumCulled = false
    child.castShadow = false
    child.receiveShadow = false
  })

  // Referans bilgisi (hata ayıklama / entegrasyon kolaylığı)
  group.userData.bounds = { ...b }
  group.userData.seaLevel = seaLevel
  group.userData.seed = seed
  group.userData.center = { x: centerX, z: centerZ }

  /* ── 6. Atmosfer hedefleri ──
     Gün/gece döngüsü her karede bu referanslar üzerinden yalnızca renk
     çarpanı yazar; her karede `traverse` çağrısı YAPILMAZ. */
  group.userData.atmosphereTargets = buildAtmosphereTargets(group)

  return group
}

/* ══════════════════════════════════ 3. ATMOSFER (gün / gece tonlaması) */

/**
 * Tüm ufuk dekoru malzemeleri `vertexColors: true` + beyaz `material.color` ile
 * pişirilir. Dolayısıyla `material.color` global bir ÇARPANDIR: onu günün saatine
 * göre koyulaştırmak / tonlamak için geometriye hiç dokunmamız gerekmez.
 */
const ATMO_BASE_COLOR_KEY = '__atmoBaseColor'

/** Bir mesh'in ilk (beyaz) taban rengini bir kez hatırla — kare başına ayırma yok. */
function rememberBaseColor(obj) {
  const mat = obj && obj.material
  if (!mat || !mat.color) return null
  let base = obj.userData[ATMO_BASE_COLOR_KEY]
  if (!base) {
    base = mat.color.clone()
    obj.userData[ATMO_BASE_COLOR_KEY] = base
  }
  return base
}

/**
 * Ufuk dekorundaki çocukları isimlerine göre sınıflandırır.
 * (Yalnızca dekor kurulurken bir kez çağrılır.)
 */
function buildAtmosphereTargets(group) {
  const targets = {
    ridges: [],
    farLand: null,
    sea: null,
    cityBoxes: null,
    cityLights: null
  }
  group.traverse((child) => {
    if (!child.isMesh && !child.isPoints) return
    rememberBaseColor(child)
    const name = child.name || ''
    if (child.isPoints) {
      if (name === 'horizon-city-lights') targets.cityLights = child
      return
    }
    if (name === 'horizon-sea') targets.sea = child
    else if (name === 'horizon-far-land') targets.farLand = child
    else if (name === 'horizon-city') targets.cityBoxes = child
    else if (name.indexOf('horizon-ridge') === 0) targets.ridges.push(child)
  })
  return targets
}

// Kare başına ayırma yapmamak için modül kapsamında yazma alanları
const _atmoWork = new THREE.Color(0xffffff)
const _atmoSeaTint = new THREE.Color(0xffffff)
const ATMO_WHITE = new THREE.Color(0xffffff)
const ATMO_SEA_WARM = new THREE.Color(0xffb27a)
const ATMO_LIGHTS_DAY = new THREE.Color(0xffd9a0)
const ATMO_LIGHTS_NIGHT = new THREE.Color(0xffb45c)

/** Tek bir mesh'e tint × koyulaştırma çarpanı uygula (ayırma yok). */
function applyTint(obj, tint, k) {
  const mat = obj && obj.material
  if (!mat || !mat.color) return
  const base = rememberBaseColor(obj) || ATMO_WHITE
  _atmoWork.copy(base).multiply(tint).multiplyScalar(k)
  mat.color.copy(_atmoWork)
}

/**
 * Pişirilmiş ufuk dekorunu günün saatine göre tonlar.
 *
 * Eksik/boş seçeneklerle çağrıldığında hiçbir şey yapmaz ve hata atmaz;
 * her karede çağrılabilir (ayırma yapmaz).
 *
 * @param {THREE.Group} group createHorizonBackdrop()'un döndürdüğü grup
 * @param {{ tint?: THREE.Color, nightness?: number, sunDir?: THREE.Vector3, hazeStrength?: number }} [options]
 */
export function setBackdropAtmosphere(group, options) {
  if (!group || !group.userData) return
  const opts = options || {}

  const tint = opts.tint && opts.tint.isColor ? opts.tint : ATMO_WHITE
  let night = Number(opts.nightness)
  if (!Number.isFinite(night)) night = 0
  night = clamp01(night)
  let haze = Number(opts.hazeStrength)
  haze = Number.isFinite(haze) ? Math.max(0.1, Math.min(2.5, haze)) : 1
  const sunDir =
    opts.sunDir && Number.isFinite(opts.sunDir.y) ? opts.sunDir : null

  let targets = group.userData.atmosphereTargets
  if (!targets) {
    targets = buildAtmosphereTargets(group)
    group.userData.atmosphereTargets = targets
  }

  // Gece koyulaştırma katsayıları (0 → gündüz görünümü korunur)
  const ridgeK = 1 - night * 0.68
  const boxK = 1 - night * 0.56
  const seaK = 1 - night * 0.66

  for (let i = 0; i < targets.ridges.length; i++) {
    applyTint(targets.ridges[i], tint, ridgeK)
  }
  if (targets.farLand) applyTint(targets.farLand, tint, ridgeK * 0.95)
  if (targets.cityBoxes) applyTint(targets.cityBoxes, tint, boxK)

  // Deniz: gece koyulaşır; güneş ufka yaklaşınca yansıma sıcaklaşır.
  if (targets.sea) {
    let lowSun = 0
    if (sunDir) lowSun = clamp01(1 - sunDir.y / 0.30)
    _atmoSeaTint.copy(tint).lerp(ATMO_SEA_WARM, lowSun * 0.30 * haze)
    applyTint(targets.sea, _atmoSeaTint, seaK)
  }

  // Uzak şehir pencereleri: gece daha parlak ve daha sıcak
  const lights = targets.cityLights
  if (lights && lights.material) {
    const mat = lights.material
    if (mat.color) mat.color.copy(ATMO_LIGHTS_DAY).lerp(ATMO_LIGHTS_NIGHT, night)
    mat.opacity = Math.min(0.95, 0.42 + night * 0.50)
    mat.size = 2.0 + night * 1.0
  }
}

/* ══════════════════════════════════════════════════════ 4. YILDIZ ALANI */

/**
 * Tek bir `THREE.Points` ile deterministik yıldız alanı (üst yarıküre).
 * `material.opacity` 0'dan başlar → gündüz tamamen görünmez.
 *
 * @param {{ radius?: number, count?: number, seed?: number }} [opts]
 * @returns {THREE.Points} 'stars' adlı nokta bulutu
 */
export function createStarField({ radius = 2400, count = 900, seed = 7 } = {}) {
  const n = Math.max(1, Math.floor(Number(count)) || 1)
  const r = Number.isFinite(Number(radius)) && Number(radius) > 0 ? Number(radius) : 2400
  const rng = makeRng(Number.isFinite(Number(seed)) ? Number(seed) : 7)

  const positions = new Float32Array(n * 3)
  const colors = new Float32Array(n * 3)

  for (let i = 0; i < n; i++) {
    // y düzgün dağılımlı → küre yüzeyinde alanı düzgün dağıtır.
    // y > 0.02 → ufkun altında yıldız yok.
    const y = 0.02 + rng() * 0.98
    const phi = rng() * Math.PI * 2
    const rr = Math.sqrt(Math.max(0, 1 - y * y))
    const rad = r * (0.96 + rng() * 0.06)

    positions[i * 3] = Math.cos(phi) * rr * rad
    positions[i * 3 + 1] = y * rad
    positions[i * 3 + 2] = Math.sin(phi) * rr * rad

    // Parlaklık + hafif sıcak/soğuk renk değişimi (deterministik)
    const bright = 0.55 + rng() * 0.45
    const warmShift = rng() * 0.18
    colors[i * 3] = clamp01(bright + warmShift * 0.35)
    colors[i * 3 + 1] = clamp01(bright - warmShift * 0.10)
    colors[i * 3 + 2] = clamp01(bright - warmShift * 0.45)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geo.computeBoundingSphere()

  const mat = new THREE.PointsMaterial({
    color: 0xffffff,
    vertexColors: true,
    size: 1.6,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0, // gündüz görünmez — döngü gece değerini yazar
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
    toneMapped: false
  })

  const stars = new THREE.Points(geo, mat)
  stars.name = 'stars'
  stars.frustumCulled = false
  stars.renderOrder = -1
  stars.castShadow = false
  stars.receiveShadow = false
  stars.visible = false

  return stars
}
