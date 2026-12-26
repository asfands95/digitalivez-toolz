'use client'

import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Copy, Download, FileText, ImagePlus, LoaderCircle, Pencil, Redo2, RotateCw, SlidersHorizontal, Stamp, Trash2, Undo2, Upload, X } from 'lucide-react'
import { BrandedFilePicker, formatFileSize } from '@/components/branded-file-picker'
import { ChipGroup, FullPreviewButton, FullPreviewFrame, ImageFullPreview, ImageStudioShell, StudioFrame } from '@/components/image-studio-shell'
import { useProgressAutoScroll } from '@/components/progress-auto-scroll'
import { placeOnRotatedPage } from '@/lib/browser-file-processing'
import { SHAPE_DEFS, ShapeColorChips, ShapeGlyph, drawShapeCanvas, type ShapeKind } from '@/components/design-studios/shape-elements'

type FontFamily = 'Helvetica' | 'TimesRoman' | 'Courier'
type Mark = { id: string; page: number; kind: 'text' | 'highlight' | 'rectangle' | 'line' | 'signature' | 'image' | 'shape'; shapeKind?: ShapeKind; x: number; y: number; w: number; h: number; text: string; color: string; fillColor: string; fontFamily: FontFamily; size: number; opacity: number; weight: number; fill: boolean; textBackground: boolean; bold: boolean; italic: boolean; underline?: boolean; rotation: number; watermark?: boolean; src?: string }
type EditorTool = Mark['kind'] | 'eraser' | 'select' | 'watermark'
type PageImage = { page: number; src: string; width: number; height: number; rotation: number }
type EditorState = { marks: Mark[]; selected: string | null }

const MAX_FILE_SIZE = 50 * 1024 * 1024
const MAX_PAGES = 200
const colors = ['#087e64', '#172b3c', '#c24c3c', '#275fc3', '#e9bd37']

