// Temporary iOS PWA layout diagnostics. Remove once the safe-area issue is resolved.
// Enable: open with ?debug=layout, or tap the top 60px of the screen 5 times within 2s.
const STORAGE_KEY = "debugLayout"
const TAP_COUNT = 5
const TAP_WINDOW_MS = 2000
const TAP_ZONE_HEIGHT = 60

const round = (value) => (typeof value === "number" ? Math.round(value * 10) / 10 : value)

const measureSafeArea = () => {
  const probe = document.createElement("div")
  probe.style.cssText =
    "position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;" +
    "padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)"
  document.body.append(probe)
  const style = getComputedStyle(probe)
  const result = {
    top: style.paddingTop,
    right: style.paddingRight,
    bottom: style.paddingBottom,
    left: style.paddingLeft,
  }
  probe.remove()
  return result
}

const measureUnit = (unit) => {
  const probe = document.createElement("div")
  probe.style.cssText = `position:fixed;top:0;left:0;width:0;height:100${unit};visibility:hidden;pointer-events:none`
  document.body.append(probe)
  const { height } = probe.getBoundingClientRect()
  probe.remove()
  return round(height)
}

const rectOf = (selector) => {
  const element = document.querySelector(selector)
  if (!element) {
    return "-"
  }
  const rect = element.getBoundingClientRect()
  return `top ${round(rect.top)} / bottom ${round(rect.bottom)} / h ${round(rect.height)}`
}

const collect = (state) => {
  const viewport = globalThis.visualViewport
  const scroller = document.scrollingElement ?? document.documentElement
  const safeArea = measureSafeArea()

  return [
    ["UA", navigator.userAgent],
    ["html.class", document.documentElement.className || "(none)"],
    [
      "display-mode",
      ["standalone", "fullscreen", "minimal-ui", "browser"].find(
        (mode) => matchMedia(`(display-mode: ${mode})`).matches,
      ),
    ],
    ["navigator.standalone", String(navigator.standalone)],
    ["screen", `${screen.width} x ${screen.height}, dpr ${devicePixelRatio}`],
    ["innerHeight", round(globalThis.innerHeight)],
    ["html.clientHeight", round(document.documentElement.clientHeight)],
    ["vv.height / offsetTop", `${round(viewport?.height)} / ${round(viewport?.offsetTop)}`],
    ["vv.pageTop / scale", `${round(viewport?.pageTop)} / ${round(viewport?.scale)}`],
    [
      "100vh / dvh / svh / lvh",
      ["vh", "dvh", "svh", "lvh"].map((unit) => measureUnit(unit)).join(" / "),
    ],
    ["safe-area T R B L", `${safeArea.top} ${safeArea.right} ${safeArea.bottom} ${safeArea.left}`],
    ["scrollingElement.scrollTop", round(scroller.scrollTop)],
    ["scrollY", round(globalThis.scrollY)],
    ["body.scrollTop", round(document.body.scrollTop)],
    ["max scrollTop seen", round(state.maxScrollTop)],
    ["#root", rectOf("#root")],
    [".app", rectOf(".app")],
    [".main", rectOf(".main")],
    [".search-and-sort-bar", rectOf(".search-and-sort-bar")],
    [".entry-panel", rectOf(".entry-panel")],
    [".article-container", rectOf(".article-container")],
    [".action-buttons", rectOf(".action-buttons")],
    ["events", state.events.join("\n") || "-"],
  ]
}

const mountPanel = () => {
  const state = { maxScrollTop: 0, events: [], collapsed: false }
  const panel = document.createElement("div")
  panel.style.cssText =
    "position:fixed;left:8px;right:8px;top:30%;z-index:2147483647;max-height:60%;overflow:auto;" +
    "padding:8px;border-radius:8px;background:rgba(0,0,0,0.82);color:#0f0;" +
    "font:10px/1.35 ui-monospace,Menlo,monospace;white-space:pre-wrap;word-break:break-all;" +
    "-webkit-user-select:text;user-select:text"

  const toolbar = document.createElement("div")
  toolbar.style.cssText = "display:flex;gap:8px;margin-bottom:6px"
  const makeButton = (label, onClick) => {
    const button = document.createElement("button")
    button.textContent = label
    button.style.cssText = "font:11px sans-serif;padding:2px 8px"
    button.addEventListener("click", onClick)
    toolbar.append(button)
  }
  const body = document.createElement("div")

  const render = () => {
    body.textContent = state.collapsed
      ? ""
      : collect(state)
          .map(([key, value]) => `${key}: ${value}`)
          .join("\n")
  }

  const logEvent = (name) => {
    const scroller = document.scrollingElement ?? document.documentElement
    const time = new Date().toLocaleTimeString()
    state.events.unshift(
      `${time} ${name} scrollTop=${round(scroller.scrollTop)} innerH=${round(globalThis.innerHeight)} vvH=${round(globalThis.visualViewport?.height)} vvTop=${round(globalThis.visualViewport?.offsetTop)}`,
    )
    state.events.length = Math.min(state.events.length, 12)
    render()
  }

  makeButton("刷新", render)
  makeButton("折叠", () => {
    state.collapsed = !state.collapsed
    render()
  })
  makeButton("清空事件", () => {
    state.events = []
    state.maxScrollTop = 0
    render()
  })
  makeButton("关闭", () => {
    localStorage.removeItem(STORAGE_KEY)
    panel.remove()
    clearInterval(timer)
  })

  panel.append(toolbar, body)
  document.body.append(panel)

  const trackScroll = () => {
    const scroller = document.scrollingElement ?? document.documentElement
    if (scroller.scrollTop > state.maxScrollTop) {
      state.maxScrollTop = scroller.scrollTop
      logEvent("doc-scroll")
    }
  }

  globalThis.addEventListener("scroll", trackScroll, { passive: true })
  globalThis.addEventListener("resize", () => logEvent("resize"))
  globalThis.addEventListener("orientationchange", () => logEvent("orientationchange"))
  globalThis.visualViewport?.addEventListener("resize", () => logEvent("vv-resize"))
  globalThis.visualViewport?.addEventListener("scroll", () => logEvent("vv-scroll"))
  document.addEventListener("focusin", (event) => logEvent(`focusin ${event.target.tagName}`))
  document.addEventListener("focusout", (event) => logEvent(`focusout ${event.target.tagName}`))
  document.addEventListener("visibilitychange", () =>
    logEvent(`visibility ${document.visibilityState}`),
  )

  const timer = setInterval(() => {
    trackScroll()
    render()
  }, 1000)

  logEvent("mount")
}

const initLayoutDebug = () => {
  if (new URLSearchParams(location.search).get("debug") === "layout") {
    localStorage.setItem(STORAGE_KEY, "1")
  }

  let mounted = false
  const mount = () => {
    if (mounted) {
      return
    }
    mounted = true
    mountPanel()
  }

  if (localStorage.getItem(STORAGE_KEY) === "1") {
    if (document.body) {
      mount()
    } else {
      document.addEventListener("DOMContentLoaded", mount, { once: true })
    }
  }

  let taps = []
  document.addEventListener(
    "touchend",
    (event) => {
      const touch = event.changedTouches[0]
      if (!touch || touch.clientY > TAP_ZONE_HEIGHT) {
        taps = []
        return
      }
      const now = Date.now()
      taps = [...taps.filter((time) => now - time < TAP_WINDOW_MS), now]
      if (taps.length >= TAP_COUNT) {
        taps = []
        localStorage.setItem(STORAGE_KEY, "1")
        mount()
      }
    },
    { capture: true, passive: true },
  )
}
export default initLayoutDebug
