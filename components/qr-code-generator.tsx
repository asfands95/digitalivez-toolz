'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import jsQR from 'jsqr'
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Copy, Download, Expand, Maximize2, Minimize2, Minus, Plus, Globe, ImagePlus, LoaderCircle, Mail, MapPin, MessageCircle, Palette, Phone, QrCode, RotateCcw, Share2, ShieldCheck, Type, Undo2, Redo2, UserRound, Wifi, X } from 'lucide-react'
import type QRCodeStyling from 'qr-code-styling'
import type { Gradient, Options } from 'qr-code-styling'
import { DocShapeControls, DocShapeLayer, docShapesSvgMarkup, drawDocShapesCanvas, sanitizeDocShapes, type DocShape } from './document-shapes'
import { TextPackControls, TextPackOverlay, type TextAnnotation } from '@/components/text-pack'
import { drawTextsCanvas } from '@/lib/text-annotations'
import { useMobileAppShell } from './mobile-app-shell'

type ContentKind = 'website' | 'text' | 'email' | 'phone' | 'sms' | 'wifi' | 'contact' | 'whatsapp' | 'location' | 'social'
type Fields = Record<string, string>
type Palette = { foreground: string; background: string; corner: string; dots: string; gradient: boolean; pattern: string; corners: string }

const contentKinds: { value: ContentKind; label: string }[] = [
  { value: 'website', label: 'Website URL' }, { value: 'text', label: 'Plain text' }, { value: 'email', label: 'Email' },
  { value: 'phone', label: 'Phone number' }, { value: 'sms', label: 'SMS' }, { value: 'wifi', label: 'Wi-Fi' },
  { value: 'contact', label: 'Contact card' }, { value: 'whatsapp', label: 'WhatsApp' }, { value: 'location', label: 'Location' }, { value: 'social', label: 'Social profile' },
]
const presets: Record<string, Palette> = {
  'Digitalivez Navy': { foreground: '#17354b', background: '#ffffff', corner: '#087e64', dots: '#17354b', gradient: false, pattern: 'square', corners: 'square' },
  'Minimal Black': { foreground: '#151515', background: '#ffffff', corner: '#151515', dots: '#151515', gradient: false, pattern: 'square', corners: 'square' },
  'Modern Blue': { foreground: '#1452a4', background: '#ffffff', corner: '#0a367a', dots: '#1452a4', gradient: false, pattern: 'rounded', corners: 'extra-rounded' },
  'Luxury Gold': { foreground: '#8a641c', background: '#fffaf0', corner: '#66470d', dots: '#8a641c', gradient: false, pattern: 'classy', corners: 'square' },
  'Soft Gradient': { foreground: '#087e64', background: '#ffffff', corner: '#17354b', dots: '#087e64', gradient: true, pattern: 'rounded', corners: 'extra-rounded' },
  'Monochrome': { foreground: '#30343b', background: '#f3f5f7', corner: '#30343b', dots: '#30343b', gradient: false, pattern: 'classy-rounded', corners: 'square' },
}

const STORAGE_KEY = 'digitalivez-qr-draft-v1'
const errorLevels = [
  { value: 'L', label: 'L — low (7% recovery, simplest code)' },
  { value: 'M', label: 'M — medium (15% recovery)' },
  { value: 'Q', label: 'Q — quartile (25% recovery)' },
  { value: 'H', label: 'H — high (30% recovery, best with a logo)' },
] as const
type ErrorLevel = typeof errorLevels[number]['value']

// Undo/redo snapshot: every user-editable QR setting (owner 2026-12-26).
// History is memory-only and is never persisted to storage.
type QrSnapshot = {
  kind: ContentKind; fields: Fields; palette: Palette; template: string
  margin: number; logo: string; logoSize: number; frameLabel: string
  frameColor: string; shapes: DocShape[]; errorCorrection: ErrorLevel
  format: 'png' | 'jpeg' | 'svg' | 'pdf'; size: number
}
const sameSnapshot = (a: QrSnapshot, b: QrSnapshot) =>
  a.logo === b.logo && JSON.stringify({ ...a, logo: '' }) === JSON.stringify({ ...b, logo: '' })

