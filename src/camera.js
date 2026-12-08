/**
 * camera.js — omuz kamerası (GTA tarzı).
 *
 * • PointerLock ile 360° yaw/pitch
 * • Yumuşak takip: kare hızından bağımsız üstel sönümleme (spring-damper
 *   karakteri). Açık Euler yayı yerine kararlı biçim kullanılır:
 *     k = 1 - exp(-omega * dt)
 *   Böylece düşük FPS'te bile kamera ıraksamaz.
 * • Tekerlek ile zoom (mesafe + hafif FOV)
 * • Bina çarpışmasında kamera duvara yaklaşır
 * • "Game feel": yürüyüş fazına kilitli head-bob (dikey sekme + yatay salınım +
 *   çok küçük roll) ve koşarken ek FOV genişlemesi. Bob, son konuma EKLENİR ve
 *   roll lookAt'ten SONRA uygulanır; böylece lookAt davranışı bozulmaz.
 */

import * as THREE from 'three'

const UP = new THREE.Vector3(0, 1, 0)

/** 0..1 aralığına sıkıştır. */
function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

/** Yumuşak (smoothstep) geçiş — 0..1 → 0..1. */
function smoothstep01(v) {
  const t = clamp01(v)
  return t * t * (3 - 2 * t)
}

export class ShoulderCamera {
  constructor(camera) {
    this.camera = camera

    // --- bakış ---
    this.yaw = 0
    this.pitch = -0.06
    this.minPitch = -1.15
    this.maxPitch = 1.05
    this.sensitivity = 0.0022

    // --- omuz / mesafe ---
    this.shoulder = 0.62
    this.pivotHeight = 1.55
    this.distance = 3.4
    this.minDistance = 2.0
    this.maxDistance = 9.0
    this.zoomStep = 0.5

    // --- durum ---
    this.smoothYaw = this.yaw
    this.smoothPitch = this.pitch
    this.pos = new THREE.Vector3()
    this.lookAt = new THREE.Vector3()
    this._curDist = this.distance
    this._initialized = false

    // --- his (head-bob / sprint FOV) ---
    // bobAmount: 0 yapılırsa bob tamamen kapanır (ayar/erişilebilirlik için).
    this.bobAmount = 1
    this.sprintFovBoost = 5 // koşarken ek FOV (derece)
    this._bobFade = 0 // 0..1 — bob'un yumuşak açılıp kapanması
    this._bobY = 0 // filtrelenmiş dikey bob ofseti (m)
    this._sway = 0 // filtrelenmiş yatay salınım ofseti (m)
    this._roll = 0 // uygulanan son roll (radyan)

    // geçiciler
    this._dir = new THREE.Vector3()
    this._pivot = new THREE.Vector3()
    this._target = new THREE.Vector3()
    this._camPos = new THREE.Vector3()
    this._axisZ = new THREE.Vector3(0, 0, 1)
    this._rollQuat = new THREE.Quaternion()
  }

  /** Tekerlek girdisi. */
  zoom(delta) {
    if (!delta) return
    this.distance = THREE.MathUtils.clamp(
      this.distance + delta * this.zoomStep,
      this.minDistance,
      this.maxDistance
    )
  }

  /** Fare deltası. */
  look(dx, dy) {
    this.yaw -= dx * this.sensitivity
    this.pitch = THREE.MathUtils.clamp(
      this.pitch - dy * this.sensitivity,
      this.minPitch,
      this.maxPitch
    )
  }

  /** Kare hızından bağımsız üstel yaklaşma katsayısı. */
  static _k(omega, dt) {
    return 1 - Math.exp(-omega * Math.min(dt, 0.1))
  }

