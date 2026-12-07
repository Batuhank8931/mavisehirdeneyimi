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
 */

import * as THREE from 'three'

const UP = new THREE.Vector3(0, 1, 0)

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

    // geçiciler
    this._dir = new THREE.Vector3()
    this._pivot = new THREE.Vector3()
    this._target = new THREE.Vector3()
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
   */
  update(dt, playerPos, collider) {
    if (!(dt > 0)) dt = 1 / 60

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
    if (!this._initialized) {
      this.pos.copy(target)
      this.lookAt.copy(pivot)
      this._initialized = true
    } else {
      const kPos = ShoulderCamera._k(16, dt)
      const kLook = ShoulderCamera._k(20, dt)
      this.pos.lerp(target, kPos)
      this.lookAt.lerp(pivot, kLook)
    }

    /* ---- uygula ---- */
    this.camera.position.copy(this.pos)

    // Kamera bakış noktasına çok yaklaşırsa lookAt kararsızlaşır (roll).
    const toLook = this._dir.copy(this.lookAt).sub(this.pos)
    if (toLook.lengthSq() < 1e-4) {
      toLook.copy(this._dir)
    }
    this.camera.up.copy(UP)
    this.camera.lookAt(this.lookAt)

    /* ---- zoom'a bağlı FOV ---- */
    const t = (this.distance - this.minDistance) / (this.maxDistance - this.minDistance)
    const targetFov = THREE.MathUtils.lerp(62, 74, THREE.MathUtils.clamp(t, 0, 1))
    this.camera.fov += (targetFov - this.camera.fov) * ShoulderCamera._k(8, dt)
    this.camera.updateProjectionMatrix()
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
