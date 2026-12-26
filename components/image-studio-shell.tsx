'use client'

import { useEffect, useRef, useState, type CSSProperties, type DragEvent as ReactDragEvent, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Expand, Maximize2, Minimize2, Minus, Plus, X } from 'lucide-react'
import { useMobileAppShell } from '@/components/mobile-app-shell'

/**
 * Image Tools category studio shell (owner standard 2026-12-25, letterhead
 * reference): blue #142338→#263d54 header with gold primary, 76px left rail
 * on desktop / bottom nav on mobile, no-scroll desktop studio with the
 * preview complete in a fixed stage and the right panel scrolling
 * internally, and a default mobile App view (fixed 100dvh, preview on top
 * with Hide/Show, panel sheet with internal scroll, bottom nav always
 * visible, Close app returns to the normal page).
 */
export type StudioPanelDef = { id: string; label: string; icon: ReactNode }

export function ImageStudioShell({ slug, title, subtitle, icon, panels, activePanel, onPanelChange, headerAction, stageLabel, stageActions, preview, children, studioKind = 'image', stageUpload, progressActive = false, progressPanelId, focusRequest, panelFooter, hideStepNav = false }: {
  slug: string
  studioKind?: 'image' | 'pdf' | 'video'
  title: string
  subtitle: string
  icon: ReactNode
  panels: StudioPanelDef[]
  activePanel: string
  onPanelChange: (panel: string) => void
  headerAction?: ReactNode
  stageLabel: string
  stageActions?: ReactNode
  preview: ReactNode
  children: ReactNode
  /**
   * Clickable / droppable preview upload (owner 2026-12-27): while the
   * stage is `empty` the whole preview is a keyboard-accessible browse
   * button with a hint chip; once a file is loaded (`empty: false`)
   * clicks keep editing (shapes / watermark / crop drag untouched) and
   * only drag-and-drop onto the stage replaces/adds via `onFiles`.
   * Clicks/drops originating from interactive controls inside the
   * preview (buttons, inputs, links, video controls, …) are ignored.
   */
  stageUpload?: { accept: string; multiple?: boolean; label: string; empty: boolean; onFiles: (files: File[]) => void }
  /**
   * Processing auto-scroll (owner 2026-12-27): when a run starts
   * (`progressActive` flips true) open the panel window, switch to
   * `progressPanelId` (the panel holding the progress bar, usually
   * Export) and expand the window on mobile, so progress / ETA /
   * Cancel are in front of the user. The progress block itself is
   * scrolled into view by useProgressAutoScroll. Fires once per run;
   * the user can close/switch panels mid-run without being yanked back.
   */
  progressActive?: boolean
  progressPanelId?: string
  /** Beginner flow: programmatic focus (e.g. after upload) opens the
   * window, expands it on mobile and scrolls panel to top. Nonce makes
   * repeated focus on same panel work. */
  focusRequest?: { panelId: string; nonce: number; expand?: boolean }
  /** Sticky primary action pinned below panel scroll (always visible). */
  panelFooter?: ReactNode
  /** Hide Back/Next where a guided primary action replaces step nav. */
  hideStepNav?: boolean
}) {
  const [appOpen, setAppOpen] = useState(false)
  const [previewCollapsed, setPreviewCollapsed] = useState(false)
  // Panel window (owner 2026-12-26, like the card makers): tapping the
  // active rail button closes the panel, tapping another opens it; the
  // panel head can expand/collapse and close it too.
  const [panelOpen, setPanelOpen] = useState(true)
  const [panelExpanded, setPanelExpanded] = useState(false)
  // Default App view on mobile only (owner); desktop is unchanged.
  // Owner 2026-12-26: mobile App view starts with the control window CLOSED
  // (preview + bottom rail only); tapping a rail option opens it. Desktop unchanged (panel open).
  useEffect(() => { if (window.matchMedia('(max-width: 900px)').matches) { setAppOpen(true); setPanelOpen(false) } }, [])
  useMobileAppShell(appOpen, activePanel, '.img-panel-scroll')
  const panelScrollRef = useRef<HTMLDivElement>(null)
  const wasProgressActiveRef = useRef(false)
  useEffect(() => {
    if (progressActive && !wasProgressActiveRef.current) {
      setPanelOpen(true)
      if (progressPanelId && progressPanelId !== activePanel) onPanelChange(progressPanelId)
      if (window.matchMedia('(max-width: 900px)').matches) setPanelExpanded(true)
    }
    wasProgressActiveRef.current = progressActive
    // activePanel/onPanelChange intentionally not deps: only the run-start
    // transition may move the user, never their own mid-run panel taps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progressActive, progressPanelId])
  const focusNonceRef = useRef(0)
  useEffect(() => {
    if (!focusRequest || focusRequest.nonce === focusNonceRef.current) return
    focusNonceRef.current = focusRequest.nonce
    if (focusRequest.panelId !== activePanel) onPanelChange(focusRequest.panelId)
    setPanelOpen(true)
    if (window.matchMedia('(max-width: 900px)').matches) setPanelExpanded(focusRequest.expand !== false)
    requestAnimationFrame(() => panelScrollRef.current?.scrollTo({ top: 0 }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest])
  // Stage upload: hidden input + drag highlight. The input value is
  // reset after every selection so re-choosing the same file refires.
  const stageUploadInputRef = useRef<HTMLInputElement>(null)
  const [stageDragOver, setStageDragOver] = useState(false)
  const stageUploadEmpty = Boolean(stageUpload?.empty)
  // Interactive descendants keep their own behaviour: a click/drop that
  // starts on a button, input, link, slider, editable or role=button
  // inside the preview (crop handles, watermark, timeline, …) must
  // never browse or replace the file. The stage body itself carries
  // role=button while empty, so only a *different* match counts.
  const fromInteractiveControl = (event: { target: EventTarget | null; currentTarget: HTMLElement }) => {
    const target = event.target instanceof Element ? event.target : null
    if (!target || target === event.currentTarget) return false
    const control = target.closest('button, input, select, textarea, a, label, [contenteditable="true"], [role="button"], [role="slider"], [role="checkbox"], [role="radio"]')
    return Boolean(control && control !== event.currentTarget)
  }
  const openStageBrowse = () => { stageUploadInputRef.current?.click() }
  const handleStageClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!stageUpload || !stageUpload.empty) return
    // Video controls (and the video surface itself) never browse.
    if (fromInteractiveControl(event) || (event.target instanceof Element && event.target.closest('video'))) return
    openStageBrowse()
  }
  const handleStageKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!stageUpload || !stageUpload.empty) return
    // Only the stage button itself: Enter/Space on an inner control
    // activates that control, it must not also open the file picker.
    if (event.target !== event.currentTarget) return
    if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
      event.preventDefault()
      openStageBrowse()
    }
  }
  const isFileDrag = (event: ReactDragEvent<HTMLDivElement>) => Array.from(event.dataTransfer?.types || []).includes('Files')
  const handleStageDragOver = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!isFileDrag(event)) return
    // Always preventDefault for file drags over the stage so the
    // browser never navigates away to the dropped file — even with no
    // stageUpload wired, or over a control where the drop is ignored.
    event.preventDefault()
    if (!stageUpload) return
    event.dataTransfer.dropEffect = 'copy'
    setStageDragOver(!fromInteractiveControl(event))
  }
  const handleStageDragLeave = (event: ReactDragEvent<HTMLDivElement>) => {
    const next = event.relatedTarget instanceof Node ? event.relatedTarget : null
    // An <iframe> preview (PDF result) swallows drag events, so entering
    // it also clears the highlight instead of leaving it stuck on.
    if (!next || next instanceof HTMLIFrameElement || !event.currentTarget.contains(next)) setStageDragOver(false)
  }
  const handleStageDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    if (!isFileDrag(event)) return
    event.preventDefault()
    setStageDragOver(false)
    if (!stageUpload || fromInteractiveControl(event)) return
    // Native video controls occupy the bottom strip of the <video>;
    // dropping there is ignored, dropping on the video picture itself
    // replaces/adds like anywhere else on the stage.
    const video = event.target instanceof Element ? event.target.closest('video') : null
    if (video) {
      const rect = video.getBoundingClientRect()
      if (event.clientY >= rect.bottom - 48) return
    }
    const files = Array.from(event.dataTransfer.files || [])
    if (files.length) stageUpload.onFiles(stageUpload.multiple ? files : files.slice(0, 1))
  }
  const stepIndex = Math.max(0, panels.findIndex(panel => panel.id === activePanel))
  const goStep = (direction: number) => {
    const next = panels[Math.min(panels.length - 1, Math.max(0, stepIndex + direction))]
    if (next) { onPanelChange(next.id); setPanelOpen(true) }
  }
  const handleRailPanel = (panelId: string) => {
    if (panelOpen && panelId === activePanel) setPanelOpen(false)
    else { onPanelChange(panelId); setPanelOpen(true); if (panelId === 'watermark' || panelId === 'shapes') setPanelExpanded(false) }
  }
  return <section className={`img-studio img-studio-${slug}${appOpen ? ' is-mobile-app' : ''}${previewCollapsed ? ' is-preview-collapsed' : ''}${panelOpen ? '' : ' is-panel-closed'}${panelOpen && panelExpanded ? ' is-panel-expanded' : ''}`} aria-label={`${title} studio`} data-image-studio={studioKind === 'image' ? slug : undefined} data-pdf-studio={studioKind === 'pdf' ? slug : undefined} data-video-studio={studioKind === 'video' ? slug : undefined} data-studio={slug}>
    <header className="img-studio-header">
      <div className="img-studio-title">
        <span className="img-studio-mark" aria-hidden="true">{icon}</span>
        <div><h2>{title}</h2><p>{subtitle}</p></div>
      </div>
      <div className="img-studio-header-actions">
        {appOpen && <button type="button" className="img-preview-toggle" onClick={() => setPreviewCollapsed(value => !value)} aria-pressed={previewCollapsed}>{previewCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />} {previewCollapsed ? 'Show preview' : 'Hide preview'}</button>}
        <button type="button" className="img-app-toggle" onClick={() => setAppOpen(value => !value)} aria-pressed={appOpen}>{appOpen ? <Minimize2 size={14} /> : <Maximize2 size={14} />} {appOpen ? 'Close app' : 'App view'}</button>
        {headerAction}
      </div>
    </header>
    <div className="img-studio-workspace">
      <nav className="img-rail" aria-label={`${title} panels`}>
        {panels.map(panel => <button key={panel.id} type="button" className={panelOpen && panel.id === activePanel ? 'is-active' : ''} aria-pressed={panelOpen && panel.id === activePanel} onClick={() => handleRailPanel(panel.id)}>{panel.icon}<span>{panel.label}</span></button>)}
      </nav>
      <main className="img-stage">
        <div className="img-stage-toolbar">
          <span className="img-stage-label"><span className="img-live-dot" aria-hidden="true" />{stageLabel}</span>
          <div className="img-stage-actions">{stageActions}</div>
        </div>
        <div
          className={`img-stage-body${stageUpload ? ' has-stage-upload' : ''}${stageUploadEmpty ? ' is-upload-empty' : ''}${stageDragOver ? ' is-upload-dragover' : ''}`}
          {...(stageUploadEmpty ? { role: 'button', tabIndex: 0, 'aria-label': stageUpload?.label } : {})}
          onClick={handleStageClick}
          onKeyDown={handleStageKeyDown}
          onDragOver={handleStageDragOver}
          onDragLeave={handleStageDragLeave}
          onDrop={handleStageDrop}
        >
          {preview}
          {stageUpload && (stageUpload.empty || stageDragOver) && <span className="img-stage-upload-hint" aria-hidden="true">{stageUpload.empty ? 'Click to browse or drop file' : 'Drop file here'}</span>}
          {stageUpload && <input
            ref={stageUploadInputRef}
            className="img-stage-upload-input"
            type="file"
            accept={stageUpload.accept}
            multiple={stageUpload.multiple}
            tabIndex={-1}
            aria-hidden="true"
            onClick={event => event.stopPropagation()}
            onChange={event => {
              const files = Array.from(event.currentTarget.files || [])
              event.currentTarget.value = ''
              if (files.length) stageUpload.onFiles(stageUpload.multiple ? files : files.slice(0, 1))
            }}
          />}
        </div>
      </main>
      <aside className="img-panel">
        <div className="studio-panel-head img-panel-head">
          <strong>{panels[stepIndex]?.label}</strong>
          <div className="img-panel-head-actions">
            <button type="button" className="studio-panel-btn img-panel-btn" aria-pressed={panelExpanded} aria-label={panelExpanded ? 'Collapse panel' : 'Expand panel'} onClick={() => setPanelExpanded(value => !value)}>{panelExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />} {panelExpanded ? 'Collapse' : 'Expand'}</button>
            <button type="button" className="studio-panel-btn img-panel-btn" aria-label="Close panel" onClick={() => setPanelOpen(false)}><X size={15} /></button>
          </div>
        </div>
        <div ref={panelScrollRef} className="img-panel-scroll">{children}</div>
        {panelFooter && <div className="img-panel-footer">{panelFooter}</div>}
        {!hideStepNav && <div className="img-step-nav">
          <button type="button" disabled={stepIndex <= 0} onClick={() => goStep(-1)}><ChevronLeft size={15} /> Back</button>
          <span>{panels[stepIndex]?.label} · {stepIndex + 1}/{panels.length}</span>
          <button type="button" disabled={stepIndex >= panels.length - 1} onClick={() => goStep(1)}>Next <ChevronRight size={15} /></button>
        </div>}
      </aside>
    </div>
  </section>
}

