'use client'

import { useCallback, useEffect, useRef } from 'react'

/**
 * Owner 2026-12-27: when processing starts, take the user to the progress
 * bar instead of leaving them to hunt for it. The studio shell opens (and
 * on mobile expands) the panel that holds the progress; this hook scrolls
 * the progress block itself into view inside that panel / the page.
 *
 * - Scrolls once per processing run (false → true), never on every
 *   progress tick, so the user can still scroll away / read other panels.
 * - Also scrolls when the progress block mounts while a run is already
 *   active (panel switch at run start mounts it after the state flip).
 * - Respects prefers-reduced-motion: instant jump, no smooth glide and
 *   no highlight pulse (CSS disables the pulse too).
 * - A brief outline pulse marks where the eye should land; the block
 *   keeps its status / % / ETA / Cancel controls exactly as built.
 */
export function scrollProgressIntoView(element: HTMLElement | null) {
  if (!element || !element.isConnected) return
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  element.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center', inline: 'nearest' })
  if (!reducedMotion) {
    element.classList.remove('progress-auto-scroll-flash')
    // Restart the pulse even if a previous run left the class behind.
    void element.offsetWidth
    element.classList.add('progress-auto-scroll-flash')
    window.setTimeout(() => element.classList.remove('progress-auto-scroll-flash'), 1700)
  }
}

/**
 * Returns a ref callback to attach to the progress container.
 * `active` is the tool's processing flag (busy / processing / exporting).
 */
export function useProgressAutoScroll(active: boolean) {
  const nodeRef = useRef<HTMLElement | null>(null)
  const activeRef = useRef(active)
  activeRef.current = active
  const wasActiveRef = useRef(false)

  const schedule = useCallback(() => {
    // Two frames: the shell first opens/expands the panel and switches to
    // the progress panel, then we scroll the settled layout.
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        if (activeRef.current) scrollProgressIntoView(nodeRef.current)
      })
    })
  }, [])

  useEffect(() => {
    if (active && !wasActiveRef.current) schedule()
    wasActiveRef.current = active
  }, [active, schedule])

  return useCallback((node: HTMLElement | null) => {
    nodeRef.current = node
    if (node && activeRef.current) schedule()
  }, [schedule])
}
