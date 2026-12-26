'use client'

import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Download, Expand, Maximize2, Minimize2, Eye, FileImage, FileJson, FileText, ImagePlus, Layers3, Minus, Palette, Plus, Redo2, RotateCcw, Save, Search, Shield, Undo2, Upload, X } from 'lucide-react'
import { PDFDocument } from 'pdf-lib'
import { listBrands, listProjects, removeProject, saveBrand, saveProject, type StudioProject } from './storage'
import { WatermarkControls, WatermarkOverlay, clearedWatermark, defaultWatermark, hasWatermark, normalizeWatermark, type WatermarkValue } from '@/components/watermark'
import { useMobileAppShell } from '@/components/mobile-app-shell'
import { DocShapeControls, DocShapeLayer, DocShapesSvgGroup, sanitizeDocShapes, type DocShape } from '@/components/document-shapes'
import { WatermarkPositioner } from '@/components/watermark-positioner'

type StampShape = 'circle' | 'oval' | 'rectangle' | 'rounded' | 'hexagon' | 'octagon' | 'square'
type StampTextMode = 'straight' | 'curved'
type StampDesign = { template: string; shape: StampShape; top: string; center: string; bottom: string; extra: string; ink: string; background: string; transparent: boolean; border: number; innerRing: boolean; font: string; fontSize: number; width: number; height: number; distressed: boolean; mirrored: boolean; logo: string; logoX: number; logoY: number; logoScale: number; logoRotation: number; shapes: DocShape[]; textMode: StampTextMode; topMode: StampTextMode; bottomMode: StampTextMode; curvature: number; watermark: WatermarkValue }
type Template = Pick<StampDesign, 'shape' | 'top' | 'center' | 'bottom' | 'extra'> & { id: string; name: string; group: string }
type BrandKit = { id: string; name: string; company: string; tagline: string; email: string; phone: string; website: string; address: string; primary: string; accent: string; logo: string; updatedAt: string }

const templates: Template[] = [
  { id: 'company-seal', name: 'Classic company seal', group: 'Business', shape: 'circle', top: 'NORTHSTAR COMPANY', center: 'EST. 2012', bottom: 'AUSTIN · TEXAS', extra: 'AUTHENTIC' },
  { id: 'double-ring', name: 'Double-ring seal', group: 'Business', shape: 'circle', top: 'HERITAGE & CO.', center: 'H', bottom: 'TRUSTED SINCE 1988', extra: 'REGISTERED' },
  { id: 'minimal-corporate', name: 'Minimal corporate', group: 'Business', shape: 'rectangle', top: '', center: 'NORTHSTAR', bottom: 'DESIGN · STRATEGY · STUDIO', extra: 'AUSTIN, TX' },
  { id: 'company-address', name: 'Company and address', group: 'Business', shape: 'rounded', top: '', center: 'FIELDWORK SUPPLY', bottom: '18 MARKET STREET · PORTLAND', extra: 'OR 97205' },
  { id: 'logo-centered', name: 'Centered mark', group: 'Business', shape: 'circle', top: 'FIELDWORK SUPPLY', center: '✦', bottom: 'MADE WITH PURPOSE', extra: 'SINCE 2004' },
  { id: 'monogram', name: 'Monogram seal', group: 'Business', shape: 'circle', top: 'MASON & MILLER', center: 'M M', bottom: 'ESTABLISHED 1996', extra: 'CHICAGO' },
  { id: 'registration', name: 'Registered company', group: 'Business', shape: 'octagon', top: 'VERIFIED BUSINESS', center: 'REGISTERED', bottom: 'NO. 8841-203', extra: 'UNITED STATES' },
  { id: 'executive', name: 'Executive office', group: 'Business', shape: 'oval', top: 'EXECUTIVE OFFICE', center: 'APPROVED', bottom: 'OPERATIONS DIVISION', extra: 'REVIEWED' },
  { id: 'agency', name: 'Creative agency', group: 'Business', shape: 'rounded', top: '', center: 'FORM & FUNCTION', bottom: 'CREATIVE PARTNERS', extra: 'NEW YORK · LONDON' },
  { id: 'engineering', name: 'Engineering firm', group: 'Business', shape: 'hexagon', top: 'SUMMIT ENGINEERING', center: 'SE', bottom: 'STRUCTURAL · CIVIL · DESIGN', extra: 'LICENSED PROFESSIONALS' },
  { id: 'approved', name: 'Approved', group: 'Office', shape: 'rectangle', top: '', center: 'APPROVED', bottom: '', extra: 'DATE: __________' },
  { id: 'received', name: 'Received', group: 'Office', shape: 'rounded', top: '', center: 'RECEIVED', bottom: '', extra: 'DATE: __________' },
  { id: 'paid', name: 'Paid in full', group: 'Office', shape: 'circle', top: 'PAYMENT STATUS', center: 'PAID', bottom: 'THANK YOU', extra: 'DATE: __________' },
  { id: 'copy', name: 'Copy', group: 'Office', shape: 'rectangle', top: 'DOCUMENT CONTROL', center: 'COPY', bottom: 'FOR INTERNAL USE', extra: '' },
  { id: 'original', name: 'Original', group: 'Office', shape: 'rectangle', top: 'DOCUMENT CONTROL', center: 'ORIGINAL', bottom: 'MASTER RECORD', extra: '' },
  { id: 'confidential', name: 'Confidential', group: 'Office', shape: 'hexagon', top: 'HANDLE WITH CARE', center: 'CONFIDENTIAL', bottom: 'AUTHORIZED PERSONNEL ONLY', extra: '' },
  { id: 'draft', name: 'Draft review', group: 'Office', shape: 'rounded', top: 'WORKING DOCUMENT', center: 'DRAFT', bottom: 'NOT FOR DISTRIBUTION', extra: 'REVISION: ______' },
  { id: 'urgent', name: 'Urgent', group: 'Office', shape: 'octagon', top: 'ACTION REQUIRED', center: 'URGENT', bottom: 'PLEASE RESPOND', extra: 'PRIORITY 01' },
  { id: 'reviewed', name: 'Reviewed', group: 'Office', shape: 'oval', top: 'QUALITY ASSURANCE', center: 'REVIEWED', bottom: 'READY FOR NEXT STEP', extra: 'INITIALS: ____' },
  { id: 'checked', name: 'Checked', group: 'Office', shape: 'circle', top: 'INSPECTION RECORD', center: '✓', bottom: 'CHECKED & VERIFIED', extra: 'DATE: __________' },
  { id: 'inspected', name: 'Inspected', group: 'Office', shape: 'hexagon', top: 'QUALITY CONTROL', center: 'INSPECTED', bottom: 'MEETS SPECIFICATION', extra: 'QC · PASS' },
  { id: 'shipped', name: 'Shipped', group: 'Office', shape: 'rounded', top: 'FULFILLMENT', center: 'SHIPPED', bottom: 'THANK YOU FOR YOUR ORDER', extra: 'TRACKING: __________' },
  { id: 'delivered', name: 'Delivered', group: 'Office', shape: 'rectangle', top: 'DELIVERY CONFIRMATION', center: 'DELIVERED', bottom: 'RECEIVED IN GOOD ORDER', extra: 'DATE: __________' },
  { id: 'school', name: 'Education seal', group: 'Professional', shape: 'circle', top: 'OAK & RIVER ACADEMY', center: 'LEARN · GROW · LEAD', bottom: 'KNOWLEDGE FOR EVERYONE', extra: 'EST. 1974' },
  { id: 'medical', name: 'Medical practice', group: 'Professional', shape: 'circle', top: 'RIVERBEND FAMILY CARE', center: '+', bottom: 'PATIENT SERVICES', extra: 'CARE WITH COMPASSION' },
  { id: 'accounting', name: 'Accounting firm', group: 'Professional', shape: 'oval', top: 'CLEARVIEW ACCOUNTING', center: 'VERIFIED', bottom: 'BOOKKEEPING · TAX · ADVISORY', extra: 'CLIENT COPY' },
  { id: 'real-estate', name: 'Real estate', group: 'Professional', shape: 'rectangle', top: '', center: 'KEYSTONE PROPERTY GROUP', bottom: 'REAL ESTATE · EST. 2008', extra: 'DENVER, COLORADO' },
  { id: 'consulting', name: 'Consultancy', group: 'Professional', shape: 'hexagon', top: 'NORTHLINE ADVISORS', center: 'INSIGHT → IMPACT', bottom: 'STRATEGY & OPERATIONS', extra: 'INDEPENDENT CONSULTANTS' },
  { id: 'quality', name: 'Quality control', group: 'Professional', shape: 'octagon', top: 'QUALITY SYSTEMS', center: 'PASSED', bottom: 'INSPECTED & APPROVED', extra: 'BATCH: __________' },
  { id: 'personal', name: 'Personal address', group: 'Personal', shape: 'rounded', top: 'THE MORGAN FAMILY', center: '42 WILLOW LANE', bottom: 'SAVANNAH, GA 31401', extra: 'EST. 2010' },
  { id: 'handmade', name: 'Handmade with care', group: 'Personal', shape: 'circle', top: 'MADE BY HAND', center: 'WITH CARE', bottom: 'THANK YOU FOR SHOPPING SMALL', extra: '✦  ✦  ✦' },
  { id: 'thank-you', name: 'Thank you', group: 'Personal', shape: 'oval', top: 'A LITTLE NOTE TO SAY', center: 'THANK YOU', bottom: 'FOR BEING HERE', extra: 'MADE WITH LOVE' },
]

