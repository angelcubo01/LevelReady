'use client'

import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'

type Theme = 'light' | 'dark'

export default function ThemeSwitch() {
  const [theme, setTheme] = useState<Theme>()

  useEffect(() => {
    const system = window.matchMedia('(prefers-color-scheme: dark)')
    const sync = () => {
      const current = document.documentElement.dataset.theme
      setTheme(current === 'light' || current === 'dark' ? current : system.matches ? 'dark' : 'light')
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key !== 'b2-theme' && event.key !== null) return
      if (event.newValue === 'dark' || event.newValue === 'light') document.documentElement.dataset.theme = event.newValue
      else delete document.documentElement.dataset.theme
      sync()
    }
    sync()
    system.addEventListener('change', sync)
    window.addEventListener('storage', onStorage)
    return () => {
      system.removeEventListener('change', sync)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  function choose(value: Theme) {
    document.documentElement.dataset.theme = value
    setTheme(value)
    try { localStorage.setItem('b2-theme', value) } catch { /* The current page still uses the selected theme. */ }
  }

  return <div className="theme-switch" role="group" aria-label="Colour theme">
    <button type="button" aria-label="Light theme" title="Light theme" aria-pressed={theme === 'light'} onClick={() => choose('light')}><Sun size={17} /></button>
    <button type="button" aria-label="Dark theme" title="Dark theme" aria-pressed={theme === 'dark'} onClick={() => choose('dark')}><Moon size={17} /></button>
  </div>
}
