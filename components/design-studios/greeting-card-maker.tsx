'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { PDFDocument } from 'pdf-lib'
import { encodeGif } from './gif-encoder'
import { PremiumGreetingStudio } from './premium-greeting-studio'

export type CardFonts = Record<string, string>

type LayerKind = 'photo' | 'sticker' | 'text'
type Layer = {
  id: string; kind: LayerKind; x: number; y: number; w: number; h: number
  rotation: number; opacity: number; src?: string; shape?: string; text?: string
  color?: string; frame?: 'rounded' | 'circle' | 'none'
}
type Template = {
  id: string; name: string; group: string; bg: [string, string]; accent: string
  headline: string; text: string; decor: string; frame: string; font: string
  image?: boolean; overlay?: string; textTop?: number
}
type CardState = {
  templateId: string; sizeId: string; recipient: string; headline: string
  message: string; sender: string; fontId: string; headlineColor: string
  textColor: string; bgFrom: string; bgTo: string; useCustomBg: boolean
  border: string; align: 'left' | 'center' | 'right'; bold: boolean; italic: boolean
  headlineScale: number; messageScale: number; lineSpacing: number
  shadow: boolean; outline: boolean; layers: Layer[]
  watermarkOn: boolean; watermarkText: string; watermarkPos: string; watermarkOpacity: number
  eidType?: 'fitr' | 'adha'
}
type StickerDef = { id: string; name: string; cat: string; ar: number; src: string }
type Greeting = { group: string; text: string; occasion?: 'fitr' | 'adha' }
type CardConfig = {
  kind: 'ramzan' | 'eid'; storageKey: string; fileBase: string; shareUrl: string; shareTitle: string
  ariaLabel: string; stickerSearch: string; extraText: string; liveDescription: string
  templates: Template[]; greetings: Greeting[]; headlines: string[]; stickerCats: string[]
  defaultState: CardState
  loadAssets: () => Promise<{ STICKER_DEFS: StickerDef[]; BG_SRC: string }>
}

const SIZES = [
  { id: 'square', name: 'Square post 1080×1080', w: 1080, h: 1080, print: null as null | [number, number] },
  { id: 'portrait', name: 'Portrait 1080×1350', w: 1080, h: 1350, print: null },
  { id: 'story', name: 'Story / Status 1080×1920', w: 1080, h: 1920, print: null },
  { id: 'landscape', name: 'Landscape 1920×1080', w: 1920, h: 1080, print: null },
  { id: 'print57', name: 'Print 5×7 in (1500×2100)', w: 1500, h: 2100, print: [5, 7] as [number, number] },
  { id: 'a6', name: 'Print A6 (1240×1748)', w: 1240, h: 1748, print: [4.13, 5.83] as [number, number] },
  { id: 'print75', name: 'Print 7×5 in landscape', w: 2100, h: 1500, print: [7, 5] as [number, number] },
]

const FONT_OPTIONS = [
  { id: 'nastaliq', name: 'Noto Nastaliq Urdu — \u0646\u0633\u062a\u0639\u0644\u06cc\u0642' },
  { id: 'amiri', name: 'Amiri (Khatati / Naskh)' },
  { id: 'scheherazade', name: 'Scheherazade (Khatati)' },
  { id: 'ruqaa', name: 'Aref Ruqaa (calligraphy)' },
  { id: 'kufi', name: 'Reem Kufi (geometric)' },
  { id: 'script', name: 'Great Vibes (English script)' },
  { id: 'serif', name: 'Playfair Display (English serif)' },
  { id: 'display', name: 'Cinzel (elegant caps)' },
  { id: 'sans', name: 'Poppins (modern)' },
  { id: 'body', name: 'Lora (classic)' },
]
const ARABIC_FONTS = ['nastaliq', 'amiri', 'scheherazade', 'ruqaa', 'kufi']
const PALETTE = ['#ffffff', '#fef3c7', '#f5d67b', '#c4a46c', '#065f46', '#064e3b', '#0b2e4f', '#172554', '#581c87', '#9a3412', '#831843', '#111827']
const uid = () => Math.random().toString(36).slice(2, 9)
const isArabic = (t: string) => /[\u0600-\u06FF\u0750-\u077F]/.test(t)
type TextDirection = 'ltr' | 'rtl'
type MixedTextLine = { text: string; direction: TextDirection }
function textDirection(text: string): TextDirection {
  for (const char of text) {
    if (isArabic(char)) return 'rtl'
    if (/[A-Za-z0-9]/.test(char)) return 'ltr'
  }
  return 'ltr'
}

// Deterministic pseudo-random for stable decor
function seeded(seed: number) { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646 } }

function lg(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, stops: [number, string][]) {
  const g = ctx.createLinearGradient(x0, y0, x1, y1); for (const [o, c] of stops) g.addColorStop(o, c); return g
}
function rg(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, stops: [number, string][]) {
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r); for (const [o, c] of stops) g.addColorStop(o, c); return g
}
function ell(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string | CanvasGradient, rot = 0) {
  ctx.save(); ctx.fillStyle = fill; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); ctx.fill(); ctx.restore()
}
function circ(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string | CanvasGradient) { ell(ctx, x, y, r, r, fill) }
function softShadow(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number) { ell(ctx, x, y, rx, ry, 'rgba(15,23,42,.18)') }
function shine(ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, a = 0.75) { ell(ctx, x, y, rx, ry, `rgba(255,255,255,${a})`, -0.6) }
function sparkle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color = '#fff7cc') {
  ctx.save(); ctx.fillStyle = color; ctx.beginPath()
  ctx.moveTo(x, y - r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.quadraticCurveTo(x, y, x, y + r); ctx.quadraticCurveTo(x, y, x - r, y); ctx.quadraticCurveTo(x, y, x, y - r); ctx.fill(); ctx.restore()
}
function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient) {
  ctx.save(); ctx.fillStyle = fill; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); ctx.restore()
}

function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string, rot = -Math.PI / 2) {
  ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot + Math.PI / 2)
  ctx.shadowColor = 'rgba(245,158,11,.55)'; ctx.shadowBlur = r * 0.35
  ctx.fillStyle = rg(ctx, 0, 0, r, [[0, '#fff7cc'], [0.45, color || '#fbbf24'], [1, '#d97706']])
  ctx.beginPath()
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.52, a = -Math.PI / 2 + (i * Math.PI) / 5
    const x = Math.cos(a) * rad, y = Math.sin(a) * rad
    if (i === 0) ctx.moveTo(x, y); else { const pa = -Math.PI / 2 + ((i - 0.5) * Math.PI) / 5; ctx.quadraticCurveTo(Math.cos(pa) * rad * 1.08, Math.sin(pa) * rad * 1.08, x, y) }
  }
  ctx.closePath(); ctx.fill(); ctx.shadowBlur = 0
  ctx.strokeStyle = 'rgba(146,64,14,.35)'; ctx.lineWidth = r * 0.045; ctx.stroke()
  // premium bevel: inner facet lines from centre, no face
  ctx.strokeStyle = 'rgba(255,247,204,.55)'; ctx.lineWidth = r * 0.03; ctx.lineCap = 'round'
  for (let i = 0; i < 5; i++) { const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * r * 0.82, Math.sin(a) * r * 0.82); ctx.stroke() }
  circ(ctx, 0, 0, r * 0.09, rg(ctx, 0, 0, r * 0.09, [[0, '#ffffff'], [1, '#d97706']]))
  shine(ctx, -r * 0.28, -r * 0.5, r * 0.16, r * 0.07, 0.85)
  ctx.restore()
}
// ---- Islamic vector decor (drawn, no stock imagery) ----
function crescentOn(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string, bgColor: string, glow = 0) {
  // crescent without erasing the background (overlay the bg-coloured bite)
  ctx.save()
  if (glow > 0) { const g = rg(ctx, cx, cy, r * 2.4, [[0, `rgba(245,214,123,${0.4 * glow})`], [1, 'rgba(245,214,123,0)']]); circ(ctx, cx, cy, r * 2.4, g) }
  ctx.fillStyle = color
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill()
  ctx.fillStyle = bgColor
  ctx.beginPath(); ctx.arc(cx + r * 0.42, cy - r * 0.22, r * 0.86, 0, Math.PI * 2); ctx.fill()
  ctx.restore()
}
function lantern(ctx: CanvasRenderingContext2D, cx: number, topY: number, h: number, body: string, trim: string, glow = 0.7) {
  const w = h * 0.42
  ctx.save()
  const g = rg(ctx, cx, topY + h * 0.55, h * 0.85, [[0, `rgba(251,191,36,${0.38 * glow})`], [1, 'rgba(251,191,36,0)']])
  circ(ctx, cx, topY + h * 0.55, h * 0.85, g)
  ctx.strokeStyle = trim; ctx.lineWidth = Math.max(1.5, h * 0.012)
  ctx.beginPath(); ctx.moveTo(cx, topY - h * 0.28); ctx.lineTo(cx, topY); ctx.stroke()
  circ(ctx, cx, topY + h * 0.02, h * 0.035, trim)
  // cap + body (tapered)
  ctx.fillStyle = body
  ctx.beginPath()
  ctx.moveTo(cx - w * 0.32, topY + h * 0.16); ctx.quadraticCurveTo(cx, topY - h * 0.02, cx + w * 0.32, topY + h * 0.16)
  ctx.lineTo(cx + w * 0.5, topY + h * 0.3); ctx.lineTo(cx + w * 0.42, topY + h * 0.78)
  ctx.quadraticCurveTo(cx, topY + h * 0.92, cx - w * 0.42, topY + h * 0.78)
  ctx.lineTo(cx - w * 0.5, topY + h * 0.3); ctx.closePath(); ctx.fill()
  // glowing glass
  const glass = lg(ctx, cx, topY + h * 0.3, cx, topY + h * 0.8, [[0, '#fef3c7'], [0.55, '#fbbf24'], [1, '#d97706']])
  ctx.fillStyle = glass
  ctx.beginPath()
  ctx.moveTo(cx - w * 0.34, topY + h * 0.34); ctx.lineTo(cx + w * 0.34, topY + h * 0.34)
  ctx.lineTo(cx + w * 0.28, topY + h * 0.74); ctx.quadraticCurveTo(cx, topY + h * 0.84, cx - w * 0.28, topY + h * 0.74)
  ctx.closePath(); ctx.fill()
  ctx.strokeStyle = trim; ctx.lineWidth = Math.max(1.2, h * 0.01)
  ctx.beginPath(); ctx.moveTo(cx, topY + h * 0.34); ctx.lineTo(cx, topY + h * 0.8); ctx.stroke()
  ctx.beginPath(); ctx.moveTo(cx - w * 0.34, topY + h * 0.55); ctx.lineTo(cx + w * 0.34, topY + h * 0.55); ctx.stroke()
  star(ctx, cx, topY + h * 0.55, h * 0.07, 'rgba(146,64,14,.85)')
  ctx.fillStyle = trim
  ctx.beginPath(); ctx.moveTo(cx - w * 0.2, topY + h * 0.86); ctx.lineTo(cx + w * 0.2, topY + h * 0.86); ctx.lineTo(cx, topY + h * 1.02); ctx.closePath(); ctx.fill()
  ctx.restore()
}
function mosque(ctx: CanvasRenderingContext2D, W: number, baseY: number, h: number, color: string, accent: string) {
  ctx.save(); ctx.fillStyle = color
  const cx = W * 0.5
  ctx.fillRect(0, baseY - h * 0.06, W, h * 0.06 + 4)
  // main dome
  ctx.beginPath(); ctx.moveTo(cx - h * 0.42, baseY)
  ctx.quadraticCurveTo(cx - h * 0.4, baseY - h * 0.52, cx, baseY - h * 0.78)
  ctx.quadraticCurveTo(cx + h * 0.4, baseY - h * 0.52, cx + h * 0.42, baseY); ctx.closePath(); ctx.fill()
  ctx.fillRect(cx - h * 0.5, baseY - h * 0.2, h * 1.0, h * 0.2)
  for (const s of [-1, 1]) {
    const dx = cx + s * h * 0.62
    ctx.beginPath(); ctx.moveTo(dx - h * 0.24, baseY)
    ctx.quadraticCurveTo(dx - h * 0.22, baseY - h * 0.34, dx, baseY - h * 0.5)
    ctx.quadraticCurveTo(dx + h * 0.22, baseY - h * 0.34, dx + h * 0.24, baseY); ctx.closePath(); ctx.fill()
    const mx = cx + s * h * 1.05
    ctx.fillRect(mx - h * 0.05, baseY - h * 0.95, h * 0.1, h * 0.95)
    ctx.beginPath(); ctx.moveTo(mx - h * 0.11, baseY - h * 0.95); ctx.quadraticCurveTo(mx, baseY - h * 1.18, mx + h * 0.11, baseY - h * 0.95); ctx.closePath(); ctx.fill()
    ctx.fillRect(mx - h * 0.09, baseY - h * 0.72, h * 0.18, h * 0.05)
    crescentOn(ctx, mx, baseY - h * 1.24, h * 0.055, accent, color)
  }
  crescentOn(ctx, cx, baseY - h * 0.9, h * 0.07, accent, color)
  // lit windows + door
  ctx.fillStyle = accent
  for (const fx of [-0.72, -0.38, 0.38, 0.72]) { ctx.beginPath(); ctx.roundRect(cx + fx * h - h * 0.045, baseY - h * 0.16, h * 0.09, h * 0.14, h * 0.045); ctx.fill() }
  ctx.beginPath(); ctx.roundRect(cx - h * 0.07, baseY - h * 0.24, h * 0.14, h * 0.24, h * 0.07); ctx.fill()
  ctx.restore()
}
function archFrame(ctx: CanvasRenderingContext2D, W: number, H: number, color: string, u: number) {
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = u * 0.008
  const m = u * 0.07
  ctx.beginPath()
  ctx.moveTo(m, H - m); ctx.lineTo(m, H * 0.34)
  ctx.quadraticCurveTo(m, H * 0.12, W * 0.5, m * 0.7)
  ctx.quadraticCurveTo(W - m, H * 0.12, W - m, H * 0.34)
  ctx.lineTo(W - m, H - m); ctx.closePath(); ctx.stroke()
  ctx.lineWidth = u * 0.003
  const m2 = u * 0.1
  ctx.beginPath()
  ctx.moveTo(m2, H - m2); ctx.lineTo(m2, H * 0.35)
  ctx.quadraticCurveTo(m2, H * 0.15, W * 0.5, m2 * 0.85)
  ctx.quadraticCurveTo(W - m2, H * 0.15, W - m2, H * 0.35)
  ctx.lineTo(W - m2, H - m2); ctx.closePath(); ctx.stroke()
  ctx.restore()
}
function geometric(ctx: CanvasRenderingContext2D, W: number, H: number, color: string, u: number) {
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, u * 0.0025)
  const s = u * 0.16
  for (let y = -s; y < H + s; y += s) for (let x = -s; x < W + s; x += s) {
    ctx.save(); ctx.translate(x + ((Math.round(y / s) % 2) ? s / 2 : 0), y); ctx.rotate(Math.PI / 4)
    ctx.strokeRect(-s * 0.32, -s * 0.32, s * 0.64, s * 0.64); ctx.restore()
    star(ctx, x, y, s * 0.12, color)
  }
  ctx.restore()
}
function twinkles(ctx: CanvasRenderingContext2D, W: number, H: number, u: number, time: number, color = '245,214,123') {
  const rnd = seeded(99)
  for (let i = 0; i < 80; i++) {
    const x = rnd() * W, y = rnd() * H * 0.8, r = u * (0.002 + rnd() * 0.005)
    const tw = time > 0 ? 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(time * 3 + i * 1.7)) : 0.85
    ctx.fillStyle = `rgba(${color},${0.3 + tw * 0.65})`
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill()
    if (i % 9 === 0) sparkle(ctx, x, y, r * 4.5, `rgba(${color},${0.5 + tw * 0.5})`)
  }
}
function giftBox(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, box: string, ribbon: string) {
  ctx.save()
  rr(ctx, x, y + s * 0.25, s, s * 0.75, s * 0.05, box)
  rr(ctx, x - s * 0.06, y + s * 0.12, s * 1.12, s * 0.2, s * 0.05, box)
  ctx.fillStyle = ribbon; ctx.fillRect(x + s * 0.42, y + s * 0.12, s * 0.16, s * 0.88)
  ell(ctx, x + s * 0.34, y + s * 0.08, s * 0.18, s * 0.1, ribbon, -0.6)
  ell(ctx, x + s * 0.66, y + s * 0.08, s * 0.18, s * 0.1, ribbon, 0.6)
  ctx.restore()
}
function paisleys(ctx: CanvasRenderingContext2D, W: number, H: number, color: string, u: number) {
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, u * 0.003)
  const rnd = seeded(21)
  for (let i = 0; i < 26; i++) {
    const x = rnd() * W, y = rnd() * H, r = u * (0.02 + rnd() * 0.025)
    ctx.beginPath(); ctx.arc(x, y, r, Math.PI * 0.2, Math.PI * 1.7); ctx.stroke()
    ctx.beginPath(); ctx.arc(x + r * 0.5, y - r * 0.5, r * 0.45, 0, Math.PI * 2); ctx.stroke()
    circ(ctx, x, y, r * 0.14, color)
  }
  ctx.restore()
}

