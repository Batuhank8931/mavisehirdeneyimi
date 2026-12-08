/**
 * player.js — eklemli insan karakteri.
 *
 * Hiyerarşi:  root → pelvis → torso → head
 *                            → upperArm → lowerArm (L/R)
 *                            → upperLeg → lowerLeg (L/R)
 *
 * Animasyon: yürüme/koşma hızına bağlı sinüs tabanlı kol-bacak sallanması,
 * zıplarken bacakların toplanması, dururken nefes alma.
 *
 * "Game feel" notları:
 * - Hızlanma ve yavaşlama AYRI zaman sabitleriyle, üstel sönümlemeyle
 *   (1 - exp(-rate * dt)) yapılır → kare hızından bağımsız, ağırlıklı duruş.
 * - Kamera için dışa açılan yeni değerler: sprintFactor (0..1), speed01 (0..1),
 *   gaitPhase (=== phase). Kamera FOV genişlemesi ve head-bob bunları kullanır.
 */

import * as THREE from 'three'

const SKIN = 0xc99877
const SHIRT = 0x2c3e50
const SHIRT_DARK = 0x22303f
const PANTS = 0x2f3a44
const SHOES = 0x1a1d21
const HAIR = 0x2a1f19

const TORSO_H = 0.62
const HEAD_R = 0.115

// --- hareket "hissi" sabitleri ---
const MAX_DT = 0.1          // dt sıçramalarına karşı iç sınır (saniye)
const WALK = 6.6            // yürüme (m/s)   — kullanıcı isteğiyle yüksek kalsın
const RUN = 12.5            // koşma  (m/s)
const ACCEL_RATE = 26       // hızlanma zaman sabiti (1/s) — çabuk
const DECEL_RATE = 12       // yavaşlama zaman sabiti (1/s) — biraz daha ağır
const AIR_RATE = 4.5        // havada kontrol
const TURN_RATE = 12        // karakterin dönüş hızı
const GAIT_RAMP = 10        // yürüyüş genliğinin açılma hızı
const GAIT_REST = 7         // dururken yürüyüş genliğinin sönme hızı
const GRAVITY = -24
const JUMP_V = 8.4
const PELVIS_Y = 0.92       // pelvis dinlenme yüksekliği (görsel) — çarpışmayı etkilemez
const LAND_CROUCH = 0.06    // inişte pelvis çökmesi (m, sadece görsel)

export class Player {
  constructor() {
    this.root = new THREE.Group()
    this.root.name = 'player'

    this.pos = new THREE.Vector3(0, 0, 0)
    this.velocityY = 0
    this.onGround = true
    this.facing = 0 // yaw (radyan)
    this.radius = 0.34
    this.eyeHeight = 1.62

    // animasyon durumu
    this.phase = 0
    this.speedFactor = 0
    this.speed01 = 0        // hız hissi: 0..1 (RUN'a göre normalize, yumuşatılmış)
    this.sprintFactor = 0   // 0..1 koşu karışımı (kamera FOV'u bununla genişler)

    // yatay hız her zaman var olsun (main.js doğrudan okuyor/yazıyor)
    this.hVel = { x: 0, z: 0 }

    // iç durum (dışa açık değil)
    this._gaitAmp = 0        // yürüyüş genliği 0..1 — dururken yumuşakça söner
    this._airLean = 0        // havada öne yatma miktarı 0..1
    this._landCrouch = 0     // iniş çökmesi (m) — sadece pelvis'i etkiler

    this._build()
  }

