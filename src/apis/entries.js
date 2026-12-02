import apiClient from "./ofetch"

import { contentState } from "@/store/contentState"
import { getSettings } from "@/store/settingsState"
import { get24HoursAgoTimestamp, getDayEndTimestamp, getTimestamp } from "@/utils/date"

export const getEntry = async (entryId) => apiClient.get(`/v1/entries/${entryId}`)

export const updateEntriesStatus = async (entryIds, newStatus) =>
  apiClient.put("/v1/entries", {
    entry_ids: entryIds,
    status: newStatus,
  })

export const toggleEntryStarred = async (entryId) =>
  apiClient.put(`/v1/entries/${entryId}/bookmark`)

export const getOriginalContent = async (entryId) => {
  const { updateContentOnFetch } = getSettings("updateContentOnFetch")
  const queryParams = updateContentOnFetch ? "?update_content=true" : ""
  return apiClient.get(`/v1/entries/${entryId}/fetch-content${queryParams}`)
}

export const saveToThirdPartyServices = async (entryId) =>
  apiClient.raw(`/v1/entries/${entryId}/save`, { method: "POST" })

const addTimeRangeParams = (queryParams, afterParam, beforeParam, filterDate) => {
  if (!queryParams.get(afterParam)) {
    queryParams.append(afterParam, getTimestamp(filterDate))
  }
  if (!queryParams.get(beforeParam)) {
    queryParams.append(beforeParam, getDayEndTimestamp(filterDate))
  }
}

const addDateFilters = (orderField, queryParams, filterDate) => {
  if (orderField === "changed_at") {
    addTimeRangeParams(queryParams, "changed_after", "changed_before", filterDate)
  } else {
    addTimeRangeParams(queryParams, "published_after", "published_before", filterDate)
  }
}

export const buildEntriesUrl = (baseParams, extraParams = {}) => {
  const { baseUrl, orderField, limit, status } = baseParams
  const { filterDate } = contentState.get()
  const orderDirection = getSettings("orderDirection")

  const queryParams = new URLSearchParams({
    order: orderField,
    direction: orderDirection,
    limit,
    ...extraParams,
  })

  if (status) {
    queryParams.append("status", status)
  }

  if (filterDate) {
    addDateFilters(orderField, queryParams, filterDate)
  }

  return `${baseUrl}?${queryParams}`
}

export const getAllEntries = async (status = null, filterParams = {}) => {
  const orderBy = getSettings("orderBy")
  const pageSize = getSettings("pageSize")
  const showHiddenFeeds = getSettings("showHiddenFeeds")

  const baseParams = {
    baseUrl: "/v1/entries",
    orderField: orderBy,
    limit: pageSize,
    status,
  }

  const extraParams = {
    globally_visible: !showHiddenFeeds,
    ...filterParams,
  }

  return apiClient.get(buildEntriesUrl(baseParams, extraParams))
}

export const getTodayEntries = async (status = null, filterParams = {}) => {
  const orderBy = getSettings("orderBy")
  const pageSize = getSettings("pageSize")
  const showHiddenFeeds = getSettings("showHiddenFeeds")
  const timestamp = get24HoursAgoTimestamp()

  const baseParams = {
    baseUrl: "/v1/entries",
    orderField: orderBy,
    limit: pageSize,
    status,
  }

  const extraParams = {
    globally_visible: !showHiddenFeeds,
    published_after: timestamp,
    ...filterParams,
  }

  return apiClient.get(buildEntriesUrl(baseParams, extraParams))
}

export const getStarredEntries = async (status = null, filterParams = {}) => {
  const pageSize = getSettings("pageSize")

  const baseParams = {
    baseUrl: "/v1/entries",
    orderField: "changed_at",
    limit: pageSize,
    status,
  }

  const extraParams = {
    starred: true,
    ...filterParams,
  }

  return apiClient.get(buildEntriesUrl(baseParams, extraParams))
}

// Miniflux updates all entries of one bulk status change in a single statement,
// so they share the exact same changed_at. Entries read one by one have unique values.
const removeBulkReadEntries = (entries) => {
  const groupSizes = new Map()
  for (const entry of entries) {
    groupSizes.set(entry.changed_at, (groupSizes.get(entry.changed_at) ?? 0) + 1)
  }
  return entries.filter((entry) => groupSizes.get(entry.changed_at) === 1)
}

const MAX_HISTORY_REQUESTS = 50

export const getHistoryEntries = async (filterParams = {}) => {
  const pageSize = getSettings("pageSize")
  const orderDirection = getSettings("orderDirection")
  const isDesc = orderDirection === "desc"
  const cursorParam = isDesc ? "changed_before" : "changed_after"

  const baseParams = {
    baseUrl: "/v1/entries",
    orderField: "changed_at",
    limit: pageSize,
    status: "read",
  }

  const params = { ...filterParams }
  const seenIds = new Set()
  const entries = []
  let total = 0
  let exhausted = false

  // Keep fetching until a full page survives the bulk-read filter. Only whole
  // seconds are evaluated, so a bulk group is never split across two requests.
  for (let i = 0; i < MAX_HISTORY_REQUESTS && entries.length < pageSize; i++) {
    const response = await apiClient.get(buildEntriesUrl(baseParams, params))
    const rawEntries = response.entries ?? []
    const unseenEntries = rawEntries.filter((entry) => !seenIds.has(entry.id))
    if (i === 0) {
      total = response.total
    }

    if (rawEntries.length < pageSize) {
      exhausted = true
      entries.push(...removeBulkReadEntries(unseenEntries))
      break
    }

    const lastSecond = getTimestamp(rawEntries.at(-1).changed_at)
    const completeEntries = unseenEntries.filter(
      (entry) => getTimestamp(entry.changed_at) !== lastSecond,
    )

    if (completeEntries.length === 0) {
      // No progress possible by whole seconds: evaluate the page and skip past that second
      entries.push(...removeBulkReadEntries(unseenEntries))
      params[cursorParam] = isDesc ? lastSecond : lastSecond + 1
    } else {
      for (const entry of completeEntries) {
        seenIds.add(entry.id)
      }
      entries.push(...removeBulkReadEntries(completeEntries))
      // Time filters are exclusive, so step back one second to refetch the last one in full
      params[cursorParam] = isDesc ? lastSecond + 1 : lastSecond - 1
    }
  }

  // Once exhausted the filtered count is exact; otherwise fall back to the raw total
  return { total: exhausted ? entries.length : total, entries }
}

export const getCategoryEntries = async (
  categoryId,
  status = null,
  starred = false,
  filterParams = {},
) => {
  const orderBy = getSettings("orderBy")
  const pageSize = getSettings("pageSize")
  const showHiddenFeeds = getSettings("showHiddenFeeds")

  const baseParams = {
    baseUrl: `/v1/categories/${categoryId}/entries`,
    orderField: orderBy,
    limit: pageSize,
    status,
  }

  const extraParams = {
    globally_visible: !showHiddenFeeds,
    ...filterParams,
  }

  if (starred) {
    extraParams.starred = starred
  }

  return apiClient.get(buildEntriesUrl(baseParams, extraParams))
}

export const getFeedEntries = async (feedId, status = null, starred = false, filterParams = {}) => {
  const orderBy = getSettings("orderBy")
  const pageSize = getSettings("pageSize")

  const baseParams = {
    baseUrl: `/v1/feeds/${feedId}/entries`,
    orderField: orderBy,
    limit: pageSize,
    status,
  }

  const extraParams = { ...filterParams }

  if (starred) {
    extraParams.starred = starred
  }

  return apiClient.get(buildEntriesUrl(baseParams, extraParams))
}