function drawDecor(ctx: CanvasRenderingContext2D, t: Template, W: number, H: number, time: number) {
  if (t.decor === 'none' || t.decor === 'image') return
  const u = Math.min(W, H)
  const pulse = time > 0 ? 0.75 + 0.25 * Math.sin(time * 2.4) : 0.85
  const d = t.decor
  if (d === 'lanterns') {
    twinkles(ctx, W, H, u, time)
    lantern(ctx, W * 0.14, H * 0.16, u * 0.3, '#065f46', '#c4a46c', pulse)
    lantern(ctx, W * 0.86, H * 0.1, u * 0.24, '#0b2e4f', '#c4a46c', 1.1 - pulse * 0.4)
    lantern(ctx, W * 0.5, H * 0.02, u * 0.17, '#581c87', '#f5d67b', pulse)
    mosque(ctx, W, H, u * 0.3, 'rgba(2,20,16,.85)', '#f5d67b')
  } else if (d === 'mosque') {
    twinkles(ctx, W, H, u, time)
    crescentOn(ctx, W * 0.78, H * 0.15, u * 0.075, '#f5d67b', t.bg[0], pulse)
    star(ctx, W * 0.86, H * 0.11, u * 0.025, '#fde68a')
    mosque(ctx, W, H, u * 0.42, 'rgba(3,16,28,.92)', '#fbbf24')
  } else if (d === 'crescent') {
    twinkles(ctx, W, H, u, time)
    crescentOn(ctx, W * 0.5, H * 0.17, u * 0.11, '#f5d67b', t.bg[0], pulse)
    star(ctx, W * 0.62, H * 0.12, u * 0.035, '#fde68a')
    lantern(ctx, W * 0.1, H * 0.3, u * 0.2, '#065f46', '#c4a46c', pulse)
    lantern(ctx, W * 0.9, H * 0.3, u * 0.2, '#065f46', '#c4a46c', pulse)
  } else if (d === 'arch') {
    archFrame(ctx, W, H, t.accent, u)
    crescentOn(ctx, W * 0.5, H * 0.13, u * 0.05, t.accent, t.bg[0], pulse * 0.6)
    star(ctx, W * 0.57, H * 0.1, u * 0.02, t.accent)
    paisleys(ctx, W, H, 'rgba(196,164,108,.35)', u)
  } else if (d === 'geometric') {
    geometric(ctx, W, H, 'rgba(245,214,123,.28)', u)
    crescentOn(ctx, W * 0.5, H * 0.15, u * 0.07, '#f5d67b', t.bg[0], pulse)
    mosque(ctx, W, H, u * 0.26, 'rgba(2,24,20,.9)', '#f5d67b')
  } else if (d === 'dates') {
    twinkles(ctx, W, H, u, time)
    lantern(ctx, W * 0.85, H * 0.12, u * 0.26, '#7c2d12', '#f5d67b', pulse)
    // dates bowl
    const cx = W * 0.5, cy = H * 0.93
    ctx.fillStyle = '#065f46'
    ctx.beginPath(); ctx.moveTo(cx - u * 0.2, cy); ctx.quadraticCurveTo(cx, cy + u * 0.16, cx + u * 0.2, cy); ctx.closePath(); ctx.fill()
    ctx.fillStyle = '#c4a46c'; ctx.fillRect(cx - u * 0.2, cy - u * 0.012, u * 0.4, u * 0.018)
    for (let i = 0; i < 7; i++) ell(ctx, cx - u * 0.13 + i * u * 0.043, cy - u * 0.025 - (i % 2) * u * 0.02, u * 0.032, u * 0.02, i % 2 ? '#7c2d12' : '#9a3412', 0.5)
    crescentOn(ctx, W * 0.16, H * 0.14, u * 0.06, '#f5d67b', t.bg[0], pulse)
  } else if (d === 'minimal') {
    crescentOn(ctx, W * 0.5, H * 0.14, u * 0.055, t.accent, t.bg[0], 0)
    star(ctx, W * 0.58, H * 0.11, u * 0.022, t.accent)
    archFrame(ctx, W, H, t.accent, u)
  } else if (d === 'corporate') {
    geometric(ctx, W, H, 'rgba(255,255,255,.14)', u)
    crescentOn(ctx, W * 0.88, H * 0.12, u * 0.05, '#f5d67b', t.bg[0], pulse * 0.7)
    mosque(ctx, W, H, u * 0.22, 'rgba(2,20,16,.55)', '#f5d67b')
  } else if (d === 'kids') {
    twinkles(ctx, W, H, u, time, '255,255,255')
    crescentOn(ctx, W * 0.16, H * 0.15, u * 0.085, '#fde68a', t.bg[0], pulse)
    star(ctx, W * 0.3, H * 0.1, u * 0.04, '#fda4af'); star(ctx, W * 0.84, H * 0.2, u * 0.035, '#93c5fd')
    lantern(ctx, W * 0.86, H * 0.34, u * 0.22, '#be185d', '#fde68a', pulse)
    giftBox(ctx, W * 0.06, H * 0.84, u * 0.16, '#065f46', '#f5d67b')
    giftBox(ctx, W * 0.8, H * 0.86, u * 0.13, '#be185d', '#ffffff')
  } else if (d === 'sunset') {
    circ(ctx, W * 0.5, H * 0.88, u * 0.3, rg(ctx, W * 0.5, H * 0.88, u * 0.3, [[0, 'rgba(254,215,170,.95)'], [1, 'rgba(249,115,22,0)']]))
    twinkles(ctx, W, H * 0.7, u, time)
    crescentOn(ctx, W * 0.2, H * 0.13, u * 0.055, '#fff7ed', t.bg[0], pulse * 0.6)
    mosque(ctx, W, H, u * 0.4, 'rgba(40,16,40,.95)', '#fed7aa')
  } else if (d === 'pastel') {
    paisleys(ctx, W, H, 'rgba(6,95,70,.3)', u)
    crescentOn(ctx, W * 0.5, H * 0.14, u * 0.06, '#c4a46c', t.bg[0], 0)
    lantern(ctx, W * 0.12, H * 0.2, u * 0.2, '#0f766e', '#c4a46c', pulse * 0.7)
    lantern(ctx, W * 0.88, H * 0.2, u * 0.2, '#0f766e', '#c4a46c', pulse * 0.7)
  } else if (d === 'gifts') {
    twinkles(ctx, W, H, u, time)
    crescentOn(ctx, W * 0.5, H * 0.14, u * 0.07, '#f5d67b', t.bg[0], pulse)
    giftBox(ctx, W * 0.05, H * 0.83, u * 0.18, '#065f46', '#f5d67b')
    giftBox(ctx, W * 0.78, H * 0.85, u * 0.15, '#831843', '#f5d67b')
    // bangles
    ctx.save(); ctx.lineWidth = u * 0.016
    ctx.strokeStyle = '#c4a46c'; ctx.beginPath(); ctx.arc(W * 0.86, H * 0.3, u * 0.055, 0, Math.PI * 2); ctx.stroke()
    ctx.strokeStyle = '#065f46'; ctx.beginPath(); ctx.arc(W * 0.9, H * 0.34, u * 0.055, 0, Math.PI * 2); ctx.stroke()
    ctx.restore()
  } else if (d === 'roses') {
    paisleys(ctx, W, H, 'rgba(131,24,67,.28)', u)
    crescentOn(ctx, W * 0.5, H * 0.13, u * 0.055, '#c4a46c', t.bg[0], 0)
    for (const [fx, fy, r] of [[0.12, 0.88, 0.055], [0.2, 0.93, 0.04], [0.88, 0.88, 0.055], [0.8, 0.93, 0.04]] as [number, number, number][]) {
      circ(ctx, W * fx, H * fy, u * r, '#fda4af'); circ(ctx, W * fx, H * fy, u * r * 0.62, '#fbcfe8'); circ(ctx, W * fx, H * fy, u * r * 0.3, '#be185d')
      ell(ctx, W * fx + u * r * 1.1, H * fy + u * r * 0.5, u * r * 0.7, u * r * 0.3, '#166534', 0.6)
    }
  }
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = []
  for (const para of text.split('\n')) {
    const words = para.split(/\s+/).filter(Boolean)
    if (!words.length) { lines.push(''); continue }
    let line = words[0]
    for (let i = 1; i < words.length; i++) {
      if (ctx.measureText(line + ' ' + words[i]).width > maxWidth) { lines.push(line); line = words[i] }
      else line += ' ' + words[i]
    }
    lines.push(line)
  }
  return lines
}
function wrapMixedText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, fontForDirection: (direction: TextDirection) => string): MixedTextLine[] {
  const result: MixedTextLine[] = []
  for (const paragraph of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (!paragraph.trim()) { result.push({ text: '', direction: 'ltr' }); continue }
    let direction: TextDirection | null = null
    let words: string[] = []
    const flush = () => {
      if (!direction || words.length === 0) return
      ctx.direction = direction
      ctx.font = fontForDirection(direction)
      for (const line of wrapText(ctx, words.join(' '), maxWidth)) result.push({ text: line, direction })
      words = []
    }
    for (const word of paragraph.trim().split(/\s+/u)) {
      const next: TextDirection = isArabic(word) ? 'rtl' : /[A-Za-z0-9]/.test(word) ? 'ltr' : direction || 'ltr'
      if (direction && direction !== next) flush()
      direction = next
      words.push(word)
    }
    flush()
  }
  return result
}

