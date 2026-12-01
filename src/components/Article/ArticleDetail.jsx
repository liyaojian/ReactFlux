import { Alert, Button, Divider, Message, Spin, Tag, Typography } from "@arco-design/web-react"
import { useStore } from "@nanostores/react"
import ReactHtmlParser, { domToReact } from "html-react-parser"
import { littlefoot } from "littlefoot"
import { forwardRef, useEffect, useMemo, useRef, useState } from "react"
import { useNavigate } from "react-router"
import SimpleBar from "simplebar-react"
import Lightbox from "yet-another-react-lightbox"
import Counter from "yet-another-react-lightbox/plugins/counter"
import Fullscreen from "yet-another-react-lightbox/plugins/fullscreen"
import Zoom from "yet-another-react-lightbox/plugins/zoom"
import "yet-another-react-lightbox/styles.css"
import "yet-another-react-lightbox/plugins/counter.css"

import CodeBlock from "./CodeBlock"
import ImageLinkTag from "./ImageLinkTag"
import ImageOverlayButton from "./ImageOverlayButton"

import CustomLink from "@/components/ui/CustomLink"
import FadeTransition from "@/components/ui/FadeTransition"
import PlyrPlayer from "@/components/ui/PlyrPlayer"
import { requestGlobalTrackSwitch } from "@/hooks/useGlobalMediaPlayer"
import { polyglotState } from "@/hooks/useLanguage"
import usePhotoSlider from "@/hooks/usePhotoSlider"
import useScreenWidth from "@/hooks/useScreenWidth"
import {
  contentState,
  setActiveContent,
  setFilterString,
  setFilterType,
} from "@/store/contentState"
import { openFloatingVideo } from "@/store/floatingVideoState"
import { setCandidateTrack } from "@/store/mediaPlayerState"
import { settingsState } from "@/store/settingsState"
import { fetchAISummary, stripHtmlAndGetText } from "@/utils/ai"
import { generateReadableDate, generateReadingTime } from "@/utils/date"
import { extractImageSources } from "@/utils/images"
import { extractPlayableMediaCandidate } from "@/utils/media"
import { IS_IOS_SAFARI } from "@/utils/platform"
import { getYouTubePlaybackSnapshot, parseYouTubeEmbed, withYouTubeJsApi } from "@/utils/youtube"
import "./ArticleDetail.css"
import "./littlefoot.css"

const handleLinkWithImage = (node, imageSources, togglePhotoSlider, playerOptions) => {
  const imgNodes = node.children.filter((child) => child.type === "tag" && child.name === "img")

  if (imgNodes.length > 0) {
    // If there are multiple images, render them with link display
    if (imgNodes.length > 1) {
      return (
        <div className="image-wrapper">
          <div className="image-container">
            {imgNodes.map((imgNode, index) => (
              <div key={`link-img-${index}`}>
                {handleImage(imgNode, imageSources, togglePhotoSlider, playerOptions)}
              </div>
            ))}
            <ImageLinkTag href={node.attribs.href} />
          </div>
        </div>
      )
    }

    // Single image case
    const index = imageSources.indexOf(imgNodes[0].attribs.src)
    return (
      <ImageOverlayButton
        index={index}
        isLinkWrapper={true}
        node={node}
        togglePhotoSlider={togglePhotoSlider}
      />
    )
  }
  return node
}

const handleBskyVideo = (node, playerOptions) => {
  const isBskyVideo = /video\.bsky\.app.*thumbnail\.jpg$/.test(node.attribs.src)
  if (isBskyVideo) {
    const thumbnailUrl = node.attribs.src
    const playlistUrl = thumbnailUrl.replace("thumbnail.jpg", "playlist.m3u8")

    return <PlyrPlayer poster={thumbnailUrl} src={playlistUrl} {...playerOptions} />
  }
  return null
}

const handleImage = (node, imageSources, togglePhotoSlider, playerOptions) => {
  const bskyVideoPlayer = handleBskyVideo(node, playerOptions)
  if (bskyVideoPlayer) {
    return bskyVideoPlayer
  }

  const index = imageSources.indexOf(node.attribs.src)
  return <ImageOverlayButton index={index} node={node} togglePhotoSlider={togglePhotoSlider} />
}

