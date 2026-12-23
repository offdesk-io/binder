import * as React from "react"

export type Theme = "dark" | "light" | "system" | "1984" | "offdesk" | "offdesk-dark"
type ResolvedTheme = Exclude<Theme, "system">

// The classes each theme puts on <html>. 1984 and OFFDESK dark sit on the dark theme, so the `dark:` variants keep
// applying; OFFDESK light sits on the light one. "system", the default, is the OFFDESK pair, following the OS.
const CLASSES: Record<ResolvedTheme, string[]> = {
  light: ["light"],
  dark: ["dark"],
  "1984": ["dark", "theme-1984"],
  offdesk: ["light", "theme-offdesk"],
  "offdesk-dark": ["dark", "theme-offdesk"],
}

type ThemeProviderProps = {
  children: React.ReactNode
  defaultTheme?: Theme
  storageKey?: string
  disableTransitionOnChange?: boolean
}

type ThemeProviderState = {
  theme: Theme
  setTheme: (theme: Theme) => void
}

const COLOR_SCHEME_QUERY = "(prefers-color-scheme: dark)"
const THEME_VALUES: Theme[] = ["dark", "light", "system", "1984", "offdesk", "offdesk-dark"]

const ThemeProviderContext = React.createContext<
  ThemeProviderState | undefined
>(undefined)

// Storage can be off (a private window, a blocked site); the theme then lasts the visit.
function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStored(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Kept for this visit only.
  }
}

function isTheme(value: string | null): value is Theme {
  if (value === null) {
    return false
  }

  return THEME_VALUES.includes(value as Theme)
}

// ?theme=1984|light|dark|offdesk|offdesk-dark in the address sets the theme on load. Temporary, like ?marker= and the
// header's dot or rule button: the look is still being chosen.
function readQuery(): Theme | null {
  const value = new URLSearchParams(window.location.search).get("theme")
  return value !== "system" && isTheme(value) ? value : null
}

function getSystemTheme(): "offdesk" | "offdesk-dark" {
  return window.matchMedia(COLOR_SCHEME_QUERY).matches ? "offdesk-dark" : "offdesk"
}

/** The theme drawn for a choice. */
export const resolveTheme = (theme: Theme): ResolvedTheme =>
  theme === "system" ? getSystemTheme() : theme

// "d" swaps light and dark inside a family; from 1984 it goes to OFFDESK light.
const SWAPPED: Record<ResolvedTheme, ResolvedTheme> = {
  offdesk: "offdesk-dark",
  "offdesk-dark": "offdesk",
  light: "dark",
  dark: "light",
  "1984": "offdesk",
}

function disableTransitionsTemporarily() {
  const style = document.createElement("style")
  style.appendChild(
    document.createTextNode(
      "*,*::before,*::after{-webkit-transition:none!important;transition:none!important}"
    )
  )
  document.head.appendChild(style)

  return () => {
    window.getComputedStyle(document.body)
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        style.remove()
      })
    })
  }
}

// Anything a key press already means something to: a text field, a button, a
// checkbox, a link, a menu item. "d" there is left to it.
const INTERACTIVE =
  "input, textarea, select, button, a[href], summary, [contenteditable='true'], " +
  "[role='button'], [role='checkbox'], [role='switch'], [role='radio'], [role='tab'], " +
  "[role='menuitem'], [role='menuitemcheckbox'], [role='menuitemradio'], [role='option'], " +
  "[role='combobox'], [role='slider'], [role='spinbutton'], [role='textbox']"

function isInteractiveTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) {
    return false
  }

  return target.isContentEditable || target.closest(INTERACTIVE) !== null
}

// A dialog or a sheet is open, so the key belongs to it.
function isOverlayOpen() {
  return document.querySelector(
    '[data-slot="dialog-content"], [data-slot="sheet-content"]'
  ) !== null
}

export function ThemeProvider({
  children,
  defaultTheme = "system",
  // A key of its own: what the old light and dark button stored under "binder-theme" is left unread, so the
  // OFFDESK default reaches the people who pressed it.
  storageKey = "binder-appearance",
  disableTransitionOnChange = true,
  ...props
}: ThemeProviderProps) {
  const [theme, setThemeState] = React.useState<Theme>(() => {
    const asked = readQuery()
    if (asked) {
      writeStored(storageKey, asked)
      return asked
    }

    const storedTheme = readStored(storageKey)
    if (isTheme(storedTheme)) {
      return storedTheme
    }

    return defaultTheme
  })

  const setTheme = React.useCallback(
    (nextTheme: Theme) => {
      writeStored(storageKey, nextTheme)
      setThemeState(nextTheme)
    },
    [storageKey]
  )

  const applyTheme = React.useCallback(
    (nextTheme: Theme) => {
      const root = document.documentElement
      const resolvedTheme = resolveTheme(nextTheme)
      const restoreTransitions = disableTransitionOnChange
        ? disableTransitionsTemporarily()
        : null

      root.classList.remove("light", "dark", "theme-1984", "theme-offdesk")
      root.classList.add(...CLASSES[resolvedTheme])

      if (restoreTransitions) {
        restoreTransitions()
      }
    },
    [disableTransitionOnChange]
  )

  React.useEffect(() => {
    applyTheme(theme)

    if (theme !== "system") {
      return undefined
    }

    const mediaQuery = window.matchMedia(COLOR_SCHEME_QUERY)
    const handleChange = () => {
      applyTheme("system")
    }

    mediaQuery.addEventListener("change", handleChange)

    return () => {
      mediaQuery.removeEventListener("change", handleChange)
    }
  }, [theme, applyTheme])

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) {
        return
      }

      if (event.metaKey || event.ctrlKey || event.altKey) {
        return
      }

      if (event.isComposing || event.defaultPrevented) {
        return
      }

      if (isInteractiveTarget(event.target) || isOverlayOpen()) {
        return
      }

      if (event.key.toLowerCase() !== "d") {
        return
      }

      setThemeState((currentTheme) => {
        const nextTheme = SWAPPED[resolveTheme(currentTheme)]

        writeStored(storageKey, nextTheme)
        return nextTheme
      })
    }

    window.addEventListener("keydown", handleKeyDown)

    return () => {
      window.removeEventListener("keydown", handleKeyDown)
    }
  }, [storageKey])

  React.useEffect(() => {
    const handleStorageChange = (event: StorageEvent) => {
      if (event.storageArea !== localStorage) {
        return
      }

      if (event.key !== storageKey) {
        return
      }

      if (isTheme(event.newValue)) {
        setThemeState(event.newValue)
        return
      }

      setThemeState(defaultTheme)
    }

    window.addEventListener("storage", handleStorageChange)

    return () => {
      window.removeEventListener("storage", handleStorageChange)
    }
  }, [defaultTheme, storageKey])

  const value = React.useMemo(
    () => ({
      theme,
      setTheme,
    }),
    [theme, setTheme]
  )

  return (
    <ThemeProviderContext.Provider {...props} value={value}>
      {children}
    </ThemeProviderContext.Provider>
  )
}

export const useTheme = () => {
  const context = React.useContext(ThemeProviderContext)

  if (context === undefined) {
    throw new Error("useTheme must be used within a ThemeProvider")
  }

  return context
}