function drawCard(ctx: CanvasRenderingContext2D, W: number, H: number, s: CardState, fonts: CardFonts, images: Map<string, HTMLImageElement>, cfg: CardConfig, time = 0) {
  const t = cfg.templates.find(x => x.id === s.templateId) || cfg.templates[0]
  const u = Math.min(W, H)
  const grad = ctx.createLinearGradient(0, 0, W * 0.3, H)
  grad.addColorStop(0, s.useCustomBg ? s.bgFrom : t.bg[0])
  grad.addColorStop(1, s.useCustomBg ? s.bgTo : t.bg[1])
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H)
  // premium photo background (cover-fit) with a text-safe overlay
  if (t.image && !s.useCustomBg) {
    const img = images.get('__bg')
    if (img && img.complete && img.naturalWidth) {
      const scale = Math.max(W / img.naturalWidth, H / img.naturalHeight)
      const dw = img.naturalWidth * scale, dh = img.naturalHeight * scale
      ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh)
      if (t.overlay) {
        const og = ctx.createLinearGradient(0, H * 0.18, 0, H * 0.86)
        og.addColorStop(0, 'rgba(0,0,0,0)'); og.addColorStop(0.35, t.overlay); og.addColorStop(0.75, t.overlay); og.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = og; ctx.fillRect(0, 0, W, H)
      }
      if (time > 0) twinkles(ctx, W, H, u, time)
    } else {
      drawDecor(ctx, { ...t, decor: 'lanterns' }, W, H, time)
    }
  } else {
    drawDecor(ctx, t, W, H, time)
  }

  for (const layer of s.layers) drawLayer(ctx, W, H, layer, fonts, images)

  const fade = time > 0 ? Math.min(1, time / 1.2) : 1
  ctx.save(); ctx.globalAlpha = fade
  const headlineAr = isArabic(s.headline)
  const family = headlineAr
    ? (ARABIC_FONTS.includes(s.fontId) ? fonts[s.fontId] : fonts.nastaliq) || 'serif'
    : fonts[s.fontId] || 'Georgia, serif'
  const bodyFor = (text: string) => isArabic(text) ? (fonts.nastaliq || 'serif') : (fonts.body || 'Georgia, serif')
  const alignX = s.align === 'left' ? W * 0.1 : s.align === 'right' ? W * 0.9 : W * 0.5
  ctx.textAlign = s.align; ctx.textBaseline = 'middle'
  if (s.shadow) { ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = u * 0.012; ctx.shadowOffsetY = u * 0.004 }
  const style = `${s.italic && !headlineAr ? 'italic ' : ''}${s.bold ? '700 ' : ''}`
  const drawText = (text: string, y: number, size: number, color: string, fam: string) => {
    ctx.direction = textDirection(text)
    ctx.font = `${isArabic(text) ? (s.bold ? '700 ' : '') : style}${size}px ${fam}`
    ctx.fillStyle = color
    if (s.outline) { ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = size * 0.06; ctx.strokeText(text, alignX, y) }
    ctx.fillText(text, alignX, y)
  }
  const hasPhoto = s.layers.some(l => l.kind === 'photo')
  const topY = hasPhoto ? H * 0.58 : H * (t.textTop ?? 0.32)
  if (s.recipient.trim()) drawText(s.recipient, topY - u * 0.17, u * 0.04, s.textColor, bodyFor(s.recipient))
  let hSize = u * (headlineAr ? 0.13 : 0.115) * s.headlineScale
  ctx.direction = headlineAr ? 'rtl' : 'ltr'
  ctx.font = `${style}${hSize}px ${family}`
  while (ctx.measureText(s.headline).width > W * 0.86 && hSize > u * 0.04) { hSize *= 0.94; ctx.font = `${style}${hSize}px ${family}` }
  drawText(s.headline, topY, hSize, s.headlineColor, family)
  ctx.shadowBlur = 0
  ctx.strokeStyle = t.accent; ctx.lineWidth = Math.max(2, u * 0.004)
  const divY = topY + hSize * (headlineAr ? 0.95 : 0.75)
  ctx.beginPath(); ctx.moveTo(W * 0.5 - u * 0.14, divY); ctx.lineTo(W * 0.5 - u * 0.03, divY); ctx.moveTo(W * 0.5 + u * 0.03, divY); ctx.lineTo(W * 0.5 + u * 0.14, divY); ctx.stroke()
  star(ctx, W * 0.5, divY, u * 0.016, t.accent)
  const msgAr = isArabic(s.message)
  const mSize = u * (msgAr ? 0.046 : 0.04) * s.messageScale
  ctx.direction = msgAr ? 'rtl' : 'ltr'
  ctx.font = `${msgAr ? '' : (s.italic ? 'italic ' : '')}${mSize}px ${bodyFor(s.message)}`
  const messageStartY = divY + u * 0.075
  const availableMessageHeight = Math.max(u * 0.12, H * 0.9 - messageStartY - u * 0.085)
  let fittedScale = s.messageScale
  const messageFont = (direction: TextDirection, scale: number) => {
    const arabic = direction === 'rtl'
    const fontSize = u * (arabic ? 0.046 : 0.04) * scale
    const family = arabic ? (fonts.nastaliq || 'serif') : (fonts.body || 'Georgia, serif')
    const fontStyle = arabic ? (s.bold ? '700 ' : '') : `${s.italic ? 'italic ' : ''}${s.bold ? '700 ' : ''}`
    return `${fontStyle}${fontSize}px ${family}`
  }
  let messageLines = wrapMixedText(ctx, s.message, W * 0.8, direction => messageFont(direction, fittedScale))
  const lineHeightFor = (line: MixedTextLine, scale: number) => u * (line.direction === 'rtl' ? 0.046 : 0.04) * scale * s.lineSpacing * (line.direction === 'rtl' ? 1.5 : 1.22)
  const totalHeight = (items: MixedTextLine[], scale: number) => items.reduce((sum, line) => sum + lineHeightFor(line, scale), 0)
  for (let attempt = 0; attempt < 14 && totalHeight(messageLines, fittedScale) > availableMessageHeight && fittedScale > 0.5; attempt++) {
    fittedScale = Math.max(0.5, fittedScale * 0.9)
    messageLines = wrapMixedText(ctx, s.message, W * 0.8, direction => messageFont(direction, fittedScale))
  }
  let usedHeight = 0
  for (const line of messageLines) {
    const lineHeight = lineHeightFor(line, fittedScale)
    if (usedHeight + lineHeight > availableMessageHeight) break
    const fontSize = u * (line.direction === 'rtl' ? 0.046 : 0.04) * fittedScale
    const family = line.direction === 'rtl' ? (fonts.nastaliq || 'serif') : (fonts.body || 'Georgia, serif')
    drawText(line.text, messageStartY + usedHeight, fontSize, s.textColor, family)
    usedHeight += lineHeight
  }
  if (s.sender.trim()) drawText(s.sender, H * 0.9, u * 0.044, s.headlineColor, isArabic(s.sender) ? (fonts.nastaliq || 'serif') : family)
  ctx.restore()

  if (s.border !== 'none' && !t.image) {
    ctx.save()
    const inset = u * 0.035
    if (s.border === 'gold') { ctx.strokeStyle = '#c4a46c'; ctx.lineWidth = u * 0.006; ctx.strokeRect(inset, inset, W - inset * 2, H - inset * 2); ctx.lineWidth = u * 0.002; ctx.strokeRect(inset * 1.5, inset * 1.5, W - inset * 3, H - inset * 3) }
    else if (s.border === 'thin') { ctx.strokeStyle = t.accent; ctx.lineWidth = u * 0.003; ctx.strokeRect(inset, inset, W - inset * 2, H - inset * 2) }
    else if (s.border === 'dots') { ctx.fillStyle = t.accent; const step = u * 0.045; for (let x = inset; x <= W - inset; x += step) { ctx.beginPath(); ctx.arc(x, inset, u * 0.007, 0, Math.PI * 2); ctx.arc(x, H - inset, u * 0.007, 0, Math.PI * 2); ctx.fill() } for (let y = inset; y <= H - inset; y += step) { ctx.beginPath(); ctx.arc(inset, y, u * 0.007, 0, Math.PI * 2); ctx.arc(W - inset, y, u * 0.007, 0, Math.PI * 2); ctx.fill() } }
    ctx.restore()
  }
  if (s.watermarkOn && s.watermarkText.trim()) {
    ctx.save(); ctx.globalAlpha = s.watermarkOpacity
    ctx.font = `${u * 0.032}px ${fonts.sans || 'Arial, sans-serif'}`
    ctx.fillStyle = '#ffffff'; ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 6
    const pad = u * 0.05
    const pos: Record<string, [number, number, CanvasTextAlign]> = {
      'bottom-right': [W - pad, H - pad, 'right'], 'bottom-left': [pad, H - pad, 'left'],
      'top-right': [W - pad, pad, 'right'], 'top-left': [pad, pad, 'left'], center: [W / 2, H / 2, 'center'],
    }
    const [x, y, al] = pos[s.watermarkPos] || pos['bottom-right']
    ctx.textAlign = al; ctx.textBaseline = 'middle'; ctx.fillText(s.watermarkText, x, y)
    ctx.restore()
  }
}

function drawLayer(ctx: CanvasRenderingContext2D, W: number, H: number, layer: Layer, fonts: CardFonts, images: Map<string, HTMLImageElement>) {
  const x = layer.x * W, y = layer.y * H, w = layer.w * W, h = layer.h * H
  ctx.save(); ctx.globalAlpha = layer.opacity
  ctx.translate(x + w / 2, y + h / 2); ctx.rotate((layer.rotation * Math.PI) / 180); ctx.translate(-w / 2, -h / 2)
  if (layer.kind === 'photo' && layer.src) {
    const img = images.get(layer.id)
    if (img && img.complete && img.naturalWidth) {
      ctx.save()
      if (layer.frame === 'circle') { ctx.beginPath(); ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); ctx.clip() }
      else if (layer.frame === 'rounded') { ctx.beginPath(); ctx.roundRect(0, 0, w, h, Math.min(w, h) * 0.08); ctx.clip() }
      const scale = Math.max(w / img.naturalWidth, h / img.naturalHeight)
      const dw = img.naturalWidth * scale, dh = img.naturalHeight * scale
      ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh)
      ctx.restore()
      ctx.strokeStyle = '#d4af37'; ctx.lineWidth = Math.min(W, H) * 0.006
      if (layer.frame === 'circle') { ctx.beginPath(); ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2); ctx.stroke() }
      else if (layer.frame !== 'none') { ctx.beginPath(); ctx.roundRect(0, 0, w, h, Math.min(w, h) * 0.08); ctx.stroke() }
    } else {
      ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.fillRect(0, 0, w, h)
      ctx.fillStyle = '#fff'; ctx.font = `${Math.min(w, h) * 0.09}px Arial`; ctx.textAlign = 'center'
      ctx.fillText('Your photo', w / 2, h / 2)
    }
  } else if (layer.kind === 'sticker' && layer.shape) {
    const img = images.get(layer.id)
    if (img && img.complete && img.naturalWidth) ctx.drawImage(img, 0, 0, w, h)
    else { ctx.fillStyle='rgba(255,255,255,.25)'; ctx.beginPath(); ctx.roundRect(0,0,w,h,Math.min(w,h)*0.12); ctx.fill() }
  } else if (layer.kind === 'text') {
    ctx.fillStyle = layer.color || '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.font = `${h * 0.6}px ${/[\u0600-\u06FF]/.test(layer.text || '') ? (fonts.nastaliq || 'serif') : (fonts.script || 'Georgia, serif')}`
    ctx.direction = /[\u0600-\u06FF]/.test(layer.text || '') ? 'rtl' : 'ltr'
    ctx.fillText(layer.text || 'Text', w / 2, h / 2, w)
  }
  ctx.restore()
}

// ---- Ramzan & Eid configurations ----
const blankTemplate: Template = { id: 'blank', name: 'Blank Card — Start from Scratch', group: 'Blank · your own design', bg: ['#fffdf7', '#f7f5f0'], accent: '#c4a46c', headline: '#064e3b', text: '#334155', decor: 'none', frame: 'none', font: 'script' }

