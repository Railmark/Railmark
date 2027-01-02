import confetti from 'canvas-confetti'

const EXPLOSION_COLORS = ['#2563EB', '#3B82F6', '#38BDF8', '#10B981', '#818CF8', '#F59E0B']

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function delayedWave(
  fire: ReturnType<typeof confetti.create>,
  delayMs: number,
  options: confetti.Options,
): Promise<void> {
  return new Promise(resolve => {
    const run = () => {
      try {
        const result = fire(options)
        if (result && typeof result.then === 'function') {
          void result.then(() => resolve(), () => resolve())
        } else {
          resolve()
        }
      } catch {
        resolve()
      }
    }
    if (delayMs <= 0) run()
    else window.setTimeout(run, delayMs)
  })
}

export function fireCenterExplosion(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || prefersReducedMotion()) return
  let canvas: HTMLCanvasElement | null = null
  try {
    canvas = document.createElement('canvas')
    canvas.setAttribute('data-launcher-explosion', 'true')
    canvas.setAttribute('aria-hidden', 'true')
    Object.assign(canvas.style, {
      position: 'fixed',
      inset: '0',
      width: '100vw',
      height: '100vh',
      pointerEvents: 'none',
      zIndex: '9999',
    })
    document.body.appendChild(canvas)

    const fire = confetti.create(canvas, { resize: true, useWorker: false })
    const waves = [
      delayedWave(fire, 0, {
        origin: { x: 0.5, y: 0.5 },
        spread: 360,
        startVelocity: 48,
        decay: 0.91,
        gravity: 0.38,
        ticks: 95,
        particleCount: 85,
        scalar: 0.95,
        shapes: ['star', 'circle', 'square'],
        colors: EXPLOSION_COLORS,
      }),
      delayedWave(fire, 45, {
        origin: { x: 0.5, y: 0.5 },
        spread: 360,
        startVelocity: 64,
        decay: 0.92,
        gravity: 0.22,
        ticks: 80,
        particleCount: 45,
        scalar: 0.72,
        shapes: ['star', 'circle'],
        colors: EXPLOSION_COLORS,
      }),
      delayedWave(fire, 90, {
        origin: { x: 0.5, y: 0.5 },
        spread: 360,
        startVelocity: 28,
        decay: 0.93,
        gravity: 0.3,
        ticks: 85,
        particleCount: 32,
        scalar: 0.58,
        shapes: ['circle'],
        colors: EXPLOSION_COLORS,
      }),
    ]
    const target = canvas
    void Promise.allSettled(waves).then(() => {
      target.remove()
    })
  } catch {
    canvas?.remove()
  }
}