const htmlEntities = {
  "&#39;": "'",
  "&quot;": '"',
  "&lt;": "<",
  "&gt;": ">",
  "&amp;": "&",
}

const decodeAndParseCodeContent = (preElement) => {
  return preElement.children
    .map((child) => {
      if (child.type === "tag" && child.name === "p") {
        return `${child.children[0]?.data ?? ""}\n`
      }
      if (child.type === "tag" && child.name === "strong") {
        return child.children[0]?.data ?? ""
      }
      return child.data ?? (child.name === "br" ? "\n" : "")
    })
    .join("")
    .replaceAll(
      new RegExp(Object.keys(htmlEntities).join("|"), "g"),
      (match) => htmlEntities[match],
    )
}

const handleTableBasedCode = (node) => {
  const tbody = node.children.find((child) => child.name === "tbody")
  if (!tbody) {
    return null
  }

  const tr = tbody.children.find((child) => child.name === "tr")
  if (!tr) {
    return null
  }

  // Filter for td elements to handle whitespace text nodes
  const tdElements = tr.children.filter((child) => child.name === "td")
  if (tdElements.length !== 2) {
    return null
  }

  const [, codeTd] = tdElements
  const codePre = codeTd.children.find((child) => child.name === "pre")

  if (!codePre) {
    return null
  }

  // Check if there's a <code> element inside the pre
  const codeElement = codePre.children?.find((child) => child.name === "code")
  if (codeElement) {
    return decodeAndParseCodeContent(codeElement)
  }

  return decodeAndParseCodeContent(codePre)
}

// Remove empty td elements from table-based layout content
const handleContentTable = (node) => {
  const tbody = node.children.find((child) => child.name === "tbody")
  if (!tbody) {
    return null
  }

  for (const tr of tbody.children) {
    if (tr.name === "tr") {
      tr.children = tr.children.filter(
        (td) =>
          td.name === "td" &&
          td.children?.length > 0 &&
          td.children.some((child) => child.data?.trim() || child.children?.length),
      )
    }
  }

  return node
}

// Helper function to process figcaption content
const processFigcaptionContent = (children) => {
  if (!children) {
    return null
  }

  return children.map((child, index) => {
    if (child.type === "text") {
      return child.data
    }
    if (child.type === "tag") {
      const Tag = child.name
      const props = child.attribs || {}

      if (child.name === "br") {
        return null
      }

      return (
        <Tag key={index} {...props}>
          {child.children ? processFigcaptionContent(child.children) : null}
        </Tag>
      )
    }
    return null
  })
}

const handleFigure = (node, imageSources, togglePhotoSlider, options, playerOptions) => {
  const firstChild = node.children[0]
  const hasImages = node.children.some((child) => child.name === "img")

  // Handle code blocks wrapped in figure
  if (firstChild?.name === "pre") {
    const codeContent = decodeAndParseCodeContent(firstChild)
    return codeContent ? <CodeBlock>{codeContent}</CodeBlock> : null
  }

  // Handle table-based code blocks with line numbers
  if (firstChild?.name === "table") {
    const codeContent = handleTableBasedCode(firstChild)
    return codeContent ? <CodeBlock>{codeContent}</CodeBlock> : null
  }

  // Handle multiple images in figure with figcaption support
  if (hasImages) {
    return (
      <figure>
        {node.children.map((child, index) => {
          if (child.name === "img") {
            return (
              <div key={`figure-img-${index}`}>
                {handleImage(child, imageSources, togglePhotoSlider, playerOptions)}
              </div>
            )
          }
          if (child.name === "figcaption") {
            return (
              <figcaption key={`figure-caption-${index}`}>
                {processFigcaptionContent(child.children)}
              </figcaption>
            )
          }
          return domToReact([child], options)
        })}
      </figure>
    )
  }

  return null
}

const handleCodeBlock = (node) => {
  // Remove line number text for code blocks in VuePress / VitePress
  let currentNode = node.next
  while (currentNode) {
    const nextNode = currentNode.next
    const isLineNumber = currentNode.type === "text" && /^\d+(<br>|\n)*/.test(currentNode.data)
    const isBreak = currentNode.type === "tag" && currentNode.name === "br"

    if (isLineNumber || isBreak) {
      currentNode.data = ""
      currentNode.type = "text"
    }
    currentNode = nextNode
  }

  // Extract code content
  const codeContent =
    node.children[0]?.name === "code"
      ? decodeAndParseCodeContent(node.children[0])
      : decodeAndParseCodeContent(node)

  return <CodeBlock>{codeContent}</CodeBlock>
}

