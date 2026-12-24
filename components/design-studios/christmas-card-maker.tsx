'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { PDFDocument } from 'pdf-lib'
import { encodeGif } from './gif-encoder'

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
}
type CardState = {
  templateId: string; sizeId: string; recipient: string; headline: string
  message: string; sender: string; fontId: string; headlineColor: string
  textColor: string; bgFrom: string; bgTo: string; useCustomBg: boolean
  border: string; align: 'left' | 'center' | 'right'; bold: boolean; italic: boolean
  headlineScale: number; messageScale: number; lineSpacing: number
  shadow: boolean; outline: boolean; layers: Layer[]
  watermarkOn: boolean; watermarkText: string; watermarkPos: string; watermarkOpacity: number
  musicId: string; musicVolume: number; musicMuted: boolean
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

const TEMPLATES: Template[] = [
  { id: 'classic-red', name: 'Classic Red & Gold', group: 'Classic', bg: ['#7f1d1d', '#450a0a'], accent: '#fbbf24', headline: '#fef3c7', text: '#fee2e2', decor: 'tree', frame: 'gold', font: 'script' },
  { id: 'evergreen', name: 'Evergreen Forest', group: 'Classic', bg: ['#14532d', '#052e16'], accent: '#facc15', headline: '#fef9c3', text: '#dcfce7', decor: 'trees', frame: 'thin', font: 'serif' },
  { id: 'nordic', name: 'Nordic Minimal', group: 'Minimal', bg: ['#f8fafc', '#e2e8f0'], accent: '#b91c1c', headline: '#7f1d1d', text: '#334155', decor: 'minimal', frame: 'none', font: 'sans' },
  { id: 'navy-gold', name: 'Midnight Navy & Gold', group: 'Elegant', bg: ['#172554', '#020617'], accent: '#f59e0b', headline: '#fde68a', text: '#e0e7ff', decor: 'stars', frame: 'gold', font: 'display' },
  { id: 'snowy-pearl', name: 'Snowy Pearl', group: 'Minimal', bg: ['#fff7ed', '#ffedd5'], accent: '#c2410c', headline: '#9a3412', text: '#57534e', decor: 'snowman', frame: 'thin', font: 'script2' },
  { id: 'photo-frame', name: 'Photo Frame', group: 'Photo', bg: ['#831843', '#500724'], accent: '#fbbf24', headline: '#ffffff', text: '#fce7f3', decor: 'frame', frame: 'gold', font: 'script' },
  { id: 'corporate', name: 'Corporate Greeting', group: 'Business', bg: ['#0f766e', '#042f2e'], accent: '#fde68a', headline: '#ffffff', text: '#ccfbf1', decor: 'minimal', frame: 'thin', font: 'sans' },
  { id: 'kids', name: 'Kids & Family Fun', group: 'Family', bg: ['#1d4ed8', '#172554'], accent: '#f87171', headline: '#ffffff', text: '#dbeafe', decor: 'gifts', frame: 'dots', font: 'sans' },
  { id: 'nativity', name: 'Star of Bethlehem', group: 'Religious', bg: ['#1e1b4b', '#0f172a'], accent: '#fde68a', headline: '#fef3c7', text: '#e2e8f0', decor: 'nativity', frame: 'none', font: 'serif' },
  { id: 'wreath', name: 'Holly Wreath', group: 'Classic', bg: ['#fefce8', '#fef9c3'], accent: '#166534', headline: '#14532d', text: '#3f6212', decor: 'wreath', frame: 'none', font: 'script2' },
  { id: 'baubles', name: 'Golden Baubles', group: 'Elegant', bg: ['#581c87', '#2e1065'], accent: '#fbbf24', headline: '#fef3c7', text: '#ede9fe', decor: 'baubles', frame: 'gold', font: 'display' },
  { id: 'watercolor', name: 'Winter Watercolor', group: 'Elegant', bg: ['#bae6fd', '#e0f2fe'], accent: '#0369a1', headline: '#075985', text: '#334155', decor: 'hills', frame: 'thin', font: 'script' },
  { id: 'new-year', name: 'Happy New Year', group: 'New Year', bg: ['#111827', '#000000'], accent: '#f59e0b', headline: '#fde68a', text: '#f3f4f6', decor: 'confetti', frame: 'gold', font: 'display' },
  { id: 'candy', name: 'Candy Cane', group: 'Family', bg: ['#fff1f2', '#ffe4e6'], accent: '#e11d48', headline: '#9f1239', text: '#881337', decor: 'candy', frame: 'dots', font: 'script2' },
]

const FONT_OPTIONS = [
  { id: 'script', name: 'Great Vibes (script)' },
  { id: 'script2', name: 'Dancing Script' },
  { id: 'serif', name: 'Playfair Display' },
  { id: 'display', name: 'Cinzel (elegant caps)' },
  { id: 'sans', name: 'Poppins (modern)' },
  { id: 'body', name: 'Lora (classic)' },
]

const GREETINGS: { group: string; text: string }[] = [
  { group: 'Family', text: 'Wishing you a Christmas filled with love, laughter and the people who matter most. Merry Christmas!' },
  { group: 'Family', text: 'May your home be warm, your hearts be full and your Christmas be merry and bright.' },
  { group: 'Family', text: 'Sending you all our love this Christmas. Thank you for making every year special.' },
  { group: 'Family', text: 'Hope your Christmas is wrapped in happiness and tied with love. See you soon!' },
  { group: 'Friends', text: 'Merry Christmas, my friend! May your holidays sparkle with joy and good company.' },
  { group: 'Friends', text: 'Wishing you cozy moments, sweet treats and a wonderful Christmas.' },
  { group: 'Friends', text: 'Cheers to friendship and a festive season full of laughter. Merry Christmas!' },
  { group: 'Friends', text: 'May the magic of Christmas fill every corner of your heart and home.' },
  { group: 'Corporate', text: 'Season\u2019s greetings from our team. Thank you for your trust and partnership this year.' },
  { group: 'Corporate', text: 'Wishing you and your family a Merry Christmas and a prosperous New Year.' },
  { group: 'Corporate', text: 'With gratitude for a wonderful year of working together, we wish you happy holidays.' },
  { group: 'Corporate', text: 'May the festive season bring you rest, joy and success in the year ahead.' },
  { group: 'Religious', text: 'May the light of Christ fill your heart with peace and hope this Christmas.' },
  { group: 'Religious', text: 'For unto us a child is born. Wishing you a blessed and peaceful Christmas.' },
  { group: 'Religious', text: 'Glory to God in the highest, and on earth peace. Merry Christmas to you and yours.' },
  { group: 'Funny', text: 'Hope your Christmas is tree-mendous and your New Year is snow much fun!' },
  { group: 'Funny', text: 'May your holidays be merry, your cocoa be hot and your relatives be brief. Merry Christmas!' },
  { group: 'Funny', text: 'Sending you Christmas cheer and permission to eat cookies for breakfast.' },
  { group: 'Short', text: 'Merry Christmas and Happy New Year!' },
  { group: 'Short', text: 'Warm wishes for a joyful Christmas.' },
  { group: 'Short', text: 'Peace, love and joy this Christmas.' },
  { group: 'Short', text: 'Have a holly, jolly Christmas!' },
  { group: 'New Year', text: 'Wishing you health, happiness and new beginnings in the year ahead. Happy New Year!' },
  { group: 'New Year', text: 'May the New Year bring you closer to everything you have been hoping for.' },
]

const STICKER_CATS = ['All', 'Characters', 'Decor', 'Text', 'Recent']
type StickerDef = { id: string; name: string; cat: string; ar: number; src: string }
const PALETTE = ['#ffffff', '#fef3c7', '#fbbf24', '#f59e0b', '#dc2626', '#7f1d1d', '#166534', '#14532d', '#172554', '#0ea5e9', '#831843', '#111827']

const uid = () => Math.random().toString(36).slice(2, 9)
const DEFAULT_STATE: CardState = {
  templateId: 'classic-red', sizeId: 'portrait', recipient: 'Dear Family,',
  headline: 'Merry Christmas', message: GREETINGS[0].text, sender: 'With love, The Ahmed Family',
  fontId: 'script', headlineColor: '#fef3c7', textColor: '#fee2e2',
  bgFrom: '#7f1d1d', bgTo: '#450a0a', useCustomBg: false, border: 'gold',
  align: 'center', bold: false, italic: false, headlineScale: 1, messageScale: 1,
  lineSpacing: 1.35, shadow: true, outline: false, layers: [],
  watermarkOn: false, watermarkText: '', watermarkPos: 'bottom-right', watermarkOpacity: 0.55,
  musicId: 'bells', musicVolume: 0.8, musicMuted: false,
}

// Deterministic pseudo-random for stable snow/decor
function seeded(seed: number) { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646 } }