  _mat(color, rough = 0.85) {
    return new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.0 })
  }

  _build() {
    const torsoMat = this._mat(SHIRT)
    const torsoDarkMat = this._mat(SHIRT_DARK)
    const skinMat = this._mat(SKIN, 0.7)
    const pantsMat = this._mat(PANTS, 0.9)
    const shoeMat = this._mat(SHOES, 0.6)
    const hairMat = this._mat(HAIR, 0.75)

    // ---- pelvis (kalça) ----
    this.pelvis = new THREE.Group()
    this.pelvis.position.y = PELVIS_Y
    this.root.add(this.pelvis)

    const hips = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.22), pantsMat)
    hips.position.y = -0.04
    hips.castShadow = true
    this.pelvis.add(hips)

    // ---- torso ----
    this.torso = new THREE.Group()
    this.torso.position.y = 0.08
    this.pelvis.add(this.torso)

    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.4, TORSO_H, 0.25), torsoMat)
    chest.position.y = TORSO_H / 2
    chest.castShadow = true
    this.torso.add(chest)

    // omuz bandı
    const shoulder = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.12, 0.27), torsoDarkMat)
    shoulder.position.y = TORSO_H - 0.05
    shoulder.castShadow = true
    this.torso.add(shoulder)

    // ---- boyun + kafa ----
    this.neck = new THREE.Group()
    this.neck.position.y = TORSO_H + 0.02
    this.torso.add(this.neck)

    const neckMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.08, 8), skinMat)
    neckMesh.position.y = 0.03
    this.neck.add(neckMesh)

    this.head = new THREE.Group()
    this.head.position.y = 0.05 + HEAD_R
    this.neck.add(this.head)

    const skull = new THREE.Mesh(new THREE.SphereGeometry(HEAD_R, 16, 12), skinMat)
    skull.scale.set(0.92, 1.05, 0.95)
    skull.castShadow = true
    this.head.add(skull)

    const hair = new THREE.Mesh(new THREE.SphereGeometry(HEAD_R * 1.03, 16, 12), hairMat)
    hair.scale.set(0.95, 0.78, 0.98)
    hair.position.y = 0.035
    hair.castShadow = true
    this.head.add(hair)

    // ---- kollar ----
    const armGeoUpper = new THREE.BoxGeometry(0.105, 0.3, 0.11)
    const armGeoLower = new THREE.BoxGeometry(0.095, 0.28, 0.1)

    this.arms = {}
    for (const side of ['L', 'R']) {
      const sign = side === 'L' ? -1 : 1

      const shoulderJoint = new THREE.Group()
      shoulderJoint.position.set(sign * 0.245, TORSO_H - 0.07, 0)
      this.torso.add(shoulderJoint)

      const upper = new THREE.Mesh(armGeoUpper, torsoMat)
      upper.position.y = -0.15
      upper.castShadow = true
      shoulderJoint.add(upper)

      const elbow = new THREE.Group()
      elbow.position.y = -0.3
      shoulderJoint.add(elbow)

      const lower = new THREE.Mesh(armGeoLower, skinMat)
      lower.position.y = -0.14
      lower.castShadow = true
      elbow.add(lower)

      // el
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.11, 0.09), skinMat)
      hand.position.y = -0.29
      hand.castShadow = true
      elbow.add(hand)

      this.arms[side] = { shoulder: shoulderJoint, elbow }
    }

    // ---- bacaklar ----
    const legGeoUpper = new THREE.BoxGeometry(0.135, 0.42, 0.15)
    const legGeoLower = new THREE.BoxGeometry(0.12, 0.4, 0.13)

    this.legs = {}
    for (const side of ['L', 'R']) {
      const sign = side === 'L' ? -1 : 1

      const hipJoint = new THREE.Group()
      hipJoint.position.set(sign * 0.105, -0.13, 0)
      this.pelvis.add(hipJoint)

      const upper = new THREE.Mesh(legGeoUpper, pantsMat)
      upper.position.y = -0.21
      upper.castShadow = true
      hipJoint.add(upper)

      const knee = new THREE.Group()
      knee.position.y = -0.42
      hipJoint.add(knee)

      const lower = new THREE.Mesh(legGeoLower, pantsMat)
      lower.position.y = -0.2
      lower.castShadow = true
      knee.add(lower)

      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.09, 0.24), shoeMat)
      foot.position.set(0, -0.41, 0.035)
      foot.castShadow = true
      knee.add(foot)

      this.legs[side] = { hip: hipJoint, knee }
    }

    // başlangıç: kollar hafif dışa dönük
    this.arms.L.shoulder.rotation.z = 0.08
    this.arms.R.shoulder.rotation.z = -0.08
  }

  /** Konumu doğrudan ayarlar. */
  setPosition(x, z) {
    this.pos.x = x
    this.pos.z = z
    this.root.position.set(x, 0, z)
  }

  /**
   * @param {number} dt
   * @param {{forward:number,strafe:number}} axis
   * @param {boolean} running
   * @param {boolean} jump
   * @param {number} yaw  kameranın yatay açısı — hareket bu yöne göre
   */
  update(dt, axis, running, jump, yaw) {
    // dt'yi içeride sınırla: sekmeden dönüş / takılma sonrası büyük dt
    // fiziği ve animasyonu patlatmasın. Geçersiz dt → 0 (hiç ilerleme yok).
    const d = Number.isFinite(dt) && dt > 0 ? Math.min(dt, MAX_DT) : 0

    const target = running ? RUN : WALK

    // Girdiyi sayısallaştır: eksik/geçersiz alan NaN'ı tüm fiziğe yaymasın.
    const fwd = Number.isFinite(axis?.forward) ? axis.forward : 0
    const str = Number.isFinite(axis?.strafe) ? axis.strafe : 0
    const camYaw = Number.isFinite(yaw) ? yaw : this.facing

    // --- girdi yönünü dünya uzayına çevir ---
    const hasInput = Math.abs(fwd) > 0.001 || Math.abs(str) > 0.001
    let moveX = 0
    let moveZ = 0
    if (hasInput) {
      // Kamera yaw: ileri = (-sin(yaw), -cos(yaw))  [three.js -Z ileri]
      const sinY = Math.sin(camYaw)
      const cosY = Math.cos(camYaw)
      moveX = -sinY * fwd + cosY * str
      moveZ = -cosY * fwd - sinY * str
      const l = Math.hypot(moveX, moveZ) || 1
      moveX /= l
      moveZ /= l

      // karakter girdi yönüne döner (yumuşak, kare hızından bağımsız)
      const wanted = Math.atan2(moveX, moveZ)
      let diff = wanted - this.facing
      while (diff > Math.PI) diff -= Math.PI * 2
      while (diff < -Math.PI) diff += Math.PI * 2
      this.facing += diff * (1 - Math.exp(-TURN_RATE * d))
    }

    // --- yatay hız: hızlanma ve yavaşlama AYRI zaman sabitleri ---
    // Girdi varsa çabuk hızlan (yön değiştirmek de bu sayede çevik kalır);
    // girdi yoksa daha yavaş sön → duruşlar ağırlıklı ama sallanmasız.
    this.hVel = this.hVel || { x: 0, z: 0 }
    const wantX = moveX * target
    const wantZ = moveZ * target
    const rate = this.onGround ? (hasInput ? ACCEL_RATE : DECEL_RATE) : AIR_RATE
    const kMove = 1 - Math.exp(-rate * d)
    this.hVel.x += (wantX - this.hVel.x) * kMove
    this.hVel.z += (wantZ - this.hVel.z) * kMove
    if (Math.abs(this.hVel.x) < 0.01) this.hVel.x = 0
    if (Math.abs(this.hVel.z) < 0.01) this.hVel.z = 0

    // --- zıplama / yerçekimi ---
    if (jump && this.onGround) {
      this.velocityY = JUMP_V
      this.onGround = false
    }
    this.velocityY += GRAVITY * d
    this.root.position.y += this.velocityY * d

    if (this.root.position.y <= 0) {
      const fallSpeed = -this.velocityY // aşağı yönde pozitif
      this.root.position.y = 0
      this.velocityY = 0
      this.onGround = true
      // iniş darbesi: sadece GÖRSEL pelvis çökmesi (root.position.y'ye dokunmaz)
      if (fallSpeed > 3) {
        const impact = Math.min(1, (fallSpeed - 3) / 9)
        this._landCrouch = Math.min(LAND_CROUCH * 1.2, this._landCrouch + LAND_CROUCH * impact)
      }
    }

    // --- hisse ait yumuşatmalar ---
    const horizSpeed = Math.hypot(this.hVel.x, this.hVel.z)
    const norm = Math.min(1, horizSpeed / RUN)

    // speedFactor eski API: korunuyor (0..1 yumuşatılmış hız)
    this.speedFactor += (norm - this.speedFactor) * (1 - Math.exp(-9 * d))
    if (!Number.isFinite(this.speedFactor)) this.speedFactor = 0
    this.speed01 = this.speedFactor

    // koşu karışımı: gerçekten koşuyor VE hareket ediyorsak 1'e çek
    const sprinting = !!running && horizSpeed > WALK * 0.55
    const sprintRate = sprinting ? 7 : 9
    this.sprintFactor += ((sprinting ? 1 : 0) - this.sprintFactor) * (1 - Math.exp(-sprintRate * d))
    this.sprintFactor = Math.min(1, Math.max(0, this.sprintFactor))

    // havada hafif öne yatma (ucuz: sadece gövde açısı)
    const airTarget = this.onGround ? 0 : norm
    this._airLean += (airTarget - this._airLean) * (1 - Math.exp(-6 * d))

    // iniş çökmesini geri al
    this._landCrouch *= Math.exp(-8 * d)
    if (this._landCrouch < 1e-4) this._landCrouch = 0

    // --- yürüyüş fazı ---
    if (this.onGround && horizSpeed > 0.15) {
      // adım frekansı: yürümede ~1.6 Hz, koşmada ~2.8 Hz
      const stride = 7.0 + norm * 6.0
      this.phase += d * stride
      this._gaitAmp += (1 - this._gaitAmp) * (1 - Math.exp(-GAIT_RAMP * d))
    } else {
      // dururken: faz en yakın dinlenme açısına YUMUŞAKÇA çekilir (ani sıçrama yok)
      // ve yürüyüş genliği söner → poz sıfıra doğru akıcı biçimde iner.
      const t = ((this.phase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
      const snap = t > Math.PI ? Math.PI * 2 : 0
      this.phase += (snap - t) * (1 - Math.exp(-6 * d))
      this._gaitAmp += (0 - this._gaitAmp) * (1 - Math.exp(-GAIT_REST * d))
    }
    if (!Number.isFinite(this.phase)) this.phase = 0
    if (!Number.isFinite(this._gaitAmp)) this._gaitAmp = 0

    this._animate(norm)
  }

  _animate(norm) {
    const s = Math.sin(this.phase)
    const c = Math.cos(this.phase)
    const g = this._gaitAmp          // 0..1 — dururken yumuşak sönüm
    const sp = this.sprintFactor     // 0..1 — koşu karışımı

    // genlikler: yürümede ölçülü, koşmada geniş (g ile dinlenmeye iner)
    const legAmp = (0.28 + norm * 0.62) * g
    const armAmp = (0.22 + norm * 0.58) * g
    const kneeAmp = (0.35 + norm * 0.75) * g

    if (!this.onGround) {
      // havada: bacaklar toplanır, kollar yukarı + hafif öne yatma
      const t = Math.min(1, Math.abs(this.velocityY) / 8)
      const lean = this._airLean
      this.legs.L.hip.rotation.x = -0.55 - t * 0.2 - lean * 0.12
      this.legs.R.hip.rotation.x = -0.3 - t * 0.06
      this.legs.L.knee.rotation.x = 0.95
      this.legs.R.knee.rotation.x = 0.55
      this.arms.L.shoulder.rotation.x = -1.15
      this.arms.R.shoulder.rotation.x = -1.15
      this.arms.L.elbow.rotation.x = -0.5
      this.arms.R.elbow.rotation.x = -0.5
      this.torso.rotation.x = 0.12 + lean * 0.14
      this.torso.rotation.y = 0
      this.torso.position.y = 0.08
      this.pelvis.position.x = 0
      this.pelvis.position.y = PELVIS_Y - this._landCrouch
      this.root.rotation.y = this.facing
      return
    }

    // ---- bacaklar (zıt fazlı) ----
    this.legs.L.hip.rotation.x = s * legAmp
    this.legs.R.hip.rotation.x = -s * legAmp

    // diz sadece geriye bükülür: bacağın geri salınımında
    const kneeL = Math.max(0, -s) * kneeAmp + 0.05
    const kneeR = Math.max(0, s) * kneeAmp + 0.05
    this.legs.L.knee.rotation.x = kneeL
    this.legs.R.knee.rotation.x = kneeR

    // ---- kollar (bacaklara zıt) ----
    this.arms.L.shoulder.rotation.x = -s * armAmp
    this.arms.R.shoulder.rotation.x = s * armAmp
    // dinlenmede dirsek hafif bükülü kalır (0.25), salınım g ile söner
    this.arms.L.elbow.rotation.x = -(0.25 + Math.max(0, -s) * 0.55 * (0.4 + norm) * g)
    this.arms.R.elbow.rotation.x = -(0.25 + Math.max(0, s) * 0.55 * (0.4 + norm) * g)

    // ---- gövde salınımı + koşu eğimi ----
    this.torso.rotation.x = 0.035 + norm * 0.2 + sp * 0.035
    this.torso.rotation.y = -s * 0.07 * (0.3 + norm) * g
    this.pelvis.position.x = c * 0.014 * (0.4 + norm) * g

    // iniş çökmesi — SADECE pelvis'in görsel yüksekliği (çarpışma etkilenmez)
    this.pelvis.position.y = PELVIS_Y - this._landCrouch

    // nefes (dururken)
    if (norm < 0.05) {
      const breath = Math.sin(performance.now() * 0.0016) * 0.006
      this.torso.position.y = 0.08 + breath
    } else {
      // koşarken dikey sekme
      this.torso.position.y = 0.08 + Math.abs(c) * 0.03 * norm
    }

    // karakterin yönü
    this.root.rotation.y = this.facing
  }

  /**
   * Yürüyüş fazı — kameradaki head-bob bu değere kilitlenir.
   * `phase` ile aynı değeri paylaşır (iki isim de çalışır).
   */
  get gaitPhase() {
    return this.phase
  }

  set gaitPhase(v) {
    if (Number.isFinite(v)) this.phase = v
  }

  get horizontalSpeed() {
    if (!this.hVel) return 0
    return Math.hypot(this.hVel.x, this.hVel.z)
  }
}
