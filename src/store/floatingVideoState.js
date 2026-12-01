import { atom } from "nanostores"

// { entryId, startTime, title, videoId } | null
export const floatingVideoState = atom(null)

export const openFloatingVideo = ({ entryId = null, startTime = 0, title = "", videoId }) => {
  if (!videoId) {
    return
  }

  floatingVideoState.set({
    entryId,
    // Changing the key remounts the player even when reopening the same video
    key: Date.now(),
    startTime: Math.max(0, Number(startTime) || 0),
    title,
    videoId,
  })
}

export const closeFloatingVideo = () => {
  floatingVideoState.set(null)
}