// Premium sticker artwork v3 — simple, elegant objects (no faces); cute faces only on reindeer/snowman characters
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
function cuteEye(ctx: CanvasRenderingContext2D, x: number, y: number, r: number) {
  ell(ctx, x, y, r * 0.82, r, '#2b1a12'); circ(ctx, x - r * 0.28, y - r * 0.34, r * 0.34, '#ffffff'); circ(ctx, x + r * 0.3, y + r * 0.32, r * 0.16, 'rgba(255,255,255,.9)')
}
function smile(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color = '#7c2d12') {
  ctx.save(); ctx.strokeStyle = color; ctx.lineWidth = r * 0.22; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(x, y, r, 0.25 * Math.PI, 0.75 * Math.PI); ctx.stroke(); ctx.restore()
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
function tree(ctx: CanvasRenderingContext2D, cx: number, baseY: number, h: number, color: string, accent: string) {
  const w = h * 0.72
  ctx.save(); softShadow(ctx, cx, baseY + h * 0.01, w * 0.42, h * 0.035)
  rr(ctx, cx - w * 0.07, baseY - h * 0.1, w * 0.14, h * 0.1, h * 0.02, lg(ctx, cx, baseY - h * 0.1, cx, baseY, [[0, '#a16207'], [1, '#713f12']]))
  const tiers: [number, number, number][] = [[0.92, 0.1, 0.4], [0.74, 0.34, 0.38], [0.54, 0.56, 0.36]]
  for (const [tw, by, th] of tiers) {
    const W = w * tw, Y = baseY - h * by, top = Y - h * th
    ctx.fillStyle = lg(ctx, cx - W / 2, top, cx + W / 2, Y, [[0, '#2f9e5f'], [0.45, color], [1, '#07331b']])
    ctx.beginPath(); ctx.moveTo(cx, top)
    ctx.quadraticCurveTo(cx + W * 0.22, top + h * th * 0.55, cx + W / 2, Y)
    for (let i = 3; i >= 0; i--) ctx.quadraticCurveTo(cx + W * ((i - 0.5) / 4), Y + h * 0.045, cx + W * ((i - 1) / 4), Y)
    ctx.quadraticCurveTo(cx - W * 0.22, top + h * th * 0.55, cx, top)
    ctx.closePath(); ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,.65)'; ctx.lineWidth = h * 0.013; ctx.lineCap = 'round'
    ctx.beginPath(); ctx.moveTo(cx - W * 0.3, Y - h * 0.012); ctx.quadraticCurveTo(cx, Y + h * 0.032, cx + W * 0.3, Y - h * 0.012); ctx.stroke()
  }
  // garland + baubles
  const rnd = seeded(42), cols = ['#dc2626', accent, '#fef3c7', '#b91c1c', '#fde68a']
  ctx.strokeStyle = 'rgba(253,224,71,.85)'; ctx.lineWidth = h * 0.012
  for (let row = 0; row < 3; row++) { ctx.beginPath(); const yy = baseY - h * (0.24 + row * 0.22); ctx.moveTo(cx - w * (0.34 - row * 0.07), yy); ctx.quadraticCurveTo(cx, yy + h * 0.09, cx + w * (0.34 - row * 0.07), yy); ctx.stroke() }
  for (let i = 0; i < 18; i++) {
    const yy = baseY - h * (0.16 + rnd() * 0.68), spread = w * 0.26 * (1 - (baseY - yy) / h * 0.7), x = cx + (rnd() - 0.5) * 2 * spread, r = h * 0.022
    circ(ctx, x, yy, r, rg(ctx, x, yy, r, [[0, '#ffffff'], [0.35, cols[i % cols.length]], [1, '#7f1d1d']]))
  }
  star(ctx, cx, baseY - h * 0.97, h * 0.085, accent)
  sparkle(ctx, cx - w * 0.42, baseY - h * 0.72, h * 0.035); sparkle(ctx, cx + w * 0.44, baseY - h * 0.5, h * 0.028)
  ctx.restore()
}
function snowman(ctx: CanvasRenderingContext2D, cx: number, baseY: number, h: number) {
  ctx.save(); softShadow(ctx, cx, baseY, h * 0.3, h * 0.045)
  // stick arms behind body
  ctx.strokeStyle = '#92400e'; ctx.lineCap = 'round'
  for (const d of [-1, 1]) {
    ctx.lineWidth = h * 0.028; ctx.beginPath(); ctx.moveTo(cx + d * h * 0.16, baseY - h * 0.52); ctx.quadraticCurveTo(cx + d * h * 0.34, baseY - h * 0.62, cx + d * h * 0.42, baseY - h * 0.76); ctx.stroke()
    ctx.lineWidth = h * 0.018
    for (const [dx, dy] of [[0.42, 0.76], [0.36, 0.7]]) { ctx.beginPath(); ctx.moveTo(cx + d * h * dx, baseY - h * dy); ctx.lineTo(cx + d * h * (dx + 0.07), baseY - h * (dy + 0.07)); ctx.stroke() }
    // mitten
    circ(ctx, cx + d * h * 0.43, baseY - h * 0.77, h * 0.055, rg(ctx, cx + d * h * 0.43, baseY - h * 0.77, h * 0.055, [[0, '#fca5a5'], [1, '#dc2626']]))
    ell(ctx, cx + d * h * 0.39, baseY - h * 0.72, h * 0.03, h * 0.022, '#b91c1c', d * 0.7)
  }
  // body: big cute proportions
  const body = (y: number, r: number) => { circ(ctx, cx, y, r, rg(ctx, cx, y, r, [[0, '#ffffff'], [0.65, '#f1f5f9'], [1, '#cbd5e1']])); ctx.strokeStyle = 'rgba(148,163,184,.45)'; ctx.lineWidth = h * 0.008; ctx.beginPath(); ctx.arc(cx, y, r, 0, Math.PI * 2); ctx.stroke() }
  body(baseY - h * 0.24, h * 0.27); body(baseY - h * 0.58, h * 0.2); body(baseY - h * 0.85, h * 0.165)
  shine(ctx, cx - h * 0.1, baseY - h * 0.36, h * 0.07, h * 0.035, 0.9); shine(ctx, cx - h * 0.07, baseY - h * 0.68, h * 0.05, h * 0.026, 0.9)
  // buttons
  for (const yy of [0.62, 0.52]) { circ(ctx, cx, baseY - h * yy, h * 0.026, rg(ctx, cx, baseY - h * yy, h * 0.026, [[0, '#475569'], [1, '#0f172a']])); circ(ctx, cx - h * 0.008, baseY - h * yy - h * 0.008, h * 0.007, '#fff') }
  circ(ctx, cx, baseY - h * 0.28, h * 0.026, '#1e293b')
  // face: big eyes, carrot, smile, blush
  cuteEye(ctx, cx - h * 0.055, baseY - h * 0.89, h * 0.026); cuteEye(ctx, cx + h * 0.055, baseY - h * 0.89, h * 0.026)
  ell(ctx, cx - h * 0.11, baseY - h * 0.81, h * 0.032, h * 0.018, 'rgba(244,114,182,.32)'); ell(ctx, cx + h * 0.11, baseY - h * 0.81, h * 0.032, h * 0.018, 'rgba(244,114,182,.32)')
  ctx.fillStyle = lg(ctx, cx, baseY - h * 0.86, cx + h * 0.16, baseY - h * 0.82, [[0, '#fdba74'], [1, '#ea580c']])
  ctx.beginPath(); ctx.moveTo(cx - h * 0.01, baseY - h * 0.865); ctx.quadraticCurveTo(cx + h * 0.1, baseY - h * 0.845, cx + h * 0.17, baseY - h * 0.82); ctx.quadraticCurveTo(cx + h * 0.08, baseY - h * 0.8, cx - h * 0.01, baseY - h * 0.805); ctx.closePath(); ctx.fill()
  ctx.strokeStyle = 'rgba(154,52,18,.6)'; ctx.lineWidth = h * 0.008
  for (const fx of [0.04, 0.08]) { ctx.beginPath(); ctx.moveTo(cx + h * fx, baseY - h * 0.85); ctx.lineTo(cx + h * fx, baseY - h * 0.815); ctx.stroke() }
  smile(ctx, cx - h * 0.02, baseY - h * 0.8, h * 0.045)
  // top hat tilted
  ctx.save(); ctx.translate(cx - h * 0.02, baseY - h * 0.99); ctx.rotate(-0.14)
  ell(ctx, 0, 0, h * 0.19, h * 0.045, lg(ctx, -h * 0.19, 0, h * 0.19, 0, [[0, '#334155'], [0.5, '#0f172a'], [1, '#1e293b']]))
  rr(ctx, -h * 0.125, -h * 0.2, h * 0.25, h * 0.2, h * 0.03, lg(ctx, -h * 0.125, 0, h * 0.125, 0, [[0, '#475569'], [0.45, '#111827'], [1, '#020617']]))
  rr(ctx, -h * 0.125, -h * 0.055, h * 0.25, h * 0.055, h * 0.01, lg(ctx, 0, -h * 0.055, 0, 0, [[0, '#f87171'], [1, '#b91c1c']]))
  circ(ctx, h * 0.07, -h * 0.028, h * 0.02, '#fbbf24'); shine(ctx, -h * 0.07, -h * 0.15, h * 0.035, h * 0.07, 0.35)
  ctx.restore()
  // striped scarf with fringe
  ctx.save(); ctx.beginPath(); ctx.ellipse(cx, baseY - h * 0.715, h * 0.17, h * 0.055, 0, 0, Math.PI * 2); ctx.clip()
  rr(ctx, cx - h * 0.18, baseY - h * 0.78, h * 0.36, h * 0.13, h * 0.05, lg(ctx, cx - h * 0.18, 0, cx + h * 0.18, 0, [[0, '#ef4444'], [0.5, '#dc2626'], [1, '#991b1b']]))
  ctx.fillStyle = '#fef3c7'; for (let i = -2; i < 3; i++) ctx.fillRect(cx + i * h * 0.07 - h * 0.012, baseY - h * 0.78, h * 0.024, h * 0.13)
  ctx.restore()
  ctx.save(); ctx.translate(cx + h * 0.11, baseY - h * 0.68); ctx.rotate(0.18)
  rr(ctx, -h * 0.045, 0, h * 0.09, h * 0.2, h * 0.02, lg(ctx, 0, 0, 0, h * 0.2, [[0, '#dc2626'], [1, '#991b1b']]))
  ctx.fillStyle = '#fef3c7'; ctx.fillRect(-h * 0.045, h * 0.07, h * 0.09, h * 0.025); ctx.fillRect(-h * 0.045, h * 0.14, h * 0.09, h * 0.025)
  ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = h * 0.012; ctx.lineCap = 'round'
  for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(i * h * 0.03, h * 0.2); ctx.lineTo(i * h * 0.03, h * 0.24); ctx.stroke() }
  ctx.restore()
  sparkle(ctx, cx - h * 0.34, baseY - h * 0.9, h * 0.035, '#bae6fd'); sparkle(ctx, cx + h * 0.36, baseY - h * 0.45, h * 0.028, '#fff7cc')
  ctx.restore()
}
function gift(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, box: string, ribbon: string) {
  ctx.save(); softShadow(ctx, x + s / 2, y + s * 0.88, s * 0.48, s * 0.06)
  rr(ctx, x, y, s, s * 0.85, s * 0.06, lg(ctx, x, y, x + s, y + s, [[0, '#f87171'], [0.45, box], [1, '#7f1d1d']]))
  ctx.fillStyle = 'rgba(255,255,255,.22)'; for (const [fx, fy] of [[0.18, 0.3], [0.78, 0.24], [0.24, 0.66], [0.82, 0.62]]) circ(ctx, x + s * fx, y + s * fy, s * 0.045, 'rgba(255,255,255,.25)')
  rr(ctx, x + s * 0.41, y, s * 0.18, s * 0.85, s * 0.02, lg(ctx, x + s * 0.41, 0, x + s * 0.59, 0, [[0, '#fde68a'], [0.5, ribbon], [1, '#b45309']]))
  rr(ctx, x - s * 0.05, y - s * 0.16, s * 1.1, s * 0.19, s * 0.05, lg(ctx, x, y - s * 0.16, x, y, [[0, '#ef4444'], [1, '#991b1b']]))
  rr(ctx, x + s * 0.41, y - s * 0.16, s * 0.18, s * 0.19, s * 0.02, ribbon)
  // bow loops
  for (const d of [-1, 1]) {
    ctx.save(); ctx.translate(x + s * 0.5, y - s * 0.18); ctx.rotate(d * 0.55)
    ell(ctx, d * s * 0.17, 0, s * 0.19, s * 0.1, lg(ctx, 0, -s * 0.1, 0, s * 0.1, [[0, '#fde68a'], [1, '#d97706']]))
    ell(ctx, d * s * 0.17, 0, s * 0.1, s * 0.045, 'rgba(146,64,14,.45)')
    ctx.restore()
  }
  circ(ctx, x + s * 0.5, y - s * 0.18, s * 0.075, rg(ctx, x + s * 0.5, y - s * 0.18, s * 0.075, [[0, '#fff7cc'], [1, '#d97706']]))
  // elegant gold dot pattern, no face
  for (const [fx, fy] of [[0.2, 0.45], [0.8, 0.45], [0.2, 0.72], [0.8, 0.72]] as [number, number][]) { circ(ctx, x + s * fx, y + s * fy, s * 0.028, 'rgba(253,230,138,.85)'); circ(ctx, x + s * fx, y + s * fy, s * 0.012, '#fff7cc') }
  shine(ctx, x + s * 0.16, y + s * 0.1, s * 0.1, s * 0.04, 0.5)
  ctx.restore()
}
function drawSticker(ctx: CanvasRenderingContext2D, shape: string, w: number, h: number, color: string) {
  const s = Math.min(w, h)
  ctx.save(); ctx.translate(w / 2, h / 2)
  if (shape === 'tree') tree(ctx, 0, s * 0.48, s * 0.92, '#166534', '#fbbf24')
  else if (shape === 'star') { softShadow(ctx, 0, s * 0.44, s * 0.3, s * 0.05); star(ctx, 0, -s * 0.02, s * 0.47, color || '#f59e0b'); sparkle(ctx, -s * 0.42, -s * 0.34, s * 0.06); sparkle(ctx, s * 0.44, s * 0.2, s * 0.045) }
  else if (shape === 'gift') gift(ctx, -s * 0.42, -s * 0.26, s * 0.84, '#dc2626', '#fbbf24')
  else if (shape === 'snowman') snowman(ctx, 0, s * 0.5, s * 0.9)
  else if (shape === 'bauble') {
    softShadow(ctx, 0, s * 0.47, s * 0.28, s * 0.045)
    ctx.strokeStyle = '#d97706'; ctx.lineWidth = s * 0.022; ctx.beginPath(); ctx.moveTo(0, -s * 0.5); ctx.quadraticCurveTo(s * 0.03, -s * 0.4, 0, -s * 0.3); ctx.stroke()
    const base = color || '#dc2626'
    circ(ctx, 0, s * 0.09, s * 0.39, rg(ctx, 0, s * 0.09, s * 0.39, [[0, '#ffffff'], [0.28, base], [0.75, base], [1, '#450a0a']]))
    ctx.save(); ctx.beginPath(); ctx.arc(0, s * 0.09, s * 0.39, 0, Math.PI * 2); ctx.clip()
    ctx.fillStyle = 'rgba(251,191,36,.9)'; ctx.fillRect(-s * 0.4, s * 0.02, s * 0.8, s * 0.07); ctx.fillRect(-s * 0.4, s * 0.2, s * 0.8, s * 0.045)
    for (let i = -3; i <= 3; i++) { circ(ctx, i * s * 0.11, s * 0.055, s * 0.018, '#fff7cc'); sparkle(ctx, i * s * 0.13, -s * 0.14, s * 0.028, 'rgba(255,247,204,.9)') }
    ell(ctx, 0, s * 0.42, s * 0.3, s * 0.12, 'rgba(0,0,0,.18)')
    ctx.restore()
    rr(ctx, -s * 0.11, -s * 0.36, s * 0.22, s * 0.1, s * 0.02, lg(ctx, -s * 0.11, 0, s * 0.11, 0, [[0, '#fde68a'], [0.5, '#f59e0b'], [1, '#92400e']]))
    ctx.strokeStyle = 'rgba(146,64,14,.6)'; ctx.lineWidth = s * 0.012; for (const fx of [-0.06, 0, 0.06]) { ctx.beginPath(); ctx.moveTo(s * fx, -s * 0.35); ctx.lineTo(s * fx, -s * 0.27); ctx.stroke() }
    // elegant gold snowflake motif, no face
    ctx.save(); ctx.translate(0, s * 0.14); ctx.strokeStyle = 'rgba(255,247,204,.95)'; ctx.lineCap = 'round'
    for (let i = 0; i < 6; i++) { ctx.save(); ctx.rotate((i * Math.PI) / 3); ctx.lineWidth = s * 0.022; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -s * 0.15); ctx.moveTo(0, -s * 0.09); ctx.lineTo(-s * 0.05, -s * 0.14); ctx.moveTo(0, -s * 0.09); ctx.lineTo(s * 0.05, -s * 0.14); ctx.stroke(); ctx.restore() }
    circ(ctx, 0, 0, s * 0.028, '#fff7cc'); ctx.restore()
    shine(ctx, -s * 0.17, -s * 0.1, s * 0.11, s * 0.05, 0.9)
  } else if (shape === 'bell') {
    softShadow(ctx, 0, s * 0.47, s * 0.3, s * 0.045)
    const base = color || '#f59e0b'
    ctx.fillStyle = lg(ctx, -s * 0.4, 0, s * 0.4, 0, [[0, '#fde68a'], [0.35, base], [0.75, '#d97706'], [1, '#92400e']])
    ctx.beginPath(); ctx.moveTo(0, -s * 0.4)
    ctx.bezierCurveTo(s * 0.3, -s * 0.38, s * 0.34, -s * 0.08, s * 0.36, s * 0.16)
    ctx.quadraticCurveTo(s * 0.48, s * 0.3, s * 0.44, s * 0.37); ctx.lineTo(-s * 0.44, s * 0.37)
    ctx.quadraticCurveTo(-s * 0.48, s * 0.3, -s * 0.36, s * 0.16)
    ctx.bezierCurveTo(-s * 0.34, -s * 0.08, -s * 0.3, -s * 0.38, 0, -s * 0.4); ctx.fill()
    ctx.strokeStyle = 'rgba(146,64,14,.45)'; ctx.lineWidth = s * 0.016
    for (const yy of [0.18, 0.27]) { ctx.beginPath(); ctx.moveTo(-s * 0.4, s * yy); ctx.quadraticCurveTo(0, s * (yy + 0.05), s * 0.4, s * yy); ctx.stroke() }
    circ(ctx, 0, -s * 0.43, s * 0.07, rg(ctx, 0, -s * 0.43, s * 0.07, [[0, '#fff7cc'], [1, '#b45309']]))
    circ(ctx, 0, s * 0.43, s * 0.095, rg(ctx, 0, s * 0.43, s * 0.095, [[0, '#fde68a'], [1, '#92400e']]))
    // holly bow on top
    for (const d of [-1, 1]) ell(ctx, d * s * 0.13, -s * 0.34, s * 0.14, s * 0.06, lg(ctx, 0, -s * 0.4, 0, -s * 0.28, [[0, '#4ade80'], [1, '#166534']]), d * -0.5)
    circ(ctx, 0, -s * 0.33, s * 0.045, '#dc2626'); circ(ctx, -s * 0.015, -s * 0.345, s * 0.014, '#fff')
    // engraved star motif, no face
    sparkle(ctx, 0, s * 0.02, s * 0.11, 'rgba(255,247,204,.95)'); circ(ctx, 0, s * 0.02, s * 0.025, '#fffbeb')
    shine(ctx, -s * 0.2, -s * 0.18, s * 0.07, s * 0.16, 0.65)
  } else if (shape === 'candle') {
    softShadow(ctx, 0, s * 0.47, s * 0.3, s * 0.045)
    const glow = rg(ctx, 0, -s * 0.26, s * 0.34, [[0, 'rgba(253,224,71,.75)'], [1, 'rgba(253,224,71,0)']]); circ(ctx, 0, -s * 0.26, s * 0.34, glow)
    ell(ctx, 0, s * 0.42, s * 0.34, s * 0.07, lg(ctx, -s * 0.34, 0, s * 0.34, 0, [[0, '#fde68a'], [0.5, '#d97706'], [1, '#92400e']]))
    rr(ctx, -s * 0.19, -s * 0.04, s * 0.38, s * 0.46, s * 0.05, lg(ctx, -s * 0.19, 0, s * 0.19, 0, [[0, '#ffffff'], [0.45, '#fef3c7'], [1, '#fcd34d']]))
    // wax drips
    ctx.fillStyle = '#fffbeb'; ctx.beginPath(); ctx.moveTo(-s * 0.19, -s * 0.02)
    for (const [fx, len] of [[-0.12, 0.1], [-0.02, 0.16], [0.08, 0.08], [0.16, 0.13]] as [number, number][]) { ctx.quadraticCurveTo(s * fx, s * len, s * (fx + 0.05), -s * 0.02) }
    ctx.lineTo(s * 0.19, -s * 0.06); ctx.lineTo(-s * 0.19, -s * 0.06); ctx.closePath(); ctx.fill()
    ctx.fillStyle = 'rgba(220,38,38,.9)'; ctx.fillRect(-s * 0.19, s * 0.24, s * 0.38, s * 0.055)
    for (let i = -2; i <= 2; i++) circ(ctx, i * s * 0.08, s * 0.267, s * 0.016, '#fde68a')
    ctx.strokeStyle = '#451a03'; ctx.lineWidth = s * 0.018; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(0, -s * 0.05); ctx.quadraticCurveTo(s * 0.015, -s * 0.11, 0, -s * 0.15); ctx.stroke()
    const flame = (fw: number, fh: number, fill: string | CanvasGradient) => {
      ctx.fillStyle = fill; ctx.beginPath(); ctx.moveTo(0, -s * 0.08 - fh)
      ctx.bezierCurveTo(fw, -s * 0.08 - fh * 0.55, fw * 0.85, -s * 0.08 - fh * 0.12, 0, -s * 0.08)
      ctx.bezierCurveTo(-fw * 0.85, -s * 0.08 - fh * 0.12, -fw, -s * 0.08 - fh * 0.55, 0, -s * 0.08 - fh); ctx.fill()
    }
    flame(s * 0.11, s * 0.38, lg(ctx, 0, -s * 0.46, 0, -s * 0.08, [[0, '#fde68a'], [0.55, '#f59e0b'], [1, '#ea580c']]))
    flame(s * 0.055, s * 0.24, lg(ctx, 0, -s * 0.32, 0, -s * 0.08, [[0, '#fffbeb'], [1, '#fcd34d']]))
    // delicate gold holly motif on wax, no face
    for (const d of [-1, 1]) ell(ctx, d * s * 0.055, s * 0.13, s * 0.07, s * 0.028, 'rgba(22,101,52,.85)', d * -0.5)
    circ(ctx, 0, s * 0.15, s * 0.028, '#dc2626'); circ(ctx, -s * 0.01, s * 0.14, s * 0.009, '#fff')
    for (const d of [-1, 1]) ell(ctx, d * s * 0.27, s * 0.36, s * 0.13, s * 0.05, lg(ctx, 0, s * 0.3, 0, s * 0.42, [[0, '#4ade80'], [1, '#14532d']]), d * 0.45)
    circ(ctx, -s * 0.24, s * 0.4, s * 0.04, '#dc2626'); circ(ctx, s * 0.25, s * 0.41, s * 0.035, '#ef4444')
  } else if (shape === 'holly') {
    softShadow(ctx, 0, s * 0.44, s * 0.3, s * 0.045)
    const leaf = (rot: number, len: number) => {
      ctx.save(); ctx.rotate(rot); ctx.translate(0, -s * 0.05)
      ctx.fillStyle = lg(ctx, 0, -len, 0, 0, [[0, '#4ade80'], [0.55, '#16a34a'], [1, '#14532d']])
      ctx.beginPath(); ctx.moveTo(0, -len)
      for (let i = 1; i <= 4; i++) { const y = -len + (len * i) / 4; ctx.lineTo(s * (i % 2 ? 0.17 : 0.1), y - len * 0.08); ctx.lineTo(s * 0.07, y) }
      ctx.lineTo(0, s * 0.06)
      for (let i = 4; i >= 1; i--) { const y = -len + (len * i) / 4; ctx.lineTo(-s * 0.07, y); ctx.lineTo(-s * (i % 2 ? 0.17 : 0.1), y - len * 0.08) }
      ctx.closePath(); ctx.fill()
      ctx.strokeStyle = 'rgba(220,252,231,.8)'; ctx.lineWidth = s * 0.014; ctx.beginPath(); ctx.moveTo(0, -len + s * 0.03); ctx.lineTo(0, 0); ctx.stroke()
      ctx.restore()
    }
    leaf(-0.8, s * 0.5); leaf(0.8, s * 0.5); leaf(0, s * 0.56)
    for (const [x, y, r] of [[-0.13, 0.1, 0.125], [0.13, 0.1, 0.125], [0, 0.24, 0.14]] as [number, number, number][]) {
      circ(ctx, x * s, y * s, r * s, rg(ctx, x * s, y * s, r * s, [[0, '#fecaca'], [0.35, '#ef4444'], [1, '#7f1d1d']]))
      shine(ctx, x * s - r * s * 0.35, y * s - r * s * 0.4, r * s * 0.32, r * s * 0.18, 0.95)
    }
    sparkle(ctx, -s * 0.4, -s * 0.3, s * 0.05, '#bbf7d0'); sparkle(ctx, s * 0.42, -s * 0.12, s * 0.04)
  } else if (shape === 'snowflake') {
    const base = color && color !== '#f59e0b' ? color : '#7dd3fc'
    ctx.save(); ctx.shadowColor = 'rgba(56,189,248,.6)'; ctx.shadowBlur = s * 0.06
    ctx.strokeStyle = lg(ctx, 0, -s * 0.5, 0, s * 0.5, [[0, '#ffffff'], [0.5, base], [1, '#0284c7']]); ctx.lineCap = 'round'
    for (let i = 0; i < 6; i++) {
      ctx.save(); ctx.rotate((i * Math.PI) / 3); ctx.lineWidth = s * 0.05
      ctx.beginPath(); ctx.moveTo(0, -s * 0.08); ctx.lineTo(0, -s * 0.47); ctx.stroke()
      for (const [yy, len] of [[0.24, 0.15], [0.36, 0.11]] as [number, number][]) {
        ctx.lineWidth = s * 0.038; ctx.beginPath()
        ctx.moveTo(0, -s * yy); ctx.lineTo(-s * len, -s * (yy + len * 0.85))
        ctx.moveTo(0, -s * yy); ctx.lineTo(s * len, -s * (yy + len * 0.85)); ctx.stroke()
      }
      circ(ctx, 0, -s * 0.48, s * 0.035, '#e0f2fe'); ctx.restore()
    }
    ctx.restore()
    // crystal hexagon centre, no face
    ctx.save(); ctx.fillStyle = rg(ctx, 0, 0, s * 0.13, [[0, '#ffffff'], [0.7, '#e0f2fe'], [1, '#7dd3fc']])
    ctx.strokeStyle = 'rgba(2,132,199,.55)'; ctx.lineWidth = s * 0.016; ctx.beginPath()
    for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3 - Math.PI / 2, x = Math.cos(a) * s * 0.12, y = Math.sin(a) * s * 0.12; if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y) }
    ctx.closePath(); ctx.fill(); ctx.stroke(); circ(ctx, 0, 0, s * 0.035, '#ffffff'); ctx.restore()
    sparkle(ctx, -s * 0.42, s * 0.34, s * 0.05, '#e0f2fe'); sparkle(ctx, s * 0.44, -s * 0.36, s * 0.045, '#ffffff')
  } else if (shape === 'reindeer') {
    softShadow(ctx, 0, s * 0.48, s * 0.3, s * 0.045)
    // antlers: branched, tapered, behind head
    for (const d of [-1, 1]) {
      ctx.strokeStyle = lg(ctx, 0, -s * 0.5, 0, -s * 0.2, [[0, '#d6a05a'], [1, '#92400e']]); ctx.lineCap = 'round'
      ctx.lineWidth = s * 0.045; ctx.beginPath(); ctx.moveTo(d * s * 0.13, -s * 0.27); ctx.quadraticCurveTo(d * s * 0.3, -s * 0.4, d * s * 0.38, -s * 0.5); ctx.stroke()
      ctx.lineWidth = s * 0.034
      const branches: [number, number, number, number][] = [[0.22, 0.36, 0.2, 0.5], [0.3, 0.43, 0.38, 0.52], [0.17, 0.31, 0.07, 0.42]]
      for (const [x1, y1, x2, y2] of branches) { ctx.beginPath(); ctx.moveTo(d * s * x1, -s * y1); ctx.quadraticCurveTo(d * s * ((x1 + x2) / 2), -s * ((y1 + y2) / 2 + 0.02), d * s * x2, -s * y2); ctx.stroke() }
      // ear
      ell(ctx, d * s * 0.34, -s * 0.16, s * 0.14, s * 0.075, lg(ctx, d * s * 0.2, 0, d * s * 0.48, 0, [[0, '#d97706'], [1, '#92400e']]), d * 0.55)
      ell(ctx, d * s * 0.35, -s * 0.16, s * 0.085, s * 0.04, '#fbcfe8', d * 0.55)
    }
    // head: big cute rounded
    ell(ctx, 0, s * 0.03, s * 0.335, s * 0.37, lg(ctx, -s * 0.33, -s * 0.34, s * 0.33, s * 0.4, [[0, '#f0b269'], [0.5, '#c97b3d'], [1, '#8a4b1f']]))
    // forehead tuft
    ctx.fillStyle = '#8a4b1f'; ctx.beginPath(); ctx.moveTo(-s * 0.12, -s * 0.3); ctx.quadraticCurveTo(-s * 0.05, -s * 0.42, 0, -s * 0.32); ctx.quadraticCurveTo(s * 0.05, -s * 0.44, s * 0.12, -s * 0.3); ctx.quadraticCurveTo(0, -s * 0.24, -s * 0.12, -s * 0.3); ctx.fill()
    // muzzle
    ell(ctx, 0, s * 0.22, s * 0.21, s * 0.165, lg(ctx, 0, s * 0.05, 0, s * 0.39, [[0, '#fff7e6'], [1, '#f3d9b0']]))
    // gentle eyes, no lashes; subtle blush
    cuteEye(ctx, -s * 0.14, -s * 0.06, s * 0.048); cuteEye(ctx, s * 0.14, -s * 0.06, s * 0.048)
    ell(ctx, -s * 0.24, s * 0.09, s * 0.055, s * 0.03, 'rgba(244,114,182,.30)'); ell(ctx, s * 0.24, s * 0.09, s * 0.055, s * 0.03, 'rgba(244,114,182,.30)')
    // glowing red nose
    circ(ctx, 0, s * 0.15, s * 0.13, rg(ctx, 0, s * 0.15, s * 0.13, [[0, 'rgba(248,113,113,.55)'], [1, 'rgba(248,113,113,0)']]))
    ell(ctx, 0, s * 0.15, s * 0.085, s * 0.07, rg(ctx, 0, s * 0.15, s * 0.085, [[0, '#fecaca'], [0.35, '#ef4444'], [1, '#991b1b']]))
    shine(ctx, -s * 0.03, s * 0.12, s * 0.032, s * 0.018, 0.95)
    smile(ctx, 0, s * 0.24, s * 0.07, '#7c2d12')
    // collar with bells
    ctx.save(); ctx.beginPath(); ctx.ellipse(0, s * 0.4, s * 0.24, s * 0.075, 0, 0, Math.PI); ctx.clip()
    rr(ctx, -s * 0.26, s * 0.33, s * 0.52, s * 0.14, s * 0.05, lg(ctx, 0, s * 0.33, 0, s * 0.47, [[0, '#ef4444'], [1, '#991b1b']]))
    ctx.restore()
    for (const fx of [-0.15, 0, 0.15]) { circ(ctx, s * fx, s * 0.44, s * 0.042, rg(ctx, s * fx, s * 0.44, s * 0.042, [[0, '#fff7cc'], [1, '#d97706']])); circ(ctx, s * fx - s * 0.013, s * 0.427, s * 0.011, '#fff') }
    sparkle(ctx, -s * 0.44, -s * 0.42, s * 0.05); sparkle(ctx, s * 0.46, s * 0.28, s * 0.04, '#fde68a')
  }
  ctx.restore()
}