const safeUrl = (value: string) => {
  try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : '' } catch { return '' }
}
const cleanLine = (value: string) => value.replace(/[\r\n]/g, ' ').trim()
const escapeVCard = (value: string) => cleanLine(value).replace(/\\/g, '\\\\').replace(/,/g, '\\,').replace(/;/g, '\\;')
const escapeXml = (value: string) => value.replace(/[<>&'"]/g, char => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[char]!)

function makePayload(kind: ContentKind, fields: Fields) {
  const required = (key: string) => (fields[key] || '').trim()
  const phone = (value: string) => value.replace(/[\s().-]/g, '')
  const validPhone = (value: string) => /^\+?[1-9]\d{4,14}$/.test(phone(value))
  switch (kind) {
    case 'website': case 'social': {
      const url = safeUrl(required('url'))
      return url ? { value: url } : { value: '', error: 'Enter a complete HTTP or HTTPS URL.' }
    }
    case 'text': return required('text') ? { value: required('text') } : { value: '', error: 'Enter the text to encode.' }
    case 'email': {
      const address = required('email')
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address)) return { value: '', error: 'Enter a valid email address.' }
      const query = new URLSearchParams()
      if (required('subject')) query.set('subject', cleanLine(fields.subject))
      if (required('body')) query.set('body', cleanLine(fields.body))
      return { value: `mailto:${address}${query.size ? `?${query.toString()}` : ''}` }
    }
    case 'phone': return validPhone(required('phone')) ? { value: `tel:${phone(required('phone'))}` } : { value: '', error: 'Enter a phone number with country code, for example +14155550123.' }
    case 'sms': return validPhone(required('phone')) ? { value: `SMSTO:${phone(required('phone'))}:${cleanLine(fields.message || '')}` } : { value: '', error: 'Enter a valid phone number with country code.' }
    case 'whatsapp': return validPhone(required('phone')) ? { value: `https://wa.me/${phone(required('phone')).replace(/^\+/, '')}${required('message') ? `?text=${encodeURIComponent(cleanLine(fields.message))}` : ''}` } : { value: '', error: 'Enter a valid phone number including its country code.' }
    case 'wifi': {
      const ssid = required('ssid')
      if (!ssid) return { value: '', error: 'Enter the Wi-Fi network name (SSID).' }
      const escapeWifi = (value: string) => value.replace(/[\\;,:\"]/g, char => `\\${char}`)
      const security = fields.security || 'WPA'
      if (security !== 'nopass' && !required('password')) return { value: '', error: 'Enter the Wi-Fi password, or choose No password for an open network.' }
      return { value: `WIFI:T:${security};S:${escapeWifi(ssid)};${security === 'nopass' ? '' : `P:${escapeWifi(fields.password || '')};`}H:${fields.hidden === 'true' ? 'true' : 'false'};;` }
    }
    case 'contact': {
      const name = required('name')
      if (!name) return { value: '', error: 'Enter a contact name.' }
      const lines = ['BEGIN:VCARD', 'VERSION:3.0', `FN:${escapeVCard(name)}`]
      if (required('phone')) { if (!validPhone(required('phone'))) return { value: '', error: 'Enter a valid contact phone number with country code.' }; lines.push(`TEL;TYPE=CELL:${escapeVCard(phone(required('phone')))}`) }
      if (required('email')) { if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(required('email'))) return { value: '', error: 'Enter a valid contact email address.' }; lines.push(`EMAIL:${escapeVCard(required('email'))}`) }
      if (required('organization')) lines.push(`ORG:${escapeVCard(fields.organization)}`)
      if (required('url')) { const url = safeUrl(required('url')); if (!url) return { value: '', error: 'Enter a valid HTTP or HTTPS website.' }; lines.push(`URL:${url}`) }
      lines.push('END:VCARD')
      return { value: lines.join('\r\n') }
    }
    case 'location': {
      const latitude = Number(required('latitude')); const longitude = Number(required('longitude'))
      if (!required('latitude') || !required('longitude') || !Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return { value: '', error: 'Enter a latitude from −90 to 90 and longitude from −180 to 180.' }
      return { value: `https://maps.google.com/?q=${latitude},${longitude}` }
    }
  }
}

function inputField(label: string, key: string, fields: Fields, setFields: (value: Fields) => void, type = 'text', placeholder = '') {
  return <label className="qr-field" key={key}>{label}<input type={type} value={fields[key] || ''} placeholder={placeholder} onChange={event => setFields({ ...fields, [key]: event.target.value })}/></label>
}

export function QrCodeGenerator() {
  const mountRef = useRef<HTMLDivElement>(null)
  const qrRef = useRef<QRCodeStyling | null>(null)
  const [kind, setKind] = useState<ContentKind>('website')
  const [fields, setFields] = useState<Fields>({ url: 'https://digitalivez.com' })
  const [palette, setPalette] = useState<Palette>(presets['Minimal Black'])
  const [template, setTemplate] = useState('Minimal Black')
  const [margin, setMargin] = useState(48)
  const [logo, setLogo] = useState('')
  const [logoSize, setLogoSize] = useState(18)
  const [frameLabel, setFrameLabel] = useState('Scan me')
  const [frameColor, setFrameColor] = useState('#087e64')
  const [shapes, setShapes] = useState<DocShape[]>([])
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null)
  const [texts, setTexts] = useState<TextAnnotation[]>([])
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null)
  const [errorCorrection, setErrorCorrection] = useState<ErrorLevel>('H')
  const [restored, setRestored] = useState(false)
  const [format, setFormat] = useState<'png' | 'jpeg' | 'svg' | 'pdf'>('png')
  const [tab, setTab] = useState<'content' | 'design' | 'logo' | 'download'>('content')
  const [appOpen, setAppOpen] = useState(false)
  // Owner 2026-12-25: app view is the default on mobile only; Close app returns to the page/SEO content. Desktop unchanged.
  // Owner 2026-12-26: mobile App view starts with the control window CLOSED
  // (preview + bottom rail only); tapping a rail option opens it. Desktop unchanged (panel open).
  useEffect(() => { if (window.matchMedia('(max-width: 900px)').matches) { setAppOpen(true); setPanelOpen(false); } }, [])
  const [previewCollapsed, setPreviewCollapsed] = useState(false)
  const [panelOpen, setPanelOpen] = useState(true)
  const [panelExpanded, setPanelExpanded] = useState(false)
  const [fullPreviewOpen, setFullPreviewOpen] = useState(false)
  // Full Preview parity with letterhead/stamp/cards (owner 2026-12-26):
  // same background selector + zoom toolbar, opens on Neutral contrast.
  const [previewBackground, setPreviewBackground] = useState<'checkerboard' | 'white' | 'contrast'>('contrast')
  const [previewZoom, setPreviewZoom] = useState(100)
  const openFullPreview = () => { setPreviewBackground('contrast'); setPreviewZoom(100); setFullPreviewOpen(true) }
  const inputSectionRef = useRef<HTMLDivElement>(null)
  const kindGridRef = useRef<HTMLDivElement>(null)
  const [inputFlash, setInputFlash] = useState(false)
  useMobileAppShell(appOpen, tab, '.qr-controls')
  const [size, setSize] = useState(1024)
  const [copied, setCopied] = useState(false)
  const [qrReady, setQrReady] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [scanMessage, setScanMessage] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  const fullPreviewCodeRef = useRef<HTMLDivElement>(null)
  const [past, setPast] = useState<QrSnapshot[]>([])
  const [historyPending, setHistoryPending] = useState(false)
  const [future, setFuture] = useState<QrSnapshot[]>([])
  const historyBaseRef = useRef<QrSnapshot | null>(null)
  const pendingSnapshotRef = useRef<QrSnapshot | null>(null)
  const historyTimerRef = useRef<number | null>(null)
  const restoringHistoryRef = useRef(false)

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY)
      if (saved) {
        const parsed = JSON.parse(saved) as Record<string, unknown>
        const hex = (value: unknown, fallback: string) => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : fallback
        const num = (value: unknown, min: number, max: number, fallback: number) => {
          const number = Number(value)
          return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback
        }
        if (contentKinds.some(item => item.value === parsed.kind)) setKind(parsed.kind as ContentKind)
        if (parsed.fields && typeof parsed.fields === 'object') {
          const fields: Fields = {}
          for (const [key, value] of Object.entries(parsed.fields as Record<string, unknown>)) {
            if (key !== 'password' && typeof value === 'string') fields[key] = value.slice(0, 2000)
          }
          if (Object.keys(fields).length) setFields(fields)
        }
        if (parsed.palette && typeof parsed.palette === 'object') {
          const raw = parsed.palette as Partial<Palette>
          const base = presets['Minimal Black']
          setPalette({
            foreground: hex(raw.foreground, base.foreground),
            background: ['#ffffff', '#f3f5f7', '#fffaf0', 'transparent'].includes(String(raw.background)) ? String(raw.background) : base.background,
            corner: hex(raw.corner, base.corner),
            dots: hex(raw.dots, base.dots),
            gradient: raw.gradient === true,
            pattern: ['square', 'rounded', 'dots', 'classy', 'classy-rounded', 'extra-rounded'].includes(String(raw.pattern)) ? String(raw.pattern) : base.pattern,
            corners: ['square', 'dot', 'extra-rounded', 'classy-rounded'].includes(String(raw.corners)) ? String(raw.corners) : base.corners,
          })
        }
        if (typeof parsed.template === 'string' && (parsed.template in presets || parsed.template === 'Custom')) setTemplate(parsed.template)
        setMargin(num(parsed.margin, 24, 80, 48))
        setLogoSize(num(parsed.logoSize, 8, 22, 18))
        if (typeof parsed.frameLabel === 'string') setFrameLabel(parsed.frameLabel.slice(0, 40))
        setFrameColor(hex(parsed.frameColor, '#087e64'))
        // Watermark removed from the QR tool (owner 2026-12-26): that key in an old draft is ignored.
        setShapes(sanitizeDocShapes(parsed.shapes).map(shape => ({ ...shape, y: 50 })))
        if (Array.isArray(parsed.texts)) setTexts(parsed.texts.filter((item: TextAnnotation) => item && typeof item.text === 'string').slice(0, 24).map((item: TextAnnotation) => ({ ...item, y: 50 })))
        if (errorLevels.some(item => item.value === parsed.errorCorrection)) setErrorCorrection(parsed.errorCorrection as ErrorLevel)
        if (['png', 'jpeg', 'svg', 'pdf'].includes(String(parsed.format))) setFormat(parsed.format as typeof format)
        if ([512, 720, 1024, 2048].includes(Number(parsed.size))) setSize(Number(parsed.size))
      }
    } catch { /* a damaged draft must never block the tool */ }
    setRestored(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!restored) return
    const timer = window.setTimeout(() => {
      const safeFields = { ...fields }
      delete safeFields.password
      const draft = { kind, fields: safeFields, palette, template, margin, logoSize, frameLabel, frameColor, shapes, texts, errorCorrection, format, size }
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(draft))
      } catch { /* storage unavailable */ }
    }, 350)
    return () => window.clearTimeout(timer)
  }, [restored, kind, fields, palette, template, margin, logoSize, frameLabel, frameColor, shapes, texts, errorCorrection, format, size])

  const payload = useMemo(() => makePayload(kind, fields), [kind, fields])

  // Undo/redo: snapshot every editable setting, coalescing bursts of
  // changes (typing, slider drags) into one step after ~600ms idle.
  const makeSnapshot = (): QrSnapshot => ({
    kind, fields: { ...fields }, palette: { ...palette }, template, margin,
    logo, logoSize, frameLabel, frameColor,
    shapes: shapes.map(shape => ({ ...shape })), errorCorrection, format, size,
  })
  const applySnapshot = (snapshot: QrSnapshot) => {
    restoringHistoryRef.current = true
    historyBaseRef.current = snapshot
    pendingSnapshotRef.current = null
    setHistoryPending(false)
    if (historyTimerRef.current !== null) { window.clearTimeout(historyTimerRef.current); historyTimerRef.current = null }
    setKind(snapshot.kind); setFields({ ...snapshot.fields }); setPalette({ ...snapshot.palette })
    setTemplate(snapshot.template); setMargin(snapshot.margin); setLogo(snapshot.logo)
    setLogoSize(snapshot.logoSize); setFrameLabel(snapshot.frameLabel); setFrameColor(snapshot.frameColor)
    setShapes(snapshot.shapes.map(shape => ({ ...shape }))); setSelectedShapeId(null)
    setErrorCorrection(snapshot.errorCorrection); setFormat(snapshot.format); setSize(snapshot.size)
  }
  const undo = () => {
    const pending = pendingSnapshotRef.current
    const base = historyBaseRef.current
    if (pending && base && !sameSnapshot(pending, base)) {
      // Undo during an uncommitted burst returns to where the burst began.
      setFuture(current => [pending, ...current].slice(0, 50))
      applySnapshot(base)
      return
    }
    if (!past.length) return
    const target = past[past.length - 1]
    const current = base ?? makeSnapshot()
    setPast(past.slice(0, -1))
    setFuture(currentFuture => [current, ...currentFuture].slice(0, 50))
    applySnapshot(target)
  }
  const redo = () => {
    if (!future.length || pendingSnapshotRef.current) return
    const target = future[0]
    const current = historyBaseRef.current ?? makeSnapshot()
    setFuture(future.slice(1))
    setPast(currentPast => [...currentPast.slice(-49), current])
    applySnapshot(target)
  }
  useEffect(() => {
    if (!restored) return
    const snapshot = makeSnapshot()
    if (restoringHistoryRef.current) {
      // A restore must never record itself as a new history step.
      restoringHistoryRef.current = false
      historyBaseRef.current = snapshot
      pendingSnapshotRef.current = null
      setHistoryPending(false)
      return
    }
    if (!historyBaseRef.current) { historyBaseRef.current = snapshot; return }
    if (sameSnapshot(snapshot, historyBaseRef.current)) { pendingSnapshotRef.current = null; setHistoryPending(false); return }
    pendingSnapshotRef.current = snapshot
    setHistoryPending(true)
    const timer = window.setTimeout(() => {
      historyTimerRef.current = null
      const next = pendingSnapshotRef.current
      const base = historyBaseRef.current
      pendingSnapshotRef.current = null
      setHistoryPending(false)
      if (!next || !base || sameSnapshot(next, base)) return
      setPast(current => [...current.slice(-49), base])
      setFuture([])
      historyBaseRef.current = next
    }, 600)
    historyTimerRef.current = timer
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restored, kind, fields, palette, template, margin, logo, logoSize, frameLabel, frameColor, shapes, texts, errorCorrection, format, size])

  // Full Preview: clean overlay; Escape closes, page scroll locks behind it.
  useEffect(() => {
    if (!fullPreviewOpen) return
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setFullPreviewOpen(false) }
    document.addEventListener('keydown', onKeyDown)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKeyDown); document.body.style.overflow = previousOverflow }
  }, [fullPreviewOpen])
  useEffect(() => {
    // Copy the live QR svg markup rather than re-rendering the QR library.
    if (fullPreviewOpen && fullPreviewCodeRef.current && mountRef.current) {
      fullPreviewCodeRef.current.innerHTML = mountRef.current.innerHTML
    }
  }, [fullPreviewOpen, qrReady, payload.value])

  const options = useMemo<Partial<Options>>(() => {
    const foreground = palette.gradient ? undefined : palette.foreground
    const gradient: Gradient | undefined = palette.gradient ? { type: 'linear', rotation: 45, colorStops: [{ offset: 0, color: palette.foreground }, { offset: 1, color: palette.corner }] } : undefined
    const background = palette.background === 'transparent' ? 'rgba(255,255,255,0)' : palette.background
    return {
      type: 'svg', width: size, height: size, data: payload.value || ' ', margin: Math.round(margin * size / 720),
      qrOptions: { errorCorrectionLevel: errorCorrection },
      image: logo || undefined,
      imageOptions: { imageSize: logo ? Math.min(22, logoSize) / 100 : 0, hideBackgroundDots: true, margin: 6, crossOrigin: 'anonymous' },
      dotsOptions: { type: palette.pattern as Options['dotsOptions'] extends { type?: infer T } ? T : never, color: foreground, gradient },
      cornersSquareOptions: { type: palette.corners as Options['cornersSquareOptions'] extends { type?: infer T } ? T : never, color: palette.corner },
      cornersDotOptions: { type: 'dot', color: palette.corner },
      backgroundOptions: { color: background, round: 0 },
    }
  }, [payload.value, palette, margin, logo, logoSize, size, errorCorrection])
  useEffect(() => {
    let active = true
    setQrReady(false)
    void import('qr-code-styling').then(({ default: QRCode }) => {
      if (!active || !mountRef.current) return
      mountRef.current.replaceChildren()
      const instance = new QRCode(options)
      instance.append(mountRef.current)
      qrRef.current = instance
      setError('')
      setQrReady(true)
    }).catch(() => { if (active) setError('The QR renderer could not be loaded. Refresh the page and try again.') })
    return () => { active = false; qrRef.current = null }
  }, [options])

  useEffect(() => {
    let cancelled = false
    setScanMessage('Checking scan reliability…')
    const verify = async () => {
      if (!payload.value) { setScanMessage('Complete the required fields to generate a QR code.'); return }
      if (!qrReady) { setScanMessage('Preparing the local QR preview…'); return }
      try {
        await new Promise(resolve => setTimeout(resolve, 300))
        const instance = qrRef.current
        if (!instance) throw new Error('QR renderer is still loading')
        await instance._svgDrawingPromise
        const blob = await instance.getRawData('png')
        if (!(blob instanceof Blob)) throw new Error('QR output unavailable')
        const bitmap = await createImageBitmap(blob)
        const canvas = document.createElement('canvas')
        canvas.width = bitmap.width
        canvas.height = bitmap.height
        const context = canvas.getContext('2d', { willReadFrequently: true })
        if (!context) throw new Error('Local QR scan is unavailable')
        context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(bitmap, 0, 0)
        const decoded = jsQR(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: 'attemptBoth' })
        bitmap.close()
        canvas.width = 0
        canvas.height = 0
        if (!cancelled) setScanMessage(decoded?.data === payload.value ? 'Local scan check passed: the QR resolves to the exact entered content.' : 'The current design did not pass the local scan check. Switch to the Minimal Black preset, reduce the logo, or remove it.')
      } catch { if (!cancelled) setScanMessage('The QR is generated, but this browser could not complete the local scan check. Use a simple, high-contrast design for best results.') }
    }
    void verify()
    return () => { cancelled = true }
  }, [payload.value, options, qrReady])

  const chooseTemplate = (name: string) => { setTemplate(name); setPalette(presets[name]) }
  const updatePalette = (patch: Partial<Palette>) => { setPalette(current => ({ ...current, ...patch })); setTemplate('Custom') }
  const reset = () => { setKind('website'); setFields({ url: 'https://digitalivez.com' }); setPalette(presets['Minimal Black']); setTemplate('Minimal Black'); setMargin(48); setLogo(''); setLogoSize(18); setFrameLabel('Scan me'); setFrameColor('#087e64'); setShapes([]); setSelectedShapeId(null); setErrorCorrection('H'); setFormat('png'); setSize(1024); setTab('content'); setPanelOpen(true); setPanelExpanded(false); setError(''); setScanMessage(''); try { window.localStorage.removeItem(STORAGE_KEY) } catch { /* ignore */ } }
  const loadLogo = (file: File) => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) { setError('Choose a PNG, JPG, or WebP image up to 2 MB for the center logo.'); return }
    const reader = new FileReader()
    reader.onload = () => { if (typeof reader.result === 'string') setLogo(reader.result) }
    reader.onerror = () => setError('The logo image could not be read.')
    reader.readAsDataURL(file)
  }

  const download = async () => {
    if (!payload.value || !qrRef.current) return
    setBusy(true); setError('')
    try {
      await qrRef.current._svgDrawingPromise
      const result = await qrRef.current.getRawData(format === 'pdf' ? 'png' : format)
      if (!(result instanceof Blob)) throw new Error('The selected export format is unavailable in this browser.')
      let blob: Blob
      if (format === 'svg') {
        const source = await result.text()
        const parsed = new DOMParser().parseFromString(source, 'image/svg+xml')
        if (parsed.querySelector('parsererror')) throw new Error('The QR vector could not be generated.')
        const inner = parsed.documentElement.innerHTML
        const frameH = Math.round(size / 6); const stripH = shapes.length || texts.length ? Math.round(size / 8) : 0
        const topH = frameLabel.trim() ? frameH : 0
        const framed = `${topH || stripH ? `<rect width="${size}" height="${topH + size + stripH}" rx="40" fill="${palette.background === 'transparent' ? '#fff' : palette.background}"/>` : ''}${frameLabel.trim() ? `<text x="${size / 2}" y="${Math.round(frameH * 0.7)}" text-anchor="middle" font-family="Arial,sans-serif" font-size="${Math.round(size / 18)}" font-weight="700" fill="${frameColor}">${escapeXml(frameLabel.trim())}</text>` : ''}<svg x="0" y="${topH}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">${inner}</svg>${stripH ? `<clipPath id="qr-strip-clip"><rect x="0" y="${topH + size}" width="${size}" height="${stripH}"/></clipPath><g clip-path="url(#qr-strip-clip)">${docShapesSvgMarkup(size, stripH, shapes, { offsetY: topH + size, baseRatio: 0.09 })}${texts.map(item => `<text x="${item.x / 100 * size}" y="${topH + size + stripH / 2}" text-anchor="${item.align === 'left' ? 'start' : item.align === 'right' ? 'end' : 'middle'}" dominant-baseline="middle" font-family="${escapeXml(item.fontFamily)}" font-size="${item.size / 100 * size}" font-weight="${item.bold ? 800 : 400}" font-style="${item.italic ? 'italic' : 'normal'}" text-decoration="${item.underline ? 'underline' : 'none'}" fill="${item.color}" opacity="${item.opacity / 100}" transform="rotate(${item.rotation} ${item.x / 100 * size} ${topH + size + stripH / 2})">${escapeXml(item.text)}</text>`).join('')}</g>` : ''}`
        blob = new Blob([`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${topH + size + stripH}" viewBox="0 0 ${size} ${topH + size + stripH}">${framed}</svg>`], { type: 'image/svg+xml;charset=utf-8' })
      } else {
        const bitmap = await createImageBitmap(result)
        const hasFrame = Boolean(frameLabel.trim())
        const qrSize = bitmap.width
        const framePadding = Math.round(qrSize / 6)
        const stripH = shapes.length || texts.length ? Math.round(qrSize / 8) : 0
        const height = (hasFrame ? qrSize + framePadding : qrSize) + stripH
        const canvas = document.createElement('canvas'); canvas.width = qrSize; canvas.height = height
        const context = canvas.getContext('2d')
        if (!context) { bitmap.close(); throw new Error('Your browser could not prepare the QR download.') }
        if (format === 'jpeg' || palette.background !== 'transparent') { context.fillStyle = palette.background === 'transparent' ? '#ffffff' : palette.background; context.fillRect(0, 0, canvas.width, canvas.height) }
        if (hasFrame) { context.fillStyle = frameColor; context.font = `700 ${Math.round(qrSize / 18)}px Arial, sans-serif`; context.textAlign = 'center'; context.fillText(frameLabel.trim(), qrSize / 2, Math.round(qrSize / 8), qrSize * 0.88) }
        context.drawImage(bitmap, 0, hasFrame ? framePadding : 0, qrSize, qrSize); bitmap.close()
        if (stripH) { drawDocShapesCanvas(context, qrSize, stripH, shapes, { offsetY: (hasFrame ? framePadding : 0) + qrSize, baseRatio: 0.09, clip: true }); context.save(); context.translate(0, (hasFrame ? framePadding : 0) + qrSize); context.beginPath(); context.rect(0, 0, qrSize, stripH); context.clip(); drawTextsCanvas(context, texts, qrSize, stripH); context.restore() }
        blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('The QR image could not be encoded.')), format === 'jpeg' ? 'image/jpeg' : 'image/png', 0.96))
        if (format === 'pdf') {
          const { PDFDocument } = await import('pdf-lib')
          const pdf = await PDFDocument.create()
          // 300 DPI print size, matching the PNG pixels.
          const page = pdf.addPage([canvas.width * 72 / 300, canvas.height * 72 / 300])
          const embedded = await pdf.embedPng(await blob.arrayBuffer())
          page.drawImage(embedded, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() })
          blob = new Blob([await pdf.save()], { type: 'application/pdf' })
        }
        canvas.width = 0; canvas.height = 0
      }
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = `digitalivez-qr-code.${format === 'jpeg' ? 'jpg' : format}`; anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1500)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The QR download could not be created.') }
    finally { setBusy(false) }
  }

  const changeKind = (value: ContentKind) => {
    setKind(value); setFields(current => ({ url: 'https://digitalivez.com', ...current }))
    // Owner 2026-12-26: after picking a type on mobile the user must not
    // have to guess to scroll — expand the window and bring the input
    // fields into view right away, with a brief highlight. The sticky
    // "Input content · <type>" heading keeps the choice visible, and its
    // Change type button scrolls back to the type grid.
    if (window.matchMedia('(max-width: 900px)').matches) {
      setPanelOpen(true); setPanelExpanded(true)
      window.setTimeout(() => {
        inputSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        setInputFlash(true); window.setTimeout(() => setInputFlash(false), 1400)
      }, 80)
    }
  }
  const scrollToKindGrid = () => kindGridRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const kindIcons: Record<ContentKind, typeof Globe> = { website: Globe, text: Type, email: Mail, phone: Phone, sms: MessageCircle, wifi: Wifi, contact: UserRound, whatsapp: MessageCircle, location: MapPin, social: Share2 }
  const contentFields = (() => {
    if (kind === 'website' || kind === 'social') return inputField(kind === 'website' ? 'Website URL' : 'Social profile URL', 'url', fields, setFields, 'url', 'https://example.com')
    if (kind === 'text') return <label className="qr-field qr-field-wide">Text<textarea value={fields.text || ''} onChange={event => setFields({ ...fields, text: event.target.value })} rows={4} maxLength={1800} placeholder="Write the text you want to share"/></label>
    if (kind === 'email') return <>{inputField('Email address', 'email', fields, setFields, 'email', 'name@example.com')}{inputField('Subject (optional)', 'subject', fields, setFields)}<label className="qr-field qr-field-wide">Message (optional)<textarea value={fields.body || ''} onChange={event => setFields({ ...fields, body: event.target.value })} rows={3}/></label></>
    if (kind === 'phone') return inputField('Phone number with country code', 'phone', fields, setFields, 'tel', '+14155550123')
    if (kind === 'sms' || kind === 'whatsapp') return <>{inputField('Phone number with country code', 'phone', fields, setFields, 'tel', '+14155550123')}<label className="qr-field qr-field-wide">Message (optional)<textarea value={fields.message || ''} onChange={event => setFields({ ...fields, message: event.target.value })} rows={3}/></label></>
    if (kind === 'wifi') return <>{inputField('Network name (SSID)', 'ssid', fields, setFields)}<label className="qr-field">Security<select value={fields.security || 'WPA'} onChange={event => setFields({ ...fields, security: event.target.value })}><option value="WPA">WPA / WPA2</option><option value="WEP">WEP</option><option value="nopass">No password</option></select></label>{fields.security !== 'nopass' && inputField('Password', 'password', fields, setFields, 'password')}<label className="qr-field qr-checkbox"><input type="checkbox" checked={fields.hidden === 'true'} onChange={event => setFields({ ...fields, hidden: String(event.target.checked) })}/> Hidden network</label></>
    if (kind === 'contact') return <>{inputField('Full name', 'name', fields, setFields)}{inputField('Phone (optional)', 'phone', fields, setFields, 'tel')}{inputField('Email (optional)', 'email', fields, setFields, 'email')}{inputField('Organization (optional)', 'organization', fields, setFields)}{inputField('Website (optional)', 'url', fields, setFields, 'url', 'https://example.com')}</>
    return <>{inputField('Latitude', 'latitude', fields, setFields, 'number', '37.7749')}{inputField('Longitude', 'longitude', fields, setFields, 'number', '-122.4194')}</>
  })()

  const tabs = [{ id: 'content' as const, label: 'Content', icon: QrCode }, { id: 'design' as const, label: 'Design', icon: Palette }, { id: 'logo' as const, label: 'Logo & Frame', icon: ImagePlus }, { id: 'download' as const, label: 'Download', icon: Download }]
  const appSteps = tabs.map(item => item.id)
  const appStepIndex = Math.max(0, appSteps.indexOf(tab))
  const goAppStep = (dir: number) => { setPanelOpen(true); setTab(appSteps[Math.min(appSteps.length - 1, Math.max(0, appStepIndex + dir))]) }
  // Bottom rail (owner 2026-12-26): tapping the open tab closes the panel
  // window; tapping another tab opens the window on that tab.
  const selectTab = (id: typeof tab) => {
    if (id === tab && panelOpen) { setPanelOpen(false); setPanelExpanded(false) }
    else { setTab(id); setPanelOpen(true) }
  }
  return <section className={`qr-studio studio-mobile-app${appOpen ? ' is-mobile-app' : ''}${previewCollapsed ? ' is-preview-collapsed' : ''}${panelOpen ? '' : ' is-panel-closed'}${panelOpen && panelExpanded ? ' is-panel-expanded' : ''}`} aria-label="QR code generator studio">
    <div className="qr-studio-header"><div><h2>QR Code Generator</h2><p>Static QR · free · browser-based · no tracking · autosaves</p></div><div className="qr-header-actions">{appOpen && <button type="button" className="doc-preview-toggle" onClick={() => setPreviewCollapsed(v => !v)} aria-pressed={previewCollapsed}>{previewCollapsed ? <ChevronDown size={14}/> : <ChevronUp size={14}/>} {previewCollapsed ? 'Show preview' : 'Hide preview'}</button>}<button type="button" className="doc-app-toggle" onClick={() => { setAppOpen(v => !v) }} aria-pressed={appOpen}>{appOpen ? <Minimize2 size={14}/> : <Maximize2 size={14}/>} {appOpen ? 'Close app' : 'App view'}</button><button type="button" className="studio-history-btn" aria-label="Undo" title="Undo" disabled={!past.length && !historyPending} onClick={undo}><Undo2 size={15}/></button><button type="button" className="studio-history-btn" aria-label="Redo" title="Redo" disabled={!future.length} onClick={redo}><Redo2 size={15}/></button><button type="button" className="qr-full-preview-btn" onClick={openFullPreview} disabled={!payload.value} aria-label="Open full-screen QR code preview" title="Full preview"><Expand size={16}/></button><button type="button" className="qr-reset" onClick={reset}><RotateCcw size={15}/> Reset</button><button type="button" className="qr-header-download" onClick={() => void download()} disabled={!payload.value || busy}>{busy ? <LoaderCircle className="qr-spinner"/> : <Download size={16}/>} Download</button></div></div>
    <div className="qr-studio-workspace">
      <nav className="qr-rail" aria-label="QR tools">{tabs.map(item => { const Icon = item.icon; return <button type="button" key={item.id} className={panelOpen && tab === item.id ? 'is-active' : ''} aria-pressed={panelOpen && tab === item.id} aria-expanded={panelOpen && tab === item.id} onClick={() => selectTab(item.id)}><Icon size={17}/><span>{item.label}</span></button> })}</nav>
      <aside className="qr-preview-panel"><span className="eyebrow">LIVE PREVIEW</span><div className="qr-preview-frame" style={{ background: palette.background === 'transparent' ? '#fff' : palette.background }}><div className="qr-frame-label" style={{ color: frameColor, display: frameLabel ? 'block' : 'none' }}>{frameLabel}</div><div className="qr-preview-code" ref={mountRef} aria-label="Generated QR code preview"/>{(shapes.length > 0 || texts.length > 0) && <div className="qr-shapes-strip" style={{ containerType: 'inline-size', position: 'relative' }}><DocShapeLayer shapes={shapes} baseCqw={9} selectedId={selectedShapeId} onSelect={setSelectedShapeId} onChange={next => setShapes(next.map(shape => ({ ...shape, y: 50 })))} /><TextPackOverlay texts={texts} selectedId={selectedTextId} onChange={(next, selected) => { setTexts(next.map(item => ({ ...item, y: 50 }))); setSelectedTextId(selected) }} /></div>}<small>Static QR · error correction {errorCorrection} · {size}×{size}px</small></div><p className="qr-scan-status" role="status"><ShieldCheck size={16}/>{scanMessage}</p></aside>
      <div className="qr-controls">
      <div className="studio-panel-head"><span>{tabs[appStepIndex].label}</span><div><button type="button" className="studio-panel-btn" aria-expanded={panelExpanded} onClick={() => setPanelExpanded(value => !value)}>{panelExpanded ? <Minimize2 size={14}/> : <Maximize2 size={14}/>} {panelExpanded ? 'Collapse' : 'Expand'}</button><button type="button" className="studio-panel-btn" aria-label="Close panel" onClick={() => { setPanelOpen(false); setPanelExpanded(false) }}><X size={15}/></button></div></div>
      {tab === 'content' && <div className="qr-panel qr-content-panel"><h3 className="qr-content-heading">What should the QR contain?</h3><p className="qr-content-hint">Pick a type — its input fields open right below.</p><div className="qr-kind-grid" ref={kindGridRef}>{contentKinds.map(item => { const Icon = kindIcons[item.value]; return <button type="button" key={item.value} className={kind === item.value ? 'is-active' : ''} aria-pressed={kind === item.value} onClick={() => changeKind(item.value)}><Icon size={18}/><span>{item.label}</span></button> })}</div><div className={`qr-input-section${inputFlash ? ' is-flash' : ''}`} ref={inputSectionRef}><h4><span className="qr-input-title">Input content <span>· {contentKinds.find(item => item.value === kind)?.label}</span></span><button type="button" className="qr-change-type" onClick={scrollToKindGrid}>Change type</button></h4><div className="qr-input-grid">{contentFields}</div>{payload.error && <p className="qr-error" role="alert">{payload.error}</p>}{payload.value && <button type="button" className="qr-copy" onClick={() => { void navigator.clipboard?.writeText(payload.value); setCopied(true); window.setTimeout(() => setCopied(false), 1600) }}>{copied ? <Check size={15}/> : <Copy size={15}/>} {copied ? 'Copied' : 'Copy QR content'}</button>}</div></div>}
      {tab === 'design' && <div className="qr-panel"><h3>Choose a design</h3><div className="qr-preset-grid">{Object.entries(presets).map(([name, preset]) => <button type="button" key={name} className={template === name ? 'is-active' : ''} aria-pressed={template === name} onClick={() => chooseTemplate(name)}><span className="qr-swatch" style={{ background: preset.background }}><i style={{ background: preset.foreground }}/><i style={{ background: preset.corner }}/><i style={{ background: preset.foreground }}/></span><span>{name}</span></button>)}</div><div className="qr-input-grid"><label className="qr-field">Pattern<select value={palette.pattern} onChange={event => updatePalette({ pattern: event.target.value })}>{['square','rounded','dots','classy','classy-rounded','extra-rounded'].map(value => <option value={value} key={value}>{value.replace('-', ' ')}</option>)}</select></label><label className="qr-field">Foreground color<input type="color" value={palette.foreground} onChange={event => updatePalette({ foreground: event.target.value, gradient: false })}/></label><label className="qr-field">Background color<select value={palette.background} onChange={event => updatePalette({ background: event.target.value })}><option value="#ffffff">White</option><option value="#f3f5f7">Soft grey</option><option value="#fffaf0">Warm ivory</option><option value="transparent">Transparent</option></select></label><label className="qr-field">Corner color<input type="color" value={palette.corner} onChange={event => updatePalette({ corner: event.target.value })}/></label><label className="qr-field">Corner style<select value={palette.corners} onChange={event => updatePalette({ corners: event.target.value })}>{['square','dot','extra-rounded','classy-rounded'].map(value => <option value={value} key={value}>{value.replace('-', ' ')}</option>)}</select></label><label className="qr-field">Quiet zone <span>{margin}px</span><input type="range" min="24" max="80" value={margin} onChange={event => setMargin(Number(event.target.value))}/></label><label className="qr-field qr-checkbox"><input type="checkbox" checked={palette.gradient} onChange={event => updatePalette({ gradient: event.target.checked })}/> Gradient (foreground → corner)</label><label className="qr-field">Error correction<select value={errorCorrection} onChange={event => setErrorCorrection(event.target.value as ErrorLevel)}>{errorLevels.map(level => <option key={level.value} value={level.value}>{level.label}</option>)}</select></label></div><p className="qr-help">Higher error correction survives more damage, dirt and centre logos, but makes a denser code. Keep H when using a logo; L gives the simplest code for clean screens.{logo && (errorCorrection === 'L' || errorCorrection === 'M') ? ' Your logo may block too much of the code at this level — the scan check above will tell you.' : ''}</p></div>}
      {tab === 'logo' && <div className="qr-panel"><h3>Optional logo and frame</h3><input ref={fileRef} className="qr-file-input" type="file" accept="image/png,image/jpeg,image/webp" aria-label="Upload a logo" onChange={event => { const file = event.currentTarget.files?.[0]; if (file) loadLogo(file); event.currentTarget.value = '' }}/><div className="qr-logo-controls"><button type="button" className="qr-upload" onClick={() => fileRef.current?.click()}><ImagePlus size={16}/> {logo ? 'Replace logo' : 'Add logo'}</button>{logo && <button type="button" className="qr-remove-logo" onClick={() => setLogo('')} aria-label="Remove logo"><X size={15}/></button>}<label className="qr-field">Logo size <span>{logoSize}%</span><input type="range" min="8" max="22" value={logoSize} onChange={event => setLogoSize(Number(event.target.value))} disabled={!logo}/></label></div><p className="qr-help">Logo stays below 22% of the code. Always scan-test before printing. Your design autosaves in this browser — the logo image and Wi-Fi password are never saved.</p><div className="qr-input-grid"><label className="qr-field">Frame label<select value={['','Scan me','Visit website','Follow us','Contact us','Connect with us'].includes(frameLabel) ? frameLabel : 'custom'} onChange={event => setFrameLabel(event.target.value === 'custom' ? 'Scan me' : event.target.value)}><option value="">No frame</option>{['Scan me','Visit website','Follow us','Contact us','Connect with us'].map(label => <option key={label}>{label}</option>)}<option value="custom">Custom text…</option></select></label><label className="qr-field">Frame color<input type="color" value={frameColor} onChange={event => setFrameColor(event.target.value)}/></label>{frameLabel && <label className="qr-field qr-field-wide">Custom frame text<input value={frameLabel} maxLength={40} onChange={event => setFrameLabel(event.target.value)}/></label>}</div>      <DocShapeControls shapes={shapes} onChange={next => setShapes(next.map(shape => ({ ...shape, y: 50 })))} selectedId={selectedShapeId} onSelect={setSelectedShapeId} accent={frameColor} help="Shapes sit in the strip below the QR code, outside the quiet zone, so they never affect scannability. Drag them sideways on the preview; handles resize, rotate, copy and delete. Included in PNG, JPG, SVG and PDF downloads." /><TextPackControls texts={texts} selectedId={selectedTextId} onChange={(next, selected) => { setTexts(next.map(item => ({ ...item, y: 50 }))); setSelectedTextId(selected) }} note="Text sits in the strip below the QR code, outside the quiet zone, so it never affects scannability — font, colour, size, bold/italic, drag sideways, resize and rotate. Included in preview, full preview and PNG/JPG/SVG/PDF downloads." /></div>}
      {tab === 'download' && <div className="qr-panel"><h3>Download</h3><label className="qr-field">Size<select value={size} onChange={event => setSize(Number(event.target.value))}><option value={512}>512 × 512 px — small / web</option><option value={720}>720 × 720 px — standard</option><option value={1024}>1024 × 1024 px — recommended</option><option value={2048}>2048 × 2048 px — print</option></select></label><div className="qr-format-grid" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>{(['png','jpeg','svg','pdf'] as const).map(value => <button type="button" key={value} className={format === value ? 'is-active' : ''} aria-pressed={format === value} onClick={() => setFormat(value)}><strong>{value === 'jpeg' ? 'JPG' : value.toUpperCase()}</strong><span>{value === 'svg' ? 'Vector · print' : value === 'png' ? 'Best quality' : value === 'pdf' ? 'Print-ready' : 'Smaller file'}</span></button>)}</div><button type="button" className="qr-download" onClick={() => void download()} disabled={!payload.value || busy}>{busy ? <LoaderCircle className="qr-spinner"/> : <Download size={17}/>} Download QR</button><p className="qr-warning">Always scan the exported QR with a second device before printing or sharing, especially with a logo, gradient, or unusual background.</p></div>}
      {error && <p className="qr-error" role="alert">{error}</p>}
      </div>
    </div>
    <div className="studio-app-step-nav"><button type="button" disabled={appStepIndex <= 0} onClick={() => goAppStep(-1)}><ChevronLeft size={15}/> Back</button><span>{tabs[appStepIndex].label} · {appStepIndex + 1}/{appSteps.length}</span><button type="button" disabled={appStepIndex >= appSteps.length - 1} onClick={() => goAppStep(1)}>Next <ChevronRight size={15}/></button></div>
    {fullPreviewOpen && <div className={'stamp-full-preview preview-' + previewBackground + ' qr-full-preview'} role="dialog" aria-modal="true" aria-label="Full-screen QR code preview">
      <div className="stamp-full-toolbar">
        <label>Preview background
          <select aria-label="Preview background" value={previewBackground} onChange={event => setPreviewBackground(event.target.value as typeof previewBackground)}>
            <option value="checkerboard">Transparency checkerboard</option>
            <option value="white">White paper</option>
            <option value="contrast">Neutral contrast</option>
          </select>
        </label>
        <div>
          <button type="button" className="studio-secondary" onClick={() => setPreviewZoom(100)}>Fit to window</button>
          <button type="button" className="studio-secondary" aria-label="Zoom out" onClick={() => setPreviewZoom(value => Math.max(50, value - 10))}><Minus/></button>
          <span>{previewZoom}%</span>
          <button type="button" className="studio-secondary" aria-label="Zoom in" onClick={() => setPreviewZoom(value => Math.min(180, value + 10))}><Plus/></button>
          <button type="button" className="studio-secondary" onClick={() => setPreviewZoom(100)}>Reset zoom</button>
          <button type="button" className="studio-icon-button" aria-label="Close full preview" autoFocus onClick={() => setFullPreviewOpen(false)}><X/></button>
        </div>
      </div>
      <div className="stamp-full-art qr-full-art" style={{ transform: 'scale(' + (previewZoom / 100) + ')' }}>
        <div className="qr-full-preview-card" style={{ background: palette.background === 'transparent' ? '#fff' : palette.background }}>
          {frameLabel.trim() && <div className="qr-full-preview-label" style={{ color: frameColor }}>{frameLabel.trim()}</div>}
          <div className="qr-full-preview-code" ref={fullPreviewCodeRef} aria-label="Generated QR code"/>
          {(shapes.length > 0 || texts.length > 0) && <div className="qr-full-preview-strip" style={{ position: 'relative', containerType: 'inline-size' }} aria-hidden="true"><div dangerouslySetInnerHTML={{ __html: `<svg viewBox="0 0 720 90" width="100%" role="presentation">${docShapesSvgMarkup(720, 90, shapes, { baseRatio: 0.09 })}</svg>` }}/><TextPackOverlay texts={texts} interactive={false} /></div>}
        </div>
      </div>
      <p>Press Escape to return to the editor</p>
    </div>}
  </section>
}
