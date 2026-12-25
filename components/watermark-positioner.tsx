'use client'

import { useEffect, useRef, useState } from 'react'
import { RotateCw, X } from 'lucide-react'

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
}

const resizeDirections: ResizeDirection[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']

function constrainPosition(value: number, minimum: number, maximum: number, snapStep: number) {
  if (!snapStep) return Math.max(minimum, Math.min(maximum, value))
  const firstSnap = Math.ceil(minimum / snapStep) * snapStep
  const lastSnap = Math.floor(maximum / snapStep) * snapStep
  if (firstSnap > lastSnap) return (minimum + maximum) / 2
  return Math.max(firstSnap, Math.min(lastSnap, Math.round(value / snapStep) * snapStep))
}

export function WatermarkPositioner({ x, y, rotation, onMove, onRotate, scale: controlledScale, onScale, label, selected: controlledSelected, onSelect, onDelete, snapToGrid = false, className = '', children }: {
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
  className?: string
  children: React.ReactNode
}) {
  const gesture = useRef<Gesture | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [localScale, setLocalScale] = useState({ x: 1, y: 1 })
  const [localSelected, setLocalSelected] = useState(false)
  const selected = controlledSelected ?? localSelected
  const scale = controlledScale ?? localScale
  const latest = useRef({ x, y, rotation, onMove, onRotate, scale, onScale, snapToGrid })
  latest.current = { x, y, rotation, onMove, onRotate, scale, onScale, snapToGrid }

  useEffect(() => {
    const move = (event: PointerEvent) => {
      const current = gesture.current
      const bounds = stage.current?.parentElement?.getBoundingClientRect()
      if (!current || !bounds || current.pointerId !== event.pointerId) return
      if (current.mode === 'move') {
        const insetX = Math.min(49, current.width / bounds.width * 50)
        const insetY = Math.min(49, current.height / bounds.height * 50)
        const snapStep = latest.current.snapToGrid ? 5 : 0
        latest.current.onMove(
          constrainPosition(current.originX + (event.clientX - current.startX) / bounds.width * 100, insetX, 100 - insetX, snapStep),
          constrainPosition(current.originY + (event.clientY - current.startY) / bounds.height * 100, insetY, 100 - insetY, snapStep),
        )
      } else if (current.mode === 'rotate') {
        const centerX = bounds.left + latest.current.x / 100 * bounds.width
        const centerY = bounds.top + latest.current.y / 100 * bounds.height
        const angle = Math.atan2(event.clientY - centerY, event.clientX - centerX) * 180 / Math.PI
        const next = current.startRotation + angle - current.startAngle
        latest.current.onRotate(((next + 180) % 360 + 360) % 360 - 180)
      } else {
        const angle = latest.current.rotation * Math.PI / 180
        const deltaX = (event.clientX - current.startX) * Math.cos(angle) + (event.clientY - current.startY) * Math.sin(angle)
        const deltaY = -(event.clientX - current.startX) * Math.sin(angle) + (event.clientY - current.startY) * Math.cos(angle)
        const direction = current.direction || 'se'
        const nextScale = {
          x: direction.includes('e') || direction.includes('w') ? Math.max(0.25, Math.min(4, current.startScaleX + deltaX * (direction.includes('w') ? -1 : 1) / Math.max(1, current.width))) : current.startScaleX,
          y: direction.includes('n') || direction.includes('s') ? Math.max(0.25, Math.min(4, current.startScaleY + deltaY * (direction.includes('n') ? -1 : 1) / Math.max(1, current.height))) : current.startScaleY,
        }
        setLocalScale(nextScale)
        latest.current.onScale?.(nextScale)
      }
    }
    const end = (event: PointerEvent) => {
      if (gesture.current?.pointerId === event.pointerId) gesture.current = null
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
    }
    event.preventDefault()
    event.stopPropagation()
  }

  const nudge = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const amount = event.shiftKey ? 5 : 1
    const pageBounds = stage.current?.parentElement?.getBoundingClientRect()
    const overlayBounds = stage.current?.getBoundingClientRect()
    const insetX = pageBounds && overlayBounds ? Math.min(49, overlayBounds.width / pageBounds.width * 50) : 0
    const insetY = pageBounds && overlayBounds ? Math.min(49, overlayBounds.height / pageBounds.height * 50) : 0
    const snapStep = snapToGrid ? 5 : 0
    if (event.key === 'ArrowLeft') onMove(constrainPosition(x - amount, insetX, 100 - insetX, snapStep), y)
    else if (event.key === 'ArrowRight') onMove(constrainPosition(x + amount, insetX, 100 - insetX, snapStep), y)
    else if (event.key === 'ArrowUp') onMove(x, constrainPosition(y - amount, insetY, 100 - insetY, snapStep))
    else if (event.key === 'ArrowDown') onMove(x, constrainPosition(y + amount, insetY, 100 - insetY, snapStep))
    else if ((event.key === 'Delete' || event.key === 'Backspace') && onDelete) onDelete()
    else return
    event.preventDefault()
  }

  return <div ref={stage} className={`watermark-positioner${selected ? ' is-selected' : ''}${className ? ' ' + className : ''}`} style={{ left: `${x}%`, top: `${y}%`, transform: `translate(-50%, -50%) rotate(${rotation}deg) scale(${scale.x}, ${scale.y})` }} onPointerDown={event => begin(event, 'move')} onKeyDown={nudge} role="group" aria-label={`${label} placement; use arrow keys to move`} tabIndex={0}>
    {children}
    <span className="watermark-positioner-outline" aria-hidden="true"/>
    {resizeDirections.map(direction => <button key={direction} type="button" className={`watermark-positioner-resize watermark-positioner-resize-${direction}`} aria-label={`Drag to resize ${label} ${direction}`} title={`Drag to resize ${label}`} onPointerDown={event => begin(event, 'resize', direction)} onClick={event => event.stopPropagation()}/>) }
    <button type="button" className="watermark-positioner-rotate" aria-label={`Drag to rotate ${label}`} title="Drag to rotate" onPointerDown={event => begin(event, 'rotate')} onClick={event => event.stopPropagation()}><RotateCw aria-hidden="true"/></button>
    {onDelete && selected && <button type="button" className="watermark-positioner-delete" aria-label={`Delete ${label}`} title={`Delete ${label}`} onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); setLocalSelected(false); onDelete() }}><X aria-hidden="true"/></button>}
  </div>
}