// ---- Background music: original festive loops synthesized with WebAudio (no audio files, no copyrighted melodies) ----
type MusicTrack = { id: string; name: string; desc: string; tempo: number; wave: OscillatorType; notes: number[]; bass: number[]; sparkle?: boolean }
// Original compositions in C major pentatonic-ish scale (MIDI notes), 16 steps each
const MUSIC_TRACKS: MusicTrack[] = [
  { id: 'none', name: 'No music', desc: 'Silent live card', tempo: 112, wave: 'sine', notes: [], bass: [] },
  { id: 'bells', name: 'Jingle Bells (original)', desc: 'Bright sleigh bells', tempo: 132, wave: 'triangle', sparkle: true,
    notes: [72, 76, 79, 76, 74, 72, 74, 76, 72, 76, 79, 81, 79, 76, 74, 72], bass: [48, 55, 53, 55, 48, 55, 53, 55] },
  { id: 'musicbox', name: 'Music Box', desc: 'Gentle music-box lullaby', tempo: 92, wave: 'sine', sparkle: true,
    notes: [76, 79, 84, 79, 81, 79, 76, 74, 72, 76, 79, 76, 74, 71, 72, 0], bass: [48, 52, 53, 55, 48, 52, 55, 48] },
  { id: 'piano', name: 'Cozy Piano', desc: 'Warm piano chords', tempo: 100, wave: 'triangle',
    notes: [72, 0, 76, 0, 79, 0, 76, 0, 74, 0, 77, 0, 76, 0, 74, 0], bass: [45, 52, 50, 55, 48, 55, 53, 55] },
  { id: 'choir', name: 'Choir Pad', desc: 'Soft choir-like pads', tempo: 76, wave: 'sine',
    notes: [72, 76, 79, 84, 81, 79, 76, 79, 74, 77, 81, 79, 76, 74, 72, 0], bass: [48, 53, 50, 55, 48, 53, 55, 48] },
  { id: 'snowfall', name: 'Snowfall Waltz', desc: 'Dreamy waltz sparkle', tempo: 108, wave: 'sine', sparkle: true,
    notes: [79, 76, 72, 76, 81, 79, 76, 74, 79, 76, 72, 74, 76, 74, 72, 0], bass: [48, 55, 53, 55, 50, 57, 55, 48] },
]
const midiHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12)

