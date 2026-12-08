/**
 * player.js — Daha doğal oranlara sahip, eklemli 3D karakter.
 *
 * Three.js
 */

import * as THREE from 'three'

// Renk paleti
const SKIN = 0xdba684
const EYE_DARK = 0x1e242b
const SHIRT = 0x3b6e8c
const PANTS = 0x384654
const HAIR = 0x29221f

const MAX_DT = 0.1
const WALK = 6.6
const RUN = 12.5
const ACCEL_RATE = 26
const DECEL_RATE = 12
const AIR_RATE = 4.5
const TURN_RATE = 12
const GAIT_RAMP = 10
const GAIT_REST = 7
const GRAVITY = -24
const JUMP_V = 8.4
const PELVIS_Y = 0.84
const LAND_CROUCH = 0.055

function createCapsuleGeometry(radius, length, capSegs = 10, radialSegs = 16) {
  if (typeof THREE.CapsuleGeometry === 'function') {
    return new THREE.CapsuleGeometry(
      radius,
      Math.max(0.001, length),
      capSegs,
      radialSegs
    )
  }

  return new THREE.CylinderGeometry(
    radius * 0.96,
    radius,
    Math.max(0.01, length + radius * 1.6),
    radialSegs
  )
}

export class Player {
  constructor() {
    this.root = new THREE.Group()
    this.root.name = 'player'

    this.pos = new THREE.Vector3(0, 0, 0)
    this.velocityY = 0
    this.onGround = true
    this.facing = 0
    this.radius = 0.34
    this.eyeHeight = 1.62

    this.phase = 0
    this.speedFactor = 0
    this.speed01 = 0
    this.sprintFactor = 0

    this.hVel = { x: 0, z: 0 }

    this._gaitAmp = 0
    this._airLean = 0
    this._landCrouch = 0

    this._build()
  }

  _mat(color, rough = 0.82, metalness = 0) {
    return new THREE.MeshStandardMaterial({
      color,
      roughness: rough,
      metalness
    })
  }

  _build() {
    const shirtMat = this._mat(SHIRT, 0.88)
    const skinMat = this._mat(SKIN, 0.78)
    const pantsMat = this._mat(PANTS, 0.92)
    const shoeMat = this._mat(0x20252b, 0.72)
    const soleMat = this._mat(0xd7d3ca, 0.9)
    const hairMat = this._mat(HAIR, 0.9)
    const detailMat = this._mat(EYE_DARK, 0.5)
    const eyeWhiteMat = this._mat(0xf0e9df, 0.45)
    const beltMat = this._mat(0x252525, 0.75)
    const seamMat = this._mat(0x596675, 0.95)

    const sphere = (
      parent,
      material,
      position,
      scale,
      segments = 20
    ) => {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(
          1,
          segments,
          Math.max(12, Math.floor(segments * 0.75))
        ),
        material
      )

      mesh.position.set(...position)
      mesh.scale.set(...scale)
      mesh.castShadow = true
      mesh.receiveShadow = true

      parent.add(mesh)
      return mesh
    }

    const capsule = (
      parent,
      material,
      radius,
      length,
      position,
      scale = [1, 1, 1]
    ) => {
      const mesh = new THREE.Mesh(
        createCapsuleGeometry(radius, length, 8, 14),
        material
      )

      mesh.position.set(...position)
      mesh.scale.set(...scale)
      mesh.castShadow = true
      mesh.receiveShadow = true

      parent.add(mesh)
      return mesh
    }

    // PELVIS
    this.pelvis = new THREE.Group()
    this.pelvis.position.y = PELVIS_Y
    this.root.add(this.pelvis)

    sphere(
      this.pelvis,
      pantsMat,
      [0, -0.015, 0],
      [0.205, 0.145, 0.125]
    )