/**
 * Preview frame that always shows the complete image at its true aspect
 * ratio (never stretched, never cropped by the stage). The frame is sized
 * from the stage box with container-query units, so portrait and landscape
 * images both fit completely on desktop and in the mobile App view.
 */
export function StudioFrame({ width, height, guides, className = '', children, onPointerDown, frameRef }: {
  width: number
  height: number
  guides?: { x?: boolean; y?: boolean }
  className?: string
  children: ReactNode
  onPointerDown?: (event: React.PointerEvent<HTMLDivElement>) => void
  frameRef?: React.Ref<HTMLDivElement>
}) {
  const safeWidth = Math.max(1, width || 4)
  const safeHeight = Math.max(1, height || 3)
  return <div className="img-frame-wrap">
    <div
      ref={frameRef}
      className={`img-frame ${className}`}
      style={{ '--img-ar': safeWidth / safeHeight, aspectRatio: `${safeWidth} / ${safeHeight}` } as CSSProperties}
      onPointerDown={onPointerDown}
    >
      {children}
      {guides?.x && <span className="img-center-guide img-center-guide-x" aria-hidden="true" />}
      {guides?.y && <span className="img-center-guide img-center-guide-y" aria-hidden="true" />}
    </div>
  </div>
}

/** Visual chip selector — the ease-of-use standard instead of dropdowns. */
export function ChipGroup({ label, value, options, onChange, disabled }: {
  label: string
  value: string
  options: { value: string; label: string; detail?: string; disabled?: boolean }[]
  onChange: (value: string) => void
  disabled?: boolean
}) {
  return <div className="img-field">
    <span>{label}</span>
    <div className="img-chip-row" role="group" aria-label={label}>
      {options.map(option => <button key={option.value} type="button" disabled={disabled || option.disabled} className={`img-chip${option.value === value ? ' is-active' : ''}`} aria-pressed={option.value === value} onClick={() => onChange(option.value)}>{option.label}{option.detail && <small>{option.detail}</small>}</button>)}
    </div>
  </div>
}