const initialDesign: StampDesign = { template: 'company-seal', shape: 'circle', top: 'NORTHSTAR COMPANY', center: 'EST. 2012', bottom: 'AUSTIN · TEXAS', extra: 'AUTHENTIC', ink: '#1e3a5f', background: '#ffffff', transparent: true, border: 5, innerRing: true, font: 'Georgia, serif', fontSize: 26, width: 40, height: 40, distressed: false, mirrored: false, logo: '', logoX: 50, logoY: 40.5, logoScale: 1, logoRotation: 0, shapes: [], textMode: 'curved', topMode: 'curved', bottomMode: 'curved', curvature: 116, watermark: defaultWatermark({ opacity: 16, rotation: 0 }) }
const fonts = ['Georgia, serif', 'Arial, sans-serif', 'Impact, sans-serif', 'Courier New, monospace', 'Trebuchet MS, sans-serif', 'Palatino, serif', 'Verdana, sans-serif', 'Times New Roman, serif', 'Arial Narrow, sans-serif', 'Garamond, serif', 'system-ui, sans-serif', 'serif']
const categories = ['All', 'Business', 'Office', 'Professional', 'Personal']
const makeId = () => globalThis.crypto?.randomUUID?.() ?? `project-${Date.now()}`
const clampNumber = (value: unknown, min: number, max: number, fallback: number) => {
  const number = Number(value)
  return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback
}
/** Shape elements + movable logo placement, validated from saved data. */
function stampExtras(saved: Partial<StampDesign>) {
  return {
    shapes: sanitizeDocShapes(saved.shapes),
    logoX: clampNumber(saved.logoX, 0, 100, initialDesign.logoX),
    logoY: clampNumber(saved.logoY, 0, 100, initialDesign.logoY),
    logoScale: clampNumber(saved.logoScale, 0.25, 4, 1),
    logoRotation: clampNumber(saved.logoRotation, -180, 180, 0),
  }
}

