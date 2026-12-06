import { useEffect } from 'react'

const EXIT_DURATION = 180
const READINESS_CHECKS = 4

function waitForFonts(root: HTMLElement, signal: AbortSignal) {
  const stylesheet = document.getElementById('portfolio-fonts')
  const stylesheetReady = new Promise<void>((resolve) => {
    if (!stylesheet || stylesheet.dataset.state) {
      resolve()
      return
    }

    const settle = () => resolve()
    stylesheet.addEventListener('load', settle, { once: true, signal })
    stylesheet.addEventListener('error', settle, { once: true, signal })
  })

  return stylesheetReady.then(() => {
    signal.throwIfAborted()
    root.getBoundingClientRect()
    return document.fonts.ready
  })
}

function waitForBackground(root: HTMLElement, signal: AbortSignal) {
  const background = root.querySelector<HTMLElement>('[data-startup-background]')

  return new Promise<void>((resolve) => {
    if (!background || background.dataset.ready) resolve()
    else background.addEventListener('portfolio:background-ready', () => resolve(), { once: true, signal })
  })
}

function nextFrame(signal: AbortSignal) {
  signal.throwIfAborted()
  if (document.hidden) return Promise.resolve()

  return new Promise<void>((resolve) => {
    const frame = window.requestAnimationFrame(settle)

    function settle() {
      window.cancelAnimationFrame(frame)
      document.removeEventListener('visibilitychange', settle)
      signal.removeEventListener('abort', settle)
      resolve()
    }

    document.addEventListener('visibilitychange', settle, { once: true })
    signal.addEventListener('abort', settle, { once: true })
  })
}

async function decodeVisibleImages(root: HTMLElement, signal: AbortSignal) {
  signal.throwIfAborted()
  document.getElementById(window.location.hash.slice(1))?.scrollIntoView({ behavior: 'instant' })

  const images = [...root.querySelectorAll('img')].filter((image) => {
    const bounds = image.getBoundingClientRect()
    return (
      bounds.width > 0 &&
      bounds.height > 0 &&
      bounds.bottom > 0 &&
      bounds.top < window.innerHeight &&
      bounds.right > 0 &&
      bounds.left < window.innerWidth
    )
  })

  await Promise.all(
    images.map((image) => {
      image.loading = 'eager'
      return image.decode()
    }),
  )
}

export default function StartupLoader() {
  useEffect(() => {
    const loader = document.getElementById('startup-loader')
    const root = document.getElementById('root')
    const progress = document.getElementById('startup-progress')
    if (!loader || !root || !progress || document.documentElement.dataset.startup === 'error') {
      return
    }

    const controller = new AbortController()
    const { signal } = controller
    let exitTimer: number | undefined
    let completed = 0
    document.addEventListener('portfolio:startup-error', () => controller.abort(), { once: true, signal })

    const advance = () => {
      signal.throwIfAborted()
      const value = (++completed / READINESS_CHECKS) * 100
      progress.setAttribute('aria-valuenow', String(value))
      loader.style.setProperty('--startup-value', String(value))
    }

    const prepare = async () => {
      advance()
      const fonts = waitForFonts(root, signal).then(advance)
      const background = waitForBackground(root, signal).then(advance)
      await Promise.all([fonts.then(() => decodeVisibleImages(root, signal)), background])
      await nextFrame(signal)
      await nextFrame(signal)
      advance()

      root.inert = false
      root.removeAttribute('aria-busy')
      document.documentElement.dataset.startup = 'exiting'
      document.dispatchEvent(new Event('portfolio:startup-ready'))
      controller.abort()

      const finish = () => {
        delete document.documentElement.dataset.startup
        loader.remove()
        document.dispatchEvent(new Event('portfolio:startup-complete'))
      }

      if (loader.hidden || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        finish()
      } else {
        loader.inert = true
        loader.setAttribute('aria-hidden', 'true')
        exitTimer = window.setTimeout(finish, EXIT_DURATION)
      }
    }

    void prepare().catch(() => {
      if (!signal.aborted) document.dispatchEvent(new Event('portfolio:startup-error'))
    })

    return () => {
      controller.abort()
      window.clearTimeout(exitTimer)
    }
  }, [])

  return null
}