// Schedules one loop of a track into `dest`. Returns stop function. Used for preview and video export.
function scheduleMusic(ctx: BaseAudioContext, dest: AudioNode, track: MusicTrack, volume: number, durationSec: number, when = 0) {
  const master = ctx.createGain(); master.gain.value = Math.max(0, Math.min(1, volume)) * 0.5
  const comp = ctx.createDynamicsCompressor()
  master.connect(comp); comp.connect(dest)
  const start = ctx.currentTime + when
  const step = 60 / track.tempo / 2 // eighth notes
  const totalSteps = Math.ceil(durationSec / step)
  const oscs: OscillatorNode[] = []
  const note = (midi: number, t: number, dur: number, type: OscillatorType, gainPeak: number, detune = 0) => {
    if (!midi) return
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = midiHz(midi); o.detune.value = detune
    const g = ctx.createGain(); const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = track.id === 'choir' ? 1400 : 5200
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gainPeak, t + Math.min(0.03, dur * 0.2))
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(f); f.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05); oscs.push(o)
  }
  for (let i = 0; i < totalSteps; i++) {
    const t = start + i * step
    const fade = Math.min(1, (durationSec - i * step) / 0.6, (i * step) / 0.25 + 0.2)
    if (fade <= 0) break
    const melody = track.notes[i % track.notes.length]
    const long = track.id === 'choir' || track.id === 'piano'
    note(melody, t, step * (long ? 3.4 : 1.9), track.wave, 0.5 * fade)
    if (track.id === 'choir' && melody) { note(melody + 4, t, step * 3.4, 'sine', 0.16 * fade, 4); note(melody + 7, t, step * 3.4, 'sine', 0.12 * fade, -4) }
    if (track.sparkle && melody && i % 2 === 0) note(melody + 12, t + step * 0.5, step * 1.2, 'sine', 0.14 * fade)
    if (i % 2 === 0) note(track.bass[(i / 2) % track.bass.length], t, step * 3.6, 'sine', 0.42 * fade)
    // soft sleigh-bell tick on bells track
    if (track.id === 'bells') {
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 6200 + (i % 3) * 700
      const g = ctx.createGain(); const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 5000
      g.gain.setValueAtTime(0.05 * fade, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07)
      o.connect(hp); hp.connect(g); g.connect(master); o.start(t); o.stop(t + 0.09); oscs.push(o)
    }
  }
  return () => { try { master.gain.setTargetAtTime(0, ctx.currentTime, 0.05) } catch { /* noop */ } for (const o of oscs) { try { o.stop(ctx.currentTime + 0.25) } catch { /* noop */ } } }
}

