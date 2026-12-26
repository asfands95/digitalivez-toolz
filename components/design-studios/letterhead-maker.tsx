'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Check, Copy, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Download, Expand, Maximize2, Minimize2, FileImage, FileJson, FileText, ImagePlus, Mail, MapPin, Minus, Palette, Phone, Plus, Redo2, Save, Search, Trash2, Undo2, Upload, X } from 'lucide-react'
import { PDFDocument, rgb } from 'pdf-lib'
import JSZip from 'jszip'
import { WatermarkPositioner } from '@/components/watermark-positioner'
import { useMobileAppShell } from '@/components/mobile-app-shell'
import { listBrands, listProjects, removeProject, saveBrand, saveProject, type StudioProject } from './storage'
import { SHAPE_DEFS, ShapeColorChips, ShapeGlyph, isShapeKind, safeShapeColor, shapeSvgElement, shapeWordPreset, type ShapeKind } from './shape-elements'

type LayoutKind = 'topline' | 'band' | 'sidebar' | 'centered' | 'split' | 'monogram' | 'minimal'
/** A shape element on the page. x/y are the centre in % of page width/height;
    scaleX/scaleY multiply the base box (18% of page width, square);
    fill/stroke are hex colours or 'none'; strokeWidth is in shape-box units
    (100 = element width); opacity is 0..1. */
type LetterShape = { id: string; kind: ShapeKind; x: number; y: number; rotation: number; scaleX: number; scaleY: number; fill: string; stroke: string; strokeWidth: number; opacity: number }
type LetterheadDesign = { template: string; company: string; tagline: string; person: string; title: string; email: string; phone: string; website: string; address: string; primary: string; accent: string; ink: string; font: string; page: 'A4' | 'Letter' | 'Legal' | 'A5'; landscape: boolean; layout: LayoutKind; logo: string; logoX: number; logoY: number; logoRotation: number; logoScale: number; watermark: string; watermarkImage: string; watermarkType: 'text' | 'image'; watermarkOpacity: number; watermarkX: number; watermarkY: number; watermarkRotation: number; watermarkScale: number; mode: 'blank' | 'letter'; date: string; recipient: string; recipientAddress: string; subject: string; greeting: string; body: string; closing: string; signature: string; footer: string; qr: boolean; qrData: string; snapToGrid: boolean; shapes: LetterShape[] }
type LetterheadTemplate = { id: string; name: string; group: string; layout: LayoutKind; primary: string; accent: string; ink: string; company: string; tagline: string; footer: string }
type BrandKit = { id: string; name: string; company: string; tagline: string; email: string; phone: string; website: string; address: string; primary: string; accent: string; logo: string; updatedAt: string }

const templateSeed: Omit<LetterheadTemplate, 'id' | 'name' | 'group' | 'company' | 'tagline' | 'footer'>[] = [
  { layout: 'topline', primary: '#1e293b', accent: '#2563eb', ink: '#263548' }, { layout: 'band', primary: '#15375b', accent: '#d99c36', ink: '#243247' },
  { layout: 'minimal', primary: '#20262d', accent: '#8c9aa8', ink: '#344150' }, { layout: 'split', primary: '#2563eb', accent: '#f59e0b', ink: '#233247' },
  { layout: 'monogram', primary: '#192f50', accent: '#c29a5b', ink: '#2d3542' }, { layout: 'sidebar', primary: '#274661', accent: '#49a398', ink: '#29394a' },
  { layout: 'centered', primary: '#344054', accent: '#c27a5a', ink: '#303a48' }, { layout: 'topline', primary: '#172e4a', accent: '#8eb0c9', ink: '#263b4d' },
  { layout: 'band', primary: '#28443c', accent: '#bc9a5d', ink: '#303a38' }, { layout: 'minimal', primary: '#252c34', accent: '#d4a24c', ink: '#303943' },
  { layout: 'sidebar', primary: '#272c53', accent: '#7974bd', ink: '#34364c' }, { layout: 'split', primary: '#315b4e', accent: '#b9c98a', ink: '#303e39' },
  { layout: 'centered', primary: '#3a2f42', accent: '#b88ca5', ink: '#3c3540' }, { layout: 'topline', primary: '#1b4060', accent: '#47a1aa', ink: '#293947' },
  { layout: 'band', primary: '#202d3c', accent: '#a4b5c7', ink: '#2b3540' }, { layout: 'monogram', primary: '#462d37', accent: '#c79278', ink: '#44383b' },
  { layout: 'minimal', primary: '#51545a', accent: '#9eaa91', ink: '#40464a' }, { layout: 'sidebar', primary: '#183954', accent: '#50a4bf', ink: '#2b3d4b' },
  { layout: 'split', primary: '#4d4b45', accent: '#b99059', ink: '#3b3a37' }, { layout: 'centered', primary: '#324d60', accent: '#d1a773', ink: '#35434e' },
  { layout: 'band', primary: '#4c2935', accent: '#c79673', ink: '#46343a' }, { layout: 'topline', primary: '#2b4345', accent: '#88a59a', ink: '#354342' },
  { layout: 'monogram', primary: '#263149', accent: '#e2b758', ink: '#2f3847' }, { layout: 'minimal', primary: '#263f52', accent: '#5b8d9f', ink: '#303f4b' },
]
const templateNames = [
  ['Corporate', 'Apex executive', 'Northstar Group', 'Strategy · Integrity · Growth', 'NEW YORK · LONDON · SINGAPORE'],
  ['Corporate', 'Navy & gold', 'Sterling Partners', 'Trusted counsel since 1986', 'NEW YORK · BOSTON · CHICAGO'],
  ['Minimal', 'Quiet minimal', 'STUDIO / NORTH', 'Architecture · Interiors', 'PORTLAND  ·  OREGON  ·  97205'],
  ['Corporate', 'Modern geometric', 'FORM & FUNCTION', 'Creative company', 'DESIGN  /  DIGITAL  /  STRATEGY'],
  ['Corporate', 'Monogram corporate', 'MASON & MILLER', 'LEGAL PROFESSIONALS', 'CHICAGO  ·  ILLINOIS'],
  ['Professional', 'Consulting studio', 'CLEARVIEW ADVISORY', 'Better questions. Clear direction.', 'STRATEGY · OPERATIONS · RESEARCH'],
  ['Minimal', 'Centered stationery', 'VERDANT HOUSE', 'Landscape · Garden · Living', 'MADE WITH CARE IN AUSTIN'],
  ['Corporate', 'Classic business', 'HARBOR & FIELD', 'Independent since 1998', 'BOSTON  ·  NEW YORK  ·  MAINE'],
  ['Professional', 'Accounting practice', 'STONEBRIDGE ACCOUNTING', 'Clarity in every detail', 'CPA · TAX · BUSINESS ADVISORY'],
  ['Minimal', 'Thin-line letterhead', 'GOODLAND', 'Brand and communications', 'BROOKLYN · NEW YORK'],
  ['Professional', 'Law firm', 'WATERS & COLE', 'Attorneys at Law', 'COUNSEL · LITIGATION · MEDIATION'],
  ['Professional', 'Medical practice', 'RIVERBEND FAMILY CARE', 'Care for every chapter', 'PRIMARY CARE · WELLNESS'],
  ['Creative', 'Creative agency', 'MOTION / MATTER', 'Ideas made visible', 'CREATIVE STUDIO · LOS ANGELES'],
  ['Creative', 'Technology company', 'PLATFORM NINE', 'Technology for people', 'PRODUCT · ENGINEERING · DESIGN'],
  ['Corporate', 'Architecture firm', 'LINEAR ARCHITECTS', 'Form follows purpose', 'ARCHITECTURE · PLANNING · INTERIORS'],
  ['Creative', 'Luxury atelier', 'MAISON LUNE', 'Objects for everyday rituals', 'PARIS · NEW YORK'],
  ['Minimal', 'Warm neutral', 'COMMON TABLE', 'Food · Community · Culture', 'MADE SLOWLY · SHARED OFTEN'],
  ['Creative', 'Digital product studio', 'WAVELENGTH', 'A better signal for your business', 'PRODUCT DESIGN · DEVELOPMENT'],
  ['Professional', 'Real estate agency', 'KEYSTONE PROPERTY', 'Find a place to belong', 'RESIDENTIAL · COMMERCIAL · ADVISORY'],
  ['Professional', 'Education institute', 'OAK & RIVER ACADEMY', 'Learning with purpose', 'EST. 1974 · AUSTIN, TEXAS'],
  ['Creative', 'Boutique hospitality', 'THE WILLOW HOTEL', 'A thoughtful place to stay', 'SAVANNAH · GEORGIA'],
  ['Corporate', 'Engineering company', 'SUMMIT ENGINEERING', 'Built for what comes next', 'CIVIL · STRUCTURAL · ENVIRONMENTAL'],
  ['Corporate', 'Executive monogram', 'BELL & ROWE', 'Independent wealth counsel', 'PLAN WITH PURPOSE'],
  ['Minimal', 'Left aligned clean', 'FIELDWORK SUPPLY', 'Tools for a more thoughtful life', 'PORTLAND, OR · EST. 2004'],
]
const templates: LetterheadTemplate[] = templateSeed.map((seed, index) => { const [group, name, company, tagline, footer] = templateNames[index]; return { ...seed, id: `letter-${index + 1}`, group, name, company, tagline, footer } })
const initialLetterhead: LetterheadDesign = { template: templates[0].id, company: templates[0].company, tagline: templates[0].tagline, person: '', title: '', email: 'hello@example.com', phone: '+1 (555) 010-2040', website: 'www.example.com', address: '120 Market Street, Portland, OR 97205', primary: templates[0].primary, accent: templates[0].accent, ink: templates[0].ink, font: 'Georgia, serif', page: 'A4', landscape: false, layout: templates[0].layout, logo: '', logoX: 14, logoY: 9.5, logoRotation: 0, logoScale: 1, watermark: '', watermarkImage: '', watermarkType: 'text', watermarkOpacity: 10, watermarkX: 50, watermarkY: 50, watermarkRotation: 0, watermarkScale: 1, mode: 'blank', date: new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10), recipient: '', recipientAddress: '', subject: '', greeting: 'Dear [Name],', body: '', closing: 'Sincerely,', signature: '', footer: templates[0].footer, qr: false, qrData: 'https://example.com', snapToGrid: false, shapes: [] }
const letterFonts = ['Georgia, serif', 'Arial, sans-serif', 'Times New Roman, serif', 'Trebuchet MS, sans-serif', 'Palatino, serif', 'Verdana, sans-serif', 'Courier New, monospace', 'Garamond, serif', 'system-ui, sans-serif', 'Arial Narrow, sans-serif', 'Tahoma, sans-serif', 'Baskerville, serif', 'Cambria, serif', 'Calibri, sans-serif', 'Century Gothic, sans-serif']
const makeId = () => globalThis.crypto?.randomUUID?.() ?? `project-${Date.now()}`
function sanitizeShapes(value: unknown): LetterShape[] {
  if (!Array.isArray(value)) return []
  const clamp = (input: unknown, min: number, max: number, fallback: number) =>
    typeof input === 'number' && Number.isFinite(input) ? Math.max(min, Math.min(max, input)) : fallback
  return value.slice(0, 40).flatMap(item => {
    if (!item || typeof item !== 'object' || !isShapeKind((item as LetterShape).kind)) return []
    const shape = item as Partial<LetterShape>
    return [{
      id: typeof shape.id === 'string' && shape.id ? shape.id.slice(0, 64) : makeId(),
      kind: shape.kind as ShapeKind,
      x: clamp(shape.x, 0, 100, 50), y: clamp(shape.y, 0, 100, 50),
      rotation: clamp(shape.rotation, -360, 360, 0),
      scaleX: clamp(shape.scaleX, 0.1, 4, 1), scaleY: clamp(shape.scaleY, 0.1, 4, 1),
      fill: safeShapeColor(shape.fill, '#d8b66e'),
      stroke: safeShapeColor(shape.stroke, 'none'),
      strokeWidth: clamp(shape.strokeWidth, 0, 24, 4),
      opacity: clamp(shape.opacity, 0, 1, 1),
    }]
  })
}
const xml = (value: string) => value.replace(/[<>&'"]/g, character => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[character]!)
function download(blob: Blob, filename: string) { const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; document.body.append(anchor); anchor.click(); anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1500) }
function dataUrlFromSvg(source: string) { return `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(source)))}` }
function pagePixelSize(design: LetterheadDesign, dpi: number) { const sizes: Record<LetterheadDesign['page'], [number, number]> = { A4: [210, 297], Letter: [215.9, 279.4], Legal: [215.9, 355.6], A5: [148, 210] }; const [width, height] = sizes[design.page]; const oriented = design.landscape ? [height, width] : [width, height]; return oriented.map(value => Math.round(value / 25.4 * dpi)) as [number, number] }
function pagePointSize(design: LetterheadDesign): [number, number] {
  const sizes: Record<LetterheadDesign['page'], [number, number]> = { A4: [595.2756, 841.8898], Letter: [612, 792], Legal: [612, 1008], A5: [419.5276, 595.2756] }
  const [width, height] = sizes[design.page]
  return design.landscape ? [height, width] : [width, height]
}
function pageAspectRatio(design: LetterheadDesign) { const [width, height] = pagePointSize(design); return width / height }
function pageMarginInches(design: LetterheadDesign) { const [width] = pagePointSize(design); return (Math.min(width * 0.085, 58) / 72).toFixed(1) }
function estimateTextWidth(value: string, fontSize: number) {
  let width = 0
  for (const character of value) {
    if (character === ' ') width += 0.3
    else if ("ilj.,:;'|!".includes(character)) width += 0.3
    else if ('mwMW@%'.includes(character)) width += 0.92
    else if (/[A-Z]/.test(character)) width += 0.68
    else if (/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(character)) width += 0.58
    else if (/[0-9]/.test(character)) width += 0.56
    else width += 0.52
  }
  return width * fontSize
}
const isRtlText = (value: string) => /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(value)
function colorLuminance(hex: string) {
  const match = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex)
  if (!match) return 0
  const [r, g, b] = match.slice(1).map(part => { const channel = parseInt(part, 16) / 255; return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4 })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function wrapDocumentText(value: string, maxWidth: number, fontSize: number) {
  const lines: string[] = []
  for (const paragraph of value.split('\n')) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean)
    if (!words.length) { if (value.includes('\n')) lines.push(''); continue }
    let line = ''
    for (const word of words) {
      const segments: string[] = []
      if (estimateTextWidth(word, fontSize) > maxWidth) {
        let segment = ''
        for (const character of word) {
          if (segment && estimateTextWidth(segment + character, fontSize) > maxWidth) { segments.push(segment); segment = character }
          else segment += character
        }
        if (segment) segments.push(segment)
      } else segments.push(word)
      for (const segment of segments) {
        const candidate = line ? `${line} ${segment}` : segment
        if (line && estimateTextWidth(candidate, fontSize) > maxWidth) { lines.push(line); line = segment }
        else line = candidate
      }
    }
    if (line) lines.push(line)
  }
  return lines
}

