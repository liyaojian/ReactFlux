import { Button, Typography } from "@arco-design/web-react"
import { IconClose, IconDown, IconLaunch, IconUp } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"

import { polyglotState } from "@/hooks/useLanguage"
import { closeFloatingVideo, floatingVideoState } from "@/store/floatingVideoState"
import { mediaPlayerState } from "@/store/mediaPlayerState"
import {
  attachYouTubePlayer,
  buildYouTubeEmbedSrc,
  isDocumentPictureInPictureSupported,
} from "@/utils/youtube"

import "./FloatingVideoPlayer.css"

const PROGRESS_POLL_INTERVAL = 1000
const PIP_WINDOW_SIZE = { height: 270, width: 480 }
const PIP_IFRAME_STYLE = { border: 0, display: "block", height: "100vh", width: "100vw" }
const IFRAME_ALLOW =
  "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"

const clamp = (value, minimum, maximum) => Math.min(maximum, Math.max(minimum, value))

// Keyed by the opened video so every open starts with fresh state
const FloatingVideoWindow = ({ video }) => {
  const { candidateTrack, currentTrack } = useStore(mediaPlayerState)
  const { polyglot } = useStore(polyglotState)

  const containerRef = useRef(null)
  const dragRef = useRef(null)
  const playerRef = useRef(null)
  const pipWindowRef = useRef(null)
  const currentTimeRef = useRef(video.startTime)

  // Resume position for the next iframe mount (inline <-> picture-in-picture)
  const [startTime, setStartTime] = useState(video.startTime)
  const [pipWindow, setPipWindow] = useState(null)
  const [collapsed, setCollapsed] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [offset, setOffset] = useState({ x: 0, y: 0 })

  const readCurrentTime = () => {
    const time = Number(playerRef.current?.getCurrentTime?.())
    if (Number.isFinite(time) && time > 0) {
      currentTimeRef.current = time
    }
    return currentTimeRef.current
  }

  useEffect(() => {
    const timer = setInterval(() => {
      readCurrentTime()
    }, PROGRESS_POLL_INTERVAL)

    return () => {
      clearInterval(timer)
      playerRef.current = null
      pipWindowRef.current?.close()
    }
  }, [])

  useEffect(() => {
    const handleResize = () => setOffset({ x: 0, y: 0 })
    globalThis.addEventListener("resize", handleResize)
    return () => globalThis.removeEventListener("resize", handleResize)
  }, [])

  const handleIframeLoad = async (event) => {
    const iframe = event.currentTarget
    playerRef.current = null

    try {
      const player = await attachYouTubePlayer(iframe)
      if (iframe.isConnected) {
        playerRef.current = player
      }
    } catch {
      // Without the API the video still plays, it just can't hand over its position
    }
  }

  const handlePopOut = async () => {
    const time = readCurrentTime()

    try {
      const win = await globalThis.documentPictureInPicture.requestWindow(PIP_WINDOW_SIZE)
      win.document.title = video.title || polyglot.t("floating_video_unknown_title")
      Object.assign(win.document.body.style, {
        background: "#000",
        margin: "0",
        overflow: "hidden",
      })
      win.addEventListener(
        "pagehide",
        () => {
          setStartTime(readCurrentTime())
          pipWindowRef.current = null
          setPipWindow(null)
        },
        { once: true },
      )

      setStartTime(time)
      pipWindowRef.current = win
      setPipWindow(win)
    } catch {
      // The browser refused to open the window; keep playing inline
    }
  }

  const handlePointerDown = (event) => {
    if (event.button !== 0 || event.target.closest("button")) {
      return
    }

    dragRef.current = {
      origin: offset,
      pointerId: event.pointerId,
      rect: containerRef.current.getBoundingClientRect(),
      startX: event.clientX,
      startY: event.clientY,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    setIsDragging(true)
  }

  const handlePointerMove = (event) => {
    const drag = dragRef.current
    if (drag?.pointerId !== event.pointerId) {
      return
    }

    const { origin, rect, startX, startY } = drag
    const deltaX = clamp(event.clientX - startX, -rect.left, globalThis.innerWidth - rect.right)
    const deltaY = clamp(event.clientY - startY, -rect.top, globalThis.innerHeight - rect.bottom)
    setOffset({ x: origin.x + deltaX, y: origin.y + deltaY })
  }

  const handlePointerEnd = (event) => {
    if (dragRef.current?.pointerId !== event.pointerId) {
      return
    }

    dragRef.current = null
    setIsDragging(false)
  }

  const title = video.title || polyglot.t("floating_video_unknown_title")
  const hasAudioBar = Boolean(currentTrack || candidateTrack)
  const className = [
    "floating-video",
    collapsed && "collapsed",
    isDragging && "dragging",
    hasAudioBar && "with-audio-bar",
  ]
    .filter(Boolean)
    .join(" ")

  const iframe = (
    <iframe
      key={pipWindow ? "pip" : "inline"}
      allowFullScreen
      allow={IFRAME_ALLOW}
      className="floating-video__iframe"
      referrerPolicy="strict-origin-when-cross-origin"
      src={buildYouTubeEmbedSrc({ startTime, videoId: video.videoId })}
      style={pipWindow ? PIP_IFRAME_STYLE : undefined}
      title={title}
      onLoad={handleIframeLoad}
    />
  )

  return (
    <section
      ref={containerRef}
      className={className}
      style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }}
    >
      <div
        className="floating-video__header"
        onPointerCancel={handlePointerEnd}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
      >
        <Typography.Text ellipsis className="floating-video__title">
          {title}
        </Typography.Text>
        <div className="floating-video__actions">
          {isDocumentPictureInPictureSupported() && (
            <Button
              icon={<IconLaunch />}
              size="mini"
              title={polyglot.t(pipWindow ? "floating_video_return" : "floating_video_pop_out")}
              type="text"
              aria-label={polyglot.t(
                pipWindow ? "floating_video_return" : "floating_video_pop_out",
              )}
              onClick={pipWindow ? () => pipWindow.close() : handlePopOut}
            />
          )}
          {!pipWindow && (
            <Button
              icon={collapsed ? <IconUp /> : <IconDown />}
              size="mini"
              title={polyglot.t(collapsed ? "floating_video_expand" : "floating_video_collapse")}
              type="text"
              aria-label={polyglot.t(
                collapsed ? "floating_video_expand" : "floating_video_collapse",
              )}
              onClick={() => setCollapsed((value) => !value)}
            />
          )}
          <Button
            aria-label={polyglot.t("floating_video_close")}
            icon={<IconClose />}
            size="mini"
            title={polyglot.t("floating_video_close")}
            type="text"
            onClick={closeFloatingVideo}
          />
        </div>
      </div>

      <div className="floating-video__body">
        {pipWindow ? (
          <Typography.Text className="floating-video__placeholder">
            {polyglot.t("floating_video_in_pip")}
          </Typography.Text>
        ) : (
          iframe
        )}
      </div>

      {pipWindow && createPortal(iframe, pipWindow.document.body)}
    </section>
  )
}

const FloatingVideoPlayer = () => {
  const video = useStore(floatingVideoState)
  const { polyglot } = useStore(polyglotState)

  if (!polyglot || !video) {
    return null
  }

  return <FloatingVideoWindow key={video.key} video={video} />
}

export default FloatingVideoPlayer
