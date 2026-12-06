import { useStore } from "@nanostores/react"
import { useEffect, useState } from "react"

import { settingsState } from "@/store/settingsState"
import { applyColor } from "@/utils/colors"

const normalizeThemeColor = (color) =>
  color.replace(/^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*\)$/i, "rgb($1, $2, $3)")

const syncThemeColorMeta = (isDarkMode) => {
  const rawColor = globalThis
    .getComputedStyle(document.body)
    .getPropertyValue("--color-bg-1")
    .trim()
  const themeColor = rawColor ? normalizeThemeColor(rawColor) : isDarkMode ? "#17171a" : "#ffffff"

  const themeMetas = [...document.querySelectorAll('meta[name="theme-color"]')]
  let themeMeta = themeMetas[0]

  if (!themeMeta) {
    themeMeta = document.createElement("meta")
    themeMeta.setAttribute("name", "theme-color")
    document.head.append(themeMeta)
  }

  themeMeta.removeAttribute("media")
  themeMeta.setAttribute("content", themeColor)

  for (const extraMeta of themeMetas.slice(1)) {
    extraMeta.remove()
  }
}

const useTheme = () => {
  const { themeColor, themeMode } = useStore(settingsState)
  const [isSystemDark, setIsSystemDark] = useState(
    globalThis.matchMedia("(prefers-color-scheme: dark)").matches,
  )

  useEffect(() => {
    const mediaQuery = globalThis.matchMedia("(prefers-color-scheme: dark)")
    const updateSystemDarkMode = (event) => setIsSystemDark(event.matches)

    mediaQuery.addEventListener("change", updateSystemDarkMode)

    // 在组件卸载时清除监听器
    return () => mediaQuery.removeEventListener("change", updateSystemDarkMode)
  }, [])

  useEffect(() => {
    const applyColorScheme = (isDarkMode) => {
      const resolvedThemeMode = isDarkMode ? "dark" : "light"
      document.documentElement.dataset.theme = resolvedThemeMode
      document.documentElement.style.colorScheme = resolvedThemeMode
      document.body.setAttribute("arco-theme", resolvedThemeMode)
      document.body.style.colorScheme = resolvedThemeMode
      syncThemeColorMeta(isDarkMode)
    }

    applyColor(themeColor)

    if (themeMode === "system") {
      applyColorScheme(isSystemDark)
    } else {
      applyColorScheme(themeMode === "dark")
    }
  }, [isSystemDark, themeMode, themeColor])
}

export default useTheme