const handleVideo = (node, playerOptions) => {
  const sourceNode = node.children?.find((child) => child.name === "source" && child.attribs?.src)

  const videoSrc = sourceNode?.attribs.src || node.attribs.src

  if (!videoSrc) {
    return node
  }

  return (
    <PlyrPlayer
      poster={node.attribs.poster}
      sourceType={sourceNode?.attribs.type}
      src={videoSrc}
      {...playerOptions}
    />
  )
}

const YOUTUBE_SNAPSHOT_TIMEOUT = 3000

const isSafeIframeSrc = (src) => /^https?:\/\//i.test(src)
const isValidCid = (cid) => /^[0-9]+$/.test(`${cid || ""}`)

const parseBilibiliIframeInfo = (src) => {
  try {
    const url = new URL(src)
    const isBilibiliHost = /(^|\.)bilibili\.com$/i.test(url.hostname)
    const isBilibiliPlayerHost = /(^|\.)player\.bilibili\.com$/i.test(url.hostname)
    const isMobilePlayerPath = /\/blackboard\/html5mobileplayer\.html$/i.test(url.pathname)
    const isPlayerPath = /\/player\.html$/i.test(url.pathname)

    if (!((isBilibiliHost && isMobilePlayerPath) || (isBilibiliPlayerHost && isPlayerPath))) {
      return null
    }

    return {
      aid: url.searchParams.get("aid") || "",
      bvid: url.searchParams.get("bvid") || "",
      cid: url.searchParams.get("cid") || "",
      page: url.searchParams.get("p") || url.searchParams.get("page") || "1",
    }
  } catch {
    return null
  }
}

const buildBilibiliEmbedSrc = ({ aid, bvid, cid, page }) => {
  const playerUrl = new URL("https://player.bilibili.com/player.html")
  playerUrl.searchParams.set("isOutside", "true")
  playerUrl.searchParams.set("autoplay", "0")
  playerUrl.searchParams.set("page", page || "1")
  playerUrl.searchParams.set("high_quality", "1")
  playerUrl.searchParams.set("as_wide", "1")
  playerUrl.searchParams.set("danmaku", "0")
  playerUrl.searchParams.set("refer", "1")
  if (aid) {
    playerUrl.searchParams.set("aid", aid)
  }
  if (bvid) {
    playerUrl.searchParams.set("bvid", bvid)
  }
  if (isValidCid(cid)) {
    playerUrl.searchParams.set("cid", cid)
  }
  return playerUrl.toString()
}

const parseBilibiliVideoUrl = (urlString) => {
  try {
    const url = new URL(urlString)
    if (!/(^|\.)bilibili\.com$/i.test(url.hostname)) {
      return null
    }

    const videoMatch = url.pathname.match(/\/video\/(BV[0-9A-Za-z]+|av[0-9]+)/i)
    if (!videoMatch) {
      return null
    }

    const rawVideoId = videoMatch[1]
    const isAv = /^av/i.test(rawVideoId)
    return {
      aid: isAv ? rawVideoId.replace(/^av/i, "") : "",
      bvid: isAv ? "" : rawVideoId,
      cid: "",
      page: url.searchParams.get("p") || url.searchParams.get("page") || "1",
    }
  } catch {
    return null
  }
}

const resolveBilibiliCidByBvid = (bvid) => {
  return new Promise((resolve, reject) => {
    if (!bvid || globalThis.window === undefined) {
      reject(new Error("Bilibili bvid is required"))
      return
    }

    const callbackName = `__rfBiliCb_${Date.now()}_${Math.random().toString(36).slice(2)}`
    const script = document.createElement("script")
    const timeout = globalThis.window.setTimeout(() => {
      cleanup()
      reject(new Error("Resolve bilibili cid timeout"))
    }, 8000)

    const cleanup = () => {
      globalThis.window.clearTimeout(timeout)
      delete globalThis.window[callbackName]
      script.remove()
    }

    globalThis.window[callbackName] = (payload) => {
      const cid = payload?.data?.pages?.[0]?.cid || payload?.data?.cid
      cleanup()
      if (isValidCid(cid)) {
        resolve(`${cid}`)
        return
      }
      reject(new Error("Resolve bilibili cid failed"))
    }

    script.addEventListener("error", () => {
      cleanup()
      reject(new Error("Load bilibili jsonp failed"))
    })
    script.src = `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(
      bvid,
    )}&jsonp=jsonp&callback=${callbackName}`
    script.async = true
    document.body.append(script)
  })
}

