'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Maximize2, Minimize2, ClipboardList, Copy, Download, Eye, ImagePlus, Minus, Palette, Plus, Printer, Receipt, RotateCcw, Share2, ShieldCheck, Trash2, Undo2, Redo2, Wallet, X } from 'lucide-react'
import { currencies } from '@/lib/tools'
import { WatermarkControls, WatermarkOverlay, clearedWatermark, defaultWatermark, drawWatermarkCanvas, migrateWatermark, type WatermarkValue } from './watermark'
import { useMobileAppShell } from './mobile-app-shell'
import { DocShapeControls, DocShapeLayer, drawDocShapesCanvas, sanitizeDocShapes, type DocShape } from './document-shapes'
import { TextPackControls, TextPackOverlay, type TextAnnotation } from '@/components/text-pack'
import { drawTextsCanvas } from '@/lib/text-annotations'

type Line = { id: string; description: string; quantity: string; price: string }
type Tab = 'details' | 'items' | 'payment' | 'design' | 'export'
type Status = 'Paid' | 'Partially paid' | 'Pending'
type Template = { name: string; accent: string; soft: string; ink: string }

const templates: Template[] = [
  { name: 'Classic Navy', accent: '#243b59', soft: '#eef2f7', ink: '#172b3c' },
  { name: 'Emerald', accent: '#087e64', soft: '#e9f4ee', ink: '#17352c' },
  { name: 'Luxury Gold', accent: '#9a741f', soft: '#fbf3df', ink: '#3a2f16' },
  { name: 'Minimal Slate', accent: '#475569', soft: '#f1f5f9', ink: '#1e293b' },
  { name: 'Deep Plum', accent: '#6d28d9', soft: '#f1eafd', ink: '#2e1a47' },
  { name: 'Warm Terracotta', accent: '#b45309', soft: '#fdf0e4', ink: '#40260f' },
]
const methods = ['Cash', 'Card', 'Bank transfer', 'Cheque', 'Mobile money', 'Other'] as const
const statuses: Status[] = ['Paid', 'Partially paid', 'Pending']
const locales: Record<string, string> = { USD: 'en-US', GBP: 'en-GB', EUR: 'de-DE', CAD: 'en-CA', AUD: 'en-AU', PKR: 'en-PK', INR: 'en-IN', AED: 'en-AE', SAR: 'en-SA', NZD: 'en-NZ', BDT: 'en-BD' }
const STORAGE_KEY = 'digitalivez-receipt-draft-v1'

