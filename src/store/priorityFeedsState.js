import { Message, Notification } from "@arco-design/web-react"
import { computed } from "nanostores"

import { dataState, filteredFeedsState, setFeedsData } from "./dataState"

import { updateFeed } from "@/apis/feeds"
import { polyglotState } from "@/hooks/useLanguage"

const pendingFeedIds = new Set()

export const priorityUnreadCountState = computed(filteredFeedsState, (filteredFeeds) =>
  filteredFeeds.reduce((total, feed) => total + (feed.favorite ? feed.unreadCount : 0), 0),
)

export const togglePriorityFeed = async (feedId, { useNotification = false } = {}) => {
  const normalizedFeedId = Number(feedId)
  if (!Number.isSafeInteger(normalizedFeedId) || pendingFeedIds.has(normalizedFeedId)) {
    return
  }

  const targetFeed = dataState.get().feedsData.find((feed) => feed.id === normalizedFeedId)
  if (!targetFeed) {
    return
  }

  const previousFavorite = Boolean(targetFeed.favorite)
  const nextFavorite = !previousFavorite

  pendingFeedIds.add(normalizedFeedId)
  setFeedsData((feeds) =>
    feeds.map((feed) =>
      feed.id === normalizedFeedId ? { ...feed, favorite: nextFavorite } : feed,
    ),
  )

  try {
    const updatedFeed = await updateFeed(normalizedFeedId, { favorite: nextFavorite })
    setFeedsData((feeds) =>
      feeds.map((feed) => (feed.id === normalizedFeedId ? { ...feed, ...updatedFeed } : feed)),
    )
  } catch (error) {
    console.error("Failed to toggle favorite feed:", error)
    setFeedsData((feeds) =>
      feeds.map((feed) =>
        feed.id === normalizedFeedId ? { ...feed, favorite: previousFavorite } : feed,
      ),
    )

    const { polyglot } = polyglotState.get()
    const errorMessage = polyglot.t("feed_table.update_feed_error")
    if (useNotification) {
      Notification.error({ title: errorMessage })
    } else {
      Message.error(errorMessage)
    }
  } finally {
    pendingFeedIds.delete(normalizedFeedId)
  }
}