/** Artwork frame inside Full preview: exact aspect, watermark overlay
 *  (static, no handles) positioned over the artwork exactly as exported. */
export function FullPreviewFrame({ width, height, className = '', children }: {
  width: number; height: number; className?: string; children: ReactNode
}) {
  const safeWidth = Math.max(1, width || 4); const safeHeight = Math.max(1, height || 3)
  return <div className={`img-full-frame ${className}`} style={{ '--img-ar': safeWidth / safeHeight, aspectRatio: `${safeWidth} / ${safeHeight}` } as CSSProperties}>{children}</div>
}

export function FullPreviewButton({ onClick, label = 'Full preview' }: { onClick: () => void; label?: string }) {
  return <button type="button" className="img-full-preview-trigger" onClick={onClick}><Expand size={14} /> {label}</button>
}

/**
 * Full preview identical to the letterhead studio: white toolbar,
 * background selector, Fit, zoom in/out, reset, Esc (or the close button)
 * to return. The artwork is shown complete at its true aspect ratio.
 *
 * Layout (owner 2026-12-27, video tools): the toolbar is in normal flow
 * above a contained stage — never absolutely positioned over the artwork.
 * A tall/portrait video previously overflowed the centred stage and
 * painted over the header/close (the transformed art layer stacks above
 * an unpositioned-z toolbar). Now the stage is the flex remainder below
 * the toolbar, clips zoom overflow, and the close button sits in the
 * toolbar's first row on mobile, always visible and tappable.
 */