function svgTextLines(value: string, x: number, y: number, maxWidth: number, fontSize: number, color: string, family = 'Arial, sans-serif', weight = '400', lineHeight = 1.35, anchor = 'start', maxLines = Number.POSITIVE_INFINITY) {
  const lines = wrapDocumentText(value, maxWidth, fontSize)
  const visibleLines = lines.slice(0, maxLines)
  if (lines.length > maxLines && visibleLines.length) {
    let last = visibleLines.length - 1
    let shortened = visibleLines[last]
    while (shortened.length > 1 && estimateTextWidth(shortened + '…', fontSize) > maxWidth) shortened = shortened.slice(0, -1)
    visibleLines[last] = shortened + '…'
  }
  return visibleLines.map((line, index) => {
    const rtl = isRtlText(line)
    const effectiveAnchor = rtl && anchor === 'start' ? 'end' : rtl && anchor === 'end' ? 'start' : anchor
    const effectiveX = rtl && anchor === 'start' ? x + maxWidth : rtl && anchor === 'end' ? x - maxWidth : x
    return `<text x="${effectiveX}" y="${y + index * fontSize * lineHeight}" text-anchor="${effectiveAnchor}"${rtl ? ' direction="rtl" unicode-bidi="plaintext"' : ''} font-family="${xml(family)}, Arial, sans-serif" font-size="${fontSize}" font-weight="${weight}" fill="${color}">${xml(line)}</text>`
  }).join('')
}