function downloadBlob(blob: Blob, filename: string) { const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; document.body.append(anchor); anchor.click(); anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1500) }
function serializeStampSvg(element: SVGSVGElement) { const clone = element.cloneNode(true) as SVGSVGElement; clone.removeAttribute('style'); clone.querySelectorAll('[data-editor-control]').forEach(control => control.remove()); return new XMLSerializer().serializeToString(clone) }
function safeSvgData(svgText: string): string {
  const parsed = new DOMParser().parseFromString(svgText, 'image/svg+xml')
  if (parsed.querySelector('parsererror') || parsed.documentElement.localName !== 'svg') throw new Error('Choose a valid SVG image.')
  parsed.querySelectorAll('script,foreignObject,iframe,object,embed,style,link,animate,set,a,form,button,input,audio,video,handler,listener,meta,base').forEach(element => element.remove())
  parsed.querySelectorAll('*').forEach(element => {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase()
      const value = attribute.value.trim()
      if (name.startsWith('on') || name === 'style' || ['src','action','formaction','poster','ping'].includes(name) || (['href', 'xlink:href'].includes(name) && !value.startsWith('#') && !/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z\d+/=]+$/i.test(value))) element.removeAttribute(attribute.name)
    }
  })
  return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(new XMLSerializer().serializeToString(parsed.documentElement))))}`
}
function safeLogoData(value: unknown) {
  if (typeof value !== 'string' || !value) return ''
  if (value.length > 7 * 1024 * 1024) throw new Error('Project logo is too large.')
  const svgMatch = value.match(/^data:image\/svg\+xml;base64,([a-z\d+/=]+)$/i)
  if (svgMatch) return safeSvgData(new TextDecoder().decode(Uint8Array.from(atob(svgMatch[1]), character => character.charCodeAt(0))))
  if (/^data:image\/(?:png|jpeg|webp);base64,[a-z\d+/=]+$/i.test(value)) return value
  throw new Error('Project contains an unsupported logo image.')
}

function safeStoredLogo(value: unknown) { try { return safeLogoData(value) } catch { return '' } }

function shapePath(shape: StampShape) {
  if (shape === 'hexagon') return 'M140 78 L260 78 L330 240 L260 402 L140 402 L70 240 Z'
  if (shape === 'octagon') return 'M145 62 L255 62 L338 145 L338 335 L255 418 L145 418 L62 335 L62 145 Z'
  if (shape === 'oval') return 'M58 240 C58 135 142 75 200 75 C258 75 342 135 342 240 C342 345 258 405 200 405 C142 405 58 345 58 240 Z'
  if (shape === 'rectangle') return 'M52 95 H348 V385 H52 Z'
  if (shape === 'rounded') return 'M72 80 H328 Q350 80 350 102 V378 Q350 400 328 400 H72 Q50 400 50 378 V102 Q50 80 72 80 Z'
  if (shape === 'square') return 'M70 110 H330 V370 H70 Z'
  return 'M200 50 A190 190 0 1 1 199.9 50 Z'
}

const shapeBounds: Record<StampShape, { left: number; top: number; right: number; bottom: number }> = {
  circle: { left: 10, top: 50, right: 390, bottom: 430 },
  oval: { left: 58, top: 75, right: 342, bottom: 405 },
  rectangle: { left: 52, top: 95, right: 348, bottom: 385 },
  rounded: { left: 50, top: 80, right: 350, bottom: 400 },
  hexagon: { left: 70, top: 78, right: 330, bottom: 402 },
  octagon: { left: 62, top: 62, right: 338, bottom: 418 },
  square: { left: 70, top: 110, right: 330, bottom: 370 },
}

// Conservative, deterministic text measurement (same on server and client, so
// auto-fit never causes hydration differences). Character-class widths are
// deliberately a little wide so fitted text keeps clear of borders.
function measureTextWidth(text: string, font: string, fontSize: number, letterSpacing = 0) {
  const fontFactor = font.startsWith('Impact') || font.startsWith('Arial Narrow') ? 0.82 : font.startsWith('Courier') ? 0.92 : font.startsWith('Verdana') ? 1.08 : 1
  let units = 0
  for (const character of text) {
    if (character === ' ') units += 0.34
    else if ('WM@%'.includes(character)) units += 0.98
    else if ('IJijl.,:;!|\'()[]'.includes(character)) units += 0.36
    else if (character >= '0' && character <= '9') units += 0.64
    else if (character >= 'A' && character <= 'Z') units += 0.74
    else if (character >= 'a' && character <= 'z') units += 0.56
    else units += 0.66
  }
  const glyphWidth = font.startsWith('Courier') ? text.length * 0.6 * fontSize : units * fontSize * fontFactor
  return glyphWidth * 1.04 + Math.max(0, text.length - 1) * letterSpacing
}

type FittedText = { size: number; spacing: number; fits: boolean }

// Shrink font size and letter spacing together until the line fits its
// allotted width, instead of letting it overlap borders or neighbouring rows.
function fitStampText(text: string, font: string, baseSize: number, baseSpacing: number, maxWidth: number): FittedText {
  if (!text) return { size: baseSize, spacing: baseSpacing, fits: true }
  const measured = measureTextWidth(text, font, baseSize, baseSpacing)
  if (measured <= maxWidth) return { size: baseSize, spacing: baseSpacing, fits: true }
  const scale = maxWidth / measured
  const size = baseSize * scale
  return { size: Math.max(6.5, size), spacing: baseSpacing * scale, fits: size >= 6.5 }
}

// Curved (arc) text is justified to the full available arc: the font size
// auto-fits the arc length (growing a little for medium text, shrinking for
// long text) and the remaining slack is distributed as letter spacing, so a
// long line wraps the complete top/bottom arc instead of shrinking into the
// middle portion. Letter spacing is capped relative to the font size, so a
// short line stays balanced and centred rather than being stretched to the
// sides with isolated letters.
function fitCurvedStampText(text: string, font: string, baseSize: number, baseSpacing: number, arcLength: number): FittedText {
  const characters = [...text]
  if (characters.length < 2) return { size: baseSize, spacing: 0, fits: true }
  const gaps = characters.length - 1
  const glyphAtBase = measureTextWidth(text, font, baseSize, 0)
  // Aim for glyphs covering ~84% of the arc, leaving ~16% to distribute as
  // spacing. Growth is capped so the Letter size control still sets the scale.
  const fittedSize = baseSize * (arcLength * 0.84) / glyphAtBase
  const size = Math.max(6.5, Math.min(baseSize * 1.35, fittedSize))
  const glyphWidth = measureTextWidth(text, font, size, 0)
  const justifySpacing = (arcLength - glyphWidth) / gaps
  const spacing = Math.max(0, Math.min(justifySpacing, Math.max(baseSpacing, size * 0.75)))
  return { size, spacing, fits: fittedSize >= 6.5 && glyphWidth + spacing * gaps <= arcLength + 0.5 }
}

function stampLayout(design: StampDesign) {
  const bounds = shapeBounds[design.shape]
  const innerScale = design.innerRing ? 0.86 : 1
  const area = {
    left: 200 + (bounds.left - 200) * innerScale + (design.innerRing ? 0 : 16),
    right: 200 + (bounds.right - 200) * innerScale - (design.innerRing ? 0 : 16),
    top: 240 + (bounds.top - 240) * innerScale + (design.innerRing ? 0 : 14),
    bottom: 240 + (bounds.bottom - 240) * innerScale - (design.innerRing ? 0 : 14),
  }
  const areaWidth = area.right - area.left
  const aspect = design.width / design.height
  const curveScale = Math.min(1, aspect)
  const roundShape = design.shape === 'circle' || design.shape === 'oval'
  const sideInset = design.shape === 'hexagon' ? 30 : design.shape === 'octagon' ? 26 : 16
  const radius = Math.max(48, Math.min(design.curvature, areaWidth / 2 - sideInset, 240 - area.top - 18, area.bottom - 240 - 18)) * curveScale
  // Full available arc per shape (radians of the semicircle text path):
  // round seals wrap almost side to side; narrower/angular shapes stop
  // earlier so end glyphs stay clear of the border and centre lines.
  const arcAngle = design.shape === 'circle' ? 2.95 : design.shape === 'oval' ? 2.55 : design.shape === 'octagon' ? 2.5 : design.shape === 'rounded' ? 2.3 : 2.2
  const arcLength = radius * arcAngle * aspect
  const straightMaxWidth = areaWidth * (roundShape || design.shape === 'hexagon' || design.shape === 'octagon' ? 0.74 : 0.88) * aspect
  const top = design.topMode === 'curved' ? fitCurvedStampText(design.top, design.font, design.fontSize * 0.55, 2.6, arcLength) : fitStampText(design.top, design.font, design.fontSize * 0.55, 1.4, straightMaxWidth)
  const bottom = design.bottomMode === 'curved' ? fitCurvedStampText(design.bottom, design.font, design.fontSize * 0.42, 2.2, arcLength) : fitStampText(design.bottom, design.font, design.fontSize * 0.42, 1.4, straightMaxWidth)
  const centerY = design.logo ? 262 : 248
  const bottomStraightY = Math.max(292, Math.min(330, area.bottom - 8))
  const extraY = design.bottomMode === 'curved' ? 310 : Math.min(302, bottomStraightY - bottom.size - 14)
  const centerCap = design.extra ? Math.max(14, extraY - centerY - 14) : design.fontSize
  const center = fitStampText(design.center, design.font, Math.min(design.fontSize, centerCap), 1.4, areaWidth * 0.86 * aspect)
  const extra = fitStampText(design.extra, design.font, Math.max(12, design.fontSize * 0.34), 1.6, areaWidth * (design.bottomMode === 'curved' ? 0.62 : 0.86) * aspect)
  const topApex = area.top + top.size + 6
  const bottomApex = area.bottom - 6
  const topStraightY = Math.min(190, Math.max(160, area.top + top.size + 8))
  return { area, areaWidth, radius, top, bottom, center, extra, topApex, bottomApex, topStraightY, bottomStraightY, centerY, extraY }
}

function stampOverflowWarnings(design: StampDesign) {
  const layout = stampLayout(design)
  const rows: Array<[string, FittedText]> = [['Top text', layout.top], ['Bottom text', layout.bottom], ['Center text', layout.center], ['Small text', layout.extra]]
  return rows.filter(([, fitted]) => !fitted.fits).map(([label]) => label)
}

function StampArtwork({ design, svgRef, onCurvatureChange, expanded = false }: { design: StampDesign; svgRef: React.RefObject<SVGSVGElement | null>; onCurvatureChange: (value: number) => void; expanded?: boolean }) {
  const frame = shapePath(design.shape)
  const layout = stampLayout(design)
  const { radius, topApex, bottomApex } = layout
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const topArcId = `stamp-top-arc-${uid}`
  const bottomArcId = `stamp-bottom-arc-${uid}`
  const distressId = `stamp-distress-${uid}`
  const handleOffset = radius * 0.65
  const handleY = design.topMode === 'curved' ? topApex + radius * (1 - Math.sqrt(1 - 0.65 ** 2)) - 22 : bottomApex - radius * (1 - Math.sqrt(1 - 0.65 ** 2)) + 22
  const textScaleX = design.height / design.width
  const straightHalfWidth = layout.areaWidth * 0.44
  const topPath = design.topMode === 'curved' ? `M ${200 - radius} ${topApex + radius} A ${radius} ${radius} 0 0 1 ${200 + radius} ${topApex + radius}` : `M ${200 - straightHalfWidth} ${layout.topStraightY} H ${200 + straightHalfWidth}`
  const bottomPath = design.bottomMode === 'curved' ? `M ${200 - radius} ${bottomApex - radius} A ${radius} ${radius} 0 0 0 ${200 + radius} ${bottomApex - radius}` : `M ${200 - straightHalfWidth} ${layout.bottomStraightY} H ${200 + straightHalfWidth}`

  function updateCurvatureFromPointer(event: React.PointerEvent<SVGGElement>) {
    const svg = event.currentTarget.ownerSVGElement
    const matrix = svg?.getScreenCTM()
    if (!svg || !matrix) return
    const point = svg.createSVGPoint()
    point.x = event.clientX
    point.y = event.clientY
    const local = point.matrixTransform(matrix.inverse())
    const curveOffset = 1 - Math.sqrt(1 - 0.65 ** 2)
    const adjusted = design.topMode === 'curved' ? (local.y + 22 - topApex) / curveOffset : (bottomApex + 22 - local.y) / curveOffset
    onCurvatureChange(Math.min(150, Math.max(60, Math.round(adjusted))))
  }

  return <svg ref={svgRef} className="stamp-artwork" xmlns="http://www.w3.org/2000/svg" viewBox="0 30 400 400" preserveAspectRatio="none" width={`${design.width}mm`} height={`${design.height}mm`} style={expanded ? { width: 'min(78vw, 760px)', height: 'auto', maxHeight: '74vh', aspectRatio: `${design.width} / ${design.height}` } : { width: `${design.width * 6.5}px`, height: `${design.height * 6.5}px`, aspectRatio: `${design.width} / ${design.height}` }} role="group" aria-label={`${design.center || design.top || 'Custom'} stamp design`}>
    <defs>
      <path id={topArcId} d={topPath} />
      <path id={bottomArcId} d={bottomPath} />
      {design.distressed && <filter id={distressId}><feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="2" seed="8"/><feComposite operator="in" in2="SourceGraphic"/><feBlend in="SourceGraphic" mode="multiply"/></filter>}
    </defs>
    {design.transparent ? null : <rect x="0" y="30" width="400" height="400" fill={design.background} />}
    <g transform={design.mirrored ? 'translate(400 0) scale(-1 1)' : undefined} filter={design.distressed ? `url(#${distressId})` : undefined}>
      <g fill="none" stroke={design.ink} strokeWidth={design.border} strokeLinejoin="round">
        <path d={frame} />
        {design.innerRing && <path d={frame} transform="translate(200 240) scale(0.86) translate(-200 -240)" strokeWidth={Math.max(1, design.border * 0.52)} />}
        {design.logo ? <g transform={`translate(${design.logoX / 100 * 400} ${30 + design.logoY / 100 * 400}) rotate(${design.logoRotation}) scale(${design.logoScale})`}><image href={design.logo} x="-30" y="-24" width="60" height="48" preserveAspectRatio="xMidYMid meet" /></g> : null}
      </g>
      <g transform={`translate(200 0) scale(${textScaleX} 1) translate(-200 0)`} fill={design.ink} textAnchor="middle" fontFamily={design.font} fontWeight="700">
        {design.top && <text fontSize={layout.top.size} letterSpacing={layout.top.spacing}><textPath href={`#${topArcId}`} startOffset="50%">{design.top}</textPath></text>}
        {design.bottom && <text fontSize={layout.bottom.size} letterSpacing={layout.bottom.spacing}><textPath href={`#${bottomArcId}`} startOffset="50%">{design.bottom}</textPath></text>}
        {design.center && <text x="200" y={layout.centerY} fontSize={layout.center.size} letterSpacing={layout.center.spacing}>{design.center}</text>}
        {design.extra && <text x="200" y={layout.extraY} fontSize={layout.extra.size} letterSpacing={layout.extra.spacing}>{design.extra}</text>}
      </g>
    </g>
    {hasWatermark(design.watermark) && [{ x: design.watermark.x, y: design.watermark.y, rotation: design.watermark.rotation, scale: design.watermark.scale }, ...(design.watermark.copies || [])].map((placement, index) => <g key={index} opacity={design.watermark.opacity / 100} transform={`translate(${placement.x / 100 * 400} ${30 + placement.y / 100 * 400}) rotate(${placement.rotation}) scale(${placement.scale})`}>{design.watermark.type === 'image' ? <image href={design.watermark.image} x="-68" y="-68" width="136" height="136" preserveAspectRatio="xMidYMid meet" /> : <text textAnchor="middle" dominantBaseline="middle" fontFamily="Arial, sans-serif" fontSize="42" fontWeight="800" letterSpacing="3" fill={design.ink}>{design.watermark.text.trim()}</text>}</g>)}
    <DocShapesSvgGroup shapes={design.shapes} width={400} height={400} offsetY={30} />
    {!expanded && (design.topMode === 'curved' || design.bottomMode === 'curved') && <g data-editor-control="curvature" role="slider" aria-label="Curvature adjustment handle" aria-valuemin={60} aria-valuemax={150} aria-valuenow={design.curvature} tabIndex={0} style={{ cursor: 'ns-resize', touchAction: 'none' }} onPointerDown={event => { event.preventDefault(); event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId) }} onPointerMove={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) updateCurvatureFromPointer(event) }} onPointerUp={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId) }} onKeyDown={event => { if (['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'].includes(event.key)) { event.preventDefault(); onCurvatureChange(Math.min(150, Math.max(60, design.curvature + (event.key === 'ArrowUp' || event.key === 'ArrowRight' ? 2 : -2)))) } }}>
      <circle cx={200 + handleOffset} cy={handleY} r="10" fill="white" stroke="#2563eb" strokeWidth="3" />
      <circle cx={200 + handleOffset} cy={handleY} r="3" fill="#2563eb" />
    </g>}
  </svg>
}