  /**
   * @param {number} dt
   * @param {THREE.Vector3} playerPos  karakterin ayak konumu (y = zemin)
   * @param {import('./collision.js').Collider} collider
   * @param {{speed01?:number, sprintFactor?:number, gaitPhase?:number, onGround?:boolean}} [feel]
   *        Hareket hissi (opsiyonel). Verilmezse eski davranış aynen korunur.
   */
  update(dt, playerPos, collider, feel) {
    if (!(dt > 0)) dt = 1 / 60

    // --- his girdisini güvenli biçimde oku (eksik alan → 0 / true) ---
    const speed01 = Number.isFinite(feel?.speed01) ? clamp01(feel.speed01) : 0
    const sprint01 = Number.isFinite(feel?.sprintFactor) ? clamp01(feel.sprintFactor) : 0
    const gait = Number.isFinite(feel?.gaitPhase) ? feel.gaitPhase : 0
    const grounded = feel?.onGround === undefined ? true : !!feel.onGround

    /* ---- açıları yumuşat ---- */
    const kAng = ShoulderCamera._k(30, dt)
    this.smoothYaw += (this.yaw - this.smoothYaw) * kAng
    this.smoothPitch += (this.pitch - this.smoothPitch) * kAng

    /* ---- yön vektörü ---- */
    const cp = Math.cos(this.smoothPitch)
    const sp = Math.sin(this.smoothPitch)
    const cy = Math.cos(this.smoothYaw)
    const sy = Math.sin(this.smoothYaw)

    // three.js'te yaw = 0 → ileri -Z
    this._dir.set(-sy * cp, sp, -cy * cp).normalize()

    /* ---- pivot: omuz hizası (karakterin sağına kaydırılmış) ---- */
    const pivot = this._pivot.set(
      playerPos.x,
      playerPos.y + this.pivotHeight,
      playerPos.z
    )
    pivot.x += cy * this.shoulder
    pivot.z += -sy * this.shoulder

    /* ---- engel kontrolü: kamerayı duvarın önünde tut ---- */
    let wantDist = this.distance
    if (collider) {
      const clear = this._clearDistance(pivot, this._dir, this.distance, collider)
      wantDist = Math.min(this.distance, clear)
    }

    /* ---- mesafe yumuşatması (daralma hızlı, açılma yavaş) ---- */
    const shrink = wantDist < this._curDist
    const kDist = ShoulderCamera._k(shrink ? 26 : 5, dt)
    this._curDist += (wantDist - this._curDist) * kDist

    /* ---- hedef konum ---- */
    const target = this._target
      .copy(pivot)
      .addScaledVector(this._dir, -this._curDist)

    // Kamerayı zeminin altına sokma
    if (target.y < 0.35) target.y = 0.35

    /* ---- konum / bakış yumuşatması ---- */
    const firstUpdate = !this._initialized
    if (firstUpdate) {
      this.pos.copy(target)
      this.lookAt.copy(pivot)
      this._initialized = true
      // bob sönümü ilk karede sıfırdan başlar → ani zıplama yok
      this._bobFade = 0
    } else {
      const kPos = ShoulderCamera._k(16, dt)
      const kLook = ShoulderCamera._k(20, dt)
      this.pos.lerp(target, kPos)
      this.lookAt.lerp(pivot, kLook)
    }

    /* ---- HEAD-BOB: yürüyüş fazına kilitli, durunca/havada sıfır ---- */
    // fade: hız var VE yerde → 1; aksi halde 0. Tek yönlü (monoton) yaklaşma:
    // üstel sönüm aşamaz/salınmaz, bu yüzden clamp01 ile kilitlenir.
    const bobBand = clamp01((speed01 - 0.06) / 0.5) // çok yavaş hızda henüz yok
    const bobTarget = grounded ? bobBand : 0
    this._bobFade += (bobTarget - this._bobFade) * ShoulderCamera._k(9, dt)
    this._bobFade = clamp01(this._bobFade)
    if (firstUpdate) this._bobFade = 0

    const bobScale = Number.isFinite(this.bobAmount) ? clamp01(this.bobAmount) : 1
    const bobAmt = this._bobFade * bobScale
    const p = gait
    // Amplitüdler eski değerlerin ~%38'i (kullanıcı: "sallanma çok şiddetli").
    // dikey: adım başına bir kez → TEK temiz sin(2p) eğrisi; abs() yok, bu yüzden
    // sıfır geçişlerinde sivri uç (cusp) oluşmaz → titreşim hissi yok.
    const bobYraw = Math.sin(p * 2) * (0.0062 + 0.0088 * sprint01) * bobAmt
    // yatay: adım başına bir salınım (kameranın sağ ekseni boyunca)
    const swayRaw = Math.sin(p) * (0.0032 + 0.0024 * sprint01) * bobAmt
    // roll: çok küçük (~0.14°–0.24°) — zar zor fark edilir
    const rollTarget = -Math.sin(p) * (0.0026 + 0.0017 * sprint01) * bobAmt

    // Ek yumuşatma: nihai ofsetler de düşük geçiren filtreden geçer. Düzensiz kare
    // süreleri (kare atlaması) görünür bir sarsıntıya dönüşemez.
    // İlk karede sıfırdan başlar → açılışta zıplama yok.
    const kBob = ShoulderCamera._k(20, dt)
    if (firstUpdate) {
      this._bobY = 0
      this._sway = 0
      this._roll = 0
    } else {
      this._bobY += (bobYraw - this._bobY) * kBob
      this._sway += (swayRaw - this._sway) * kBob
    }
    this._roll += (rollTarget - this._roll) * ShoulderCamera._k(14, dt)
    // güvenlik: dt/veri ne olursa olsun NaN sızmasın
    if (!Number.isFinite(this._bobY)) this._bobY = 0
    if (!Number.isFinite(this._sway)) this._sway = 0
    if (!Number.isFinite(this._roll)) this._roll = 0

    /* ---- uygula ---- */
    const camPos = this._camPos.copy(this.pos)
    // sağ eksen: yaw'a dik, yatay
    camPos.x += cy * this._sway
    camPos.z += -sy * this._sway
    camPos.y += this._bobY
    // bob kamerayı zeminin altına itmesin (mevcut 0.35 tabanı korunur)
    if (camPos.y < 0.35) camPos.y = 0.35
    this.camera.position.copy(camPos)

    // Kamera bakış noktasına çok yaklaşırsa lookAt kararsızlaşır (roll).
    const toLook = this._dir.copy(this.lookAt).sub(camPos)
    if (toLook.lengthSq() < 1e-4) {
      toLook.copy(this._dir)
    }
    this.camera.up.copy(UP)
    this.camera.lookAt(this.lookAt)

    // lookAt yönelimi kurduktan SONRA view ekseni etrafında çok küçük roll.
    // (lookAt'i bozmamak için quaternion'ı yerel Z ekseninde çarpıyoruz.)
    if (this._roll !== 0) {
      this._rollQuat.setFromAxisAngle(this._axisZ, this._roll)
      this.camera.quaternion.multiply(this._rollQuat)
      this.camera.updateMatrixWorld()
    }

    /* ---- FOV: zoom'a bağlı temel + koşuda ek genişleme ---- */
    const t = (this.distance - this.minDistance) / (this.maxDistance - this.minDistance)
    const baseFov = THREE.MathUtils.lerp(62, 74, THREE.MathUtils.clamp(t, 0, 1))
    // smoothstep eğrisiyle yumuşak koşu genişlemesi
    const targetFov = baseFov + smoothstep01(sprint01) * this.sprintFovBoost
    const prevFov = this.camera.fov
    this.camera.fov += (targetFov - prevFov) * ShoulderCamera._k(8, dt)
    if (!(this.camera.fov > 1)) this.camera.fov = targetFov // güvenlik
    // sadece anlamlı değişimde projeksiyonu yenile
    if (Math.abs(this.camera.fov - prevFov) > 1e-3) {
      this.camera.updateProjectionMatrix()
    }
  }

  /**
   * Pivot'tan geriye doğru, binalara çarpmadan gidilebilecek mesafe.
   */
  _clearDistance(pivot, dir, maxDist, collider) {
    const step = 0.25
    const r = 0.42
    for (let d = step; d <= maxDist; d += step) {
      const px = pivot.x - dir.x * d
      const py = pivot.y - dir.y * d
      const pz = pivot.z - dir.z * d
      if (py < 0.4) return Math.max(this.minDistance, d - step)
      if (collider.hitsAt(px, pz, r, py)) {
        return Math.max(this.minDistance, d - step)
      }
    }
    return maxDist
  }
}
