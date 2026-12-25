'use client'

import { useEffect } from 'react'

/**
 * Mobile App view shell behaviour (owner fix 2026-12-25).
 *
 * The preview must stay exactly as the user left it: tapping a bottom-menu
 * option or focusing an input must not collapse the live preview or scroll
 * the app to the top. Three things caused that:
 *  1. an onFocus handler in the document tools collapsed the preview
 *     (removed at the call sites);
 *  2. `overflow:hidden` alone does not stop mobile browsers scrolling the
 *     page to reveal a focused input / tapped bottom button — the body is
 *     now position-fixed at the current scroll offset while the app is open
 *     and restored (with its scroll position) when it closes;
 *  3. the keyboard resized the 100dvh shell — the viewport now uses
 *     interactive-widget=resizes-visual and the shell height is 100svh, so
 *     the layout (and preview) does not resize under the keyboard.
 *
 * Switching bottom-menu panels only resets the panel's own scroll to the
 * top of the new panel; the app/preview scroll is never touched.
 */
export function useMobileAppShell(appOpen: boolean, panelKey?: unknown, panelSelector?: string) {
  useEffect(() => {
    if (!appOpen) return
    const scrollY = window.scrollY
    const body = document.body
    const previous = {
      overflow: body.style.overflow,
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
    }
    body.style.overflow = 'hidden'
    body.style.position = 'fixed'
    body.style.top = `-${scrollY}px`
    body.style.left = '0'
    body.style.right = '0'
    body.style.width = '100%'
    return () => {
      body.style.overflow = previous.overflow
      body.style.position = previous.position
      body.style.top = previous.top
      body.style.left = previous.left
      body.style.right = previous.right
      body.style.width = previous.width
      window.scrollTo(0, scrollY)
    }
  }, [appOpen])

  useEffect(() => {
    if (!appOpen || !panelSelector) return
    const frame = window.requestAnimationFrame(() => {
      document.querySelectorAll(panelSelector).forEach(panel => { panel.scrollTop = 0 })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [appOpen, panelKey, panelSelector])
}