export function ImageFullPreview({ title, caption, onClose, children }: {
  title: string
  caption?: string
  onClose: () => void
  children: ReactNode
}) {
  const [background, setBackground] = useState<'checkerboard' | 'white' | 'contrast' | 'dark'>('checkerboard')
  const [zoom, setZoom] = useState(100)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); onClose() } }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return <div className={`img-full-preview preview-${background}`} role="dialog" aria-modal="true" aria-label={title}>
    <div className="img-full-toolbar">
      <strong>{title}</strong>
      <div className="img-full-background" role="group" aria-label="Preview background">
        {(['checkerboard', 'white', 'contrast', 'dark'] as const).map(value => <button key={value} type="button" className={background === value ? 'is-active' : ''} aria-pressed={background === value} onClick={() => setBackground(value)}>{value[0].toUpperCase() + value.slice(1)}</button>)}
      </div>
      <div className="img-full-zoom">
        <button type="button" onClick={() => setZoom(100)}>Fit to window</button>
        <button type="button" aria-label="Zoom out" onClick={() => setZoom(value => Math.max(50, value - 10))}><Minus size={15} /></button>
        <span aria-live="polite">{zoom}%</span>
        <button type="button" aria-label="Zoom in" onClick={() => setZoom(value => Math.min(300, value + 10))}><Plus size={15} /></button>
        <button type="button" onClick={() => setZoom(100)}>Reset zoom</button>
      </div>
      <button type="button" className="img-full-close" aria-label="Close full preview" title="Close (Esc)" onClick={onClose}><X size={18} /></button>
    </div>
    <div className="img-full-stage">
      <div className="img-full-art" style={{ transform: `scale(${zoom / 100})` }}>{children}</div>
    </div>
    <p>{caption ? `${caption} ` : ''}Press Esc to close.</p>
  </div>
}