function makeSvg(design: LetterheadDesign, body = '', qrSvg = '', includeOverlays = true) {
  const [pageWidth, pageHeight] = pagePointSize(design)
  const margin = Math.min(pageWidth * 0.085, 58)
  const contentWidth = pageWidth - margin * 2
  const isSidebar = design.layout === 'sidebar'
  const isBand = design.layout === 'band'
  const isSplit = design.layout === 'split'
  const isCentered = design.layout === 'centered'
  const isDarkHeader = isBand || isSplit
  const headerTextOnPrimary = colorLuminance(design.primary) > 0.35 ? '#1f2937' : '#ffffff'
  const headerMutedOnPrimary = colorLuminance(design.primary) > 0.35 ? '#374151' : '#e8eef4'
  const titleColor = isDarkHeader ? headerTextOnPrimary : design.primary
  const baseHeaderHeight = pageHeight * (isBand ? 0.205 : isSplit ? 0.165 : 0.145)
  const headerTop = pageHeight * (isBand || isSplit ? 0.075 : 0.085)
  const accentHeight = Math.max(2, pageWidth * 0.006)
  const sidebarWidth = Math.max(18, pageWidth * 0.034)
  const identityStart = isSidebar ? sidebarWidth + pageWidth * 0.075 : margin
  const hasHeaderLogo = Boolean(design.logo && design.logoY < 22 && design.logoX < 30 && !isCentered)
  const logoBox = pageWidth * 0.09 * design.logoScale
  const isMonogram = design.layout === 'monogram' && !design.logo
  const monogramBox = pageWidth * 0.085
  const identityX = isCentered ? pageWidth / 2 : identityStart + (hasHeaderLogo ? Math.min(logoBox, contentWidth * 0.24) + pageWidth * 0.035 : isMonogram ? monogramBox + pageWidth * 0.03 : 0)
  const contactX = pageWidth - margin
  const contactWidth = contentWidth * (isCentered ? 0.9 : 0.34)
  const identityWidth = isCentered ? contentWidth * 0.84 : Math.max(110, contactX - contactWidth - identityX - pageWidth * 0.055)
  const identityAnchor = isCentered ? 'middle' : 'start'
  const headingFontSize = Math.max(14, Math.min(23, pageWidth * 0.037, identityWidth * 0.105))
  const title = design.company || (design.template === 'blank' ? '' : 'Your Company Name')
  const titleWidth = estimateTextWidth(title, headingFontSize) * 1.08
  const fittedTitleSize = titleWidth > identityWidth ? Math.max(12.5, headingFontSize * identityWidth / titleWidth) : headingFontSize
  const headingLineCount = Math.min(2, Math.max(1, wrapDocumentText(title, identityWidth, fittedTitleSize).length))
  const headingY = headerTop + fittedTitleSize
  const taglineFontSize = Math.max(8, pageWidth * 0.016)
  const taglineLineCount = design.tagline ? Math.min(2, Math.max(1, wrapDocumentText(design.tagline, identityWidth, taglineFontSize).length)) : 0
  const taglineY = headingY + fittedTitleSize * 1.25 * headingLineCount
  const detailY = taglineY + taglineFontSize * 1.35 * taglineLineCount + 5
  const personLine = [design.person, design.title].filter(Boolean).join(' · ')
  const contactFontSize = 8.2
  const contactLineHeight = 13.2
  const contactLines = [personLine, design.email, design.phone, design.website].filter(Boolean).flatMap(value => wrapDocumentText(value, contactWidth, contactFontSize))
  const addressLines = wrapDocumentText(design.address, isCentered ? contentWidth : contactWidth, contactFontSize)
  const centeredContactLines = wrapDocumentText(contactLines.join('  ·  '), contentWidth, contactFontSize)
  const visibleContactLines = isCentered ? Math.min(centeredContactLines.length, 5) + Math.min(addressLines.length, 3) : Math.min(contactLines.length, 4) + Math.min(addressLines.length, 3)
  const contactStartY = isCentered ? detailY : headerTop + 12
  const identityEndY = taglineLineCount ? taglineY + (taglineLineCount - 1) * taglineFontSize * 1.42 + taglineFontSize : headingY + (headingLineCount - 1) * fittedTitleSize * 1.3
  const contactEndY = visibleContactLines ? contactStartY + (visibleContactLines - 1) * contactLineHeight + 10 : headerTop
  const logoEndY = hasHeaderLogo ? design.logoY / 100 * pageHeight + logoBox / 2 : 0
  const headerContentEnd = Math.max(identityEndY, contactEndY, logoEndY, isMonogram ? headerTop + monogramBox : 0)
  const headerHeight = isDarkHeader ? Math.min(pageHeight * 0.36, Math.max(baseHeaderHeight, headerContentEnd + pageHeight * 0.028)) : baseHeaderHeight
  const monogramInitials = title.split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word)).slice(0, 2).map(word => [...word].find(character => /[\p{L}\p{N}]/u.test(character)) ?? '').join('').toUpperCase()
  const monogramMarkup = isMonogram && monogramInitials ? `<g><circle cx="${identityStart + monogramBox / 2}" cy="${headerTop + monogramBox / 2}" r="${monogramBox / 2}" fill="none" stroke="${design.accent}" stroke-width="1.6"/><text x="${identityStart + monogramBox / 2}" y="${headerTop + monogramBox / 2}" text-anchor="middle" dominant-baseline="central" font-family="${xml(design.font.split(',')[0])}, Arial, sans-serif" font-size="${monogramBox * 0.36}" font-weight="700" fill="${design.primary}">${xml(monogramInitials)}</text></g>` : ''
  const shape = design.template === 'blank' ? '' : isSidebar
    ? `<rect width="${sidebarWidth}" height="${pageHeight}" fill="${design.primary}"/><rect x="${sidebarWidth}" width="${Math.max(3, pageWidth * 0.01)}" height="${pageHeight}" fill="${design.accent}"/>`
    : isBand || isSplit
      ? `<rect width="${pageWidth}" height="${headerHeight}" fill="${design.primary}"/><rect y="${headerHeight - accentHeight}" width="${pageWidth}" height="${accentHeight}" fill="${design.accent}"/>`
      : `<rect x="${margin}" y="${pageHeight * 0.062}" width="${contentWidth}" height="${design.layout === 'topline' ? accentHeight : Math.max(1, accentHeight * 0.45)}" fill="${design.accent}"/>`
  const logoMarkup = includeOverlays && design.logo ? `<g transform="translate(${design.logoX / 100 * pageWidth} ${design.logoY / 100 * pageHeight}) rotate(${design.logoRotation})"><image x="${-logoBox / 2}" y="${-logoBox / 2}" width="${logoBox}" height="${logoBox}" href="${xml(design.logo)}" preserveAspectRatio="xMidYMid meet"/></g>` : ''
  const watermarkMarkup = includeOverlays && (design.watermarkType === 'image' ? design.watermarkImage : design.watermark) ? `<g opacity="${design.watermarkOpacity / 100}" transform="translate(${design.watermarkX / 100 * pageWidth} ${design.watermarkY / 100 * pageHeight}) rotate(${design.watermarkRotation}) scale(${design.watermarkScale})">${design.watermarkType === 'image' ? `<image x="-90" y="-90" width="180" height="180" href="${xml(design.watermarkImage)}" preserveAspectRatio="xMidYMid meet"/>` : `<text text-anchor="middle" dominant-baseline="middle" font-family="Arial, sans-serif" font-size="${Math.min(pageWidth * 0.047, design.watermark ? pageWidth * 0.78 / Math.max(1, estimateTextWidth(design.watermark, 1)) : pageWidth * 0.047)}" font-weight="700" fill="#6b7280">${xml(design.watermark)}</text>`}</g>` : ''
  const shapeBox = pageWidth * 0.18
  const shapesMarkup = includeOverlays ? sanitizeShapes(design.shapes).map(shape =>
    `<g opacity="${shape.opacity}" transform="translate(${shape.x / 100 * pageWidth} ${shape.y / 100 * pageHeight}) rotate(${shape.rotation}) scale(${shapeBox / 100 * shape.scaleX} ${shapeBox / 100 * shape.scaleY})">${shapeSvgElement(shape.kind, shape.fill, shape.stroke, shape.strokeWidth)}</g>`
  ).join('') : ''
  const qrSize = Math.min(pageWidth * 0.13, pageHeight * 0.09)
  const footerText = design.footer || [design.address, design.website].filter(Boolean).join('  ·  ')
  const footerWidth = design.qr ? contentWidth - qrSize - 12 : contentWidth
  const footerLineCount = Math.max(1, wrapDocumentText(footerText, footerWidth, 8.5).length)
  const footerY = pageHeight - margin * 0.55 - (footerLineCount - 1) * 12
  const bodyTop = Math.max(pageHeight * (design.mode === 'letter' ? 0.29 : 0.26), headerContentEnd + pageHeight * 0.035, isDarkHeader ? headerHeight + pageHeight * 0.04 : 0)
  const bodyBottom = footerY - 14 - pageHeight * 0.045 - (design.qr ? qrSize * 0.35 : 0)
  const bodyFont = Math.max(10, pageWidth * 0.021)
  const bodyWidth = contentWidth
  const letterBlocks: { text: string; size: number; weight: string; gapBefore: number; maxLines: number }[] = design.mode === 'letter' ? [
    { text: design.date, size: 10, weight: '400', gapBefore: 0, maxLines: 1 },
    { text: design.recipient, size: 12, weight: '700', gapBefore: 18, maxLines: 2 },
    { text: design.recipientAddress, size: 10, weight: '400', gapBefore: 2, maxLines: 3 },
    { text: design.subject ? `Subject: ${design.subject}` : '', size: 11, weight: '700', gapBefore: 10, maxLines: 2 },
    { text: design.greeting, size: 11, weight: '400', gapBefore: 10, maxLines: 2 },
  ] : []
  let letterCursor = bodyTop + 4
  const letterHeadMarkup = letterBlocks.map(block => {
    if (!block.text.trim()) return ''
    letterCursor += block.gapBefore
    const lines = Math.min(block.maxLines, wrapDocumentText(block.text, contentWidth, block.size).length)
    const markup = svgTextLines(block.text, margin, letterCursor, contentWidth, block.size, design.ink, 'Arial, sans-serif', block.weight, 1.42, 'start', block.maxLines)
    letterCursor += lines * block.size * 1.42 + 3
    return markup
  }).join('')
  const bodyStart = design.mode === 'letter' ? letterCursor + 12 : bodyTop
  const bodyLineHeight = bodyFont * 1.52
  const wrappedBodyLines = body.split('\n').flatMap(paragraph => paragraph ? wrapDocumentText(paragraph, bodyWidth, bodyFont) : [''])
  const maxBodyLines = Math.max(0, Math.floor((bodyBottom - bodyStart - 58) / bodyLineHeight))
  const bodyLines = wrappedBodyLines.slice(0, maxBodyLines)
  if (wrappedBodyLines.length > bodyLines.length && bodyLines.length) {
    let lastLine = bodyLines.length - 1
    let shortened = bodyLines[lastLine]
    while (shortened.length > 1 && estimateTextWidth(shortened + '…', bodyFont) > bodyWidth) shortened = shortened.slice(0, -1)
    bodyLines[lastLine] = shortened + '…'
  }
  const bodyMarkup = bodyLines.map((line, index) => `<text x="${isRtlText(line) ? margin + bodyWidth : margin}" y="${bodyStart + index * bodyLineHeight}"${isRtlText(line) ? ` direction="rtl" unicode-bidi="plaintext" text-anchor="end"` : ''} font-family="${xml(design.font.split(',')[0])}, Arial, sans-serif" font-size="${bodyFont}" fill="${design.ink}">${xml(line)}</text>`).join('')
  const closingY = Math.min(bodyBottom - 44, bodyStart + (bodyLines.length + 1) * bodyLineHeight)
  const signatureY = Math.min(bodyBottom - 8, closingY + 28)
  const letterFields = design.mode === 'letter' ? [
    letterHeadMarkup,
    bodyMarkup,
    svgTextLines(design.closing, margin, closingY, contentWidth, 11, design.ink, 'Arial, sans-serif', '400', 1.42, 'start', 2),
    svgTextLines(design.signature, margin, signatureY, contentWidth, 14, design.primary, design.font.split(',')[0], '400', 1.4, 'start', 2),
  ].join('') : ''
  const qrMarkup = design.qr && qrSvg ? `<image href="${dataUrlFromSvg(qrSvg)}" x="${pageWidth - margin - qrSize}" y="${footerY - qrSize - 18}" width="${qrSize}" height="${qrSize}" preserveAspectRatio="xMidYMid meet"/>` : ''
  const contactColor = isDarkHeader ? headerTextOnPrimary : design.ink
  const taglineLines = svgTextLines(design.tagline, identityX, taglineY, identityWidth, taglineFontSize, isDarkHeader ? headerMutedOnPrimary : design.ink, 'Arial, sans-serif', '400', 1.42, identityAnchor, 2)
  const contactsMarkup = isCentered
    ? `${svgTextLines(contactLines.join('  ·  '), pageWidth / 2, contactStartY, contentWidth, contactFontSize, contactColor, 'Arial, sans-serif', '400', 1.5, 'middle', 5)}${addressLines.slice(0, 3).map((line, index) => `<text x="${pageWidth / 2}" y="${contactStartY + (Math.min(centeredContactLines.length, 5) + index) * contactLineHeight}" text-anchor="middle" font-family="Arial, sans-serif" font-size="${contactFontSize}" fill="${contactColor}">${xml(line)}</text>`).join('')}`
    : `${contactLines.slice(0, 4).map((line, index) => svgTextLines(line, contactX, contactStartY + index * contactLineHeight, contactWidth, contactFontSize, contactColor, 'Arial, sans-serif', '400', 1.5, 'end', 1)).join('')}${addressLines.slice(0, 3).map((line, index) => svgTextLines(line, contactX, contactStartY + (Math.min(contactLines.length, 4) + index) * contactLineHeight, contactWidth, contactFontSize, contactColor, 'Arial, sans-serif', '400', 1.5, 'end', 1)).join('')}`
  const background = `<rect width="${pageWidth}" height="${pageHeight}" fill="#ffffff"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${pageWidth} ${pageHeight}" width="${pageWidth}" height="${pageHeight}">${background}${shape}${watermarkMarkup}${monogramMarkup}${logoMarkup}${svgTextLines(title, identityX, headingY, identityWidth, fittedTitleSize, titleColor, design.font.split(',')[0], '700', 1.3, identityAnchor, 2)}${taglineLines}${contactsMarkup}${letterFields}${design.template === 'blank' ? '' : `<rect x="${margin}" y="${footerY - 14}" width="${contentWidth}" height="1" fill="${design.accent}"/>`}${svgTextLines(footerText, margin, footerY, footerWidth, 8.5, design.ink)}${shapesMarkup}${qrMarkup}</svg>`
}

function safeSvgData(svgText: string) {
  const parsed = new DOMParser().parseFromString(svgText, 'image/svg+xml')
  if (parsed.querySelector('parsererror') || parsed.documentElement.localName !== 'svg') throw new Error('Choose a valid SVG image.')
  parsed.querySelectorAll('script,foreignObject,iframe,object,embed,style,link,animate,set,a,form,button,input,audio,video,handler,listener,meta,base').forEach(element => element.remove())
  parsed.querySelectorAll('*').forEach(element => { for (const attribute of [...element.attributes]) { const name = attribute.name.toLowerCase(); const value = attribute.value.trim(); if (name.startsWith('on') || name === 'style' || ['src','action','formaction','poster','ping'].includes(name) || (['href', 'xlink:href'].includes(name) && !value.startsWith('#') && !/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z\d+/=]+$/i.test(value))) element.removeAttribute(attribute.name) } })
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

async function shrinkRasterImage(file: File) {
  const source = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('The image could not be read.')); reader.readAsDataURL(file) })
  try {
    const image = new Image(); image.src = source; await image.decode()
    const longest = Math.max(image.naturalWidth, image.naturalHeight)
    if (!longest || longest <= 1400) return source
    const scale = 1400 / longest
    const canvas = document.createElement('canvas'); canvas.width = Math.round(image.naturalWidth * scale); canvas.height = Math.round(image.naturalHeight * scale)
    const context = canvas.getContext('2d'); if (!context) return source
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png')
  } catch { return source }
}