const round2 = (value: number) => Math.round((Number.isFinite(value) ? value : 0) * 100) / 100
const amount = (value: string) => {
  const parsed = Number(String(value).replace(/,/g, ''))
  return Number.isFinite(parsed) ? Math.max(0, parsed) : 0
}
const percent = (value: string) => Math.min(100, amount(value))
const localDate = () => {
  const date = new Date()
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
const displayDate = (value: string) => {
  const date = new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}
const newLine = (): Line => ({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, description: 'New item', quantity: '1', price: '0' })

type Draft = {
  business: string; businessEmail: string; businessAddress: string; client: string; clientEmail: string; clientAddress: string
  number: string; issued: string; paidOn: string; currency: string; lines: Line[]; tax: string; discount: string
  method: string; reference: string; status: Status; amountPaid: string; notes: string; receivedBy: string
  template: string; accent: string; watermark: WatermarkValue; logo: string; shapes: DocShape[]; texts: TextAnnotation[]
}
const defaultDraft = (): Draft => ({
  business: 'Your Business', businessEmail: '', businessAddress: '', client: 'Customer name', clientEmail: '', clientAddress: '',
  number: '1001', issued: localDate(), paidOn: localDate(), currency: 'USD',
  lines: [{ id: 'line-1', description: 'Professional services', quantity: '1', price: '125' }],
  tax: '0', discount: '0', method: 'Cash', reference: '', status: 'Paid', amountPaid: '',
  notes: 'Thank you for your business.', receivedBy: '', template: 'Classic Navy', accent: '#243b59',
  watermark: defaultWatermark({ opacity: 10, rotation: 0 }), logo: '', shapes: [], texts: [],
})

function totalsFor(draft: Draft) {
  const lineTotals = draft.lines.map(line => round2(amount(line.quantity) * amount(line.price)))
  const subtotal = round2(lineTotals.reduce((sum, value) => sum + value, 0))
  const discountAmount = round2(subtotal * percent(draft.discount) / 100)
  const taxable = round2(Math.max(0, subtotal - discountAmount))
  const taxAmount = round2(taxable * percent(draft.tax) / 100)
  const total = round2(taxable + taxAmount)
  const paid = draft.status === 'Paid' ? total : draft.status === 'Pending' ? 0 : round2(Math.min(total, amount(draft.amountPaid)))
  return { lineTotals, subtotal, discountAmount, taxable, taxAmount, total, paid, balance: round2(Math.max(0, total - paid)) }
}

export function ReceiptGenerator() {
  const [draft, setDraft] = useState<Draft>(defaultDraft)
  const [tab, setTab] = useState<Tab>('details')
  const [message, setMessage] = useState('')
  const [copied, setCopied] = useState(false)
  const [restored, setRestored] = useState(false)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [previewBackground, setPreviewBackground] = useState<'checkerboard' | 'white' | 'contrast'>('contrast')
  const [previewZoom, setPreviewZoom] = useState(100)
  const [appOpen, setAppOpen] = useState(false)
  // Owner 2026-12-25: app view is the default on mobile only; Close app returns to the page/SEO content. Desktop unchanged.
  // Owner 2026-12-26: mobile App view starts with the control window CLOSED
  // (preview + bottom rail only); tapping a rail option opens it. Desktop unchanged (panel open).
  useEffect(() => { if (window.matchMedia('(max-width: 900px)').matches) { setAppOpen(true); setPanelOpen(false); } }, [])
  const [previewCollapsed, setPreviewCollapsed] = useState(false)
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null)
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null)
  const [panelOpen, setPanelOpen] = useState(true)
  const [panelExpanded, setPanelExpanded] = useState(false)
  const [historyPast, setHistoryPast] = useState<Draft[]>([])
  const [historyFuture, setHistoryFuture] = useState<Draft[]>([])
  const [historyPending, setHistoryPending] = useState(false)
  const committedDraftRef = useRef<Draft | null>(null)
  const historySkipRef = useRef(false)
  const openFullPreview = () => { setPreviewBackground('contrast'); setPreviewZoom(100); setPreviewOpen(true) }
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!previewOpen) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setPreviewOpen(false) }
    document.addEventListener('keydown', onKey)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = previousOverflow }
  }, [previewOpen])

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY)
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<Draft>
        const base = defaultDraft()
        const lines = Array.isArray(parsed.lines) && parsed.lines.length
          ? parsed.lines.slice(0, 60).map((line, index) => ({
              id: typeof line?.id === 'string' ? line.id : `line-${index + 1}`,
              description: String(line?.description ?? ''), quantity: String(line?.quantity ?? '1'), price: String(line?.price ?? '0'),
            }))
          : base.lines
        setDraft({
          ...base, ...parsed, lines,
          currency: currencies.some(item => item.code === parsed.currency) ? String(parsed.currency) : base.currency,
          status: statuses.includes(parsed.status as Status) ? parsed.status as Status : base.status,
          method: methods.includes(parsed.method as typeof methods[number]) ? String(parsed.method) : base.method,
          watermark: migrateWatermark(parsed.watermark, (parsed as { watermarkOpacity?: unknown }).watermarkOpacity, base.watermark),
          logo: typeof parsed.logo === 'string' && parsed.logo.startsWith('data:image/') ? parsed.logo : '',
          shapes: sanitizeDocShapes(parsed.shapes),
          texts: Array.isArray(parsed.texts) ? parsed.texts.filter((item: TextAnnotation) => item && typeof item.text === 'string').slice(0, 24) : [],
        })
        setMessage('Draft restored from this browser.')
      }
    } catch { /* a damaged draft must never block the tool */ }
    setRestored(true)
  }, [])

  useEffect(() => {
    if (!restored) return
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(draft))
      } catch {
        try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...draft, logo: '', watermark: { ...draft.watermark, image: '' } })) } catch { /* storage unavailable */ }
      }
    }, 350)
    return () => window.clearTimeout(timer)
  }, [draft, restored])

  // Undo/redo snapshots the whole draft (details, items, payment, design, watermark, shapes, logo).
  // Edits coalesce for 600ms; the restored draft is the baseline, so undo never returns to a pre-restore state.
  useEffect(() => {
    if (!restored) return
    if (historySkipRef.current) { historySkipRef.current = false; committedDraftRef.current = draft; setHistoryPending(false); return }
    if (!committedDraftRef.current) { committedDraftRef.current = draft; return }
    if (committedDraftRef.current === draft) { setHistoryPending(false); return }
    setHistoryPending(true)
    setHistoryFuture(current => current.length ? [] : current)
    const previous = committedDraftRef.current
    const timer = window.setTimeout(() => {
      committedDraftRef.current = draft
      setHistoryPast(current => [...current, previous].slice(-50))
      setHistoryPending(false)
    }, 600)
    return () => window.clearTimeout(timer)
  }, [draft, restored])

  const undoHistory = () => {
    const committed = committedDraftRef.current
    if (committed && committed !== draft) {
      historySkipRef.current = true
      setHistoryFuture(current => [draft, ...current].slice(0, 50))
      setDraft(committed)
      return
    }
    if (!historyPast.length) return
    historySkipRef.current = true
    setHistoryPast(current => current.slice(0, -1))
    setHistoryFuture(current => [draft, ...current].slice(0, 50))
    setDraft(historyPast[historyPast.length - 1])
  }
  const redoHistory = () => {
    if (!historyFuture.length) return
    historySkipRef.current = true
    setHistoryFuture(current => current.slice(1))
    setHistoryPast(current => [...current, draft].slice(-50))
    setDraft(historyFuture[0])
  }
  const selectTab = (next: Tab) => {
    if (next === tab && panelOpen) { setPanelOpen(false); setPanelExpanded(false) }
    else { setTab(next); setPanelOpen(true) }
  }
  const stepTab = (next: Tab) => { setTab(next); setPanelOpen(true) }
  const closePanel = () => { setPanelOpen(false); setPanelExpanded(false) }
  const toggleExpand = () => setPanelExpanded(value => !value)

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft(current => ({ ...current, [key]: value }))
  const totals = useMemo(() => totalsFor(draft), [draft])
  const template = templates.find(item => item.name === draft.template) || templates[0]
  const fmt = (value: number) => new Intl.NumberFormat(locales[draft.currency] || 'en-US', { style: 'currency', currency: draft.currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number.isFinite(value) ? value : 0)
  const emailWarning = [draft.businessEmail, draft.clientEmail].some(value => value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim()))
  const percentWarning = amount(draft.discount) > 100 || amount(draft.tax) > 100
  const paidWarning = draft.status === 'Partially paid' && amount(draft.amountPaid) > totals.total && totals.total > 0

  const updateLine = (id: string, patch: Partial<Line>) => setDraft(current => ({ ...current, lines: current.lines.map(line => line.id === id ? { ...line, ...patch } : line) }))
  const duplicateLine = (index: number) => {
    if (draft.lines.length >= 60) { setMessage('Receipts are capped at 60 line items here. Split very long documents into two.'); return }
    setDraft(current => ({ ...current, lines: [...current.lines.slice(0, index + 1), { ...current.lines[index], id: newLine().id }, ...current.lines.slice(index + 1)] }))
  }
  const moveLine = (index: number, direction: number) => setDraft(current => {
    const target = index + direction
    if (target < 0 || target >= current.lines.length) return current
    const lines = [...current.lines]
    const [moved] = lines.splice(index, 1)
    lines.splice(target, 0, moved)
    return { ...current, lines }
  })
  const chooseTemplate = (item: Template) => setDraft(current => ({ ...current, template: item.name, accent: item.accent }))
  const reset = () => {
    setDraft(defaultDraft()); setTab('details'); setPanelOpen(true); setPanelExpanded(false); setSelectedShapeId(null); setMessage('Receipt reset. A fresh draft is ready.')
    try { window.localStorage.removeItem(STORAGE_KEY) } catch { /* ignore */ }
  }
  const loadLogo = (file: File) => {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) { setMessage('Choose a PNG, JPG or WebP logo.'); return }
    if (file.size > 5 * 1024 * 1024) { setMessage('That logo is over 5 MB. Choose a smaller image.'); return }
    const reader = new FileReader()
    reader.onload = () => { if (typeof reader.result === 'string') { set('logo', reader.result); setMessage('Logo added. It stays in this browser.') } }
    reader.onerror = () => setMessage('The logo could not be read. Try another image.')
    reader.readAsDataURL(file)
  }

  const summary = () => [
    `Receipt #${draft.number || '—'} — ${draft.business || 'Your Business'}`,
    `Received from: ${draft.client || 'Customer name'}`,
    `Date: ${displayDate(draft.paidOn || draft.issued)} · ${draft.method}${draft.reference ? ` · Ref ${draft.reference}` : ''} · ${draft.status}`,
    ...draft.lines.map((line, index) => `${line.description || 'Item'} × ${amount(line.quantity)} — ${fmt(totals.lineTotals[index])}`),
    `Total: ${fmt(totals.total)} · Paid: ${fmt(totals.paid)}${totals.balance > 0 ? ` · Balance: ${fmt(totals.balance)}` : ''}`,
  ].join('\n')

  const copySummary = async () => {
    try { await navigator.clipboard.writeText(summary()); setCopied(true); window.setTimeout(() => setCopied(false), 1600) }
    catch { setMessage('Copy was blocked by this browser. Use Download PNG or Print instead.') }
  }

  const makePng = async (): Promise<Blob> => {
    const width = 1240
    const rows = Math.max(1, draft.lines.length)
    const height = Math.max(1500, 980 + rows * 64)
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height
    const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Canvas unavailable')
    const accent = draft.accent || template.accent
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, width, height)
    ctx.fillStyle = accent; ctx.fillRect(0, 0, width, 18)
    const wrap = (text: string, x: number, y: number, maxWidth: number, lineHeight: number, maxLines = 4) => {
      const words = String(text || '').split(/\s+/).filter(Boolean); const lines: string[] = []; let current = ''
      for (const word of words) {
        const next = current ? `${current} ${word}` : word
        if (ctx.measureText(next).width > maxWidth && current) { lines.push(current); current = word } else current = next
        if (lines.length >= maxLines) break
      }
      if (current && lines.length < maxLines) lines.push(current)
      lines.forEach((line, index) => ctx.fillText(line, x, y + index * lineHeight))
      return y + Math.max(1, lines.length) * lineHeight
    }
    let y = 110
    if (draft.logo) {
      try {
        const image = await new Promise<HTMLImageElement>((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = reject; img.src = draft.logo })
        const scale = Math.min(260 / image.width, 110 / image.height, 1)
        ctx.drawImage(image, 80, 64, image.width * scale, image.height * scale); y = 220
      } catch { /* logo is optional in the export */ }
    }
    ctx.fillStyle = accent; ctx.font = '700 30px Arial'; ctx.fillText('RECEIPT', 80, y)
    ctx.fillStyle = template.ink; ctx.font = '700 54px Arial'; y = wrap(draft.business || 'Your Business', 80, y + 62, 760, 62, 2)
    ctx.font = '400 28px Arial'; ctx.fillStyle = '#5b6b7a'
    if (draft.businessEmail) y = wrap(draft.businessEmail, 80, y + 6, 760, 36, 1)
    if (draft.businessAddress) y = wrap(draft.businessAddress, 80, y + 6, 760, 36, 3)
    ctx.textAlign = 'right'; ctx.fillStyle = accent; ctx.font = '700 34px Arial'; ctx.fillText(`#${draft.number || '—'}`, width - 80, 118)
    ctx.font = '400 27px Arial'; ctx.fillStyle = '#5b6b7a'
    ctx.fillText(displayDate(draft.paidOn || draft.issued), width - 80, 162)
    ctx.fillText(draft.status, width - 80, 202); ctx.textAlign = 'left'
    y += 54; ctx.fillStyle = template.soft; ctx.fillRect(80, y - 38, width - 160, 118)
    ctx.fillStyle = '#5b6b7a'; ctx.font = '700 22px Arial'; ctx.fillText('RECEIVED FROM', 108, y)
    ctx.fillStyle = template.ink; ctx.font = '700 34px Arial'; wrap(draft.client || 'Customer name', 108, y + 46, 620, 40, 1)
    ctx.font = '400 26px Arial'; ctx.fillStyle = '#5b6b7a'
    ctx.fillText(`${draft.method}${draft.reference ? ` · Ref ${draft.reference}` : ''}`, 760, y + 46)
    y += 150
    ctx.fillStyle = accent; ctx.font = '700 24px Arial'
    ctx.fillText('DESCRIPTION', 80, y); ctx.fillText('QTY', 760, y); ctx.fillText('PRICE', 880, y)
    ctx.textAlign = 'right'; ctx.fillText('TOTAL', width - 80, y); ctx.textAlign = 'left'
    ctx.strokeStyle = '#dbe3ec'; ctx.beginPath(); ctx.moveTo(80, y + 18); ctx.lineTo(width - 80, y + 18); ctx.stroke()
    y += 66; ctx.font = '400 28px Arial'; ctx.fillStyle = template.ink
    draft.lines.forEach((line, index) => {
      const nextY = wrap(line.description || 'Item', 80, y, 640, 34, 2)
      ctx.fillText(String(amount(line.quantity)), 760, y); ctx.fillText(fmt(amount(line.price)), 880, y)
      ctx.textAlign = 'right'; ctx.font = '700 28px Arial'; ctx.fillText(fmt(totals.lineTotals[index]), width - 80, y); ctx.textAlign = 'left'; ctx.font = '400 28px Arial'
      y = Math.max(nextY, y + 34) + 30
    })
    y += 16; ctx.strokeStyle = '#dbe3ec'; ctx.beginPath(); ctx.moveTo(680, y); ctx.lineTo(width - 80, y); ctx.stroke(); y += 52
    const totalRow = (label: string, value: string, bold = false) => {
      ctx.font = `${bold ? '700 34px' : '400 28px'} Arial`; ctx.fillStyle = bold ? accent : template.ink
      ctx.fillText(label, 680, y); ctx.textAlign = 'right'; ctx.fillText(value, width - 80, y); ctx.textAlign = 'left'; y += bold ? 58 : 46
    }
    totalRow('Subtotal', fmt(totals.subtotal))
    if (percent(draft.discount) > 0) totalRow(`Discount (${percent(draft.discount)}%)`, `−${fmt(totals.discountAmount)}`)
    totalRow(`Tax (${percent(draft.tax)}%)`, fmt(totals.taxAmount))
    totalRow('Amount paid', fmt(totals.paid), true)
    if (totals.balance > 0) totalRow('Balance remaining', fmt(totals.balance))
    if (draft.notes.trim()) { y += 26; ctx.fillStyle = '#5b6b7a'; ctx.font = '400 27px Arial'; y = wrap(draft.notes, 80, y, width - 160, 36, 5) }
    if (draft.receivedBy.trim()) { ctx.fillStyle = template.ink; ctx.font = '400 27px Arial'; ctx.fillText(`Received by: ${draft.receivedBy}`, 80, y + 30) }
    ctx.fillStyle = '#8a97a5'; ctx.font = '400 23px Arial'; ctx.fillText('Prepared with Digitalivez Tools', 80, height - 64)
    await drawWatermarkCanvas(ctx, width, height, draft.watermark, accent, { textRatio: 0.09, imageRatio: 0.3 })
    drawDocShapesCanvas(ctx, width, height, draft.shapes)
    drawTextsCanvas(ctx, draft.texts, width, height)
    return new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('PNG unavailable')), 'image/png'))
  }

  const downloadPng = async () => {
    try {
      const blob = await makePng(); const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a'); anchor.href = url; anchor.download = `receipt-${(draft.number || 'digitalivez').replace(/[^\w-]+/g, '-')}.png`; anchor.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1500); setMessage('PNG downloaded.')
    } catch { setMessage('The PNG could not be created in this browser. Print or save as PDF instead.') }
  }
  const share = async () => {
    try {
      const blob = await makePng()
      const file = new File([blob], `receipt-${draft.number || 'digitalivez'}.png`, { type: 'image/png' })
      if (navigator.canShare?.({ files: [file] })) { await navigator.share({ title: `Receipt #${draft.number}`, text: summary(), files: [file] }); return }
      if (navigator.share) { await navigator.share({ title: `Receipt #${draft.number}`, text: summary() }); return }
      await copySummary(); setMessage('Sharing is not available here, so the receipt summary was copied.')
    } catch (error) {
      if ((error as Error)?.name !== 'AbortError') setMessage('Sharing was blocked. Download the PNG and send that file instead.')
    }
  }
  const field = (label: string, key: keyof Draft, props: Record<string, string> = {}) => (
    <label className="receipt-field" key={key}><span>{label}</span>
      <input dir="auto" value={String(draft[key])} onChange={event => set(key, event.target.value as never)} {...props} />
    </label>
  )
  useMobileAppShell(appOpen, tab, '.receipt-controls')
  const tabs: { id: Tab; label: string; icon: typeof Receipt }[] = [
    { id: 'details', label: 'Details', icon: Receipt }, { id: 'items', label: 'Items', icon: ClipboardList },
    { id: 'payment', label: 'Payment', icon: Wallet }, { id: 'design', label: 'Design', icon: Palette },
    { id: 'export', label: 'Export', icon: Download },
  ]

  const renderPaper = (interactive: boolean) => (
    <article className="document-preview receipt-paper" dir="auto" style={{ '--receipt-accent': draft.accent || template.accent, '--receipt-soft': template.soft, '--receipt-ink': template.ink } as React.CSSProperties}>
      <WatermarkOverlay value={draft.watermark} interactive={interactive} allowCopy color={draft.accent || template.accent} onChange={value => set('watermark', value)} onDelete={() => set('watermark', clearedWatermark(draft.watermark))} />
      <DocShapeLayer shapes={draft.shapes} interactive={interactive} selectedId={selectedShapeId} onSelect={setSelectedShapeId} onChange={shapes => set('shapes', shapes)} />
      <TextPackOverlay texts={draft.texts} interactive={interactive} selectedId={selectedTextId} onChange={(texts, selected) => { set('texts', texts); setSelectedTextId(selected) }} />
      <div className="receipt-paper-top">
        <div className="receipt-paper-brand">
          {draft.logo && <img className="receipt-logo" src={draft.logo} alt={`${draft.business || 'Business'} logo`} />}
          <span className="receipt-paper-kicker">RECEIPT</span>
          <h3>{draft.business || 'Your Business'}</h3>
          {draft.businessEmail && <p>{draft.businessEmail}</p>}
          {draft.businessAddress && <p className="receipt-prewrap">{draft.businessAddress}</p>}
        </div>
        <div className="receipt-paper-number">
          <strong>#{draft.number || '—'}</strong>
          <span>{displayDate(draft.paidOn || draft.issued || localDate())}</span>
          <span className={`receipt-status receipt-status-${draft.status.replace(/\s/g, '-').toLowerCase()}`}>{draft.status}</span>
        </div>
      </div>
      <div className="receipt-paper-meta">
        <div><small>RECEIVED FROM</small><strong>{draft.client || 'Customer name'}</strong>
          {draft.clientEmail && <span>{draft.clientEmail}</span>}
          {draft.clientAddress && <span className="receipt-prewrap">{draft.clientAddress}</span>}</div>
        <div><small>PAYMENT</small><strong>{draft.method}</strong>
          {draft.reference && <span>Ref: {draft.reference}</span>}
          <span>Issued {displayDate(draft.issued || localDate())}</span></div>
      </div>
      <div className="receipt-paper-items">
        <div className="receipt-paper-line receipt-paper-line-head"><span>Description</span><span>Qty</span><span>Price</span><span>Total</span></div>
        {draft.lines.map((line, index) => <div className="receipt-paper-line" key={line.id}>
          <span>{line.description || 'Item'}</span><span>{amount(line.quantity)}</span><span>{fmt(amount(line.price))}</span><strong>{fmt(totals.lineTotals[index])}</strong>
        </div>)}
      </div>
      <div className="receipt-paper-totals">
        <span>Subtotal</span><strong>{fmt(totals.subtotal)}</strong>
        {percent(draft.discount) > 0 && <><span>Discount ({percent(draft.discount)}%)</span><strong>−{fmt(totals.discountAmount)}</strong></>}
        <span>Tax ({percent(draft.tax)}%)</span><strong>{fmt(totals.taxAmount)}</strong>
        <span className="receipt-total-label">Amount paid</span><strong className="receipt-total-value">{fmt(totals.paid)}</strong>
        {totals.balance > 0 && <><span>Balance remaining</span><strong>{fmt(totals.balance)}</strong></>}
      </div>
      {draft.notes.trim() && <p className="receipt-paper-notes">{draft.notes}</p>}
      <div className="receipt-paper-foot">
        <span>{draft.receivedBy.trim() ? `Received by: ${draft.receivedBy}` : ''}</span>
        <span>Prepared with Digitalivez Tools</span>
      </div>
    </article>
  )

  return <section className={`receipt-studio doc-mobile-studio${appOpen ? ' is-mobile-app' : ''}${previewCollapsed ? ' is-preview-collapsed' : ''}${panelOpen ? '' : ' is-panel-closed'}${panelExpanded ? ' is-panel-expanded' : ''}`} aria-label="Receipt generator studio">
    <div className="receipt-studio-header">
      <div><h2>Receipt Generator</h2><p>Free · autosaves in this browser · no account</p></div>
      <div className="receipt-header-actions">
        <button type="button" className="studio-history-btn" aria-label="Undo" title="Undo" disabled={!historyPast.length && !historyPending} onClick={undoHistory}><Undo2 size={15} /></button>
        <button type="button" className="studio-history-btn" aria-label="Redo" title="Redo" disabled={!historyFuture.length} onClick={redoHistory}><Redo2 size={15} /></button>
        <button type="button" className="doc-app-toggle" onClick={() => setAppOpen(v => !v)} aria-pressed={appOpen}>{appOpen ? <Minimize2 size={15} /> : <Maximize2 size={15} />} {appOpen ? 'Close app' : 'App view'}</button><button type="button" className="receipt-reset" onClick={reset}><RotateCcw size={15} /> Reset</button>
        <button type="button" className="receipt-header-print" onClick={() => window.print()}><Printer size={16} /> Print / PDF</button>
      </div>
    </div>
    <div className="receipt-workspace">
      <nav className="receipt-rail" aria-label="Receipt tools">
        {tabs.map(item => { const Icon = item.icon; return <button type="button" key={item.id} className={panelOpen && tab === item.id ? 'is-active' : ''} aria-pressed={panelOpen && tab === item.id} aria-expanded={panelOpen && tab === item.id} onClick={() => selectTab(item.id)}><Icon size={17} /><span>{item.label}</span></button> })}
      </nav>

      <aside className="receipt-stage" aria-label="Live receipt preview">
        <div className="receipt-stage-toolbar"><span className="receipt-stage-label">LIVE PREVIEW</span><span className="doc-stage-actions"><button type="button" className="doc-preview-toggle" onClick={() => setPreviewCollapsed(v => !v)} aria-expanded={!previewCollapsed}>{previewCollapsed ? <ChevronDown size={15} /> : <ChevronUp size={15} />} {previewCollapsed ? 'Show' : 'Hide'}</button><button type="button" className="receipt-full-preview" onClick={openFullPreview}><Eye size={15} /> Full Preview</button></span></div>
        <div className="document-output receipt-output" tabIndex={0} aria-label="Scrollable receipt preview">
          {renderPaper(true)}
        </div>
        <p className="receipt-stage-status" role="status"><ShieldCheck size={15} /> {message || 'Your receipt details stay in this browser.'}</p>
      </aside>

      <div className="receipt-controls">
        <div className="studio-panel-head"><span>{tabs.find(item => item.id === tab)?.label}</span><div><button type="button" className="studio-panel-btn" aria-expanded={panelExpanded} onClick={toggleExpand}>{panelExpanded ? 'Collapse' : 'Expand'}</button><button type="button" className="studio-panel-btn" aria-label="Close panel" onClick={closePanel}><X size={15} /></button></div></div>
        {tab === 'details' && <div className="receipt-panel">
          <h3>Business &amp; customer</h3>
          <div className="receipt-input-grid">
            {field('Business name', 'business', { placeholder: 'Your Business', maxLength: '90' })}
            {field('Business email', 'businessEmail', { type: 'email', placeholder: 'hello@business.com' })}
            <label className="receipt-field receipt-field-wide"><span>Business address</span><textarea dir="auto" rows={2} maxLength={220} value={draft.businessAddress} onChange={event => set('businessAddress', event.target.value)} /></label>
            {field('Received from', 'client', { placeholder: 'Customer name', maxLength: '90' })}
            {field('Customer email', 'clientEmail', { type: 'email', placeholder: 'customer@example.com' })}
            <label className="receipt-field receipt-field-wide"><span>Customer address</span><textarea dir="auto" rows={2} maxLength={220} value={draft.clientAddress} onChange={event => set('clientAddress', event.target.value)} /></label>
            {field('Receipt number', 'number', { maxLength: '32' })}
            {field('Issue date', 'issued', { type: 'date' })}
            {field('Payment date', 'paidOn', { type: 'date' })}
            {field('Received by (optional)', 'receivedBy', { maxLength: '60', placeholder: 'Name or signature' })}
          </div>
          {emailWarning && <p className="receipt-warning" role="alert">One email address does not look complete. Check it before sending the receipt.</p>}
          <h4>Currency</h4>
          <div className="receipt-chip-grid receipt-currency-grid">
            {currencies.map(item => <button type="button" key={item.code} className={draft.currency === item.code ? 'is-active' : ''} aria-pressed={draft.currency === item.code} onClick={() => set('currency', item.code)}><strong>{item.code}</strong><span>{item.symbol.trim()}</span></button>)}
          </div>
          <p className="receipt-help">Currency changes formatting only — amounts are never converted.</p>
        </div>}

        {tab === 'items' && <div className="receipt-panel">
          <h3>Items &amp; totals</h3>
          <div className="receipt-lines">
            {draft.lines.map((line, index) => <div className="receipt-line-editor" key={line.id}>
              <label className="receipt-field receipt-line-desc"><span>Description</span>
                <input dir="auto" maxLength={160} value={line.description} onChange={event => updateLine(line.id, { description: event.target.value })} /></label>
              <label className="receipt-field"><span>Qty</span>
                <input type="number" min="0" step="any" inputMode="decimal" value={line.quantity} onChange={event => updateLine(line.id, { quantity: event.target.value })} /></label>
              <label className="receipt-field"><span>Unit price</span>
                <input type="number" min="0" step="any" inputMode="decimal" value={line.price} onChange={event => updateLine(line.id, { price: event.target.value })} /></label>
              <div className="receipt-line-total"><span>{fmt(totals.lineTotals[index])}</span>
                <span style={{ display: 'inline-flex', gap: 6 }}>
                  <button type="button" title="Copy item" aria-label={`Copy item ${index + 1}`} onClick={() => duplicateLine(index)}><Copy size={15} /></button>
                  <button type="button" title="Move item up" aria-label={`Move item ${index + 1} up`} disabled={index === 0} onClick={() => moveLine(index, -1)}><ChevronUp size={15} /></button>
                  <button type="button" title="Move item down" aria-label={`Move item ${index + 1} down`} disabled={index === draft.lines.length - 1} onClick={() => moveLine(index, 1)}><ChevronDown size={15} /></button>
                  <button type="button" title="Remove item" aria-label={`Remove item ${index + 1}`} disabled={draft.lines.length === 1} onClick={() => setDraft(current => ({ ...current, lines: current.lines.filter(item => item.id !== line.id) }))}><Trash2 size={15} /></button>
                </span></div>
            </div>)}
          </div>
          <button type="button" className="receipt-add-line" onClick={() => setDraft(current => ({ ...current, lines: [...current.lines, newLine()] }))}><Plus size={16} /> Add item</button>
          <div className="receipt-input-grid">
            {field('Discount (%)', 'discount', { type: 'number', min: '0', max: '100', step: 'any', inputMode: 'decimal' })}
            {field('Tax (%)', 'tax', { type: 'number', min: '0', max: '100', step: 'any', inputMode: 'decimal' })}
          </div>
          {percentWarning && <p className="receipt-warning" role="alert">Discount and tax are capped at 100% in the totals.</p>}
          <div className="receipt-summary-box">
            <span>Subtotal</span><strong>{fmt(totals.subtotal)}</strong>
            <span>Discount</span><strong>−{fmt(totals.discountAmount)}</strong>
            <span>Tax</span><strong>{fmt(totals.taxAmount)}</strong>
            <span>Total</span><strong>{fmt(totals.total)}</strong>
          </div>
          <label className="receipt-field receipt-field-wide"><span>Notes / terms</span>
            <textarea dir="auto" rows={3} maxLength={500} value={draft.notes} onChange={event => set('notes', event.target.value)} /></label>
        </div>}

        {tab === 'payment' && <div className="receipt-panel">
          <h3>Payment</h3>
          <h4>Method</h4>
          <div className="receipt-chip-grid">
            {methods.map(item => <button type="button" key={item} className={draft.method === item ? 'is-active' : ''} aria-pressed={draft.method === item} onClick={() => set('method', item)}>{item}</button>)}
          </div>
          <div className="receipt-input-grid">
            {field('Reference (optional)', 'reference', { maxLength: '48', placeholder: 'Transaction / cheque no.' })}
            {field('Payment date', 'paidOn', { type: 'date' })}
          </div>
          <h4>Status</h4>
          <div className="receipt-chip-grid receipt-status-grid">
            {statuses.map(item => <button type="button" key={item} className={draft.status === item ? 'is-active' : ''} aria-pressed={draft.status === item} onClick={() => set('status', item)}>{item}</button>)}
          </div>
          {draft.status === 'Partially paid' && <div className="receipt-input-grid">
            {field(`Amount paid (${draft.currency})`, 'amountPaid', { type: 'number', min: '0', step: 'any', inputMode: 'decimal', placeholder: '0.00' })}
          </div>}
          {paidWarning && <p className="receipt-warning" role="alert">Amount paid is more than the total, so it is capped at {fmt(totals.total)}.</p>}
          <div className="receipt-summary-box">
            <span>Total</span><strong>{fmt(totals.total)}</strong>
            <span>Paid</span><strong>{fmt(totals.paid)}</strong>
            <span>Balance</span><strong>{fmt(totals.balance)}</strong>
          </div>
          <p className="receipt-help">A receipt records payment received. Use Pending only when you are preparing the document before payment clears.</p>
        </div>}

        {tab === 'design' && <div className="receipt-panel">
          <h3>Template &amp; branding</h3>
          <div className="receipt-template-grid">
            {templates.map(item => <button type="button" key={item.name} className={draft.template === item.name ? 'is-active' : ''} aria-pressed={draft.template === item.name} onClick={() => chooseTemplate(item)}>
              <span className="receipt-template-thumb" style={{ background: item.soft }}><i style={{ background: item.accent }} /><i /><i /><i style={{ background: item.accent, width: '45%' }} /></span>
              <span>{item.name}</span>
            </button>)}
          </div>
          <p className="receipt-help">Switching template keeps every receipt detail.</p>
          <h4>Accent colour</h4>
          <div className="receipt-swatch-row">
            {templates.map(item => <button type="button" key={item.accent} aria-label={`Accent ${item.name}`} className={draft.accent === item.accent ? 'is-active' : ''} style={{ background: item.accent }} onClick={() => set('accent', item.accent)} />)}
            <label className="receipt-color-input">Custom<input type="color" value={draft.accent} onChange={event => set('accent', event.target.value)} /></label>
          </div>
          <h4>Logo</h4>
          <input ref={fileRef} className="receipt-file-input" type="file" accept="image/png,image/jpeg,image/webp" aria-label="Upload a business logo" onChange={event => { const file = event.currentTarget.files?.[0]; if (file) loadLogo(file); event.currentTarget.value = '' }} />
          <div className="receipt-logo-row">
            {draft.logo && <img src={draft.logo} alt="" />}
            <button type="button" className="receipt-secondary" onClick={() => fileRef.current?.click()}><ImagePlus size={16} /> {draft.logo ? 'Replace logo' : 'Add logo'}</button>
            {draft.logo && <button type="button" className="receipt-icon-button" aria-label="Remove logo" onClick={() => set('logo', '')}><X size={15} /></button>}
          </div>
          <p className="receipt-help">PNG, JPG or WebP up to 5 MB. The logo never leaves this browser.</p>
          <WatermarkControls value={draft.watermark} placeholder="e.g. PAID" onChange={value => set('watermark', value)} />
          <DocShapeControls shapes={draft.shapes} onChange={shapes => set('shapes', shapes)} selectedId={selectedShapeId} onSelect={setSelectedShapeId} accent={draft.accent || template.accent} help="Shapes land on the receipt ready to drag. Dotted guides snap to the centre/middle; handles resize, rotate, copy and delete. Shapes appear in Full Preview, print/PDF and the PNG download, without the editing handles." />
          <TextPackControls texts={draft.texts} selectedId={selectedTextId} onChange={(texts, selected) => { set('texts', texts); setSelectedTextId(selected) }} note="Free text on the receipt — font, colour, size, bold/italic, drag/resize/rotate. Appears in preview, Full Preview, print/PDF and PNG download." />
        </div>}

        {tab === 'export' && <div className="receipt-panel">
          <h3>Export &amp; share</h3>
          <div className="receipt-summary-box">
            <span>Receipt</span><strong>#{draft.number || '—'}</strong>
            <span>Status</span><strong>{draft.status}</strong>
            <span>Amount paid</span><strong>{fmt(totals.paid)}</strong>
          </div>
          <button type="button" className="receipt-primary" onClick={() => window.print()}><Printer size={17} /> Print or save as PDF</button>
          <button type="button" className="receipt-secondary receipt-wide" onClick={openFullPreview}><Eye size={16} /> Full Preview</button>
          <button type="button" className="receipt-secondary receipt-wide" onClick={() => void downloadPng()}><Download size={16} /> Download PNG</button>
          <button type="button" className="receipt-secondary receipt-wide" onClick={() => void share()}><Share2 size={16} /> Share receipt</button>
          <button type="button" className="receipt-secondary receipt-wide" onClick={() => void copySummary()}>{copied ? <Check size={16} /> : <Copy size={16} />} {copied ? 'Copied' : 'Copy summary'}</button>
          <p className="receipt-help">In the print dialog choose “Save as PDF” for a PDF file. Check names, dates and amounts against your records before sending — tax and recordkeeping rules vary by location.</p>
        </div>}
        <div className="doc-step-nav">
          <button type="button" disabled={tabs.findIndex(t => t.id === tab) === 0} onClick={() => stepTab(tabs[Math.max(0, tabs.findIndex(t => t.id === tab) - 1)].id)}><ChevronLeft size={16} /> Back</button>
          <span>{tabs.findIndex(t => t.id === tab) + 1} / {tabs.length} · {tabs.find(t => t.id === tab)?.label}</span>
          <button type="button" disabled={tabs.findIndex(t => t.id === tab) === tabs.length - 1} onClick={() => stepTab(tabs[Math.min(tabs.length - 1, tabs.findIndex(t => t.id === tab) + 1)].id)}>Next <ChevronRight size={16} /></button>
        </div>
      </div>
    </div>
    {previewOpen && <div className={'stamp-full-preview preview-' + previewBackground + ' letterhead-full-preview doc-full-preview'} role="dialog" aria-modal="true" aria-label="Full-screen receipt preview">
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
          <button type="button" className="studio-icon-button" aria-label="Close full preview" onClick={() => setPreviewOpen(false)}><X/></button>
        </div>
      </div>
      <div className="stamp-full-art letterhead-full-art doc-full-art" tabIndex={0} aria-label="Scrollable receipt full preview">
        <div className="doc-full-paper" style={{ zoom: previewZoom / 100 } as React.CSSProperties}>{renderPaper(false)}</div>
      </div>
      <p>Press Escape to return to the editor</p>
    </div>}
  </section>
}