function drawDecor(ctx: CanvasRenderingContext2D, t: Template, W: number, H: number, time: number) {
  const u = Math.min(W, H)
  const rnd = seeded(7)
  // falling / static snow
  ctx.save()
  for (let i = 0; i < 90; i++) {
    const x0 = rnd() * W, y0 = rnd() * H, r = u * (0.003 + rnd() * 0.008), speed = 0.02 + rnd() * 0.05
    const y = time > 0 ? (y0 + time * speed * H) % H : y0
    const x = x0 + (time > 0 ? Math.sin(time * 1.4 + i) * u * 0.008 : 0)
    ctx.fillStyle = `rgba(255,255,255,${0.35 + rnd() * 0.55})`
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill()
  }
  ctx.restore()
  const d = t.decor
  if (d === 'tree') { tree(ctx, W * 0.5, H * 0.985, u * 0.34, '#14532d', t.accent); gift(ctx, W * 0.5 - u * 0.2, H * 0.93, u * 0.09, '#b91c1c', '#fbbf24'); gift(ctx, W * 0.5 + u * 0.12, H * 0.945, u * 0.075, '#166534', '#fde68a') }
  else if (d === 'trees') { tree(ctx, W * 0.14, H * 0.99, u * 0.4, '#052e16', t.accent); tree(ctx, W * 0.87, H * 0.99, u * 0.32, '#064e3b', t.accent); tree(ctx, W * 0.5, H * 1.0, u * 0.22, '#14532d', t.accent) }
  else if (d === 'minimal') { tree(ctx, W * 0.5, H * 0.97, u * 0.2, t.accent === '#fde68a' ? '#0f766e' : '#166534', '#dc2626'); star(ctx, W * 0.5, H * 0.1, u * 0.03, '#f59e0b') }
  else if (d === 'stars' || d === 'nativity') {
    const r2 = seeded(99)
    for (let i = 0; i < 70; i++) { const tw = time > 0 ? 0.5 + 0.5 * Math.sin(time * 3 + i * 1.7) : 0.8; ctx.fillStyle = `rgba(253,230,138,${0.35 + tw * 0.6})`; ctx.beginPath(); ctx.arc(r2() * W, r2() * H * 0.75, u * (0.002 + r2() * 0.005), 0, Math.PI * 2); ctx.fill() }
    star(ctx, W * 0.5, H * 0.13, u * (d === 'nativity' ? 0.075 : 0.045), '#fde68a')
    ctx.strokeStyle = 'rgba(253,230,138,.65)'; ctx.lineWidth = u * 0.006
    ctx.beginPath(); ctx.moveTo(W * 0.5, H * 0.13 + u * 0.05); ctx.lineTo(W * 0.5, H * (d === 'nativity' ? 0.62 : 0.3)); ctx.stroke()
    if (d === 'nativity') {
      ctx.fillStyle = '#020617'; ctx.beginPath(); ctx.moveTo(0, H); ctx.quadraticCurveTo(W * 0.3, H * 0.78, W * 0.55, H * 0.88); ctx.quadraticCurveTo(W * 0.8, H * 0.96, W, H * 0.9); ctx.lineTo(W, H); ctx.closePath(); ctx.fill()
      ctx.strokeStyle = '#fbbf24'; ctx.lineWidth = u * 0.008
      ctx.beginPath(); ctx.moveTo(W * 0.38, H * 0.92); ctx.lineTo(W * 0.5, H * 0.8); ctx.lineTo(W * 0.62, H * 0.92); ctx.stroke()
    }
  }
  else if (d === 'snowman') { snowman(ctx, W * 0.82, H * 0.98, u * 0.34); tree(ctx, W * 0.15, H * 0.98, u * 0.3, '#166534', '#f59e0b') }
  else if (d === 'frame') { const r2 = seeded(5); for (let i = 0; i < 26; i++) star(ctx, r2() * W, r2() * H, u * 0.012, 'rgba(251,191,36,.8)') }
  else if (d === 'gifts') { gift(ctx, W * 0.08, H * 0.86, u * 0.13, '#dc2626', '#fbbf24'); gift(ctx, W * 0.8, H * 0.88, u * 0.11, '#16a34a', '#ffffff'); snowman(ctx, W * 0.5, H * 0.99, u * 0.24) }
  else if (d === 'wreath') {
    const cx = W * 0.5, cy = H * 0.16, R = u * 0.13
    for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2; ctx.save(); ctx.translate(cx + Math.cos(a) * R, cy + Math.sin(a) * R); ctx.rotate(a + 0.6); ctx.fillStyle = i % 2 ? '#166534' : '#15803d'; ctx.beginPath(); ctx.ellipse(0, 0, u * 0.035, u * 0.016, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore() }
    const r2 = seeded(3); ctx.fillStyle = '#dc2626'
    for (let i = 0; i < 12; i++) { const a = r2() * Math.PI * 2; ctx.beginPath(); ctx.arc(cx + Math.cos(a) * R, cy + Math.sin(a) * R, u * 0.011, 0, Math.PI * 2); ctx.fill() }
  }
  else if (d === 'baubles') {
    const spots: [number, number, number, string][] = [[0.14, 0.16, 0.055, '#dc2626'], [0.86, 0.13, 0.065, '#f59e0b'], [0.72, 0.3, 0.04, '#ec4899'], [0.26, 0.32, 0.038, '#38bdf8'], [0.5, 0.08, 0.045, '#a78bfa']]
    for (const [fx, fy, fr, col] of spots) {
      ctx.strokeStyle = 'rgba(251,191,36,.8)'; ctx.lineWidth = u * 0.004
      ctx.beginPath(); ctx.moveTo(W * fx, 0); ctx.lineTo(W * fx, H * fy - u * fr); ctx.stroke()
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(W * fx, H * fy, u * fr, 0, Math.PI * 2); ctx.fill()
      ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.beginPath(); ctx.arc(W * fx - u * fr * 0.35, H * fy - u * fr * 0.35, u * fr * 0.28, 0, Math.PI * 2); ctx.fill()
    }
  }
  else if (d === 'hills') {
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.beginPath(); ctx.moveTo(0, H); ctx.quadraticCurveTo(W * 0.3, H * 0.8, W * 0.6, H * 0.9); ctx.quadraticCurveTo(W * 0.85, H * 0.97, W, H * 0.92); ctx.lineTo(W, H); ctx.closePath(); ctx.fill()
    tree(ctx, W * 0.16, H * 0.96, u * 0.26, '#166534', '#f59e0b'); snowman(ctx, W * 0.84, H * 0.97, u * 0.26)
  }
  else if (d === 'confetti') {
    const r2 = seeded(11); const cols = ['#f59e0b', '#fbbf24', '#ffffff', '#38bdf8', '#f472b6']
    for (let i = 0; i < 110; i++) { ctx.save(); ctx.translate(r2() * W, r2() * H); ctx.rotate(r2() * Math.PI); ctx.fillStyle = cols[i % cols.length]; ctx.globalAlpha = 0.5 + r2() * 0.5; ctx.fillRect(-u * 0.008, -u * 0.003, u * 0.016, u * 0.006); ctx.restore() }
    ctx.globalAlpha = 1
  }
  else if (d === 'candy') {
    for (const fx of [0.1, 0.9]) {
      ctx.save(); ctx.translate(W * fx, H * 0.9); ctx.rotate(fx < 0.5 ? -0.25 : 0.25)
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = u * 0.045; ctx.lineCap = 'round'
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -u * 0.22); ctx.arc(u * 0.05, -u * 0.22, u * 0.05, Math.PI, 0); ctx.stroke()
      ctx.strokeStyle = '#e11d48'; ctx.lineWidth = u * 0.045; ctx.setLineDash([u * 0.035, u * 0.045])
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -u * 0.22); ctx.arc(u * 0.05, -u * 0.22, u * 0.05, Math.PI, 0); ctx.stroke()
      ctx.restore()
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

function drawCard(ctx: CanvasRenderingContext2D, W: number, H: number, s: CardState, fonts: CardFonts, images: Map<string, HTMLImageElement>, time = 0) {
  const t = TEMPLATES.find(x => x.id === s.templateId) || TEMPLATES[0]
  const u = Math.min(W, H)
  const grad = ctx.createLinearGradient(0, 0, W * 0.3, H)
  grad.addColorStop(0, s.useCustomBg ? s.bgFrom : t.bg[0])
  grad.addColorStop(1, s.useCustomBg ? s.bgTo : t.bg[1])
  ctx.fillStyle = grad; ctx.fillRect(0, 0, W, H)
  drawDecor(ctx, t, W, H, time)

  // layers under text? photos/stickers/text in order
  for (const layer of s.layers) drawLayer(ctx, W, H, layer, fonts, images)

  const fade = time > 0 ? Math.min(1, time / 1.2) : 1
  ctx.save(); ctx.globalAlpha = fade
  const family = fonts[s.fontId] || 'Georgia, serif'
  const bodyFamily = fonts.body || 'Georgia, serif'
  const alignX = s.align === 'left' ? W * 0.1 : s.align === 'right' ? W * 0.9 : W * 0.5
  ctx.textAlign = s.align; ctx.textBaseline = 'middle'
  if (s.shadow) { ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = u * 0.012; ctx.shadowOffsetY = u * 0.004 }
  const style = `${s.italic ? 'italic ' : ''}${s.bold ? '700 ' : ''}`
  const drawText = (text: string, y: number, size: number, color: string, fam: string, weight = '') => {
    ctx.font = `${style}${weight}${size}px ${fam}`
    ctx.fillStyle = color
    if (s.outline) { ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = size * 0.06; ctx.strokeText(text, alignX, y) }
    ctx.fillText(text, alignX, y)
  }
  const hasPhoto = s.layers.some(l => l.kind === 'photo')
  const topY = hasPhoto ? H * 0.56 : H * 0.3
  if (s.recipient.trim()) drawText(s.recipient, topY - u * 0.16, u * 0.038, s.textColor, bodyFamily)
  // headline auto-fit
  let hSize = u * 0.115 * s.headlineScale
  ctx.font = `${style}${hSize}px ${family}`
  while (ctx.measureText(s.headline).width > W * 0.86 && hSize > u * 0.04) { hSize *= 0.94; ctx.font = `${style}${hSize}px ${family}` }
  drawText(s.headline, topY, hSize, s.headlineColor, family)
  // divider
  ctx.shadowBlur = 0
  ctx.strokeStyle = t.accent; ctx.lineWidth = Math.max(2, u * 0.004)
  const divY = topY + hSize * 0.75
  ctx.beginPath(); ctx.moveTo(W * 0.5 - u * 0.14, divY); ctx.lineTo(W * 0.5 - u * 0.03, divY); ctx.moveTo(W * 0.5 + u * 0.03, divY); ctx.lineTo(W * 0.5 + u * 0.14, divY); ctx.stroke()
  star(ctx, W * 0.5, divY, u * 0.016, t.accent)
  // message
  const mSize = u * 0.04 * s.messageScale
  ctx.font = `${s.italic ? 'italic ' : ''}${mSize}px ${bodyFamily}`
  const lines = wrapText(ctx, s.message, W * 0.8)
  lines.slice(0, 7).forEach((line, i) => drawText(line, divY + u * 0.07 + i * mSize * s.lineSpacing, mSize, s.textColor, bodyFamily))
  if (s.sender.trim()) drawText(s.sender, H * 0.9, u * 0.042, s.headlineColor, family)
  ctx.restore()

  // border frame
  if (s.border !== 'none') {
    ctx.save()
    const inset = u * 0.035
    if (s.border === 'gold') { ctx.strokeStyle = '#d4af37'; ctx.lineWidth = u * 0.006; ctx.strokeRect(inset, inset, W - inset * 2, H - inset * 2); ctx.lineWidth = u * 0.002; ctx.strokeRect(inset * 1.5, inset * 1.5, W - inset * 3, H - inset * 3) }
    else if (s.border === 'thin') { ctx.strokeStyle = t.accent; ctx.lineWidth = u * 0.003; ctx.strokeRect(inset, inset, W - inset * 2, H - inset * 2) }
    else if (s.border === 'dots') { ctx.fillStyle = t.accent; const step = u * 0.045; for (let x = inset; x <= W - inset; x += step) { ctx.beginPath(); ctx.arc(x, inset, u * 0.007, 0, Math.PI * 2); ctx.arc(x, H - inset, u * 0.007, 0, Math.PI * 2); ctx.fill() } for (let y = inset; y <= H - inset; y += step) { ctx.beginPath(); ctx.arc(inset, y, u * 0.007, 0, Math.PI * 2); ctx.arc(W - inset, y, u * 0.007, 0, Math.PI * 2); ctx.fill() } }
    ctx.restore()
  }
  // watermark (user's own, optional)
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
    else if (['tree','star','gift','snowman','bauble','bell','candle','holly','snowflake','reindeer'].includes(layer.shape)) drawSticker(ctx, layer.shape, w, h, layer.color || '#f59e0b')
  } else if (layer.kind === 'text') {
    ctx.fillStyle = layer.color || '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.font = `${h * 0.6}px ${fonts.script || 'Georgia, serif'}`
    ctx.fillText(layer.text || 'Text', w / 2, h / 2, w)
  }
  ctx.restore()
}

