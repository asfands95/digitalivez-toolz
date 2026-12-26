'use client'

import { useEffect, useRef, useState } from 'react'
import { Copy, RotateCw, X } from 'lucide-react'

type ResizeDirection = 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'nw'
type Gesture = {
  pointerId: number
  mode: 'move' | 'rotate' | 'resize'
  direction?: ResizeDirection
  startX: number
  startY: number
  startAngle: number
  startRotation: number
  originX: number
  originY: number
  startScaleX: number
  startScaleY: number
  width: number
  height: number
  parentScale: number
}

const resizeDirections: ResizeDirection[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']

function constrainPosition(value: number, minimum: number, maximum: number, snapStep: number) {
  if (!snapStep) return Math.max(minimum, Math.min(maximum, value))
  const firstSnap = Math.ceil(minimum / snapStep) * snapStep
  const lastSnap = Math.floor(maximum / snapStep) * snapStep
  if (firstSnap > lastSnap) return (minimum + maximum) / 2
  return Math.max(firstSnap, Math.min(lastSnap, Math.round(value / snapStep) * snapStep))
}

/**
 * The centre may travel almost the whole artwork (2–98%), however large the
 * watermark itself is: clamping by the watermark's own size locked big text
 * near the middle and made the lower half of a document unreachable. Only a
 * small reachable margin is kept so the selection can always be grabbed.
 */
export const WATERMARK_MIN = 2
export const WATERMARK_MAX = 98
const CENTER_SNAP = 2.5
export function snapWatermarkCenter(value: number) {
  return Math.abs(value - 50) <= CENTER_SNAP ? 50 : value
}
export function clampWatermarkPosition(value: number, snapStep = 0) {
  return constrainPosition(value, WATERMARK_MIN, WATERMARK_MAX, snapStep)
}

export function WatermarkPositioner({ x, y, rotation, onMove, onRotate, scale: controlledScale, onScale, label, selected: controlledSelected, onSelect, onDelete, onCopy, snapToGrid = false, className = '', children }: {
  x: number
  y: number
  rotation: number
  snapToGrid?: boolean
  onMove: (x: number, y: number) => void
  onRotate: (rotation: number) => void
  scale?: { x: number; y: number }
  onScale?: (scale: { x: number; y: number }) => void
  label: string
  selected?: boolean
  onSelect?: () => void
  onDelete?: () => void
  onCopy?: () => void
  className?: string
  children: React.ReactNode
}) {
  const gesture = useRef<Gesture | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [localScale, setLocalScale] = useState({ x: 1, y: 1 })
  const [localSelected, setLocalSelected] = useState(false)
  const [dragging, setDragging] = useState(false)
  const selected = controlledSelected ?? localSelected
  const scale = controlledScale ?? localScale
  const latest = useRef({ x, y, rotation, onMove, onRotate, scale, onScale, snapToGrid })
  latest.current = { x, y, rotation, onMove, onRotate, scale, onScale, snapToGrid }

  const pendingMove = useRef<(() => void) | null>(null)
  const moveFrame = useRef<number | null>(null)
  const scheduleMove = (apply: () => void) => {
    pendingMove.current = apply
    if (moveFrame.current !== null) return
    moveFrame.current = window.requestAnimationFrame(() => {
      moveFrame.current = null
      const pending = pendingMove.current
      pendingMove.current = null
      pending?.()
    })
  }
  const flushMove = () => {
    if (moveFrame.current !== null) { window.cancelAnimationFrame(moveFrame.current); moveFrame.current = null }
    const pending = pendingMove.current
    pendingMove.current = null
    pending?.()
  }

  useEffect(() => {
    const move = (event: PointerEvent) => {
      const current = gesture.current
      if (!current || current.pointerId !== event.pointerId) return
      const bounds = stage.current?.parentElement?.getBoundingClientRect()
      if (!bounds) return
      if (current.mode === 'move') {
        const snapStep = latest.current.snapToGrid ? 5 : 0
        // Delta mapping against the artwork's live bounds: correct inside a
        // scrolled preview and in the mobile app view, wherever the paper
        // currently sits on screen.
        const nextX = snapWatermarkCenter(clampWatermarkPosition(current.originX + (event.clientX - current.startX) / bounds.width * 100, snapStep))
        const nextY = snapWatermarkCenter(clampWatermarkPosition(current.originY + (event.clientY - current.startY) / bounds.height * 100, snapStep))
        scheduleMove(() => latest.current.onMove(nextX, nextY))
      } else if (current.mode === 'rotate') {
        const centerX = bounds.left + latest.current.x / 100 * bounds.width
        const centerY = bounds.top + latest.current.y / 100 * bounds.height
        const angle = Math.atan2(event.clientY - centerY, event.clientX - centerX) * 180 / Math.PI
        const next = current.startRotation + angle - current.startAngle
        const nextRotation = ((next + 180) % 360 + 360) % 360 - 180
        scheduleMove(() => latest.current.onRotate(nextRotation))
      } else {
        const angle = latest.current.rotation * Math.PI / 180
        const zoom = current.parentScale || 1
        const deltaX = ((event.clientX - current.startX) * Math.cos(angle) + (event.clientY - current.startY) * Math.sin(angle)) / zoom
        const deltaY = (-(event.clientX - current.startX) * Math.sin(angle) + (event.clientY - current.startY) * Math.cos(angle)) / zoom
        const direction = current.direction || 'se'
        const nextScale = {
          x: direction.includes('e') || direction.includes('w') ? Math.max(0.25, Math.min(4, current.startScaleX + deltaX * (direction.includes('w') ? -1 : 1) / Math.max(1, current.width))) : current.startScaleX,
          y: direction.includes('n') || direction.includes('s') ? Math.max(0.25, Math.min(4, current.startScaleY + deltaY * (direction.includes('n') ? -1 : 1) / Math.max(1, current.height))) : current.startScaleY,
        }
        scheduleMove(() => { setLocalScale(nextScale); latest.current.onScale?.(nextScale) })
      }
    }
    const end = (event: PointerEvent) => {
      if (gesture.current?.pointerId === event.pointerId) { flushMove(); gesture.current = null; setDragging(false) }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
  }, [])

  useEffect(() => {
    if (controlledSelected !== undefined || !localSelected) return
    const onPointerDown = (event: PointerEvent) => {
      if (stage.current && !stage.current.contains(event.target as Node)) setLocalSelected(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [controlledSelected, localSelected])

  const begin = (event: React.PointerEvent<HTMLElement>, mode: Gesture['mode'], direction?: ResizeDirection) => {
    if (gesture.current) return
    setLocalSelected(true)
    onSelect?.()
    const bounds = stage.current?.parentElement?.getBoundingClientRect()
    const elementBounds = stage.current?.getBoundingClientRect()
    if (!bounds || !elementBounds) return
    const centerX = bounds.left + x / 100 * bounds.width
    const centerY = bounds.top + y / 100 * bounds.height
    gesture.current = {
      pointerId: event.pointerId,
      mode,
      direction,
      startX: event.clientX,
      startY: event.clientY,
      startAngle: Math.atan2(event.clientY - centerY, event.clientX - centerX) * 180 / Math.PI,
      startRotation: rotation,
      originX: x,
      originY: y,
      startScaleX: scale.x,
      startScaleY: scale.y,
      width: stage.current?.offsetWidth || elementBounds.width,
      height: stage.current?.offsetHeight || elementBounds.height,
      parentScale: stage.current?.parentElement?.offsetWidth ? bounds.width / stage.current.parentElement.offsetWidth : 1,
    }
    if (mode === 'move') setDragging(true)
    event.preventDefault()
    event.stopPropagation()
  }

  const nudge = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const amount = event.shiftKey ? 5 : 1
    const snapStep = snapToGrid ? 5 : 0
    if (event.key === 'Escape') setLocalSelected(false)
    else if (event.key === 'ArrowLeft') onMove(clampWatermarkPosition(x - amount, snapStep), y)
    else if (event.key === 'ArrowRight') onMove(clampWatermarkPosition(x + amount, snapStep), y)
    else if (event.key === 'ArrowUp') onMove(x, clampWatermarkPosition(y - amount, snapStep))
    else if (event.key === 'ArrowDown') onMove(x, clampWatermarkPosition(y + amount, snapStep))
    else if ((event.key === 'Delete' || event.key === 'Backspace') && onDelete) onDelete()
    else return
    event.preventDefault()
  }

  return <>
    {dragging && x === 50 && <span className="wm-center-guide wm-center-guide-x" aria-hidden="true" />}
    {dragging && y === 50 && <span className="wm-center-guide wm-center-guide-y" aria-hidden="true" />}
    <div ref={stage} className={`watermark-positioner${selected ? ' is-selected' : ''}${className ? ' ' + className : ''}`} style={{ left: `${x}%`, top: `${y}%`, transform: `translate(-50%, -50%) rotate(${rotation}deg) scale(${scale.x}, ${scale.y})` }} onPointerDown={event => begin(event, 'move')} onKeyDown={nudge} role="group" aria-label={`${label} placement; use arrow keys to move`} tabIndex={0}>
    {children}
    <span className="watermark-positioner-outline" aria-hidden="true"/>
    {resizeDirections.map(direction => <button key={direction} type="button" className={`watermark-positioner-resize watermark-positioner-resize-${direction}`} aria-label={`Drag to resize ${label} ${direction}`} title={`Drag to resize ${label}`} onPointerDown={event => begin(event, 'resize', direction)} onClick={event => event.stopPropagation()}/>) }
    <button type="button" className="watermark-positioner-rotate" aria-label={`Drag to rotate ${label}`} title="Drag to rotate" onPointerDown={event => begin(event, 'rotate')} onClick={event => event.stopPropagation()}><RotateCw aria-hidden="true"/></button>
    {onCopy && selected && <button type="button" className="watermark-positioner-copy" aria-label={`Copy ${label}`} title={`Copy ${label}`} onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); onCopy() }}><Copy aria-hidden="true"/></button>}
    {onDelete && selected && <button type="button" className="watermark-positioner-delete" aria-label={`Delete ${label}`} title={`Delete ${label}`} onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); setLocalSelected(false); onDelete() }}><X aria-hidden="true"/></button>}
    </div>
  </>
}