const BilibiliIframe = ({ src, attribs }) => {
  const initialInfo = parseBilibiliIframeInfo(src)
  const [resolvedCid, setResolvedCid] = useState(
    isValidCid(initialInfo?.cid) ? initialInfo.cid : "",
  )

  useEffect(() => {
    let cancelled = false
    const info = parseBilibiliIframeInfo(src)
    if (!info || isValidCid(info.cid) || !info.bvid) {
      return
    }

    resolveBilibiliCidByBvid(info.bvid)
      .then((cid) => {
        if (!cancelled) {
          setResolvedCid(cid)
        }
        return cid
      })
      .catch(() => null)

    return () => {
      cancelled = true
    }
  }, [src])

  const info = parseBilibiliIframeInfo(src)
  const normalizedSrc = info
    ? buildBilibiliEmbedSrc({ ...info, cid: resolvedCid || info.cid })
    : src
  const { allowfullscreen, frameborder, ...restAttribs } = attribs || {}
  const iframeTitle = restAttribs.title || "Bilibili video"

  return (
    <iframe
      {...restAttribs}
      allowFullScreen={allowfullscreen !== "false"}
      frameBorder={frameborder || "0"}
      loading="lazy"
      referrerPolicy="origin"
      src={normalizedSrc}
      title={iframeTitle}
      allow={
        restAttribs.allow ||
        "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
      }
    />
  )
}