    const belt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.132, 0.145, 0.045, 20),
      beltMat
    )

    belt.position.y = 0.105
    belt.scale.z = 0.82
    belt.castShadow = true
    this.pelvis.add(belt)

    sphere(
      this.pelvis,
      this._mat(0xb8a16a, 0.45, 0.35),
      [0, 0.105, 0.128],
      [0.035, 0.018, 0.009],
      12
    )

    // TORSO
    this.torso = new THREE.Group()
    this.torso.position.y = 0.075
    this.pelvis.add(this.torso)

    sphere(
      this.torso,
      shirtMat,
      [0, 0.315, 0],
      [0.245, 0.345, 0.145],
      24
    )

    sphere(
      this.torso,
      shirtMat,
      [0, 0.545, 0],
      [0.285, 0.145, 0.15],
      24
    )

    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(0.067, 0.012, 8, 24),
      this._mat(0x263f50, 0.9)
    )

    collar.position.set(0, 0.665, 0)
    collar.rotation.x = Math.PI / 2
    this.torso.add(collar)

    // NECK
    this.neck = new THREE.Group()
    this.neck.position.y = 0.665
    this.torso.add(this.neck)

    capsule(
      this.neck,
      skinMat,
      0.052,
      0.075,
      [0, 0.035, 0]
    )

    // HEAD
    this.head = new THREE.Group()
    this.head.position.set(0, 0.145, 0)
    this.neck.add(this.head)

    sphere(
      this.head,
      skinMat,
      [0, 0, 0],
      [0.132, 0.17, 0.125],
      24
    )

    // HAIR
    sphere(
      this.head,
      hairMat,
      [0, 0.105, -0.012],
      [0.137, 0.095, 0.13],
      20
    )

    sphere(
      this.head,
      hairMat,
      [0, 0.045, -0.095],
      [0.125, 0.105, 0.055],
      18
    )

    sphere(
      this.head,
      hairMat,
      [0, 0.105, 0.092],
      [0.105, 0.035, 0.045],
      18
    )

    // EARS
    for (const side of [-1, 1]) {
      sphere(
        this.head,
        skinMat,
        [side * 0.13, -0.005, 0],
        [0.027, 0.045, 0.032],
        12
      )
    }

    // EYES AND EYEBROWS
    for (const side of [-1, 1]) {
      sphere(
        this.head,
        eyeWhiteMat,
        [side * 0.047, 0.018, 0.108],
        [0.018, 0.022, 0.012],
        12
      )

      sphere(
        this.head,
        detailMat,
        [side * 0.047, 0.018, 0.119],
        [0.009, 0.013, 0.006],
        10
      )

      const brow = capsule(
        this.head,
        hairMat,
        0.008,
        0.035,
        [side * 0.047, 0.052, 0.111]
      )

      brow.rotation.z = side * -0.12
    }

    // NOSE AND MOUTH
    sphere(
      this.head,
      skinMat,
      [0, -0.018, 0.126],
      [0.018, 0.025, 0.022],
      12
    )

    capsule(
      this.head,
      detailMat,
      0.0035,
      0.025,
      [0, -0.068, 0.119],
      [1, 1, 0.45]
    )

    // ARMS
    const upperArmLen = 0.205
    const upperArmR = 0.061
    const lowerArmLen = 0.205
    const lowerArmR = 0.047

    const upperArmGeo = createCapsuleGeometry(
      upperArmR,
      upperArmLen,
      10,
      14
    )

    const lowerArmGeo = createCapsuleGeometry(
      lowerArmR,
      lowerArmLen,
      10,
      14
    )

    this.arms = {}

    for (const side of ['L', 'R']) {
      const sign = side === 'L' ? -1 : 1

      const shoulder = new THREE.Group()
      shoulder.position.set(sign * 0.265, 0.555, 0)
      this.torso.add(shoulder)

      const upper = new THREE.Mesh(upperArmGeo, shirtMat)
      upper.position.y = -0.105
      upper.castShadow = true
      shoulder.add(upper)

      const elbow = new THREE.Group()
      elbow.position.y = -0.205
      shoulder.add(elbow)

      const forearm = new THREE.Mesh(lowerArmGeo, skinMat)
      forearm.position.y = -0.105
      forearm.castShadow = true
      elbow.add(forearm)

      sphere(
        elbow,
        skinMat,
        [0, -0.225, 0],
        [0.052, 0.065, 0.047],
        14
      )

      this.arms[side] = {
        shoulder,
        elbow
      }
    }

    // LEGS
    const upperLegLen = 0.285
    const upperLegR = 0.09
    const lowerLegLen = 0.29
    const lowerLegR = 0.067

    const upperLegGeo = createCapsuleGeometry(
      upperLegR,
      upperLegLen,
      10,
      16
    )

    const lowerLegGeo = createCapsuleGeometry(
      lowerLegR,
      lowerLegLen,
      10,
      16
    )

    this.legs = {}

    for (const side of ['L', 'R']) {
      const sign = side === 'L' ? -1 : 1

      const hip = new THREE.Group()
      hip.position.set(sign * 0.105, -0.105, 0)
      this.pelvis.add(hip)

      const thigh = new THREE.Mesh(upperLegGeo, pantsMat)
      thigh.position.y = -0.15
      thigh.castShadow = true
      hip.add(thigh)

      const knee = new THREE.Group()
      knee.position.y = -0.30
      hip.add(knee)

      const shin = new THREE.Mesh(lowerLegGeo, pantsMat)
      shin.position.y = -0.15
      shin.castShadow = true
      knee.add(shin)

      // SHOES
      sphere(
        knee,
        soleMat,
        [0, -0.465, 0.065],
        [0.105, 0.035, 0.17],
        16
      )

      sphere(
        knee,
        shoeMat,
        [0, -0.435, 0.045],
        [0.095, 0.065, 0.155],
        18
      )

      capsule(
        knee,
        seamMat,
        0.004,
        0.08,
        [0, -0.305, 0.067],
        [1, 1, 0.35]
      )

      this.legs[side] = {
        hip,
        knee
      }
    }

    this.arms.L.shoulder.rotation.z = 0.035
    this.arms.R.shoulder.rotation.z = -0.035
  }

  setPosition(x, z) {
    this.pos.x = x
    this.pos.z = z
    this.root.position.set(x, 0, z)
  }

  update(dt, axis, running, jump, yaw) {
    const d = Number.isFinite(dt) && dt > 0
      ? Math.min(dt, MAX_DT)
      : 0

    const target = running ? RUN : WALK

    const fwd = Number.isFinite(axis?.forward)
      ? axis.forward
      : 0

    const str = Number.isFinite(axis?.strafe)
      ? axis.strafe
      : 0

    const camYaw = Number.isFinite(yaw)
      ? yaw
      : this.facing

    const hasInput =
      Math.abs(fwd) > 0.001 ||
      Math.abs(str) > 0.001

    let moveX = 0
    let moveZ = 0

    if (hasInput) {
      const sinY = Math.sin(camYaw)
      const cosY = Math.cos(camYaw)

      moveX = -sinY * fwd + cosY * str
      moveZ = -cosY * fwd - sinY * str

      const l = Math.hypot(moveX, moveZ) || 1

      moveX /= l
      moveZ /= l

      const wanted = Math.atan2(moveX, moveZ)

      let diff = wanted - this.facing

      while (diff > Math.PI) diff -= Math.PI * 2
      while (diff < -Math.PI) diff += Math.PI * 2

      this.facing += diff * (1 - Math.exp(-TURN_RATE * d))
    }

    this.hVel = this.hVel || { x: 0, z: 0 }

    const wantX = moveX * target
    const wantZ = moveZ * target

    const rate = this.onGround
      ? (hasInput ? ACCEL_RATE : DECEL_RATE)
      : AIR_RATE

    const kMove = 1 - Math.exp(-rate * d)

    this.hVel.x += (wantX - this.hVel.x) * kMove
    this.hVel.z += (wantZ - this.hVel.z) * kMove

    if (Math.abs(this.hVel.x) < 0.01) this.hVel.x = 0
    if (Math.abs(this.hVel.z) < 0.01) this.hVel.z = 0

    // JUMP
    if (jump && this.onGround) {
      this.velocityY = JUMP_V
      this.onGround = false
    }

    this.velocityY += GRAVITY * d
    this.root.position.y += this.velocityY * d

    // LANDING
    if (this.root.position.y <= 0) {
      const fallSpeed = -this.velocityY

      this.root.position.y = 0
      this.velocityY = 0
      this.onGround = true

      if (fallSpeed > 3) {
        const impact = Math.min(1, (fallSpeed - 3) / 9)

        this._landCrouch = Math.min(
          LAND_CROUCH * 1.2,
          this._landCrouch + LAND_CROUCH * impact
        )
      }
    }

    const horizSpeed = Math.hypot(
      this.hVel.x,
      this.hVel.z
    )

    const norm = Math.min(1, horizSpeed / RUN)

    this.speedFactor +=
      (norm - this.speedFactor) *
      (1 - Math.exp(-9 * d))

    if (!Number.isFinite(this.speedFactor)) {
      this.speedFactor = 0
    }

    this.speed01 = this.speedFactor

    const sprinting =
      !!running &&
      horizSpeed > WALK * 0.55

    const sprintRate = sprinting ? 7 : 9

    this.sprintFactor +=
      ((sprinting ? 1 : 0) - this.sprintFactor) *
      (1 - Math.exp(-sprintRate * d))

    this.sprintFactor = Math.min(
      1,
      Math.max(0, this.sprintFactor)
    )

    const airTarget = this.onGround ? 0 : norm

    this._airLean +=
      (airTarget - this._airLean) *
      (1 - Math.exp(-6 * d))

    this._landCrouch *= Math.exp(-8 * d)

    if (this._landCrouch < 1e-4) {
      this._landCrouch = 0
    }

    // WALK / RUN CYCLE
    if (this.onGround && horizSpeed > 0.15) {
      const stride = 7.0 + norm * 6.0

      this.phase += d * stride

      this._gaitAmp +=
        (1 - this._gaitAmp) *
        (1 - Math.exp(-GAIT_RAMP * d))
    } else {
      const t =
        ((this.phase % (Math.PI * 2)) + Math.PI * 2) %
        (Math.PI * 2)

      const snap = t > Math.PI
        ? Math.PI * 2
        : 0

      this.phase +=
        (snap - t) *
        (1 - Math.exp(-6 * d))

      this._gaitAmp +=
        (0 - this._gaitAmp) *
        (1 - Math.exp(-GAIT_REST * d))
    }

    if (!Number.isFinite(this.phase)) {
      this.phase = 0
    }

    if (!Number.isFinite(this._gaitAmp)) {
      this._gaitAmp = 0
    }

    this._animate(norm)
  }

  _animate(norm) {
    const s = Math.sin(this.phase)
    const c = Math.cos(this.phase)

    const g = this._gaitAmp
    const sp = this.sprintFactor

    const legAmp = (0.24 + norm * 0.48) * g
    const armAmp = (0.16 + norm * 0.42) * g
    const kneeAmp = (0.28 + norm * 0.62) * g

    // AIR ANIMATION
    if (!this.onGround) {
      const t = Math.min(
        1,
        Math.abs(this.velocityY) / 8
      )

      const lean = this._airLean

      this.legs.L.hip.rotation.x =
        -0.55 - t * 0.2 - lean * 0.12

      this.legs.R.hip.rotation.x =
        -0.3 - t * 0.06

      this.legs.L.knee.rotation.x = 0.95
      this.legs.R.knee.rotation.x = 0.55

      this.arms.L.shoulder.rotation.x = -1.15
      this.arms.R.shoulder.rotation.x = -1.15

      this.arms.L.elbow.rotation.x = -0.5
      this.arms.R.elbow.rotation.x = -0.5

      this.torso.rotation.x = 0.08 + lean * 0.10
      this.torso.rotation.y = 0
      this.torso.position.y = 0.04

      this.head.rotation.y = 0

      this.pelvis.position.x = 0
      this.pelvis.position.y =
        PELVIS_Y - this._landCrouch

      this.root.rotation.y = this.facing

      return
    }

    // LEGS
    this.legs.L.hip.rotation.x = s * legAmp
    this.legs.R.hip.rotation.x = -s * legAmp

    const kneeL = Math.max(0, -s) * kneeAmp + 0.05
    const kneeR = Math.max(0, s) * kneeAmp + 0.05

    this.legs.L.knee.rotation.x = kneeL
    this.legs.R.knee.rotation.x = kneeR

    // ARMS
    this.arms.L.shoulder.rotation.x = -s * armAmp
    this.arms.R.shoulder.rotation.x = s * armAmp

    this.arms.L.elbow.rotation.x =
      -(0.25 + Math.max(0, -s) * 0.55 * (0.4 + norm) * g)

    this.arms.R.elbow.rotation.x =
      -(0.25 + Math.max(0, s) * 0.55 * (0.4 + norm) * g)

    // BODY
    this.torso.rotation.x =
      0.015 + norm * 0.11 + sp * 0.025

    this.torso.rotation.y =
      -s * 0.045 * (0.3 + norm) * g

    this.pelvis.position.x =
      c * 0.009 * (0.4 + norm) * g

    this.pelvis.position.y =
      PELVIS_Y - this._landCrouch

    // IDLE BREATHING
    if (norm < 0.05) {
      const nowMs = performance.now()

      const breath = Math.sin(nowMs * 0.0016) * 0.005

      this.torso.position.y = 0.04 + breath

      this.head.rotation.y =
        Math.sin(nowMs * 0.0007) * 0.12
    } else {
      this.torso.position.y =
        0.04 + Math.abs(c) * 0.03 * norm

      this.head.rotation.y =
        Math.sin(this.phase * 0.5) * 0.04 * g
    }

    this.root.rotation.y = this.facing
  }

  get gaitPhase() {
    return this.phase
  }

  set gaitPhase(v) {
    if (Number.isFinite(v)) {
      this.phase = v
    }
  }

  get horizontalSpeed() {
    if (!this.hVel) return 0

    return Math.hypot(
      this.hVel.x,
      this.hVel.z
    )
  }
}