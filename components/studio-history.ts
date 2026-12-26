'use client'

import { useEffect, useRef, useState } from 'react'

/**
 * Undo/redo for studio settings (owner standard 2026-12-26), shared by the
 * video studios. Snapshots only user-editable settings — never files,
 * outputs or status — coalescing rapid changes (sliders, drags, typing)
 * over ~600ms, exactly like the image/PDF studios in
 * browser-file-workspace.
 */
export function useStudioHistory<T extends Record<string, unknown>>(snapshot: T, restore: (snapshot: T) => void) {
  const [past, setPast] = useState<T[]>([])
  const [future, setFuture] = useState<T[]>([])
  const [pending, setPending] = useState(false)
  const committed = useRef(snapshot)
  const pendingRestore = useRef<T | null>(null)
  const timer = useRef<number | null>(null)
  const key = JSON.stringify(snapshot)

  useEffect(() => {
    const current = JSON.parse(key) as T
    if (JSON.stringify(committed.current) === key) { timer.current = null; setPending(false); return }
    const target = pendingRestore.current
    if (target && JSON.stringify(target) === key) {
      pendingRestore.current = null
      committed.current = current
      return
    }
    setPending(true)
    const timeout = window.setTimeout(() => {
      const previous = committed.current
      committed.current = current
      timer.current = null
      setPending(false)
      setPast(items => [...items.slice(-49), previous])
      setFuture([])
    }, 600)
    timer.current = timeout
    return () => window.clearTimeout(timeout)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  const applyRestore = (target: T) => {
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = null
    setPending(false)
    pendingRestore.current = target
    committed.current = target
    // Backstop: if the restore changed nothing, never let a stale restore
    // swallow the next genuine change.
    window.setTimeout(() => { if (pendingRestore.current === target) pendingRestore.current = null }, 1000)
    restore(target)
  }

  const undo = () => {
    if (timer.current) {
      window.clearTimeout(timer.current)
      timer.current = null
      setFuture(items => [snapshot, ...items].slice(0, 50))
      applyRestore(committed.current)
      return
    }
    const target = past.at(-1)
    if (!target) return
    setPast(items => items.slice(0, -1))
    setFuture(items => [snapshot, ...items].slice(0, 50))
    applyRestore(target)
  }

  const redo = () => {
    if (timer.current) return
    const target = future[0]
    if (!target) return
    setFuture(items => items.slice(1))
    setPast(items => [...items.slice(-49), snapshot])
    applyRestore(target)
  }

  // Loading/clearing a file re-bases history: undo must never revert to
  // the empty pre-file settings.
  const reset = (next: T) => {
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = null
    setPending(false)
    setPast([])
    setFuture([])
    committed.current = next
    pendingRestore.current = next
    window.setTimeout(() => { if (pendingRestore.current === next) pendingRestore.current = null }, 1000)
  }

  return { undo, redo, reset, canUndo: past.length > 0 || pending, canRedo: future.length > 0 && !pending }
}
