const CHECK_EVERY_MS = 30 * 60 * 1000
const MIN_GAP_MS = 60 * 1000
const TAKEOVER_TIMEOUT_MS = 3000
const TEXT_FIELD_SELECTOR =
  'textarea, input:not([type="checkbox"], [type="radio"], [type="button"], [type="submit"], [type="color"], [type="range"])'
const EDGE_SLASHES_RE = /^\/+|\/+$/g
const OPEN_LAYER_SELECTOR = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'

export default defineNuxtPlugin((nuxtApp) => {
  const { app } = useRuntimeConfig()
  const router = useRouter()
  const container = 'serviceWorker' in navigator ? navigator.serviceWorker : undefined
  let registration: ServiceWorkerRegistration | undefined
  let outdated = false
  let switching = false
  let lastCheck = 0

  async function isLatestBuild(): Promise<boolean | undefined> {
    try {
      const response = await fetch(`${joinPath(app.baseURL, app.buildAssetsDir, 'builds/latest.json')}?${Date.now()}`, {
        cache: 'no-store',
      })
      if (!response.ok) return undefined
      const { id } = (await response.json()) as { id?: unknown }
      return id === app.buildId
    } catch {
      return undefined
    }
  }

  async function prepare() {
    if (outdated || switching) return
    if (await isLatestBuild()) {
      registration?.waiting?.postMessage({ type: 'SKIP_WAITING' }, [])
      return
    }
    markOutdated()
  }

  function markOutdated() {
    outdated = true
    if (document.visibilityState === 'hidden' && !isBusy()) switchVersion()
  }

  function switchVersion(target?: string) {
    if (switching) return
    switching = true
    let left = false
    const leave = () => {
      if (left) return
      left = true
      if (target) window.location.assign(target)
      else window.location.reload()
    }
    const next = registration?.waiting
    if (!next || !container) {
      leave()
      return
    }
    container.addEventListener('controllerchange', leave, { once: true })
    setTimeout(leave, TAKEOVER_TIMEOUT_MS)
    next.postMessage({ type: 'SKIP_WAITING' }, [])
  }

  async function checkForUpdate() {
    if (!navigator.onLine || outdated || Date.now() - lastCheck < MIN_GAP_MS) return
    lastCheck = Date.now()
    if (registration) {
      await registration.update().catch(() => undefined)
      return
    }
    if (!container && (await isLatestBuild()) === false) markOutdated()
  }

  function watchRegistration(current: ServiceWorkerRegistration) {
    if (current.waiting && container?.controller) void prepare()
    current.addEventListener('updatefound', () => {
      const installing = current.installing
      installing?.addEventListener('statechange', () => {
        if (installing.state === 'installed' && container?.controller) void prepare()
      })
    })
  }

  async function register() {
    if (!container) return
    try {
      registration = await container.register(joinPath(app.baseURL, 'sw.js'), {
        scope: app.baseURL,
        updateViaCache: 'none',
      })
    } catch {
      return
    }
    watchRegistration(registration)
  }

  container?.addEventListener('controllerchange', () => {
    if (switching) return
    void isLatestBuild().then((latest) => {
      if (latest === false) markOutdated()
    })
  })

  router.beforeResolve((to, from) => {
    if (!outdated || switching || to.path === from.path) return
    switchVersion(joinPath(app.baseURL, to.fullPath))
    return false
  })

  if (!import.meta.dev || import.meta.test) nuxtApp.hook('app:mounted', () => void register())
  useEventListener(document, 'visibilitychange', () => {
    if (document.visibilityState === 'visible') void checkForUpdate()
    else if (outdated && !isBusy()) switchVersion()
  })
  useEventListener(window, 'online', () => void checkForUpdate())
  useIntervalFn(() => void checkForUpdate(), CHECK_EVERY_MS)
})

function isBusy() {
  const active = document.activeElement
  if (active instanceof HTMLElement && (active.isContentEditable || active.matches(TEXT_FIELD_SELECTOR))) return true
  return document.querySelector(OPEN_LAYER_SELECTOR) !== null
}

function joinPath(...parts: string[]) {
  const path = parts
    .map((part) => part.replace(EDGE_SLASHES_RE, ''))
    .filter(Boolean)
    .join('/')
  return `/${path}`
}