const RAMZAN_TEMPLATES: Template[] = [
  blankTemplate,
  { id: 'premium', name: 'Premium Lantern Night', group: 'Premium photo', bg: ['#04231f', '#0b2e4f'], accent: '#f5d67b', headline: '#fde68a', text: '#fef3c7', decor: 'image', frame: 'none', font: 'script', image: true, overlay: 'rgba(2,24,20,.38)', textTop: 0.36 },
  { id: 'emerald-lanterns', name: 'Emerald Lanterns', group: 'Classic', bg: ['#065f46', '#022c22'], accent: '#f5d67b', headline: '#fef3c7', text: '#d1fae5', decor: 'lanterns', frame: 'gold', font: 'script' },
  { id: 'navy-crescent', name: 'Midnight Navy Crescent', group: 'Elegant', bg: ['#0b2e4f', '#020617'], accent: '#f5d67b', headline: '#fde68a', text: '#e0e7ff', decor: 'crescent', frame: 'gold', font: 'nastaliq' },
  { id: 'ivory-arch', name: 'Ivory Arch', group: 'Minimal', bg: ['#fffaf0', '#f3e9d2'], accent: '#b45309', headline: '#064e3b', text: '#44403c', decor: 'arch', frame: 'none', font: 'amiri' },
  { id: 'purple-night', name: 'Purple Night', group: 'Elegant', bg: ['#581c87', '#1e1b4b'], accent: '#f5d67b', headline: '#fde68a', text: '#ede9fe', decor: 'crescent', frame: 'gold', font: 'ruqaa' },
  { id: 'sunset-mosque', name: 'Sunset Mosque', group: 'Classic', bg: ['#7c2d12', '#2b1055'], accent: '#fed7aa', headline: '#ffedd5', text: '#ffe4e6', decor: 'sunset', frame: 'none', font: 'serif' },
  { id: 'pastel-sehri', name: 'Pastel Sehri', group: 'Minimal', bg: ['#ecfdf5', '#fef3c7'], accent: '#065f46', headline: '#065f46', text: '#374151', decor: 'pastel', frame: 'thin', font: 'script' },
  { id: 'corporate', name: 'Corporate Ramzan', group: 'Business', bg: ['#0f766e', '#042f2e'], accent: '#f5d67b', headline: '#ffffff', text: '#ccfbf1', decor: 'corporate', frame: 'thin', font: 'sans' },
  { id: 'kids', name: 'Kids & Family', group: 'Family', bg: ['#1d4ed8', '#312e81'], accent: '#fde68a', headline: '#ffffff', text: '#dbeafe', decor: 'kids', frame: 'dots', font: 'sans' },
  { id: 'geometric', name: 'Geometric Emerald', group: 'Elegant', bg: ['#064e3b', '#022c22'], accent: '#f5d67b', headline: '#fef3c7', text: '#d1fae5', decor: 'geometric', frame: 'gold', font: 'kufi' },
  { id: 'mosque-silhouette', name: 'Mosque Silhouette', group: 'Classic', bg: ['#134e4a', '#042f2e'], accent: '#fbbf24', headline: '#fef3c7', text: '#ccfbf1', decor: 'mosque', frame: 'none', font: 'amiri' },
  { id: 'gold-minimal', name: 'Gold Minimal', group: 'Minimal', bg: ['#fffdf7', '#f7f0dc'], accent: '#b45309', headline: '#78350f', text: '#57534e', decor: 'minimal', frame: 'none', font: 'scheherazade' },
  { id: 'iftar-dates', name: 'Iftar & Dates', group: 'Family', bg: ['#451a03', '#1c0a00'], accent: '#f5d67b', headline: '#fde68a', text: '#ffedd5', decor: 'dates', frame: 'gold', font: 'script' },
]

const EID_TEMPLATES: Template[] = [
  blankTemplate,
  { id: 'premium', name: 'Premium Ivory Arch', group: 'Premium photo', bg: ['#fffaf0', '#f3e9d2'], accent: '#b45309', headline: '#064e3b', text: '#44403c', decor: 'image', frame: 'none', font: 'script', image: true, overlay: 'rgba(255,250,240,.42)', textTop: 0.38 },
  { id: 'emerald-gifts', name: 'Emerald Gifts & Eidi', group: 'Classic', bg: ['#065f46', '#022c22'], accent: '#f5d67b', headline: '#fef3c7', text: '#d1fae5', decor: 'gifts', frame: 'gold', font: 'script' },
  { id: 'navy-chand', name: 'Navy Chand Raat', group: 'Elegant', bg: ['#0b2e4f', '#020617'], accent: '#f5d67b', headline: '#fde68a', text: '#e0e7ff', decor: 'crescent', frame: 'gold', font: 'nastaliq' },
  { id: 'ivory-mehndi', name: 'Ivory Mehndi', group: 'Minimal', bg: ['#fffaf0', '#fce7f3'], accent: '#9a3412', headline: '#831843', text: '#44403c', decor: 'arch', frame: 'none', font: 'amiri' },
  { id: 'purple-eid', name: 'Purple Eid Night', group: 'Elegant', bg: ['#581c87', '#1e1b4b'], accent: '#f5d67b', headline: '#fde68a', text: '#ede9fe', decor: 'lanterns', frame: 'gold', font: 'ruqaa' },
  { id: 'sunset-eid', name: 'Sunset Eid', group: 'Classic', bg: ['#9a3412', '#581c87'], accent: '#fed7aa', headline: '#ffedd5', text: '#ffe4e6', decor: 'sunset', frame: 'none', font: 'serif' },
  { id: 'pastel-eid', name: 'Pastel Eid Morning', group: 'Minimal', bg: ['#fdf2f8', '#ecfdf5'], accent: '#065f46', headline: '#065f46', text: '#374151', decor: 'pastel', frame: 'thin', font: 'script' },
  { id: 'corporate', name: 'Corporate Eid', group: 'Business', bg: ['#0b2e4f', '#0f172a'], accent: '#f5d67b', headline: '#ffffff', text: '#dbeafe', decor: 'corporate', frame: 'thin', font: 'sans' },
  { id: 'kids', name: 'Kids Eidi Fun', group: 'Family', bg: ['#be185d', '#581c87'], accent: '#fde68a', headline: '#ffffff', text: '#fce7f3', decor: 'kids', frame: 'dots', font: 'sans' },
  { id: 'geometric', name: 'Geometric Gold', group: 'Elegant', bg: ['#1c1917', '#04231f'], accent: '#f5d67b', headline: '#fef3c7', text: '#e7e5e4', decor: 'geometric', frame: 'gold', font: 'kufi' },
  { id: 'mosque-dawn', name: 'Mosque at Dawn', group: 'Classic', bg: ['#0f766e', '#134e4a'], accent: '#fbbf24', headline: '#fef3c7', text: '#ccfbf1', decor: 'mosque', frame: 'none', font: 'amiri' },
  { id: 'roses', name: 'Roses & Crescent', group: 'Elegant', bg: ['#fff7ed', '#fce7f3'], accent: '#be185d', headline: '#831843', text: '#57534e', decor: 'roses', frame: 'thin', font: 'script' },
  { id: 'gold-minimal', name: 'Gold Minimal Eid', group: 'Minimal', bg: ['#fffdf7', '#f7f0dc'], accent: '#b45309', headline: '#78350f', text: '#57534e', decor: 'minimal', frame: 'none', font: 'scheherazade' },
]

const RAMZAN_GREETINGS: Greeting[] = [
  { group: 'Family', text: 'May this Ramzan fill our home with peace, patience and countless blessings. Ramzan Mubarak to you all.' },
  { group: 'Family', text: 'Thinking of you at every sehri and iftar. May Allah accept our fasts and keep our family close.' },
  { group: 'Family', text: 'Wishing you a Ramzan of quiet hearts, shared iftars and duas answered in the best way.' },
  { group: 'Family', text: 'From our family to yours: may your Ramzan be gentle, your table full and your heart at rest.' },
  { group: 'Friends', text: 'Ramzan Mubarak, my friend. May this month bring you clarity, strength and barakah in everything.' },
  { group: 'Friends', text: 'Hope your fasts are easy, your iftars are delicious and your duas are answered. Ramzan Kareem!' },
  { group: 'Friends', text: 'Sending you warm Ramzan wishes — and saving you a seat at iftar.' },
  { group: 'Elders & Duas', text: 'May Allah bless you with health and a long life, and accept every prayer you make this Ramzan.' },
  { group: 'Elders & Duas', text: 'Your duas are our strength. May this Ramzan return every kindness to you many times over.' },
  { group: 'Elders & Duas', text: 'Rabbanā ātinā fid-dunyā ḥasanah — “Our Lord, give us good in this world and good in the Hereafter.” Ameen.' },
  { group: 'Elders & Duas', text: 'Allāhumma innaka ‘afuwwun tuḥibbul-‘afwa fa‘fu ‘annī — “O Allah, You love to pardon, so pardon me.”' },
  { group: 'Corporate', text: 'Ramzan Mubarak from our team. Wishing you and your family a blessed and peaceful month.' },
  { group: 'Corporate', text: 'With gratitude for your partnership, we wish you a Ramzan filled with reflection and barakah.' },
  { group: 'Corporate', text: 'May this holy month bring success, good health and happiness to you and your loved ones.' },
  { group: 'Kids', text: 'Ramzan Mubarak, superstar! May your fasts be easy and your iftar plate be full of your favourites.' },
  { group: 'Kids', text: 'Wishing you a Ramzan full of kindness, good deeds and yummy dates at iftar.' },
  { group: 'Iftar & Sehri', text: 'Iftar Mubarak! May Allah accept your fast and reward you with the best of both worlds.' },
  { group: 'Iftar & Sehri', text: 'Sehri Mubarak — may your day be light, your heart calm and your fast accepted.' },
  { group: 'Iftar & Sehri', text: 'You are warmly invited to iftar at our home. Your presence would make our Ramzan complete.' },
  { group: 'Urdu', text: 'اللہ تعالیٰ آپ کے روزے، نمازیں اور دعائیں قبول فرمائے۔ رمضان مبارک!' },
  { group: 'Urdu', text: 'اس بابرکت مہینے میں اللہ آپ کے گھر کو سکون، صحت اور رزق سے بھر دے۔ آمین۔' },
  { group: 'Urdu', text: 'رمضان کا چاند مبارک ہو! اللہ آپ کی ہر جائز دعا قبول فرمائے۔' },
  { group: 'Urdu', text: 'سحری اور افطار کی برکتیں آپ کے نصیب میں ہوں۔ رمضان کریم!' },
  { group: 'Urdu', text: 'اللہ آپ کو شبِ قدر کی برکتیں نصیب فرمائے اور گناہوں کی مغفرت فرمائے۔ آمین۔' },
  { group: 'Roman Urdu', text: 'Ramzan Mubarak! Allah aap ke rozay, namazein aur duayein qabool farmaye. Ameen.' },
  { group: 'Roman Urdu', text: 'Is barkat walay mahinay mein Allah aap ke ghar ko sukoon aur sehat se bhar de.' },
  { group: 'Roman Urdu', text: 'Sehri aur iftar ki barkatein aap ko naseeb hon. Ramzan Kareem!' },
  { group: 'Roman Urdu', text: 'Chand Mubarak! Dua hai ke ye Ramzan aap ke liye khushiyon bhara ho.' },
  { group: 'Short', text: 'Ramzan Mubarak! May Allah accept your fasts and prayers.' },
  { group: 'Short', text: 'Ramzan Kareem — peace, patience and blessings to you.' },
  { group: 'Short', text: 'Chand Mubarak! A blessed Ramzan to you and your family.' },
  { group: 'Short', text: 'رمضان مبارک — اللہ آپ کو سلامت رکھے۔' },
  { group: 'Family', text: 'Even from far away, you are in our duas every single night of Ramzan.' },
  { group: 'Friends', text: 'May your Ramzan be as kind to you as you are to everyone around you.' },
  { group: 'Elders & Duas', text: 'May Allah grant you Laylatul Qadr and write your name among those forgiven. Ameen.' },
  { group: 'Corporate', text: 'Warm Ramzan greetings to you, your team and your family from all of us.' },
]

