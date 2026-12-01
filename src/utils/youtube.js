const YOUTUBE_API_SRC = "https://www.youtube.com/iframe_api"
const YOUTUBE_API_TIMEOUT = 10_000
const YOUTUBE_PLAYER_READY_TIMEOUT = 5000
const YOUTUBE_VIDEO_ID_PATTERN = /^[\w-]{11}$/

const attachedPlayers = new WeakMap()
const apiPromises = new WeakMap()

const isYouTubeHost = (hostname) =>
  /(^|\.)youtube\.com$/i.test(hostname) || /(^|\.)youtube-nocookie\.com$/i.test(hostname)

const parseStartTime = (value) => {
  if (!value) {
    return 0
  }

  if (/^\d+$/.test(value)) {
    return Number(value)
  }

  const match = value.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i)
  if (!match) {
    return 0
  }

  const [, hours = 0, minutes = 0, seconds = 0] = match
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds)
}

export const parseYouTubeEmbed = (src) => {
  try {
    const url = new URL(src)
    let videoId = ""

    if (/(^|\.)youtu\.be$/i.test(url.hostname)) {
      videoId = url.pathname.slice(1)
    } else if (isYouTubeHost(url.hostname)) {
      const pathMatch = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([^/?#]+)/)
      videoId = pathMatch ? pathMatch[1] : url.searchParams.get("v") || ""
    }

    if (!YOUTUBE_VIDEO_ID_PATTERN.test(videoId)) {
      return null
    }

    return {
      startTime: parseStartTime(url.searchParams.get("start") || url.searchParams.get("t")),
      videoId,
    }
  } catch {
    return null
  }
}

export const withYouTubeJsApi = (src) => {
  try {
    const url = new URL(src)
    url.searchParams.set("enablejsapi", "1")
    url.searchParams.set("origin", globalThis.location.origin)
    return url.toString()
  } catch {
    return src
  }
}

export const buildYouTubeEmbedSrc = ({ autoplay = true, startTime = 0, videoId }) => {
  const url = new URL(`https://www.youtube-nocookie.com/embed/${videoId}`)
  url.searchParams.set("autoplay", autoplay ? "1" : "0")
  url.searchParams.set("playsinline", "1")
  url.searchParams.set("rel", "0")
  if (startTime > 0) {
    url.searchParams.set("start", `${Math.floor(startTime)}`)
  }
  return withYouTubeJsApi(url.toString())
}

// Each window needs its own API instance: the embed only talks to its parent window,
// which is the Document Picture-in-Picture window when the player is popped out.
const loadYouTubeIframeApi = (win) => {
  if (win.YT?.Player) {
    return Promise.resolve(win.YT)
  }

  const cachedApi = apiPromises.get(win)
  if (cachedApi) {
    return cachedApi
  }

  const promise = new Promise((resolve, reject) => {
    const timeout = win.setTimeout(() => {
      apiPromises.delete(win)
      reject(new Error("Load YouTube iframe API timeout"))
    }, YOUTUBE_API_TIMEOUT)

    const previousReadyHandler = win.onYouTubeIframeAPIReady
    win.onYouTubeIframeAPIReady = () => {
      win.clearTimeout(timeout)
      previousReadyHandler?.()
      resolve(win.YT)
    }

    const script = win.document.createElement("script")
    script.src = YOUTUBE_API_SRC
    script.async = true
    script.addEventListener("error", () => {
      win.clearTimeout(timeout)
      apiPromises.delete(win)
      script.remove()
      reject(new Error("Load YouTube iframe API failed"))
    })
    win.document.head.append(script)
  })

  apiPromises.set(win, promise)
  return promise
}

// Attach the IFrame API to an existing iframe (it must have enablejsapi=1 in its src)
export const attachYouTubePlayer = (iframe) => {
  const win = iframe?.ownerDocument?.defaultView
  if (!win) {
    return Promise.reject(new Error("YouTube iframe is required"))
  }

  const cachedPlayer = attachedPlayers.get(iframe)
  if (cachedPlayer) {
    return cachedPlayer
  }

  const playerPromise = loadYouTubeIframeApi(win).then(
    (YT) =>
      new Promise((resolve, reject) => {
        const timeout = win.setTimeout(() => {
          reject(new Error("YouTube player ready timeout"))
        }, YOUTUBE_PLAYER_READY_TIMEOUT)

        new YT.Player(iframe, {
          events: {
            onReady: (event) => {
              win.clearTimeout(timeout)
              resolve(event.target)
            },
          },
        })
      }),
  )

  playerPromise.catch(() => attachedPlayers.delete(iframe))
  attachedPlayers.set(iframe, playerPromise)
  return playerPromise
}

export const getYouTubePlaybackSnapshot = async (iframe) => {
  try {
    const player = await attachYouTubePlayer(iframe)
    return {
      currentTime: Math.max(0, Number(player.getCurrentTime?.()) || 0),
      // 1 is YT.PlayerState.PLAYING
      isPlaying: player.getPlayerState?.() === 1,
      player,
    }
  } catch {
    return null
  }
}

export const isDocumentPictureInPictureSupported = () =>
  Boolean(globalThis.documentPictureInPicture?.requestWindow)