const inputCls = 'w-full rounded-lg border border-[#d8e2de] bg-white px-3 py-2 text-sm text-[#172b3c]'
const labelCls = 'mb-1 block text-xs font-semibold uppercase tracking-wide text-[#647482]'
const btnCls = 'rounded-lg border border-[#d8e2de] bg-white px-3 py-2 text-sm font-medium text-[#172b3c] hover:bg-[#f4f7f6] disabled:opacity-50'
const primaryCls = 'rounded-lg bg-[#b91c1c] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#991b1b] disabled:opacity-50'

export function ChristmasCardMaker({ fonts }: { fonts: CardFonts }) {
  const [state, setState] = useState<CardState>(DEFAULT_STATE)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [preview, setPreview] = useState(false)
  const [animate, setAnimate] = useState(false)
  const [musicPlaying, setMusicPlaying] = useState(false)
  const musicRef = useRef<{ ctx: AudioContext; stop: () => void } | null>(null)
  const [tab, setTab] = useState('templates')
  const [stickerLib, setStickerLib] = useState<StickerDef[] | null>(null)
  const [stickerCat, setStickerCat] = useState('All')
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
  const template = TEMPLATES.find(t => t.id === state.templateId) || TEMPLATES[0]
  const selected = state.layers.find(l => l.id === selectedId) || null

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
      const raw = localStorage.getItem('digitalivez-christmas-card')
      if (raw) { const parsed = JSON.parse(raw); if (parsed && parsed.templateId) setState({ ...DEFAULT_STATE, ...parsed }) }
    } catch { /* ignore */ }
  }, [])
  useEffect(() => { try { setRecentStickers(JSON.parse(localStorage.getItem('digitalivez-christmas-recent-stickers') || '[]')) } catch { /* ignore */ } }, [])
  const needsStickers = tab === 'photo' || state.layers.some(l => l.kind === 'sticker')
  useEffect(() => {
    if (!needsStickers || stickerLib) return
    let live = true
    import('./christmas-stickers').then(m => { if (live) setStickerLib(m.STICKER_DEFS) }).catch(() => { if (live) setStatus('Stickers could not load. Check your connection and reopen the Stickers tab.') })
    return () => { live = false }
  }, [needsStickers, stickerLib])
  // autosave
  useEffect(() => {
    const id = setTimeout(() => { try { localStorage.setItem('digitalivez-christmas-card', JSON.stringify(state)) } catch { /* photo too large */ } }, 600)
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
    drawCard(ctx, W, H, state, fonts, imagesRef.current, time)
  }, [state, fonts])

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

  const applyTemplate = (t: Template) => patch({ templateId: t.id, headlineColor: t.headline, textColor: t.text, border: t.frame, fontId: t.font, useCustomBg: false, headline: t.id === 'new-year' ? 'Happy New Year' : state.headline === 'Happy New Year' ? 'Merry Christmas' : state.headline })
  const randomize = () => {
    const t = TEMPLATES[Math.floor(Math.random() * TEMPLATES.length)]
    const g = GREETINGS[Math.floor(Math.random() * GREETINGS.length)]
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
    setRecentStickers(prev => { const next = [def.id, ...prev.filter(x => x !== def.id)].slice(0, 8); try { localStorage.setItem('digitalivez-christmas-recent-stickers', JSON.stringify(next)) } catch { /* ignore */ } return next })
    setStatus(`${def.name} sticker added — drag it into place, corner handle resizes.`)
  }
  const ensureStickerImages = async () => {
    const stickerLayers = state.layers.filter(l => l.kind === 'sticker')
    if (!stickerLayers.length) return
    const lib = stickerLib || (await import('./christmas-stickers')).STICKER_DEFS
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
    const layer: Layer = { id, kind: 'text', text: 'Season\u2019s Greetings', x: 0.2, y: 0.68, w: 0.6, h: 0.08, rotation: 0, opacity: 1, color: '#fde68a' }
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

  const ensureFonts = async () => { try { await document.fonts.ready } catch { /* noop */ } }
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
      if (blob) { downloadBlob(blob, `christmas-card.${type === 'image/png' ? 'png' : 'jpg'}`); setStatus(`Downloaded ${size.w}×${size.h} ${type === 'image/png' ? 'PNG' : 'JPG'} — clean card, no handles or watermark from us.`) }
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
      downloadBlob(new Blob([out as BlobPart], { type: 'application/pdf' }), 'christmas-card.pdf')
      setStatus(size.print ? `Print PDF downloaded at ${size.print[0]}×${size.print[1]} inches.` : 'PDF downloaded. For exact print size choose the 5×7 or A6 size first.')
    } finally { setBusy(false) }
  }
  const printCard = async () => {
    const c = await exportCanvas()
    const url = c.toDataURL('image/png')
    const win = window.open('', '_blank')
    if (!win) { setStatus('Pop-up blocked. Download the PDF instead and print that.'); return }
    win.document.write(`<html><head><title>Christmas Card</title><style>@page{margin:0}body{margin:0;display:grid;place-items:center}img{max-width:100vw;max-height:100vh}</style></head><body><img src="${url}" onload="window.print()"/></body></html>`)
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
      const file = new File([blob], 'christmas-card.png', { type: 'image/png' })
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Merry Christmas', text: state.message })
        setStatus('Shared.')
      } else setStatus('Direct file sharing is not supported here. Download the PNG, or use a share link below.')
    } catch { /* user cancelled */ }
  }
  const stopMusicPreview = useCallback(() => {
    if (musicRef.current) { musicRef.current.stop(); void musicRef.current.ctx.close().catch(() => {}); musicRef.current = null }
    setMusicPlaying(false)
  }, [])
  useEffect(() => () => { if (musicRef.current) { musicRef.current.stop(); void musicRef.current.ctx.close().catch(() => {}) } }, [])
  const toggleMusicPreview = async () => {
    if (musicPlaying) { stopMusicPreview(); return }
    const track = MUSIC_TRACKS.find(t => t.id === state.musicId)
    if (!track || track.id === 'none') { setStatus('Choose a music track first, then press Play preview.'); return }
    try {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      const actx = new AC(); await actx.resume()
      const stop = scheduleMusic(actx, actx.destination, track, state.musicMuted ? 0 : state.musicVolume, 10)
      musicRef.current = { ctx: actx, stop }; setMusicPlaying(true); setAnimate(true)
      setStatus(`Playing “${track.name}” preview with live snow. This music is included in the Live MP4/WebM download.`)
      window.setTimeout(() => { if (musicRef.current?.ctx === actx) stopMusicPreview() }, 10200)
    } catch { setStatus('Music preview is not supported in this browser.') }
  }
  const downloadLive = async () => {
    setBusy(true); setStatus('Recording your live card (5 seconds)…')
    try {
      await ensureFonts()
      const scale = Math.min(1, 720 / Math.max(size.w, size.h))
      const W = Math.round(size.w * scale / 2) * 2, H = Math.round(size.h * scale / 2) * 2
      const c = document.createElement('canvas'); c.width = W; c.height = H
      const ctx = c.getContext('2d'); if (!ctx) return
      stopMusicPreview()
      const canvasStream = (c as HTMLCanvasElement & { captureStream: (fps: number) => MediaStream }).captureStream(30)
      const track = MUSIC_TRACKS.find(t => t.id === state.musicId)
      const wantMusic = !!track && track.id !== 'none' && !state.musicMuted && state.musicVolume > 0
      let actx: AudioContext | null = null; let stopMusic: (() => void) | null = null; let stream = canvasStream
      if (wantMusic && track) {
        try {
          const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
          actx = new AC(); await actx.resume()
          const dest = actx.createMediaStreamDestination()
          stopMusic = scheduleMusic(actx, dest, track, state.musicVolume, 5.2)
          stream = new MediaStream([...canvasStream.getVideoTracks(), ...dest.stream.getAudioTracks()])
        } catch { actx = null; stream = canvasStream }
      }
      const mime = ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find(m => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m))
      if (!mime) { if (stopMusic) stopMusic(); if (actx) void actx.close().catch(() => {}); setStatus('Live video export is not supported in this browser. Try the GIF export (silent).'); return }
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 4_000_000, audioBitsPerSecond: 128_000 })
      const chunks: Blob[] = []
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
      const done = new Promise<void>(res => { rec.onstop = () => res() })
      rec.start()
      const start = performance.now()
      await new Promise<void>(resolve => {
        const frame = (now: number) => {
          const t = (now - start) / 1000
          drawCard(ctx, W, H, state, fonts, imagesRef.current, t)
          if (t < 5) requestAnimationFrame(frame); else resolve()
        }
        requestAnimationFrame(frame)
      })
      rec.stop(); await done
      if (stopMusic) stopMusic(); if (actx) void actx.close().catch(() => {})
      const ext = mime.includes('mp4') ? 'mp4' : 'webm'
      downloadBlob(new Blob(chunks, { type: mime.split(';')[0] }), `christmas-card-live.${ext}`)
      const musicNote = wantMusic && track ? ` with “${track.name}” background music` : ' (silent — choose a music track to add sound)'
      setStatus(ext === 'mp4' ? `Live MP4 downloaded${musicNote} — share it on WhatsApp or social media.` : `Live WebM downloaded${musicNote} (your browser does not record MP4). It plays in browsers and most chat apps; use GIF for widest compatibility.`)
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
        drawCard(ctx, W, H, state, fonts, imagesRef.current, (i / 24) * 4 + 0.001)
        frames.push({ data: ctx.getImageData(0, 0, W, H).data, delayCs: 17 })
        if (i % 6 === 0) await new Promise(r => setTimeout(r, 0))
      }
      downloadBlob(encodeGif(W, H, frames), 'christmas-card.gif')
      setStatus('Animated GIF downloaded (GIFs are silent — use Live MP4/WebM for background music). Great for WhatsApp, email and social posts.')
    } finally { setBusy(false) }
  }

  const shareText = encodeURIComponent(`${state.headline}! ${state.message} — Made with the free Digitalivez Christmas Card Maker`)
  const shareUrl = encodeURIComponent('https://tools.digitalivez.com/design-tools/christmas-card-maker')
  const tabs = [['templates', 'Templates'], ['text', 'Text'], ['photo', 'Stickers & Photo'], ['style', 'Style'], ['layers', 'Layers'], ['share', 'Download & Share']]
  const selectedTrack = MUSIC_TRACKS.find(t => t.id === state.musicId)
  // Music picker rendered BEFORE download buttons (under preview + top of Download & Share)
  const musicPicker = (idSuffix: string) => (
    <div className="rounded-xl border border-[#fde68a] bg-[#fffbeb] p-3 text-left">
      <span className={labelCls}>🎵 Background music for live card — choose &amp; preview before downloading</span>
      <div className="flex flex-wrap items-center gap-2">
        <select id={`cc-music-${idSuffix}`} className={`${inputCls} min-w-[180px] flex-1`} value={state.musicId}
          onChange={e => { stopMusicPreview(); patch({ musicId: e.target.value }) }} aria-label="Background music track">
          {MUSIC_TRACKS.map(t => <option key={t.id} value={t.id}>{t.name} — {t.desc}</option>)}
        </select>
        <button type="button" className={musicPlaying ? primaryCls : btnCls} onClick={toggleMusicPreview}>{musicPlaying ? '■ Stop preview' : '▶ Play preview'}</button>
        <button type="button" className={state.musicMuted ? primaryCls : btnCls} onClick={() => { stopMusicPreview(); patch({ musicMuted: !state.musicMuted }) }}>{state.musicMuted ? 'Unmute' : 'Mute'}</button>
        <label className="flex min-w-[140px] flex-1 items-center gap-2 text-xs text-[#647482]">Volume
          <input type="range" min={0} max={1} step={0.05} className="flex-1" value={state.musicVolume} aria-label="Music volume"
            onChange={e => patch({ musicVolume: Number(e.target.value), musicMuted: false }, false)} />
        </label>
      </div>
      <p className="mt-1 text-xs text-[#647482]">{selectedTrack && selectedTrack.id !== 'none' && !state.musicMuted
        ? `“${selectedTrack.name}” will be included in your Live MP4/WebM download below.`
        : 'No music selected — live card will be silent. Pick a track and press Play preview to hear it first.'} Animated GIF is always silent.</p>
    </div>
  )

  return (
    <div className="mx-auto w-full max-w-6xl">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button type="button" className={preview ? primaryCls : btnCls} onClick={() => { setPreview(!preview); setSelectedId(null) }}>{preview ? 'Back to editing' : 'Full preview'}</button>
        <button type="button" className={animate ? primaryCls : btnCls} onClick={() => setAnimate(!animate)}>{animate ? 'Stop live preview' : 'Live preview (snow)'}</button>
        <button type="button" className={btnCls} onClick={randomize}>Surprise me</button>
        <button type="button" className={btnCls} onClick={undo}>Undo</button>
        <button type="button" className={btnCls} onClick={redo}>Redo</button>
        <button type="button" className={btnCls} onClick={() => { commit(DEFAULT_STATE); setSelectedId(null); setStatus('Started a fresh card.') }}>Reset</button>
        <span className="text-xs text-[#647482]">Free · No signup · No watermark from us · Draft auto-saves on this device</span>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="lg:sticky lg:top-24 lg:self-start">
          <div className={`rounded-2xl p-3 sm:p-5 ${preview ? 'bg-[#111827]' : 'bg-[repeating-conic-gradient(#eef2f1_0%_25%,#ffffff_0%_50%)] bg-[length:24px_24px]'}`}>
            <canvas ref={canvasRef} role="img" aria-label="Christmas card preview"
              className="mx-auto block max-h-[78vh] w-auto max-w-full touch-none rounded shadow-2xl"
              style={{ aspectRatio: `${size.w} / ${size.h}` }}
              onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} />
          </div>
          <p className="mt-2 text-center text-xs text-[#647482]">
            {preview ? 'Full preview — exactly what downloads and prints. No handles, no borders, no UI.' : 'Tap a photo or sticker to select it, drag to move, corner handle resizes, top handle rotates. Handles never appear in downloads.'}
          </p>
          {status && <p role="status" className="mt-2 rounded-lg bg-[#ecfdf5] px-3 py-2 text-sm text-[#065f46]">{status}</p>}
          <div className="mt-3">{musicPicker('main')}</div>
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
                className={`rounded-full px-3 py-1.5 text-xs font-semibold ${tab === id ? 'bg-[#14532d] text-white' : 'bg-[#f4f7f6] text-[#334155]'}`}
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
              </div>
              <div className="grid grid-cols-2 gap-2">
                {TEMPLATES.map(t => (
                  <button key={t.id} type="button" onClick={() => applyTemplate(t)}
                    className={`rounded-xl border-2 p-3 text-left ${state.templateId === t.id ? 'border-[#b91c1c]' : 'border-transparent'}`}
                    style={{ background: `linear-gradient(150deg, ${t.bg[0]}, ${t.bg[1]})` }}>
                    <span className="block text-sm font-bold" style={{ color: t.headline }}>{t.name}</span>
                    <span className="block text-xs" style={{ color: t.text }}>{t.group}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {tab === 'text' && (
            <div className="space-y-3">
              <div><label className={labelCls} htmlFor="cc-recipient">Recipient</label><input id="cc-recipient" className={inputCls} value={state.recipient} onChange={e => patch({ recipient: e.target.value }, false)} placeholder="Dear Family," /></div>
              <div><label className={labelCls} htmlFor="cc-headline">Headline</label><input id="cc-headline" className={inputCls} value={state.headline} onChange={e => patch({ headline: e.target.value }, false)} /></div>
              <div><label className={labelCls} htmlFor="cc-message">Message</label><textarea id="cc-message" rows={4} className={inputCls} value={state.message} onChange={e => patch({ message: e.target.value }, false)} /></div>
              <div><label className={labelCls} htmlFor="cc-sender">From</label><input id="cc-sender" className={inputCls} value={state.sender} onChange={e => patch({ sender: e.target.value }, false)} /></div>
              <div>
                <span className={labelCls}>Ready-made greetings — tap to use</span>
                <div className="max-h-64 space-y-1 overflow-auto pr-1">
                  {GREETINGS.map((g, i) => (
                    <button key={i} type="button" className="block w-full rounded-lg bg-[#f8fafc] px-3 py-2 text-left text-xs text-[#334155] hover:bg-[#fef3c7]" onClick={() => patch({ message: g.text })}>
                      <strong className="text-[#b91c1c]">{g.group}:</strong> {g.text}
                    </button>
                  ))}
                </div>
                <button type="button" className={`${btnCls} mt-2`} onClick={() => patch({ message: GREETINGS[Math.floor(Math.random() * GREETINGS.length)].text })}>Random greeting</button>
              </div>
            </div>
          )}

          {tab === 'photo' && (
            <div className="space-y-4">
              <div>
                <span className={labelCls}>Stickers — tap one to add it to your card</span>
                <input type="search" className={inputCls} placeholder="Search stickers (Santa, gift, tree…)" aria-label="Search stickers"
                  value={stickerQuery} onChange={e => setStickerQuery(e.target.value)} />
                <div className="mt-2 flex flex-wrap gap-1" role="tablist" aria-label="Sticker categories">
                  {STICKER_CATS.map(c => (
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
                          className="flex aspect-square min-h-[72px] items-center justify-center rounded-xl border border-[#e2e8f0] bg-[#f8fafc] p-1.5 transition hover:border-[#b91c1c] hover:bg-[#fff7ed] focus:outline-none focus:ring-2 focus:ring-[#b91c1c] active:scale-95"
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
              <div><label className={labelCls}>Headline font</label>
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
                  {PALETTE.map(c => <button key={c} type="button" aria-label={`Headline color ${c}`} className="h-8 w-8 rounded-full border border-[#d8e2de]" style={{ background: c }} onClick={() => patch({ headlineColor: c })} />)}
                  <input type="color" aria-label="Custom headline color" className="h-8 w-10" value={state.headlineColor} onChange={e => patch({ headlineColor: e.target.value }, false)} />
                </div>
              </div>
              <div>
                <span className={labelCls}>Message color</span>
                <div className="flex flex-wrap items-center gap-1">
                  {PALETTE.map(c => <button key={c} type="button" aria-label={`Message color ${c}`} className="h-8 w-8 rounded-full border border-[#d8e2de]" style={{ background: c }} onClick={() => patch({ textColor: c })} />)}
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
              {musicPicker('share')}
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
              <p className="rounded-lg bg-[#f8fafc] px-3 py-2 text-xs text-[#647482]">Everything is created in your browser. Photos are never uploaded. Live cards animate falling snow, twinkling stars and a gentle text fade for 5 seconds.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
