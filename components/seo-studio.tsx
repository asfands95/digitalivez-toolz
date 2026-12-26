'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  Check, ChevronLeft, ChevronRight, ClipboardList, Copy, Download, Expand,
  ExternalLink, Eye, EyeOff, Maximize2, Minimize2, Minus, Plus, Printer,
  QrCode, Redo2, RotateCcw, Save, Share2, ShieldCheck, SlidersHorizontal,
  Trash2, Undo2, X,
} from 'lucide-react'
import type { Tool } from '@/lib/tools'
import { useMobileAppShell } from '@/components/mobile-app-shell'
import {
  buildSeoOutput, CHANGEFREQS, formatUtmValue, parseCsvFirstColumn,
  SCHEMA_TYPES, SEO_DEFAULTS, slugify, validUrl, type SeoSlug,
} from '@/lib/seo-generators'

/**
 * Website & SEO Tools + UTM Link Builder studio (owner standard 2026-12-27).
 * Same shell as calculators/freelancer (PR #99/#102): module-first page,
 * 1108px width, 28/20px gap, blue header + gold accent, 76px rail ->
 * bottom rail in the mobile App view (100dvh, windows initially CLOSED,
 * closable/expandable, Back/Next, Close app), fixed code preview with
 * Hide/Show, symbol-only Full Preview with the letterhead toolbar, and
 * header undo/redo that never closes the panel. Phone header is two rows
 * (PR #103 rule) so actions never overlap the tool name.
 *
 * Relevancy: NO shapes pack and NO watermark — code/link outputs would
 * only be harmed by them (same reasoning as calculators/QR). The complete
 * relevant pack is instead: typed forms + raw editors, presets/examples,
 * validation checks, live syntax-highlighted code preview, copy variants,
 * file download, share, PNG card, print, autosave, saved snapshots,
 * history (UTM recent links), related tools.
 */

export const SEO_STUDIO_ROUTES = [
  '/website-tools/schema-markup-generator',
  '/website-tools/robots-txt-generator',
  '/website-tools/sitemap-xml-generator',
  '/website-tools/llms-txt-generator',
  '/marketing-tools/utm-builder',
]

type Tab = 'build' | 'check' | 'history' | 'export'
type Values = Record<string, string>
type Snapshot = { id: string; label: string; at: number; values: Values }
type CampaignLink = {
  id: string; name: string; source: string; medium: string
  destination: string; generated: string; values?: Values
}

const UTM_HISTORY_KEY = 'digitalivez-utm-recent-links-v1'

const RELATED: Record<SeoSlug, { name: string; route: string }[]> = {
  'schema-markup-generator': [
    { name: 'Robots.txt Generator', route: '/website-tools/robots-txt-generator' },
    { name: 'Sitemap XML Generator', route: '/website-tools/sitemap-xml-generator' },
    { name: 'LLMs.txt Generator', route: '/website-tools/llms-txt-generator' },
    { name: 'UTM Link Builder', route: '/marketing-tools/utm-builder' },
  ],
  'robots-txt-generator': [
    { name: 'Sitemap XML Generator', route: '/website-tools/sitemap-xml-generator' },
    { name: 'Schema Markup Generator', route: '/website-tools/schema-markup-generator' },
    { name: 'LLMs.txt Generator', route: '/website-tools/llms-txt-generator' },
    { name: 'UTM Link Builder', route: '/marketing-tools/utm-builder' },
  ],
  'sitemap-xml-generator': [
    { name: 'Robots.txt Generator', route: '/website-tools/robots-txt-generator' },
    { name: 'Schema Markup Generator', route: '/website-tools/schema-markup-generator' },
    { name: 'LLMs.txt Generator', route: '/website-tools/llms-txt-generator' },
    { name: 'UTM Link Builder', route: '/marketing-tools/utm-builder' },
  ],
  'llms-txt-generator': [
    { name: 'Schema Markup Generator', route: '/website-tools/schema-markup-generator' },
    { name: 'Robots.txt Generator', route: '/website-tools/robots-txt-generator' },
    { name: 'Sitemap XML Generator', route: '/website-tools/sitemap-xml-generator' },
    { name: 'UTM Link Builder', route: '/marketing-tools/utm-builder' },
  ],
  'utm-builder': [
    { name: 'QR Code Generator', route: '/marketing-tools/qr-code-generator' },
    { name: 'Schema Markup Generator', route: '/website-tools/schema-markup-generator' },
    { name: 'Sitemap XML Generator', route: '/website-tools/sitemap-xml-generator' },
    { name: 'Robots.txt Generator', route: '/website-tools/robots-txt-generator' },
  ],
}

const UTM_PRESETS: [string, string, string][] = [
  ['Google Ads', 'google', 'cpc'], ['Facebook Ads', 'facebook', 'paid_social'],
  ['Instagram Ads', 'instagram', 'paid_social'], ['LinkedIn Ads', 'linkedin', 'paid_social'],
  ['TikTok Ads', 'tiktok', 'paid_social'], ['YouTube Ads', 'youtube', 'paid_video'],
  ['X Ads', 'x', 'paid_social'], ['Organic Facebook', 'facebook', 'social'],
  ['Organic Instagram', 'instagram', 'social'], ['Organic LinkedIn', 'linkedin', 'social'],
  ['Organic TikTok', 'tiktok', 'social'], ['Organic YouTube', 'youtube', 'video'],
  ['Pinterest', 'pinterest', 'social'], ['Email', 'email', 'email'],
  ['Newsletter', 'newsletter', 'email'], ['QR Code', 'qr_code', 'qr'],
  ['Affiliate', 'partner', 'affiliate'], ['Threads', 'threads', 'social'],
  ['WhatsApp', 'whatsapp', 'social'], ['Bing Ads', 'bing', 'cpc'],
]