const YouTubeIframe = ({ attribs, embed, entryId, mediaTitle, src }) => {
  const { polyglot } = useStore(polyglotState)
  const iframeRef = useRef(null)
  const [isOpening, setIsOpening] = useState(false)

  const { allowfullscreen, frameborder, ...restAttribs } = attribs || {}
  const iframeTitle = restAttribs.title || "YouTube video"
  const jsApiSrc = useMemo(() => withYouTubeJsApi(src), [src])

  const handleOpenFloating = async () => {
    setIsOpening(true)
    const snapshot = await Promise.race([
      getYouTubePlaybackSnapshot(iframeRef.current),
      new Promise((resolve) => setTimeout(() => resolve(null), YOUTUBE_SNAPSHOT_TIMEOUT)),
    ])
    snapshot?.player?.pauseVideo?.()
    setIsOpening(false)

    openFloatingVideo({
      entryId,
      startTime: snapshot?.currentTime || embed.startTime,
      title: mediaTitle || "",
      videoId: embed.videoId,
    })
  }

  return (
    <>
      <iframe
        {...restAttribs}
        ref={iframeRef}
        allowFullScreen={allowfullscreen !== "false"}
        frameBorder={frameborder || "0"}
        loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin"
        src={jsApiSrc}
        title={iframeTitle}
        allow={
          restAttribs.allow ||
          "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        }
      />
      <div className="youtube-floating-action">
        <Button loading={isOpening} size="mini" type="outline" onClick={handleOpenFloating}>
          {polyglot?.t("floating_video_open") || "Mini player"}
        </Button>
      </div>
    </>
  )
}

const handleIframe = (node, playerOptions) => {
  const src = node.attribs?.src
  if (!src || !isSafeIframeSrc(src)) {
    return null
  }

  if (parseBilibiliIframeInfo(src)) {
    return <BilibiliIframe attribs={node.attribs} src={src} />
  }

  const { allowfullscreen, frameborder, ...restAttribs } = node.attribs || {}
  const iframeTitle = restAttribs.title || "Embedded content"

  const youTubeEmbed = parseYouTubeEmbed(src)
  if (youTubeEmbed) {
    return (
      <YouTubeIframe
        attribs={node.attribs}
        embed={youTubeEmbed}
        entryId={playerOptions?.entryId}
        mediaTitle={playerOptions?.mediaTitle}
        src={src}
      />
    )
  }

  return (
    <iframe
      {...restAttribs}
      allowFullScreen={allowfullscreen !== "false"}
      frameBorder={frameborder || "0"}
      loading="lazy"
      referrerPolicy="strict-origin-when-cross-origin"
      src={src}
      title={iframeTitle}
      allow={
        restAttribs.allow ||
        "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
      }
    />
  )
}

const BLOCKED_CONTENT_TAGS = new Set(["script", "style", "link", "meta", "head", "html", "body"])

const getHtmlParserOptions = (imageSources, togglePhotoSlider, playerOptions) => {
  const options = {
    replace: (node) => {
      if (node.type !== "tag") {
        return node
      }

      if (BLOCKED_CONTENT_TAGS.has(node.name)) {
        return null
      }

      // Prevent external content from overriding app typography/layout.
      if (node.attribs?.style && node.name !== "iframe") {
        delete node.attribs.style
      }

      switch (node.name) {
        case "a": {
          return node.children.length > 0
            ? handleLinkWithImage(node, imageSources, togglePhotoSlider, playerOptions)
            : node
        }
        case "img": {
          return handleImage(node, imageSources, togglePhotoSlider, playerOptions)
        }
        case "pre": {
          return handleCodeBlock(node)
        }
        case "figure": {
          return handleFigure(node, imageSources, togglePhotoSlider, options, playerOptions)
        }
        case "video": {
          return handleVideo(node, playerOptions)
        }
        case "iframe": {
          return handleIframe(node, playerOptions)
        }
        case "table": {
          return handleContentTable(node)
        }
        default: {
          return node
        }
      }
    },
  }
  return options
}

const ArticleDetail = forwardRef((_, ref) => {
  const navigate = useNavigate()
  const { isBelowMedium } = useScreenWidth()

  const { activeContent } = useStore(contentState)
  const { polyglot } = useStore(polyglotState)
  const {
    articleWidth,
    edgeToEdgeImages,
    fontFamily,
    fontSize,
    lightboxSlideAnimation,
    titleAlignment,
  } = useStore(settingsState)
  const scrollContainerRef = useRef(null)
  const titleShellRef = useRef(null)
  const titleMeasureRef = useRef(null)
  const titleMeasureTextRef = useRef(null)
  const titleMeasureToggleRef = useRef(null)

  const { isPhotoSliderVisible, setIsPhotoSliderVisible, selectedIndex, setSelectedIndex } =
    usePhotoSlider()

  const handleAuthorFilter = () => {
    setFilterType("author")
    setFilterString(activeContent.author)
    if (isBelowMedium) {
      setActiveContent(null)
    }
  }

  const [aiSummary, setAiSummary] = useState("")
  const [isSummarizing, setIsSummarizing] = useState(false)
  const [aiSummaryError, setAiSummaryError] = useState("")
  const [isTitleExpanded, setIsTitleExpanded] = useState(false)
  const [shouldShowTitleToggle, setShouldShowTitleToggle] = useState(false)
  const [collapsedTitleText, setCollapsedTitleText] = useState(activeContent.title || "")

  const handleGenerateSummary = async () => {
    if (!settingsState.get().openaiApiKey) {
      Message.warning(
        polyglot?.t("article_card.ai_summary_configure_missing") || "请先在设置中配置 OpenAI 参数",
      )
      return
    }

    setIsSummarizing(true)
    setAiSummaryError("")
    try {
      const text = stripHtmlAndGetText(activeContent.content)
      const result = await fetchAISummary(text, settingsState.get())
      setAiSummary(result)
    } catch (error) {
      setAiSummaryError(error.message)
      Message.error(
        (polyglot?.t("article_card.ai_summary_error") || "生成 AI 总结失败：%{error}").replace(
          "%{error}",
          error.message,
        ),
      )
    } finally {
      setIsSummarizing(false)
    }
  }

  const togglePhotoSlider = (index) => {
    setSelectedIndex(index)
    setIsPhotoSliderVisible((prev) => !prev)
  }

  const getLightboxAnimationConfig = () => {
    return lightboxSlideAnimation ? { fade: 250 } : { fade: 250, navigation: 0 }
  }

  const imageSources = extractImageSources(activeContent.content)
  const { coverSource, mediaPlayerEnclosure, isMedia } = activeContent
  const mediaCandidateInfo = useMemo(
    () => extractPlayableMediaCandidate(activeContent),
    [activeContent],
  )

  const handleBackgroundPlay = (snapshot) => {
    if (!snapshot?.src) {
      return
    }

    const track = {
      ...snapshot,
      entryId: activeContent.id,
      poster: snapshot.poster || coverSource || "",
      title: snapshot.title || activeContent.title || "",
    }

    setCandidateTrack(track)
    requestGlobalTrackSwitch(track, { autoplay: true, startTime: track.currentTime })
  }

  const playerOptions = {
    entryId: activeContent.id,
    mediaTitle: activeContent.title || "",
    onBackgroundPlay: handleBackgroundPlay,
    showBackgroundAction: true,
  }
  const htmlParserOptions = getHtmlParserOptions(imageSources, togglePhotoSlider, playerOptions)
  const parsedHtml = ReactHtmlParser(activeContent.content, htmlParserOptions)
  const hasIframeTag = /<iframe[\s>]/i.test(activeContent.content || "")
  const bilibiliLinkInfo = parseBilibiliVideoUrl(activeContent.url)
  const fallbackBilibiliSrc =
    !hasIframeTag && bilibiliLinkInfo ? buildBilibiliEmbedSrc(bilibiliLinkInfo) : ""
  // YouTube embeds get the mini player instead, so the hint would only be noise there
  const hasYouTubeIframe = /<iframe[^>]+src=["'][^"']*(youtube\.com|youtube-nocookie\.com)\//i.test(
    activeContent.content || "",
  )
  const isBackgroundAudioUnsupported =
    (mediaCandidateInfo.reason === "iframe-only" && !hasYouTubeIframe) ||
    (Boolean(fallbackBilibiliSrc) && !mediaCandidateInfo.candidate)
  const { id: categoryId, title: categoryTitle } = activeContent.feed.category
  const { id: feedId, title: feedTitle } = activeContent.feed

  const normalizedFontSize = Math.min(1.25, Math.max(0.75, Number(fontSize) || 1.05))

  const getResponsiveMaxWidth = () => {
    if (isBelowMedium) {
      return "90%"
    }
    return `${articleWidth}ch`
  }

  // pretty footnotes
  useEffect(() => {
    const lf = littlefoot()
    return () => {
      lf.unmount()
    }
  }, [activeContent.id])

  // Focus the scrollable area when activeContent changes
  useEffect(() => {
    if (!scrollContainerRef.current) {
      return
    }

    const scrollElement = IS_IOS_SAFARI
      ? scrollContainerRef.current
      : scrollContainerRef.current.getScrollElement?.()
    scrollElement?.focus()
  }, [activeContent.id])

  useEffect(() => {
    setIsTitleExpanded(false)
    setCollapsedTitleText(activeContent.title || "")
  }, [activeContent.id, activeContent.title])

  useEffect(() => {
    const titleShell = titleShellRef.current
    const titleMeasure = titleMeasureRef.current
    const titleMeasureText = titleMeasureTextRef.current
    const titleMeasureToggle = titleMeasureToggleRef.current
    if (!titleShell || !titleMeasure || !titleMeasureText || !titleMeasureToggle) {
      return
    }

    let frameId = 0
    const fullTitle = activeContent.title || ""
    const expandLabel = polyglot?.t("article_card.expand_title_button") || "展开标题"

    const setMeasureContent = (title, includeToggle) => {
      titleMeasureText.textContent = title
      titleMeasureToggle.textContent = expandLabel
      titleMeasureToggle.style.display = includeToggle ? "inline-flex" : "none"
    }

    const getMeasureHeight = () => titleMeasure.getBoundingClientRect().height

    const getCollapsedMaxHeight = () => {
      const previousTitle = titleMeasureText.textContent
      const previousToggleText = titleMeasureToggle.textContent
      const previousToggleDisplay = titleMeasureToggle.style.display

      setMeasureContent("A", false)
      const singleLineHeight = getMeasureHeight()

      titleMeasureText.textContent = previousTitle
      titleMeasureToggle.textContent = previousToggleText
      titleMeasureToggle.style.display = previousToggleDisplay

      return singleLineHeight * 3 + 1
    }

    const updateTitleToggleVisibility = () => {
      globalThis.cancelAnimationFrame(frameId)
      frameId = globalThis.requestAnimationFrame(() => {
        const maxHeight = getCollapsedMaxHeight()
        setMeasureContent(fullTitle, false)

        if (getMeasureHeight() <= maxHeight) {
          setCollapsedTitleText(fullTitle)
          setShouldShowTitleToggle(false)
          setIsTitleExpanded(false)
          return
        }

        let low = 0
        let high = fullTitle.length
        let best = `${fullTitle.slice(0, 1)}...`

        while (low <= high) {
          const middle = Math.floor((low + high) / 2)
          const candidateBase = fullTitle.slice(0, middle).trimEnd()
          const candidate = `${candidateBase || fullTitle.slice(0, 1)}...`

          setMeasureContent(candidate, true)

          if (getMeasureHeight() <= maxHeight) {
            best = candidate
            low = middle + 1
          } else {
            high = middle - 1
          }
        }

        setCollapsedTitleText(best)
        setShouldShowTitleToggle(true)
      })
    }

    updateTitleToggleVisibility()

    if (!globalThis.ResizeObserver) {
      globalThis.addEventListener("resize", updateTitleToggleVisibility)
      return () => {
        globalThis.cancelAnimationFrame(frameId)
        globalThis.removeEventListener("resize", updateTitleToggleVisibility)
      }
    }

    const resizeObserver = new ResizeObserver(updateTitleToggleVisibility)
    resizeObserver.observe(titleShell)

    return () => {
      globalThis.cancelAnimationFrame(frameId)
      resizeObserver.disconnect()
    }
  }, [activeContent.id, activeContent.title, articleWidth, fontFamily, polyglot, titleAlignment])

  useEffect(() => {
    setCandidateTrack(mediaCandidateInfo.candidate)
  }, [mediaCandidateInfo.candidate])

  useEffect(() => {
    return () => {
      setCandidateTrack(null)
    }
  }, [])

  const toggleTitleLabel =
    polyglot?.t(
      isTitleExpanded ? "article_card.collapse_title_button" : "article_card.expand_title_button",
    ) || (isTitleExpanded ? "收起标题" : "展开标题")
  const displayTitleText =
    isTitleExpanded || !shouldShowTitleToggle ? activeContent.title : collapsedTitleText

  const ScrollContainer = IS_IOS_SAFARI ? "div" : SimpleBar
  const scrollContainerProps = IS_IOS_SAFARI
    ? {
        className: "scroll-container scroll-container-native",
        ref: scrollContainerRef,
        tabIndex: -1,
      }
    : {
        className: "scroll-container",
        ref: scrollContainerRef,
        scrollableNodeProps: { tabIndex: -1 },
      }

  return (
    <article
      ref={ref}
      className={`article-content ${edgeToEdgeImages ? "edge-to-edge" : ""}`}
      tabIndex={-1}
    >
      <ScrollContainer {...scrollContainerProps}>
        <FadeTransition y={20}>
          <div
            className="article-header"
            style={{ maxWidth: getResponsiveMaxWidth(), textAlign: titleAlignment }}
          >
            <Typography.Title
              className="article-title"
              heading={3}
              style={{ fontFamily: fontFamily }}
            >
              <span ref={titleShellRef} className="article-title-shell">
                <span className="article-title-inline">
                  {activeContent.url ? (
                    <a
                      className="article-title-text"
                      href={activeContent.url}
                      rel="noopener noreferrer"
                      target="_blank"
                      title={activeContent.title}
                    >
                      {displayTitleText}
                    </a>
                  ) : (
                    <span className="article-title-text" title={activeContent.title}>
                      {displayTitleText}
                    </span>
                  )}
                  {shouldShowTitleToggle && (
                    <button
                      aria-expanded={isTitleExpanded}
                      className="article-title-toggle article-title-toggle-inline"
                      title={toggleTitleLabel}
                      type="button"
                      onClick={() => setIsTitleExpanded((prev) => !prev)}
                    >
                      {toggleTitleLabel}
                    </button>
                  )}
                </span>
                <span aria-hidden="true" className="article-title-measure-wrapper">
                  <span ref={titleMeasureRef} className="article-title-measure">
                    <span
                      ref={titleMeasureTextRef}
                      className="article-title-text article-title-measure-text"
                    >
                      {activeContent.title}
                    </span>
                    <span
                      ref={titleMeasureToggleRef}
                      className="article-title-toggle article-title-toggle-inline article-title-measure-toggle"
                    >
                      {polyglot?.t("article_card.expand_title_button") || "展开标题"}
                    </span>
                  </span>
                </span>
              </span>
            </Typography.Title>
            <div className="article-meta">
              <Typography.Text>
                <CustomLink text={feedTitle} url={`/feed/${feedId}`} />
              </Typography.Text>
              <Typography.Text style={{ cursor: "pointer" }} onClick={handleAuthorFilter}>
                {` - ${activeContent.author}`}
              </Typography.Text>
              <Typography.Text>
                <Tag
                  size="small"
                  style={{ marginLeft: "10px", cursor: "pointer" }}
                  onClick={() => navigate(`/category/${categoryId}`)}
                >
                  {categoryTitle}
                </Tag>
              </Typography.Text>
            </div>
            <Typography.Text className="article-date">
              {generateReadableDate(activeContent.published_at)}
            </Typography.Text>
            <br />
            <Typography.Text className="article-date">
              {generateReadingTime(activeContent.reading_time)}
            </Typography.Text>

            <div style={{ marginTop: "16px" }}>
              {!aiSummary && !isSummarizing && (
                <Button size="small" type="outline" onClick={handleGenerateSummary}>
                  {polyglot?.t("article_card.generate_ai_summary") || "✨ 生成 AI 总结"}
                </Button>
              )}
              {isSummarizing && (
                <Spin tip={polyglot?.t("article_card.ai_summary_loading") || "正在生成总结..."} />
              )}
              {aiSummary && (
                <Alert
                  closable
                  content={<div style={{ fontSize: "1.1rem", lineHeight: 1.6 }}>{aiSummary}</div>}
                  style={{ marginTop: "10px", textAlign: "left" }}
                  title={<span style={{ fontSize: "1.2rem", fontWeight: 600 }}>✨ AI Summary</span>}
                  type="info"
                  onClose={() => setAiSummary("")}
                />
              )}
              {aiSummaryError && (
                <Alert
                  closable
                  content={aiSummaryError}
                  style={{ marginTop: "10px", textAlign: "left", fontSize: "1.1rem" }}
                  title={<span style={{ fontSize: "1.2rem", fontWeight: 600 }}>Error</span>}
                  type="error"
                  onClose={() => setAiSummaryError("")}
                />
              )}
            </div>

            <Divider />
          </div>
          <div
            key={activeContent.id}
            className="article-body"
            style={{
              fontSize: `${normalizedFontSize}rem`,
              maxWidth: getResponsiveMaxWidth(),
              fontFamily: fontFamily,
              "--article-width": articleWidth,
            }}
          >
            {isBackgroundAudioUnsupported && (
              <Typography.Text className="background-audio-hint">
                {polyglot?.t("background_audio_iframe_not_supported")}
              </Typography.Text>
            )}
            {isMedia && mediaPlayerEnclosure && (
              <PlyrPlayer
                enclosure={mediaPlayerEnclosure}
                entryId={activeContent.id}
                mediaTitle={activeContent.title || ""}
                poster={coverSource}
                showBackgroundAction={true}
                src={mediaPlayerEnclosure.url}
                style={{
                  maxWidth: mediaPlayerEnclosure.mime_type.startsWith("video/") ? "100%" : "400px",
                }}
                onBackgroundPlay={handleBackgroundPlay}
              />
            )}
            {fallbackBilibiliSrc && (
              <BilibiliIframe
                src={fallbackBilibiliSrc}
                attribs={{
                  title: activeContent.title || "Bilibili video",
                  width: "640",
                  height: "360",
                }}
              />
            )}
            {parsedHtml}
            <Lightbox
              animation={getLightboxAnimationConfig()}
              carousel={{ finite: true, padding: 0 }}
              close={() => setIsPhotoSliderVisible(false)}
              controller={{ closeOnBackdropClick: true }}
              index={selectedIndex}
              open={isPhotoSliderVisible}
              plugins={[Counter, Fullscreen, Zoom]}
              slides={imageSources.map((item) => ({ src: item }))}
              on={{
                view: ({ index }) => setSelectedIndex(index),
              }}
            />
          </div>
        </FadeTransition>
      </ScrollContainer>
    </article>
  )
})
ArticleDetail.displayName = "ArticleDetail"

export default ArticleDetail
