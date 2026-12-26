import { createRenderer } from './renderer.js'

const el = (selector) => document.querySelector(selector)
const canvas = el('canvas')
const views = [...document.querySelectorAll('[data-view]')]
const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
const presets = {
  all: { pitch: 0.282, fov: 1.34, close: 0, stairs: 0 },
  plinth: { pitch: -0.045, fov: 0.57, close: 0.38, stairs: 0 },
  base: { pitch: 0.228, fov: 0.64, close: 0, stairs: 0 },
  steps: { pitch: -0.035, fov: 0.58, close: 1, stairs: 1 },
  roof: { pitch: 0.719, fov: 0.559, close: 1, stairs: 0 },
  spire: { pitch: 0.79, fov: 0.425, close: 1, stairs: 0 },
}
const detailYaw = { plinth: -0.57, steps: -0.029, roof: -0.18, spire: -0.77 }

function start(draw) {
  const home = { yaw: -0.77, ...presets.all }
  const camera = { ...home, height: 1.135, distance: 12.1 }
  const target = { ...home }
  let frame,
    last,
    rotating = false,
    selected = 'all'
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

  function request() {
    if (!frame) frame = requestAnimationFrame(render)
  }
  function render(time) {
    frame = null
    const dt = Math.min((time - (last || time - 16)) / 1000, 0.05)
    last = time
    let changed = false
    if (rotating) target.yaw += dt * 0.145
    for (const k of Object.keys(target)) {
      const diff = target[k] - camera[k]
      if (Math.abs(diff) < 0.0001 || reduced) camera[k] = target[k]
      else {
        camera[k] += diff * (1 - Math.exp(-dt * 15))
        changed = true
      }
    }
    // Fit the outer corners of the plinth through the whole orbit.
    const aspect = canvas.clientWidth / canvas.clientHeight
    const orbit = Math.max(12.1, Math.hypot(8, 10.8 / aspect))
    // Keep close-ups near the ring of real cameras. Widen the lens in portrait.
    const distance = orbit + (10.56 - orbit) * camera.close
    const portrait = clamp((1.05 - aspect) / 0.6, 0, 1)
    const fov = camera.fov * (1 + portrait * (0.27 * camera.close + 0.69 * camera.stairs))
    const widePitch = Math.atan((Math.tan(camera.pitch) * 12.1) / orbit) + 0.065 * (1 - 12.1 / orbit)
    const pitch = widePitch + (camera.pitch - widePitch) * camera.close
    const yaw = camera.yaw + 0.029 * portrait * camera.stairs
    draw({ ...camera, yaw, distance, pitch, fov })
    if (rotating || changed) request()
  }
  function spin(value) {
    rotating = value
    if (value && selected === 'steps') select(null)
    el('#spin').setAttribute('aria-pressed', String(value))
    request()
  }
  function select(id) {
    selected = id
    views.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === id)))
    if (id) Object.assign(target, presets[id])
    if (Object.hasOwn(detailYaw, id)) {
      spin(false)
      const yaw = detailYaw[id]
      target.yaw = yaw + Math.round((camera.yaw - yaw) / (2 * Math.PI)) * 2 * Math.PI
    }
    request()
  }
  function move(dx, dy) {
    spin(false)
    if (dx && selected === 'steps') select(null)
    target.yaw -= (dx * (3.8 - 2.4 * camera.stairs)) / Math.max(500, canvas.clientWidth)
    if (dy) {
      target.pitch = clamp(target.pitch + (dy * target.fov) / canvas.clientHeight, -0.12, 0.95)
      if (selected) select(null)
    }
  }
  function zoom(scale) {
    spin(false)
    target.fov = clamp(target.fov * scale, 0.24, 1.48)
    select(null)
  }

  views.forEach((b) => (b.onclick = () => select(b.dataset.view)))
  el('#spin').onclick = () => spin(!rotating)
  el('#reset').onclick = () => {
    spin(false)
    target.yaw = home.yaw + Math.round((target.yaw - home.yaw) / (2 * Math.PI)) * 2 * Math.PI
    select('all')
  }
  el('#in').onclick = () => zoom(0.8)
  el('#out').onclick = () => zoom(1.25)
  const pointers = new Map()
  function span() {
    const [a, b] = pointers.values()
    return Math.max(2, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY))
  }
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, e)
    spin(false)
  }
  canvas.onpointermove = (e) => {
    const prev = pointers.get(e.pointerId)
    if (!prev) return
    const pinch = pointers.size === 2 ? span() : null
    pointers.set(e.pointerId, e)
    if (pinch) zoom(pinch / span())
    else move(e.clientX - prev.clientX, e.clientY - prev.clientY)
  }
  canvas.onpointercancel =
    canvas.onpointerup =
    canvas.onlostpointercapture =
      (e) => pointers.delete(e.pointerId)
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      zoom(Math.exp(clamp(e.deltaY * 0.0015, -0.24, 0.24)))
    },
    { passive: false },
  )
  canvas.onkeydown = (e) => {
    const key = e.key
    if (key === 'ArrowLeft' || key === 'ArrowRight') move(key === 'ArrowLeft' ? 28 : -28, 0)
    else if (key === 'ArrowUp' || key === 'ArrowDown') move(0, key === 'ArrowUp' ? 20 : -20)
    else if (key === '+' || key === '=') zoom(0.85)
    else if (key === '-') zoom(1.17)
    else if (key === 'Home') el('#reset').click()
    else return
    e.preventDefault()
  }
  window.addEventListener('resize', request)
  canvas.addEventListener('webglcontextlost', () => {
    el('#status').textContent = 'Graphics interrupted. Reload to reopen the scan.'
    el('#status').hidden = false
  })
  request()
}

async function load() {
  const res = await fetch('../assets/models/krishna-scan.bin')
  if (!res.ok) throw Error('The scan could not be loaded. Try reloading this page.')
  return res.arrayBuffer()
}

try {
  start(createRenderer(canvas, await load()))
  el('#status').hidden = true
  el('footer').hidden = el('#zoom').hidden = false
} catch (error) {
  console.error(error)
  el('#status').textContent = error.message
}