async function createDocx(design: LetterheadDesign) {
  const zip = new JSZip()
  const pageDimensions: Record<LetterheadDesign['page'], [number, number]> = { A4: [11906, 16838], Letter: [12240, 15840], Legal: [12240, 20160], A5: [8391, 11906] }
  const [pageWidth, pageHeight] = pageDimensions[design.page]
  const paragraph = (text: string, style = '') => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${xml(text)}</w:t></w:r></w:p>`
  const [pagePtWidth, pagePtHeight] = pagePointSize(design)
  const emu = (pt: number) => Math.round(pt * 12700)
  const shapeRuns = sanitizeShapes(design.shapes).map((shape, index) => {
    const widthPt = pagePtWidth * 0.18 * shape.scaleX
    const heightPt = pagePtWidth * 0.18 * shape.scaleY
    const alpha = Math.round(Math.max(0, Math.min(1, shape.opacity)) * 100000)
    const fillXml = shape.kind === 'line' || shape.fill === 'none'
      ? '<a:noFill/>'
      : `<a:solidFill><a:srgbClr val="${shape.fill.replace('#', '')}"><a:alpha val="${alpha}"/></a:srgbClr></a:solidFill>`
    const strokeColor = shape.kind === 'line' && shape.stroke === 'none' ? (shape.fill !== 'none' ? shape.fill : '#111111') : shape.stroke
    const lineXml = strokeColor === 'none' || shape.strokeWidth <= 0
      ? '<a:ln><a:noFill/></a:ln>'
      : `<a:ln w="${emu(shape.strokeWidth / 100 * widthPt)}"><a:solidFill><a:srgbClr val="${strokeColor.replace('#', '')}"><a:alpha val="${alpha}"/></a:srgbClr></a:solidFill><a:round/></a:ln>`
    const rotation = Math.round((((shape.rotation + (shape.kind === 'pentagon' ? -90 : 0)) % 360) + 360) % 360 * 60000) // Word's homePlate points right; our pentagon points up
    return `<w:r><w:drawing><wp:anchor simplePos="0" relativeHeight="${251659264 + index}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${emu(shape.x / 100 * pagePtWidth - widthPt / 2)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="page"><wp:posOffset>${emu(shape.y / 100 * pagePtHeight - heightPt / 2)}</wp:posOffset></wp:positionV><wp:extent cx="${emu(widthPt)}" cy="${emu(heightPt)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${100 + index}" name="Shape ${index + 1}"/><wp:cNvGraphicFramePr/><a:graphic><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm rot="${rotation}"><a:off x="0" y="0"/><a:ext cx="${emu(widthPt)}" cy="${emu(heightPt)}"/></a:xfrm><a:prstGeom prst="${shapeWordPreset(shape.kind)}"><a:avLst/></a:prstGeom>${fillXml}${lineXml}</wps:spPr><wps:bodyPr/></wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`
  }).join('')
  const header = `<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape">${shapeRuns ? `<w:p>${shapeRuns}</w:p>` : ''}<w:p><w:pPr><w:jc w:val="left"/><w:pBdr><w:bottom w:val="single" w:sz="8" w:space="8" w:color="${design.accent.replace('#', '')}"/></w:pBdr></w:pPr><w:r><w:rPr><w:b/><w:color w:val="${design.primary.replace('#', '')}"/><w:sz w:val="30"/></w:rPr><w:t>${xml(design.company || 'Your Company Name')}</w:t></w:r></w:p>${paragraph(design.tagline)}${paragraph([design.person, design.title].filter(Boolean).join(' · '))}${paragraph([design.email, design.phone, design.website].filter(Boolean).join(' · '))}${paragraph(design.address.replace(/\n/g, ', '))}</w:hdr>`
  const footer = `<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${paragraph([design.address.replace(/\n/g, ', '), design.footer].filter(Boolean).join(' · '))}</w:ftr>`
  const letterBody = design.mode === 'letter' ? [paragraph(design.date), paragraph(''), paragraph(design.recipient), ...design.recipientAddress.split('\n').map(line => paragraph(line)), paragraph(''), paragraph(design.subject ? `Subject: ${design.subject}` : ''), paragraph(''), paragraph(design.greeting), ...design.body.split('\n').map(line => paragraph(line)), paragraph(''), paragraph(design.closing), paragraph(design.signature)].join('') : paragraph('')
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${letterBody}<w:sectPr><w:headerReference w:type="default" r:id="rId1" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><w:footerReference w:type="default" r:id="rId2" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"/><w:pgSz w:w="${design.landscape ? pageHeight : pageWidth}" w:h="${design.landscape ? pageWidth : pageHeight}"${design.landscape ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="2100" w:right="1000" w:bottom="1200" w:left="1000" w:header="600" w:footer="600"/></w:sectPr></w:body></w:document>`
  zip.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>')
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  zip.file('word/document.xml', document)
  zip.file('word/header1.xml', header)
  zip.file('word/footer1.xml', footer)
  zip.file('word/styles.xml', '<?xml version="1.0" encoding="UTF-8"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="22"/></w:rPr></w:style></w:styles>')
  zip.file('word/_rels/document.xml.rels', '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>')
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
}