const EXAMPLES: Record<SeoSlug, { label: string; values: Values }[]> = {
  'schema-markup-generator': [
    { label: 'Organization example', values: { type: 'Organization', name: 'Example Studio', url: 'https://example.com', description: 'Example Studio builds websites for small businesses.', logo: 'https://example.com/logo.png', email: 'hello@example.com', sameAs: 'https://www.facebook.com/example\nhttps://www.linkedin.com/company/example' } },
    { label: 'Article example', values: { type: 'Article', name: 'How to Price Your Services', url: 'https://example.com/blog/pricing', description: 'A practical guide to pricing freelance services.', author: 'Jane Example', publisher: 'Example Studio', datePublished: '2026-12-01', image: 'https://example.com/images/pricing.jpg' } },
    { label: 'Product example', values: { type: 'Product', name: 'Example Widget', url: 'https://example.com/products/widget', description: 'A durable example widget.', image: 'https://example.com/images/widget.jpg', brand: 'Example', price: '49.99', currency: 'USD', sku: 'WID-001' } },
    { label: 'Local business example', values: { type: 'LocalBusiness', name: 'Example Bakery', url: 'https://example.com', telephone: '+1-555-0100', street: '123 Main St', city: 'Austin', region: 'TX', postal: '78701', country: 'US', priceRange: '$$', openingHours: 'Mo-Fr 08:00-18:00\nSa 09:00-14:00' } },
    { label: 'FAQ example', values: { type: 'FAQPage', faq: 'What are your hours? | We are open Monday to Friday, 9am to 5pm.\nDo you offer refunds? | Yes, within 30 days of purchase.' } },
  ],
  'robots-txt-generator': [
    { label: 'Allow everything', values: { rules: 'User-agent: *\nAllow: /' } },
    { label: 'Block private paths', values: { rules: 'User-agent: *\nDisallow: /admin/\nDisallow: /private/\nDisallow: /cart/\nDisallow: /checkout/' } },
    { label: 'WordPress-style', values: { rules: 'User-agent: *\nDisallow: /wp-admin/\nAllow: /wp-admin/admin-ajax.php\nDisallow: /?s=\nDisallow: /search/' } },
    { label: 'Block AI crawlers', values: { rules: 'User-agent: GPTBot\nDisallow: /\n\nUser-agent: CCBot\nDisallow: /\n\nUser-agent: Google-Extended\nDisallow: /\n\nUser-agent: *\nAllow: /' } },
    { label: 'Staging: block all', values: { rules: 'User-agent: *\nDisallow: /' } },
    { label: 'Slow a bot down', values: { rules: 'User-agent: *\nDisallow: /admin/\nCrawl-delay: 10' } },
  ],
  'sitemap-xml-generator': [
    { label: 'Small site example', values: { urls: 'https://example.com/\nhttps://example.com/about\nhttps://example.com/services\nhttps://example.com/blog\nhttps://example.com/contact', priority: '0.8', changefreq: 'weekly', includePriority: '1', includeChangefreq: '1' } },
    { label: 'Per-page priorities', values: { urls: 'https://example.com/ | 1.0 | daily\nhttps://example.com/pricing | 0.9 | weekly\nhttps://example.com/blog/first-post | 0.6 | monthly | 2026-12-01', includePriority: '1' } },
    { label: 'Paths + base URL', values: { baseUrl: 'https://example.com', urls: '/\n/about\n/services/web-design\n/contact' } },
  ],
  'llms-txt-generator': [
    { label: 'Small business example', values: { name: 'Example Studio', url: 'https://example.com', description: 'Example Studio builds fast websites and online stores for small businesses.', purpose: 'Help small businesses get a professional website that brings enquiries, without agency prices.', pages: 'Services | https://example.com/services | Website and store packages\nPricing | https://example.com/pricing | Fixed-price packages\nContact | https://example.com/contact | Start a project', resources: 'Blog | https://example.com/blog | Practical website advice' } },
    { label: 'Docs site example', values: { name: 'Example Docs', url: 'https://docs.example.com', description: 'Documentation for the Example platform: guides, API reference and tutorials.', pages: 'Getting started | https://docs.example.com/start | Install and first steps\nAPI reference | https://docs.example.com/api | Endpoints and examples', optional: 'Changelog | https://docs.example.com/changelog | Release notes' } },
  ],
  'utm-builder': [
    { label: 'Newsletter example', values: { url: 'https://example.com/landing-page', source: 'newsletter', medium: 'email', campaign: 'spring-sale', content: 'header-link' } },
    { label: 'Instagram example', values: { url: 'https://example.com/shop', source: 'instagram', medium: 'paid_social', campaign: 'black-friday-2026', content: 'video-ad-1' } },
    { label: 'QR poster example', values: { url: 'https://example.com/menu', source: 'qr_code', medium: 'qr', campaign: 'shop-window-poster' } },
  ],
}

const sameValues = (a: Values, b: Values) => JSON.stringify(a) === JSON.stringify(b)

