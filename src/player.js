/**
 * player.js — eklemli insan karakteri.
 *
 * Hiyerarşi:  root → pelvis → torso → head
 *                            → upperArm → lowerArm (L/R)
 *                            → upperLeg → lowerLeg (L/R)
 *
 * Animasyon: yürüme/koşma hızına bağlı sinüs tabanlı kol-bacak sallanması,
 * zıplarken bacakların toplanması, dururken nefes alma.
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
    this.pelvis.position.y = 0.92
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
    // Hız ayarları — kullanıcı isteğiyle artırıldı (akıcı, hızlı hareket).
    const WALK = 6.6      // yürüme (m/s)  — önceki 4.2
    const RUN = 12.5      // koşma  (m/s)  — önceki 8.6
    const ACCEL = 22      // yer ivmesi    — önceki 14 (daha çabuk hızlanır)
    const AIR_ACCEL = 4   // havada kontrol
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

      // karakter girdi yönüne döner (yumuşak)
      const wanted = Math.atan2(moveX, moveZ)
      let diff = wanted - this.facing
      while (diff > Math.PI) diff -= Math.PI * 2
      while (diff < -Math.PI) diff += Math.PI * 2
      this.facing += diff * Math.min(1, dt * 12)
    }

    // --- yatay hız (yumuşak ivme) ---
    const accel = this.onGround ? ACCEL : AIR_ACCEL
    this.hVel = this.hVel || { x: 0, z: 0 }
    const wantX = moveX * target
    const wantZ = moveZ * target
    this.hVel.x += (wantX - this.hVel.x) * Math.min(1, dt * accel)
    this.hVel.z += (wantZ - this.hVel.z) * Math.min(1, dt * accel)
    if (Math.abs(this.hVel.x) < 0.01) this.hVel.x = 0
    if (Math.abs(this.hVel.z) < 0.01) this.hVel.z = 0

    // --- zıplama / yerçekimi ---
    const GRAVITY = -24
    if (jump && this.onGround) {
      this.velocityY = 8.4
      this.onGround = false
    }
    this.velocityY += GRAVITY * dt
    this.root.position.y += this.velocityY * dt

    if (this.root.position.y <= 0) {
      this.root.position.y = 0
      this.velocityY = 0
      this.onGround = true
    }

    // --- animasyon ---
    const horizSpeed = Math.hypot(this.hVel.x, this.hVel.z)
    const norm = Math.min(1, horizSpeed / RUN)
    this.speedFactor += (norm - this.speedFactor) * Math.min(1, dt * 9)

    if (this.onGround && horizSpeed > 0.15) {
      // adım frekansı: yürümede ~1.6 Hz, koşmada ~2.8 Hz
      const stride = 7.0 + norm * 6.0
      this.phase += dt * stride
    } else {
      // dururken faza yaklaş, sıfırla
      const t = ((this.phase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)
      const snap = t > Math.PI ? Math.PI * 2 : 0
      this.phase += (snap - t) * Math.min(1, dt * 8)
    }

    this._animate(norm)
  }

  _animate(norm) {
    const s = Math.sin(this.phase)
    const c = Math.cos(this.phase)

    // genlikler: yürümede ölçülü, koşmada geniş
    const legAmp = 0.28 + norm * 0.62
    const armAmp = 0.22 + norm * 0.55
    const kneeAmp = 0.35 + norm * 0.75

    if (!this.onGround) {
      // havada: bacaklar toplanır, kollar yukarı
      const t = Math.min(1, Math.abs(this.velocityY) / 8)
      this.legs.L.hip.rotation.x = -0.55 - t * 0.2
      this.legs.R.hip.rotation.x = -0.3
      this.legs.L.knee.rotation.x = 0.95
      this.legs.R.knee.rotation.x = 0.55
      this.arms.L.shoulder.rotation.x = -1.15
      this.arms.R.shoulder.rotation.x = -1.15
      this.arms.L.elbow.rotation.x = -0.5
      this.arms.R.elbow.rotation.x = -0.5
      this.torso.rotation.x = 0.12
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
    this.arms.L.elbow.rotation.x = -(0.25 + Math.max(0, -s) * 0.55 * (0.4 + norm))
    this.arms.R.elbow.rotation.x = -(0.25 + Math.max(0, s) * 0.55 * (0.4 + norm))

    // ---- gövde salınımı ----
    this.torso.rotation.x = 0.04 + norm * 0.18
    this.torso.rotation.y = -s * 0.07 * (0.3 + norm)
    this.pelvis.position.x = c * 0.014 * (0.4 + norm)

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

  get horizontalSpeed() {
    if (!this.hVel) return 0
    return Math.hypot(this.hVel.x, this.hVel.z)
  }
}
