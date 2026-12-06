const detectIOSDevice = () => {
  if (globalThis.navigator === undefined) {
    return false
  }

  const { userAgent, platform, maxTouchPoints } = globalThis.navigator
  return /iPad|iPhone|iPod/.test(userAgent) || (platform === "MacIntel" && maxTouchPoints > 1)
}

const detectStandaloneMode = () => {
  if (globalThis.navigator === undefined) {
    return false
  }

  return (
    globalThis.matchMedia?.("(display-mode: standalone)").matches ||
    globalThis.matchMedia?.("(display-mode: fullscreen)").matches ||
    globalThis.navigator.standalone === true
  )
}

const detectIOSSafari = (isIOSDevice, isStandalone) => {
  if (!isIOSDevice) {
    return false
  }

  if (isStandalone) {
    return true
  }

  const { userAgent } = globalThis.navigator
  return /Safari/.test(userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(userAgent)
}

const IS_IOS_DEVICE = detectIOSDevice()

export const IS_IOS_STANDALONE = IS_IOS_DEVICE && detectStandaloneMode()

export const IS_IOS_SAFARI = detectIOSSafari(IS_IOS_DEVICE, IS_IOS_STANDALONE)

export const initPlatformClass = () => {
  if (IS_IOS_SAFARI) {
    document.documentElement.classList.add("ios-safari")
  }

  if (IS_IOS_STANDALONE) {
    document.documentElement.classList.add("ios-pwa")
  }
}

export const getEntryListRoot = (entryListRef) => entryListRef.current?.el ?? entryListRef.current

export const getEntryListScrollElement = (entryListRef) => {
  const node = entryListRef.current
  if (!node) {
    return null
  }

  if (node.contentWrapperEl) {
    return node.contentWrapperEl
  }

  return node.querySelector?.(".simplebar-content-wrapper") ?? node
}

export const getArticleScrollElement = (articleElement) =>
  articleElement?.querySelector(".simplebar-content-wrapper") ??
  articleElement?.querySelector(".scroll-container-native") ??
  articleElement?.querySelector(".scroll-container")