export function LetterheadMaker() {
  const [design, setDesign] = useState(initialLetterhead)
  const [category, setCategory] = useState('All')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('Your document is saved locally in this browser.')
  const [saved, setSaved] = useState('')
  const [projects, setProjects] = useState<StudioProject[]>([])
  const [brands, setBrands] = useState<BrandKit[]>([])
  const [projectName, setProjectName] = useState('My company letterhead')
  const [brandName, setBrandName] = useState('My brand')
  const [zoom, setZoom] = useState(100)
  const [fullPreview, setFullPreview] = useState(false)
  const [previewBackground, setPreviewBackground] = useState<'checkerboard' | 'white' | 'contrast'>('contrast')
  const [previewZoom, setPreviewZoom] = useState(100)
  const [activePanel, setActivePanel] = useState<'templates' | 'identity' | 'assets' | 'style' | 'layout' | 'letter' | 'export' | null>(null)
  const [mobilePanelExpanded, setMobilePanelExpanded] = useState(false)
  const [appOpen, setAppOpen] = useState(false)
  // Owner 2026-12-25: app view is the default on mobile only; Close app returns to the page/SEO content. Desktop unchanged.
  // Owner 2026-12-26: mobile App view starts with all control windows CLOSED
  // (preview + bottom rail only); tapping a rail option opens it. Desktop unchanged.
  useEffect(() => { if (window.matchMedia('(max-width: 900px)').matches) { setAppOpen(true); } }, [])
  const [previewCollapsed, setPreviewCollapsed] = useState(false)
  useMobileAppShell(appOpen, activePanel, '.letterhead-floating-content')
  const appSteps = ['templates', 'identity', 'assets', 'style', 'layout', 'letter', 'export'] as const
  const appStepLabels: Record<string, string> = { templates: 'Templates', identity: 'Identity & contacts', assets: 'Logo, shapes & watermark', style: 'Colors & type', layout: 'Page layout', letter: 'Letter content', export: 'Export & saved work' }
  const appStepIndex = Math.max(0, appSteps.indexOf((activePanel || 'templates') as typeof appSteps[number]))
  const goAppStep = (dir: number) => { const next = appSteps[Math.min(appSteps.length - 1, Math.max(0, appStepIndex + dir))]; setMobilePanelExpanded(false); if (next === 'letter') update({ mode: 'letter' }); setActivePanel(next) }
  const [selectedOverlay, setSelectedOverlay] = useState<string | null>(null)
  const [hydrated, setHydrated] = useState(false)
  const [qrPreview, setQrPreview] = useState('')
  const [qrHolder, setQrHolder] = useState<HTMLDivElement | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const logoRef = useRef<HTMLInputElement>(null)
  const watermarkRef = useRef<HTMLInputElement>(null)
  // Undo/redo history (snapshot-by-effect with debounce, see below) and the
  // pre-blank design stashed so Blank -> template restores the content.
  const [historyPast, setHistoryPast] = useState<LetterheadDesign[]>([])
  const [historyFuture, setHistoryFuture] = useState<LetterheadDesign[]>([])
  const [historyPending, setHistoryPending] = useState(false)
  const historyBaselineRef = useRef<string | null>(null)
  const historySuppressRef = useRef(false)
  const preBlankRef = useRef<LetterheadDesign | null>(null)
  const buildSvg = () => makeSvg(design, design.mode === 'letter' ? design.body : '', qrPreview)
  const svg = useMemo(() => fullPreview ? buildSvg() : '', [design, qrPreview, fullPreview])
  const previewSvg = useMemo(() => makeSvg(design, design.mode === 'letter' ? design.body : '', qrPreview, false), [design, qrPreview])
  const filteredTemplates = useMemo(() => templates.filter(item => (category === 'All' || item.group === category) && `${item.name} ${item.group} ${item.company}`.toLowerCase().includes(search.toLowerCase())), [category, search])

  useEffect(() => {
    if (!fullPreview) return
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setFullPreview(false) }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [fullPreview])

  useEffect(() => {
    if (!activePanel) return
    const closeOnOutsideClick = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Element)) return
      if (target.closest('.letterhead-floating-panel, .letterhead-tool-launchers, .doc-app-toggle, .doc-preview-toggle, .studio-app-step-nav')) return
      setActivePanel(null)
    }
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setActivePanel(null)
    }
    document.addEventListener('pointerdown', closeOnOutsideClick)
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick)
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [activePanel])

  useEffect(() => {
    setHydrated(true)
    void Promise.all([listProjects('letterhead'), listBrands<BrandKit>()]).then(([savedProjects, savedBrands]) => {
      setProjects(savedProjects); setBrands(savedBrands)
      const draft = savedProjects.find(item => item.id === 'letterhead-autosave')
      if (draft) { const saved = draft.payload as Partial<LetterheadDesign>; const restored = { ...initialLetterhead, ...saved, shapes: sanitizeShapes(saved.shapes), logo: safeStoredLogo(saved.logo), watermarkImage: safeStoredLogo(saved.watermarkImage) }; historyBaselineRef.current = JSON.stringify(restored); setHistoryPast([]); setHistoryFuture([]); setHistoryPending(false); setDesign(restored) }
    }).catch(() => setStatus('Browser storage is unavailable; download a project file to keep a copy.'))
  }, [])

  useEffect(() => {
    if (!hydrated) return
    const timer = window.setTimeout(() => { void saveProject({ id: 'letterhead-autosave', name: 'Letterhead auto-save', tool: 'letterhead', updatedAt: new Date().toISOString(), payload: design }).then(() => setSaved('Saved on this device')).catch(() => setSaved('Auto-save unavailable')) }, 500)
    return () => window.clearTimeout(timer)
  }, [design, hydrated])

  // Undo/redo: every design change (update()/setDesign() in many places) is
  // snapshotted by effect, coalesced with a 600ms debounce so typing and
  // dragging become one step. The baseline is the last committed snapshot;
  // it is set on first run and reset when the autosaved draft is restored,
  // so undo never goes back to the pre-restore empty design. Restoring via
  // undo/redo sets the suppress flag so it does not record itself.
  useEffect(() => {
    if (!hydrated) return
    const serialized = JSON.stringify(design)
    if (historySuppressRef.current) { historySuppressRef.current = false; historyBaselineRef.current = serialized; setHistoryPending(false); return }
    if (historyBaselineRef.current === null) { historyBaselineRef.current = serialized; return }
    if (serialized === historyBaselineRef.current) { setHistoryPending(false); return }
    const previous = historyBaselineRef.current
    setHistoryPending(true)
    setHistoryFuture(current => current.length ? [] : current)
    const timer = window.setTimeout(() => {
      historyBaselineRef.current = serialized
      setHistoryPast(current => [...current.slice(-49), JSON.parse(previous) as LetterheadDesign])
      setHistoryPending(false)
    }, 600)
    return () => window.clearTimeout(timer)
  }, [design, hydrated])

  function undoDesign() {
    // Flush a not-yet-committed edit first: undo then steps back to the
    // last committed snapshot instead of skipping over it.
    const baseline = historyBaselineRef.current
    const target = historyPending && baseline ? JSON.parse(baseline) as LetterheadDesign : historyPast.at(-1)
    if (!target) return
    if (!(historyPending && baseline)) setHistoryPast(current => current.slice(0, -1))
    setHistoryFuture(current => [design, ...current].slice(0, 50))
    historySuppressRef.current = true
    setDesign(target)
    setStatus('Undone.')
  }
  function redoDesign() {
    const target = historyFuture[0]
    if (!target) return
    setHistoryPast(current => [...current.slice(-49), design])
    setHistoryFuture(current => current.slice(1))
    historySuppressRef.current = true
    setDesign(target)
    setStatus('Redone.')
  }

  useEffect(() => {
    let cancelled = false
    if (!design.qr || !qrHolder || !(design.qrData || design.website)) { setQrPreview(''); return }
    void import('qr-code-styling').then(async ({ default: QRCode }) => {
      const qr = new QRCode({ width: 130, height: 130, type: 'svg', data: design.qrData || design.website, margin: 4, qrOptions: { errorCorrectionLevel: 'M' }, dotsOptions: { color: design.primary, type: 'square' }, backgroundOptions: { color: '#ffffff' } })
      qr.append(qrHolder)
      const blob = await qr.getRawData('svg')
      if (!cancelled && blob) setQrPreview(blob instanceof Blob ? await blob.text() : new TextDecoder().decode(blob))
    }).catch(() => setStatus('QR preview could not be loaded; the letterhead editor is still available.'))
    return () => { cancelled = true; qrHolder.replaceChildren() }
  }, [design.qr, design.qrData, design.website, design.primary, qrHolder])

  function update(patch: Partial<LetterheadDesign>) { setDesign(current => ({ ...current, ...patch })) }
  const selectedShape = design.shapes.find(shape => shape.id === selectedOverlay) ?? null
  function addShape(kind: ShapeKind, label: string) {
    const wide = kind === 'line' || kind === 'arrow' || kind === 'rectangle' || kind === 'rounded'
    const shape: LetterShape = {
      id: makeId(), kind, x: 50, y: 42, rotation: 0,
      scaleX: wide ? 1.7 : 1, scaleY: kind === 'line' ? 0.35 : wide ? 0.55 : 1,
      fill: design.accent, stroke: kind === 'line' ? design.accent : 'none',
      strokeWidth: kind === 'line' ? 5 : 4, opacity: 1,
    }
    update({ shapes: [...design.shapes, shape] })
    setSelectedOverlay(shape.id)
    setStatus(`${label} shape added. Drag it on the page; use the handles to resize, rotate, copy or delete, and this panel for fill, outline and opacity.`)
  }
  function updateShape(id: string, patch: Partial<LetterShape>) {
    setDesign(current => ({ ...current, shapes: current.shapes.map(shape => shape.id === id ? { ...shape, ...patch } : shape) }))
  }
  function duplicateShape(shape: LetterShape) {
    const copy = { ...shape, id: makeId(), x: Math.min(94, shape.x + 4), y: Math.min(94, shape.y + 4) }
    update({ shapes: [...design.shapes, copy] })
    setSelectedOverlay(copy.id)
    setStatus('Shape copied.')
  }
  function deleteShape(id: string) {
    update({ shapes: design.shapes.filter(shape => shape.id !== id) })
    if (selectedOverlay === id) setSelectedOverlay(null)
    setStatus('Shape deleted.')
  }
  function letterheadHasContent(value: LetterheadDesign) {
    return Boolean(value.company.trim() || value.tagline.trim() || value.person.trim() || value.title.trim() || value.email.trim() || value.phone.trim() || value.website.trim() || value.address.trim() || value.footer.trim() || value.logo || value.watermark.trim() || value.watermarkImage || value.shapes.length || value.body.trim() || value.recipient.trim() || value.subject.trim() || value.signature.trim())
  }
  function startBlankLetterhead() {
    // Stash the pre-blank design (never an already-blank one) so choosing
    // a template next restores identity/contacts/footer/logo/shapes/
    // watermark instead of only applying the template styling.
    if (letterheadHasContent(design)) preBlankRef.current = { ...design, shapes: [...design.shapes] }
    update({ template: 'blank', layout: 'minimal', company: '', tagline: '', person: '', title: '', email: '', phone: '', website: '', address: '', footer: '' })
    setActivePanel(null)
    setStatus('Blank letterhead ready.')
  }
  function selectTemplate(template: LetterheadTemplate) {
    const identityBlank = design.template === 'blank' && !design.company.trim() && !design.tagline.trim() && !design.person.trim() && !design.title.trim() && !design.email.trim() && !design.phone.trim() && !design.website.trim() && !design.address.trim() && !design.footer.trim()
    if (identityBlank) {
      const stash = preBlankRef.current
      preBlankRef.current = null
      if (stash) {
        // Blank does not clear logo/shapes/watermark, so keep any the user
        // added or replaced while blank and restore the rest from the stash.
        const logoSource = design.logo ? design : stash
        const watermarkSource = design.watermark.trim() || design.watermarkImage ? design : stash
        const shapes = [...stash.shapes, ...design.shapes.filter(shape => !stash.shapes.some(saved => saved.id === shape.id))]
        update({ template: template.id, primary: template.primary, accent: template.accent, ink: template.ink, layout: template.layout, company: stash.company.trim() ? stash.company : template.company, tagline: stash.tagline.trim() ? stash.tagline : template.tagline, person: stash.person, title: stash.title, email: stash.email, phone: stash.phone, website: stash.website, address: stash.address, footer: stash.footer.trim() ? stash.footer : template.footer, logo: logoSource.logo, logoX: logoSource.logoX, logoY: logoSource.logoY, logoRotation: logoSource.logoRotation, logoScale: logoSource.logoScale, watermark: watermarkSource.watermark, watermarkImage: watermarkSource.watermarkImage, watermarkType: watermarkSource.watermarkType, watermarkOpacity: watermarkSource.watermarkOpacity, watermarkX: watermarkSource.watermarkX, watermarkY: watermarkSource.watermarkY, watermarkRotation: watermarkSource.watermarkRotation, watermarkScale: watermarkSource.watermarkScale, shapes })
        setStatus(`${template.name} selected and your previous details and elements were restored.`)
        return
      }
      // No stash (blank from a fresh load): seed the default contact
      // details with the template identity; logo/shapes/watermark already
      // on the blank page are kept.
      update({ template: template.id, primary: template.primary, accent: template.accent, ink: template.ink, layout: template.layout, company: template.company, tagline: template.tagline, footer: template.footer, email: initialLetterhead.email, phone: initialLetterhead.phone, website: initialLetterhead.website, address: initialLetterhead.address })
      setStatus(`${template.name} selected with the default contact details.`)
      return
    }
    preBlankRef.current = null
    const current = templates.find(item => item.id === design.template)
    const keep = (value: string, dummy?: string) => value.trim() && value !== dummy ? value : undefined
    update({ template: template.id, primary: template.primary, accent: template.accent, ink: template.ink, layout: template.layout, company: keep(design.company, current?.company) ?? template.company, tagline: keep(design.tagline, current?.tagline) ?? template.tagline, footer: keep(design.footer, current?.footer) ?? template.footer })
    setStatus(`${template.name} selected. Your customized company details were kept.`)
  }

  async function uploadLogo(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget; const file = input.files?.[0]; if (!file) return
    if (file.size > 5 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'].includes(file.type)) { setStatus('Choose a PNG, JPG, WebP, or SVG image under 5 MB.'); input.value = ''; return }
    try {
      const logo = file.type === 'image/svg+xml' ? safeSvgData(await file.text()) : await shrinkRasterImage(file)
      update({ logo }); setStatus(`${file.name} added to your letterhead.`)
    } catch (error) { setStatus(error instanceof Error ? error.message : 'The image could not be read.') }
    input.value = ''
  }

  async function uploadWatermark(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget; const file = input.files?.[0]; if (!file) return
    if (file.size > 5 * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'].includes(file.type)) { setStatus('Choose a PNG, JPG, WebP, or SVG watermark under 5 MB.'); input.value = ''; return }
    try {
      const watermarkImage = file.type === 'image/svg+xml' ? safeSvgData(await file.text()) : await shrinkRasterImage(file)
      update(design.watermark || design.watermarkImage ? { watermarkImage, watermarkType: 'image' } : { watermarkImage, watermarkType: 'image', watermarkX: 50, watermarkY: 50, watermarkRotation: 0, watermarkScale: 1 }); setStatus(`${file.name} added as a watermark.`)
    } catch (error) { setStatus(error instanceof Error ? error.message : 'The watermark image could not be read.') }
    input.value = ''
  }

  const fileBase = () => `${(design.company || 'company').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'company'}-letterhead`
  function downloadSvg() { if (design.qr && !qrPreview) { setStatus('QR code is still rendering — try the download again in a moment.'); return } download(new Blob([buildSvg()], { type: 'image/svg+xml;charset=utf-8' }), `${fileBase()}.svg`); setStatus('Editable vector letterhead downloaded.') }
  function openFullscreenPreview() { setPreviewBackground('contrast'); setPreviewZoom(100); setFullPreview(true) }
    async function downloadPng() {
    if (design.qr && !qrPreview) { setStatus('QR code is still rendering — try the download again in a moment.'); return }
    try {
      await document.fonts.ready
      const image = new Image(); image.crossOrigin = 'anonymous'; image.src = dataUrlFromSvg(buildSvg()); await image.decode()
      const canvas = document.createElement('canvas'); [canvas.width, canvas.height] = pagePixelSize(design, 300)
      const context = canvas.getContext('2d'); if (!context) throw new Error('Canvas export is unavailable.')
      context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result => result ? resolve(result) : reject(new Error('Could not create a PNG file.')), 'image/png'))
      download(blob, `${fileBase()}.png`); setStatus(`High-resolution PNG downloaded (${canvas.width} × ${canvas.height} px).`)
    } catch { setStatus('PNG export could not be created. Try SVG or PDF instead.') }
  }
  async function downloadPdf() {
    if (design.qr && !qrPreview) { setStatus('QR code is still rendering — try the download again in a moment.'); return }
    try {
      await document.fonts.ready
      const image = new Image(); image.crossOrigin = 'anonymous'; image.src = dataUrlFromSvg(buildSvg()); await image.decode()
      const canvas = document.createElement('canvas'); [canvas.width, canvas.height] = pagePixelSize(design, 220)
      const context = canvas.getContext('2d'); if (!context) throw new Error('Canvas export is unavailable.')
      context.fillStyle = '#ffffff'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const png = await new Promise<Uint8Array>((resolve, reject) => canvas.toBlob(blob => blob ? blob.arrayBuffer().then(buffer => resolve(new Uint8Array(buffer))) : reject(new Error('Could not render the page.')), 'image/png'))
  const pdf = await PDFDocument.create(); const [width, height] = pagePointSize(design)
  const page = pdf.addPage([width, height]); const embedded = await pdf.embedPng(png); page.drawImage(embedded, { x: 0, y: 0, width, height })
      download(new Blob([await pdf.save()], { type: 'application/pdf' }), `${fileBase()}.pdf`); setStatus('Print-size PDF downloaded. This PDF uses a high-resolution page image.')
    } catch { setStatus('PDF export could not be created. Try SVG or PNG instead.') }
  }
  async function downloadDocx() { try { download(await createDocx(design), `${fileBase()}.docx`); setStatus('Editable Word document downloaded. Word may reflow text and spacing.') } catch { setStatus('Word document could not be created.') } }
  function downloadProject() { download(new Blob([JSON.stringify({ schemaVersion: 1, tool: 'letterhead', design }, null, 2)], { type: 'application/json' }), 'letterhead-project.json'); setStatus('Editable project JSON downloaded.') }
  async function importProject(event: React.ChangeEvent<HTMLInputElement>) { const input = event.currentTarget; const file = input.files?.[0]; if (!file) return; try { const project = JSON.parse(await file.text()); if (project.tool !== 'letterhead' || !project.design || typeof project.design !== 'object') throw new Error('Choose a Letterhead Maker project JSON file.'); const imported = { ...initialLetterhead, ...project.design } as LetterheadDesign; const textValues = [imported.company, imported.tagline, imported.person, imported.title, imported.email, imported.phone, imported.website, imported.address, imported.footer, imported.date, imported.recipient, imported.recipientAddress, imported.subject, imported.greeting, imported.body, imported.closing, imported.signature, imported.qrData]; if (!textValues.every(value => typeof value === 'string' && value.length <= 12000) || !letterFonts.includes(imported.font) || !['topline','band','sidebar','centered','split','monogram','minimal'].includes(imported.layout) || !['A4','Letter','Legal','A5'].includes(imported.page) || !['blank','letter'].includes(imported.mode) || !['text','image'].includes(imported.watermarkType) || typeof imported.template !== 'string' || imported.template.length > 40 || !['primary','accent','ink'].every(key => /^#[\da-f]{6}$/i.test(imported[key as 'primary' | 'accent' | 'ink']))) throw new Error('This letterhead project contains invalid design settings.'); setDesign({ ...initialLetterhead, ...imported, snapToGrid: typeof imported.snapToGrid === 'boolean' ? imported.snapToGrid : false, landscape: typeof imported.landscape === 'boolean' ? imported.landscape : false, qr: typeof imported.qr === 'boolean' ? imported.qr : false, watermarkType: imported.watermarkType === 'image' ? 'image' : 'text', watermark: typeof imported.watermark === 'string' ? imported.watermark.slice(0, 200) : '', logo: safeLogoData(imported.logo), watermarkImage: safeLogoData(imported.watermarkImage), logoX: Number.isFinite(imported.logoX) ? Math.max(0, Math.min(100, imported.logoX)) : 14, logoY: Number.isFinite(imported.logoY) ? Math.max(0, Math.min(100, imported.logoY)) : 9.5, logoRotation: Number.isFinite(imported.logoRotation) ? imported.logoRotation : 0, logoScale: Number.isFinite(imported.logoScale) ? Math.max(0.25, Math.min(4, imported.logoScale)) : 1, watermarkOpacity: Number.isFinite(imported.watermarkOpacity) ? Math.max(5, Math.min(50, imported.watermarkOpacity)) : 10, watermarkX: Number.isFinite(imported.watermarkX) ? Math.max(0, Math.min(100, imported.watermarkX)) : 50, watermarkY: Number.isFinite(imported.watermarkY) ? Math.max(0, Math.min(100, imported.watermarkY)) : 50, watermarkRotation: Number.isFinite(imported.watermarkRotation) ? imported.watermarkRotation : 0, watermarkScale: Number.isFinite(imported.watermarkScale) ? Math.max(0.25, Math.min(4, imported.watermarkScale)) : 1, shapes: sanitizeShapes(imported.shapes) }); preBlankRef.current = null; setStatus('Letterhead project opened.') } catch (error) { setStatus(error instanceof Error ? error.message : 'Could not open this project.') }; input.value = '' }
  async function saveNamedProject() { try { await saveProject({ id: makeId(), name: projectName.trim() || 'Untitled letterhead', tool: 'letterhead', updatedAt: new Date().toISOString(), payload: design }); setProjects(await listProjects('letterhead')); setStatus(`“${projectName}” saved in this browser.`) } catch { setStatus('Could not save to browser storage. Download the project JSON instead.') } }
  async function saveBrandKit() { try { const brand = { id: makeId(), name: brandName.trim() || design.company || 'My brand', company: design.company, tagline: design.tagline, email: design.email, phone: design.phone, website: design.website, address: design.address, primary: design.primary, accent: design.accent, logo: design.logo, updatedAt: new Date().toISOString() }; await saveBrand(brand); setBrands(await listBrands<BrandKit>()); setStatus(`Brand profile “${brand.name}” saved for both design tools.`) } catch { setStatus('Could not save this brand profile in browser storage.') } }
  function applyBrand(brand: BrandKit) { update({ company: brand.company, tagline: brand.tagline, email: brand.email, phone: brand.phone, website: brand.website, address: brand.address, primary: brand.primary, accent: brand.accent, logo: safeStoredLogo(brand.logo) }); setStatus(`Brand profile “${brand.name}” applied.`) }
  async function deleteSaved(project: StudioProject) { try { await removeProject(project.id); setProjects(await listProjects('letterhead')); setStatus(`“${project.name}” deleted.`) } catch { setStatus('Could not delete this saved project.') } }
  const field = (label: string, key: keyof LetterheadDesign, type = 'text') => <label className="studio-field"><span>{label}</span><input type={type} value={String(design[key] ?? '')} onChange={event => update({ [key]: event.target.value } as Partial<LetterheadDesign>)} /></label>
  return <section className={`design-studio letterhead-studio studio-mobile-app${appOpen ? ' is-mobile-app' : ''}${previewCollapsed ? ' is-preview-collapsed' : ''}`} aria-label="Letterhead Maker workspace">
    <div className="studio-topbar">
      <div className="studio-project-name">
        <span className="studio-app-mark letterhead-mark"><FileText size={17}/></span>
        <div><strong>Letterhead studio</strong><span>{saved || status}</span></div>
      </div>
      <div className="studio-top-actions">
        <button type="button" className="studio-icon-button" aria-label="Undo" title="Undo" disabled={!historyPast.length && !historyPending} onClick={undoDesign}><Undo2/></button>
        <button type="button" className="studio-icon-button" aria-label="Redo" title="Redo" disabled={!historyFuture.length} onClick={redoDesign}><Redo2/></button>
        <label className="studio-name-input"><span className="sr-only">Project name</span><input value={projectName} onChange={event => setProjectName(event.target.value)} aria-label="Project name" /></label>
        {appOpen && <button type="button" className="doc-preview-toggle" onClick={() => setPreviewCollapsed(v => !v)} aria-pressed={previewCollapsed}>{previewCollapsed ? <ChevronDown size={14}/> : <ChevronUp size={14}/>} {previewCollapsed ? 'Show preview' : 'Hide preview'}</button>}<button type="button" className="doc-app-toggle" onClick={() => setAppOpen(v => !v)} aria-pressed={appOpen}>{appOpen ? <Minimize2 size={14}/> : <Maximize2 size={14}/>} {appOpen ? 'Close app' : 'App view'}</button><button type="button" className="studio-secondary" onClick={() => void saveNamedProject()}><Save size={15}/> Save</button>
        <button type="button" className="studio-primary" onClick={() => { setMobilePanelExpanded(false); setActivePanel('export') }} aria-label="Open export and saved work options"><Download size={15}/> Export</button>
      </div>
    </div>

    <main className="studio-canvas-column letter-canvas-column letterhead-focused-canvas">
      <div className="studio-canvas-toolbar">
        <div className="studio-canvas-label"><span className="studio-live-dot"/> {design.mode === 'letter' ? 'Letter preview' : 'Stationery preview'} <span className="studio-separator">/</span> {design.page}{design.landscape ? ' · Landscape' : ' · Portrait'}</div>
        <div className="studio-zoom-controls">
          <button type="button" className="studio-secondary studio-full-preview-trigger" onClick={openFullscreenPreview} aria-label="Open full-screen letterhead preview" title="Full preview"><Expand size={14}/></button>
          <button type="button" aria-label="Zoom out" onClick={() => setZoom(value => Math.max(65, value - 10))}><ArrowDown/></button>
          <span>{zoom}%</span>
          <button type="button" aria-label="Zoom in" onClick={() => setZoom(value => Math.min(125, value + 10))}><ArrowUp/></button>
        </div>
      </div>

      <div className="letterhead-tool-launchers" role="toolbar" aria-label="Letterhead controls">
        <button type="button" className="letterhead-blank-launcher" onClick={startBlankLetterhead}><Plus size={15}/> Blank letter</button>
        <button type="button" className={activePanel === 'templates' ? 'is-active' : ''} aria-expanded={activePanel === 'templates'} onClick={() => setActivePanel(value => value === 'templates' ? null : 'templates')}><FileText size={15}/> Templates</button>
        <button type="button" className={activePanel === 'identity' ? 'is-active' : ''} aria-expanded={activePanel === 'identity'} onClick={() => setActivePanel(value => value === 'identity' ? null : 'identity')}><Phone size={15}/> Identity & contacts</button>
        <button type="button" className={activePanel === 'assets' ? 'is-active' : ''} aria-expanded={activePanel === 'assets'} onClick={() => setActivePanel(value => value === 'assets' ? null : 'assets')}><ImagePlus size={15}/> Logo, shapes & watermark</button>
        <button type="button" className={activePanel === 'style' ? 'is-active' : ''} aria-expanded={activePanel === 'style'} onClick={() => setActivePanel(value => value === 'style' ? null : 'style')}><Palette size={15}/> Colors & type</button>
        <button type="button" className={activePanel === 'layout' ? 'is-active' : ''} aria-expanded={activePanel === 'layout'} onClick={() => setActivePanel(value => value === 'layout' ? null : 'layout')}><MapPin size={15}/> Page layout</button>
        <button type="button" className={activePanel === 'letter' ? 'is-active' : ''} aria-expanded={activePanel === 'letter'} onClick={() => { update({ mode: 'letter' }); setActivePanel(value => value === 'letter' ? null : 'letter') }}><Mail size={15}/> Letter content</button>
        <button type="button" className={activePanel === 'export' ? 'is-active' : ''} aria-expanded={activePanel === 'export'} onClick={() => setActivePanel(value => value === 'export' ? null : 'export')}><Download size={15}/> Export & saved work</button>
      </div>

      <div className="letterhead-preview-workspace">
        <div className={activePanel ? "letter-page-stage has-floating-panel" : "letter-page-stage"}><div className="letter-page" onPointerDownCapture={event => { if (!(event.target as HTMLElement).closest('.watermark-positioner')) setSelectedOverlay(null) }} style={{ transform: `scale(${zoom / 100})`, aspectRatio: String(pageAspectRatio(design)) }}><img src={dataUrlFromSvg(previewSvg)} alt={`${design.company || 'Company'} letterhead preview`} />{selectedOverlay && (() => { const center = selectedOverlay === 'logo' ? { x: design.logoX, y: design.logoY } : selectedOverlay === 'watermark' ? { x: design.watermarkX, y: design.watermarkY } : selectedShape ? { x: selectedShape.x, y: selectedShape.y } : null; return center ? <div className="letterhead-alignment-guides" aria-hidden="true"><span className={`letterhead-guide-x${Math.abs(center.x - 50) <= 2.5 ? ' is-active' : ''}`}/><span className={`letterhead-guide-y${Math.abs(center.y - 50) <= 2.5 ? ' is-active' : ''}`}/></div> : null })()}{design.logo && <WatermarkPositioner x={design.logoX} y={design.logoY} rotation={design.logoRotation} snapToGrid={design.snapToGrid} scale={{ x: design.logoScale, y: design.logoScale }} onMove={(logoX, logoY) => update({ logoX, logoY })} onRotate={logoRotation => update({ logoRotation })} onScale={next => update({ logoScale: Math.abs(next.x - design.logoScale) > 0.001 ? next.x : next.y })} label="company logo" selected={selectedOverlay === 'logo'} onSelect={() => setSelectedOverlay('logo')} onDelete={() => { update({ logo: '' }); setSelectedOverlay(null) }}><img className="letter-logo-handle" src={design.logo} alt="" draggable={false} /></WatermarkPositioner>}{(design.watermarkType === 'image' ? design.watermarkImage : design.watermark) && <WatermarkPositioner x={design.watermarkX} y={design.watermarkY} rotation={design.watermarkRotation} snapToGrid={design.snapToGrid} scale={{ x: design.watermarkScale, y: design.watermarkScale }} onMove={(watermarkX, watermarkY) => update({ watermarkX, watermarkY })} onRotate={watermarkRotation => update({ watermarkRotation })} onScale={next => update({ watermarkScale: Math.abs(next.x - design.watermarkScale) > 0.001 ? next.x : next.y })} label="watermark" selected={selectedOverlay === 'watermark'} onSelect={() => setSelectedOverlay('watermark')} onDelete={() => { update({ watermark: '', watermarkImage: '' }); setSelectedOverlay(null) }}>{design.watermarkType === 'image' ? <img className="letter-watermark-handle" src={design.watermarkImage} alt="" draggable={false} style={{ opacity: design.watermarkOpacity / 100 }} /> : <span className="letter-watermark-handle" style={{ opacity: design.watermarkOpacity / 100, fontSize: `${Math.min(4.7, design.watermark ? 78 / Math.max(1, estimateTextWidth(design.watermark, 1)) : 4.7)}cqw` }}>{design.watermark}</span>}</WatermarkPositioner>}{design.shapes.map(shape => <WatermarkPositioner key={shape.id} x={shape.x} y={shape.y} rotation={shape.rotation} snapToGrid={design.snapToGrid} scale={{ x: shape.scaleX, y: shape.scaleY }} onMove={(x, y) => updateShape(shape.id, { x, y })} onRotate={rotation => updateShape(shape.id, { rotation })} onScale={next => updateShape(shape.id, { scaleX: next.x, scaleY: next.y })} label={`${shape.kind} shape`} selected={selectedOverlay === shape.id} onSelect={() => setSelectedOverlay(shape.id)} onCopy={() => duplicateShape(shape)} onDelete={() => deleteShape(shape.id)}><ShapeGlyph kind={shape.kind} fill={shape.fill} stroke={shape.stroke} strokeWidth={shape.strokeWidth} opacity={shape.opacity} style={{ width: '18cqw', height: '18cqw' }} /></WatermarkPositioner>)}</div></div>
        {activePanel && <aside className={`letterhead-floating-panel${mobilePanelExpanded ? ' is-expanded' : ''}`} aria-label="Selected letterhead controls">
          <div className="letterhead-floating-heading">
            <div>
              <span className="studio-kicker">EDITING CONTROLS</span>
              <h2>{activePanel === 'templates' ? 'Choose a template' : activePanel === 'identity' ? 'Identity & contacts' : activePanel === 'assets' ? 'Logo, shapes & watermark' : activePanel === 'style' ? 'Colors & typography' : activePanel === 'layout' ? 'Page layout' : activePanel === 'letter' ? 'Letter content' : 'Export & saved work'}</h2>
            </div>
            <div className="letterhead-panel-actions"><button type="button" className="letterhead-sheet-toggle" aria-label={mobilePanelExpanded ? 'Shrink controls panel' : 'Expand controls panel'} title={mobilePanelExpanded ? 'Shrink panel' : 'Expand panel'} onClick={() => setMobilePanelExpanded(value => !value)}><span>{mobilePanelExpanded ? 'Compact' : 'Expand'}</span>{mobilePanelExpanded ? <Minimize2 size={14}/> : <Expand size={14}/>}</button><button type="button" className="studio-icon-button" aria-label="Close controls" onClick={() => { setActivePanel(null); setMobilePanelExpanded(false) }}><X size={16}/></button></div>
          </div>
          <div className="letterhead-floating-content">
            {activePanel === 'templates' && <div className="letterhead-template-picker">
              <label className="studio-search"><Search size={15}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search templates" aria-label="Search letterhead templates" /></label>
              <div className="studio-filter-row">{['All','Corporate','Minimal','Professional','Creative'].map(group => <button type="button" key={group} className={category === group ? 'is-active' : ''} onClick={() => setCategory(group)}>{group}</button>)}</div>
              <div className="letter-template-list">{filteredTemplates.map(template => <button key={template.id} type="button" className={design.template === template.id ? 'letter-template-card is-selected' : 'letter-template-card'} onClick={() => selectTemplate(template)}><span className={'letter-template-thumb layout-' + template.layout} style={{ '--template-primary': template.primary, '--template-accent': template.accent } as React.CSSProperties}><i/><b/><small/></span><span className="letter-template-copy"><strong>{template.name}</strong><small>{template.group}</small></span></button>)}</div>
              <button type="button" className="studio-text-button studio-blank-template" onClick={startBlankLetterhead}><Plus size={14}/> Start with a blank page</button>
            </div>}

            {activePanel === 'identity' && <>
              <section className="studio-control-group"><div className="studio-control-title"><span>Brand identity</span><Phone size={15}/></div>{field('Company name','company')}{field('Tagline','tagline')}</section>
              <section className="studio-control-group"><div className="studio-control-title"><span>Contact information</span><Mail size={15}/></div>{field('Contact person','person')}{field('Role or department','title')}<div className="studio-two-fields">{field('Email','email','email')}{field('Phone','phone','tel')}</div>{field('Website','website','url')}<label className="studio-field"><span>Business address</span><textarea rows={2} value={design.address} onChange={event => update({ address: event.target.value })}/></label></section>
            </>}

            {activePanel === 'assets' && <>
              <section className="studio-control-group">
                <div className="studio-control-title"><span>Shapes</span><small>Tap to add</small></div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                  {SHAPE_DEFS.map(def => <button key={def.kind} type="button" title={'Add ' + def.label + ' shape'} aria-label={'Add ' + def.label + ' shape'} onClick={() => addShape(def.kind, def.label)} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 58, padding: '7px 2px', borderRadius: 12, border: '1px solid #e1e3da', background: '#fff', cursor: 'pointer' }}>
                    <ShapeGlyph kind={def.kind} fill={design.accent} stroke={def.kind === 'line' ? design.accent : 'none'} strokeWidth={def.kind === 'line' ? 7 : 4} style={{ width: 28, height: 28 }} />
                    <span style={{ fontSize: 8.5, fontWeight: 600, lineHeight: 1.15, color: '#68766d', textAlign: 'center' }}>{def.label.replace(' rectangle', '')}</span>
                  </button>)}
                </div>
                <p className="studio-help">Shapes land on the page ready to drag. Dotted guides snap to the page centre/middle; handles resize, rotate, copy and delete. Shapes appear in Full Preview and in SVG, PNG, PDF and Word downloads.</p>
                {design.shapes.length > 0 && <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
                  {design.shapes.map((shape, index) => <div key={shape.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: 7, borderRadius: 11, border: selectedOverlay === shape.id ? '1px solid #b49a66' : '1px solid #e3e4dc', background: selectedOverlay === shape.id ? '#f0ebdf' : '#fff' }}>
                    <button type="button" onClick={() => setSelectedOverlay(shape.id)} style={{ display: 'flex', flex: 1, alignItems: 'center', gap: 8, minWidth: 0, background: 'none', border: 'none', cursor: 'pointer', textAlign: 'left', padding: 0 }}>
                      <ShapeGlyph kind={shape.kind} fill={shape.fill} stroke={shape.stroke} strokeWidth={Math.max(shape.strokeWidth, shape.kind === 'line' ? 7 : 0)} opacity={shape.opacity} style={{ width: 22, height: 22, flexShrink: 0 }} />
                      <span style={{ fontSize: 11, fontWeight: 600, color: '#4c5a51', textTransform: 'capitalize' }}>{shape.kind} shape {index + 1}</span>
                    </button>
                    <button type="button" title="Copy shape" aria-label={'Copy ' + shape.kind + ' shape'} onClick={() => duplicateShape(shape)} style={{ padding: 7, borderRadius: 8, border: 'none', background: 'none', color: '#829087', cursor: 'pointer' }}><Copy size={13} /></button>
                    <button type="button" title="Delete shape" aria-label={'Delete ' + shape.kind + ' shape'} onClick={() => deleteShape(shape.id)} style={{ padding: 7, borderRadius: 8, border: 'none', background: 'none', color: '#a66f68', cursor: 'pointer' }}><Trash2 size={13} /></button>
                  </div>)}
                </div>}
                {selectedShape && <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 12, padding: 12, borderRadius: 12, border: '1px solid #dfe1d9', background: '#fff' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: '#34483e', textTransform: 'capitalize' }}>Edit {selectedShape.kind} shape</p>
                    <button type="button" aria-label="Deselect shape" onClick={() => setSelectedOverlay(null)} style={{ padding: 6, borderRadius: 8, border: 'none', background: 'none', color: '#88928b', cursor: 'pointer' }}><X size={14} /></button>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {SHAPE_DEFS.map(def => <button key={def.kind} type="button" title={def.label} aria-label={'Change to ' + def.label + ' shape'} aria-pressed={selectedShape.kind === def.kind} onClick={() => updateShape(selectedShape.id, { kind: def.kind })} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 38, height: 38, borderRadius: 9, cursor: 'pointer', background: selectedShape.kind === def.kind ? '#eff6ff' : '#fff', border: selectedShape.kind === def.kind ? '1px solid #2563eb' : '1px solid #e1e3da' }}>
                      <ShapeGlyph kind={def.kind} fill={selectedShape.fill} stroke={selectedShape.stroke !== 'none' ? selectedShape.stroke : def.kind === 'line' ? selectedShape.fill : 'none'} strokeWidth={Math.max(selectedShape.strokeWidth, def.kind === 'line' ? 7 : 0)} style={{ width: 23, height: 23 }} />
                    </button>)}
                  </div>
                  {selectedShape.kind !== 'line' && <ShapeColorChips label="Fill colour" value={selectedShape.fill} onChange={fill => updateShape(selectedShape.id, { fill })} />}
                  <ShapeColorChips label={selectedShape.kind === 'line' ? 'Line colour' : 'Outline colour'} value={selectedShape.stroke} onChange={stroke => updateShape(selectedShape.id, { stroke, strokeWidth: stroke === 'none' ? selectedShape.strokeWidth : Math.max(selectedShape.strokeWidth, 3) })} />
                  <label className="studio-field"><span>{selectedShape.kind === 'line' ? 'Line thickness' : 'Outline width'} · {selectedShape.strokeWidth}</span><input type="range" min="0" max="24" step="1" value={selectedShape.strokeWidth} onChange={event => { const strokeWidth = Number(event.target.value); updateShape(selectedShape.id, { strokeWidth, stroke: strokeWidth > 0 && selectedShape.stroke === 'none' ? (selectedShape.fill === 'none' ? '#d8b66e' : selectedShape.fill) : selectedShape.stroke }) }} /></label>
                  <label className="studio-field"><span>Opacity · {Math.round(selectedShape.opacity * 100)}%</span><input type="range" min="5" max="100" value={Math.round(selectedShape.opacity * 100)} onChange={event => updateShape(selectedShape.id, { opacity: Number(event.target.value) / 100 })} /></label>
                  <label className="studio-field"><span>Width · {Math.round(selectedShape.scaleX * 100)}%</span><input type="range" min="15" max="350" value={Math.round(selectedShape.scaleX * 100)} onChange={event => updateShape(selectedShape.id, { scaleX: Number(event.target.value) / 100 })} /></label>
                  <label className="studio-field"><span>Height · {Math.round(selectedShape.scaleY * 100)}%</span><input type="range" min="10" max="350" value={Math.round(selectedShape.scaleY * 100)} onChange={event => updateShape(selectedShape.id, { scaleY: Number(event.target.value) / 100 })} /></label>
                  <label className="studio-field"><span>Rotation · {Math.round(selectedShape.rotation)}°</span><input type="range" min="-180" max="180" value={Math.round(selectedShape.rotation)} onChange={event => updateShape(selectedShape.id, { rotation: Number(event.target.value) })} /></label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    <button type="button" className="studio-secondary" onClick={() => duplicateShape(selectedShape)}><Copy size={13} /> Copy shape</button>
                    <button type="button" className="studio-secondary" onClick={() => updateShape(selectedShape.id, { x: 50 })}>Centre ↔</button>
                    <button type="button" className="studio-secondary" onClick={() => updateShape(selectedShape.id, { y: 50 })}>Middle ↕</button>
                    <button type="button" className="studio-secondary" onClick={() => deleteShape(selectedShape.id)}><Trash2 size={13} /> Delete</button>
                  </div>
                </div>}
              </section>
              <section className="studio-control-group"><div className="studio-control-title"><span>Company logo</span></div><input ref={logoRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" onChange={event => void uploadLogo(event)}/><div className="studio-upload-row"><button type="button" className="studio-secondary studio-upload-button" onClick={() => logoRef.current?.click()}><ImagePlus size={15}/>{design.logo ? 'Replace logo' : 'Upload logo'}</button>{design.logo && <button type="button" className="studio-icon-button" aria-label="Remove logo" onClick={() => update({ logo: '' })}><X/></button>}<span>PNG, JPG, WebP, SVG</span></div></section>
              <section className="studio-control-group"><div className="studio-control-title"><span>Watermark</span></div><div className="wm-type-toggle" role="group" aria-label="Watermark type"><button type="button" aria-pressed={design.watermarkType === 'text'} className={design.watermarkType === 'text' ? 'is-active' : ''} onClick={() => update({ watermarkType: 'text' })}>Text</button><button type="button" aria-pressed={design.watermarkType === 'image'} className={design.watermarkType === 'image' ? 'is-active' : ''} onClick={() => update({ watermarkType: 'image' })}>Image</button></div><label className="studio-field"><span>Text watermark</span><input value={design.watermarkType === 'text' ? design.watermark : ''} onChange={event => update(!design.watermark && !design.watermarkImage && event.target.value ? { watermark: event.target.value, watermarkType: 'text', watermarkX: 50, watermarkY: 50, watermarkRotation: 0, watermarkScale: 1 } : { watermark: event.target.value, watermarkType: 'text' })} placeholder="Optional watermark text" /></label><input ref={watermarkRef} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" onChange={event => void uploadWatermark(event)} /><div className="studio-upload-row"><button type="button" className="studio-secondary studio-upload-button" onClick={() => watermarkRef.current?.click()}><ImagePlus size={15}/>{design.watermarkImage ? 'Replace watermark image' : 'Upload watermark image'}</button>{design.watermarkImage && <button type="button" className="studio-icon-button" aria-label="Remove watermark image" onClick={() => update({ watermarkImage: '' })}><X/></button>}</div><label className="studio-field"><span>Watermark opacity · {design.watermarkOpacity}%</span><input type="range" min="0" max="100" value={design.watermarkOpacity} onChange={event => update({ watermarkOpacity: Number(event.target.value) })} /></label><label className="studio-field"><span>Watermark size · {Math.round(design.watermarkScale * 100)}%</span><input type="range" min="25" max="300" value={Math.round(design.watermarkScale * 100)} onChange={event => update({ watermarkScale: Number(event.target.value) / 100 })} /></label><label className="studio-field"><span>Watermark rotation · {Math.round(design.watermarkRotation)}°</span><input type="range" min="-180" max="180" value={Math.round(design.watermarkRotation)} onChange={event => update({ watermarkRotation: Number(event.target.value) })} /></label>{(design.watermark || design.watermarkImage) && <button type="button" className="wm-delete" onClick={() => { update({ watermark: '', watermarkImage: '' }); setSelectedOverlay(null) }}><Trash2 size={15}/> Delete watermark</button>}<p className="studio-help">Tap the watermark on the page to drag, resize, rotate or delete it. Downloads include it without the editing handles.</p></section>
            </>}

            {activePanel === 'style' && <>
              <section className="studio-control-group"><div className="studio-control-title"><span>Brand colors</span><Palette size={15}/></div>{colorLuminance(design.ink) > 0.35 && <p className="studio-help" role="alert">Text color is very light on white paper — body text may be hard to read in print.</p>}<div className="studio-color-row"><label><span>Primary</span><input type="color" value={design.primary} onChange={event => update({ primary: event.target.value })}/></label><label><span>Accent</span><input type="color" value={design.accent} onChange={event => update({ accent: event.target.value })}/></label><label><span>Text</span><input type="color" value={design.ink} onChange={event => update({ ink: event.target.value })}/></label></div></section>
              <section className="studio-control-group"><div className="studio-control-title"><span>Typography</span></div><label className="studio-field"><span>Font family</span><select value={design.font} onChange={event => update({ font: event.target.value })}>{letterFonts.map(font => <option key={font} value={font}>{font.split(',')[0]}</option>)}</select></label></section>
            </>}

            {activePanel === 'layout' && <>
              <section className="studio-control-group"><div className="studio-control-title"><span>Page composition</span></div><label className="studio-field"><span>Composition style</span><select value={design.layout} onChange={event => update({ layout: event.target.value as LayoutKind })}>{['topline','band','sidebar','centered','split','monogram','minimal'].map(layout => <option key={layout} value={layout}>{layout[0].toUpperCase()+layout.slice(1)}</option>)}</select></label><label className="studio-field"><span>Page size</span><select value={design.page} onChange={event => update({ page: event.target.value as LetterheadDesign['page'] })}>{['A4','Letter','Legal','A5'].map(size => <option key={size}>{size}</option>)}</select></label><label className="studio-check"><input type="checkbox" checked={design.landscape} onChange={event => update({ landscape: event.target.checked })}/> Landscape orientation</label><label className="studio-check"><input type="checkbox" checked={design.snapToGrid} onChange={event => update({ snapToGrid: event.target.checked })}/> Snap logo, shapes and watermark to 5% grid</label></section>
              <section className="studio-control-group"><div className="studio-control-title"><span>Footer & QR</span></div><label className="studio-field"><span>Footer details</span><input value={design.footer} onChange={event => update({ footer: event.target.value })}/></label><label className="studio-check"><input type="checkbox" checked={design.qr} onChange={event => update({ qr: event.target.checked })}/> Add QR code to preview</label>{design.qr && field('QR destination URL','qrData','url')}</section>
            </>}

            {activePanel === 'letter' && <section className="studio-control-group"><div className="studio-control-title"><span>Document content</span><Mail size={15}/></div><div className="studio-segmented"><button type="button" className={design.mode === 'blank' ? 'is-active' : ''} onClick={() => update({ mode: 'blank' })}>Blank letterhead</button><button type="button" className={design.mode === 'letter' ? 'is-active' : ''} onClick={() => update({ mode: 'letter' })}>Write a letter</button></div>{design.mode === 'letter' ? <div className="studio-letter-fields">{field('Date','date','date')}{field('Recipient name','recipient')}<label className="studio-field"><span>Recipient address</span><textarea rows={3} value={design.recipientAddress} onChange={event => update({ recipientAddress: event.target.value })} placeholder="Street\nCity, State ZIP"/></label>{field('Subject','subject')}{field('Greeting','greeting')}<label className="studio-field"><span>Letter body</span><textarea rows={8} value={design.body} onChange={event => update({ body: event.target.value })} placeholder="Write your letter here. Separate paragraphs with a blank line."/></label>{field('Closing','closing')}{field('Typed signature','signature')}<p className="studio-help">Letter content stays editable in Word; fonts and spacing may reflow in Office. Very long letters are trimmed to fit one page in PDF/PNG/SVG — use Word export for multi-page letters.</p></div> : <p className="studio-help">Switch to “Write a letter” to add a date, recipient, subject, message and signature to this page.</p>}</section>}

            {activePanel === 'export' && <>
              <section className="studio-control-group"><div className="studio-control-title"><span>Download files</span><Download size={15}/></div><div className="studio-export-grid"><button type="button" onClick={downloadSvg}><FileText/>SVG <small>Vector art</small></button><button type="button" onClick={() => void downloadPng()}><FileImage/>PNG <small>High resolution</small></button><button type="button" onClick={() => void downloadPdf()}><FileText/>PDF <small>Print-size</small></button><button type="button" onClick={() => void downloadDocx()}><FileText/>Word <small>Editable DOCX</small></button></div><button type="button" className="studio-text-button studio-import-button" onClick={downloadProject}><FileJson size={14}/> Download editable project</button><input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" onChange={event => void importProject(event)}/><button type="button" className="studio-text-button studio-import-button" onClick={() => fileRef.current?.click()}><Upload size={14}/> Open project file</button></section>
              <section className="studio-control-group"><div className="studio-control-title"><span>Shared brand kits</span><small>Available in both tools</small></div><label className="studio-field"><span>Profile name</span><input value={brandName} onChange={event => setBrandName(event.target.value)}/></label><button type="button" className="studio-secondary studio-wide-button" onClick={() => void saveBrandKit()}><Save size={14}/> Save brand profile</button><div className="studio-brand-list">{brands.map(brand => <button type="button" key={brand.id} onClick={() => { applyBrand(brand); setActivePanel(null) }}><span className="brand-swatch" style={{ background: brand.primary }}/><span>{brand.name}</span><ChevronRight size={14}/></button>)}{brands.length === 0 && <p className="studio-help">Save a profile once to reuse its colors and details in either studio.</p>}</div></section>
              <section className="studio-control-group"><div className="studio-control-title"><span>Saved projects</span><small>On this device</small></div><div className="studio-saved-project-list">{projects.filter(project => project.id !== 'letterhead-autosave').map(project => <div className="studio-saved-project" key={project.id}><button type="button" onClick={() => { setDesign({ ...initialLetterhead, ...(project.payload as Partial<LetterheadDesign>), shapes: sanitizeShapes((project.payload as Partial<LetterheadDesign>).shapes), logo: safeStoredLogo((project.payload as Partial<LetterheadDesign>).logo), watermarkImage: safeStoredLogo((project.payload as Partial<LetterheadDesign>).watermarkImage) }); preBlankRef.current = null; setProjectName(project.name); setStatus('Opened “' + project.name + '”.'); setActivePanel(null) }}>{project.name}</button><button type="button" aria-label={'Delete ' + project.name} onClick={() => void deleteSaved(project)}><Trash2 size={14}/></button></div>)}</div></section>
            </>}
          </div>
        </aside>}
      </div>

      <div className="letter-preview-caption"><span><Check size={14}/> Safe area preview</span><span>Margins guide: {pageMarginInches(design)} in</span></div>
      <div className="studio-status" role="status">{status}</div>
    </main>
    <div className="studio-app-step-nav"><button type="button" disabled={appStepIndex <= 0} onClick={() => goAppStep(-1)}><ChevronLeft size={15}/> Back</button><span>{appStepLabels[appSteps[appStepIndex]]} · {appStepIndex + 1}/{appSteps.length}</span><button type="button" disabled={appStepIndex >= appSteps.length - 1} onClick={() => goAppStep(1)}>Next <ChevronRight size={15}/></button></div>

    {fullPreview && <div className={'stamp-full-preview preview-' + previewBackground + ' letterhead-full-preview'} role="dialog" aria-modal="true" aria-label="Full-screen letterhead preview">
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
          <button type="button" className="studio-icon-button" aria-label="Close full preview" onClick={() => setFullPreview(false)}><X/></button>
        </div>
      </div>
      <div className="stamp-full-art letterhead-full-art" style={{ transform: 'scale(' + (previewZoom / 100) + ')' }}>
        <img src={dataUrlFromSvg(svg)} alt={design.company ? design.company + ' letterhead full preview' : 'Company letterhead full preview'} />
      </div>
      <p>Press Escape to return to the editor</p>
    </div>}
    <div className="studio-privacy-note"><Check size={15}/> Letter details and uploaded logos remain in this browser. No account or upload required.</div>
    <div ref={setQrHolder} className="studio-qr-renderer" aria-hidden="true"/>
  </section>
}