/** Lightweight syntax highlighting for the code preview (display only). */
function highlightLine(line: string, slug: SeoSlug, key: number) {
  const patterns: [RegExp, string][] = slug === 'schema-markup-generator'
    ? [[/("(?:[^"\\]|\\.)*")(\s*:)?/g, 'key']]
    : slug === 'sitemap-xml-generator'
      ? [[/(<\/?[A-Za-z][^>\s]*|\/?>)/g, 'tag'], [/(\b[a-z]+="[^"]*")/g, 'attr']]
      : slug === 'robots-txt-generator'
        ? [[/^([A-Za-z-]+)(:)/g, 'key'], [/(#.*)$/g, 'comment']]
        : slug === 'llms-txt-generator'
          ? [[/^(#{1,3}\s.*)$/g, 'tag'], [/(\[[^\]]*\]\([^)]*\))/g, 'attr'], [/^(>.*)$/g, 'comment']]
          : [[/([?&][a-z_]+=)/g, 'key']]
  let parts: (string | { text: string; cls: string })[] = [line]
  for (const [pattern, cls] of patterns) {
    const next: typeof parts = []
    for (const part of parts) {
      if (typeof part !== 'string') { next.push(part); continue }
      let last = 0
      for (const match of part.matchAll(pattern)) {
        const index = match.index ?? 0
        if (index > last) next.push(part.slice(last, index))
        next.push({ text: match[0], cls })
        last = index + match[0].length
      }
      if (last < part.length) next.push(part.slice(last))
    }
    parts = next
  }
  return (
    <span className="seo-code-line" key={key}>
      <i>{key + 1}</i>
      <code>{parts.map((part, index) => typeof part === 'string'
        ? <span key={index}>{part}</span>
        : <span key={index} className={`seo-tok-${part.cls}`}>{part.text}</span>)}</code>
    </span>
  )
}

export function SeoStudio({ tool }: { tool: Tool }) {
  const slug = tool.route.split('/').pop() as SeoSlug
  const defaults = SEO_DEFAULTS[slug]
  const storageKey = `digitalivez-seo-studio-${slug}`
  const snapshotsKey = `digitalivez-seo-snapshots-${slug}`

  const [values, setValues] = useState<Values>({ ...defaults })
  const [tab, setTab] = useState<Tab>('build')
  const [appOpen, setAppOpen] = useState(false)
  // Owner 2026-12-26: mobile App view starts with the control window CLOSED
  // (preview + bottom rail only); tapping a rail option opens it.
  const [panelOpen, setPanelOpen] = useState(true)
  const [panelExpanded, setPanelExpanded] = useState(false)
  const [previewCollapsed, setPreviewCollapsed] = useState(false)
  const [fullPreviewOpen, setFullPreviewOpen] = useState(false)
  const [previewBackground, setPreviewBackground] = useState<'checkerboard' | 'white' | 'contrast'>('contrast')
  const [previewZoom, setPreviewZoom] = useState(100)
  const [copied, setCopied] = useState('')
  const [notice, setNotice] = useState('')
  const [restored, setRestored] = useState(false)
  const [snapshots, setSnapshots] = useState<Snapshot[]>([])
  const [historyEnabled, setHistoryEnabled] = useState(false)
  const [history, setHistory] = useState<CampaignLink[]>([])
  const [past, setPast] = useState<Values[]>([])
  const [future, setFuture] = useState<Values[]>([])
  const [historyPending, setHistoryPending] = useState(false)
  const historyBaseRef = useRef<Values | null>(null)
  const pendingRef = useRef<Values | null>(null)
  const restoringRef = useRef(false)
  const qrMountRef = useRef<HTMLDivElement | null>(null)
  const qrInstanceRef = useRef<{ download: (options: { name: string; extension: string }) => Promise<void> } | null>(null)

  useEffect(() => {
    if (window.matchMedia('(max-width: 900px)').matches) { setAppOpen(true); setPanelOpen(false) }
  }, [])
  useMobileAppShell(appOpen, tab, '.calc-controls')

  // Autosave / restore (this browser only).
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(storageKey)
      if (saved) {
        const parsed = JSON.parse(saved) as Record<string, unknown>
        const next: Values = { ...defaults }
        for (const key of Object.keys(defaults)) {
          if (typeof parsed[key] === 'string') next[key] = (parsed[key] as string).slice(0, 200000)
        }
        setValues(next)
      }
      const savedSnapshots = window.localStorage.getItem(snapshotsKey)
      if (savedSnapshots) {
        const parsed = JSON.parse(savedSnapshots) as Snapshot[]
        if (Array.isArray(parsed)) setSnapshots(parsed.filter(item => item && typeof item.id === 'string' && item.values).slice(0, 12))
      }
    } catch { /* a damaged draft must never block the tool */ }
    setRestored(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (!restored) return
    const timer = window.setTimeout(() => {
      try { window.localStorage.setItem(storageKey, JSON.stringify(values)) } catch { /* storage unavailable */ }
    }, 350)
    return () => window.clearTimeout(timer)
  }, [restored, values, storageKey])

  // UTM recent links (existing storage key/format preserved).
  useEffect(() => {
    if (slug !== 'utm-builder' || !historyEnabled) return
    try {
      const parsed: unknown = JSON.parse(window.localStorage.getItem(UTM_HISTORY_KEY) || '[]')
      setHistory(Array.isArray(parsed)
        ? (parsed as CampaignLink[]).filter(link => link && typeof link.generated === 'string').slice(0, 10)
        : [])
    } catch { setNotice('This browser does not allow local storage, so recent links cannot be saved here.') }
  }, [slug, historyEnabled])

  const output = useMemo(() => buildSeoOutput(slug, values), [slug, values])

  // UTM QR preview (relevant: printed campaign links). Local rendering only.
  useEffect(() => {
    if (slug !== 'utm-builder' || !output.ready || !qrMountRef.current) return
    let active = true
    void import('qr-code-styling').then(({ default: QRCode }) => {
      if (!active || !qrMountRef.current) return
      qrMountRef.current.replaceChildren()
      const instance = new QRCode({
        width: 180, height: 180, type: 'canvas', data: output.text, margin: 8,
        qrOptions: { errorCorrectionLevel: 'M' },
        dotsOptions: { type: 'rounded', color: '#142338' },
        cornersSquareOptions: { type: 'extra-rounded', color: '#142338' },
        backgroundOptions: { color: '#ffffff' },
      })
      instance.append(qrMountRef.current)
      qrInstanceRef.current = instance as unknown as typeof qrInstanceRef.current
    }).catch(() => { /* QR is an extra; the link itself still works */ })
    return () => { active = false }
  }, [slug, output.ready, output.text, tab])

  // Undo/redo coalesces typing bursts into one step (~600ms idle), like the
  // calculator studio. It never touches panel/app state.
  useEffect(() => {
    if (!restored) return
    if (restoringRef.current) {
      restoringRef.current = false
      historyBaseRef.current = values
      pendingRef.current = null
      setHistoryPending(false)
      return
    }
    if (!historyBaseRef.current) { historyBaseRef.current = values; return }
    if (sameValues(values, historyBaseRef.current)) { pendingRef.current = null; setHistoryPending(false); return }
    pendingRef.current = values
    setHistoryPending(true)
    const timer = window.setTimeout(() => {
      const next = pendingRef.current
      const base = historyBaseRef.current
      pendingRef.current = null
      setHistoryPending(false)
      if (!next || !base || sameValues(next, base)) return
      setPast(current => [...current.slice(-49), base])
      setFuture([])
      historyBaseRef.current = next
    }, 600)
    return () => window.clearTimeout(timer)
  }, [restored, values])

  const applyValues = (next: Values) => {
    restoringRef.current = true
    historyBaseRef.current = next
    pendingRef.current = null
    setHistoryPending(false)
    setValues(next)
  }
  const undo = () => {
    const pending = pendingRef.current
    const base = historyBaseRef.current
    if (pending && base && !sameValues(pending, base)) {
      setFuture(current => [pending, ...current].slice(0, 50))
      applyValues(base)
      return
    }
    if (!past.length) return
    const target = past[past.length - 1]
    setPast(past.slice(0, -1))
    setFuture(current => [base ?? values, ...current].slice(0, 50))
    applyValues(target)
  }
  const redo = () => {
    if (!future.length || pendingRef.current) return
    const target = future[0]
    setFuture(future.slice(1))
    setPast(current => [...current.slice(-49), historyBaseRef.current ?? values])
    applyValues(target)
  }

  useEffect(() => {
    if (!fullPreviewOpen) return
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setFullPreviewOpen(false) }
    document.addEventListener('keydown', onKeyDown)
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKeyDown); document.body.style.overflow = previous }
  }, [fullPreviewOpen])

  const setValue = (key: string, value: string) => {
    setValues(current => ({ ...current, [key]: value }))
    setNotice('')
  }
  const reset = () => { setValues({ ...defaults }); setNotice('Reset to defaults.') }
  const loadExample = (example: { label: string; values: Values }) => {
    setValues({ ...defaults, ...example.values })
    setNotice(`Loaded: ${example.label}. Replace the example details with your own before publishing.`)
  }

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key); window.setTimeout(() => setCopied(''), 1600)
    } catch { setNotice('Copy was blocked by the browser — select the preview text instead.') }
  }
  const downloadText = (filename: string, text: string, mime = 'text/plain') => {
    const blob = new Blob([text], { type: `${mime};charset=utf-8` })
    const link = document.createElement('a')
    link.download = filename
    link.href = URL.createObjectURL(blob)
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(link.href), 4000)
    setNotice(`Downloaded ${filename}.`)
  }
  const share = async () => {
    const url = `https://tools.digitalivez.com${tool.route}`
    if (navigator.share) {
      try { await navigator.share({ title: tool.name, text: output.summary, url }); return } catch { /* user cancelled */ }
    }
    await copyText('share', `${output.summary} ${url}`)
    setNotice('Share text + link copied.')
  }
  const downloadPng = () => {
    const canvas = document.createElement('canvas')
    canvas.width = 1200; canvas.height = 820
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 1200, 820)
    ctx.fillStyle = '#142338'; ctx.fillRect(0, 0, 1200, 130)
    ctx.fillStyle = '#c4a46c'; ctx.fillRect(0, 130, 1200, 6)
    ctx.fillStyle = '#ffffff'; ctx.font = '700 40px Arial'; ctx.fillText(tool.name, 56, 62)
    ctx.fillStyle = '#d7e0ec'; ctx.font = '24px Arial'; ctx.fillText('Free browser tool · tools.digitalivez.com', 56, 100)
    ctx.fillStyle = '#142338'; ctx.font = '800 44px Arial'
    ctx.fillText(output.headline.slice(0, 42), 56, 205)
    ctx.fillStyle = '#425b50'; ctx.font = '25px Arial'
    const words = output.detail.split(' ')
    let line = ''; let y = 252
    for (const word of words) {
      if (ctx.measureText(`${line} ${word}`).width > 1080 && line) { ctx.fillText(line, 56, y); y += 34; line = word }
      else line = line ? `${line} ${word}` : word
    }
    if (line) { ctx.fillText(line, 56, y); y += 48 }
    ctx.font = '21px monospace'; ctx.fillStyle = '#263d54'
    for (const codeLine of output.text.split('\n').slice(0, 11)) {
      ctx.fillText(codeLine.slice(0, 86), 56, y); y += 30
      if (y > 740) break
    }
    ctx.fillStyle = '#8b979c'; ctx.font = '22px Arial'
    ctx.fillText('Generated in your browser with Digitalivez Tools.', 56, 782)
    const link = document.createElement('a')
    link.download = `${slug}-card.png`
    link.href = canvas.toDataURL('image/png')
    link.click()
  }

  const saveSnapshot = () => {
    const label = `${tool.name.replace(/ Generator| Builder/g, '')} · ${new Date().toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`
    const next = [{ id: `${Date.now()}`, label, at: Date.now(), values: { ...values } }, ...snapshots].slice(0, 12)
    setSnapshots(next)
    try { window.localStorage.setItem(snapshotsKey, JSON.stringify(next)) } catch { /* ignore */ }
    setNotice('Snapshot saved on this device.')
  }
  const deleteSnapshot = (id: string) => {
    const next = snapshots.filter(item => item.id !== id)
    setSnapshots(next)
    try { window.localStorage.setItem(snapshotsKey, JSON.stringify(next)) } catch { /* ignore */ }
  }

  const saveCampaignLink = () => {
    if (!historyEnabled || !output.ready) return
    const item: CampaignLink = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: formatUtmValue(values.campaign ?? '', values.lowercase === '1', values.hyphens === '1'),
      source: formatUtmValue(values.source ?? '', values.lowercase === '1', values.hyphens === '1'),
      medium: formatUtmValue(values.medium ?? '', values.lowercase === '1', values.hyphens === '1'),
      destination: (values.url ?? '').trim(),
      generated: output.text,
      values: { ...values },
    }
    const updated = [item, ...history.filter(link => link.generated !== output.text)].slice(0, 10)
    try {
      window.localStorage.setItem(UTM_HISTORY_KEY, JSON.stringify(updated))
      setHistory(updated)
      setNotice('Campaign URL saved on this device.')
    } catch { setNotice('This browser does not allow local storage, so recent links cannot be saved here.') }
  }

  const importSitemapFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    if (file.size > 5 * 1024 * 1024) { setNotice('Choose a CSV or TXT file under 5 MB.'); input.value = ''; return }
    try {
      const text = await file.text()
      const urls = /\.csv$/i.test(file.name) ? parseCsvFirstColumn(text) : text.split(/\r?\n/).map(item => item.trim()).filter(Boolean)
      setValues(current => ({
        ...current,
        urls: [...(current.urls ?? '').split(/\r?\n/).map(item => item.trim()).filter(Boolean), ...urls].join('\n'),
      }))
      setNotice(`${urls.length} URL entr${urls.length === 1 ? 'y' : 'ies'} imported from ${file.name}.`)
    } catch { setNotice('The selected file could not be read.') }
    input.value = ''
  }

  const tabs: { id: Tab; label: string; icon: typeof SlidersHorizontal }[] = [
    { id: 'build', label: 'Build', icon: SlidersHorizontal },
    { id: 'check', label: 'Check', icon: ShieldCheck },
    { id: 'history', label: 'History', icon: ClipboardList },
    { id: 'export', label: 'Export', icon: Share2 },
  ]
  const tabIndex = Math.max(0, tabs.findIndex(item => item.id === tab))
  const goStep = (direction: number) => {
    setPanelOpen(true)
    setTab(tabs[Math.min(tabs.length - 1, Math.max(0, tabIndex + direction))].id)
  }
  const selectTab = (id: Tab) => {
    if (id === tab && panelOpen) { setPanelOpen(false); setPanelExpanded(false) }
    else { setTab(id); setPanelOpen(true) }
  }
  const openFullPreview = () => { setPreviewBackground('contrast'); setPreviewZoom(100); setFullPreviewOpen(true) }

  const field = (key: string, label: string, options: {
    type?: string; placeholder?: string; hint?: string; maxLength?: number; inputMode?: 'url' | 'email' | 'tel' | 'decimal'
  } = {}) => (
    <label className="calc-field seo-field" key={key}>
      <span>{label}</span>
      <input
        className="seo-input" type={options.type ?? 'text'} inputMode={options.inputMode}
        placeholder={options.placeholder} maxLength={options.maxLength}
        value={values[key] ?? ''} aria-label={label}
        onChange={event => setValue(key, event.target.value)}
      />
      {options.hint ? <small>{options.hint}</small> : null}
    </label>
  )
  const area = (key: string, label: string, options: { rows?: number; placeholder?: string; hint?: string; maxLength?: number } = {}) => (
    <label className="calc-field seo-field" key={key}>
      <span>{label}</span>
      <textarea
        className="seo-textarea" rows={options.rows ?? 4} placeholder={options.placeholder}
        maxLength={options.maxLength} spellCheck={false}
        value={values[key] ?? ''} aria-label={label}
        onChange={event => setValue(key, event.target.value)}
      />
      {options.hint ? <small>{options.hint}</small> : null}
    </label>
  )
  const select = (key: string, label: string, options: { value: string; label: string }[], hint?: string) => (
    <label className="calc-field seo-field" key={key}>
      <span>{label}</span>
      <select value={values[key] ?? ''} aria-label={label} onChange={event => setValue(key, event.target.value)}>
        {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      {hint ? <small>{hint}</small> : null}
    </label>
  )
  const toggle = (key: string, label: string, hint?: string) => (
    <label className="seo-toggle" key={key}>
      <input type="checkbox" checked={values[key] === '1'} onChange={event => setValue(key, event.target.checked ? '1' : '')} />
      <span><strong>{label}</strong>{hint ? <small>{hint}</small> : null}</span>
    </label>
  )
  const group = (title: string) => <div className="calc-group-title" key={title}>{title}</div>

  const examplesRow = (
    <>
      <div className="calc-group-title">Presets &amp; examples</div>
      <div className="calc-presets" aria-label="Presets and examples">
        {EXAMPLES[slug].map(example => (
          <button type="button" key={example.label} onClick={() => loadExample(example)}>{example.label}</button>
        ))}
      </div>
    </>
  )

  const schemaBuild = () => {
    const type = values.type || 'Organization'
    const isArticle = type === 'Article' || type === 'BlogPosting'
    return (
      <>
        {select('type', 'Schema type', SCHEMA_TYPES.map(item => ({ value: item, label: item })), 'Pick the type that matches the page. Only fields for that type are shown.')}
        {type !== 'FAQPage' && type !== 'BreadcrumbList' ? (
          <>
            {field('name', isArticle ? 'Article headline' : type === 'JobPosting' ? 'Job title' : 'Name', { placeholder: 'Use the exact name shown on your website', maxLength: 200 })}
            {field('url', 'Website or page URL', { type: 'url', inputMode: 'url', placeholder: 'https://example.com' })}
            {area('description', type === 'JobPosting' ? 'Full job description' : 'Description', { rows: 3, placeholder: 'A concise, accurate description', maxLength: 5000 })}
          </>
        ) : null}
        {isArticle ? (
          <>
            {field('author', 'Author name', { maxLength: 200 })}
            {field('publisher', 'Publisher organization', { maxLength: 200 })}
            {field('datePublished', 'Publication date', { type: 'date' })}
            {field('dateModified', 'Last modified date', { type: 'date' })}
          </>
        ) : null}
        {['Article', 'BlogPosting', 'Product', 'LocalBusiness', 'Event', 'VideoObject', 'HowTo'].includes(type)
          ? field('image', type === 'Product' ? 'Product image URL' : type === 'VideoObject' ? 'Thumbnail image URL' : 'Image URL (optional)', { type: 'url', inputMode: 'url', placeholder: 'https://example.com/image.jpg' })
          : null}
        {['Organization', 'LocalBusiness', 'WebSite'].includes(type)
          ? field('logo', 'Logo URL (optional)', { type: 'url', inputMode: 'url', placeholder: 'https://example.com/logo.png' })
          : null}
        {type === 'WebSite' ? field('searchTarget', 'Site search URL template (optional)', { placeholder: 'https://example.com/search?q={search_term_string}', hint: 'Adds a SearchAction. Keep {search_term_string} exactly as shown.' }) : null}
        {type === 'Product' ? (
          <>
            {field('brand', 'Brand (optional)', { maxLength: 200 })}
            {field('sku', 'SKU (optional)', { maxLength: 100 })}
            {field('price', 'Price', { type: 'number', inputMode: 'decimal', placeholder: '49.99' })}
            {field('currency', 'Currency (ISO 4217)', { placeholder: 'USD', maxLength: 3 })}
            {select('availability', 'Availability', ['InStock', 'OutOfStock', 'PreOrder', 'BackOrder', 'Discontinued'].map(item => ({ value: `https://schema.org/${item}`, label: item.replace(/([A-Z])/g, ' $1').trim() })))}
          </>
        ) : null}
        {type === 'LocalBusiness' || type === 'Organization' || type === 'Person' ? (
          <>
            {group('Contact & address')}
            {field('telephone', 'Telephone (optional)', { type: 'tel', inputMode: 'tel', maxLength: 40 })}
            {field('email', 'Email (optional)', { type: 'email', inputMode: 'email', maxLength: 200 })}
          </>
        ) : null}
        {type === 'LocalBusiness' || type === 'Organization' ? (
          <>
            {field('street', 'Street address (optional)', { maxLength: 200 })}
            {field('city', 'City (optional)', { maxLength: 100 })}
            {field('region', 'Region / state (optional)', { maxLength: 100 })}
            {field('postal', 'Postal code (optional)', { maxLength: 30 })}
            {field('country', 'Country (optional)', { placeholder: 'US, GB, PK…', maxLength: 60 })}
          </>
        ) : null}
        {type === 'LocalBusiness' ? (
          <>
            {field('lat', 'Latitude (optional)', { type: 'number', inputMode: 'decimal', placeholder: '30.2672' })}
            {field('lng', 'Longitude (optional)', { type: 'number', inputMode: 'decimal', placeholder: '-97.7431' })}
            {field('priceRange', 'Price range (optional)', { placeholder: '$$', maxLength: 20 })}
            {area('openingHours', 'Opening hours (one per line)', { rows: 3, placeholder: 'Mo-Fr 08:00-18:00\nSa 09:00-14:00' })}
          </>
        ) : null}
        {type === 'Person' ? (
          <>
            {field('jobTitle', 'Job title (optional)', { maxLength: 200 })}
            {field('worksFor', 'Works for (optional)', { maxLength: 200 })}
          </>
        ) : null}
        {type === 'Service' ? (
          <>
            {field('serviceType', 'Service type (optional)', { placeholder: 'Consulting', maxLength: 200 })}
            {field('provider', 'Provider organization (optional)', { maxLength: 200 })}
            {field('areaServed', 'Area served (optional)', { placeholder: 'Karachi, Pakistan', maxLength: 200 })}
          </>
        ) : null}
        {type === 'Event' ? (
          <>
            {field('eventStart', 'Start date & time', { type: 'datetime-local' })}
            {field('eventEnd', 'End date & time (optional)', { type: 'datetime-local' })}
            {field('eventLocation', 'Location name', { placeholder: 'Example Hall, Austin — or Online', maxLength: 200 })}
          </>
        ) : null}
        {type === 'JobPosting' ? (
          <>
            {field('provider', 'Hiring organization', { maxLength: 200 })}
            {field('eventLocation', 'Job location (city)', { placeholder: 'Karachi', maxLength: 200 })}
            {field('datePublished', 'Date posted', { type: 'date' })}
            {field('validThrough', 'Valid through (optional)', { type: 'date' })}
            {select('employmentType', 'Employment type', ['FULL_TIME', 'PART_TIME', 'CONTRACTOR', 'TEMPORARY', 'INTERN', 'VOLUNTEER', 'PER_DIEM', 'OTHER'].map(item => ({ value: item, label: item.replace('_', ' ').toLowerCase() })))}
            {field('salary', 'Monthly salary (optional)', { type: 'number', inputMode: 'decimal', placeholder: '150000' })}
            {field('salaryCurrency', 'Salary currency', { placeholder: 'PKR', maxLength: 3 })}
          </>
        ) : null}
        {type === 'VideoObject' ? (
          <>
            {field('uploadDate', 'Upload date', { type: 'date' })}
            {field('duration', 'Duration (ISO 8601, optional)', { placeholder: 'PT5M30S', hint: 'PT + hours/minutes/seconds, e.g. PT1H2M for 1 hour 2 minutes.' })}
            {field('contentUrl', 'Video file URL (optional)', { type: 'url', inputMode: 'url', placeholder: 'https://example.com/video.mp4' })}
          </>
        ) : null}
        {type === 'FAQPage' ? area('faq', 'Questions & answers (one per line: Question | Answer)', { rows: 7, placeholder: 'What are your hours? | We are open Monday to Friday.', maxLength: 10000, hint: 'Only FAQs visible on the page, in the same wording.' }) : null}
        {type === 'BreadcrumbList' ? area('breadcrumbs', 'Breadcrumbs (one per line: Label | absolute URL)', { rows: 6, placeholder: 'Home | https://example.com/\nProducts | https://example.com/products/', maxLength: 5000 }) : null}
        {type === 'HowTo' ? area('steps', 'Steps (one per line: Step title | Step detail)', { rows: 7, placeholder: 'Gather materials | You will need…\nMix and apply | …', maxLength: 10000 }) : null}
        {['Organization', 'LocalBusiness', 'Person', 'WebSite'].includes(type)
          ? area('sameAs', 'Profile URLs — sameAs (one per line, optional)', { rows: 3, placeholder: 'https://www.facebook.com/yourpage\nhttps://www.linkedin.com/company/you' })
          : null}
        {['Product', 'LocalBusiness', 'Service', 'Event'].includes(type) ? (
          <>
            {group('Rating (only genuine, visible reviews)')}
            {field('ratingValue', 'Average rating 0–5 (optional)', { type: 'number', inputMode: 'decimal', placeholder: '4.8' })}
            {field('reviewCount', 'Review count (optional)', { type: 'number', inputMode: 'decimal', placeholder: '127' })}
          </>
        ) : null}
      </>
    )
  }

  const robotsBuild = () => (
    <>
      {area('rules', 'Robots rules', { rows: 9, maxLength: 20000, hint: 'One directive per line. # starts a comment. Paths start with /; * is a wildcard and $ anchors the end.' })}
      {group('Quick-add a rule')}
      <div className="seo-quick-add">
        <input className="seo-input" id="seo-robots-agent" placeholder="User-agent (e.g. * or Googlebot)" aria-label="Quick-add user-agent" defaultValue="*" />
        <select id="seo-robots-directive" aria-label="Quick-add directive" defaultValue="Disallow">
          <option>Disallow</option><option>Allow</option><option>Crawl-delay</option>
        </select>
        <input className="seo-input" id="seo-robots-path" placeholder="Path (e.g. /admin/) or seconds" aria-label="Quick-add path" />
        <button
          type="button" className="calc-secondary-btn"
          onClick={() => {
            const agent = (document.getElementById('seo-robots-agent') as HTMLInputElement | null)?.value.trim() || '*'
            const directive = (document.getElementById('seo-robots-directive') as HTMLSelectElement | null)?.value || 'Disallow'
            const path = (document.getElementById('seo-robots-path') as HTMLInputElement | null)?.value.trim() || ''
            if (!path) { setNotice('Enter a path (or crawl-delay seconds) to add.'); return }
            if (directive === 'Crawl-delay' && !/^\d+(\.\d+)?$/.test(path)) {
              setNotice('Crawl-delay needs a number of seconds, e.g. 10.'); return
            }
            const rulePath = directive === 'Crawl-delay' || path.startsWith('/') || path.startsWith('*') ? path : `/${path}`
            const current = (values.rules ?? '').trim()
            const ruleLines = current ? current.split(/\r?\n/) : []
            // Insert inside the matching User-agent group (after its last
            // rule), never at the end of the file where a later group would
            // silently own the new rule.
            let insertAt = -1
            for (let index = 0; index < ruleLines.length; index += 1) {
              const agentMatch = /^\s*user-agent\s*:\s*(.+)$/i.exec(ruleLines[index])
              if (agentMatch && agentMatch[1].trim().toLowerCase() === agent.toLowerCase()) {
                insertAt = index + 1
                while (insertAt < ruleLines.length
                  && !/^\s*user-agent\s*:/i.test(ruleLines[insertAt])
                  && ruleLines[insertAt].trim() !== '') insertAt += 1
                break
              }
            }
            const next = insertAt >= 0
              ? [...ruleLines.slice(0, insertAt), `${directive}: ${rulePath}`, ...ruleLines.slice(insertAt)].join('\n')
              : `${current ? `${current}\n\n` : ''}User-agent: ${agent}\n${directive}: ${rulePath}`
            setValue('rules', next)
            setNotice(`Added ${directive}: ${rulePath} for ${agent}.`)
          }}
        >Add rule</button>
      </div>
      {area('sitemaps', 'Sitemap URLs (one per line, optional)', { rows: 3, placeholder: 'https://example.com/sitemap.xml', hint: 'Added as Sitemap: lines at the end of the file.' })}
      {group('Test your rules')}
      {field('testAgent', 'Test user-agent', { placeholder: 'Googlebot', maxLength: 128 })}
      {area('testPaths', 'Test paths (one per line)', { rows: 4, placeholder: '/admin/settings\n/products/widget\n/search?q=shoes', hint: 'Verdicts appear in Check and under the preview stats. Most-specific rule wins; Allow wins ties.' })}
    </>
  )

  const sitemapBuild = () => (
    <>
      {area('urls', 'Page URLs (one per line)', {
        rows: 9, maxLength: 2000000, placeholder: 'https://example.com/\nhttps://example.com/about',
        hint: 'Optional per-page overrides: URL | priority | changefreq | lastmod (YYYY-MM-DD). Duplicates and invalid lines are reported in Check.',
      })}
      <label className="calc-field seo-field">
        <span>Import URLs (CSV first column, or TXT list)</span>
        <input className="seo-input" type="file" accept=".csv,.txt,text/csv,text/plain" aria-label="Import URL file" onChange={importSitemapFile} />
        <small>Read locally in your browser, up to 5 MB. Nothing is uploaded.</small>
      </label>
      {field('baseUrl', 'Base URL for relative paths (optional)', { type: 'url', inputMode: 'url', placeholder: 'https://example.com', hint: 'Lets you paste paths like /about (site root) or post-1 (inside the base folder) and have them completed.' })}
      {group('Defaults for every URL')}
      {field('lastmod', 'Last modified date (optional, shared)', { type: 'date', hint: 'Use the real last-change date; per-page dates override it.' })}
      <label className="calc-field seo-field">
        <span>Priority: {values.priority || '0.8'}</span>
        <input
          className="calc-slider" type="range" min="0" max="1" step="0.1"
          value={Number(values.priority) || 0} aria-label="Priority slider"
          onChange={event => setValue('priority', event.target.value)}
        />
        <small>0.0–1.0 relative importance. Google largely ignores it; keep it honest.</small>
      </label>
      {select('changefreq', 'Change frequency', CHANGEFREQS.map(item => ({ value: item, label: item })))}
      {toggle('includePriority', 'Include priority', 'Adds <priority> to every URL without an override.')}
      {toggle('includeChangefreq', 'Include changefreq', 'Adds <changefreq> to every URL without an override.')}
      {group('Cleanup')}
      {toggle('stripTracking', 'Strip tracking parameters', 'Removes utm_*, gclid, fbclid so canonical pages are listed.')}
      {toggle('sortUrls', 'Sort URLs A–Z')}
      {toggle('forceHttps', 'Force https', 'Rewrites http:// URLs to https://. Only if your site serves https.')}
    </>
  )

  const llmsBuild = () => (
    <>
      {field('name', 'Website name', { placeholder: 'Example Studio', maxLength: 200 })}
      {field('url', 'Website URL (optional)', { type: 'url', inputMode: 'url', placeholder: 'https://example.com' })}
      {area('description', 'Website description', { rows: 3, placeholder: 'What visitors can find on this website, in one or two sentences', maxLength: 1000, hint: 'Becomes the > blockquote summary at the top of llms.txt.' })}
      {area('purpose', 'Main purpose (optional)', { rows: 3, placeholder: 'Describe the website purpose accurately', maxLength: 2000 })}
      {area('pages', 'Important pages (Title | URL | description)', { rows: 5, placeholder: 'Services | https://example.com/services | What we offer\nPricing | https://example.com/pricing | Packages and prices', hint: 'URL | description also works. Only public pages you want quoted.' })}
      {area('resources', 'Resources (Title | URL | description)', { rows: 4, placeholder: 'Documentation | https://example.com/docs | Guides and reference' })}
      {area('optional', 'Optional pages (Title | URL | description)', { rows: 3, placeholder: 'Changelog | https://example.com/changelog | Release notes', hint: 'The llms.txt convention: secondary links AI tools may skip.' })}
      {area('custom', 'Extra Markdown sections (optional)', { rows: 4, placeholder: '## Notes\n\nAnything else AI tools should know, in Markdown.' })}
    </>
  )

  const utmBuild = () => (
    <>
      <div className="calc-group-title">Campaign platform presets</div>
      <div className="calc-presets" aria-label="Campaign platform presets">
        {UTM_PRESETS.map(([name, source, medium]) => (
          <button
            type="button" key={name}
            className={values.source === source && values.medium === medium ? 'is-selected' : ''}
            onClick={() => { setValues(current => ({ ...current, source, medium })); setNotice(`Preset applied: ${name} (${source} / ${medium}). Edit freely.`) }}
          >{name}</button>
        ))}
      </div>
      {field('url', 'Website URL *', { type: 'url', inputMode: 'url', placeholder: 'https://example.com/landing-page', hint: 'The full page address visitors should land on. Existing non-UTM parameters are preserved.' })}
      {field('source', 'Campaign source * (utm_source)', { placeholder: 'instagram', hint: 'Where traffic comes from: a platform or publisher.' })}
      {field('medium', 'Campaign medium * (utm_medium)', { placeholder: 'paid_social', hint: 'Channel type: email, social, cpc, qr…' })}
      {field('campaign', 'Campaign name * (utm_campaign)', { placeholder: 'black-friday-2026', hint: 'A concise, consistent name for this promotion.' })}
      <div className="seo-inline-actions">
        <button type="button" className="calc-apply-btn" onClick={() => setValue('campaign', slugify(values.campaign ?? ''))}>Slugify campaign</button>
        <button
          type="button" className="calc-apply-btn"
          onClick={() => {
            const stamp = new Date().toISOString().slice(0, 7)
            const base = slugify(values.campaign ?? '')
            setValue('campaign', base ? `${base}-${stamp}` : stamp)
          }}
        >Add YYYY-MM suffix</button>
      </div>
      {field('term', 'Campaign term (optional, utm_term)', { placeholder: 'running shoes', hint: 'Often used for paid-search keywords.' })}
      {field('content', 'Campaign content (optional, utm_content)', { placeholder: 'header-link', hint: 'Distinguishes similar links or creative variants.' })}
      {group('Smart formatting')}
      {toggle('lowercase', 'Convert UTM values to lowercase', 'Email and email split reports — lowercase keeps one row.')}
      {toggle('hyphens', 'Replace spaces with hyphens', 'Readable names instead of %20.')}
      {group('Advanced parameters (optional)')}
      {field('id', 'Campaign ID (utm_id)', { placeholder: 'cmp-2026-04' })}
      {field('sourcePlatform', 'Source platform (utm_source_platform)', { placeholder: 'meta' })}
      {field('creativeFormat', 'Creative format (utm_creative_format)', { placeholder: 'video' })}
      {field('marketingTactic', 'Marketing tactic (utm_marketing_tactic)', { placeholder: 'retargeting' })}
      {group('Bulk builder')}
      {area('bulkUrls', 'Bulk destinations (one URL per line, optional)', { rows: 4, placeholder: 'https://example.com/a\nhttps://example.com/b', hint: 'Same UTM values applied to every destination. Copy or download the list in Export.' })}
    </>
  )

  const buildPanel = (
    <div className="calc-panel">
      <h3>Build your {slug === 'utm-builder' ? 'campaign link' : 'file'}</h3>
      <p className="calc-panel-hint">The preview updates instantly as you type. Everything autosaves in this browser only — nothing is uploaded.</p>
      {examplesRow}
      {slug === 'schema-markup-generator' ? schemaBuild() : null}
      {slug === 'robots-txt-generator' ? robotsBuild() : null}
      {slug === 'sitemap-xml-generator' ? sitemapBuild() : null}
      {slug === 'llms-txt-generator' ? llmsBuild() : null}
      {slug === 'utm-builder' ? utmBuild() : null}
      {notice ? <p className="calc-notice" role="status">{notice}</p> : null}
      <button type="button" className="calc-reset-btn" onClick={reset}><RotateCcw size={14} /> Reset to defaults</button>
      <p className="calc-privacy">Generated in your browser. Your entries are not sent to Digitalivez servers and no account is needed.</p>
    </div>
  )

  const checkPanel = (
    <div className="calc-panel">
      <h3>Checks &amp; validation</h3>
      <p className="calc-panel-hint">Live checks on exactly what will be copied or downloaded.</p>
      <div className="seo-checks">
        {output.checks.map((item, index) => (
          <p key={index} className={`seo-check is-${item.level}`} role="status">
            <strong>{item.level === 'ok' ? 'OK' : item.level === 'warn' ? 'Note' : 'Fix'}</strong>
            <span>{item.text}</span>
          </p>
        ))}
      </div>
      {output.rows.length ? (
        <>
          <div className="calc-group-title">{slug === 'robots-txt-generator' ? `Path test — ${values.testAgent || 'Googlebot'}` : slug === 'utm-builder' ? 'Parameters in your link' : 'Details'}</div>
          <div className="calc-workings">
            {output.rows.map((row, index) => (
              <div className="calc-working-row" key={`${row.label}-${index}`}><span>{row.label}</span><strong>{row.value}</strong></div>
            ))}
          </div>
        </>
      ) : null}
      {slug === 'llms-txt-generator' ? (
        <>
          <div className="calc-group-title">Edit output manually</div>
          {values.useEdited === '1' ? (
            <>
              {area('edited', 'Your edited llms.txt', { rows: 10 })}
              <button type="button" className="calc-secondary-btn" onClick={() => setValues(current => ({ ...current, useEdited: '', edited: '' }))}>Reset to generated draft</button>
            </>
          ) : (
            <button
              type="button" className="calc-secondary-btn"
              onClick={() => setValues(current => ({ ...current, useEdited: '1', edited: output.text }))}
            >Edit the generated text</button>
          )}
        </>
      ) : null}
      {slug === 'utm-builder' && output.ready ? (
        <>
          <div className="calc-group-title">QR code for this link</div>
          <div className="seo-qr-box">
            <div ref={qrMountRef} aria-label="QR code for the campaign URL" />
            <p>Print-ready for posters and packaging. The QR encodes the exact campaign URL above.</p>
            <button
              type="button" className="calc-secondary-btn"
              onClick={() => { void qrInstanceRef.current?.download({ name: 'utm-qr-code', extension: 'png' }) }}
            ><QrCode size={15} /> Download QR PNG</button>
          </div>
        </>
      ) : null}
      <div className="calc-group-title">How it works</div>
      <p className="calc-panel-text">{tool.formula}</p>
      <p className="calc-panel-text">{tool.example}</p>
      <div className="calc-group-title">Related tools</div>
      <div className="calc-related">
        {RELATED[slug].map(item => (
          <Link key={item.route} href={item.route}>{item.name}<ChevronRight size={14} /></Link>
        ))}
      </div>
    </div>
  )

  const historyPanel = (
    <div className="calc-panel">
      <h3>History &amp; saved work</h3>
      <p className="calc-panel-hint">Autosave keeps your current entries in this browser. Snapshots keep named versions you can reload (undo still works after loading).</p>
      <button type="button" className="calc-secondary-btn" onClick={saveSnapshot}><Save size={15} /> Save snapshot of current entries</button>
      {snapshots.length ? (
        <div className="seo-history-list">
          {snapshots.map(item => (
            <div className="seo-history-item" key={item.id}>
              <div><strong>{item.label}</strong></div>
              <div className="seo-history-actions">
                <button type="button" className="calc-apply-btn" onClick={() => { setValues({ ...defaults, ...item.values }); setNotice(`Loaded snapshot: ${item.label}`) }}>Load</button>
                <button type="button" className="calc-apply-btn" aria-label={`Delete snapshot ${item.label}`} onClick={() => deleteSnapshot(item.id)}><Trash2 size={14} /></button>
              </div>
            </div>
          ))}
        </div>
      ) : <p className="calc-panel-text">No snapshots yet.</p>}
      {slug === 'utm-builder' ? (
        <>
          <div className="calc-group-title">Recent campaign links</div>
          <label className="seo-toggle">
            <input type="checkbox" checked={historyEnabled} onChange={event => setHistoryEnabled(event.target.checked)} />
            <span><strong>Save generated links on this device</strong><small>Up to 10 links, stored only in this browser.</small></span>
          </label>
          {historyEnabled ? (
            <>
              <button type="button" className="calc-secondary-btn" disabled={!output.ready} onClick={saveCampaignLink}><Save size={15} /> Save current link</button>
              {history.length ? (
                <div className="seo-history-list">
                  {history.map(link => (
                    <div className="seo-history-item" key={link.id}>
                      <div>
                        <strong>{link.name || 'Campaign link'}</strong>
                        <small>{link.source} · {link.medium}</small>
                        <code>{link.generated}</code>
                      </div>
                      <div className="seo-history-actions">
                        <button type="button" className="calc-apply-btn" onClick={() => void copyText(`hist-${link.id}`, link.generated)}>{copied === `hist-${link.id}` ? 'Copied' : 'Copy'}</button>
                        <button
                          type="button" className="calc-apply-btn"
                          onClick={() => {
                            setValues(link.values ? { ...defaults, ...link.values } : { ...defaults, url: link.destination, source: link.source, medium: link.medium, campaign: link.name })
                            setNotice('Campaign reloaded into the builder.')
                          }}
                        >Reload</button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : <p className="calc-panel-text">No recent links yet. Generate a URL and choose Save current link.</p>}
              {history.length ? (
                <button
                  type="button" className="calc-reset-btn"
                  onClick={() => {
                    try { window.localStorage.removeItem(UTM_HISTORY_KEY) } catch { /* ignore */ }
                    setHistory([]); setNotice('Recent campaign links cleared from this device.')
                  }}
                ><Trash2 size={14} /> Clear recent links</button>
              ) : null}
            </>
          ) : <p className="calc-panel-text">History is off. Turn it on to save campaign links in this browser.</p>}
        </>
      ) : null}
      <div className="calc-group-title">Saved inputs</div>
      <button
        type="button" className="calc-reset-btn"
        onClick={() => {
          try { window.localStorage.removeItem(storageKey) } catch { /* ignore */ }
          reset(); setNotice('Saved inputs cleared and defaults restored.')
        }}
      >Clear autosaved inputs</button>
      {notice ? <p className="calc-notice" role="status">{notice}</p> : null}
    </div>
  )

  const exportPanel = (
    <div className="calc-panel">
      <h3>Copy, share &amp; download</h3>
      <p className="calc-panel-hint">{output.ready ? 'Ready to use.' : 'Fix the errors in Check first — you can still copy the draft.'} No sign-up, nothing uploaded.</p>
      <div className="calc-export-grid">
        <button type="button" onClick={() => void copyText('output', output.text)}>
          {copied === 'output' ? <Check size={16} /> : <Copy size={16} />} {copied === 'output' ? 'Copied' : slug === 'utm-builder' ? 'Copy URL' : 'Copy output'}
        </button>
        <button type="button" onClick={() => downloadText(output.filename, output.text, output.mime)}>
          <Download size={16} /> {output.filename}
        </button>
        <button type="button" onClick={() => void share()}><Share2 size={16} /> Share</button>
        <button type="button" onClick={downloadPng}><Download size={16} /> PNG card</button>
        <button type="button" onClick={() => window.print()}><Printer size={16} /> Print</button>
        {slug === 'utm-builder' ? (
          <button
            type="button" disabled={!output.ready}
            onClick={() => { if (output.ready && validUrl(output.text)) window.open(output.text, '_blank', 'noopener,noreferrer') }}
          ><ExternalLink size={16} /> Test URL</button>
        ) : null}
      </div>
      {output.variants.length ? (
        <>
          <div className="calc-group-title">More formats</div>
          <div className="seo-variant-list">
            {output.variants.map(variant => (
              <button
                type="button" key={variant.label} className="calc-secondary-btn"
                onClick={() => variant.filename
                  ? downloadText(variant.filename, variant.text, 'text/csv')
                  : void copyText(variant.label, variant.text)}
              >
                {variant.filename ? <Download size={15} /> : copied === variant.label ? <Check size={15} /> : <Copy size={15} />}
                {copied === variant.label ? 'Copied' : variant.label}
              </button>
            ))}
          </div>
        </>
      ) : null}
      <button type="button" className="calc-secondary-btn" onClick={openFullPreview}><Expand size={15} /> Full preview</button>
      {notice ? <p className="calc-notice" role="status">{notice}</p> : null}
      <div className="calc-group-title">Related tools</div>
      <div className="calc-related">
        {RELATED[slug].map(item => (
          <Link key={item.route} href={item.route}>{item.name}<ChevronRight size={14} /></Link>
        ))}
      </div>
    </div>
  )

  const previewLines = output.text.split('\n')
  const resultCard = (full = false) => (
    <div className={`calc-result-card seo-result-card${full ? ' is-full' : ''}`}>
      <span className="calc-result-eyebrow">{tool.name}</span>
      <span className="calc-result-label">{output.filename}</span>
      <strong className="calc-result-value seo-result-value">{output.headline}</strong>
      <p className="calc-result-detail">{output.detail}</p>
      <div className="seo-code" aria-label="Generated output preview">
        {(full ? previewLines : previewLines.slice(0, 60)).map((line, index) => highlightLine(line, slug, index))}
        {!full && previewLines.length > 60 ? <span className="seo-code-more">… {previewLines.length - 60} more lines — open Full Preview or download the file.</span> : null}
      </div>
      <div className="calc-stat-grid">
        {output.stats.map(stat => (
          <div className="calc-stat" key={stat.label}><span>{stat.label}</span><strong>{stat.value}</strong></div>
        ))}
      </div>
      {output.checks.filter(item => item.level === 'error').slice(0, 2).map((item, index) => (
        <p className="calc-alert" role="status" key={index}>{item.text}</p>
      ))}
      <p className="calc-result-formula">{tool.formula}</p>
    </div>
  )

  return (
    <section
      className={`calc-studio seo-studio studio-mobile-app${appOpen ? ' is-mobile-app' : ''}${panelOpen ? '' : ' is-panel-closed'}${panelOpen && panelExpanded ? ' is-panel-expanded' : ''}${previewCollapsed ? ' is-preview-collapsed' : ''}`}
      aria-label={`${tool.name} studio`}
    >
      <div className="calc-studio-header">
        <div className="calc-studio-title">
          <h2>{tool.name}</h2>
          <p>Free · instant · browser-based · autosaves</p>
        </div>
        <div className="calc-header-actions">
          <button type="button" className="doc-app-toggle" onClick={() => setAppOpen(value => !value)} aria-pressed={appOpen}>
            {appOpen ? <Minimize2 size={14} /> : <Maximize2 size={14} />} {appOpen ? 'Close app' : 'App view'}
          </button>
          <button type="button" className="studio-history-btn" aria-label="Undo" title="Undo" disabled={!past.length && !historyPending} onClick={undo}><Undo2 size={15} /></button>
          <button type="button" className="studio-history-btn" aria-label="Redo" title="Redo" disabled={!future.length} onClick={redo}><Redo2 size={15} /></button>
          <button type="button" className="calc-full-preview-btn" onClick={openFullPreview} aria-label={`Open full-screen ${tool.name} preview`} title="Full preview"><Expand size={16} /></button>
          <button type="button" className="calc-header-reset" onClick={reset}><RotateCcw size={15} /> <span>Reset</span></button>
          <button type="button" className="calc-header-copy" onClick={() => void copyText('output', output.text)}>
            {copied === 'output' ? <Check size={15} /> : <Copy size={15} />} {copied === 'output' ? 'Copied' : slug === 'utm-builder' ? 'Copy URL' : 'Copy output'}
          </button>
        </div>
      </div>

      <div className="calc-workspace">
        <nav className="calc-rail" aria-label={`${tool.name} sections`}>
          {tabs.map(item => {
            const Icon = item.icon
            return (
              <button
                type="button" key={item.id}
                className={panelOpen && tab === item.id ? 'is-active' : ''}
                aria-pressed={panelOpen && tab === item.id}
                aria-expanded={panelOpen && tab === item.id}
                onClick={() => selectTab(item.id)}
              ><Icon size={17} /><span>{item.label}</span></button>
            )
          })}
        </nav>

        <aside className="calc-preview-panel" aria-live="polite">
          <div className="calc-preview-head">
            <span className="eyebrow">LIVE PREVIEW</span>
            <button
              type="button" className="calc-preview-toggle"
              aria-expanded={!previewCollapsed}
              onClick={() => {
                const next = !previewCollapsed
                setPreviewCollapsed(next)
                if (next && !panelOpen) setPanelOpen(true)
              }}
            >{previewCollapsed ? <Eye size={14} /> : <EyeOff size={14} />} {previewCollapsed ? 'Show preview' : 'Hide preview'}</button>
          </div>
          {resultCard()}
          <p className="calc-preview-hint">
            {appOpen && !panelOpen ? 'Tap Build below to enter your details.' : 'Change any input — the output updates instantly.'}
          </p>
        </aside>

        <div className="calc-controls">
          <div className="studio-panel-head">
            <span>{tabs[tabIndex].label}</span>
            <div>
              <button type="button" className="studio-panel-btn" aria-expanded={panelExpanded} onClick={() => setPanelExpanded(value => !value)}>
                {panelExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />} {panelExpanded ? 'Collapse' : 'Expand'}
              </button>
              <button type="button" className="studio-panel-btn" aria-label="Close panel" onClick={() => { setPanelOpen(false); setPanelExpanded(false) }}><X size={15} /></button>
            </div>
          </div>
          {tab === 'build' ? buildPanel : null}
          {tab === 'check' ? checkPanel : null}
          {tab === 'history' ? historyPanel : null}
          {tab === 'export' ? exportPanel : null}
        </div>
      </div>

      <div className="studio-app-step-nav">
        <button type="button" disabled={tabIndex <= 0} onClick={() => goStep(-1)}><ChevronLeft size={15} /> Back</button>
        <span>{tabs[tabIndex].label} · {tabIndex + 1}/{tabs.length}</span>
        <button type="button" disabled={tabIndex >= tabs.length - 1} onClick={() => goStep(1)}>Next <ChevronRight size={15} /></button>
      </div>

      {fullPreviewOpen ? (
        <div className={`stamp-full-preview preview-${previewBackground} calc-full-preview`} role="dialog" aria-modal="true" aria-label={`Full-screen ${tool.name} preview`}>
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
              <button type="button" className="studio-secondary" aria-label="Zoom out" onClick={() => setPreviewZoom(value => Math.max(50, value - 10))}><Minus /></button>
              <span>{previewZoom}%</span>
              <button type="button" className="studio-secondary" aria-label="Zoom in" onClick={() => setPreviewZoom(value => Math.min(180, value + 10))}><Plus /></button>
              <button type="button" className="studio-secondary" onClick={() => setPreviewZoom(100)}>Reset zoom</button>
              <button type="button" className="studio-icon-button" aria-label="Close full preview" autoFocus onClick={() => setFullPreviewOpen(false)}><X /></button>
            </div>
          </div>
          <div className="stamp-full-art calc-full-art seo-full-art" style={{ transform: `scale(${previewZoom / 100})` }}>
            {resultCard(true)}
          </div>
          <p>Press Escape to return to the editor</p>
        </div>
      ) : null}
    </section>
  )
}