export function PdfEditor() {
  const imageInputRef = useRef<HTMLInputElement>(null)
  const [imageSource, setImageSource] = useState('')
  const [imageAspect, setImageAspect] = useState(1)
  const [file, setFile] = useState<File | null>(null)
  const [pages, setPages] = useState<PageImage[]>([])
  const [viewerSrc, setViewerSrc] = useState('')
  const [page, setPage] = useState(1)
  const [tool, setTool] = useState<EditorTool>('text')
  const [text, setText] = useState('')
  const [watermarkType, setWatermarkType] = useState<'text' | 'image'>('text')
  const [watermarkText, setWatermarkText] = useState('CONFIDENTIAL')
  const [studioPanel, setStudioPanel] = useState('upload')
  const [focusRequest, setFocusRequest] = useState<{ panelId: string; nonce: number } | undefined>()
  const focusPanel = (panelId: string) => { setStudioPanel(panelId); setFocusRequest({ panelId, nonce: Date.now() }) }
  const [fullPreviewOpen, setFullPreviewOpen] = useState(false)
  const [color, setColor] = useState(colors[0])
  const [fontSize, setFontSize] = useState(18)
  const [weight, setWeight] = useState(2)
  const [fill, setFill] = useState(true)
  const [fillColor, setFillColor] = useState('#ffffff')
  const [shapeKind, setShapeKind] = useState<ShapeKind>('star')
  const [shapeFill, setShapeFill] = useState('#d8b66e')
  const [shapeStroke, setShapeStroke] = useState('#17202b')
  const [fontFamily, setFontFamily] = useState<FontFamily>('Helvetica')
  const [signatureFontFamily, setSignatureFontFamily] = useState<FontFamily>('TimesRoman')
  const [textBackground, setTextBackground] = useState(false)
  const [bold, setBold] = useState(false)
  const [italic, setItalic] = useState(false)
  const [busy, setBusy] = useState(false)
  const [exporting, setExporting] = useState(false)
  // Processed-result step (like the other PDF tools): creating the
  // edited PDF shows ONLY that result on stage; Download saves it,
  // Edit again returns to the page/marks, and any mark change (incl.
  // undo/redo) withdraws the result until it is created again.
  const [result, setResult] = useState<{ url: string; name: string; size: number } | null>(null)
  const [resultDirty, setResultDirty] = useState(false)
  const [previewChoice, setPreviewChoice] = useState<'source' | 'result'>('source')
  const resultUrlRef = useRef('')
  const processedMarksRef = useRef<Mark[] | null>(null)
  const clearResult = () => {
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
    resultUrlRef.current = ''
    processedMarksRef.current = null
    setResult(null)
    setPreviewChoice('source')
  }
  useEffect(() => () => { if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current) }, [])
  const progressRef = useProgressAutoScroll(exporting)
  const [error, setError] = useState('')
  const [state, setState] = useState<EditorState>({ marks: [], selected: null })
  const [history, setHistory] = useState<EditorState[]>([])
  const [future, setFuture] = useState<EditorState[]>([])
  const pageRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{ id: string; x: number; y: number; mark: Mark; base: EditorState; mode: 'move' | 'resize' | 'rotate'; handle?: string; startAngle?: number; startRotation?: number; moved?: boolean } | null>(null)
  const suppressClickRef = useRef(false)
  const loadRunRef = useRef(0)
  const patchCoalesceRef = useRef<{ key: string; at: number }>({ key: '', at: 0 })
  const currentPage = pages[page - 1]
  const hasMarkup = state.marks.length > 0
  const showingResult = previewChoice === 'result' && Boolean(result)
  // Additions after processing update automatically (owner 2026-12-27):
  // the result is marked dirty (download shows Updating, never serves
  // the stale file) and re-created in the background once edits settle.
  useEffect(() => {
    if (result && processedMarksRef.current && state.marks !== processedMarksRef.current) {
      setResultDirty(true)
      setPreviewChoice('source')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.marks])

  const update = (next: EditorState) => {
    setHistory(items => [...items.slice(-39), state])
    setFuture([])
    setState(next)
  }

  useEffect(() => {
    setViewerSrc('')
    if (!file) return
    let active = true
    let loadingTask: { destroy: () => Promise<void> } | undefined
    const renderCurrentPage = async () => {
      try {
        const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
        pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).toString()
        const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
        loadingTask = task
        const pdf = await task.promise
        const sourcePage = await pdf.getPage(page)
        const baseViewport = sourcePage.getViewport({ scale: 1 })
        const scaleLimit = Math.sqrt(6_000_000 / (baseViewport.width * baseViewport.height))
        const renderScale = Math.max(0.5, Math.min(1500 / baseViewport.width, 3, scaleLimit))
        const viewport = sourcePage.getViewport({ scale: renderScale })
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Your browser could not render the selected PDF page.')
        await sourcePage.render({ canvas, canvasContext: context, viewport }).promise
        if (active) setViewerSrc(canvas.toDataURL('image/jpeg', 0.92))
        sourcePage.cleanup()
        canvas.width = 0
        canvas.height = 0
        await task.destroy()
        if (loadingTask === task) loadingTask = undefined
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'The selected PDF page could not be rendered.')
      }
    }
    void renderCurrentPage()
    return () => { active = false; if (loadingTask) void loadingTask.destroy() }
  }, [file, page])

  const loadFile = async (nextFile: File) => {
    const runId = ++loadRunRef.current
    setError('')
    if (nextFile.type !== 'application/pdf' && !nextFile.name.toLowerCase().endsWith('.pdf')) { setError('Choose a PDF document.'); return }
    if (nextFile.size > MAX_FILE_SIZE) { setError('This PDF is larger than the 50 MB browser-processing limit.'); return }
    setBusy(true)
    try {
      const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).toString()
      const loading = pdfjs.getDocument({ data: new Uint8Array(await nextFile.arrayBuffer()) })
      const pdf = await loading.promise
      if (pdf.numPages > MAX_PAGES) { await loading.destroy(); throw new Error(`This editor supports PDFs with up to ${MAX_PAGES} pages.`) }
      const rendered: PageImage[] = []
      for (let index = 1; index <= pdf.numPages; index += 1) {
        const sourcePage = await pdf.getPage(index)
        const viewport = sourcePage.getViewport({ scale: 0.32 })
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Your browser could not render the PDF preview.')
        await sourcePage.render({ canvas, canvasContext: context, viewport }).promise
        rendered.push({ page: index, src: canvas.toDataURL('image/jpeg', 0.72), width: sourcePage.getViewport({ scale: 1 }).width, height: sourcePage.getViewport({ scale: 1 }).height, rotation: sourcePage.rotate })
        sourcePage.cleanup()
        canvas.width = 0
        canvas.height = 0
      }
      await loading.destroy()
      if (runId !== loadRunRef.current) return
      setFile(nextFile)
      setPages(rendered)
      setPage(1)
      clearResult()
      setState({ marks: [], selected: null })
      setHistory([])
      setFuture([])
      focusPanel('edit')
    } catch (cause) {
      if (runId !== loadRunRef.current) return
      const message = cause instanceof Error ? cause.message : ''
      setError(/password|encrypted/i.test(message) ? 'This PDF is password-protected. Remove the password first, then try again.' : message || 'The PDF could not be opened. It may be damaged, encrypted, or unsupported.')
    } finally { if (runId === loadRunRef.current) setBusy(false) }
  }

  const clear = () => { loadRunRef.current += 1; clearResult(); setBusy(false); setStudioPanel('upload'); setFile(null); setPages([]); setPage(1); setState({ marks: [], selected: null }); setHistory([]); setFuture([]); setError(''); setImageSource('');  }

  const loadImage = async (imageFile: File) => {
    setError('')
    if (imageFile.size > 12 * 1024 * 1024 || !/\.(jpe?g|png|webp)$/i.test(imageFile.name)) { setError('Choose a JPG, PNG, or WebP image up to 12 MB.'); return }
    try {
      const bitmap = await createImageBitmap(imageFile, { imageOrientation: 'from-image' })
      if (bitmap.width * bitmap.height > 16_000_000) { bitmap.close(); setError('This image exceeds the 16-megapixel safety limit.'); return }
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      const context = canvas.getContext('2d')
      if (!context) { bitmap.close(); throw new Error('Your browser could not prepare the image.') }
      context.drawImage(bitmap, 0, 0)
      bitmap.close()
      setImageSource(canvas.toDataURL('image/png'))
      setImageAspect(canvas.height / canvas.width)
      setTool(current => current === 'watermark' ? 'watermark' : 'image')
      canvas.width = 0
      canvas.height = 0
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The image could not be decoded by this browser.') }
  }

  const addMark = (event: React.MouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) { suppressClickRef.current = false; return }
    if (!currentPage || tool === 'eraser') return
    if (tool === 'select' || tool === 'watermark') { setState(current => ({ ...current, selected: null })); return }
    const bounds = event.currentTarget.getBoundingClientRect()
    const pointerX = (event.clientX - bounds.left) / bounds.width
    const pointerY = (event.clientY - bounds.top) / bounds.height
    if (tool === 'image' && !imageSource) { setError('Upload an image before placing it on the PDF page.'); return }
    const markKind = tool
    const markWidth = markKind === 'text' || markKind === 'signature' ? 0.34 : markKind === 'image' || markKind === 'shape' ? 0.28 : 0.22
    const markHeight = markKind === 'image' ? Math.min(0.5, markWidth * imageAspect * currentPage.width / currentPage.height) : markKind === 'shape' ? Math.min(0.6, markWidth * currentPage.width / currentPage.height) : markKind === 'text' || markKind === 'signature' ? 0.06 : 0.08
    const x = Math.max(0, Math.min(1 - markWidth, pointerX - markWidth / 2))
    const y = Math.max(0, Math.min(1 - markHeight, pointerY - markHeight / 2))
    const mark: Mark = { id: crypto.randomUUID(), page, kind: markKind as Mark['kind'], ...(markKind === 'shape' ? { shapeKind } : {}), x, y, w: markWidth, h: markHeight, text: tool === 'signature' ? (text || 'Your signature') : text, color: markKind === 'shape' ? shapeStroke : color, fillColor: markKind === 'shape' ? shapeFill : fillColor, fontFamily: tool === 'signature' ? signatureFontFamily : fontFamily, size: fontSize, opacity: tool === 'highlight' ? 0.32 : 1, weight: markKind === 'shape' ? Math.max(weight, 3) : weight, fill: markKind === 'shape' ? shapeFill !== 'none' : fill, textBackground, bold, italic, rotation: 0, ...(markKind === 'image' ? { src: imageSource } : {}) }
    if ((markKind === 'text' || markKind === 'signature') && !mark.text.trim()) { setError('Enter text before placing it on the page.'); return }
    if (markKind === 'image' && !imageSource) { setError('Upload a watermark image before placing it on the page.'); return }
    update({ marks: [...state.marks, mark], selected: mark.id })
    setError('')
  }

  const addWatermarkCentre = () => {
    if (!currentPage) { setError('Choose a PDF first.'); return }
    if (watermarkType === 'text' && !watermarkText.trim()) { setError('Enter watermark text first.'); return }
    if (watermarkType === 'image' && !imageSource) { setError('Upload a watermark image first.'); return }
    const w = watermarkType === 'image' ? 0.42 : 0.56
    const h = watermarkType === 'image' ? Math.min(0.6, w * imageAspect * currentPage.width / currentPage.height) : 0.1
    const mark: Mark = { id: crypto.randomUUID(), page, kind: watermarkType, x: (1 - w) / 2, y: (1 - h) / 2, w, h, text: watermarkText, color, fillColor, fontFamily, size: 36, opacity: 0.25, weight, fill, textBackground: false, bold: true, italic: false, rotation: 0, watermark: true, ...(watermarkType === 'image' ? { src: imageSource } : {}) }
    update({ marks: [...state.marks, mark], selected: mark.id })
    setError('')
  }
  const addShapeCentre = (kind: ShapeKind) => {
    if (!currentPage) { setError('Choose a PDF first.'); return }
    setShapeKind(kind); setTool('shape')
    const w = kind === 'line' ? 0.42 : 0.28
    const h = kind === 'line' ? 0.06 : Math.min(0.6, w * currentPage.width / currentPage.height)
    const mark: Mark = { id: crypto.randomUUID(), page, kind: 'shape', shapeKind: kind, x: (1 - w) / 2, y: (1 - h) / 2, w, h, text: '', color: shapeStroke, fillColor: shapeFill, fontFamily, size: fontSize, opacity: 1, weight: Math.max(weight, 3), fill: shapeFill !== 'none', textBackground: false, bold: false, italic: false, rotation: 0 }
    update({ marks: [...state.marks, mark], selected: mark.id })
    setError('')
  }
  const reorderSelected = (direction: 1 | -1) => {
    if (!state.selected) return
    const index = state.marks.findIndex(mark => mark.id === state.selected)
    const target = index + direction
    if (index < 0 || target < 0 || target >= state.marks.length) return
    const marks = [...state.marks]
    const [moved] = marks.splice(index, 1)
    marks.splice(target, 0, moved)
    update({ marks, selected: state.selected })
  }
  const patchMark = (id: string, patch: Partial<Mark>) => {
    // Sliders and typing fire per tick/keystroke; coalesce a burst on the
    // same field into one undo step instead of flooding the 40-step history.
    const key = `${id}:${Object.keys(patch).sort().join(',')}`
    const now = Date.now()
    const coalesce = patchCoalesceRef.current.key === key && now - patchCoalesceRef.current.at < 900
    patchCoalesceRef.current = { key, at: now }
    const next = { marks: state.marks.map(mark => mark.id === id ? { ...mark, ...patch } : mark), selected: id }
    if (coalesce) setState(next)
    else update(next)
  }
  const applySelected = (patch: Partial<Mark>) => { if (state.selected) patchMark(state.selected, patch) }
  const selectedMark = state.marks.find(mark => mark.id === state.selected)
  const editingKind = selectedMark?.kind ?? (tool === 'watermark' ? watermarkType : tool)
  const startGesture = (event: React.PointerEvent<HTMLElement>, mark: Mark, mode: 'move' | 'resize' | 'rotate', handle?: string) => {
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    const bounds = pageRef.current?.getBoundingClientRect()
    const centerX = bounds ? bounds.left + (mark.x + mark.w / 2) * bounds.width : event.clientX
    const centerY = bounds ? bounds.top + (mark.y + mark.h / 2) * bounds.height : event.clientY
    const startAngle = Math.atan2(event.clientY - centerY, event.clientX - centerX) * 180 / Math.PI
    dragRef.current = { id: mark.id, x: event.clientX, y: event.clientY, mark, base: state, mode, handle, startAngle, startRotation: mark.rotation }
    setState(current => ({ ...current, selected: mark.id }))
  }
  const dragFrameRef = useRef<number | null>(null)
  const pendingDragRef = useRef<{ clientX: number; clientY: number } | null>(null)
  const applyDrag = (event: { clientX: number; clientY: number }) => {
    const drag = dragRef.current
    const bounds = pageRef.current?.getBoundingClientRect()
    if (!drag || !bounds) return
    if (drag.mode === 'rotate') {
      const centerX = bounds.left + (drag.mark.x + drag.mark.w / 2) * bounds.width
      const centerY = bounds.top + (drag.mark.y + drag.mark.h / 2) * bounds.height
      const angle = Math.atan2(event.clientY - centerY, event.clientX - centerX) * 180 / Math.PI
      if (Math.abs(angle - (drag.startAngle || 0)) > 0.5) drag.moved = true
      const rotation = ((drag.startRotation || 0) + angle - (drag.startAngle || 0) + 360) % 360
      setState(current => ({ ...current, marks: current.marks.map(mark => mark.id === drag.id ? { ...mark, rotation: rotation > 180 ? rotation - 360 : rotation } : mark) }))
      return
    }
    const dx = (event.clientX - drag.x) / bounds.width
    const dy = (event.clientY - drag.y) / bounds.height
    if (Math.abs(event.clientX - drag.x) + Math.abs(event.clientY - drag.y) > 3) drag.moved = true
    let { x, y, w, h } = drag.mark
    if (drag.mode === 'move') {
      x = Math.max(0, Math.min(1 - w, x + dx))
      y = Math.max(0, Math.min(1 - h, y + dy))
    } else {
      const handle = drag.handle || ''
      const preferredMinWidth = (drag.mark.kind === 'text' || drag.mark.kind === 'signature' ? 48 : 24) / bounds.width
      const minWidth = Math.min(drag.mark.w, Math.max(0.025, preferredMinWidth))
      const preferredMinHeight = (drag.mark.kind === 'text' || drag.mark.kind === 'signature' ? drag.mark.size * 2.3 : 24) / bounds.height
      const minHeight = Math.min(drag.mark.h, Math.max(0.02, preferredMinHeight))
      if (handle.includes('e')) w = Math.max(minWidth, Math.min(1 - x, drag.mark.w + dx))
      if (handle.includes('s')) h = Math.max(minHeight, Math.min(1 - y, drag.mark.h + dy))
      if (handle.includes('w')) {
        const right = drag.mark.x + drag.mark.w
        w = Math.max(minWidth, Math.min(right, drag.mark.w - dx))
        x = right - w
      }
      if (handle.includes('n')) {
        const bottom = drag.mark.y + drag.mark.h
        h = Math.max(minHeight, Math.min(bottom, drag.mark.h - dy))
        y = bottom - h
      }
    }
    setState(current => ({ ...current, marks: current.marks.map(mark => mark.id === drag.id ? { ...mark, x, y, w, h } : mark) }))
  }
  const moveDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return
    pendingDragRef.current = { clientX: event.clientX, clientY: event.clientY }
    if (dragFrameRef.current !== null) return
    dragFrameRef.current = window.requestAnimationFrame(() => {
      dragFrameRef.current = null
      const pending = pendingDragRef.current; pendingDragRef.current = null
      if (pending && dragRef.current) applyDrag(pending)
    })
  }
  const endDrag = () => {
    if (dragFrameRef.current !== null) { window.cancelAnimationFrame(dragFrameRef.current); dragFrameRef.current = null }
    const pending = pendingDragRef.current; pendingDragRef.current = null
    if (pending && dragRef.current) applyDrag(pending)
    const drag = dragRef.current
    if (!drag) return
    // A plain click to select is not an edit: no history entry, and it
    // must not swallow the next genuine click on the page.
    if (drag.moved) {
      setHistory(items => [...items.slice(-39), drag.base])
      setFuture([])
      suppressClickRef.current = true
    }
    dragRef.current = null
  }
  const removeSelected = () => { if (state.selected) update({ marks: state.marks.filter(mark => mark.id !== state.selected), selected: null }) }
  const duplicateSelected = () => {
    const selected = state.marks.find(mark => mark.id === state.selected)
    if (!selected) return
    const duplicate = { ...selected, id: crypto.randomUUID(), x: Math.min(1 - selected.w, selected.x + 0.025), y: Math.min(1 - selected.h, selected.y + 0.025) }
    update({ marks: [...state.marks, duplicate], selected: duplicate.id })
  }
  const clearCurrentPage = () => {
    if (!state.marks.some(mark => mark.page === page)) return
    if (window.confirm(`Remove all additions from page ${page}?`)) update({ marks: state.marks.filter(mark => mark.page !== page), selected: null })
  }
  const undo = () => { const previous = history.at(-1); if (!previous) return; setFuture(items => [state, ...items]); setHistory(items => items.slice(0, -1)); setState(previous) }
  const redo = () => { const next = future[0]; if (!next) return; setHistory(items => [...items, state]); setFuture(items => items.slice(1)); setState(next) }

  const exportPdf = async (auto = false) => {
    if (!file) return
    setState(current => ({ ...current, selected: null }))
    setBusy(true)
    setExporting(true)
    setError('')
    try {
      const { PDFDocument, StandardFonts, rgb, degrees } = await import('pdf-lib')
      const pdfDocument = await PDFDocument.load(await file.arrayBuffer())
      const fonts = {
        Helvetica: {
          regular: await pdfDocument.embedFont(StandardFonts.Helvetica),
          bold: await pdfDocument.embedFont(StandardFonts.HelveticaBold),
          italic: await pdfDocument.embedFont(StandardFonts.HelveticaOblique),
          boldItalic: await pdfDocument.embedFont(StandardFonts.HelveticaBoldOblique),
        },
        TimesRoman: {
          regular: await pdfDocument.embedFont(StandardFonts.TimesRoman),
          bold: await pdfDocument.embedFont(StandardFonts.TimesRomanBold),
          italic: await pdfDocument.embedFont(StandardFonts.TimesRomanItalic),
          boldItalic: await pdfDocument.embedFont(StandardFonts.TimesRomanBoldItalic),
        },
        Courier: {
          regular: await pdfDocument.embedFont(StandardFonts.Courier),
          bold: await pdfDocument.embedFont(StandardFonts.CourierBold),
          italic: await pdfDocument.embedFont(StandardFonts.CourierOblique),
          boldItalic: await pdfDocument.embedFont(StandardFonts.CourierBoldOblique),
        },
      }
      const pagesOut = pdfDocument.getPages()
      // Mark coordinates are fractions of the page as the viewer shows
      // it. placeOnRotatedPage maps them through /Rotate, so rotated
      // pages export exactly where the preview shows the additions.
      const renderTextImage = async (mark: Mark) => {
        const fontSize = 160
        const canvas = document.createElement('canvas')
        const measure = canvas.getContext('2d')
        if (!measure) throw new Error('Your browser could not render this text for export.')
        const style = `${mark.italic ? 'italic ' : ''}${mark.bold ? '800' : '500'} ${fontSize}px ${mark.fontFamily === 'TimesRoman' ? 'Georgia, serif' : mark.fontFamily === 'Courier' ? 'Courier New, monospace' : 'Arial, sans-serif'}`
        measure.font = style
        canvas.width = Math.max(2, Math.ceil(measure.measureText(mark.text).width) + fontSize * 0.2)
        canvas.height = Math.ceil(fontSize * 1.4)
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Your browser could not render this text for export.')
        context.font = style
        context.fillStyle = mark.color
        context.textAlign = 'center'
        context.textBaseline = 'middle'
        context.fillText(mark.text, canvas.width / 2, canvas.height / 2)
        const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new Error('Text export failed.')), 'image/png'))
        canvas.width = 0; canvas.height = 0
        return { image: await pdfDocument.embedPng(new Uint8Array(await blob.arrayBuffer())), aspect: canvas.height / Math.max(1, canvas.width) }
      }
      for (const mark of state.marks) {
        const outputPage = pagesOut[mark.page - 1]
        const { width, height } = outputPage.getSize()
        const pageRotation = ((outputPage.getRotation().angle % 360) + 360) % 360
        const visualWidth = pageRotation === 90 || pageRotation === 270 ? height : width
        const visualHeight = pageRotation === 90 || pageRotation === 270 ? width : height
        const boxWidth = mark.w * visualWidth
        const boxHeight = mark.h * visualHeight
        const centreX = mark.x + mark.w / 2
        const centreY = mark.y + mark.h / 2
        const ink = rgb(parseInt(mark.color.slice(1, 3), 16) / 255, parseInt(mark.color.slice(3, 5), 16) / 255, parseInt(mark.color.slice(5, 7), 16) / 255)
        if (mark.kind === 'image') {
          if (!mark.src) throw new Error('An inserted image could not be found. Remove it and try adding it again.')
          const encoded = mark.src.split(',')[1]
          const imageBytes = Uint8Array.from(atob(encoded), character => character.charCodeAt(0))
          const image = await pdfDocument.embedPng(imageBytes)
          const placed = placeOnRotatedPage(outputPage, centreX, centreY, boxWidth, boxHeight, mark.rotation)
          outputPage.drawImage(image, { x: placed.x, y: placed.y, width: boxWidth, height: boxHeight, opacity: mark.opacity, rotate: degrees(placed.rotation) })
        } else if (mark.kind === 'text' || mark.kind === 'signature') {
          if (mark.textBackground) {
            const fillInk = rgb(parseInt(mark.fillColor.slice(1, 3), 16) / 255, parseInt(mark.fillColor.slice(3, 5), 16) / 255, parseInt(mark.fillColor.slice(5, 7), 16) / 255)
            const placedBg = placeOnRotatedPage(outputPage, centreX, centreY, boxWidth, boxHeight, mark.rotation)
            outputPage.drawRectangle({ x: placedBg.x, y: placedBg.y, width: boxWidth, height: boxHeight, color: fillInk, borderWidth: 0, opacity: mark.opacity, rotate: degrees(placedBg.rotation) })
          }
          const family = fonts[mark.fontFamily]
          const font = mark.bold && mark.italic ? family.boldItalic : mark.bold ? family.bold : mark.italic ? family.italic : family.regular
          let encodable = true
          try { font.encodeText(mark.text) } catch { encodable = false }
          // Preview text is left/top aligned inside its box; export the
          // same anchor (rotated about the box centre), not box-centred.
          const textCentreFor = (textWidth: number, textHeight: number) => {
            const angle = mark.rotation * Math.PI / 180
            const offsetX = -boxWidth / 2 + textWidth / 2
            const offsetY = -boxHeight / 2 + textHeight / 2
            return {
              x: centreX + (offsetX * Math.cos(angle) - offsetY * Math.sin(angle)) / visualWidth,
              y: centreY + (offsetX * Math.sin(angle) + offsetY * Math.cos(angle)) / visualHeight,
            }
          }
          if (!encodable) {
            // Urdu/emoji/etc: embed the text as a rendered image in the
            // chosen colour/style instead of failing the whole export.
            const rendered = await renderTextImage(mark)
            const drawWidth = Math.min(boxWidth, mark.size / Math.max(0.05, rendered.aspect) * 0.9)
            const drawHeight = drawWidth * rendered.aspect
            const anchor = textCentreFor(drawWidth, drawHeight)
            const placedImage = placeOnRotatedPage(outputPage, anchor.x, anchor.y, drawWidth, drawHeight, mark.rotation)
            outputPage.drawImage(rendered.image, { x: placedImage.x, y: placedImage.y, width: drawWidth, height: drawHeight, opacity: mark.opacity, rotate: degrees(placedImage.rotation) })
          } else {
            const textWidth = Math.min(boxWidth, font.widthOfTextAtSize(mark.text, mark.size))
            const anchor = textCentreFor(textWidth, mark.size * 1.15)
            const placedText = placeOnRotatedPage(outputPage, anchor.x, anchor.y, textWidth, mark.size, mark.rotation)
            outputPage.drawText(mark.text, { x: placedText.x, y: placedText.y, size: mark.size, font, color: ink, maxWidth: boxWidth, opacity: mark.opacity, rotate: degrees(placedText.rotation) })
            if (mark.underline) {
              const angle = placedText.rotation * Math.PI / 180
              const drop = mark.size * 0.14
              const start = { x: placedText.x + Math.sin(angle) * drop, y: placedText.y - Math.cos(angle) * drop }
              outputPage.drawLine({ start, end: { x: start.x + Math.cos(angle) * textWidth, y: start.y + Math.sin(angle) * textWidth }, thickness: Math.max(0.6, mark.size * 0.06), color: ink, opacity: mark.opacity })
            }
          }
        } else if (mark.kind === 'highlight') {
          const placedHighlight = placeOnRotatedPage(outputPage, centreX, centreY, boxWidth, boxHeight, mark.rotation)
          outputPage.drawRectangle({ x: placedHighlight.x, y: placedHighlight.y, width: boxWidth, height: boxHeight, color: ink, opacity: mark.opacity, borderWidth: 0, rotate: degrees(placedHighlight.rotation) })
        } else if (mark.kind === 'shape' && mark.shapeKind) {
          const scale = 3
          const canvas = document.createElement('canvas')
          canvas.width = Math.max(2, Math.ceil(boxWidth * scale))
          canvas.height = Math.max(2, Math.ceil(boxHeight * scale))
          const context = canvas.getContext('2d')
          if (!context) throw new Error('Your browser could not render a shape for export.')
          context.translate(canvas.width / 2, canvas.height / 2)
          drawShapeCanvas(context, mark.shapeKind, canvas.width, canvas.height, mark.fill ? mark.fillColor : 'none', mark.color, mark.weight * scale)
          const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new Error('Shape export failed.')), 'image/png'))
          canvas.width = 0; canvas.height = 0
          const image = await pdfDocument.embedPng(new Uint8Array(await blob.arrayBuffer()))
          const placedShape = placeOnRotatedPage(outputPage, centreX, centreY, boxWidth, boxHeight, mark.rotation)
          outputPage.drawImage(image, { x: placedShape.x, y: placedShape.y, width: boxWidth, height: boxHeight, opacity: mark.opacity, rotate: degrees(placedShape.rotation) })
        } else if (mark.kind === 'rectangle') {
          const fillInk = rgb(parseInt(mark.fillColor.slice(1, 3), 16) / 255, parseInt(mark.fillColor.slice(3, 5), 16) / 255, parseInt(mark.fillColor.slice(5, 7), 16) / 255)
          const placedRect = placeOnRotatedPage(outputPage, centreX, centreY, boxWidth, boxHeight, mark.rotation)
          outputPage.drawRectangle({ x: placedRect.x, y: placedRect.y, width: boxWidth, height: boxHeight, ...(mark.fill ? { color: fillInk } : {}), borderColor: ink, borderWidth: mark.weight, opacity: mark.opacity, rotate: degrees(placedRect.rotation) })
        } else {
          // The preview draws a horizontal rule across the top of the
          // box (border-top in a short box); export the same segment,
          // rotated about the box centre like every other mark.
          const angle = mark.rotation * Math.PI / 180
          // Segment centre is the box's top edge, rotated about the centre.
          const segCentreX = centreX + Math.sin(angle) * boxHeight / 2 / visualWidth
          const segCentreY = centreY - Math.cos(angle) * boxHeight / 2 / visualHeight
          const halfX = Math.cos(angle) * boxWidth / 2 / visualWidth
          const halfY = Math.sin(angle) * boxWidth / 2 / visualHeight
          const from = placeOnRotatedPage(outputPage, segCentreX - halfX, segCentreY - halfY, 0, 0, 0)
          const to = placeOnRotatedPage(outputPage, segCentreX + halfX, segCentreY + halfY, 0, 0, 0)
          outputPage.drawLine({ start: { x: from.x, y: from.y }, end: { x: to.x, y: to.y }, thickness: mark.weight, color: ink, opacity: mark.opacity })
        }
      }
      const bytes = await pdfDocument.save({ useObjectStreams: true }).catch((cause: unknown) => { throw new Error(cause instanceof Error && /encode|WinAnsi/i.test(cause.message) ? 'Some text could not be encoded into this PDF. Remove that text addition and try again.' : cause instanceof Error ? cause.message : 'The PDF could not be exported.') })
      const exported = await PDFDocument.load(bytes)
      if (exported.getPageCount() !== pagesOut.length) throw new Error('The exported PDF did not preserve its original page count.')
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current)
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
      resultUrlRef.current = url
      processedMarksRef.current = state.marks
      setResult({ url, name: `${file.name.replace(/\.pdf$/i, '')}-edited.pdf`, size: bytes.byteLength })
      setResultDirty(false)
      if (!auto) { setPreviewChoice('result'); focusPanel('export') }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The PDF could not be exported. The original document is unchanged.')
    } finally { setBusy(false); setExporting(false) }
  }

  const downloadResult = () => {
    if (!result || resultDirty || exporting) return
    const anchor = document.createElement('a')
    anchor.href = result.url
    anchor.download = result.name
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
  }
  useEffect(() => {
    if (!resultDirty || busy || !file || !state.marks.length) return
    const timer = window.setTimeout(() => { void exportPdf(true) }, 700)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resultDirty, state.marks, busy, file])
  const editAgain = () => { setPreviewChoice('source'); focusPanel('edit') }
  const selectedCentreX = selectedMark ? selectedMark.x + selectedMark.w / 2 : null
  const selectedCentreY = selectedMark ? selectedMark.y + selectedMark.h / 2 : null
  const guides = selectedMark ? { x: Math.abs((selectedCentreX ?? 0) - 0.5) < 0.02, y: Math.abs((selectedCentreY ?? 0) - 0.5) < 0.02 } : undefined
  const canExport = Boolean(file) && hasMarkup && !busy
  const preview = showingResult && result && currentPage
    ? <><StudioFrame width={currentPage.width} height={currentPage.height}>
        <iframe className="pdf-studio-result-frame" src={`${result.url}#toolbar=0&navpanes=0`} title={`Preview of ${result.name}`} />
      </StudioFrame><p className="img-stage-caption">{result.name} · {pages.length} pages · {formatFileSize(result.size)} · edited result — download it in Step 3 or Edit again</p></>
    : currentPage
    ? <><StudioFrame width={currentPage.width} height={currentPage.height} guides={guides}>
        <div ref={pageRef} className="pdf-editor-page" onClick={addMark} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} style={{ position: 'absolute', inset: 0, cursor: tool === 'select' || tool === 'watermark' ? 'default' : 'crosshair' }}>
          <img src={viewerSrc || currentPage.src} alt={`PDF page ${page}`} draggable={false} />
          <div className="pdf-editor-mark-layer">{state.marks.filter(mark => mark.page === page).map(mark => <div key={mark.id} className={`pdf-editor-mark pdf-editor-mark-${mark.kind}${state.selected === mark.id ? ' is-selected' : ''}`} style={{ left: `${mark.x * 100}%`, top: `${mark.y * 100}%`, width: `${mark.w * 100}%`, height: `${mark.h * 100}%`, color: mark.color, backgroundColor: mark.kind === 'highlight' ? `${mark.color}52` : mark.kind === 'rectangle' && mark.fill ? mark.fillColor : (mark.kind === 'text' || mark.kind === 'signature') && mark.textBackground ? mark.fillColor : undefined, border: mark.kind === 'rectangle' ? `${Math.max(1, mark.weight)}px solid ${mark.color}` : undefined, borderTop: mark.kind === 'line' ? `${Math.max(1, mark.weight)}px solid ${mark.color}` : undefined, fontFamily: mark.fontFamily === 'TimesRoman' ? 'Georgia, "Times New Roman", serif' : mark.fontFamily === 'Courier' ? 'Courier New, monospace' : 'Arial, Helvetica, sans-serif', fontSize: `${mark.size / Math.max(1, currentPage.width) * 100}cqw`, transform: mark.rotation ? `rotate(${mark.rotation}deg)` : undefined, fontWeight: mark.bold ? 'bold' : undefined, fontStyle: mark.italic ? 'italic' : undefined, textDecoration: mark.underline ? 'underline' : undefined, opacity: mark.opacity }} onPointerDown={event => { if (tool !== 'eraser') startGesture(event, mark, 'move') }} onClick={event => { event.stopPropagation(); if (tool === 'eraser') update({ marks: state.marks.filter(item => item.id !== mark.id), selected: state.selected === mark.id ? null : state.selected }); else setState(current => ({ ...current, selected: mark.id })) }} onDoubleClick={event => { event.stopPropagation(); if (mark.kind === 'text' || mark.kind === 'signature') { const revised = window.prompt('Edit annotation text', mark.text); if (revised !== null) patchMark(mark.id, { text: revised }) } }} title="Select annotation; double-click text to edit">
            {mark.kind === 'text' || mark.kind === 'signature' ? <span className="pdf-editor-mark-content">{mark.text}</span> : mark.kind === 'image' && mark.src ? <img src={mark.src} alt="Inserted PDF image" draggable={false} /> : mark.kind === 'shape' && mark.shapeKind ? <ShapeGlyph kind={mark.shapeKind} fill={mark.fill ? mark.fillColor : 'none'} stroke={mark.color} strokeWidth={mark.weight * 2.2} stretch style={{ width: '100%', height: '100%' }} /> : null}
            {state.selected === mark.id && ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map(handle => <button key={handle} type="button" className={`pdf-editor-resize-handle is-${handle}`} aria-label={`Resize ${mark.kind} ${handle}`} onPointerDown={event => startGesture(event, mark, 'resize', handle)} onClick={event => event.stopPropagation()} />)}
            {state.selected === mark.id && <>
              <button type="button" className="pdf-editor-rotate-handle" style={{ left: 'calc(50% - 34px)' }} aria-label="Delete selected annotation" title="Delete" onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); removeSelected() }}><Trash2 /></button>
              <button type="button" className="pdf-editor-rotate-handle" aria-label="Drag to rotate" title="Drag to rotate" onPointerDown={event => startGesture(event, mark, 'rotate')} onClick={event => event.stopPropagation()}><RotateCw /></button>
              <button type="button" className="pdf-editor-rotate-handle" style={{ left: 'calc(50% + 34px)' }} aria-label="Copy selected annotation" title="Copy" onPointerDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); duplicateSelected() }}><Copy /></button>
            </>}
          </div>)}</div>
        </div>
      </StudioFrame><p className="img-stage-caption">{file?.name} · Page {page} of {pages.length}{state.marks.length ? ` · ${state.marks.length} addition${state.marks.length === 1 ? '' : 's'}` : ''} · click the page to place the chosen tool</p></>
    : <div className="img-frame-wrap"><div className="img-frame img-frame-empty" style={{ '--img-ar': 0.707, aspectRatio: '595 / 842' } as CSSProperties}><FileText size={30} /><strong>{busy ? 'Opening PDF locally…' : 'Choose a PDF to edit'}</strong><span>Add text, signatures, shapes, images and watermarks. The complete page appears here; files stay on this device.</span></div></div>
  const uploadPanel = <>
    <h3>Upload</h3>
    <BrandedFilePicker files={file ? [file] : []} onAdd={incoming => { if (incoming[0]) void loadFile(incoming[0]) }} onRemove={clear} accept="application/pdf,.pdf" label="Choose PDF File" helper="PDF · up to 50 MB · max 200 pages" maxBytes={MAX_FILE_SIZE} error={error && !file ? error : undefined} />
    {file && <dl className="img-stats"><div><dt>{file.name}</dt><dd>{pages.length} pages · {formatFileSize(file.size)}</dd></div></dl>}
    {pages.some(item => Math.abs(item.rotation % 360) > 0) && <p className="img-note">This PDF contains rotated pages — additions are placed on the page exactly as you see them.</p>}
    <p className="img-note">Your PDF and edits are processed locally in your browser and are not uploaded to Digitalivez servers.</p>
    <div className="img-action-row"><button type="button" className="img-primary" disabled={!file} onClick={() => focusPanel('edit')}>Start editing</button></div>
  </>
  const editPanel = <>
    <h3>Edit tools</h3>
    {error && <p className="file-error" role="alert">{error}</p>}
    <ChipGroup label="Tool" value={tool} onChange={value => setTool(value as EditorTool)} options={[{ value: 'select', label: 'Select' }, { value: 'text', label: 'Text' }, { value: 'signature', label: 'Signature' }, { value: 'highlight', label: 'Highlight' }, { value: 'rectangle', label: 'Rectangle' }, { value: 'line', label: 'Line' }, { value: 'shape', label: 'Shapes' }, { value: 'image', label: 'Image' }, { value: 'eraser', label: 'Eraser' }]} />
    <input ref={imageInputRef} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" aria-label="Upload an image for the PDF" onChange={event => { const chosen = event.currentTarget.files?.[0]; if (chosen) void loadImage(chosen); event.currentTarget.value = '' }} />
    {tool === 'image' && <div className="img-action-row"><button type="button" className="img-secondary" onClick={() => imageInputRef.current?.click()}><ImagePlus size={15} /> {imageSource ? 'Replace image' : 'Add image'}</button></div>}
    {(tool === 'shape' || selectedMark?.kind === 'shape') && <>
      <div className="img-field"><span>Shapes · tap to add to page centre</span>
        <div role="group" aria-label="Add a shape" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(52px, 1fr))', gap: 6 }}>
          {SHAPE_DEFS.map(def => <button key={def.kind} type="button" className={`img-chip${(selectedMark?.shapeKind ?? shapeKind) === def.kind ? ' is-active' : ''}`} aria-label={`Add ${def.label}`} title={`Add ${def.label}`} onClick={() => addShapeCentre(def.kind)} style={{ display: 'grid', justifyItems: 'center', gap: 2, padding: '7px 2px 5px' }}>
            <ShapeGlyph kind={def.kind} fill={shapeFill} stroke={shapeStroke} strokeWidth={5} style={{ width: 26, height: 26 }} /><small>{def.label.replace(' rectangle', '')}</small>
          </button>)}
        </div>
        <small>Or choose Shapes, then click anywhere on the page to place the selected shape there. Drag to move, 8 handles resize, round handle rotates, copy or delete on the preview.</small>
      </div>
      <div style={{ display: 'grid', gap: 12, marginBottom: 12 }}>
        <ShapeColorChips label="Shape fill" value={selectedMark?.kind === 'shape' ? (selectedMark.fill ? selectedMark.fillColor : 'none') : shapeFill} onChange={value => { setShapeFill(value); if (selectedMark?.kind === 'shape') applySelected({ fillColor: value === 'none' ? selectedMark.fillColor : value, fill: value !== 'none' }) }} />
        <ShapeColorChips label="Shape outline" value={selectedMark?.kind === 'shape' ? selectedMark.color : shapeStroke} onChange={value => { setShapeStroke(value); if (selectedMark?.kind === 'shape') applySelected({ color: value }) }} />
      </div>
    </>}
    {(editingKind === 'text' || editingKind === 'signature') && <label className="file-field"><span>Text</span><input value={selectedMark && (selectedMark.kind === 'text' || selectedMark.kind === 'signature') ? selectedMark.text : text} onChange={event => { setText(event.target.value); applySelected({ text: event.target.value }) }} placeholder={editingKind === 'signature' ? 'Your name' : 'Enter text'} aria-label="Text to add" /></label>}
    {(editingKind === 'text' || editingKind === 'signature') && <ChipGroup label={editingKind === 'signature' ? 'Signature font' : 'Font'} value={selectedMark?.fontFamily ?? (editingKind === 'signature' ? signatureFontFamily : fontFamily)} onChange={value => { const family = value as FontFamily; if (editingKind === 'signature') setSignatureFontFamily(family); else setFontFamily(family); applySelected({ fontFamily: family }) }} options={[{ value: 'Helvetica', label: 'Helvetica' }, { value: 'TimesRoman', label: 'Times' }, { value: 'Courier', label: 'Courier' }]} />}
    <label className="file-field"><span>Size · {selectedMark?.size ?? fontSize} pt</span><input type="range" min="8" max="72" value={selectedMark?.size ?? fontSize} onChange={event => { const size = Number(event.target.value); setFontSize(size); applySelected({ size }) }} aria-label="Text size" /></label>
    {selectedMark && <label className="file-field"><span>Opacity · {Math.round(selectedMark.opacity * 100)}%</span><input type="range" min="0.05" max="1" step="0.05" value={selectedMark.opacity} onChange={event => applySelected({ opacity: Number(event.target.value) })} aria-label="Selected element opacity" /></label>}
    {selectedMark && <label className="file-field"><span>Rotation · {Math.round(selectedMark.rotation)}°</span><input type="range" min="-180" max="180" value={Math.round(selectedMark.rotation)} onChange={event => applySelected({ rotation: Number(event.target.value) })} aria-label="Selected element rotation" /></label>}
    <div className="img-field"><span>Colour</span><div className="pdf-editor-swatches" role="group" aria-label="Colour">{colors.map((value, index) => <button key={value} type="button" className={`pdf-editor-swatch${(selectedMark?.color ?? color) === value ? ' is-active' : ''}`} aria-label={`Colour ${index + 1}`} aria-pressed={(selectedMark?.color ?? color) === value} onClick={() => { setColor(value); applySelected({ color: value }) }} style={{ backgroundColor: value }} />)}</div>
      <label className="file-field"><span>Custom colour</span><input type="color" value={(selectedMark?.color ?? color) === 'none' ? '#17202b' : (selectedMark?.color ?? color)} onChange={event => { setColor(event.target.value); applySelected({ color: event.target.value }) }} aria-label="Choose custom annotation colour" /></label></div>
    {(editingKind === 'rectangle' || editingKind === 'line' || editingKind === 'shape') && <>
      <label className="file-field"><span>Weight · {selectedMark?.weight ?? weight} pt</span><input type="range" min="1" max="12" value={selectedMark?.weight ?? weight} onChange={event => { const value = Number(event.target.value); setWeight(value); applySelected({ weight: value }) }} aria-label="Line weight" /></label>
      {editingKind === 'rectangle' && <><ChipGroup label="Fill" value={(selectedMark?.fill ?? fill) ? 'fill' : 'none'} onChange={value => { const next = value === 'fill'; setFill(next); applySelected({ fill: next }) }} options={[{ value: 'none', label: 'Transparent' }, { value: 'fill', label: 'Solid fill' }]} />
      <label className="file-field"><span>Fill colour</span><input type="color" value={(selectedMark?.fillColor ?? fillColor) === 'none' ? '#d8b66e' : (selectedMark?.fillColor ?? fillColor)} onChange={event => { setFillColor(event.target.value); applySelected({ fillColor: event.target.value }) }} aria-label="Choose shape fill colour" /></label></>}
    </>}
    {(editingKind === 'text' || editingKind === 'signature') && <>
      <ChipGroup label="Style" value={`${(selectedMark?.bold ?? bold) ? 'b' : ''}${(selectedMark?.italic ?? italic) ? 'i' : ''}${selectedMark?.underline ? 'u' : ''}` || 'plain'} onChange={value => { const nextBold = value.includes('b'); const nextItalic = value.includes('i'); setBold(nextBold); setItalic(nextItalic); applySelected({ bold: nextBold, italic: nextItalic, underline: value.includes('u') }) }} options={[{ value: 'plain', label: 'Plain' }, { value: 'b', label: 'Bold' }, { value: 'i', label: 'Italic' }, { value: 'bi', label: 'Bold italic' }, { value: 'u', label: 'Underline' }, { value: 'bu', label: 'Bold underline' }]} />
      <ChipGroup label="Text background" value={(selectedMark?.textBackground ?? textBackground) ? 'solid' : 'transparent'} onChange={value => { const next = value === 'solid'; setTextBackground(next); applySelected({ textBackground: next }) }} options={[{ value: 'transparent', label: 'Transparent' }, { value: 'solid', label: 'Solid colour' }]} />
      {(selectedMark?.textBackground ?? textBackground) && <label className="file-field"><span>Background colour</span><input type="color" value={(selectedMark?.fillColor ?? fillColor) === 'none' ? '#d8b66e' : (selectedMark?.fillColor ?? fillColor)} onChange={event => { setFillColor(event.target.value); applySelected({ fillColor: event.target.value }) }} aria-label="Choose text background colour" /></label>}
    </>}
    <div className="img-action-row">
      <button type="button" className="img-secondary" onClick={undo} disabled={!history.length}><Undo2 size={15} /> Undo</button>
      <button type="button" className="img-secondary" onClick={redo} disabled={!future.length}><Redo2 size={15} /> Redo</button>
      <button type="button" className="img-secondary" onClick={duplicateSelected} disabled={!state.selected}><Copy size={15} /> Copy</button>
      <button type="button" className="img-secondary" onClick={removeSelected} disabled={!state.selected}><Trash2 size={15} /> Delete</button>
      <button type="button" className="img-secondary" disabled={!selectedMark} onClick={() => selectedMark && patchMark(selectedMark.id, { x: (1 - selectedMark.w) / 2, y: (1 - selectedMark.h) / 2 })}>Centre</button>
      <button type="button" className="img-secondary" disabled={!state.selected} onClick={() => reorderSelected(1)}>Bring forward</button>
      <button type="button" className="img-secondary" disabled={!state.selected} onClick={() => reorderSelected(-1)}>Send backward</button>
    </div>
    <p className="img-note">Choose a tool, then click the page to place it. Drag any addition to move it, use its 8 handles to resize, the round handle to rotate, copy or delete. Click empty page area with Select to deselect. Double-click text to edit it. Centre guides appear while an addition is centred and never export.</p>
    {pages.length > 0 && <><h3>Pages</h3><nav className="pdf-editor-thumbnails" aria-label="PDF pages">{pages.map(item => <button type="button" key={item.page} className={page === item.page ? 'is-active' : ''} onClick={() => setPage(item.page)} aria-current={page === item.page ? 'page' : undefined}><img src={item.src} alt={`Page ${item.page} preview`} /><span>Page {item.page}</span></button>)}</nav></>}
  </>
  const watermarkPanel = <>
    <h3>Watermark</h3>
    {error && <p className="file-error" role="alert">{error}</p>}
    <ChipGroup label="Watermark type" value={watermarkType} onChange={value => { setWatermarkType(value as typeof watermarkType); setTool('watermark') }} options={[{ value: 'text', label: 'Text' }, { value: 'image', label: 'Image' }]} />
    {watermarkType === 'text'
      ? <label className="file-field"><span>Watermark text</span><input value={watermarkText} maxLength={40} onChange={event => setWatermarkText(event.target.value)} placeholder="CONFIDENTIAL" /></label>
      : <div className="img-action-row"><button type="button" className="img-secondary" onClick={() => { setTool('watermark'); imageInputRef.current?.click() }}><ImagePlus size={15} /> {imageSource ? 'Replace watermark image' : 'Upload watermark image'}</button></div>}
    <input ref={watermarkType === 'image' ? undefined : imageInputRef} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" aria-label="Upload a watermark image" onChange={event => { const chosen = event.currentTarget.files?.[0]; if (chosen) void loadImage(chosen); event.currentTarget.value = '' }} />
    <div className="img-action-row"><button type="button" className="img-primary" disabled={!file} onClick={() => { setTool('watermark'); addWatermarkCentre() }}><Stamp size={15} /> Add to page centre</button></div>
    <div className="img-chip-row" role="group" aria-label="Watermark presets">
      <button type="button" className="img-chip" disabled={!selectedMark?.watermark} onClick={() => selectedMark && patchMark(selectedMark.id, { x: (1 - selectedMark.w) / 2, y: (1 - selectedMark.h) / 2, rotation: 0 })}>Straight centre</button>
      <button type="button" className="img-chip" disabled={!selectedMark?.watermark} onClick={() => selectedMark && patchMark(selectedMark.id, { x: (1 - selectedMark.w) / 2, y: (1 - selectedMark.h) / 2, rotation: -35 })}>Diagonal</button>
    </div>
    {selectedMark?.watermark && <>
      <label className="file-field"><span>Opacity · {Math.round(selectedMark.opacity * 100)}%</span><input type="range" min="0.05" max="1" step="0.05" value={selectedMark.opacity} onChange={event => applySelected({ opacity: Number(event.target.value) })} aria-label="Watermark opacity" /></label>
      <label className="file-field"><span>Rotation · {Math.round(selectedMark.rotation)}°</span><input type="range" min="-180" max="180" value={Math.round(selectedMark.rotation)} onChange={event => applySelected({ rotation: Number(event.target.value) })} aria-label="Watermark rotation" /></label>
    </>}
    <p className="img-note">The watermark drops straight into the middle of the page, selected with its handles — drag it anywhere, resize with the 8 handles, rotate, copy or delete it on the preview. Add it again on other pages as needed. Handles and centre guides never appear in the download.</p>
  </>
  const exportPanel = <>
    <h3>Export</h3>
    {exporting && <div ref={progressRef} data-progress-anchor="true" className="processing-status" role="status" aria-live="polite"><div className="processing-label"><span>Preparing your edited PDF locally…</span></div><span className="processing-indeterminate" aria-hidden="true" /></div>}
    {error && <p className="file-error" role="alert">{error}</p>}
    <dl className="img-stats">
      <div><dt>Document</dt><dd>{file ? `${file.name} · ${pages.length} pages` : 'No PDF chosen'}</dd></div>
      <div><dt>Additions</dt><dd>{state.marks.length}</dd></div>
    </dl>
    <div className="img-action-row">
      {result
        ? <><button type="button" className="img-primary" onClick={downloadResult} disabled={resultDirty || exporting}><Download size={15} /> {resultDirty || exporting ? 'Updating download…' : 'Download edited PDF'}</button>
            <button type="button" className="img-secondary" onClick={editAgain}>Edit again</button></>
        : <button type="button" className="img-primary" onClick={() => void exportPdf()} disabled={!canExport}>{busy ? <LoaderCircle className="pdf-editor-spin" size={15} /> : <Download size={15} />} {busy ? 'Preparing…' : 'Create edited PDF'}</button>}
      <button type="button" className="img-secondary" onClick={clearCurrentPage} disabled={!state.marks.some(mark => mark.page === page)}><Trash2 size={15} /> Clear this page</button>
      {file && <button type="button" className="img-secondary" onClick={clear}><X size={15} /> Reset</button>}
    </div>
    {result && <dl className="img-stats"><div><dt>{result.name}</dt><dd>{pages.length} pages · {formatFileSize(result.size)}</dd></div></dl>}
    <p className="img-note">{result ? 'This is the processed result on the stage — additions are embedded, editing handles are not. Adding or changing text, shapes or a watermark updates the preview, full preview and download automatically — no need to create it again.' : hasMarkup ? 'Create the edited PDF to preview the processed result before downloading. Original content is preserved.' : 'Add text, a signature, shapes, an image or a watermark first — then create your edited PDF.'}</p>
  </>
  return <>
    <ImageStudioShell
      slug="pdf-editor"
      studioKind="pdf"
      title="Edit PDF Online"
      subtitle="Private, in-browser processing · files stay on this device"
      icon={<Pencil size={18} />}
      panels={[
        { id: 'upload', label: '1 Upload', icon: <Upload size={18} /> },
        { id: 'edit', label: '2 Edit', icon: <SlidersHorizontal size={18} /> },
        { id: 'export', label: '3 Download', icon: <Download size={18} /> },
        { id: 'watermark', label: 'Watermark', icon: <Stamp size={18} /> },
      ]}
      activePanel={studioPanel}
      onPanelChange={setStudioPanel}
      progressActive={exporting}
      progressPanelId="export"
      focusRequest={focusRequest}
      hideStepNav
      panelFooter={file ? <>
        {result
          ? <button type="button" className="img-primary" onClick={downloadResult}><Download size={16} /> Step 3 · Download edited PDF</button>
          : <button type="button" className="img-primary" onClick={() => void exportPdf()} disabled={!canExport}>{busy ? 'Preparing…' : 'Step 3 · Create edited PDF'}</button>}
        <small>{result ? 'Result ready — check it on the stage, then download.' : canExport ? 'Creates the edited PDF and previews the result before download.' : 'Add text, a shape, signature, image or watermark in Step 2 first.'}</small>
      </> : undefined}
      headerAction={<><button type="button" className="img-undo-btn" aria-label="Undo" title="Undo" disabled={!history.length} onClick={undo}><Undo2 size={16} /></button><button type="button" className="img-undo-btn" aria-label="Redo" title="Redo" disabled={!future.length} onClick={redo}><Redo2 size={16} /></button><button type="button" className="img-gold-primary" onClick={() => focusPanel(file ? 'export' : 'upload')}><Download size={15} /> {file ? 'Download' : 'Upload PDF'}</button></>}
      stageLabel={showingResult ? 'Result preview' : 'Live preview'}
      stageActions={<>
        {result && (showingResult
          ? <button type="button" className="img-chip" onClick={editAgain}>Edit again</button>
          : <button type="button" className="img-chip" onClick={() => setPreviewChoice('result')}>View result</button>)}
        {pages.length > 1 && !showingResult && <div className="img-chip-row" role="group" aria-label="Preview page">
          <button type="button" className="img-chip" disabled={page <= 1} onClick={() => setPage(value => Math.max(1, value - 1))} aria-label="Previous page">‹</button>
          <span className="pdf-stage-page-label">Page {page}/{pages.length}</span>
          <button type="button" className="img-chip" disabled={page >= pages.length} onClick={() => setPage(value => Math.min(pages.length, value + 1))} aria-label="Next page">›</button>
        </div>}
        {currentPage && <FullPreviewButton onClick={() => setFullPreviewOpen(true)} />}
      </>}
      preview={preview}
      stageUpload={{ accept: 'application/pdf,.pdf', label: 'Choose PDF File', empty: !file, onFiles: incoming => { if (incoming[0]) void loadFile(incoming[0]) } }}
    >
      <input ref={imageInputRef} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" aria-label="Upload an image for the PDF" onChange={event => { const chosen = event.currentTarget.files?.[0]; if (chosen) void loadImage(chosen); event.currentTarget.value = '' }} />
      {studioPanel === 'upload' ? uploadPanel : studioPanel === 'edit' ? editPanel : studioPanel === 'watermark' ? watermarkPanel : exportPanel}
    </ImageStudioShell>
    {fullPreviewOpen && currentPage && <ImageFullPreview title="Edit PDF Online — full preview" caption={showingResult && result ? `Processed result ${result.name}, complete and unstretched.` : `Page ${page} with watermark and additions, complete and unstretched. Editing handles are not shown here or in downloads.`} onClose={() => setFullPreviewOpen(false)}>
      {showingResult && result
        ? <iframe className="pdf-full-frame" src={`${result.url}#toolbar=0&navpanes=0`} title="Edited PDF full preview" />
        : <FullPreviewFrame width={currentPage.width} height={currentPage.height} className="img-full-frame-pdf">
        <img src={viewerSrc || currentPage.src} alt={`PDF page ${page} full preview`} />
        <div className="pdf-editor-mark-layer">{state.marks.filter(mark => mark.page === page).map(mark => <div key={mark.id} className={`pdf-editor-mark pdf-editor-mark-${mark.kind}`} style={{ left: `${mark.x * 100}%`, top: `${mark.y * 100}%`, width: `${mark.w * 100}%`, height: `${mark.h * 100}%`, color: mark.color, backgroundColor: mark.kind === 'highlight' ? `${mark.color}52` : mark.kind === 'rectangle' && mark.fill ? mark.fillColor : (mark.kind === 'text' || mark.kind === 'signature') && mark.textBackground ? mark.fillColor : undefined, border: mark.kind === 'rectangle' ? `${Math.max(1, mark.weight)}px solid ${mark.color}` : undefined, borderTop: mark.kind === 'line' ? `${Math.max(1, mark.weight)}px solid ${mark.color}` : undefined, fontFamily: mark.fontFamily === 'TimesRoman' ? 'Georgia, "Times New Roman", serif' : mark.fontFamily === 'Courier' ? 'Courier New, monospace' : 'Arial, Helvetica, sans-serif', fontSize: `${mark.size / Math.max(1, currentPage.width) * 100}cqw`, transform: mark.rotation ? `rotate(${mark.rotation}deg)` : undefined, fontWeight: mark.bold ? 'bold' : undefined, fontStyle: mark.italic ? 'italic' : undefined, textDecoration: mark.underline ? 'underline' : undefined, opacity: mark.opacity, pointerEvents: 'none' }}>
          {mark.kind === 'text' || mark.kind === 'signature' ? <span className="pdf-editor-mark-content">{mark.text}</span> : mark.kind === 'image' && mark.src ? <img src={mark.src} alt="" draggable={false} /> : mark.kind === 'shape' && mark.shapeKind ? <ShapeGlyph kind={mark.shapeKind} fill={mark.fill ? mark.fillColor : 'none'} stroke={mark.color} strokeWidth={mark.weight * 2.2} stretch style={{ width: '100%', height: '100%' }} /> : null}
        </div>)}</div>
      </FullPreviewFrame>}
    </ImageFullPreview>}
  </>
}
