import { Button, Typography } from "@arco-design/web-react"
import { IconRedo, IconUndo } from "@arco-design/web-react/icon"
import { useStore } from "@nanostores/react"

import useGlobalMediaPlayer, { DEFAULT_SEEK_OFFSET } from "@/hooks/useGlobalMediaPlayer"
import { polyglotState } from "@/hooks/useLanguage"
import useScreenWidth from "@/hooks/useScreenWidth"
import { formatMediaTime, isSameTrack } from "@/utils/media"

import "./GlobalAudioBar.css"

const GlobalAudioBar = () => {
  const { isBelowMedium } = useScreenWidth()
  const { polyglot } = useStore(polyglotState)
  const { close, pause, play, seek, state, switchToTrack } = useGlobalMediaPlayer()

  const { candidateTrack, currentTime, currentTrack, duration, errorMessage, status } = state

  if (!polyglot) {
    return null
  }

  if (!currentTrack && !candidateTrack) {
    return null
  }

  const hasCurrentTrack = Boolean(currentTrack?.src)
  const effectiveTrack = currentTrack || candidateTrack
  const effectiveDuration = duration > 0 ? duration : effectiveTrack?.duration || 0
  const hasSeekRange = hasCurrentTrack && effectiveDuration > 0
  const canSwitchToCandidate =
    Boolean(candidateTrack?.src) && (!currentTrack || !isSameTrack(currentTrack, candidateTrack))

  const handleSwitchTrack = () => {
    const nextTrack = candidateTrack || currentTrack
    if (!nextTrack?.src) {
      return
    }

    void switchToTrack(nextTrack, {
      autoplay: true,
      startTime: nextTrack.currentTime,
    })
  }

  const seekBy = (delta) => {
    const target = Math.max(0, currentTime + delta)
    seek(effectiveDuration > 0 ? Math.min(target, effectiveDuration) : target)
  }

  return (
    <section className={`global-audio-bar ${isBelowMedium ? "mobile" : "desktop"}`}>
      <div className="global-audio-bar__header">
        <Typography.Text ellipsis className="global-audio-bar__title">
          {effectiveTrack?.title || polyglot.t("background_audio_unknown_title")}
        </Typography.Text>
        <Button size="mini" type="secondary" onClick={close}>
          {polyglot.t("background_audio_close")}
        </Button>
      </div>

      {canSwitchToCandidate && (
        <Button
          className="global-audio-bar__switch"
          size="mini"
          type="outline"
          onClick={handleSwitchTrack}
        >
          {polyglot.t("background_audio_switch_to_current")}
        </Button>
      )}

      <div className="global-audio-bar__playback">
        <div className="global-audio-bar__controls">
          <Button
            disabled={!hasSeekRange}
            icon={<IconUndo />}
            size="mini"
            aria-label={polyglot.t("background_audio_seek_backward", {
              seconds: DEFAULT_SEEK_OFFSET,
            })}
            onClick={() => seekBy(-DEFAULT_SEEK_OFFSET)}
          />
          <Button
            disabled={!hasCurrentTrack}
            size="mini"
            type="primary"
            onClick={() => {
              if (status === "playing") {
                pause()
                return
              }

              void play()
            }}
          >
            {status === "playing"
              ? polyglot.t("background_audio_pause")
              : polyglot.t("background_audio_play")}
          </Button>
          <Button
            disabled={!hasSeekRange}
            icon={<IconRedo />}
            size="mini"
            aria-label={polyglot.t("background_audio_seek_forward", {
              seconds: DEFAULT_SEEK_OFFSET,
            })}
            onClick={() => seekBy(DEFAULT_SEEK_OFFSET)}
          />
        </div>

        <span className="global-audio-bar__time">
          {formatMediaTime(currentTime)} / {formatMediaTime(effectiveDuration)}
        </span>
      </div>

      <input
        className="global-audio-bar__range"
        disabled={!hasSeekRange}
        max={effectiveDuration || 0}
        min={0}
        step={1}
        type="range"
        value={Math.min(currentTime, effectiveDuration || currentTime)}
        onChange={(event) => seek(Number(event.target.value) || 0)}
      />

      {status === "error" && (
        <Typography.Text className="global-audio-bar__error" type="danger">
          {errorMessage || polyglot.t("background_audio_error")}
        </Typography.Text>
      )}
    </section>
  )
}

export default GlobalAudioBar