const EID_GREETINGS: Greeting[] = [
  { group: 'Family', text: 'Eid Mubarak! May our home always echo with laughter, sheer khurma and the people we love.', occasion: 'fitr' },
  { group: 'Family', text: 'After a month of patience, may your Eid be full of joy, hugs and second helpings.', occasion: 'fitr' },
  { group: 'Family', text: 'Wishing you an Eid as warm as your heart. Thank you for making every celebration special.' },
  { group: 'Family', text: 'From our family to yours: Eid Mubarak! May Allah bless you with health and happiness.' },
  { group: 'Friends', text: 'Eid Mubarak, my friend! May your day be sweet, your Eidi generous and your photos fabulous.', occasion: 'fitr' },
  { group: 'Friends', text: 'Chand Mubarak last night, Eid Mubarak today — now where is my Eidi?', occasion: 'fitr' },
  { group: 'Friends', text: 'Wishing you an Eid full of biryani, bangles, mehndi and zero Monday-morning feelings.' },
  { group: 'Elders & Duas', text: 'Eid Mubarak! May Allah accept your fasts and prayers and bless you with a long, healthy life.', occasion: 'fitr' },
  { group: 'Elders & Duas', text: 'Taqabbalallāhu minnā wa minkum — “May Allah accept it from us and from you.” Eid Mubarak.' },
  { group: 'Elders & Duas', text: 'Your blessings made our Ramzan complete. May this Eid return every dua to you with interest.', occasion: 'fitr' },
  { group: 'Corporate', text: 'Eid Mubarak from our team. Wishing you and your family joy, health and prosperity.' },
  { group: 'Corporate', text: 'With appreciation for your partnership, we wish you a blessed Eid and a successful year ahead.' },
  { group: 'Corporate', text: 'May this Eid bring new opportunities and continued success to you and your business.' },
  { group: 'Kids', text: 'Eid Mubarak, superstar! May your Eidi envelope be heavy and your sweets never-ending.' },
  { group: 'Kids', text: 'Wishing you an Eid full of new clothes, yummy treats and lots and lots of Eidi!' },
  { group: 'Chand Raat & Eidi', text: 'Chand Mubarak! May the Eid moon bring happiness to your home tonight and always.', occasion: 'fitr' },
  { group: 'Chand Raat & Eidi', text: 'Chand Raat Mubarak — mehndi, bangles and mithaas for you tonight!', occasion: 'fitr' },
  { group: 'Chand Raat & Eidi', text: 'Your Eidi is ready with love. Eid Mubarak — spend it on something that makes you smile.', occasion: 'fitr' },
  { group: 'Chand Raat & Eidi', occasion: 'adha', text: 'Eid ul Adha Mubarak! May Allah accept your sacrifice and fill your home with barakah.' },
  { group: 'Urdu', text: 'عید مبارک! اللہ تعالیٰ آپ کے روزے اور عبادتیں قبول فرمائے۔', occasion: 'fitr' },
  { group: 'Urdu', text: 'چاند مبارک ہو! اللہ آپ کے گھر کو خوشیوں اور برکتوں سے بھر دے۔ آمین۔', occasion: 'fitr' },
  { group: 'Urdu', text: 'اس عید پر اللہ آپ کو صحت، سکون اور کامیابی عطا فرمائے۔ عید مبارک!' },
  { group: 'Urdu', text: 'تقبل اللہ منا و منکم — اللہ ہماری اور آپ کی عبادت قبول فرمائے۔' },
  { group: 'Urdu', occasion: 'adha', text: 'عید الاضحیٰ مبارک! اللہ آپ کی قربانی قبول فرمائے اور گھر میں برکت عطا فرمائے۔' },
  { group: 'Roman Urdu', text: 'Eid Mubarak! Allah aap ke rozay aur ibadatein qabool farmaye. Ameen.', occasion: 'fitr' },
  { group: 'Roman Urdu', text: 'Chand Mubarak! Mehndi, choodiyan aur mithaas aap ke naam.', occasion: 'fitr' },
  { group: 'Roman Urdu', text: 'Is Eid par Allah aap ko sehat, sukoon aur kamyabi ata farmaye.' },
  { group: 'Roman Urdu', text: 'Eidi ready hai, bas aap ki muskurahat chahiye. Eid Mubarak!' },
  { group: 'Short', text: 'Eid Mubarak! Wishing you joy and blessings.' },
  { group: 'Short', text: 'Chand Mubarak and Eid Mubarak to you all!', occasion: 'fitr' },
  { group: 'Short', text: 'عید مبارک — خوش رہیں، سلامت رہیں۔' },
  { group: 'Short', text: 'Eid ul Fitr Mubarak! May Allah accept your Ramzan.', occasion: 'fitr' },
  { group: 'Family', text: 'Missing you at the Eid table — saving your share of sheer khurma and all our love.', occasion: 'fitr' },
  { group: 'Friends', text: 'May your Eid selfies be flawless and your Eidi collection record-breaking.', occasion: 'fitr' },
  { group: 'Elders & Duas', text: 'May Allah grant you many more Eids in good health, surrounded by those who love you.' },
  { group: 'Corporate', text: 'Warm Eid greetings to you, your team and your family from all of us.' },
  { group: 'Family', occasion: 'adha', text: 'Eid ul Adha Mubarak! May Allah accept your qurbani and fill our home with peace, gratitude and barakah.' },
  { group: 'Family', occasion: 'adha', text: 'May the spirit of sacrifice bring our family closer to Allah and to one another. Eid Mubarak.' },
  { group: 'Family', occasion: 'adha', text: 'Wishing you a blessed Eid ul Adha filled with generous hearts, shared meals and joyful moments.' },
  { group: 'Friends', occasion: 'adha', text: 'Eid ul Adha Mubarak, my friend! May your qurbani be accepted and your duas answered.' },
  { group: 'Friends', occasion: 'adha', text: 'May this Eid remind us to give, share and care for those around us. Have a blessed Eid.' },
  { group: 'Friends', occasion: 'adha', text: 'Wishing you meaningful moments, warm company and barakah this Eid ul Adha.' },
  { group: 'Elders & Duas', occasion: 'adha', text: 'May Allah accept your qurbani, forgive your shortcomings and bless your family with peace. Ameen.' },
  { group: 'Elders & Duas', occasion: 'adha', text: 'عید الاضحیٰ مبارک! اللہ تعالیٰ آپ کی قربانی قبول فرمائے اور آپ کے گھر میں برکت عطا فرمائے۔ آمین۔' },
  { group: 'Corporate', occasion: 'adha', text: 'Wishing you and your loved ones a blessed Eid ul Adha. May this season bring compassion, generosity and peace.' },
  { group: 'Corporate', occasion: 'adha', text: 'May the values of sacrifice and generosity inspire kindness and strengthen our communities. Eid Mubarak.' },
  { group: 'Kids', occasion: 'adha', text: 'Eid ul Adha Mubarak! May your day be full of family, treats and happy memories.' },
  { group: 'Kids', occasion: 'adha', text: 'May this Eid teach us to share, care and remember others. Have a lovely Eid!' },
  { group: 'Urdu', occasion: 'adha', text: 'عید الاضحیٰ مبارک! اللہ تعالیٰ آپ کی قربانی قبول فرمائے اور آپ کے گھر میں خوشیاں عطا فرمائے۔' },
  { group: 'Roman Urdu', occasion: 'adha', text: 'Eid ul Adha Mubarak! Allah aap ki qurbani qabool farmaye aur ghar mein barkat ata farmaye. Ameen.' },
  { group: 'Roman Urdu', occasion: 'adha', text: 'Is Eid par Allah humein doosron ke saath khushi aur niamatain baantne ki taufeeq de.' },
  { group: 'Short', occasion: 'adha', text: 'Eid ul Adha Mubarak! May Allah accept your qurbani.' },
]

function baseState(p: Partial<CardState>): CardState {
  return {
    templateId: 'premium', sizeId: 'portrait', recipient: 'Dear Family,', headline: 'Ramzan Mubarak',
    message: '', sender: 'With duas, The Ahmed Family', fontId: 'script',
    headlineColor: '#fde68a', textColor: '#fef3c7', bgFrom: '#065f46', bgTo: '#022c22',
    useCustomBg: false, border: 'none', align: 'center', bold: false, italic: false,
    headlineScale: 1, messageScale: 1, lineSpacing: 1.35, shadow: true, outline: false,
    layers: [], watermarkOn: false, watermarkText: '', watermarkPos: 'bottom-right', watermarkOpacity: 0.55, eidType: 'fitr',
    ...p,
  }
}

const RAMZAN_CFG: CardConfig = {
  kind: 'ramzan', storageKey: 'digitalivez-ramzan-card', fileBase: 'ramzan-card',
  shareUrl: 'https://tools.digitalivez.com/design-tools/ramzan-card-maker', shareTitle: 'Ramzan Mubarak',
  ariaLabel: 'Ramzan card preview', stickerSearch: 'Search stickers (lantern, crescent, dates…)',
  extraText: 'Ramzan Kareem', liveDescription: 'Live cards animate twinkling stars, a glowing crescent and lantern light for 5 seconds.',
  templates: RAMZAN_TEMPLATES, greetings: RAMZAN_GREETINGS,
  headlines: ['Ramzan Mubarak', 'Ramadan Kareem', 'رمضان مبارک', 'رمضان کریم', 'Chand Mubarak', 'چاند مبارک', 'Iftar Mubarak', 'Sehri Mubarak'],
  stickerCats: ['All', 'Crescent & Lantern', 'Mosque & Arch', 'Food & Iftar', 'Badges', 'Recent'],
  defaultState: baseState({ message: RAMZAN_GREETINGS[0].text }),
  loadAssets: () => import('./ramzan-assets'),
}
const EID_CFG: CardConfig = {
  kind: 'eid', storageKey: 'digitalivez-eid-card', fileBase: 'eid-card',
  shareUrl: 'https://tools.digitalivez.com/design-tools/eid-card-maker', shareTitle: 'Eid Mubarak',
  ariaLabel: 'Eid card preview', stickerSearch: 'Search stickers (Eidi, gift, mehndi, bangles…)',
  extraText: 'Eid Mubarak', liveDescription: 'Live cards animate twinkling stars, a glowing crescent and lantern light for 5 seconds.',
  templates: EID_TEMPLATES, greetings: EID_GREETINGS,
  headlines: ['Eid Mubarak', 'عید مبارک', 'Chand Mubarak', 'چاند مبارک', 'Eid ul Fitr Mubarak', 'Eid ul Adha Mubarak', 'عید الاضحیٰ مبارک'],
  stickerCats: ['All', 'Crescent & Lantern', 'Gifts & Eidi', 'Mehndi & Bangles', 'Badges', 'Recent'],
  defaultState: baseState({
    headline: 'Eid Mubarak', message: EID_GREETINGS[0].text, sender: 'With love, The Ahmed Family',
    headlineColor: '#064e3b', textColor: '#44403c', shadow: false,
  }),
  loadAssets: () => import('./eid-assets'),
}

export function RamzanCardMaker({ fonts }: { fonts: CardFonts }) {
  return <PremiumGreetingStudio occasion="ramzan" fonts={fonts} />
}
export function EidCardMaker({ fonts }: { fonts: CardFonts }) {
  return <PremiumGreetingStudio occasion="eid" fonts={fonts} />
}
export function NewYearCardMaker({ fonts }: { fonts: CardFonts }) {
  return <PremiumGreetingStudio occasion="new-year" fonts={fonts} />
}

const inputCls = 'w-full rounded-lg border border-[#d8e2de] bg-white px-3 py-2 text-sm text-[#172b3c]'
const labelCls = 'mb-1 block text-xs font-semibold uppercase tracking-wide text-[#647482]'
const btnCls = 'min-h-[44px] rounded-lg border border-[#d8e2de] bg-white px-3 py-2 text-sm font-medium text-[#172b3c] hover:bg-[#f4f7f6] disabled:opacity-50'
const primaryCls = 'min-h-[44px] rounded-lg bg-[#065f46] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#064e3b] disabled:opacity-50'

