import { createContext, useContext, useEffect, useState } from 'react'
import { ScriptOnce } from '@tanstack/react-router'

export type Theme = 'dark' | 'light' | 'system'

interface ThemeProviderProps {
  children: React.ReactNode
  defaultTheme?: Theme
  storageKey?: string
}

interface ThemeProviderState {
  theme: Theme
  resolvedTheme: 'dark' | 'light'
  setTheme: (theme: Theme) => void
}

function safeJson(value: string): string {
  return JSON.stringify(value).replace(/</g, '\\u003c')
}

export function getThemeScript(storageKey: string, defaultTheme: Theme): string {
  const key = safeJson(storageKey)
  const fallback = safeJson(defaultTheme)

  return `(function(){try{var t=localStorage.getItem(${key});if(t!=='light'&&t!=='dark'&&t!=='system'){t=${fallback}}var d=window.matchMedia('(prefers-color-scheme: dark)').matches;var r=t==='system'?(d?'dark':'light'):t;var e=document.documentElement;e.classList.remove('light','dark');e.classList.add(r);e.style.colorScheme=r}catch(e){}})();`
}

const ThemeProviderContext = createContext<ThemeProviderState>({
  theme: 'light',
  resolvedTheme: 'light',
  setTheme: () => {},
})

function resolveSystemTheme(): 'dark' | 'light' {
  if (typeof window === 'undefined') return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light'
}

function applyThemeToRoot(theme: Theme): 'dark' | 'light' {
  const root = document.documentElement
  const resolved = theme === 'system' ? resolveSystemTheme() : theme
  root.classList.remove('light', 'dark')
  root.classList.add(resolved)
  root.style.colorScheme = resolved
  return resolved
}

export function ThemeProvider({
  children,
  defaultTheme = 'light',
  storageKey = 'ruang-desain-theme',
}: ThemeProviderProps) {
  const [theme, setThemeState] = useState<Theme>(defaultTheme)
  const [resolvedTheme, setResolvedTheme] = useState<'dark' | 'light'>(() =>
    defaultTheme === 'dark' ? 'dark' : 'light',
  )

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(storageKey)
      if (stored === 'light' || stored === 'dark' || stored === 'system') {
        setThemeState(stored)
        setResolvedTheme(applyThemeToRoot(stored))
        return
      }
    } catch {
      // Ignore storage access errors in private browsing
    }
    setResolvedTheme(applyThemeToRoot(defaultTheme))
  }, [storageKey, defaultTheme])

  useEffect(() => {
    setResolvedTheme(applyThemeToRoot(theme))

    if (theme !== 'system') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => {
      setResolvedTheme(applyThemeToRoot('system'))
    }
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [theme])

  const setTheme = (nextTheme: Theme) => {
    try {
      window.localStorage.setItem(storageKey, nextTheme)
    } catch {
      // Ignore storage write failures in private browsing
    }
    setThemeState(nextTheme)
  }

  return (
    <ThemeProviderContext.Provider value={{ theme, resolvedTheme, setTheme }}>
      <ScriptOnce>{getThemeScript(storageKey, defaultTheme)}</ScriptOnce>
      {children}
    </ThemeProviderContext.Provider>
  )
}

export function useTheme() {
  return useContext(ThemeProviderContext)
}