export function StampGenerator() {
  const [design, setDesign] = useState(initialDesign)
  const [activeCategory, setActiveCategory] = useState('All')
  const [search, setSearch] = useState('')
  const [activePanel, setActivePanel] = useState<'templates' | 'details' | 'shape' | 'style' | 'logo' | 'production' | 'brand' | null>(null)
  const [panelExpanded, setPanelExpanded] = useState(false)
  const [appOpen, setAppOpen] = useState(false)
  // Owner 2026-12-25: app view is the default on mobile only; Close app returns to the page/SEO content. Desktop unchanged.
  // Owner 2026-12-26: mobile App view starts with all control windows CLOSED
  // (preview + bottom rail only); tapping a rail option opens it. Desktop unchanged.
  useEffect(() => { if (window.matchMedia('(max-width: 900px)').matches) { setAppOpen(true); } }, [])
  const [previewCollapsed, setPreviewCollapsed] = useState(false)
  useMobileAppShell(appOpen, activePanel, '.stamp-floating-panel')
  const appSteps = ['templates', 'details', 'shape', 'style', 'logo', 'brand', 'production'] as const
  const appStepLabels: Record<string, string> = { templates: 'Templates', details: 'Text details', shape: 'Shapes & border', style: 'Ink & type', logo: 'Logo', brand: 'Brand & projects', production: 'Export' }
  const appStepIndex = Math.max(0, appSteps.indexOf((activePanel || 'templates') as typeof appSteps[number]))
  const goAppStep = (dir: number) => { const next = appSteps[Math.min(appSteps.length - 1, Math.max(0, appStepIndex + dir))]; setPanelExpanded(false); setActivePanel(next) }
  const [status, setStatus] = useState('All design work stays on this device.')
  const [history, setHistory] = useState<StampDesign[]>([])
  const [future, setFuture] = useState<StampDesign[]>([])
  const [projects, setProjects] = useState<StudioProject[]>([])
  const [brands, setBrands] = useState<BrandKit[]>([])
  const [brandName, setBrandName] = useState('My brand')
  const [projectName, setProjectName] = useState('My company stamp')
  const [zoom, setZoom] = useState(100)
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null)
  const [logoSelected, setLogoSelected] = useState(false)
  const [fullPreview, setFullPreview] = useState(false)
  const [previewBackground, setPreviewBackground] = useState<'checkerboard' | 'white' | 'contrast'>('checkerboard')
  const [aspectLocked, setAspectLocked] = useState(false)
  const [widthInput, setWidthInput] = useState(String(initialDesign.width))
  const [heightInput, setHeightInput] = useState(String(initialDesign.height))
  const [hydrated, setHydrated] = useState(false)
  const [savedState, setSavedState] = useState('')
  // Pre-blank design, stashed when Blank Stamp is applied so choosing a
  // template afterwards restores text/logo/shapes/watermark with it.
  const preBlankRef = useRef<StampDesign | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const importRef = useRef<HTMLInputElement>(null)
  const logoRef = useRef<HTMLInputElement>(null)
  const filteredTemplates = useMemo(() => templates.filter(item => (activeCategory === 'All' || item.group === activeCategory) && `${item.name} ${item.group} ${item.top} ${item.center}`.toLowerCase().includes(search.toLowerCase())), [activeCategory, search])

  useEffect(() => {
    setHydrated(true)
    void Promise.all([listProjects('stamp'), listBrands<BrandKit>()]).then(([items, savedBrands]) => { setProjects(items); setBrands(savedBrands); const draft = items.find(item => item.id === 'stamp-autosave'); if (draft) { const saved = draft.payload as Partial<StampDesign>; setDesign({ ...initialDesign, ...saved, logo: safeStoredLogo(saved.logo), watermark: normalizeWatermark(saved.watermark, initialDesign.watermark), topMode: saved.topMode ?? saved.textMode ?? initialDesign.topMode, bottomMode: saved.bottomMode ?? saved.textMode ?? initialDesign.bottomMode, ...stampExtras(saved) }) } }).catch(() => setStatus('Browser storage is unavailable; download a project file to keep a copy.'))
  }, [])

  useEffect(() => {
    if (!fullPreview) return
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setFullPreview(false) }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [fullPreview])

  useEffect(() => {
    if (!activePanel) return
    const closeOnOutsideClick = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (target.closest('.stamp-floating-panel, .stamp-tool-launchers, .doc-app-toggle, .doc-preview-toggle, .studio-app-step-nav')) return
      setPanelExpanded(false)
      setActivePanel(null)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setPanelExpanded(false); setActivePanel(null) }
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick)
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [activePanel])

  useEffect(() => {
    if (!logoSelected) return
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target as Element | null)?.closest?.('.doc-logo-positioner')) setLogoSelected(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [logoSelected])

  useEffect(() => { setWidthInput(String(design.width)) }, [design.width])
  useEffect(() => { setHeightInput(String(design.height)) }, [design.height])

  useEffect(() => {
    if (!hydrated) return
    const timer = window.setTimeout(() => {
      void saveProject({ id: 'stamp-autosave', name: 'Stamp auto-save', tool: 'stamp', updatedAt: new Date().toISOString(), payload: design }).then(() => setSavedState('Saved on this device')).catch(() => setSavedState('Auto-save unavailable'))
    }, 450)
    return () => window.clearTimeout(timer)
  }, [design, hydrated])

  function updateDesign(patch: Partial<StampDesign>) {
    setHistory(current => [...current.slice(-39), design])
    setFuture([])
    setDesign(current => ({ ...current, ...patch }))
  }

  function stampHasContent(value: StampDesign) {
    return Boolean(value.top.trim() || value.center.trim() || value.bottom.trim() || value.extra.trim() || value.logo || value.shapes.length || hasWatermark(value.watermark))
  }
  function stashBeforeBlank() {
    // Never overwrite the stash with an already-blank design.
    if (stampHasContent(design)) preBlankRef.current = { ...design, shapes: [...design.shapes] }
  }
  function applyTemplate(template: Template) {
    if (design.template === 'blank' && !stampHasContent(design)) {
      // Blank -> template: restore the stashed text/logo/shapes/watermark
      // and styling with the new template's shape applied. With no stash
      // (fresh blank), the template's own text is the default content and
      // the blank-cleared elements stay at their initial (empty) state.
      const stash = preBlankRef.current
      preBlankRef.current = null
      if (stash) {
        updateDesign({ ...stash, template: template.id, shape: template.shape })
        setStatus(`${template.name} applied and your previous text and elements were restored.`)
        return
      }
    }
    preBlankRef.current = null
    updateDesign({ template: template.id, shape: template.shape, top: template.top, center: template.center, bottom: template.bottom, extra: template.extra })
    setStatus(`${template.name} loaded. Customize any field.`)
  }

  async function loadLogo(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    if (file.size > 5 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'].includes(file.type)) {
      setStatus('Choose a PNG, JPG, WebP, or SVG image under 5 MB.')
      input.value = ''
      return
    }
    try {
      const data = file.type === 'image/svg+xml' ? safeSvgData(await file.text()) : await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('The image could not be read.')); reader.readAsDataURL(file) })
      updateDesign(design.logo ? { logo: data } : { logo: data, logoX: 50, logoY: 40.5, logoScale: 1, logoRotation: 0 })
      setStatus(`${file.name} added to your stamp.`)
    } catch (error) { setStatus(error instanceof Error ? error.message : 'The image could not be read.') }
    input.value = ''
  }

  async function exportSvg() {
    if (!svgRef.current) return
    const svg = serializeStampSvg(svgRef.current)
    downloadBlob(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), 'custom-stamp.svg')
    setStatus('Vector SVG downloaded.')
  }

  async function exportPng() {
    if (!svgRef.current) return
    const source = serializeStampSvg(svgRef.current)
    const svgBlob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' })
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(design.width / 25.4 * 300)
      canvas.height = Math.round(design.height / 25.4 * 300)
      const context = canvas.getContext('2d')
      if (!context) { setStatus('PNG export is unavailable in this browser.'); return }
      if (!design.transparent) { context.fillStyle = design.background; context.fillRect(0, 0, canvas.width, canvas.height) }
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      canvas.toBlob(blob => { if (blob) { downloadBlob(blob, 'custom-stamp.png'); setStatus(`PNG downloaded at 300 DPI (${canvas.width} × ${canvas.height} px).`) } else setStatus('The PNG could not be created.') }, 'image/png')
      URL.revokeObjectURL(image.src)
    }
    image.onerror = () => { URL.revokeObjectURL(image.src); setStatus('Could not render the SVG for PNG export.') }
    image.src = URL.createObjectURL(svgBlob)
  }

  async function exportPdf() {
    if (!svgRef.current) return
    try {
      const source = serializeStampSvg(svgRef.current)
      const svgBlob = new Blob([source], { type: 'image/svg+xml;charset=utf-8' })
      const image = new Image()
      image.crossOrigin = 'anonymous'
      image.src = URL.createObjectURL(svgBlob)
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(design.width / 25.4 * 300)
      canvas.height = Math.round(design.height / 25.4 * 300)
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Canvas export is unavailable.')
      if (!design.transparent) { context.fillStyle = design.background; context.fillRect(0, 0, canvas.width, canvas.height) }
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(image.src)
      const png = await new Promise<Uint8Array>((resolve, reject) => canvas.toBlob(blob => blob ? blob.arrayBuffer().then(buffer => resolve(new Uint8Array(buffer))) : reject(new Error('Could not render stamp.')), 'image/png'))
      const pdf = await PDFDocument.create()
      const page = pdf.addPage([design.width / 25.4 * 72, design.height / 25.4 * 72])
      const embedded = await pdf.embedPng(png)
      page.drawImage(embedded, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() })
      downloadBlob(new Blob([await pdf.save()], { type: 'application/pdf' }), 'custom-stamp.pdf')
      setStatus(`Print-size PDF downloaded (${design.width} × ${design.height} mm).`)
    } catch { setStatus('PDF export could not be created. Try downloading SVG or PNG instead.') }
  }

  function exportProject() { downloadBlob(new Blob([JSON.stringify({ schemaVersion: 1, tool: 'stamp', design }, null, 2)], { type: 'application/json' }), 'stamp-project.json'); setStatus('Editable project file downloaded.') }
  async function importProject(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget; const file = input.files?.[0]; if (!file) return
    try { const parsed = JSON.parse(await file.text()); if (parsed.tool !== 'stamp' || !parsed.design || typeof parsed.design !== 'object') throw new Error('Choose a Stamp Generator project JSON file.'); const imported = { ...initialDesign, ...parsed.design, topMode: parsed.design.topMode ?? parsed.design.textMode ?? initialDesign.topMode, bottomMode: parsed.design.bottomMode ?? parsed.design.textMode ?? initialDesign.bottomMode } as StampDesign; if (!['circle','oval','rectangle','rounded','hexagon','octagon','square'].includes(imported.shape) || !fonts.includes(imported.font) || !['straight', 'curved'].includes(imported.textMode) || !/^#[\da-f]{6}$/i.test(imported.ink) || !/^#[\da-f]{6}$/i.test(imported.background) || ![imported.top, imported.center, imported.bottom, imported.extra].every(value => typeof value === 'string' && value.length <= 160)) throw new Error('This stamp project contains invalid design settings.'); updateDesign({ ...imported, width: Math.min(100, Math.max(10, Number(imported.width) || 40)), height: Math.min(100, Math.max(10, Number(imported.height) || 40)), curvature: Math.min(150, Math.max(60, Number(imported.curvature) || 116)), border: Math.min(12, Math.max(1, Number(imported.border) || 5)), fontSize: Math.min(42, Math.max(18, Number(imported.fontSize) || 26)), logo: safeLogoData(imported.logo), watermark: normalizeWatermark(imported.watermark, initialDesign.watermark), ...stampExtras(imported) }); preBlankRef.current = null; setSelectedShapeId(null); setLogoSelected(false); setStatus('Stamp project opened.') } catch (error) { setStatus(error instanceof Error ? error.message : 'Could not open this project file.') }
    input.value = ''
  }

  async function saveNamedProject() {
    try {
      const project = { id: makeId(), name: projectName.trim() || 'Untitled stamp', tool: 'stamp' as const, updatedAt: new Date().toISOString(), payload: design }
      await saveProject(project); setProjects(await listProjects('stamp')); setStatus(`“${project.name}” saved in this browser.`)
    } catch { setStatus('Could not save to browser storage. Download the project JSON instead.') }
  }

  async function reopenProject(project: StudioProject) { preBlankRef.current = null; const saved = project.payload as Partial<StampDesign>; setDesign({ ...initialDesign, ...saved, logo: safeStoredLogo(saved.logo), watermark: normalizeWatermark(saved.watermark, initialDesign.watermark), topMode: saved.topMode ?? saved.textMode ?? initialDesign.topMode, bottomMode: saved.bottomMode ?? saved.textMode ?? initialDesign.bottomMode, ...stampExtras(saved) }); setSelectedShapeId(null); setLogoSelected(false); setProjectName(project.name); setStatus(`Opened “${project.name}”.`) }
  async function deleteProject(project: StudioProject) { try { await removeProject(project.id); setProjects(await listProjects('stamp')); setStatus(`“${project.name}” deleted.`) } catch { setStatus('Could not delete this saved project.') } }
  async function saveBrandProfile() { try { const brand = { id: makeId(), name: brandName.trim() || design.center || 'My brand', company: design.center, tagline: design.top, email: '', phone: '', website: '', address: design.bottom, primary: design.ink, accent: design.ink, logo: design.logo, updatedAt: new Date().toISOString() }; await saveBrand(brand); setBrands(await listBrands<BrandKit>()); setStatus(`Brand profile “${brand.name}” saved for both design tools.`) } catch { setStatus('Could not save a shared brand profile in browser storage.') } }
  function applyBrandProfile(brand: BrandKit) { updateDesign({ center: brand.company, top: brand.tagline, bottom: brand.address, ink: /^#[\da-f]{6}$/i.test(brand.primary) ? brand.primary : design.ink, logo: safeStoredLogo(brand.logo) }); setStatus(`Brand profile “${brand.name}” applied.`) }
  function changeDimension(axis: 'width' | 'height', value: string) {
    if (axis === 'width') setWidthInput(value)
    else setHeightInput(value)
    const parsed = Number(value)
    if (value === '' || !Number.isFinite(parsed) || parsed < 10 || parsed > 100) return
    if (!aspectLocked) { updateDesign({ [axis]: parsed }); return }
    const aspect = design.width / design.height
    const nextWidth = axis === 'width' ? parsed : parsed * aspect
    const nextHeight = axis === 'height' ? parsed : parsed / aspect
    const width = Math.min(100, Math.max(10, nextWidth))
    const height = Math.min(100, Math.max(10, nextHeight))
    setWidthInput(String(Number(width.toFixed(1))))
    setHeightInput(String(Number(height.toFixed(1))))
    updateDesign({ width, height })
  }

  function commitDimension(axis: 'width' | 'height') {
    const draft = axis === 'width' ? widthInput : heightInput
    const value = Math.min(100, Math.max(10, Number(draft) || design[axis]))
    if (aspectLocked) {
      // Committing a clamped/partial entry must keep the locked aspect ratio,
      // exactly as live typing does, instead of resizing one axis alone.
      const aspect = design.width / design.height
      const width = Math.min(100, Math.max(10, axis === 'width' ? value : value * aspect))
      const height = Math.min(100, Math.max(10, axis === 'height' ? value : value / aspect))
      setWidthInput(String(Number(width.toFixed(1))))
      setHeightInput(String(Number(height.toFixed(1))))
      if (design.width !== width || design.height !== height) updateDesign({ width, height })
      return
    }
    if (design[axis] !== value) updateDesign({ [axis]: value })
    if (axis === 'width') setWidthInput(String(value))
    else setHeightInput(String(value))
  }

  const dimensionControl = (axis: 'width' | 'height') => <label className="studio-field"><span>{axis === 'width' ? 'Width (mm)' : 'Height (mm)'}</span><input type="number" min="10" max="100" step="1" value={axis === 'width' ? widthInput : heightInput} onChange={event => changeDimension(axis, event.target.value)} onBlur={() => commitDimension(axis)} /></label>
  const control = (label: string, value: string, onChange: (value: string) => void, type = 'text') => <label className="studio-field"><span>{label}</span><input type={type} value={value} onChange={event => onChange(event.target.value)} /></label>

  return <section className={`design-studio stamp-studio studio-mobile-app${appOpen ? ' is-mobile-app' : ''}${previewCollapsed ? ' is-preview-collapsed' : ''}`} aria-label="Stamp Generator workspace">
    <div className="studio-topbar"><div className="studio-project-name"><span className="studio-app-mark"><Shield size={17}/></span><div><strong>Stamp studio</strong><span>{savedState || status}</span></div></div><div className="studio-top-actions"><button type="button" className="studio-icon-button" aria-label="Undo" disabled={!history.length} onClick={() => { const previous = history.at(-1); if (!previous) return; setFuture(items => [design, ...items]); setDesign(previous); setHistory(items => items.slice(0, -1)) }}><Undo2/></button><button type="button" className="studio-icon-button" aria-label="Redo" disabled={!future.length} onClick={() => { const next = future[0]; if (!next) return; setHistory(items => [...items, design]); setDesign(next); setFuture(items => items.slice(1)) }}><Redo2/></button><label className="studio-name-input"><span className="sr-only">Project name</span><input value={projectName} onChange={event => setProjectName(event.target.value)} aria-label="Project name" /></label>{appOpen && <button type="button" className="doc-preview-toggle" onClick={() => setPreviewCollapsed(v => !v)} aria-pressed={previewCollapsed}>{previewCollapsed ? <ChevronDown size={14}/> : <ChevronUp size={14}/>} {previewCollapsed ? 'Show preview' : 'Hide preview'}</button>}<button type="button" className="doc-app-toggle" onClick={() => setAppOpen(v => !v)} aria-pressed={appOpen}>{appOpen ? <Minimize2 size={14}/> : <Maximize2 size={14}/>} {appOpen ? 'Close app' : 'App view'}</button><button type="button" className="studio-secondary" onClick={() => void saveNamedProject()}><Save size={15}/> Save</button><button type="button" className="studio-primary" onClick={() => { setPanelExpanded(false); setActivePanel("production") }} aria-label="Open export and download options"><Download size={15}/> Export</button></div></div>
      <div className="stamp-editor-layout">
        <nav className="studio-workspace-nav stamp-workspace-nav stamp-tool-launchers" aria-label="Stamp controls">
      <button type="button" aria-pressed={!activePanel} onClick={() => { stashBeforeBlank(); updateDesign({ ...initialDesign, template: 'blank', top: '', center: '', bottom: '', extra: '' }); setSelectedShapeId(null); setLogoSelected(false); setPanelExpanded(false); setActivePanel(null) }}><Plus size={15}/> Blank Stamp</button>
      <button type="button" aria-expanded={activePanel === 'templates'} aria-pressed={activePanel === 'templates'} onClick={() => { setPanelExpanded(false); setActivePanel(value => value === 'templates' ? null : 'templates') }}><Layers3 size={15}/> Templates</button>
      <button type="button" aria-expanded={activePanel === 'details'} aria-pressed={activePanel === 'details'} onClick={() => { setPanelExpanded(false); setActivePanel(value => value === 'details' ? null : 'details') }}><FileText size={15}/> Text details</button>
      <button type="button" aria-expanded={activePanel === 'shape'} aria-pressed={activePanel === 'shape'} onClick={() => { setPanelExpanded(false); setActivePanel(value => value === 'shape' ? null : 'shape') }}><Shield size={15}/> Shapes & border</button>
      <button type="button" aria-expanded={activePanel === 'style'} aria-pressed={activePanel === 'style'} onClick={() => { setPanelExpanded(false); setActivePanel(value => value === 'style' ? null : 'style') }}><Palette size={15}/> Ink & type</button>
      <button type="button" aria-expanded={activePanel === 'logo'} aria-pressed={activePanel === 'logo'} onClick={() => { setPanelExpanded(false); setActivePanel(value => value === 'logo' ? null : 'logo') }}><ImagePlus size={15}/> Logo</button>
      <button type="button" aria-expanded={activePanel === 'brand'} aria-pressed={activePanel === 'brand'} onClick={() => { setPanelExpanded(false); setActivePanel(value => value === 'brand' ? null : 'brand') }}><Save size={15}/> Brand & projects</button>
      <span className="studio-workspace-nav-note stamp-rail-hint">Swipe for more controls →</span><button type="button" aria-pressed={!activePanel} onClick={() => { setPanelExpanded(false); setActivePanel(null) }}><Eye size={15}/> Live preview</button>
    </nav>
    <div className="studio-shell stamp-focused-shell" data-active-panel={activePanel || ''}>
      <aside id="stamp-template-panel" className={`studio-panel studio-template-panel stamp-floating-panel ${activePanel === 'templates' ? 'is-open' : 'is-closed'} ${panelExpanded ? 'is-expanded' : ''}`} aria-label="Stamp templates"><div className="studio-panel-heading"><div><span className="studio-kicker">START WITH A STYLE</span><h2>Templates <small>{templates.length}</small></h2></div><div className="stamp-panel-actions"><button className="studio-sheet-toggle" type="button" aria-expanded={panelExpanded} aria-label={panelExpanded ? 'Collapse templates panel' : 'Expand templates panel'} onClick={() => setPanelExpanded(value => !value)}><Expand size={15}/><span>{panelExpanded ? 'Collapse' : 'Expand'}</span></button><button className="studio-mobile-close" type="button" aria-label="Close templates" onClick={() => { setPanelExpanded(false); setActivePanel(null) }}><X/></button></div></div><label className="studio-search"><Search size={15}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Find a stamp" aria-label="Search stamp templates" /></label><div className="studio-filter-row" aria-label="Template category">{categories.map(category => <button type="button" key={category} className={activeCategory === category ? 'is-active' : ''} onClick={() => setActiveCategory(category)}>{category}</button>)}</div><div className="stamp-template-list">{filteredTemplates.map((template, index) => <button type="button" className={`stamp-template-card ${design.template === template.id ? 'is-selected' : ''}`} key={template.id} onClick={() => applyTemplate(template)}><span className={`stamp-mini-preview mini-${template.shape}`} style={{ color: design.ink }}><span>{template.center || template.top || 'CUSTOM'}</span></span><span><strong>{template.name}</strong><small>{template.group} · {index + 1} of {filteredTemplates.length}</small></span><ChevronDown className="template-chevron" size={15}/></button>)}</div></aside>
      <main id="stamp-preview-canvas" className="studio-canvas-column"><div className="studio-canvas-toolbar"><div className="studio-canvas-label"><span className="studio-live-dot"/> Live preview <span className="studio-separator">/</span> {design.width} × {design.height} mm</div><div className="studio-zoom-controls"><button type="button" aria-label="Zoom out" onClick={() => setZoom(value => Math.max(65, value - 10))}><Minus/></button><span>{zoom}%</span><button type="button" aria-label="Zoom in" onClick={() => setZoom(value => Math.min(130, value + 10))}><Plus/></button><button type="button" aria-label="Expand to full preview" title="Expand preview" onClick={() => setFullPreview(true)}><Expand/></button></div></div><div className="stamp-canvas-wrap"><div className={`stamp-canvas ${design.transparent ? 'is-transparent' : ''}`} style={{ transform: `scale(${zoom / 100})`, backgroundColor: design.transparent ? undefined : design.background }}>{!fullPreview && <div className="stamp-artwork-wrap" style={{ width: design.width * 6.5, containerType: 'inline-size' }}><StampArtwork design={design} svgRef={svgRef} onCurvatureChange={value => setDesign(current => ({ ...current, curvature: value }))}/><WatermarkOverlay value={design.watermark} ghost size="medium" allowCopy color={design.ink} onChange={watermark => updateDesign({ watermark })} onDelete={() => updateDesign({ watermark: clearedWatermark(design.watermark) })} />{design.logo && <WatermarkPositioner x={design.mirrored ? 100 - design.logoX : design.logoX} y={design.logoY} rotation={design.mirrored ? -design.logoRotation : design.logoRotation} scale={{ x: design.logoScale, y: design.logoScale }} onMove={(x, y) => setDesign(current => ({ ...current, logoX: current.mirrored ? 100 - x : x, logoY: y }))} onRotate={rotation => setDesign(current => ({ ...current, logoRotation: current.mirrored ? -rotation : rotation }))} onScale={next => setDesign(current => ({ ...current, logoScale: Math.abs(next.x - current.logoScale) > 0.001 ? next.x : next.y }))} label="stamp logo" className="wm-positioner doc-logo-positioner" selected={logoSelected} onSelect={() => { setLogoSelected(true); setSelectedShapeId(null) }} onDelete={() => { updateDesign({ logo: '' }); setLogoSelected(false) }}><img src={design.logo} alt="" draggable={false} style={{ width: '15cqw', height: '12cqw', objectFit: 'contain', visibility: 'hidden' }} /></WatermarkPositioner>}<DocShapeLayer ghost shapes={design.shapes} selectedId={selectedShapeId} onSelect={id => { setSelectedShapeId(id); if (id) setLogoSelected(false) }} onChange={shapes => setDesign(current => ({ ...current, shapes }))} /></div>}</div></div><div className="studio-canvas-footer"><span>{design.shape.charAt(0).toUpperCase() + design.shape.slice(1)} stamp <span>·</span> {design.mirrored ? 'Mirrored production artwork' : 'Readable artwork'}</span><button type="button" className="studio-text-button" onClick={() => updateDesign({ transparent: !design.transparent })}>{design.transparent ? 'Preview on paper' : 'Show transparency'}</button></div><div className="studio-status" role="status">{status}</div></main>
      <aside id="stamp-controls-panel" className={`studio-panel studio-controls-panel stamp-floating-panel ${activePanel && activePanel !== 'templates' ? 'is-open' : 'is-closed'} ${panelExpanded ? 'is-expanded' : ''}`} aria-label="Stamp design controls"><div className="studio-panel-heading"><div><span className="studio-kicker">MAKE IT YOURS</span><h2>{activePanel === "production" ? "Export & downloads" : activePanel === "brand" ? "Brand & projects" : activePanel === "details" ? "Text details" : activePanel === "shape" ? "Shape, border & elements" : activePanel === "style" ? "Ink & type" : activePanel === "logo" ? "Logo & watermark" : "Design settings"}</h2></div><div className="stamp-panel-actions"><button className="studio-sheet-toggle" type="button" aria-expanded={panelExpanded} aria-label={panelExpanded ? 'Collapse design settings panel' : 'Expand design settings panel'} onClick={() => setPanelExpanded(value => !value)}><Expand size={15}/><span>{panelExpanded ? 'Collapse' : 'Expand'}</span></button><button className="studio-mobile-close" type="button" aria-label="Close design settings" onClick={() => { setPanelExpanded(false); setActivePanel(null) }}><X/></button></div></div><section className="studio-control-group" data-stamp-panel="details"><div className="studio-control-title"><span>Stamp details</span><Layers3 size={15}/></div>{control('Top text', design.top, value => updateDesign({ top: value }))}{control('Center text', design.center, value => updateDesign({ center: value }))}{control('Bottom text', design.bottom, value => updateDesign({ bottom: value }))}{control('Small text line', design.extra, value => updateDesign({ extra: value }))}<div className="stamp-text-modes"><div><span>Top text path</span><div className="stamp-text-mode" role="group" aria-label="Top text path"><button type="button" aria-pressed={design.topMode === 'straight'} onClick={() => updateDesign({ topMode: 'straight' })}>Straight</button><button type="button" aria-pressed={design.topMode === 'curved'} onClick={() => updateDesign({ topMode: 'curved' })}>Curved</button></div></div><div><span>Bottom text path</span><div className="stamp-text-mode" role="group" aria-label="Bottom text path"><button type="button" aria-pressed={design.bottomMode === 'straight'} onClick={() => updateDesign({ bottomMode: 'straight' })}>Straight</button><button type="button" aria-pressed={design.bottomMode === 'curved'} onClick={() => updateDesign({ bottomMode: 'curved' })}>Curved</button></div></div></div>{(design.topMode === 'curved' || design.bottomMode === 'curved') && <label className="studio-field stamp-curvature-control"><span>Curve radius <b>{design.curvature}</b></span><input type="range" min="60" max="150" step="1" value={design.curvature} aria-label="Curve radius" onChange={event => setDesign(current => ({ ...current, curvature: Number(event.target.value) }))}/><small>Adjusts path curvature only. Drag the blue handle in the preview.</small></label>}{stampOverflowWarnings(design).length > 0 && <p className="stamp-fit-warning" role="status">Text is very long and was shrunk to its minimum readable size: {stampOverflowWarnings(design).join(', ')}. Shorten it for a cleaner stamp.</p>}</section><section className="studio-control-group" data-stamp-panel="shape"><div className="studio-control-title"><span>Shape &amp; border</span></div><label className="studio-field"><span>Shape</span><select value={design.shape} onChange={event => updateDesign({ shape: event.target.value as StampShape })}>{['circle','oval','square','rectangle','rounded','hexagon','octagon'].map(shape => <option key={shape} value={shape}>{shape[0].toUpperCase()+shape.slice(1)}</option>)}</select></label><div className="studio-two-fields">{dimensionControl('width')}{dimensionControl('height')}</div><label className="studio-check"><input type="checkbox" checked={aspectLocked} onChange={event => setAspectLocked(event.target.checked)}/> Lock aspect ratio</label><label className="studio-field"><span>Border weight <b>{design.border}px</b></span><input type="range" min="1" max="12" value={design.border} onChange={event => updateDesign({ border: Number(event.target.value) })}/></label><label className="studio-check"><input type="checkbox" checked={design.innerRing} onChange={event => updateDesign({ innerRing: event.target.checked })}/> Add inner border</label></section><section className="studio-control-group" data-stamp-panel="shape"><DocShapeControls shapes={design.shapes} onChange={shapes => updateDesign({ shapes })} selectedId={selectedShapeId} onSelect={id => { setSelectedShapeId(id); if (id) setLogoSelected(false) }} accent={design.ink} help="Shapes land on the stamp artwork ready to drag. Dotted guides snap to the centre/middle; handles resize, rotate, copy and delete. Shapes are included in PNG, SVG, PDF and project files, and stay readable when the stamp is mirrored for a die." /></section><section className="studio-control-group" data-stamp-panel="style"><div className="studio-control-title"><span>Ink &amp; type</span></div><div className="studio-color-row"><label><span>Ink color</span><input type="color" value={design.ink} onChange={event => updateDesign({ ink: event.target.value })}/></label><label><span>Paper color</span><input type="color" value={design.background} onChange={event => updateDesign({ background: event.target.value })}/></label></div><label className="studio-field"><span>Typeface</span><select value={design.font} onChange={event => updateDesign({ font: event.target.value })}>{fonts.map(font => <option key={font} value={font}>{font.split(',')[0]}</option>)}</select></label><label className="studio-field"><span>Letter size <b>{design.fontSize}px</b></span><input type="range" min="18" max="42" value={design.fontSize} onChange={event => updateDesign({ fontSize: Number(event.target.value) })}/></label><label className="studio-check"><input type="checkbox" checked={design.distressed} onChange={event => updateDesign({ distressed: event.target.checked })}/> Light worn-ink texture</label></section><section className="studio-control-group" data-stamp-panel="logo"><div className="studio-control-title"><span>Logo or mark</span></div><input ref={logoRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" onChange={event => void loadLogo(event)}/><div className="studio-upload-row"><button className="studio-secondary studio-upload-button" type="button" onClick={() => logoRef.current?.click()}><ImagePlus size={15}/>{design.logo ? 'Replace logo' : 'Add a logo'}</button>{design.logo && <button className="studio-icon-button" type="button" aria-label="Remove logo" onClick={() => updateDesign({ logo: '' })}><X/></button>}<span>PNG, JPG, WebP or SVG</span></div>{design.logo && <><label className="studio-field"><span>Logo size · {Math.round(design.logoScale * 100)}%</span><input type="range" min="25" max="300" value={Math.round(design.logoScale * 100)} onChange={event => updateDesign({ logoScale: Number(event.target.value) / 100 })}/></label><label className="studio-field"><span>Logo rotation · {Math.round(design.logoRotation)}°</span><input type="range" min="-180" max="180" value={Math.round(design.logoRotation)} onChange={event => updateDesign({ logoRotation: Number(event.target.value) })}/></label><div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}><button type="button" className="studio-secondary" onClick={() => updateDesign({ logoX: 50 })}>Centre ↔</button><button type="button" className="studio-secondary" onClick={() => updateDesign({ logoY: 50 })}>Middle ↕</button><button type="button" className="studio-secondary" onClick={() => { updateDesign({ logo: '' }); setLogoSelected(false) }}>Delete logo</button></div><p className="studio-help">Tap the logo on the stamp to drag, resize, rotate or delete it. It mirrors with the stamp for die production.</p></>}</section><section className="studio-control-group" data-stamp-panel="logo"><WatermarkControls value={design.watermark} placeholder="e.g. DRAFT" onChange={watermark => updateDesign({ watermark })} note="Tap the watermark on the live preview to drag, resize, rotate or delete it. It is included in PNG, SVG and PDF downloads without the editing handles, and stays readable when the stamp itself is mirrored for a die." /></section><section className="studio-control-group" data-stamp-panel="production"><div className="studio-control-title"><span>Production &amp; files</span></div><label className="studio-check"><input type="checkbox" checked={design.mirrored} onChange={event => updateDesign({ mirrored: event.target.checked })}/> Mirror for rubber die</label><p className="studio-help">Mirrored artwork is for making a stamp die. The downloaded artwork will read in reverse.</p><div className="studio-export-grid"><button type="button" onClick={() => void exportPng()}><FileImage/>PNG <small>300 DPI</small></button><button type="button" onClick={() => void exportSvg()}><FileText/>SVG <small>Vector</small></button><button type="button" onClick={() => void exportPdf()}><FileText/>PDF <small>Print size</small></button><button type="button" onClick={exportProject}><FileJson/>Project <small>Editable JSON</small></button></div><input ref={importRef} type="file" accept="application/json,.json" className="sr-only" onChange={event => void importProject(event)}/><button type="button" className="studio-text-button studio-import-button" onClick={() => importRef.current?.click()}><Upload size={14}/> Open project file</button></section><section className="studio-control-group" data-stamp-panel="brand"><div className="studio-control-title"><span>Shared brand kit</span><small>Available in both tools</small></div><label className="studio-field"><span>Profile name</span><input value={brandName} onChange={event => setBrandName(event.target.value)}/></label><button type="button" className="studio-secondary studio-wide-button" onClick={() => void saveBrandProfile()}><Save size={14}/> Save brand profile</button><div className="studio-brand-list">{brands.map(brand => <button type="button" key={brand.id} onClick={() => applyBrandProfile(brand)}><span className="brand-swatch" style={{ background: brand.primary }}/><span>{brand.name}</span><ChevronDown size={14}/></button>)}{brands.length === 0 && <p className="studio-help">Save a profile to reuse its colors and details in the Letterhead Maker.</p>}</div></section><section className="studio-control-group studio-saved-projects" data-stamp-panel="brand"><div className="studio-control-title"><span>Saved projects</span><small>On this device</small></div><div className="studio-saved-project-list">{projects.filter(project => project.id !== 'stamp-autosave').map(project => <div className="studio-saved-project" key={project.id}><button type="button" onClick={() => void reopenProject(project)}>{project.name}</button><button type="button" aria-label={`Delete ${project.name}`} onClick={() => void deleteProject(project)}><X size={14}/></button></div>)}{projects.filter(project => project.id !== 'stamp-autosave').length === 0 && <p className="studio-help">Save a named version to reopen it here later.</p>}</div></section><button type="button" data-stamp-panel="brand" className="studio-reset-button" onClick={() => { if (window.confirm('Reset this stamp design?')) { preBlankRef.current = null; updateDesign(initialDesign); setStatus('Stamp design reset.') } }}><RotateCcw size={14}/> Reset design</button></aside>
      </div>
    </div>
<div className="studio-app-step-nav"><button type="button" disabled={appStepIndex <= 0} onClick={() => goAppStep(-1)}><ChevronLeft size={15}/> Back</button><span>{appStepLabels[appSteps[appStepIndex]]} · {appStepIndex + 1}/{appSteps.length}</span><button type="button" disabled={appStepIndex >= appSteps.length - 1} onClick={() => goAppStep(1)}>Next <ChevronRight size={15}/></button></div>
    {fullPreview && <div className={`stamp-full-preview preview-${previewBackground}`} role="dialog" aria-modal="true" aria-label="Full-window stamp preview"><div className="stamp-full-toolbar"><label>Preview background<select aria-label="Preview background" value={previewBackground} onChange={event => setPreviewBackground(event.target.value as typeof previewBackground)}><option value="checkerboard">Transparency checkerboard</option><option value="white">White paper</option><option value="contrast">Neutral contrast</option></select></label><div><button type="button" className="studio-secondary" onClick={() => setZoom(100)}>Fit to window</button><button type="button" className="studio-secondary" aria-label="Zoom out" onClick={() => setZoom(value => Math.max(65, value - 10))}><Minus/></button><span>{zoom}%</span><button type="button" className="studio-secondary" aria-label="Zoom in" onClick={() => setZoom(value => Math.min(180, value + 10))}><Plus/></button><button type="button" className="studio-secondary" onClick={() => setZoom(100)}>Reset zoom</button><button type="button" className="studio-icon-button" aria-label="Close full preview" onClick={() => setFullPreview(false)}><X/></button></div></div><div className="stamp-full-art" style={{ transform: `scale(${zoom / 100})` }}><StampArtwork design={design} svgRef={svgRef} onCurvatureChange={value => setDesign(current => ({ ...current, curvature: value }))} expanded/></div><p>Press Escape to return to the editor</p></div>}
    <div className="studio-privacy-note"><Check size={15}/> Your design and uploaded images stay in this browser. No account or upload required.</div>
  </section>
}