function GreetingCardMaker({ fonts, cfg }: { fonts: CardFonts; cfg: CardConfig }) {
  const [state, setState] = useState<CardState>(cfg.defaultState)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [preview, setPreview] = useState(false)
  const [animate, setAnimate] = useState(false)
  const [tab, setTab] = useState('templates')
  const [stickerLib, setStickerLib] = useState<StickerDef[] | null>(null)
  const [stickerCat, setStickerCat] = useState('All')
  const [greetGroup, setGreetGroup] = useState('All')
  const [bgSrc, setBgSrc] = useState('')
  const [stickerQuery, setStickerQuery] = useState('')
  const [recentStickers, setRecentStickers] = useState<string[]>([])
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const imagesRef = useRef(new Map<string, HTMLImageElement>())
  const dragRef = useRef<null | { id: string; mode: 'move' | 'resize' | 'rotate'; startX: number; startY: number; orig: Layer }>(null)
  const historyRef = useRef<{ past: string[]; future: string[] }>({ past: [], future: [] })
  const [, forceTick] = useState(0)
  const size = SIZES.find(s => s.id === state.sizeId) || SIZES[1]
  const template = cfg.templates.find(t => t.id === state.templateId) || cfg.templates[0]
  void template
  const selected = state.layers.find(l => l.id === selectedId) || null
  const eidType = state.eidType || (/Adha|اضحیٰ/i.test(state.headline) ? 'adha' : 'fitr')
  const availableGreetings = cfg.kind === 'eid'
    ? (eidType === 'adha'
      ? [...cfg.greetings.filter(g => g.occasion === 'adha'), ...cfg.greetings.filter(g => !g.occasion)]
      : cfg.greetings.filter(g => g.occasion !== 'adha'))
    : cfg.greetings

  const commit = useCallback((next: CardState | ((s: CardState) => CardState), record = true) => {
    setState(prev => {
      const value = typeof next === 'function' ? (next as (s: CardState) => CardState)(prev) : next
      if (record) {
        historyRef.current.past.push(JSON.stringify(prev))
        if (historyRef.current.past.length > 60) historyRef.current.past.shift()
        historyRef.current.future = []
      }
      return value
    })
  }, [])
  const patch = useCallback((p: Partial<CardState>, record = true) => commit(s => ({ ...s, ...p }), record), [commit])

  // restore draft
  useEffect(() => {
    try {
      const raw = localStorage.getItem(cfg.storageKey)
      if (raw) { const parsed = JSON.parse(raw); if (parsed && parsed.templateId) { if (cfg.kind === 'eid' && !parsed.eidType) parsed.eidType = /Adha|اضحیٰ/i.test(parsed.headline || '') ? 'adha' : 'fitr'; setState({ ...cfg.defaultState, ...parsed }) } }
    } catch { /* ignore */ }
  }, [])
  useEffect(() => { try { setRecentStickers(JSON.parse(localStorage.getItem(cfg.storageKey + '-recent-stickers') || '[]')) } catch { /* ignore */ } }, [])
  useEffect(() => {
    let live = true
    cfg.loadAssets().then(m => {
      if (!live) return
      setStickerLib(m.STICKER_DEFS); setBgSrc(m.BG_SRC)
      const img = new Image(); img.onload = () => forceTick(x => x + 1); img.src = m.BG_SRC
      imagesRef.current.set('__bg', img)
    }).catch(() => { if (live) setStatus('Stickers could not load. Check your connection and reopen the Stickers tab.') })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  // autosave
  useEffect(() => {
    const id = setTimeout(() => { try { localStorage.setItem(cfg.storageKey, JSON.stringify(state)) } catch { /* photo too large */ } }, 600)
    return () => clearTimeout(id)
  }, [state])
  // preload layer images
  useEffect(() => {
    for (const layer of state.layers) {
      const stickerSrc = layer.kind === 'sticker' ? stickerLib?.find(d => d.id === layer.shape)?.src : undefined
      const src = layer.kind === 'photo' ? layer.src : stickerSrc
      if (src && !imagesRef.current.has(layer.id)) {
        const img = new Image()
        img.onload = () => forceTick(x => x + 1)
        img.src = src
        imagesRef.current.set(layer.id, img)
      }
    }
  }, [state.layers, stickerLib])

  const renderTo = useCallback((canvas: HTMLCanvasElement, W: number, H: number, time = 0) => {
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    canvas.width = W; canvas.height = H
    drawCard(ctx, W, H, state, fonts, imagesRef.current, cfg, time)
  }, [state, fonts, cfg])

  // display render (+ animation loop)
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const scale = Math.min(1, 900 / Math.max(size.w, size.h))
    const W = Math.round(size.w * scale), H = Math.round(size.h * scale)
    if (!animate) {
      renderTo(canvas, W, H, 0)
      if (!preview && selected) drawHandles(canvas, selected)
      return
    }
    let raf = 0; const start = performance.now()
    const loop = (now: number) => {
      renderTo(canvas, W, H, ((now - start) / 1000) % 6)
      raf = requestAnimationFrame(loop)
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, size, preview, animate, selectedId, fonts])

  function drawHandles(canvas: HTMLCanvasElement, layer: Layer) {
    const ctx = canvas.getContext('2d'); if (!ctx) return
    const W = canvas.width, H = canvas.height
    const x = layer.x * W, y = layer.y * H, w = layer.w * W, h = layer.h * H
    ctx.save()
    ctx.translate(x + w / 2, y + h / 2); ctx.rotate((layer.rotation * Math.PI) / 180)
    ctx.strokeStyle = '#2563eb'; ctx.lineWidth = 2; ctx.setLineDash([6, 4])
    ctx.strokeRect(-w / 2, -h / 2, w, h); ctx.setLineDash([])
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#2563eb'
    ctx.beginPath(); ctx.rect(w / 2 - 9, h / 2 - 9, 18, 18); ctx.fill(); ctx.stroke()
    ctx.beginPath(); ctx.arc(0, -h / 2 - 26, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(0, -h / 2); ctx.lineTo(0, -h / 2 - 16); ctx.stroke()
    ctx.restore()
  }

  const pointerPos = (e: React.PointerEvent) => {
    const rect = (canvasRef.current as HTMLCanvasElement).getBoundingClientRect()
    return { fx: (e.clientX - rect.left) / rect.width, fy: (e.clientY - rect.top) / rect.height, rect }
  }
  const onPointerDown = (e: React.PointerEvent) => {
    if (preview) return
    const { fx, fy, rect } = pointerPos(e)
    // handles of selected first
    if (selected) {
      const hx = selected.x + selected.w, hy = selected.y + selected.h
      if (Math.abs(fx - hx) * rect.width < 22 && Math.abs(fy - hy) * rect.height < 22) {
        dragRef.current = { id: selected.id, mode: 'resize', startX: fx, startY: fy, orig: { ...selected } }
        ;(e.target as HTMLElement).setPointerCapture(e.pointerId); return
      }
      const rx = selected.x + selected.w / 2, ry = selected.y - 26 / rect.height
      if (Math.abs(fx - rx) * rect.width < 22 && Math.abs(fy - ry) * rect.height < 22) {
        dragRef.current = { id: selected.id, mode: 'rotate', startX: fx, startY: fy, orig: { ...selected } }
        ;(e.target as HTMLElement).setPointerCapture(e.pointerId); return
      }
    }
    for (let i = state.layers.length - 1; i >= 0; i--) {
      const l = state.layers[i]
      if (fx >= l.x && fx <= l.x + l.w && fy >= l.y && fy <= l.y + l.h) {
        setSelectedId(l.id)
        dragRef.current = { id: l.id, mode: 'move', startX: fx, startY: fy, orig: { ...l } }
        ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
        return
      }
    }
    setSelectedId(null)
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current; if (!drag) return
    const { fx, fy } = pointerPos(e)
    const dx = fx - drag.startX, dy = fy - drag.startY
    commit(s => ({
      ...s, layers: s.layers.map(l => {
        if (l.id !== drag.id) return l
        if (drag.mode === 'move') return { ...l, x: Math.min(0.98, Math.max(-l.w + 0.05, drag.orig.x + dx)), y: Math.min(0.98, Math.max(-l.h + 0.05, drag.orig.y + dy)) }
        if (drag.mode === 'resize') {
          const nw = Math.max(0.05, drag.orig.w + dx)
          // stickers keep their proportions when resized
          return l.kind === 'sticker' ? { ...l, w: nw, h: drag.orig.h * (nw / drag.orig.w) } : { ...l, w: nw, h: Math.max(0.04, drag.orig.h + dy) }
        }
        const cx = drag.orig.x + drag.orig.w / 2, cy = drag.orig.y + drag.orig.h / 2
        const angle = Math.atan2(fy - cy, fx - cx) * 180 / Math.PI + 90
        return { ...l, rotation: Math.round(angle) }
      }),
    }), false)
  }
  const onPointerUp = () => {
    if (dragRef.current) {
      historyRef.current.past.push(JSON.stringify(state))
      dragRef.current = null
    }
  }

  const applyTemplate = (t: Template) => patch({ templateId: t.id, headlineColor: t.headline, textColor: t.text, border: t.frame, fontId: t.font, useCustomBg: false, shadow: t.id !== 'premium' || cfg.kind === 'ramzan' })
  const randomize = () => {
    const pool = cfg.templates.filter(x => x.id !== 'blank'); const t = pool[Math.floor(Math.random() * pool.length)]
    const g = availableGreetings[Math.floor(Math.random() * availableGreetings.length)]
    applyTemplate(t); patch({ message: g.text })
  }
  const undo = () => {
    const prev = historyRef.current.past.pop(); if (!prev) return
    historyRef.current.future.push(JSON.stringify(state)); setState(JSON.parse(prev))
  }
  const redo = () => {
    const next = historyRef.current.future.pop(); if (!next) return
    historyRef.current.past.push(JSON.stringify(state)); setState(JSON.parse(next))
  }

  const addPhoto = (file: File) => {
    const reader = new FileReader()
    reader.onload = () => {
      const img = new Image()
      img.onload = () => {
        const max = 1200, scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
        const c = document.createElement('canvas')
        c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale)
        c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height)
        const src = c.toDataURL('image/jpeg', 0.88)
        const id = uid()
        const layer: Layer = { id, kind: 'photo', x: 0.22, y: 0.06, w: 0.56, h: 0.34, rotation: 0, opacity: 1, src, frame: 'rounded' }
        const stored = new Image(); stored.src = src; imagesRef.current.set(id, stored)
        commit(s => ({ ...s, layers: [...s.layers, layer] })); setSelectedId(id); setTab('layers')
        setStatus('Photo added. Drag to move, use the corner handle to resize.')
      }
      img.src = String(reader.result)
    }
    reader.readAsDataURL(file)
  }
  const addSticker = (def: StickerDef) => {
    const id = uid()
    const w = def.cat === 'Text' || def.ar > 1.25 ? 0.42 : 0.26
    const h = (w * size.w) / size.h / def.ar
    const layer: Layer = { id, kind: 'sticker', shape: def.id, x: (1 - w) / 2, y: Math.max(0.04, 0.42 - h / 2), w, h, rotation: 0, opacity: 1 }
    const img = new Image(); img.onload = () => forceTick(x => x + 1); img.src = def.src; imagesRef.current.set(id, img)
    commit(s => ({ ...s, layers: [...s.layers, layer] })); setSelectedId(id)
    setRecentStickers(prev => { const next = [def.id, ...prev.filter(x => x !== def.id)].slice(0, 8); try { localStorage.setItem(cfg.storageKey + '-recent-stickers', JSON.stringify(next)) } catch { /* ignore */ } return next })
    setStatus(`${def.name} sticker added — drag it into place, corner handle resizes.`)
  }
  const ensureStickerImages = async () => {
    const stickerLayers = state.layers.filter(l => l.kind === 'sticker')
    if (!stickerLayers.length) return
    const lib = stickerLib || (await cfg.loadAssets()).STICKER_DEFS
    if (!stickerLib) setStickerLib(lib)
    await Promise.all(stickerLayers.map(l => new Promise<void>(resolve => {
      const existing = imagesRef.current.get(l.id)
      if (existing && existing.complete && existing.naturalWidth) { resolve(); return }
      const def = lib.find(d => d.id === l.shape)
      if (!def) { resolve(); return }
      const img = new Image(); img.onload = () => resolve(); img.onerror = () => resolve(); img.src = def.src; imagesRef.current.set(l.id, img)
    })))
  }
  const addTextLayer = () => {
    const id = uid()
    const layer: Layer = { id, kind: 'text', text: cfg.extraText, x: 0.2, y: 0.68, w: 0.6, h: 0.08, rotation: 0, opacity: 1, color: '#c4a46c' }
    commit(s => ({ ...s, layers: [...s.layers, layer] })); setSelectedId(id); setTab('layers')
  }
  const updateLayer = (p: Partial<Layer>) => { if (selected) commit(s => ({ ...s, layers: s.layers.map(l => l.id === selected.id ? { ...l, ...p } : l) }), false) }
  const moveLayer = (dir: 1 | -1) => {
    if (!selected) return
    commit(s => {
      const layers = [...s.layers]; const i = layers.findIndex(l => l.id === selected.id)
      const j = i + dir; if (j < 0 || j >= layers.length) return s
      ;[layers[i], layers[j]] = [layers[j], layers[i]]
      return { ...s, layers }
    })
  }

  const ensureFonts = async () => {
    try {
      await Promise.all(Object.values(fonts).map(fam => document.fonts.load(`700 40px ${fam}`, 'رمضان مبارک عید مبارک Ramzan Eid').catch(() => [])))
      await document.fonts.ready
    } catch { /* noop */ }
  }
  const exportCanvas = async (time = 0, maxDim?: number) => {
    await ensureFonts(); await ensureStickerImages()
    const scale = maxDim ? Math.min(1, maxDim / Math.max(size.w, size.h)) : 1
    const c = document.createElement('canvas')
    renderTo(c, Math.round(size.w * scale), Math.round(size.h * scale), time)
    return c
  }
  const downloadBlob = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = url; a.download = name; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 4000)
  }
  const canvasBlob = (c: HTMLCanvasElement, type: string, q?: number) => new Promise<Blob | null>(res => c.toBlob(res, type, q))

  const downloadImage = async (type: 'image/png' | 'image/jpeg') => {
    setBusy(true)
    try {
      const c = await exportCanvas()
      const blob = await canvasBlob(c, type, 0.92)
      if (blob) { downloadBlob(blob, `${cfg.fileBase}.${type === 'image/png' ? 'png' : 'jpg'}`); setStatus(`Downloaded ${size.w}×${size.h} ${type === 'image/png' ? 'PNG' : 'JPG'} — clean card, no handles or watermark from us.`) }
    } finally { setBusy(false) }
  }
  const downloadPdf = async () => {
    setBusy(true)
    try {
      const c = await exportCanvas()
      const blob = await canvasBlob(c, 'image/jpeg', 0.95)
      if (!blob) return
      const bytes = new Uint8Array(await blob.arrayBuffer())
      const pdf = await PDFDocument.create()
      const img = await pdf.embedJpg(bytes)
      const [pw, ph] = size.print ? [size.print[0] * 72, size.print[1] * 72] : [size.w * 72 / 200, size.h * 72 / 200]
      const page = pdf.addPage([pw, ph])
      page.drawImage(img, { x: 0, y: 0, width: pw, height: ph })
      const out = await pdf.save()
      downloadBlob(new Blob([out as BlobPart], { type: 'application/pdf' }), `${cfg.fileBase}.pdf`)
      setStatus(size.print ? `Print PDF downloaded at ${size.print[0]}×${size.print[1]} inches.` : 'PDF downloaded. For exact print size choose the 5×7 or A6 size first.')
    } finally { setBusy(false) }
  }
  const printCard = async () => {
    const c = await exportCanvas()
    const url = c.toDataURL('image/png')
    const win = window.open('', '_blank')
    if (!win) { setStatus('Pop-up blocked. Download the PDF instead and print that.'); return }
    win.document.write(`<html><head><title>Card</title><style>@page{margin:0}body{margin:0;display:grid;place-items:center}img{max-width:100vw;max-height:100vh}</style></head><body><img src="${url}" onload="window.print()"/></body></html>`)
    win.document.close()
  }
  const copyImage = async () => {
    try {
      const c = await exportCanvas()
      const blob = await canvasBlob(c, 'image/png')
      if (!blob) throw new Error('no blob')
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      setStatus('Card image copied. Paste it into WhatsApp, email or any chat.')
    } catch { setStatus('Copy is not supported in this browser. Download the PNG instead.') }
  }
  const shareFile = async () => {
    try {
      const c = await exportCanvas()
      const blob = await canvasBlob(c, 'image/png')
      if (!blob) return
      const file = new File([blob], `${cfg.fileBase}.png`, { type: 'image/png' })
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: cfg.shareTitle, text: state.message })
        setStatus('Shared.')
      } else setStatus('Direct file sharing is not supported here. Download the PNG, or use a share link below.')
    } catch { /* user cancelled */ }
  }
  const downloadLive = async () => {
    setBusy(true); setStatus('Recording your live card (5 seconds)…')
    try {
      await ensureFonts()
      const scale = Math.min(1, 720 / Math.max(size.w, size.h))
      const W = Math.round(size.w * scale / 2) * 2, H = Math.round(size.h * scale / 2) * 2
      const c = document.createElement('canvas'); c.width = W; c.height = H
      const ctx = c.getContext('2d'); if (!ctx) return
      const canvasStream = (c as HTMLCanvasElement & { captureStream: (fps: number) => MediaStream }).captureStream(30)
      const stream = canvasStream
      const mime = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(m => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m))
      if (!mime) { setStatus('Live video export is not supported in this browser. Try the animated GIF export.'); return }
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000 })
      const chunks: Blob[] = []
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
      const done = new Promise<void>(res => { rec.onstop = () => res() })
      rec.start()
      const start = performance.now()
      await new Promise<void>(resolve => {
        const frame = (now: number) => {
          const t = (now - start) / 1000
          drawCard(ctx, W, H, state, fonts, imagesRef.current, cfg, t)
          if (t < 5) requestAnimationFrame(frame); else resolve()
        }
        requestAnimationFrame(frame)
      })
      rec.stop(); await done
      const ext = mime.includes('mp4') ? 'mp4' : 'webm'
      downloadBlob(new Blob(chunks, { type: mime.split(';')[0] }), `${cfg.fileBase}-live.${ext}`)
      setStatus(ext === 'mp4' ? 'Live MP4 downloaded — share it on WhatsApp or social media.' : 'Live WebM downloaded (your browser does not record MP4). It plays in browsers and most chat apps; use GIF for widest compatibility.')
    } finally { setBusy(false) }
  }
  const downloadGif = async () => {
    setBusy(true); setStatus('Building animated GIF…')
    try {
      await ensureFonts()
      const scale = Math.min(1, 480 / Math.max(size.w, size.h))
      const W = Math.round(size.w * scale), H = Math.round(size.h * scale)
      const c = document.createElement('canvas'); c.width = W; c.height = H
      const ctx = c.getContext('2d'); if (!ctx) return
      const frames = []
      for (let i = 0; i < 24; i++) {
        drawCard(ctx, W, H, state, fonts, imagesRef.current, cfg, (i / 24) * 4 + 0.001)
        frames.push({ data: ctx.getImageData(0, 0, W, H).data, delayCs: 17 })
        if (i % 6 === 0) await new Promise(r => setTimeout(r, 0))
      }
      downloadBlob(encodeGif(W, H, frames), `${cfg.fileBase}.gif`)
      setStatus('Animated GIF downloaded. Great for WhatsApp, email and social posts.')
    } finally { setBusy(false) }
  }

  const shareText = encodeURIComponent(`${state.headline}! ${state.message} — Made with the free Digitalivez ${cfg.kind === 'ramzan' ? 'Ramzan' : 'Eid'} Card Maker`)
  const shareUrl = encodeURIComponent(cfg.shareUrl)
  const tabs = [['templates', 'Templates'], ['text', 'Text'], ['photo', 'Stickers & Photo'], ['style', 'Style'], ['layers', 'Layers'], ['share', 'Download & Share']]
  return (
    <div className="mx-auto w-full max-w-6xl">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button type="button" className={preview ? primaryCls : btnCls} onClick={() => { setPreview(!preview); setSelectedId(null) }}>{preview ? 'Back to editing' : 'Full preview'}</button>
        <button type="button" className={animate ? primaryCls : btnCls} onClick={() => setAnimate(!animate)}>{animate ? 'Stop live preview' : 'Live preview (stars & glow)'}</button>
        <button type="button" className={btnCls} onClick={randomize}>Surprise me</button>
        <button type="button" className={btnCls} onClick={undo}>Undo</button>
        <button type="button" className={btnCls} onClick={redo}>Redo</button>
        <button type="button" className={btnCls} onClick={() => { commit(cfg.defaultState); setSelectedId(null); setStatus('Started a fresh card.') }}>Reset</button>
        <span className="text-xs text-[#647482]">Free · No signup · No watermark from us · Draft auto-saves on this device</span>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="lg:sticky lg:top-24 lg:self-start">
          <div className={`rounded-2xl p-3 sm:p-5 ${preview ? 'bg-[#111827]' : 'bg-[repeating-conic-gradient(#eef2f1_0%_25%,#ffffff_0%_50%)] bg-[length:24px_24px]'}`}>
            <canvas ref={canvasRef} role="img" aria-label={cfg.ariaLabel}
              className="mx-auto block max-h-[68vh] w-auto max-w-full touch-none rounded shadow-2xl sm:max-h-[78vh]"
              style={{ aspectRatio: `${size.w} / ${size.h}` }}
              onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} />
          </div>
          <p className="mt-2 text-center text-xs text-[#647482]">
            {preview ? 'Full preview — exactly what downloads and prints. No handles, no borders, no UI.' : 'Tap a photo or sticker to select it, drag to move, corner handle resizes, top handle rotates. Handles never appear in downloads.'}
          </p>
          {status && <p role="status" className="mt-2 rounded-lg bg-[#ecfdf5] px-3 py-2 text-sm text-[#065f46]">{status}</p>}
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <button type="button" className={primaryCls} disabled={busy} onClick={() => downloadImage('image/png')}>Download PNG</button>
            <button type="button" className={btnCls} disabled={busy} onClick={downloadPdf}>Print PDF</button>
            <button type="button" className={btnCls} disabled={busy} onClick={downloadLive}>Live card (MP4/WebM)</button>
            <button type="button" className={btnCls} disabled={busy} onClick={downloadGif}>Animated GIF</button>
            <button type="button" className={btnCls} disabled={busy} onClick={shareFile}>Share card</button>
          </div>
        </div>

        <div>
          <div className="mb-3 flex flex-wrap gap-1" role="tablist" aria-label="Card editor">
            {tabs.map(([id, name]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id}
                className={`min-h-[44px] rounded-full px-3.5 py-2 text-xs font-semibold ${tab === id ? 'bg-[#065f46] text-white' : 'bg-[#f4f7f6] text-[#334155]'}`}
                onClick={() => setTab(id)}>{name}</button>
            ))}
          </div>

          {tab === 'templates' && (
            <div className="space-y-4">
              <div>
                <span className={labelCls}>Card size</span>
                <select className={inputCls} value={state.sizeId} onChange={e => patch({ sizeId: e.target.value })}>
                  {SIZES.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <p className="mt-1 text-xs text-[#647482]">Story size fits WhatsApp Status and Instagram Stories. 5×7 and A6 are print sizes.</p>
                {state.templateId === 'blank' && <p className="mt-2 rounded-lg bg-[#fffbeb] px-3 py-2 text-xs text-[#92400e]">Blank card: add your own background in Style, text in Text, and photo or stickers in Stickers &amp; Photo.</p>}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {cfg.templates.map(t => (
                  <button key={t.id} type="button" onClick={() => applyTemplate(t)}
                    className={`min-h-[72px] rounded-xl border-2 p-3 text-left ${state.templateId === t.id ? 'border-[#c4a46c] ring-2 ring-[#065f46]' : 'border-transparent'}`}
                    style={t.image && bgSrc ? { backgroundImage: `url(${bgSrc})`, backgroundSize: 'cover', backgroundPosition: 'center' } : { background: `linear-gradient(150deg, ${t.bg[0]}, ${t.bg[1]})` }}>
                    <span className="block text-sm font-bold" style={{ color: t.headline }}>{t.name}</span>
                    <span className="block text-xs" style={{ color: t.text }}>{t.group}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {tab === 'text' && (
            <div className="space-y-3">
              <div><label className={labelCls} htmlFor="cc-recipient">Recipient</label><input id="cc-recipient" dir="auto" className={inputCls} value={state.recipient} onChange={e => patch({ recipient: e.target.value }, false)} placeholder="Dear Family, / پیارے ابو جان" /></div>
              <div><label className={labelCls} htmlFor="cc-headline">Headline</label><input id="cc-headline" dir="auto" className={inputCls} value={state.headline} onChange={e => { const headline = e.target.value; patch({ headline, ...(cfg.kind === 'eid' && /Adha|اضحیٰ/i.test(headline) ? { eidType: 'adha' as const } : cfg.kind === 'eid' && /Fitr/i.test(headline) ? { eidType: 'fitr' as const } : {}) }, false) }} /></div>
              <div>
                <span className={labelCls}>Headline presets — English / Urdu / Khatati</span>
                <div className="flex flex-wrap gap-1">
                  {cfg.headlines.map(h => (
                    <button key={h} type="button" dir="auto" className={`min-h-[44px] rounded-full px-3 py-2 text-sm font-semibold ${state.headline === h ? 'bg-[#065f46] text-white' : 'bg-[#f4f7f6] text-[#334155]'}`} onClick={() => { const next: Partial<CardState> = { headline: h }; if (cfg.kind === 'eid' && /Adha|اضحیٰ/i.test(h)) next.eidType = 'adha'; else if (cfg.kind === 'eid' && /Fitr/i.test(h)) next.eidType = 'fitr'; patch(next) }}>{h}</button>
                  ))}
                </div>
                {cfg.kind === 'eid' && (
                  <div className="mt-2 flex gap-1" role="group" aria-label="Eid type">
                    <button type="button" aria-pressed={eidType === 'fitr'} className={eidType === 'fitr' ? primaryCls : btnCls} onClick={() => { setGreetGroup('All'); patch({ eidType: 'fitr', headline: 'Eid ul Fitr Mubarak' }) }}>Eid ul Fitr</button>
                    <button type="button" aria-pressed={eidType === 'adha'} className={eidType === 'adha' ? primaryCls : btnCls} onClick={() => { setGreetGroup('All'); patch({ eidType: 'adha', headline: 'Eid ul Adha Mubarak' }) }}>Eid ul Adha</button>
                  </div>
                )}
                <p className="mt-1 text-xs text-[#647482]">Urdu and Arabic text switches automatically to Nastaliq/Khatati fonts and right-to-left layout. Pick a font in Style.</p>
              </div>
              <div><label className={labelCls} htmlFor="cc-message">Message</label><textarea id="cc-message" dir="auto" rows={4} className={inputCls} value={state.message} onChange={e => patch({ message: e.target.value }, false)} /><p className="mt-1 text-xs text-[#647482]">For mixed English and Urdu, each script is placed on its own line so the final card stays clear and readable.</p></div>
              <div><label className={labelCls} htmlFor="cc-sender">From</label><input id="cc-sender" dir="auto" className={inputCls} value={state.sender} onChange={e => patch({ sender: e.target.value }, false)} /></div>
              <div>
                <span className={labelCls}>Ready-made messages ({availableGreetings.length}) — tap to use</span>
                {cfg.kind === 'eid' && <p className="mb-2 text-xs text-[#647482]">Showing wishes for Eid ul {eidType === 'adha' ? 'Adha' : 'Fitr'}. Choose a message to place it on your card.</p>}
                <div className="mb-2 flex flex-wrap gap-1">
                  {['All', ...Array.from(new Set(availableGreetings.map(g => g.group)))].map(gr => (
                    <button key={gr} type="button" className={`min-h-[36px] rounded-full px-3 py-1 text-xs font-semibold ${greetGroup === gr ? 'bg-[#065f46] text-white' : 'bg-[#f4f7f6] text-[#334155]'}`} onClick={() => setGreetGroup(gr)}>{gr}</button>
                  ))}
                </div>
                <div className="max-h-64 space-y-1 overflow-auto pr-1">
                  {availableGreetings.filter(g => greetGroup === 'All' || g.group === greetGroup).map((g, i) => (
                    <button key={i} type="button" dir="auto" className="block min-h-[44px] w-full rounded-lg bg-[#f8fafc] px-3 py-2 text-left text-sm text-[#334155] hover:bg-[#fef3c7]" onClick={() => patch({ message: g.text })}>
                      <strong className="text-[#065f46]">{g.group}:</strong> {g.text}
                    </button>
                  ))}
                </div>
                <button type="button" className={`${btnCls} mt-2`} onClick={() => patch({ message: availableGreetings[Math.floor(Math.random() * availableGreetings.length)].text })}>Random message</button>
              </div>
            </div>
          )}

          {tab === 'photo' && (
            <div className="space-y-4">
              <div>
                <span className={labelCls}>Stickers — tap one to add it to your card</span>
                <input type="search" className={inputCls} placeholder={cfg.stickerSearch} aria-label="Search stickers"
                  value={stickerQuery} onChange={e => setStickerQuery(e.target.value)} />
                <div className="mt-2 flex flex-wrap gap-1" role="tablist" aria-label="Sticker categories">
                  {cfg.stickerCats.map(c => (
                    <button key={c} type="button" role="tab" aria-selected={stickerCat === c}
                      className={`min-h-[40px] rounded-full px-3.5 py-2 text-xs font-semibold ${stickerCat === c ? 'bg-[#14532d] text-white' : 'bg-[#f4f7f6] text-[#334155]'}`}
                      onClick={() => setStickerCat(c)}>{c}</button>
                  ))}
                </div>
                {!stickerLib ? <p className="mt-3 rounded-lg bg-[#f8fafc] px-3 py-4 text-center text-sm text-[#647482]">Loading stickers…</p> : (
                  <div className="mt-2 grid max-h-[420px] grid-cols-4 gap-2 overflow-y-auto pr-1">
                    {stickerLib
                      .filter(d => stickerCat === 'All' || (stickerCat === 'Recent' ? recentStickers.includes(d.id) : d.cat === stickerCat))
                      .filter(d => !stickerQuery.trim() || d.name.toLowerCase().includes(stickerQuery.trim().toLowerCase()))
                      .sort((a, b) => stickerCat === 'Recent' ? recentStickers.indexOf(a.id) - recentStickers.indexOf(b.id) : 0)
                      .map(d => (
                        <button key={d.id} type="button" title={`Add ${d.name} sticker`} aria-label={`Add ${d.name} sticker`}
                          className="flex aspect-square min-h-[72px] items-center justify-center rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-1.5 transition hover:border-[#065f46] hover:bg-[#ecfdf5] focus:outline-none focus:ring-2 focus:ring-[#065f46] active:scale-95"
                          onClick={() => addSticker(d)}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={d.src} alt="" loading="lazy" className="max-h-full max-w-full object-contain" draggable={false} />
                        </button>
                      ))}
                  </div>
                )}
                {stickerLib && stickerCat === 'Recent' && recentStickers.length === 0 && <p className="mt-2 text-xs text-[#647482]">No recent stickers yet — tap any sticker above and it will appear here next time.</p>}
              </div>
              <div>
                <span className={labelCls}>Add your photo (stays on your device)</span>
                <input type="file" accept="image/*" className={inputCls} aria-label="Upload photo"
                  onChange={e => { const f = e.target.files?.[0]; if (f) addPhoto(f); e.target.value = '' }} />
              </div>
              <button type="button" className={btnCls} onClick={addTextLayer}>Add extra text</button>
              {selected && (
                <div className="space-y-3 rounded-xl bg-[#f8fafc] p-3">
                  <p className="text-sm font-semibold">Selected: {selected.kind}{selected.shape ? ` (${selected.shape})` : ''}</p>
                  {selected.kind === 'photo' && (
                    <div><span className={labelCls}>Photo frame</span>
                      <select className={inputCls} value={selected.frame} onChange={e => updateLayer({ frame: e.target.value as Layer['frame'] })}>
                        <option value="rounded">Rounded + gold border</option><option value="circle">Circle + gold border</option><option value="none">No frame</option>
                      </select></div>
                  )}
                  {selected.kind === 'text' && (
                    <div><label className={labelCls}>Text</label><input className={inputCls} value={selected.text || ''} onChange={e => updateLayer({ text: e.target.value })} /></div>
                  )}
                  {selected.kind === 'text' && (
                    <div><label className={labelCls}>Color</label><input type="color" className="h-10 w-full" value={selected.color || '#f59e0b'} onChange={e => updateLayer({ color: e.target.value })} /></div>
                  )}
                  <div><label className={labelCls}>Size</label><input type="range" min={0.06} max={0.95} step={0.01} className="w-full" value={selected.w} onChange={e => { const nw = Number(e.target.value); updateLayer(selected.kind === 'sticker' ? { w: nw, h: selected.h * (nw / selected.w) } : { w: nw }) }} /></div>
                  <div><label className={labelCls}>Rotation {selected.rotation}°</label><input type="range" min={-180} max={180} className="w-full" value={selected.rotation} onChange={e => updateLayer({ rotation: Number(e.target.value) })} /></div>
                  <div><label className={labelCls}>Opacity</label><input type="range" min={0.1} max={1} step={0.05} className="w-full" value={selected.opacity} onChange={e => updateLayer({ opacity: Number(e.target.value) })} /></div>
                  <div className="flex flex-wrap gap-1">
                    <button type="button" className={btnCls} onClick={() => moveLayer(1)}>Bring forward</button>
                    <button type="button" className={btnCls} onClick={() => moveLayer(-1)}>Send back</button>
                    <button type="button" className={btnCls} onClick={() => { const copy = { ...selected, id: uid(), x: selected.x + 0.04, y: selected.y + 0.04 }; commit(s => ({ ...s, layers: [...s.layers, copy] })); setSelectedId(copy.id) }}>Duplicate</button>
                    <button type="button" className={btnCls} onClick={() => { commit(s => ({ ...s, layers: s.layers.filter(l => l.id !== selected.id) })); setSelectedId(null) }}>Delete</button>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'style' && (
            <div className="space-y-3">
              <div><label className={labelCls}>Headline font — Urdu / Khatati / English</label>
                <select className={inputCls} value={state.fontId} onChange={e => patch({ fontId: e.target.value })}>
                  {FONT_OPTIONS.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select></div>
              <div className="flex flex-wrap gap-1">
                <button type="button" className={state.bold ? primaryCls : btnCls} onClick={() => patch({ bold: !state.bold })}><strong>Bold</strong></button>
                <button type="button" className={state.italic ? primaryCls : btnCls} onClick={() => patch({ italic: !state.italic })}><em>Italic</em></button>
                {(['left', 'center', 'right'] as const).map(a => (
                  <button key={a} type="button" className={state.align === a ? primaryCls : btnCls} onClick={() => patch({ align: a })}>{a[0].toUpperCase() + a.slice(1)}</button>
                ))}
                <button type="button" className={state.shadow ? primaryCls : btnCls} onClick={() => patch({ shadow: !state.shadow })}>Shadow</button>
                <button type="button" className={state.outline ? primaryCls : btnCls} onClick={() => patch({ outline: !state.outline })}>Outline</button>
              </div>
              <div><label className={labelCls}>Headline size</label><input type="range" min={0.6} max={1.6} step={0.05} className="w-full" value={state.headlineScale} onChange={e => patch({ headlineScale: Number(e.target.value) }, false)} /></div>
              <div><label className={labelCls}>Message size</label><input type="range" min={0.7} max={1.5} step={0.05} className="w-full" value={state.messageScale} onChange={e => patch({ messageScale: Number(e.target.value) }, false)} /></div>
              <div><label className={labelCls}>Line spacing</label><input type="range" min={1.1} max={1.8} step={0.05} className="w-full" value={state.lineSpacing} onChange={e => patch({ lineSpacing: Number(e.target.value) }, false)} /></div>
              <div>
                <span className={labelCls}>Headline color</span>
                <div className="flex flex-wrap items-center gap-1">
                  {PALETTE.map(c => <button key={c} type="button" aria-label={`Headline color ${c}`} aria-pressed={state.headlineColor === c} className="grid min-h-[44px] min-w-[44px] place-items-center rounded-full p-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#065f46]" onClick={() => patch({ headlineColor: c })}><span className="h-7 w-7 rounded-full border border-[#d8e2de]" style={{ background: c }} /></button>)}
                  <input type="color" aria-label="Custom headline color" className="h-8 w-10" value={state.headlineColor} onChange={e => patch({ headlineColor: e.target.value }, false)} />
                </div>
              </div>
              <div>
                <span className={labelCls}>Message color</span>
                <div className="flex flex-wrap items-center gap-1">
                  {PALETTE.map(c => <button key={c} type="button" aria-label={`Message color ${c}`} aria-pressed={state.textColor === c} className="grid min-h-[44px] min-w-[44px] place-items-center rounded-full p-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#065f46]" onClick={() => patch({ textColor: c })}><span className="h-7 w-7 rounded-full border border-[#d8e2de]" style={{ background: c }} /></button>)}
                  <input type="color" aria-label="Custom message color" className="h-8 w-10" value={state.textColor} onChange={e => patch({ textColor: e.target.value }, false)} />
                </div>
              </div>
              <div>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={state.useCustomBg} onChange={e => patch({ useCustomBg: e.target.checked })} /> Custom background gradient</label>
                {state.useCustomBg && (
                  <div className="mt-2 flex gap-2">
                    <input type="color" aria-label="Background start" className="h-10 flex-1" value={state.bgFrom} onChange={e => patch({ bgFrom: e.target.value }, false)} />
                    <input type="color" aria-label="Background end" className="h-10 flex-1" value={state.bgTo} onChange={e => patch({ bgTo: e.target.value }, false)} />
                  </div>
                )}
              </div>
              <div><label className={labelCls}>Border frame</label>
                <select className={inputCls} value={state.border} onChange={e => patch({ border: e.target.value })}>
                  <option value="gold">Double gold</option><option value="thin">Thin accent</option><option value="dots">Dots</option><option value="none">None</option>
                </select></div>
              <div className="rounded-xl bg-[#f8fafc] p-3">
                <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={state.watermarkOn} onChange={e => patch({ watermarkOn: e.target.checked })} /> Add my own watermark / signature</label>
                {state.watermarkOn && (
                  <div className="mt-2 space-y-2">
                    <input className={inputCls} placeholder="© Your name or brand" value={state.watermarkText} onChange={e => patch({ watermarkText: e.target.value }, false)} />
                    <select className={inputCls} value={state.watermarkPos} onChange={e => patch({ watermarkPos: e.target.value })}>
                      <option value="bottom-right">Bottom right</option><option value="bottom-left">Bottom left</option>
                      <option value="top-right">Top right</option><option value="top-left">Top left</option><option value="center">Center</option>
                    </select>
                    <input type="range" min={0.15} max={1} step={0.05} className="w-full" aria-label="Watermark opacity" value={state.watermarkOpacity} onChange={e => patch({ watermarkOpacity: Number(e.target.value) }, false)} />
                  </div>
                )}
                <p className="mt-1 text-xs text-[#647482]">We never add our watermark. This is only for your own name or brand.</p>
              </div>
            </div>
          )}

          {tab === 'layers' && (
            <div className="space-y-2">
              {state.layers.length === 0 && <p className="text-sm text-[#647482]">No photos or stickers yet. Add them from the Photo &amp; Stickers tab.</p>}
              {[...state.layers].reverse().map(l => (
                <button key={l.id} type="button" onClick={() => setSelectedId(l.id)}
                  className={`block w-full rounded-lg px-3 py-2 text-left text-sm ${selectedId === l.id ? 'bg-[#fef3c7] font-semibold' : 'bg-[#f8fafc]'}`}>
                  {l.kind === 'photo' ? 'Photo' : l.kind === 'sticker' ? `Sticker: ${stickerLib?.find(d => d.id === l.shape)?.name || l.shape}` : `Text: ${l.text}`}
                </button>
              ))}
              <p className="text-xs text-[#647482]">Top of this list is the front-most layer. Select a layer, then use Bring forward / Send back in Photo &amp; Stickers.</p>
            </div>
          )}

          {tab === 'share' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className={primaryCls} disabled={busy} onClick={() => downloadImage('image/png')}>PNG (best quality)</button>
                <button type="button" className={btnCls} disabled={busy} onClick={() => downloadImage('image/jpeg')}>JPG (smaller)</button>
                <button type="button" className={btnCls} disabled={busy} onClick={downloadPdf}>PDF for print</button>
                <button type="button" className={btnCls} disabled={busy} onClick={printCard}>Print now</button>
                <button type="button" className={btnCls} disabled={busy} onClick={copyImage}>Copy image</button>
                <button type="button" className={btnCls} disabled={busy} onClick={shareFile}>Share file…</button>
                <button type="button" className={btnCls} disabled={busy} onClick={downloadLive}>Live MP4/WebM</button>
                <button type="button" className={btnCls} disabled={busy} onClick={downloadGif}>Animated GIF</button>
              </div>
              <div>
                <span className={labelCls}>Send a greeting + link</span>
                <div className="flex flex-wrap gap-1">
                  <a className={btnCls} target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${shareText}%20${shareUrl}`}>WhatsApp</a>
                  <a className={btnCls} target="_blank" rel="noopener noreferrer" href={`https://t.me/share/url?url=${shareUrl}&text=${shareText}`}>Telegram</a>
                  <a className={btnCls} target="_blank" rel="noopener noreferrer" href={`https://twitter.com/intent/tweet?text=${shareText}&url=${shareUrl}`}>X</a>
                  <a className={btnCls} target="_blank" rel="noopener noreferrer" href={`https://www.facebook.com/sharer/sharer.php?u=${shareUrl}`}>Facebook</a>
                  <a className={btnCls} href={`mailto:?subject=${encodeURIComponent(state.headline)}&body=${shareText}%20${shareUrl}`}>Email</a>
                </div>
                <p className="mt-1 text-xs text-[#647482]">Tip: use “Share file” or “Copy image” to send the actual card picture in WhatsApp. The links above send your greeting text with a link to this maker.</p>
              </div>
              <p className="rounded-lg bg-[#f8fafc] px-3 py-2 text-xs text-[#647482]">Everything is created in your browser. Photos are never uploaded. {cfg.liveDescription}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
