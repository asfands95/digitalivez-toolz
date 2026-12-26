'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Monitor, Moon, Sun } from 'lucide-react'

export type ThemePreference = 'light' | 'dark' | 'system'

export const THEME_STORAGE_KEY = 'digitalivez-theme'

const OPTIONS: { value: ThemePreference; label: string; Icon: typeof Sun }[] = [
  { value: 'light', label: 'Light', Icon: Sun },
  { value: 'dark', label: 'Dark', Icon: Moon },
  { value: 'system', label: 'System', Icon: Monitor },
]

function isThemePreference(value: string | null): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system'
}

/** Apply a preference to <html>: `.dark` class, data-theme, color-scheme, theme-color. */
export function applyTheme(preference: ThemePreference) {
  const dark =
    preference === 'dark' ||
    (preference === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  const root = document.documentElement
  root.classList.toggle('dark', dark)
  root.dataset.theme = preference
  root.style.colorScheme = dark ? 'dark' : 'light'
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', dark ? '#0b1220' : '#ffffff')
  return dark
}

export function ThemeToggle() {
  // 'system' is the default preference; the stored value is read in an effect
  // so server and first client render match (no hydration mismatch). The
  // inline script in app/layout.tsx has already applied the right theme
  // before first paint, so only this icon may swap after mount.
  const [preference, setPreference] = useState<ThemePreference>('system')
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const preferenceRef = useRef<ThemePreference>('system')

  useEffect(() => {
    let stored: string | null = null
    try {
      stored = window.localStorage.getItem(THEME_STORAGE_KEY)
    } catch {
      // Storage can throw (private mode / blocked cookies); fall back to system.
    }
    const initial = isThemePreference(stored) ? stored : 'system'
    preferenceRef.current = initial
    setPreference(initial)
    applyTheme(initial)

    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onSystemChange = () => {
      if (preferenceRef.current === 'system') applyTheme('system')
    }
    media.addEventListener('change', onSystemChange)

    const onStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY) return
      const next = isThemePreference(event.newValue) ? event.newValue : 'system'
      preferenceRef.current = next
      setPreference(next)
      applyTheme(next)
    }
    window.addEventListener('storage', onStorage)

    return () => {
      media.removeEventListener('change', onSystemChange)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    const closeOnOutsidePointer = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) setOpen(false)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', closeOnOutsidePointer)
    document.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsidePointer)
      document.removeEventListener('keydown', closeOnEscape)
    }
  }, [open])

  const choose = (next: ThemePreference) => {
    preferenceRef.current = next
    setPreference(next)
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next)
    } catch {
      // Theme still applies for this session even if it cannot persist.
    }
    applyTheme(next)
    setOpen(false)
    buttonRef.current?.focus()
  }

  const current = OPTIONS.find((option) => option.value === preference) ?? OPTIONS[2]
  const CurrentIcon = current.Icon

  return (
    <div ref={wrapRef} className="theme-toggle">
      <button
        ref={buttonRef}
        type="button"
        className="theme-toggle-button"
        aria-label={`Theme: ${current.label}. Change theme`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <CurrentIcon size={18} aria-hidden="true" />
      </button>
      {open && (
        <div className="theme-toggle-menu" role="menu" aria-label="Theme">
          {OPTIONS.map(({ value, label, Icon }) => (
            <button
              key={value}
              type="button"
              role="menuitemradio"
              aria-checked={preference === value}
              className={preference === value ? 'theme-toggle-option is-selected' : 'theme-toggle-option'}
              onClick={() => choose(value)}
            >
              <Icon size={16} aria-hidden="true" />
              <span>{label}</span>
              {preference === value && <Check size={15} aria-hidden="true" className="theme-toggle-check" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
