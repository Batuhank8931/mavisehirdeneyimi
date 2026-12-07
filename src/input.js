/**
 * input.js — klavye / fare / tekerlek girdileri.
 *
 * PointerLock yönetimini de üstlenir; kilit kalkınca (Esc) oyun duraklar
 * ve başlangıç ekranı tekrar gösterilir.
 */
export class Input {
  constructor(canvas) {
    this.canvas = canvas

    this.keys = new Set()
    this.mouseDX = 0
    this.mouseDY = 0
    this.wheelDelta = 0
    this.locked = false
    // Space tek basışta bir zıplama üretsin (basılı tutunca zıplamasın)
    this.jumpQueued = false

    this._onKeyDown = (e) => {
      // Tarayıcı kısayollarını (Ctrl+W vb.) engelleme, sadece oyun tuşları
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault()
      }
      if (e.code === 'Space' && !e.repeat) this.jumpQueued = true
      this.keys.add(e.code)
    }
    this._onKeyUp = (e) => this.keys.delete(e.code)
    this._onBlur = () => this.keys.clear()

    this._onMouseMove = (e) => {
      if (!this.locked) return
      this.mouseDX += e.movementX || 0
      this.mouseDY += e.movementY || 0
    }

    this._onWheel = (e) => {
      if (!this.locked) return
      e.preventDefault()
      this.wheelDelta += Math.sign(e.deltaY)
    }

    this._onLockChange = () => {
      this.locked = document.pointerLockElement === this.canvas
      this.keys.clear()
      if (typeof this.onLockChange === 'function') {
        this.onLockChange(this.locked)
      }
    }

    window.addEventListener('keydown', this._onKeyDown)
    window.addEventListener('keyup', this._onKeyUp)
    window.addEventListener('blur', this._onBlur)
    document.addEventListener('mousemove', this._onMouseMove)
    canvas.addEventListener('wheel', this._onWheel, { passive: false })
    document.addEventListener('pointerlockchange', this._onLockChange)
  }

  requestLock() {
    if (document.pointerLockElement !== this.canvas) {
      const p = this.canvas.requestPointerLock()
      if (p && typeof p.catch === 'function') p.catch(() => {})
    }
  }

  exitLock() {
    if (document.pointerLockElement === this.canvas) document.exitPointerLock()
  }

  /** Kare başına fare deltasını tüketir (birikim sıfırlanır). */
  consumeMouse() {
    const dx = this.mouseDX
    const dy = this.mouseDY
    this.mouseDX = 0
    this.mouseDY = 0
    return { dx, dy }
  }

  /** Kare başına tekerlek deltasını tüketir. */
  consumeWheel() {
    const d = this.wheelDelta
    this.wheelDelta = 0
    return d
  }

  isDown(...codes) {
    return codes.some((c) => this.keys.has(c))
  }

  /** Yerel eksende hareket girdisi: ileri/geri + sağ/sol (normalize). */
  moveAxis() {
    let f = 0
    let s = 0
    if (this.isDown('KeyW', 'ArrowUp')) f += 1
    if (this.isDown('KeyS', 'ArrowDown')) f -= 1
    if (this.isDown('KeyD', 'ArrowRight')) s += 1
    if (this.isDown('KeyA', 'ArrowLeft')) s -= 1
    const len = Math.hypot(f, s)
    if (len > 1) {
      f /= len
      s /= len
    }
    return { forward: f, strafe: s }
  }

  get running() {
    return this.isDown('ShiftLeft', 'ShiftRight')
  }

  /** Tek basışlık zıplama isteğini tüketir. */
  consumeJump() {
    const j = this.jumpQueued
    this.jumpQueued = false
    return j
  }
}
