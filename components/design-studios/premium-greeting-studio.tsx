'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ComponentType, PointerEvent } from 'react'
import { PDFDocument } from 'pdf-lib'
import JSZip from 'jszip'
import {
  AlignCenter, AlignLeft, AlignRight, ArrowDownToLine, ArrowLeftRight, BadgeCheck,
  Bold, Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Maximize2, Minimize2, CircleHelp, Cloud, Copy, Download, Eye, FileImage,
  FileJson, FileText, FlipHorizontal, FolderOpen, Globe, ImagePlus, Italic, Expand, Minus,
  Layers3, LayoutTemplate, Link2, LoaderCircle, Mail, Move, MoveDiagonal, PanelBottom,
  PanelTop, Palette, Phone, Plus, Printer, QrCode, Redo2, RotateCcw, RotateCw,
  Save, Search, Settings2, Share2, ShieldCheck, SlidersHorizontal, Sparkles,
  Star, Trash2, Type, Undo2, Upload, WandSparkles, X
} from 'lucide-react'
import { encodeGif } from './gif-encoder'
import { WatermarkControls, WatermarkOverlay, clearedWatermark, hasWatermark, type WatermarkValue } from '@/components/watermark'
import { useMobileAppShell } from '@/components/mobile-app-shell'
import { useProgressAutoScroll } from '@/components/progress-auto-scroll'
import { SHAPE_DEFS, ShapeColorChips, ShapeGlyph, drawShapeCanvas, type ShapeKind } from './shape-elements'

export type StudioFonts = Record<string, string>
type Occasion = 'christmas' | 'ramzan' | 'eid' | 'new-year'
type FaceKey = 'front' | 'back' | 'flap' | 'insideLeft' | 'insideCenter' | 'insideRight'
type StudioMode = 'card' | 'trifold'
type LayerKind = 'photo' | 'sticker' | 'text' | 'shape'
type Layer = {
  id: string
  kind: LayerKind
  name: string
  x: number
  y: number
  w: number
  h: number
  rotation: number
  opacity: number
  color: string
  text?: string
  emoji?: string
  src?: string
  frame?: 'none' | 'rounded' | 'circle'
  /** Shape layers: kind of shape, outline colour ('none' = no outline)
      and outline weight in shape-box units (100 = element width).
      The fill colour is the layer `color` ('none' = transparent fill). */
  shape?: ShapeKind
  stroke?: string
  strokeWidth?: number
}
type Design = {
  template: string
  recipient: string
  headline: string
  message: string
  sender: string
  fontId: string
  headlineColor: string
  textColor: string
  backgroundA: string
  backgroundB: string
  accent: string
  align: 'left' | 'center' | 'right'
  bold: boolean
  italic: boolean
  headlineScale: number
  messageScale: number
  lineSpacing: number
  shadow: boolean
  outline: boolean
  border: 'none' | 'thin' | 'gold' | 'double' | 'dotted'
  watermark: string
  watermarkOn: boolean
  watermarkOpacity: number
  watermarkType: 'text' | 'image'
  watermarkImage: string
  watermarkX: number
  watermarkY: number
  watermarkRotation: number
  watermarkScale: number
  layers: Layer[]
}
type Brand = {
  enabled: boolean
  name: string
  tagline: string
  website: string
  email: string
  phone: string
  address: string
  cta: string
  logo: string
  qrEnabled: boolean
}
type PrintOptions = {
  paper: '5x7' | 'a6' | 'a5' | 'a4' | 'letter'
  bleed: number
  safeMargin: number
  cropMarks: boolean
  foldGuides: boolean
  duplex: 'flip-short' | 'flip-long'
  quality: '300' | '240' | '150'
  includeBack: boolean
}
type Project = {
  mode: StudioMode
  size: 'square' | 'portrait' | 'story' | 'landscape'
  activeFace: FaceKey
  faces: Record<FaceKey, Design>
  brand: Brand
  print: PrintOptions
}
type Sticker = { id: string; name: string; cat: string; ar?: number; src: string }

const FACE_META: Record<FaceKey, { label: string; sub: string }> = {
  front: { label: 'Outside Right', sub: 'Front cover when folded' },
  back: { label: 'Outside Center', sub: 'Back cover when folded' },
  flap: { label: 'Outside Left', sub: 'Fold-in flap when folded' },
  insideLeft: { label: 'Inside Left', sub: 'The opening message' },
  insideCenter: { label: 'Inside Center', sub: 'Your main story' },
  insideRight: { label: 'Inside Right', sub: 'Details and next steps' },
}
const PANEL_POSITION: Record<FaceKey, string> = {
  flap: 'Left', back: 'Center', front: 'Right',
  insideLeft: 'Left', insideCenter: 'Center', insideRight: 'Right',
}
const TRI_OUTSIDE: FaceKey[] = ['flap', 'back', 'front']
const TRI_INSIDE: FaceKey[] = ['insideLeft', 'insideCenter', 'insideRight']
const CARD_SIZES = {
  square: { label: 'Square social', w: 1080, h: 1080 },
  portrait: { label: 'Portrait card', w: 1080, h: 1350 },
  story: { label: 'Story / Status', w: 1080, h: 1920 },
  landscape: { label: 'Landscape', w: 1920, h: 1080 },
}
const PRINT_SIZES = {
  '5x7': { label: '5 × 7 in', w: 5, h: 7 },
  a6: { label: 'A6', w: 4.13, h: 5.83 },
  a5: { label: 'A5', w: 5.83, h: 8.27 },
  a4: { label: 'A4 landscape', w: 11.69, h: 8.27 },
  letter: { label: 'US Letter landscape', w: 11, h: 8.5 },
}
const FONTS = [
  { id: 'script', name: 'Great Vibes · Signature' },
  { id: 'script2', name: 'Dancing Script · Warm' },
  { id: 'serif', name: 'Playfair Display · Editorial' },
  { id: 'display', name: 'Cinzel · Formal' },
  { id: 'sans', name: 'Poppins · Modern' },
  { id: 'body', name: 'Lora · Literary' },
  { id: 'nastaliq', name: 'Noto Nastaliq Urdu' },
  { id: 'amiri', name: 'Amiri · Arabic calligraphy' },
  { id: 'scheherazade', name: 'Scheherazade New' },
  { id: 'ruqaa', name: 'Aref Ruqaa' },
  { id: 'kufi', name: 'Reem Kufi' },
]
const RTL_FONTS = ['nastaliq', 'amiri', 'scheherazade', 'ruqaa', 'kufi']
const PALETTE = ['#fffaf0', '#f8e7c2', '#d8b66e', '#c29a4a', '#f2c7b9', '#b65b4b', '#8f2435', '#153d35', '#0b5b4b', '#0c3044', '#27345b', '#4c2b63', '#dce9e4', '#f1f5f9', '#17202b', '#111111']
const OCCASION_THEME: Record<Occasion, { name: string; eyebrow: string; headline: string; message: string; sender: string; backgroundA: string; backgroundB: string; accent: string; headlineColor: string; textColor: string; key: string }> = {
  christmas: {
    name: 'Christmas', eyebrow: 'WINTER EDITION', headline: 'Merry Christmas',
    message: 'May your home be filled with warmth, wonder and the kind of joy that stays long after the season.',
    sender: 'With love, from our family', backgroundA: '#102a27', backgroundB: '#07151b',
    accent: '#d7b66d', headlineColor: '#fff0ce', textColor: '#f1e8da', key: 'christmas'
  },
  ramzan: {
    name: 'Ramzan', eyebrow: 'THE HOLY MONTH', headline: 'Ramzan Mubarak',
    message: 'May this blessed month bring peace to your heart, barakah to your home and acceptance to every dua.',
    sender: 'With duas and warm wishes', backgroundA: '#073f35', backgroundB: '#061c28',
    accent: '#d5b46b', headlineColor: '#f8e7b9', textColor: '#f4eddc', key: 'ramzan'
  },
  eid: {
    name: 'Eid', eyebrow: 'THE EID COLLECTION', headline: 'Eid Mubarak',
    message: 'May your celebration be filled with gratitude, togetherness and countless moments worth remembering.',
    sender: 'With love and duas', backgroundA: '#0b5143', backgroundB: '#071e2b',
    accent: '#d7b76f', headlineColor: '#fff0c7', textColor: '#f6f0e3', key: 'eid'
  },
  'new-year': {
    name: 'New Year', eyebrow: 'THE 2027 EDITION', headline: 'Happy New Year 2027',
    message: 'Wishing you health, peace and new beginnings in 2027.',
    sender: 'With warm wishes', backgroundA: '#16263f', backgroundB: '#090f1c',
    accent: '#d8b66e', headlineColor: '#fff0c9', textColor: '#f1e9db', key: 'new-year'
  },
}
const TEMPLATE_PRESETS: { id: string; name: string; note: string; a: string; b: string; accent: string; title: string; text: string; pattern: string; occasions?: Occasion[] }[] = [
  { id: 'nocturne', name: 'Nocturne Luxe', note: 'Deep tones · warm gold', a: '#102a32', b: '#07151e', accent: '#d8b96f', title: '#fff0c9', text: '#f1e9db', pattern: 'glow' },
  { id: 'heritage', name: 'Heritage', note: 'Rich · timeless · ornate', a: '#183f34', b: '#071f20', accent: '#c8a45c', title: '#f9e8bd', text: '#f6edda', pattern: 'ornate' },
  { id: 'pearl', name: 'Pearl Atelier', note: 'Ivory · restrained · refined', a: '#f8f1e4', b: '#e9dfce', accent: '#9c7842', title: '#24463f', text: '#4c514b', pattern: 'pearl' },
  { id: 'velvet', name: 'Velvet Bloom', note: 'Burgundy · soft contrast', a: '#5b1d35', b: '#210f20', accent: '#e3bd78', title: '#fff0d4', text: '#f5dfe4', pattern: 'bloom' },
  { id: 'midnight', name: 'Midnight Editorial', note: 'Ink · champagne · modern', a: '#1b2545', b: '#080d20', accent: '#cbb47b', title: '#f8e8bf', text: '#e9e9ee', pattern: 'stars' },
  { id: 'botanical', name: 'Botanical', note: 'Sage · natural · calm', a: '#c5d2bd', b: '#e9e6d7', accent: '#536e54', title: '#203e36', text: '#3c554e', pattern: 'botanical' },
  { id: 'minimal', name: 'Modern Minimal', note: 'Clean · bright · airy', a: '#f6f5f0', b: '#e3e7e3', accent: '#9caa9f', title: '#1e3433', text: '#40504c', pattern: 'minimal' },
  { id: 'royal', name: 'Royal Mosaic', note: 'Jewel tones · geometry', a: '#173a64', b: '#09172e', accent: '#edc577', title: '#fff0c9', text: '#dfe7f3', pattern: 'geometry' },
  { id: 'sunrise', name: 'Golden Hour', note: 'Warm · luminous · joyful', a: '#783f35', b: '#291e2b', accent: '#f4ca7b', title: '#fff2d5', text: '#f8e6d0', pattern: 'glow' },
  { id: 'frost', name: 'Winter Frost', note: 'Ice · silver · soft', a: '#c6d8e3', b: '#e9eef0', accent: '#728fa2', title: '#243c50', text: '#40596a', pattern: 'stars' },
  { id: 'celebration', name: 'Celebration', note: 'Bright · festive · lively', a: '#5c2546', b: '#20152f', accent: '#efc36d', title: '#fff2d5', text: '#f4e5e8', pattern: 'confetti' },
  { id: 'mughal-arch', name: 'Mughal Garden Arch', note: 'Carved arch · floral filigree', a: '#f3e7ce', b: '#d9c29b', accent: '#8d6637', title: '#24473d', text: '#415348', pattern: 'arch', occasions: ['ramzan', 'eid'] },
  { id: 'arabesque', name: 'Royal Arabesque', note: 'Emerald · intricate scrollwork', a: '#0d4b3c', b: '#05251f', accent: '#dfbd72', title: '#fff0cb', text: '#f4e9d4', pattern: 'arabesque', occasions: ['ramzan', 'eid'] },
  { id: 'lantern-parade', name: 'Lantern Parade', note: 'Night sky · hanging fanous', a: '#10294a', b: '#071525', accent: '#e7b65d', title: '#ffedc4', text: '#e5eaf2', pattern: 'lanterns', occasions: ['ramzan', 'eid'] },
  { id: 'crescent-mosaic', name: 'Crescent Mosaic', note: 'Midnight blue · tiled geometry', a: '#172a57', b: '#09152d', accent: '#d8b66d', title: '#fff0c9', text: '#e8e9f0', pattern: 'crescent', occasions: ['ramzan', 'eid'] },
  { id: 'chand-raat', name: 'Chand Raat Garden', note: 'Moonlit · botanical · festive', a: '#164c48', b: '#081f2c', accent: '#e9c47a', title: '#fff1d0', text: '#e7eee8', pattern: 'moon-garden', occasions: ['eid'] },
  { id: 'holly-wreath', name: 'Holly & Evergreen', note: 'Traditional wreath · winter green', a: '#123b32', b: '#071c20', accent: '#d9b875', title: '#fff0d0', text: '#f0e8d9', pattern: 'wreath', occasions: ['christmas'] },
  { id: 'poinsettia', name: 'Poinsettia Noel', note: 'Velvet red · winter florals', a: '#6c1f31', b: '#25121f', accent: '#e8c17b', title: '#fff0dd', text: '#f4e0dd', pattern: 'poinsettia', occasions: ['christmas'] },
  { id: 'victorian-noel', name: 'Victorian Christmas', note: 'Engraved border · gold detail', a: '#172e39', b: '#091a25', accent: '#d9b777', title: '#fff0cd', text: '#e9e4d9', pattern: 'victorian', occasions: ['christmas'] },
  { id: 'heirloom-ornaments', name: 'Heirloom Ornaments', note: 'Hanging baubles · ribbon detail', a: '#183a38', b: '#0a1b25', accent: '#e0b967', title: '#fff0d2', text: '#eee6da', pattern: 'ornaments', occasions: ['christmas'] },
  { id: 'winter-holly', name: 'Winter Holly & Pine', note: 'Botanical corners · pearl frost', a: '#dbe5df', b: '#aebfb7', accent: '#557464', title: '#203b35', text: '#43564e', pattern: 'holly', occasions: ['christmas'] },
  { id: 'midnight-gold-2027', name: 'Midnight Gold 2027', note: 'Navy · gold numerals · premium', a: '#16263f', b: '#090f1c', accent: '#d8b66e', title: '#fff0c9', text: '#f1e9db', pattern: 'ny-midnight', occasions: ['new-year'] },
  { id: 'fireworks-navy', name: 'Fireworks Navy', note: 'Midnight sky · gold bursts', a: '#10294a', b: '#071525', accent: '#e7c476', title: '#ffedc4', text: '#e5eaf2', pattern: 'ny-fireworks', occasions: ['new-year'] },
  { id: 'minimal-pearl-ny', name: 'Minimal Pearl', note: 'Ivory · restrained · refined', a: '#f8f1e4', b: '#e9dfce', accent: '#9c7842', title: '#24344d', text: '#4c514b', pattern: 'ny-pearl', occasions: ['new-year'] },
  { id: 'emerald-confetti', name: 'Emerald Confetti', note: 'Emerald · gold confetti', a: '#0d4b3c', b: '#05251f', accent: '#dfbd72', title: '#fff0cb', text: '#f4e9d4', pattern: 'ny-confetti', occasions: ['new-year'] },
  { id: 'black-champagne', name: 'Black & Champagne', note: 'Black · champagne gold', a: '#1a1a1a', b: '#050505', accent: '#d9c08a', title: '#f7ead0', text: '#ece5d8', pattern: 'ny-champagne', occasions: ['new-year'] },
  { id: 'soft-sunrise', name: 'Soft Sunrise', note: 'Warm dawn · hopeful', a: '#f7d9b8', b: '#e0a173', accent: '#9c5a2e', title: '#4a2c1a', text: '#5c4033', pattern: 'ny-sunrise', occasions: ['new-year'] },
  { id: 'client-thank-you', name: 'Client Thank-You', note: 'Business · navy · gratitude', a: '#1d2f47', b: '#101c2c', accent: '#c4a46c', title: '#f8e8bf', text: '#e9e9ee', pattern: 'ny-client', occasions: ['new-year'] },
  { id: 'urdu-calligraphy-pearl', name: 'Urdu Calligraphy Pearl', note: 'Pearl · arch · Nastaliq-ready', a: '#f6efe0', b: '#e7dbc2', accent: '#8d6637', title: '#24473d', text: '#415348', pattern: 'ny-calligraphy', occasions: ['new-year'] },
  { id: 'blank', name: 'Blank Canvas', note: 'Plain white · start from scratch', a: '#ffffff', b: '#ffffff', accent: '#b59a65', title: '#253b36', text: '#40504c', pattern: 'none' },
]
function templateGlyph(pattern: string) {
  const glyphs: Record<string, string> = {
    arch: '⌂', arabesque: '❀', lanterns: '🏮', crescent: '☾', 'moon-garden': '✦',
    wreath: '❧', poinsettia: '✿', victorian: '❖', ornaments: '◉', holly: '❦',
    geometry: '✥', ornate: '❖', bloom: '✿', botanical: '❀', stars: '✧', confetti: '✦', glow: '✧', pearl: '❋', minimal: '○', none: '○',
    'ny-midnight': '2027', 'ny-fireworks': '✺', 'ny-pearl': '❋', 'ny-confetti': '✦', 'ny-champagne': '✧', 'ny-sunrise': '☀', 'ny-client': '❖', 'ny-calligraphy': '⌂',
  }
  return glyphs[pattern] || '✧'
}

const EMOJI_STICKERS: { name: string; cat: string; emoji: string }[] = [
  { name: 'Golden crescent', cat: 'Celestial', emoji: '🌙' }, { name: 'Star', cat: 'Celestial', emoji: '✦' },
  { name: 'Sparkles', cat: 'Celestial', emoji: '✨' }, { name: 'Moon and stars', cat: 'Celestial', emoji: '☪' },
  { name: 'Lantern', cat: 'Ramzan', emoji: '🏮' }, { name: 'Mosque', cat: 'Ramzan', emoji: '🕌' },
  { name: 'Prayer beads', cat: 'Ramzan', emoji: '📿' }, { name: 'Dates', cat: 'Ramzan', emoji: '🌴' },
  { name: 'Gift', cat: 'Celebration', emoji: '🎁' }, { name: 'Confetti', cat: 'Celebration', emoji: '🎊' },
  { name: 'Flower', cat: 'Botanical', emoji: '🌸' }, { name: 'Rose', cat: 'Botanical', emoji: '🌹' },
  { name: 'Wreath', cat: 'Christmas', emoji: '🎄' }, { name: 'Snowflake', cat: 'Christmas', emoji: '❄️' },
  { name: 'Bell', cat: 'Christmas', emoji: '🔔' }, { name: 'Candy cane', cat: 'Christmas', emoji: '🍬' },
  { name: 'Ornament', cat: 'Christmas', emoji: '🪩' }, { name: 'Ribbon', cat: 'Celebration', emoji: '🎀' },
  { name: 'Heart', cat: 'Sentiment', emoji: '♥' }, { name: 'Butterfly', cat: 'Botanical', emoji: '🦋' },
  { name: 'Fireworks', cat: 'New Year', emoji: '🎆' }, { name: 'Sparkler', cat: 'New Year', emoji: '🎇' },
  { name: 'Balloon', cat: 'New Year', emoji: '🎈' }, { name: 'Midnight clock', cat: 'New Year', emoji: '🕛' },
  { name: 'Calendar', cat: 'New Year', emoji: '📅' }, { name: 'Party popper', cat: 'New Year', emoji: '🎉' },
]
const GREETINGS: Record<Occasion, { category: string; text: string; kind?: 'fitr' | 'adha' }[]> = {
  christmas: [
    { category: 'Family', text: 'May your home be filled with warmth, wonder and the kind of joy that stays long after the season.' },
    { category: 'Family', text: 'Wishing you a beautiful Christmas surrounded by love, laughter and the people who matter most.' },
    { category: 'Friends', text: 'Here is to bright lights, good company and memories that make the season unforgettable. Merry Christmas!' },
    { category: 'Friends', text: 'Sending a little festive magic and a lot of love your way this Christmas.' },
    { category: 'Corporate', text: 'Season’s greetings. Thank you for your trust and partnership. Wishing you a successful year ahead.' },
    { category: 'Corporate', text: 'With appreciation for your continued support, we wish you and your team a joyful festive season.' },
    { category: 'Religious', text: 'May the light of Christ bring peace to your heart and hope to your home this Christmas.' },
    { category: 'Short', text: 'Peace, love and joy this Christmas.' },
    { category: 'Urdu', text: 'کرسمس مبارک! آپ کے گھر میں امن، خوشی اور محبت قائم رہے۔' },
    { category: 'Urdu', text: 'خدا کرے یہ کرسمس آپ کی زندگی میں امید، محبت اور روشنی لے کر آئے۔' },
    { category: 'Roman Urdu', text: 'Christmas Mubarak! Aap ke ghar mein aman, khushi aur mohabbat rahe.' },
    { category: 'Roman Urdu', text: 'Naya saal aap ke liye nayi umeedein, kamyabi aur khushiyan laaye.' },
  ],
  ramzan: [
    { category: 'Duas', text: 'May this blessed month bring peace to your heart, barakah to your home and acceptance to every dua.' },
    { category: 'Family', text: 'May every sehri begin with gratitude and every iftar end with a heart full of shukar.' },
    { category: 'Friends', text: 'Wishing you a Ramzan filled with mercy, meaningful moments and countless blessings.' },
    { category: 'Short', text: 'Ramzan Kareem. May your duas be answered and your heart find peace.' },
    { category: 'Urdu', text: 'اللہ تعالیٰ اس بابرکت مہینے میں آپ کی عبادات، دعائیں اور نیک اعمال قبول فرمائے۔' },
    { category: 'Urdu', text: 'رمضان المبارک آپ کے گھر میں رحمت، برکت اور سکون لے کر آئے۔' },
    { category: 'Roman Urdu', text: 'Allah aap ki ibadat, duaein aur tamam naik aamaal qabool farmaye.' },
    { category: 'Roman Urdu', text: 'Ramzan ka yeh mubarak mahina aap ke liye rehmat aur barkat laaye.' },
  ],
  eid: [
    { category: 'Fitr', kind: 'fitr', text: 'May the joy of Eid-ul-Fitr bring your family closer and fill your home with gratitude and peace.' },
    { category: 'Fitr', kind: 'fitr', text: 'May Allah accept your fasting, prayers and good deeds. Eid Mubarak to you and your loved ones.' },
    { category: 'Fitr', kind: 'fitr', text: 'عیدالفطر مبارک! اللہ تعالیٰ آپ کی عبادات اور دعائیں قبول فرمائے۔' },
    { category: 'Fitr', kind: 'fitr', text: 'Eid Mubarak! Allah aap ki ibadat aur duaein qabool farmaye.' },
    { category: 'Adha', kind: 'adha', text: 'May the spirit of sacrifice, generosity and faith bring lasting peace to your home. Eid-ul-Adha Mubarak.' },
    { category: 'Adha', kind: 'adha', text: 'May the blessings of Eid-ul-Adha inspire kindness, gratitude and generosity in every heart.' },
    { category: 'Adha', kind: 'adha', text: 'عید الاضحیٰ مبارک! اللہ تعالیٰ آپ کی قربانی اور نیک اعمال قبول فرمائے۔' },
    { category: 'Adha', kind: 'adha', text: 'Eid-ul-Adha Mubarak. Allah aap ki qurbani aur naik aamaal qabool farmaye.' },
    { category: 'Family', text: 'Wishing you a celebration full of warm embraces, joyful reunions and beautiful memories.' },
    { category: 'Short', text: 'May your Eid be peaceful, generous and full of joy.' },
  ],
  'new-year': [
    { category: 'English', text: 'Wishing you health, peace and new beginnings in 2027.' },
    { category: 'English', text: 'Thank you for being part of our journey. Happy New Year 2027!' },
    { category: 'English', text: 'May 2027 bring you success in everything you start.' },
    { category: 'English', text: 'New year, new goals, same gratitude. Happy 2027!' },
    { category: 'Roman Urdu', text: 'Naya saal mubarak! Allah kare 2027 aap ke liye khushiyan aur kamyabi laye.' },
    { category: 'Roman Urdu', text: 'Dil se shukriya is saal ke saath ke liye. Happy New Year 2027!' },
    { category: 'Urdu', text: 'نیا سال مبارک! اللہ کرے 2027 آپ کے لیے خوشیوں اور کامیابی کا سال ہو۔' },
    { category: 'Urdu', text: 'آپ کے تعاون کا شکریہ۔ نیا سال مبارک ہو!' },
    { category: 'Business', text: 'Thank you for trusting us in 2026. Wishing you a prosperous 2027.' },
    { category: 'Business', text: 'Grateful for every client, every project. Happy New Year 2027!' },
  ],
}
const uid = () => Math.random().toString(36).slice(2, 10)
const isRTL = (s: string) => /[\u0600-\u06ff\u0750-\u077f]/.test(s)
const fontName = (id: string, fonts: StudioFonts, text: string) => {
  const key = isRTL(text) && !RTL_FONTS.includes(id) ? 'nastaliq' : id
  return fonts[key] || (key === 'display' ? 'Georgia, serif' : key === 'sans' ? 'Arial, sans-serif' : 'Georgia, serif')
}
function defaultDesign(occasion: Occasion, face: FaceKey): Design {
  const theme = OCCASION_THEME[occasion]
  const insideText = occasion === 'christmas'
    ? 'May the wonder of the season stay with you in every small moment and every new beginning.'
    : occasion === 'ramzan'
      ? 'A month of reflection. A month of mercy. A chance to renew the heart and give more generously.'
      : occasion === 'new-year'
        ? 'Thank you for the year behind us. Here is to health, gratitude and everything 2027 brings.'
        : 'May the spirit of Eid bring your loved ones closer and leave your home brighter than before.'
  const front = face === 'front'
  const inside = face.startsWith('inside')
  const flap = face === 'flap'
  const back = face === 'back'
  return {
    template: occasion === 'new-year' ? 'midnight-gold-2027' : 'nocturne',
    recipient: front ? 'A special wish for you' : '',
    headline: front ? theme.headline : flap ? 'A moment to remember' : back ? 'With warm wishes' : face === 'insideCenter' ? theme.headline : face === 'insideRight' ? 'Stay connected' : 'A heartfelt wish',
    message: front ? theme.message : flap ? 'A little note to say you are thought of, appreciated and wished every happiness.' : back ? 'Created with care and shared with love.' : inside ? insideText : 'With gratitude for the moments we share.',
    sender: front ? theme.sender : back ? 'Digitalivez Greeting Studio' : '',
    fontId: isRTL(theme.headline) ? 'nastaliq' : 'script',
    headlineColor: theme.headlineColor, textColor: theme.textColor,
    backgroundA: theme.backgroundA, backgroundB: theme.backgroundB, accent: theme.accent,
    align: 'center', bold: false, italic: false, headlineScale: 1, messageScale: 1, lineSpacing: 1.24,
    shadow: true, outline: false, border: 'double', watermark: '', watermarkOn: false, watermarkOpacity: 0.4, watermarkType: 'text', watermarkImage: '', watermarkX: 82, watermarkY: 94, watermarkRotation: 0, watermarkScale: 1, layers: [],
  }
}
function createProject(occasion: Occasion): Project {
  const faces = {} as Record<FaceKey, Design>
  ;(['front', 'back', 'flap', 'insideLeft', 'insideCenter', 'insideRight'] as FaceKey[]).forEach(k => { faces[k] = defaultDesign(occasion, k) })
  const theme = OCCASION_THEME[occasion]
  return {
    mode: 'card', size: 'portrait', activeFace: 'front', faces,
    brand: { enabled: false, name: '', tagline: '', website: '', email: '', phone: '', address: '', cta: 'Visit our website', logo: '', qrEnabled: false },
    print: { paper: '5x7', bleed: 3, safeMargin: 5, cropMarks: true, foldGuides: true, duplex: 'flip-short', quality: '300', includeBack: true },
  }
}
// Blank means blank: plain background, no decor/border/divider defaults, no
// text, layers, watermark or brand block on any face (card back and every
// tri-fold panel included), so preview and every export start empty. Mode,
// size and print settings are kept; brand details are kept but switched off.
function blankDesign(): Design {
  return {
    template: 'blank', recipient: '', headline: '', message: '', sender: '',
    fontId: 'script', headlineColor: '#253b36', textColor: '#40504c',
    backgroundA: '#ffffff', backgroundB: '#ffffff', accent: '#b59a65',
    align: 'center', bold: false, italic: false, headlineScale: 1, messageScale: 1, lineSpacing: 1.24,
    shadow: false, outline: false, border: 'none', watermark: '', watermarkOn: false, watermarkOpacity: 0.4, watermarkType: 'text', watermarkImage: '', watermarkX: 82, watermarkY: 94, watermarkRotation: 0, watermarkScale: 1, layers: [],
  }
}
function blankProject(project: Project): Project {
  const faces = {} as Record<FaceKey, Design>
  ;(['front', 'back', 'flap', 'insideLeft', 'insideCenter', 'insideRight'] as FaceKey[]).forEach(k => { faces[k] = blankDesign() })
  return { ...project, faces, brand: { ...project.brand, enabled: false, qrEnabled: false } }
}
function watermarkValueOf(d: Design): WatermarkValue {
  return {
    type: d.watermarkType === 'image' ? 'image' : 'text',
    text: d.watermark || '', image: d.watermarkImage || '',
    opacity: Math.round((d.watermarkOpacity ?? 0.4) * 100),
    x: d.watermarkX ?? 82, y: d.watermarkY ?? 94,
    rotation: d.watermarkRotation ?? 0, scale: d.watermarkScale ?? 1,
  }
}
function watermarkPatch(value: WatermarkValue): Partial<Design> {
  return {
    watermarkType: value.type, watermark: value.text, watermarkImage: value.image,
    watermarkOpacity: value.opacity / 100, watermarkX: value.x, watermarkY: value.y,
    watermarkRotation: value.rotation, watermarkScale: value.scale,
    watermarkOn: hasWatermark(value),
  }
}
function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath()
}
function drawEightPointStar(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number) {
  const inner = radius * 0.43
  ctx.beginPath()
  for (let i = 0; i < 16; i++) {
    const angle = -Math.PI / 2 + i * Math.PI / 8
    const r = i % 2 === 0 ? radius : inner
    const x = cx + Math.cos(angle) * r
    const y = cy + Math.sin(angle) * r
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.closePath()
}
function drawLeaf(ctx: CanvasRenderingContext2D, x: number, y: number, length: number, angle: number, color: string) {
  ctx.save()
  ctx.translate(x, y); ctx.rotate(angle)
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.quadraticCurveTo(length * 0.68, -length * 0.5, length, 0)
  ctx.quadraticCurveTo(length * 0.62, length * 0.52, 0, 0)
  ctx.fillStyle = color; ctx.fill()
  ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = Math.max(1, length * 0.035)
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(length * 0.5, 0, length, 0); ctx.stroke()
  ctx.restore()
}
function drawFlower(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, color: string, centre: string) {
  ctx.save()
  for (let i = 0; i < 8; i++) {
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(i * Math.PI / 4)
    ctx.beginPath()
    ctx.ellipse(0, -radius * 0.57, radius * 0.28, radius * 0.58, 0, 0, Math.PI * 2)
    ctx.fillStyle = color; ctx.fill()
    ctx.strokeStyle = 'rgba(255,255,255,.32)'; ctx.lineWidth = Math.max(1, radius * 0.025); ctx.stroke()
    ctx.restore()
  }
  ctx.beginPath(); ctx.arc(cx, cy, radius * 0.2, 0, Math.PI * 2)
  ctx.fillStyle = centre; ctx.fill()
  ctx.restore()
}
function drawPointedArch(ctx: CanvasRenderingContext2D, cx: number, base: number, width: number, height: number) {
  const left = cx - width / 2, right = cx + width / 2, shoulder = base - height * 0.66, tip = base - height
  ctx.beginPath()
  ctx.moveTo(left, base)
  ctx.lineTo(left, shoulder)
  ctx.quadraticCurveTo(left, tip + height * 0.12, cx, tip)
  ctx.quadraticCurveTo(right, tip + height * 0.12, right, shoulder)
  ctx.lineTo(right, base)
}
function drawLantern(ctx: CanvasRenderingContext2D, cx: number, top: number, size: number, accent: string) {
  const bodyTop = top + size * 0.22, bodyBottom = top + size * 0.84
  const glow = ctx.createRadialGradient(cx, top + size * 0.54, size * 0.06, cx, top + size * 0.54, size * 0.78)
  glow.addColorStop(0, 'rgba(255,205,117,.26)'); glow.addColorStop(1, 'rgba(255,205,117,0)')
  ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(cx, top + size * 0.54, size * 0.78, 0, Math.PI * 2); ctx.fill()
  ctx.strokeStyle = accent; ctx.lineWidth = Math.max(1, size * 0.035)
  ctx.beginPath(); ctx.moveTo(cx, top - size * 0.15); ctx.lineTo(cx, bodyTop); ctx.stroke()
  ctx.beginPath(); ctx.moveTo(cx - size * 0.16, bodyTop); ctx.lineTo(cx + size * 0.16, bodyTop)
  ctx.moveTo(cx - size * 0.12, bodyBottom); ctx.lineTo(cx + size * 0.12, bodyBottom); ctx.stroke()
  ctx.beginPath()
  ctx.moveTo(cx - size * 0.13, bodyTop)
  ctx.quadraticCurveTo(cx - size * 0.28, top + size * 0.47, cx - size * 0.12, bodyBottom)
  ctx.lineTo(cx + size * 0.12, bodyBottom)
  ctx.quadraticCurveTo(cx + size * 0.28, top + size * 0.47, cx + size * 0.13, bodyTop)
  ctx.closePath()
  ctx.fillStyle = 'rgba(244,190,98,.12)'; ctx.fill(); ctx.stroke()
  ctx.strokeStyle = accent; ctx.lineWidth = Math.max(1, size * 0.022)
  for (let i = 1; i <= 3; i++) {
    const y = bodyTop + (bodyBottom - bodyTop) * i / 4
    ctx.beginPath(); ctx.moveTo(cx - size * 0.15, y); ctx.lineTo(cx + size * 0.15, y); ctx.stroke()
  }
  ctx.beginPath(); ctx.moveTo(cx, bodyBottom); ctx.lineTo(cx, top + size * 1.03); ctx.stroke()
  ctx.beginPath(); ctx.arc(cx, top + size * 1.05, size * 0.035, 0, Math.PI * 2); ctx.fillStyle = accent; ctx.fill()
}
function drawPineBranch(ctx: CanvasRenderingContext2D, x: number, y: number, length: number, angle: number, color: string, accent: string) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle)
  ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, length * 0.025)
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(length * 0.48, length * 0.08, length, 0); ctx.stroke()
  for (let i = 0; i < 8; i++) {
    const px = length * (0.1 + i * 0.105)
    const spread = length * (0.15 + (i % 3) * 0.018)
    ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, length * 0.016)
    ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px - spread * 0.18, -spread); ctx.moveTo(px, 0); ctx.lineTo(px - spread * 0.18, spread); ctx.stroke()
  }
  for (let i = 0; i < 5; i++) {
    const px = length * (0.25 + i * 0.14)
    ctx.beginPath(); ctx.arc(px, (i % 2 ? 1 : -1) * length * 0.07, length * 0.025, 0, Math.PI * 2)
    ctx.fillStyle = accent; ctx.fill()
  }
  ctx.restore()
}
function drawHollyCluster(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, green: string, berry: string) {
  drawLeaf(ctx, x, y, size, -0.55, green)
  drawLeaf(ctx, x, y, size * 0.9, 0.5, green)
  drawLeaf(ctx, x, y, size * 0.86, 2.7, green)
  ctx.fillStyle = berry
  for (const [dx, dy] of [[0.08, -0.06], [0.18, 0.02], [0.1, 0.12]] as [number, number][]) {
    ctx.beginPath(); ctx.arc(x + size * dx, y + size * dy, size * 0.075, 0, Math.PI * 2); ctx.fill()
  }
}
function drawCrescent(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, accent: string) {
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, cy, radius, -Math.PI * 0.72, Math.PI * 0.72)
  ctx.quadraticCurveTo(cx + radius * 0.42, cy - radius * 0.72, cx + radius * 0.22, cy - radius * 0.93)
  ctx.arc(cx, cy, radius * 0.78, Math.PI * 0.67, -Math.PI * 0.67, true)
  ctx.closePath()
  ctx.fillStyle = accent; ctx.fill()
  ctx.restore()
}
function drawThemeDecor(ctx: CanvasRenderingContext2D, w: number, h: number, occasion: Occasion, accent: string, template: string, time: number) {
  const unit = Math.min(w, h)
  const preset = TEMPLATE_PRESETS.find(item => item.id === template)
  const pattern = preset?.pattern || template
  if (template === 'blank' || pattern === 'none') return
  const glow = ctx.createRadialGradient(w * 0.52, h * 0.35, unit * 0.02, w * 0.52, h * 0.35, unit * 0.78)
  glow.addColorStop(0, 'rgba(255,255,255,.13)'); glow.addColorStop(0.5, 'rgba(255,255,255,.035)'); glow.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h)
  ctx.save()
  const lightArtwork = ['pearl', 'minimal', 'botanical', 'winter-holly', 'mughal-arch', 'minimal-pearl-ny', 'soft-sunrise', 'urdu-calligraphy-pearl'].includes(template)
  ctx.globalAlpha = lightArtwork ? 0.54 : 0.72
  ctx.strokeStyle = accent
  ctx.fillStyle = accent
  ctx.lineWidth = Math.max(1, unit * 0.0018)
  const inset = unit * 0.038
  const border = pattern === 'minimal' ? 0 : pattern === 'arch' || pattern === 'arabesque' || pattern === 'victorian' || pattern === 'geometry' ? 3 : 1
  for (let i = 0; i < border; i++) {
    const gap = inset + i * unit * 0.012
    ctx.strokeRect(gap, gap, w - gap * 2, h - gap * 2)
  }

  if (pattern === 'arch') {
    ctx.globalAlpha = 0.42
    for (let i = 0; i < 4; i++) {
      ctx.lineWidth = unit * (0.004 - i * 0.00055)
      drawPointedArch(ctx, w * 0.5, h * 0.97 - i * unit * 0.008, w * (0.88 - i * 0.035), h * (0.94 - i * 0.045))
      ctx.stroke()
    }
    ctx.globalAlpha = 0.7
    drawFlower(ctx, w * 0.13, h * 0.14, unit * 0.052, accent, '#f2d8a0')
    drawFlower(ctx, w * 0.87, h * 0.14, unit * 0.052, accent, '#f2d8a0')
    drawEightPointStar(ctx, w * 0.5, h * 0.13, unit * 0.035); ctx.fill()
    for (const x of [w * 0.09, w * 0.91]) {
      ctx.beginPath(); ctx.arc(x, h * 0.52, unit * 0.022, 0, Math.PI * 2); ctx.stroke()
      ctx.beginPath(); ctx.arc(x, h * 0.52, unit * 0.009, 0, Math.PI * 2); ctx.fill()
    }
  } else if (pattern === 'arabesque' || pattern === 'victorian') {
    ctx.globalAlpha = 0.58
    for (const side of [0, 1]) {
      const x = side === 0 ? inset * 1.8 : w - inset * 1.8
      ctx.save(); ctx.translate(x, h * 0.05); if (side) ctx.scale(-1, 1)
      ctx.strokeStyle = accent; ctx.lineWidth = unit * 0.003
      ctx.beginPath()
      ctx.moveTo(0, 0); ctx.bezierCurveTo(unit * 0.18, unit * 0.12, -unit * 0.04, unit * 0.2, unit * 0.1, unit * 0.32)
      ctx.bezierCurveTo(unit * 0.2, unit * 0.42, unit * 0.03, unit * 0.48, 0, unit * 0.58); ctx.stroke()
      for (let i = 0; i < 6; i++) {
        const py = unit * (0.08 + i * 0.08)
        drawLeaf(ctx, unit * (i % 2 ? 0.06 : 0.1), py, unit * 0.075, i % 2 ? -0.65 : 0.7, accent)
      }
      ctx.restore()
    }
    drawFlower(ctx, inset * 2.2, inset * 2.2, unit * 0.035, accent, '#f4d995')
    drawFlower(ctx, w - inset * 2.2, h - inset * 2.2, unit * 0.035, accent, '#f4d995')
    if (pattern === 'victorian') {
      ctx.globalAlpha = 0.32
      for (let i = 0; i < 5; i++) {
        const r = unit * (0.018 + i * 0.008)
        for (const [x, y] of [[inset * 2, inset * 2], [w - inset * 2, inset * 2], [inset * 2, h - inset * 2], [w - inset * 2, h - inset * 2]]) {
          ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke()
        }
      }
    }
  } else if (pattern === 'geometry' || pattern === 'mosaic' || pattern === 'crescent') {
    ctx.globalAlpha = 0.4
    const rows = [0.11, 0.88]
    const cols = [0.12, 0.34, 0.66, 0.88]
    for (const y of rows) for (const x of cols) {
      drawEightPointStar(ctx, w * x, h * y, unit * 0.045); ctx.stroke()
      ctx.beginPath(); ctx.arc(w * x, h * y, unit * 0.055, 0, Math.PI * 2); ctx.stroke()
    }
    ctx.globalAlpha = 0.58
    if (pattern === 'crescent') {
      drawCrescent(ctx, w * 0.5, h * 0.17, unit * 0.09, accent)
      for (let i = 0; i < 7; i++) {
        const x = w * (0.18 + i * 0.105), y = h * (0.11 + (i % 2) * 0.055)
        drawEightPointStar(ctx, x, y, unit * 0.012); ctx.fill()
      }
    }
  } else if (pattern === 'lanterns') {
    ctx.globalAlpha = 0.64
    const lanterns = [{ x: 0.16, y: 0.12, s: 0.14 }, { x: 0.5, y: 0.085, s: 0.18 }, { x: 0.84, y: 0.12, s: 0.14 }]
    lanterns.forEach(item => drawLantern(ctx, w * item.x, h * item.y, unit * item.s, accent))
    ctx.globalAlpha = 0.3
    for (let i = 0; i < 13; i++) {
      const x = w * (0.08 + i * 0.07)
      ctx.beginPath(); ctx.arc(x, h * (0.31 + (i % 2) * 0.035), unit * 0.0035, 0, Math.PI * 2); ctx.fill()
    }
  } else if (pattern === 'moon-garden') {
    ctx.globalAlpha = 0.65
    drawCrescent(ctx, w * 0.5, h * 0.17, unit * 0.085, accent)
    drawFlower(ctx, w * 0.12, h * 0.16, unit * 0.045, accent, '#f7dfab')
    drawFlower(ctx, w * 0.88, h * 0.16, unit * 0.045, accent, '#f7dfab')
    for (let i = 0; i < 6; i++) {
      const x = w * (0.19 + i * 0.125)
      drawEightPointStar(ctx, x, h * (0.12 + (i % 2) * 0.025), unit * 0.014); ctx.fill()
    }
  } else if (pattern === 'wreath' || pattern === 'holly') {
    ctx.globalAlpha = 0.76
    drawPineBranch(ctx, w * 0.04, h * 0.08, unit * 0.4, 0.42, '#527c63', accent)
    drawPineBranch(ctx, w * 0.96, h * 0.08, unit * 0.4, Math.PI - 0.42, '#527c63', accent)
    drawPineBranch(ctx, w * 0.04, h * 0.92, unit * 0.4, -0.42, '#527c63', accent)
    drawPineBranch(ctx, w * 0.96, h * 0.92, unit * 0.4, Math.PI + 0.42, '#527c63', accent)
    if (pattern === 'holly') {
      drawHollyCluster(ctx, w * 0.09, h * 0.12, unit * 0.12, '#315f47', '#aa3540')
      drawHollyCluster(ctx, w * 0.91, h * 0.12, unit * 0.12, '#315f47', '#aa3540')
      drawHollyCluster(ctx, w * 0.09, h * 0.88, unit * 0.12, '#315f47', '#aa3540')
      drawHollyCluster(ctx, w * 0.91, h * 0.88, unit * 0.12, '#315f47', '#aa3540')
    }
  } else if (pattern === 'poinsettia' || pattern === 'bloom') {
    ctx.globalAlpha = 0.62
    drawFlower(ctx, w * 0.12, h * 0.13, unit * 0.072, '#c94f55', '#e6c36f')
    drawFlower(ctx, w * 0.88, h * 0.86, unit * 0.064, '#c94f55', '#e6c36f')
    drawLeaf(ctx, w * 0.17, h * 0.16, unit * 0.11, 0.7, '#557b59')
    drawLeaf(ctx, w * 0.84, h * 0.82, unit * 0.11, -2.4, '#557b59')
  } else if (pattern === 'ornaments') {
    ctx.globalAlpha = 0.66
    for (const item of [{ x: 0.15, y: 0.2, r: 0.065 }, { x: 0.5, y: 0.12, r: 0.09 }, { x: 0.85, y: 0.2, r: 0.065 }]) {
      ctx.strokeStyle = accent; ctx.lineWidth = unit * 0.0025
      ctx.beginPath(); ctx.moveTo(w * item.x, 0); ctx.lineTo(w * item.x, h * item.y - unit * item.r); ctx.stroke()
      ctx.beginPath(); ctx.arc(w * item.x, h * item.y, unit * item.r, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.fill(); ctx.stroke()
      ctx.beginPath(); ctx.arc(w * item.x, h * item.y, unit * item.r * 0.72, 0, Math.PI * 2); ctx.stroke()
      ctx.fillStyle = accent; ctx.fillRect(w * item.x - unit * item.r * 0.18, h * item.y - unit * item.r * 1.08, unit * item.r * 0.36, unit * item.r * 0.16)
    }
  } else if (pattern === 'botanical') {
    ctx.globalAlpha = 0.48
    for (let i = 0; i < 5; i++) {
      const x = w * (0.06 + i * 0.22)
      drawLeaf(ctx, x, h * 0.12, unit * 0.12, 0.5, '#527761')
      drawLeaf(ctx, x + unit * 0.02, h * 0.12, unit * 0.12, -0.75, '#6b876e')
    }
  } else if (pattern === 'ornate') {
    ctx.globalAlpha = 0.5
    for (const [x, y] of [[inset * 1.5, inset * 1.5], [w - inset * 1.5, inset * 1.5], [inset * 1.5, h - inset * 1.5], [w - inset * 1.5, h - inset * 1.5]]) {
      for (let r = 0; r < 3; r++) {
        ctx.beginPath(); ctx.arc(x, y, unit * (0.025 + r * 0.014), 0, Math.PI * 2); ctx.stroke()
      }
      drawEightPointStar(ctx, x, y, unit * 0.025); ctx.fill()
    }
  } else if (pattern.startsWith('ny-')) {
    // New Year 2027: restrained original canvas decor + big year numerals.
    ctx.globalAlpha = 0.6
    if (pattern === 'ny-fireworks') {
      for (const burst of [{ x: 0.16, y: 0.14, r: 0.085 }, { x: 0.84, y: 0.12, r: 0.07 }, { x: 0.78, y: 0.88, r: 0.055 }]) {
        for (let i = 0; i < 14; i++) {
          const angle = i * Math.PI / 7
          const inner = unit * burst.r * 0.35, outer = unit * burst.r * (i % 2 ? 0.78 : 1)
          ctx.beginPath()
          ctx.moveTo(w * burst.x + Math.cos(angle) * inner, h * burst.y + Math.sin(angle) * inner)
          ctx.lineTo(w * burst.x + Math.cos(angle) * outer, h * burst.y + Math.sin(angle) * outer)
          ctx.stroke()
          ctx.beginPath(); ctx.arc(w * burst.x + Math.cos(angle) * outer, h * burst.y + Math.sin(angle) * outer, unit * 0.004, 0, Math.PI * 2); ctx.fill()
        }
      }
    } else if (pattern === 'ny-confetti') {
      for (let i = 0; i < 26; i++) {
        const x = w * (0.07 + ((i * 0.173) % 0.86)), y = h * (0.08 + ((i * 0.211) % 0.84))
        ctx.save(); ctx.translate(x, y); ctx.rotate(i * 0.7)
        if (i % 3 === 0) { ctx.beginPath(); ctx.arc(0, 0, unit * 0.005, 0, Math.PI * 2); ctx.fill() }
        else ctx.fillRect(-unit * 0.011, -unit * 0.0035, unit * 0.022, unit * 0.007)
        ctx.restore()
      }
    } else if (pattern === 'ny-sunrise') {
      for (let i = 0; i < 3; i++) {
        ctx.beginPath(); ctx.arc(w * 0.5, h * 1.02, unit * (0.34 + i * 0.11), Math.PI, Math.PI * 2); ctx.stroke()
      }
      for (let i = 0; i < 9; i++) {
        const angle = Math.PI + i * Math.PI / 8
        ctx.beginPath()
        ctx.moveTo(w * 0.5 + Math.cos(angle) * unit * 0.4, h * 1.02 + Math.sin(angle) * unit * 0.4)
        ctx.lineTo(w * 0.5 + Math.cos(angle) * unit * 0.47, h * 1.02 + Math.sin(angle) * unit * 0.47)
        ctx.stroke()
      }
    } else if (pattern === 'ny-calligraphy') {
      ctx.globalAlpha = 0.42
      for (let i = 0; i < 3; i++) {
        ctx.lineWidth = unit * (0.0035 - i * 0.0006)
        drawPointedArch(ctx, w * 0.5, h * 0.97 - i * unit * 0.008, w * (0.88 - i * 0.035), h * (0.94 - i * 0.045))
        ctx.stroke()
      }
      ctx.globalAlpha = 0.65
      drawFlower(ctx, w * 0.13, h * 0.14, unit * 0.045, accent, '#f2d8a0')
      drawFlower(ctx, w * 0.87, h * 0.14, unit * 0.045, accent, '#f2d8a0')
    } else if (pattern === 'ny-client') {
      ctx.globalAlpha = 0.5
      ctx.beginPath(); ctx.moveTo(w * 0.14, h * 0.09); ctx.lineTo(w * 0.86, h * 0.09); ctx.moveTo(w * 0.14, h * 0.91); ctx.lineTo(w * 0.86, h * 0.91); ctx.stroke()
      drawEightPointStar(ctx, w * 0.5, h * 0.09, unit * 0.016); ctx.fill()
      drawEightPointStar(ctx, w * 0.5, h * 0.91, unit * 0.016); ctx.fill()
    } else {
      for (let i = 0; i < 18; i++) {
        const x = w * (0.08 + ((i * 0.137) % 0.84)), y = h * (0.1 + ((i * 0.177) % 0.8))
        drawEightPointStar(ctx, x, y, unit * (0.008 + (i % 3) * 0.004)); ctx.fill()
      }
    }
    ctx.globalAlpha = 0.95
    ctx.fillStyle = accent
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.font = '700 ' + (unit * 0.115) + 'px Georgia, "Times New Roman", serif'
    ctx.fillText('2027', w * 0.5, h * 0.155)
  } else if (pattern === 'stars' || pattern === 'confetti' || pattern === 'glow') {
    ctx.globalAlpha = pattern === 'stars' ? 0.52 : 0.3
    for (let i = 0; i < 16; i++) {
      const x = w * (0.08 + ((i * 0.137) % 0.84)), y = h * (0.12 + ((i * 0.177) % 0.76))
      if (pattern === 'stars') { drawEightPointStar(ctx, x, y, unit * (0.009 + (i % 3) * 0.004)); ctx.fill() }
      else { ctx.beginPath(); ctx.arc(x, y, unit * (0.004 + (i % 3) * 0.002), 0, Math.PI * 2); ctx.fill() }
    }
  }

  if (occasion === 'christmas' && ['wreath', 'holly', 'poinsettia', 'victorian', 'ornaments'].includes(pattern)) {
    ctx.globalAlpha = 0.32
    for (let i = 0; i < 8; i++) {
      const x = w * (0.12 + i * 0.11), y = h * (0.33 + (i % 2) * 0.018)
      drawEightPointStar(ctx, x, y, unit * 0.008); ctx.fill()
    }
  } else if ((occasion === 'ramzan' || occasion === 'eid') && ['arch', 'arabesque', 'lanterns', 'crescent', 'moon-garden'].includes(pattern)) {
    ctx.globalAlpha = 0.24
    for (let i = 0; i < 9; i++) {
      const x = w * (0.08 + i * 0.105)
      ctx.beginPath(); ctx.arc(x, h * 0.94, unit * 0.018, Math.PI, Math.PI * 2); ctx.stroke()
    }
  }

  if (time > 0) {
    ctx.globalAlpha = 0.55
    for (let i = 0; i < 24; i++) {
      const x = ((i * 173.3 + time * (5 + i % 3) * 7) % w)
      const y = ((i * 97.7 + time * (2 + i % 4) * 5) % h)
      const r = unit * (0.0018 + (i % 4) * 0.0008)
      ctx.fillStyle = i % 3 ? accent : '#ffffff'
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill()
    }
  }
  ctx.restore()
}

type ScriptLine = { text: string; direction: 'ltr' | 'rtl' }
function wrapMixedLines(
  ctx: CanvasRenderingContext2D, text: string, maxWidth: number,
  fontForDirection: (direction: 'ltr' | 'rtl') => string
): ScriptLine[] {
  const result: ScriptLine[] = []
  const paragraphs = text.replace(/\r/g, '').split('\n')
  for (const paragraph of paragraphs) {
    const tokens = paragraph.trim().split(/\s+/).filter(Boolean)
    if (!tokens.length) {
      result.push({ text: '', direction: 'ltr' })
      continue
    }
    let line = '', direction: 'ltr' | 'rtl' = 'ltr'
    const flush = () => { if (line) result.push({ text: line, direction }); line = '' }
    for (const token of tokens) {
      const nextDirection = isRTL(token) ? 'rtl' : 'ltr'
      ctx.font = fontForDirection(nextDirection)
      if (ctx.measureText(token).width > maxWidth) {
        // A single long word/URL must wrap inside the card instead of
        // overflowing both edges; chunk it without inserting spaces.
        flush(); direction = nextDirection
        let chunk = ''
        for (const character of token) {
          if (chunk && ctx.measureText(chunk + character).width > maxWidth) { result.push({ text: chunk, direction }); chunk = character }
          else chunk += character
        }
        line = chunk
        continue
      }
      if (line && nextDirection !== direction) flush()
      direction = nextDirection
      ctx.font = fontForDirection(direction)
      const candidate = line ? line + ' ' + token : token
      if (line && ctx.measureText(candidate).width > maxWidth) flush()
      line = line ? line + ' ' + token : token
    }
    flush()
  }
  while (result.length && result[result.length - 1].text === '') result.pop()
  return result
}
function drawDesign(
  ctx: CanvasRenderingContext2D, w: number, h: number, d: Design, occasion: Occasion,
  fonts: StudioFonts, images: Map<string, HTMLImageElement>, time = 0,
  brand?: Brand, face: FaceKey = 'front'
) {
  const unit = Math.min(w, h)
  const template = TEMPLATE_PRESETS.find(t => t.id === d.template) || TEMPLATE_PRESETS[0]
  const bgA = d.backgroundA || template.a, bgB = d.backgroundB || template.b
  const grad = ctx.createLinearGradient(w * 0.1, 0, w * 0.8, h)
  grad.addColorStop(0, bgA); grad.addColorStop(1, bgB)
  ctx.fillStyle = grad; ctx.fillRect(0, 0, w, h)
  drawThemeDecor(ctx, w, h, occasion, d.accent, d.template, time)
  const dark = ['#07151e', '#061c28', '#071f20', '#080d20', '#102a32'].includes(bgB) || !/^#f|^#e|^#c/i.test(bgA)
  const defaultTitle = d.headlineColor || (dark ? '#fff0c9' : '#243a35')
  const defaultBody = d.textColor || (dark ? '#f4ecdf' : '#40504c')
  const align = d.align
  const x = align === 'left' ? w * 0.14 : align === 'right' ? w * 0.86 : w * 0.5
  const maxWidth = w * 0.72
  ctx.save()
  ctx.textAlign = align
  ctx.textBaseline = 'middle'
  const recipientIsRTL = isRTL(d.recipient)
  const titleRTL = isRTL(d.headline)
  const titleFamily = fontName(d.fontId, fonts, d.headline)
  const bodyFamily = fontName(RTL_FONTS.includes(d.fontId) ? d.fontId : 'body', fonts, d.message)
  const bodyBase = unit * 0.035 * d.messageScale
  if (d.recipient.trim()) {
    ctx.direction = recipientIsRTL ? 'rtl' : 'ltr'
    ctx.font = (unit * 0.031) + 'px ' + fontName(d.fontId, fonts, d.recipient)
    ctx.fillStyle = defaultBody
    ctx.fillText(d.recipient, x, h * 0.28, maxWidth)
  }
  let titleSize = unit * (titleRTL ? 0.092 : 0.102) * d.headlineScale
  const titleStyle = (d.bold ? '700 ' : '') + (d.italic && !titleRTL ? 'italic ' : '')
  ctx.direction = titleRTL ? 'rtl' : 'ltr'
  ctx.font = titleStyle + titleSize + 'px ' + titleFamily
  while (ctx.measureText(d.headline).width > maxWidth && titleSize > unit * 0.04) {
    titleSize *= 0.94
    ctx.font = titleStyle + titleSize + 'px ' + titleFamily
  }
  ctx.fillStyle = defaultTitle
  if (d.shadow) { ctx.shadowColor = 'rgba(0,0,0,.36)'; ctx.shadowBlur = unit * 0.02; ctx.shadowOffsetY = unit * 0.005 }
  if (d.headline.trim()) {
    if (d.outline) { ctx.strokeStyle = dark ? 'rgba(0,0,0,.68)' : 'rgba(255,255,255,.8)'; ctx.lineWidth = titleSize * 0.045; ctx.strokeText(d.headline, x, h * 0.37, maxWidth) }
    ctx.fillText(d.headline, x, h * 0.37, maxWidth)
  }
  ctx.shadowBlur = 0; ctx.shadowOffsetY = 0
  const dividerY = h * 0.45
  if (d.headline.trim() || d.message.trim()) {
    ctx.strokeStyle = d.accent; ctx.lineWidth = Math.max(1, unit * 0.002)
    ctx.beginPath(); ctx.moveTo(w * 0.36, dividerY); ctx.lineTo(w * 0.46, dividerY); ctx.moveTo(w * 0.54, dividerY); ctx.lineTo(w * 0.64, dividerY); ctx.stroke()
    ctx.fillStyle = d.accent; ctx.beginPath(); ctx.arc(w * 0.5, dividerY, unit * 0.009, 0, Math.PI * 2); ctx.fill()
  }
  const messageSizeFor = (direction: 'ltr' | 'rtl', scale: number) => unit * (direction === 'rtl' ? 0.041 : 0.035) * scale
  const familyForDirection = (direction: 'ltr' | 'rtl') => direction === 'rtl'
    ? (fonts[RTL_FONTS.includes(d.fontId) ? d.fontId : 'nastaliq'] || 'serif')
    : (fonts.body || 'Georgia, serif')
  const msgStyle = (d.bold ? '700 ' : '') + (d.italic ? 'italic ' : '')
  const availableHeight = brand?.enabled && (face === 'back' || face === 'insideRight') ? h * 0.18 : h * 0.29
  const messageTop = h * 0.51
  let fittedSize = unit * 0.035 * d.messageScale
  const fontFor = (direction: 'ltr' | 'rtl', scale: number) => msgStyle + messageSizeFor(direction, scale) + 'px ' + familyForDirection(direction)
  let messageLines = wrapMixedLines(ctx, d.message, maxWidth, direction => fontFor(direction, fittedSize / (unit * 0.035)))
  const lineHeight = (line: ScriptLine, scale: number) => messageSizeFor(line.direction, scale) * d.lineSpacing * (line.direction === 'rtl' ? 1.48 : 1.24)
  const messageHeight = (items: ScriptLine[], scale: number) => items.reduce((total, item) => total + lineHeight(item, scale), 0)
  for (let attempt = 0; attempt < 14 && messageHeight(messageLines, fittedSize / (unit * 0.035)) > availableHeight && fittedSize > unit * 0.019; attempt++) {
    fittedSize *= 0.91
    messageLines = wrapMixedLines(ctx, d.message, maxWidth, direction => fontFor(direction, fittedSize / (unit * 0.035)))
  }
  let currentY = messageTop
  for (const line of messageLines.slice(0, 12)) {
    const scale = fittedSize / (unit * 0.035)
    const size = messageSizeFor(line.direction, scale)
    ctx.direction = line.direction
    ctx.font = fontFor(line.direction, scale)
    ctx.fillStyle = defaultBody
    ctx.fillText(line.text, x, currentY, maxWidth)
    currentY += lineHeight(line, scale)
  }
  if (d.sender.trim() && !(brand?.enabled && (face === 'back' || face === 'insideRight'))) {
    ctx.direction = isRTL(d.sender) ? 'rtl' : 'ltr'
    ctx.font = '500 ' + (unit * 0.032) + 'px ' + fontName(d.fontId, fonts, d.sender)
    ctx.fillStyle = defaultTitle
    ctx.fillText(d.sender, x, h * 0.86, maxWidth)
  }
  if (d.border !== 'none') {
    ctx.strokeStyle = d.accent
    ctx.lineWidth = Math.max(1, unit * 0.002)
    const pad = unit * 0.045
    ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2)
    if (d.border === 'double' || d.border === 'gold') ctx.strokeRect(pad * 1.55, pad * 1.55, w - pad * 3.1, h - pad * 3.1)
    if (d.border === 'dotted') {
      for (let px = pad; px < w - pad; px += unit * 0.035) {
        ctx.beginPath(); ctx.arc(px, pad, unit * 0.003, 0, Math.PI * 2); ctx.arc(px, h - pad, unit * 0.003, 0, Math.PI * 2); ctx.fill()
      }
    }
  }
  if (brand?.enabled && brand.name.trim()) {
    const small = unit * 0.022
    ctx.font = '600 ' + small + 'px ' + (fonts.sans || 'Arial')
    ctx.fillStyle = dark ? 'rgba(255,255,255,.74)' : 'rgba(30,50,43,.78)'
    ctx.textAlign = 'center'
    ctx.fillText(brand.name, w * 0.5, h * 0.94, w * 0.72)
    if (brand.logo) {
      const logo = images.get('__brand-logo')
      if (logo && logo.complete && logo.naturalWidth && (face === 'back' || face === 'insideRight')) {
        const lw = unit * 0.1, lh = lw * logo.naturalHeight / logo.naturalWidth
        ctx.drawImage(logo, w * 0.13 - lw / 2, h * 0.12 - lh / 2, lw, lh)
      }
    }
    if (brand.tagline.trim()) {
      ctx.font = 'italic ' + (unit * 0.018) + 'px ' + (fonts.body || 'Georgia, serif')
      ctx.fillStyle = dark ? 'rgba(255,255,255,.62)' : 'rgba(30,50,43,.62)'
      ctx.fillText(brand.tagline, w * 0.5, h * 0.965, w * 0.7)
    }
    if (face === 'back' || face === 'insideRight') {
      const details = [brand.website, brand.email, brand.phone, brand.address].filter(Boolean)
      const detailsX = brand.qrEnabled ? w * 0.37 : w * 0.5
      const detailsWidth = brand.qrEnabled ? w * 0.55 : w * 0.68
      ctx.font = '500 ' + (unit * 0.0155) + 'px ' + (fonts.sans || 'Arial')
      ctx.fillStyle = dark ? 'rgba(255,255,255,.76)' : 'rgba(30,50,43,.78)'
      ctx.textAlign = 'center'
      details.slice(0, 4).forEach((detail, index) => ctx.fillText(detail, detailsX, h * (0.715 + index * 0.025), detailsWidth))
      if (brand.cta.trim()) {
        ctx.font = '700 ' + (unit * 0.019) + 'px ' + (fonts.sans || 'Arial')
        ctx.fillStyle = d.accent
        ctx.fillText(brand.cta, detailsX, h * 0.83, detailsWidth)
      }
    }
    if (brand.qrEnabled && (face === 'back' || face === 'insideRight')) {
      const qr = images.get('__brand-qr')
      if (qr && qr.complete && qr.naturalWidth) {
        const q = unit * 0.105
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(w * 0.79 - q * 0.58, h * 0.73 - q * 0.58, q * 1.16, q * 1.16)
        ctx.drawImage(qr, w * 0.79 - q / 2, h * 0.73 - q / 2, q, q)
      }
    }
  }
  ctx.restore()
  for (const layer of d.layers) {
    const x = layer.x * w, y = layer.y * h, lw = layer.w * w, lh = layer.h * h
    ctx.save(); ctx.globalAlpha = layer.opacity; ctx.translate(x + lw / 2, y + lh / 2); ctx.rotate(layer.rotation * Math.PI / 180)
    if (layer.kind === 'shape' && layer.shape) {
      drawShapeCanvas(ctx, layer.shape, lw, lh, layer.color, layer.stroke ?? 'none', (layer.strokeWidth ?? 0) / 100 * lw)
    } else if ((layer.kind === 'photo' || (layer.kind === 'sticker' && layer.src)) && layer.src) {
      const img = images.get(layer.id)
      if (img && img.complete && img.naturalWidth) {
        if (layer.frame === 'circle') { ctx.beginPath(); ctx.arc(0, 0, Math.min(lw, lh) / 2, 0, Math.PI * 2); ctx.clip() }
        else if (layer.frame === 'rounded') { roundRect(ctx, -lw / 2, -lh / 2, lw, lh, Math.min(lw, lh) * 0.1); ctx.clip() }
        const scale = Math.max(lw / img.naturalWidth, lh / img.naturalHeight)
        const dw = img.naturalWidth * scale, dh = img.naturalHeight * scale
        ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh)
        if (layer.kind === 'photo' && layer.frame !== 'none') { ctx.strokeStyle = d.accent; ctx.lineWidth = unit * 0.006; ctx.strokeRect(-lw / 2, -lh / 2, lw, lh) }
      }
    } else if (layer.kind === 'sticker') {
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = (Math.min(lw, lh) * 0.76) + 'px "Apple Color Emoji","Segoe UI Emoji",sans-serif'
      ctx.fillText(layer.emoji || '✦', 0, 0)
    } else if (layer.kind === 'text') {
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = layer.color; ctx.font = '600 ' + (lh * 0.68) + 'px ' + (fonts.sans || 'Arial')
      ctx.fillText(layer.text || 'Your text', 0, 0, lw)
    }
    ctx.restore()
  }
  const watermark = watermarkValueOf(d)
  if (d.watermarkOn && hasWatermark(watermark)) {
    ctx.save(); ctx.globalAlpha = Math.min(1, Math.max(0, watermark.opacity / 100))
    ctx.translate(watermark.x / 100 * w, watermark.y / 100 * h)
    ctx.rotate(watermark.rotation * Math.PI / 180)
    ctx.scale(watermark.scale, watermark.scale)
    if (watermark.type === 'image') {
      const img = images.get('__watermark-' + face)
      if (img && img.complete && img.naturalWidth) {
        const box = unit * 0.24
        const fit = Math.min(box / img.naturalWidth, box / img.naturalHeight)
        ctx.drawImage(img, -img.naturalWidth * fit / 2, -img.naturalHeight * fit / 2, img.naturalWidth * fit, img.naturalHeight * fit)
      }
    } else {
      ctx.font = '600 ' + (unit * 0.026) + 'px ' + (fonts.sans || 'Arial')
      ctx.fillStyle = dark ? '#ffffff' : '#172b3c'
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
      ctx.fillText(watermark.text.trim(), 0, 0)
    }
    ctx.restore()
  }
}
function imageFromUrl(src: string, cache: Map<string, HTMLImageElement>, key: string, onLoad?: () => void) {
  if (!src) return
  // Notify only after decode: a 'complete' image can still paint blank on the
  // first drawImage, which made stickers appear only after the next click.
  const notify = (img: HTMLImageElement) => {
    if (img.decode) img.decode().then(() => onLoad?.()).catch(() => onLoad?.())
    else onLoad?.()
  }
  const current = cache.get(key)
  if (current && current.dataset.source === src) {
    if (current.complete && current.naturalWidth) notify(current)
    else current.addEventListener('load', () => notify(current), { once: true })
    return
  }
  const img = new Image()
  img.dataset.source = src
  img.onload = () => notify(img)
  img.onerror = () => { if (cache.get(key) === img) cache.delete(key) }
  cache.set(key, img)
  img.src = src
}
function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h))
  return c
}
function drawArtworkWithBleed(
  target: CanvasRenderingContext2D,
  artwork: HTMLCanvasElement,
  x: number, y: number,
  bleedLeft: number, bleedTop: number, bleedRight: number, bleedBottom: number
) {
  const w = artwork.width, h = artwork.height
  target.drawImage(artwork, x, y)
  if (bleedTop > 0) target.drawImage(artwork, 0, 0, w, 1, x, y - bleedTop, w, bleedTop)
  if (bleedBottom > 0) target.drawImage(artwork, 0, h - 1, w, 1, x, y + h, w, bleedBottom)
  if (bleedLeft > 0) target.drawImage(artwork, 0, 0, 1, h, x - bleedLeft, y, bleedLeft, h)
  if (bleedRight > 0) target.drawImage(artwork, w - 1, 0, 1, h, x + w, y, bleedRight, h)
  if (bleedLeft > 0 && bleedTop > 0) target.drawImage(artwork, 0, 0, 1, 1, x - bleedLeft, y - bleedTop, bleedLeft, bleedTop)
  if (bleedRight > 0 && bleedTop > 0) target.drawImage(artwork, w - 1, 0, 1, 1, x + w, y - bleedTop, bleedRight, bleedTop)
  if (bleedLeft > 0 && bleedBottom > 0) target.drawImage(artwork, 0, h - 1, 1, 1, x - bleedLeft, y + h, bleedLeft, bleedBottom)
  if (bleedRight > 0 && bleedBottom > 0) target.drawImage(artwork, w - 1, h - 1, 1, 1, x + w, y + h, bleedRight, bleedBottom)
}
function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
function canvasBlob(canvas: HTMLCanvasElement, type = 'image/png', quality = 0.94): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('The browser could not create this image.')), type, quality))
}
function faceName(k: FaceKey, mode: StudioMode = 'trifold') {
  if (mode === 'card') return k === 'back' ? 'Back' : 'Front'
  return FACE_META[k].label
}
function makeFaceCanvas(
  project: Project, face: FaceKey, occasion: Occasion, fonts: StudioFonts,
  images: Map<string, HTMLImageElement>, width: number, height: number, time = 0
) {
  const canvas = makeCanvas(width, height)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas rendering is not supported in this browser.')
  drawDesign(ctx, canvas.width, canvas.height, project.faces[face], occasion, fonts, images, time, project.brand, face)
  return canvas
}
function drawTriSheet(
  project: Project, inside: boolean, occasion: Occasion, fonts: StudioFonts,
  images: Map<string, HTMLImageElement>, w: number, h: number, guides = false
) {
  const c = makeCanvas(w, h)
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('Canvas rendering is not supported in this browser.')
  const panels = inside ? TRI_INSIDE : TRI_OUTSIDE
  const paper = PRINT_SIZES[project.print.paper]
  const paperWidth = isLandscapePaper(project.print.paper) ? paper.w : paper.h
  const paperHeight = isLandscapePaper(project.print.paper) ? paper.h : paper.w
  const bleedIn = project.print.bleed / 25.4
  const bleedX = Math.round(w * bleedIn / (paperWidth + bleedIn * 2))
  const bleedY = Math.round(h * bleedIn / (paperHeight + bleedIn * 2))
  const availableW = w - bleedX * 2
  const trimH = h - bleedY * 2
  const panelW = availableW / 3
  const tuckW = panelW * 0.965
  const expandedW = (availableW - tuckW) / 2
  const widths = inside ? [panelW, panelW, panelW] : [tuckW, expandedW, expandedW]
  let x = bleedX
  panels.forEach((face, index) => {
    const pw = widths[index]
    const artwork = makeCanvas(pw, trimH)
    const panelCtx = artwork.getContext('2d')
    if (!panelCtx) return
    drawDesign(panelCtx, pw, trimH, project.faces[face], occasion, fonts, images, 0, project.brand, face)
    drawArtworkWithBleed(ctx, artwork, x, bleedY, index === 0 ? bleedX : 0, bleedY, index === 2 ? bleedX : 0, bleedY)
    x += pw
  })
  if (guides) {
    ctx.save()
    ctx.strokeStyle = 'rgba(20,30,40,.72)'; ctx.lineWidth = Math.max(1, w / 1800); ctx.setLineDash([w * 0.006, w * 0.004])
    ctx.beginPath()
    ctx.moveTo(bleedX + widths[0], bleedY * 0.4); ctx.lineTo(bleedX + widths[0], h - bleedY * 0.4)
    ctx.moveTo(bleedX + widths[0] + widths[1], bleedY * 0.4); ctx.lineTo(bleedX + widths[0] + widths[1], h - bleedY * 0.4)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.strokeStyle = '#fff'; ctx.lineWidth = Math.max(1, w / 1200)
    ctx.strokeRect(bleedX, bleedY, availableW, trimH)
    const safeX = Math.max(bleedX + 4, Math.round(w * (project.print.safeMargin / 25.4) / paperWidth))
    const safeY = Math.max(bleedY + 4, Math.round(h * (project.print.safeMargin / 25.4) / paperHeight))
    ctx.strokeStyle = 'rgba(255,255,255,.62)'; ctx.lineWidth = Math.max(1, w / 2500); ctx.setLineDash([w * 0.003, w * 0.004])
    let panelX = bleedX
    widths.forEach(pw => {
      ctx.strokeRect(panelX + safeX, bleedY + safeY, pw - safeX * 2, trimH - safeY * 2)
      panelX += pw
    })
    ctx.restore()
  }
  return c
}
export function PremiumGreetingStudio({ occasion, fonts }: { occasion: Occasion; fonts: StudioFonts }) {
  // All greeting occasions (Christmas/Ramzan/Eid) use the Letterhead-standard
  // no-scroll app studio approved by the owner 2026-12-25.
  const isAppStudio = true
  const theme = OCCASION_THEME[occasion]
  const storageKey = 'digitalivez-premium-studio-' + occasion + '-v1'
  const [project, setProject] = useState<Project>(() => createProject(occasion))
  const [tab, setTab] = useState<'design' | 'content' | 'elements' | 'brand' | 'print' | 'share'>('design')
  const [activePanel, setActivePanel] = useState<'templates' | 'design' | 'content' | 'elements' | 'brand' | 'print' | 'share' | null>(null)
  const [panelExpanded, setPanelExpanded] = useState(false)
  const [appOpen, setAppOpen] = useState(false)
  // Owner 2026-12-25: app view is the default on mobile only; Close app returns to the page/SEO content. Desktop unchanged.
  // Owner 2026-12-26: mobile App view starts with all control windows CLOSED
  // (preview + bottom rail only); tapping a rail option opens it. Desktop unchanged.
  useEffect(() => { if (window.matchMedia('(max-width: 900px)').matches) { setAppOpen(true); } }, [])
  const [previewCollapsed, setPreviewCollapsed] = useState(false)
  useMobileAppShell(appOpen, activePanel, '.greeting-floating-panel')
  const appSteps = ['templates', 'design', 'content', 'elements', 'brand', 'print', 'share'] as const
  const appStepLabels: Record<string, string> = { templates: 'Templates', design: 'Design', content: 'Content', elements: 'Elements', brand: 'Business', print: 'Export', share: 'Share & Send' }
  const appStepIndex = Math.max(0, appSteps.indexOf((activePanel || 'templates') as typeof appSteps[number]))
  const goAppStep = (dir: number) => { const next = appSteps[Math.min(appSteps.length - 1, Math.max(0, appStepIndex + dir))]; setPanelExpanded(false); setActivePanel(next); if (next !== 'templates') setTab(next) }
  const [preview, setPreview] = useState(false)
  const [fullPreview, setFullPreview] = useState(false)
  const [fullPreviewImage, setFullPreviewImage] = useState('')
  const [fullPreviewBackground, setFullPreviewBackground] = useState<'checkerboard' | 'white' | 'contrast'>('contrast')
  const [fullPreviewZoom, setFullPreviewZoom] = useState(100)
  const [animate, setAnimate] = useState(false)
  const [busy, setBusy] = useState(false)
  const progressRef = useProgressAutoScroll(busy)
  // Processing auto-scroll (owner 2026-12-27): expand the window on
  // mobile when an export/render starts so the progress banner (scrolled
  // into view by useProgressAutoScroll) is fully visible.
  const wasBusyRef = useRef(false)
  useEffect(() => {
    if (busy && !wasBusyRef.current && window.matchMedia('(max-width: 900px)').matches) setPanelExpanded(true)
    wasBusyRef.current = busy
  }, [busy])
  const [status, setStatus] = useState('')
  const [stickerList, setStickerList] = useState<Sticker[]>([])
  const [stickerSearch, setStickerSearch] = useState('')
  const [stickerCategory, setStickerCategory] = useState('All')
  const [greetingCategory, setGreetingCategory] = useState('All')
  const [selectedLayer, setSelectedLayer] = useState<string | null>(null)
  // Dotted centre/middle guides shown only while a layer is being dragged
  // into alignment; cleared on release so they never reach exports.
  const [dragGuides, setDragGuides] = useState<{ face: FaceKey; center: boolean; middle: boolean } | null>(null)
  const [qrData, setQrData] = useState('')
  const [showPrintHelp, setShowPrintHelp] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const canvasWrapRef = useRef<HTMLDivElement>(null)
  const [canvasBox, setCanvasBox] = useState({ x: 0, y: 0, w: 0, h: 0 })
  const [wrapBox, setWrapBox] = useState({ w: 0, h: 0 })
  const imagesRef = useRef(new Map<string, HTMLImageElement>())
  // Always redraw with the latest project: image-load callbacks registered
  // before a sticker was added must not paint the stale pre-add project.
  const drawPreviewRef = useRef<() => void>(() => {})
  const redrawPreview = useCallback(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => drawPreviewRef.current()))
  }, [])
  const historyRef = useRef<{ past: string[]; future: string[] }>({ past: [], future: [] })
  // Pre-blank design, stashed when Blank is applied so choosing a theme
  // afterwards restores the text/elements instead of only the theme.
  const preBlankRef = useRef<Project | null>(null)
  const dragRef = useRef<{ face: FaceKey; id: string; mode: 'move' | 'resize' | 'rotate'; x: number; y: number; w: number; h: number; startX: number; startY: number; project: Project } | null>(null)
  useEffect(() => {
    const wrap = canvasWrapRef.current
    const canvas = canvasRef.current
    if (!wrap || !canvas) return
    const measure = () => {
      const wr = wrap.getBoundingClientRect()
      setWrapBox(prev => Math.abs(prev.w - wr.width) < 0.5 && Math.abs(prev.h - wr.height) < 0.5 ? prev : { w: wr.width, h: wr.height })
      const cr = canvas.getBoundingClientRect()
      setCanvasBox(prev => {
        const next = { x: cr.left - wr.left, y: cr.top - wr.top, w: cr.width, h: cr.height }
        return Math.abs(prev.x - next.x) < 0.5 && Math.abs(prev.y - next.y) < 0.5 && Math.abs(prev.w - next.w) < 0.5 && Math.abs(prev.h - next.h) < 0.5 ? prev : next
      })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(wrap); observer.observe(canvas)
    window.addEventListener('resize', measure)
    return () => { observer.disconnect(); window.removeEventListener('resize', measure) }
  }, [project.mode, project.size, activePanel, panelExpanded])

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
      if (target.closest('.greeting-floating-panel, .greeting-tool-launchers, .greeting-preview-column, .greeting-navigation-row, .doc-app-toggle, .doc-preview-toggle, .studio-app-step-nav')) return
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
  const design = project.faces[project.activeFace]
  const availableTemplates = TEMPLATE_PRESETS.filter(item => occasion === 'new-year' ? item.id === 'blank' || Boolean(item.occasions?.includes(occasion)) : !item.occasions || item.occasions.includes(occasion)).sort((a, b) => isAppStudio ? Number(b.id === 'blank') - Number(a.id === 'blank') : 0)
  const currentSize = CARD_SIZES[project.size]
  const selectedPaper = PRINT_SIZES[project.print.paper]
  const triFoldAspect = isLandscapePaper(project.print.paper) ? selectedPaper.w / selectedPaper.h : selectedPaper.h / selectedPaper.w
    const cardAspect = project.mode === 'trifold' ? triFoldAspect : currentSize.w / currentSize.h
  // Exact-aspect display size measured in JS: CSS container-unit formulas plus
  // legacy max-height clamps stretched the desktop editor canvas (QA5).
  const canvasDisplayW = wrapBox.w > 0 && wrapBox.h > 0 ? Math.max(1, Math.min(wrapBox.w, wrapBox.h * cardAspect)) : 0
  const canvasDisplayH = canvasDisplayW > 0 ? canvasDisplayW / cardAspect : 0
  const sheetInside = project.activeFace === 'insideLeft' || project.activeFace === 'insideCenter' || project.activeFace === 'insideRight'
  const currentSheet = sheetInside ? TRI_INSIDE : TRI_OUTSIDE
  const sheetIsBlank = currentSheet.every(face => project.faces[face].template === 'blank')
  const availableGreetings = useMemo(() => {
    const all = GREETINGS[occasion]
    const eidKind = design.headline.toLowerCase().includes('adha') ? 'adha' : 'fitr'
    if (occasion !== 'eid') return all
    return all.filter(item => !item.kind || item.kind === eidKind)
  }, [occasion, design.headline])
  const filteredGreetings = availableGreetings.filter(item => greetingCategory === 'All' || item.category === greetingCategory)
  const isAdha = occasion === 'eid' && design.headline.toLowerCase().includes('adha')
  const occasionEmoji = EMOJI_STICKERS.filter(s => s.cat !== 'Christmas' || occasion === 'christmas').filter(s => s.cat !== 'Ramzan' || occasion === 'ramzan' || occasion === 'eid').filter(s => s.cat !== 'New Year' || occasion === 'new-year')
  const stickerCategories = ['All', ...Array.from(new Set([...occasionEmoji.map(s => s.cat), ...stickerList.map(s => s.cat)]))]
  const filteredStickers = [
    ...stickerList.filter(s => stickerCategory === 'All' || stickerCategory === s.cat).filter(s => !stickerSearch || s.name.toLowerCase().includes(stickerSearch.toLowerCase())).map(s => ({ id: s.id, name: s.name, cat: s.cat, emoji: '', src: s.src, ar: (s as any).ar as number | undefined })),
    ...occasionEmoji.filter(s => stickerCategory === 'All' || s.cat === stickerCategory).filter(s => !stickerSearch || s.name.toLowerCase().includes(stickerSearch.toLowerCase())).map(s => ({ id: s.name, name: s.name, cat: s.cat, emoji: s.emoji, src: undefined as string | undefined, ar: undefined as number | undefined })),
  ]

  const snapshot = useCallback(() => JSON.stringify(project), [project])
  const commit = useCallback((next: Project | ((p: Project) => Project), record = true) => {
    if (record) {
      historyRef.current.past.push(snapshot())
      if (historyRef.current.past.length > 50) historyRef.current.past.shift()
      historyRef.current.future = []
    }
    setProject(old => typeof next === 'function' ? (next as (p: Project) => Project)(old) : next)
  }, [snapshot])
  const patchDesign = (patch: Partial<Design>, record = false, face = project.activeFace) => {
    if (record) { historyRef.current.past.push(snapshot()); historyRef.current.future = [] }
    setProject(old => ({ ...old, faces: { ...old.faces, [face]: { ...old.faces[face], ...patch } } }))
  }
  const patchBrand = (patch: Partial<Brand>) => setProject(old => ({ ...old, brand: { ...old.brand, ...patch } }))
  const patchPrint = (patch: Partial<PrintOptions>) => setProject(old => ({ ...old, print: { ...old.print, ...patch } }))
  const setActiveFace = (face: FaceKey) => { setSelectedLayer(null); setProject(old => ({ ...old, activeFace: face })) }
  const undo = () => {
    const previous = historyRef.current.past.pop()
    if (!previous) return
    historyRef.current.future.push(snapshot())
    try { setProject(JSON.parse(previous)) } catch { setStatus('Could not restore that edit.') }
  }
  const redo = () => {
    const next = historyRef.current.future.pop()
    if (!next) return
    historyRef.current.past.push(snapshot())
    try { setProject(JSON.parse(next)) } catch { setStatus('Could not restore that edit.') }
  }
  const projectHasContent = (value: Project) =>
    (['front', 'back', 'flap', 'insideLeft', 'insideCenter', 'insideRight'] as FaceKey[]).some(k => {
      const face = value.faces[k]
      return Boolean(face && (face.recipient.trim() || face.headline.trim() || face.message.trim() || face.sender.trim() || face.layers.length || face.watermark.trim() || face.watermarkImage))
    }) || Boolean(value.brand.enabled && (value.brand.name.trim() || value.brand.logo))
  const stashBeforeBlank = () => {
    // Never overwrite the stash with an already-blank design.
    if (projectHasContent(project)) preBlankRef.current = JSON.parse(snapshot()) as Project
  }
  const applyTemplate = (id: string) => {
    const preset = TEMPLATE_PRESETS.find(t => t.id === id)
    if (!preset) return
    if (id === 'blank') {
      stashBeforeBlank()
      historyRef.current.past.push(snapshot()); historyRef.current.future = []
      setProject(old => blankProject(old)); setSelectedLayer(null)
      setStatus('Blank canvas ready on every side and panel. Add your text in Content, colours in Design, and stickers or a photo in Stickers. Undo restores your previous design.')
      return
    }
    const themePatch: Partial<Design> = { template: id, backgroundA: preset.a, backgroundB: preset.b, accent: preset.accent, headlineColor: preset.title, textColor: preset.text, border: ['pearl', 'minimal', 'botanical', 'minimal-pearl-ny', 'soft-sunrise', 'urdu-calligraphy-pearl'].includes(id) ? 'thin' : 'double' }
    if (!projectHasContent(project)) {
      // Blank -> theme: bring back the stashed text/elements on every face
      // (or the default content when there is no stash, e.g. a fresh load
      // restored as blank), with the newly chosen theme applied throughout,
      // since Blank cleared every face. Mode/size/print/active face and,
      // in the no-stash case, brand details stay as they are now.
      const stash = preBlankRef.current
      preBlankRef.current = null
      const base = stash ?? createProject(occasion)
      const faces = {} as Record<FaceKey, Design>
      ;(['front', 'back', 'flap', 'insideLeft', 'insideCenter', 'insideRight'] as FaceKey[]).forEach(k => { faces[k] = { ...(base.faces[k] ?? defaultDesign(occasion, k)), ...themePatch } })
      historyRef.current.past.push(snapshot()); historyRef.current.future = []
      setProject(old => ({ ...old, faces, brand: stash ? stash.brand : old.brand }))
      setSelectedLayer(null); redrawPreview()
      setStatus(preset.name + (stash ? ' applied and your previous text and elements were restored.' : ' applied with the default greeting content.'))
      return
    }
    preBlankRef.current = null
    patchDesign(themePatch, true)
    setStatus(preset.name + ' applied to ' + faceName(project.activeFace, project.mode).toLowerCase() + '.')
  }
  const patchEveryFace = (key: keyof Design, value: string) => {
    historyRef.current.past.push(snapshot())
    setProject(old => {
      const faces = { ...old.faces } as Record<FaceKey, Design>
      ;(['front', 'back', 'flap', 'insideLeft', 'insideCenter', 'insideRight'] as FaceKey[]).forEach(k => { faces[k] = { ...faces[k], [key]: value } as Design })
      return { ...old, faces }
    })
  }
  const faceAspect = () => project.mode === 'trifold' ? triFoldAspect / 3 : currentSize.w / currentSize.h
  const addSticker = (sticker: { name: string; emoji: string; src?: string; ar?: number }) => {
    const ar = sticker.ar && sticker.ar > 0 ? sticker.ar : 1
    // Layer w/h are fractions of panel width/height, so convert through panel aspect
    // or a square sticker renders stretched tall on a narrow tri-fold panel.
    const aspect = faceAspect()
    let w = 0.34
    let h = (w * aspect) / ar
    if (h > 0.34) { h = 0.34; w = (h * ar) / aspect }
    const layer: Layer = {
      id: uid(), kind: 'sticker', name: sticker.name, emoji: sticker.emoji, src: sticker.src,
      x: 0.5 - w / 2, y: 0.62 - h / 2, w, h, rotation: 0, opacity: 1, color: design.accent, frame: 'none'
    }
    patchDesign({ layers: [...design.layers, layer] }, true)
    if (sticker.src) imageFromUrl(sticker.src, imagesRef.current, layer.id, redrawPreview)
    setSelectedLayer(layer.id); redrawPreview()
    setStatus(sticker.name + ' added to ' + faceName(project.activeFace, project.mode) + '. Drag it on the card, or tap the cross on it to delete.')
  }
  const addShape = (shape: ShapeKind, label: string) => {
    const aspect = faceAspect()
    // Lines and arrows start wide and short; other shapes start square
    // (in panel pixels, via the aspect conversion stickers use).
    const wide = shape === 'line' || shape === 'arrow' || shape === 'rectangle' || shape === 'rounded'
    let w = wide ? 0.52 : 0.3
    let h = (w * aspect) / (wide ? 3.2 : 1)
    if (shape === 'line') h = Math.max(0.035, h)
    if (h > 0.4) { h = 0.4; w = (h * (wide ? 3.2 : 1)) / aspect }
    const layer: Layer = {
      id: uid(), kind: 'shape', name: label + ' shape', shape,
      x: 0.5 - w / 2, y: 0.5 - h / 2, w, h, rotation: 0, opacity: 1,
      color: design.accent, stroke: shape === 'line' ? design.accent : 'none',
      strokeWidth: shape === 'line' ? 5 : 4,
    }
    patchDesign({ layers: [...design.layers, layer] }, true)
    setSelectedLayer(layer.id); redrawPreview()
    setStatus(label + ' shape added to ' + faceName(project.activeFace, project.mode) + '. Drag it on the card; use the handles to resize, rotate, copy or delete, and the panel for fill, outline and opacity.')
  }
  const addTextLayer = () => {
    const layer: Layer = { id: uid(), kind: 'text', name: 'Text element', text: 'Your custom text', x: 0.14, y: 0.69, w: 0.72, h: 0.06, rotation: 0, opacity: 1, color: design.headlineColor }
    patchDesign({ layers: [...design.layers, layer] }, true); setSelectedLayer(layer.id)
  }
  const addPhoto = (file?: File) => {
    if (!file) return
    if (!file.type.startsWith('image/')) { setStatus('Please choose an image file.'); return }
    if (file.size > 12 * 1024 * 1024) { setStatus('Choose an image smaller than 12 MB for reliable browser editing.'); return }
    const reader = new FileReader()
    reader.onload = () => {
      const src = String(reader.result || '')
      const probe = new Image()
      probe.onload = () => {
        const ar = probe.naturalWidth / Math.max(1, probe.naturalHeight)
        const aspect = faceAspect()
        let w = 0.52
        let h = (w * aspect) / ar
        if (h > 0.52) { h = 0.52; w = (h * ar) / aspect }
        const layer: Layer = { id: uid(), kind: 'photo', name: file.name, src, x: 0.5 - w / 2, y: 0.6 - h / 2, w, h, rotation: 0, opacity: 1, color: design.accent, frame: 'rounded' }
        patchDesign({ layers: [...design.layers, layer] }, true)
        imageFromUrl(src, imagesRef.current, layer.id, redrawPreview)
        setSelectedLayer(layer.id); setStatus('Photo added. It stays in this browser draft.')
      }
      probe.onerror = () => setStatus('The selected image could not be read.')
      probe.src = src
    }
    reader.onerror = () => setStatus('The selected image could not be read.')
    reader.readAsDataURL(file)
  }
  const updateLayer = (patch: Partial<Layer>) => {
    if (!selectedLayer) return
    patchDesign({ layers: design.layers.map(layer => layer.id === selectedLayer ? { ...layer, ...patch } : layer) }, false)
  }
  const deleteLayer = (id: string) => {
    patchDesign({ layers: design.layers.filter(layer => layer.id !== id) }, true)
    if (selectedLayer === id) setSelectedLayer(null)
  }
  const duplicateLayer = (layer: Layer) => {
    const copy = { ...layer, id: uid(), name: layer.name + ' copy', x: Math.min(0.88, layer.x + 0.05), y: Math.min(0.88, layer.y + 0.05) }
    patchDesign({ layers: [...design.layers, copy] }, true)
    if (copy.src) imageFromUrl(copy.src, imagesRef.current, copy.id, redrawPreview)
    setSelectedLayer(copy.id); redrawPreview()
  }

  const moveLayer = (id: string, direction: 1 | -1) => {
    const index = design.layers.findIndex(layer => layer.id === id)
    const target = index + direction
    if (index < 0 || target < 0 || target >= design.layers.length) return
    const layers = [...design.layers]
    const [item] = layers.splice(index, 1)
    layers.splice(target, 0, item)
    patchDesign({ layers }, true)
  }
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey)
      if (raw) {
        const saved = JSON.parse(raw) as Project
        if (saved && saved.faces && saved.faces.front) setProject({ ...createProject(occasion), ...saved, faces: { ...createProject(occasion).faces, ...saved.faces } })
      }
    } catch { /* keep a clean blank project */ }
    let live = true
    const load = async () => {
      try {
        if (occasion === 'christmas') {
          const m = await import('./christmas-stickers')
          if (live) setStickerList((m as any).STICKER_DEFS || [])
        } else if (occasion === 'ramzan') {
          const m = await import('./ramzan-assets')
          if (live) setStickerList((m as any).STICKER_DEFS || [])
        } else if (occasion === 'new-year') {
          const m = await import('./new-year-assets')
          if (live) setStickerList((m as any).STICKER_DEFS || [])
        } else {
          const m = await import('./eid-assets')
          if (live) setStickerList((m as any).STICKER_DEFS || [])
        }
      } catch { /* emoji sticker collection remains available */ }
    }
    load()
    return () => { live = false }
  }, [occasion, storageKey])
  useEffect(() => {
    const id = window.setTimeout(() => {
      try { localStorage.setItem(storageKey, JSON.stringify(project)) }
      catch { setStatus('Draft is open, but this browser could not save all image data. Export the project file to keep a backup.') }
    }, 700)
    return () => window.clearTimeout(id)
  }, [project, storageKey])
  useEffect(() => {
    for (const sticker of stickerList) {
      if (sticker.src) imageFromUrl(sticker.src, imagesRef.current, '__preload-' + sticker.id, redrawPreview)
    }
  }, [stickerList, redrawPreview])
  useEffect(() => {
    const logo = project.brand.logo
    if (logo) imageFromUrl(logo, imagesRef.current, '__brand-logo', redrawPreview)
  }, [project.brand.logo])
  useEffect(() => {
    const allFaces = Object.values(project.faces) as Design[]
    for (const [faceKey, face] of Object.entries(project.faces) as [FaceKey, Design][]) {
      if (face.watermarkImage) imageFromUrl(face.watermarkImage, imagesRef.current, '__watermark-' + faceKey, redrawPreview)
    }
    for (const face of allFaces) {
      for (const layer of face.layers) {
        if (layer.src) imageFromUrl(layer.src, imagesRef.current, layer.id, redrawPreview)
      }
    }
  }, [project.faces])
  useEffect(() => {
    if (!project.brand.qrEnabled || !project.brand.website) { setQrData(''); return }
    let live = true
    const build = async () => {
      try {
        const module = await import('qr-code-styling')
        const QR = (module as any).default
        const qr = new QR({
          width: 420, height: 420, type: 'canvas', data: project.brand.website,
          margin: 8, dotsOptions: { color: theme.accent, type: 'rounded' },
          backgroundOptions: { color: '#ffffff' },
          cornersSquareOptions: { color: theme.backgroundA, type: 'extra-rounded' },
        })
        const blob = await qr.getRawData('png')
        if (blob && live) {
          const reader = new FileReader()
          reader.onload = () => {
            const src = String(reader.result || '')
            setQrData(src)
            imageFromUrl(src, imagesRef.current, '__brand-qr', redrawPreview)
          }
          reader.readAsDataURL(blob)
        }
      } catch { if (live) setStatus('QR code could not be generated in this browser. Your printed website details remain available.') }
    }
    build()
    return () => { live = false }
  }, [project.brand.qrEnabled, project.brand.website, theme.accent, theme.backgroundA])

  const drawDragGuides = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => {
    if (!dragGuides || preview || !isAppStudio) return
    const cx = x + w / 2, cy = y + h / 2
    ctx.save()
    ctx.lineCap = 'round'
    const line = (vertical: boolean) => {
      // White halo under a blue dotted line stays visible on light and dark cards.
      for (const [color, width] of [['rgba(255,255,255,.9)', 5], ['#2563eb', 2.5]] as const) {
        ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash([0.1, 9])
        ctx.beginPath()
        if (vertical) { ctx.moveTo(cx, y); ctx.lineTo(cx, y + h) } else { ctx.moveTo(x, cy); ctx.lineTo(x + w, cy) }
        ctx.stroke()
      }
    }
    if (dragGuides.center) line(true)
    if (dragGuides.middle) line(false)
    ctx.setLineDash([])
    ctx.font = '700 13px Arial, sans-serif'
    const label = (text: string, lx: number, ly: number) => {
      const tw = ctx.measureText(text).width + 14
      ctx.fillStyle = '#2563eb'
      ctx.beginPath(); ctx.roundRect(Math.min(Math.max(lx, x + 4), x + w - tw - 4), Math.min(Math.max(ly, y + 4), y + h - 24), tw, 20, 10); ctx.fill()
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
      ctx.fillText(text, Math.min(Math.max(lx, x + 4), x + w - tw - 4) + tw / 2, Math.min(Math.max(ly, y + 4), y + h - 24) + 10)
    }
    if (dragGuides.center) label('CENTER', cx - 38, y + 8)
    if (dragGuides.middle) label('MIDDLE', x + 8, cy - 26)
    if (dragGuides.center && dragGuides.middle) {
      ctx.fillStyle = '#2563eb'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2
      ctx.beginPath(); ctx.arc(cx, cy, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    }
    ctx.restore()
  }
  const drawPreview = () => {
    const canvas = canvasRef.current
    if (!canvas) return
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    if (project.mode === 'trifold') {
      const rectW = 1440, rectH = Math.round(rectW / triFoldAspect)
      canvas.width = rectW * dpr; canvas.height = rectH * dpr
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.scale(dpr, dpr)
      const sheet = drawTriSheet(project, sheetInside, occasion, fonts, imagesRef.current, rectW, rectH, project.print.foldGuides)
      ctx.drawImage(sheet, 0, 0, rectW, rectH)
      ctx.save()
      const fractions = sheetInside ? [1 / 3, 1 / 3, 1 / 3] : (() => { const tuck = (1 / 3) * 0.965; const expanded = (1 - tuck) / 2; return [tuck, expanded, expanded] })()
      const activeIndex = currentSheet.indexOf(project.activeFace)
      const cellW = fractions[activeIndex] * rectW
      const cellX = fractions.slice(0, activeIndex).reduce((a, b) => a + b, 0) * rectW
      ctx.strokeStyle = '#e8c77f'; ctx.lineWidth = 3; ctx.strokeRect(cellX + 2, 2, cellW - 4, rectH - 4)
      ctx.restore()
      if (!preview && selectedLayer) {
        const selected = design.layers.find(layer => layer.id === selectedLayer)
        if (selected) {
          ctx.save(); ctx.strokeStyle = '#2563eb'; ctx.lineWidth = 2.5; ctx.setLineDash([8, 5])
          ctx.translate(cellX + (selected.x + selected.w / 2) * cellW, (selected.y + selected.h / 2) * rectH)
          ctx.rotate(selected.rotation * Math.PI / 180)
          ctx.strokeRect(-selected.w * cellW / 2, -selected.h * rectH / 2, selected.w * cellW, selected.h * rectH)
          ctx.setLineDash([]); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#142338'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(selected.w * cellW / 2, selected.h * rectH / 2, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore()
        }
      }
      if (dragGuides && dragGuides.face === project.activeFace) drawDragGuides(ctx, cellX, 0, cellW, rectH)
    } else {
      const canvasW = currentSize.w, canvasH = currentSize.h
      const scale = Math.min(1, 1600 / Math.max(canvasW, canvasH))
      canvas.width = Math.round(canvasW * scale * dpr); canvas.height = Math.round(canvasH * scale * dpr)
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      ctx.scale(dpr, dpr)
      const designCanvas = makeFaceCanvas(project, project.activeFace, occasion, fonts, imagesRef.current, Math.round(canvasW * scale), Math.round(canvasH * scale))
      ctx.drawImage(designCanvas, 0, 0)
      if (!preview && selectedLayer) {
        const selected = design.layers.find(layer => layer.id === selectedLayer)
        if (selected) {
          const x = selected.x * designCanvas.width, y = selected.y * designCanvas.height
          const w = selected.w * designCanvas.width, h = selected.h * designCanvas.height
          ctx.save()
          ctx.strokeStyle = '#2563eb'; ctx.lineWidth = Math.max(2, designCanvas.width * 0.0025); ctx.setLineDash([designCanvas.width * 0.008, designCanvas.width * 0.005])
          ctx.translate(x + w / 2, y + h / 2); ctx.rotate(selected.rotation * Math.PI / 180)
          ctx.strokeRect(-w / 2, -h / 2, w, h); ctx.setLineDash([])
          ctx.fillStyle = '#fff'; ctx.strokeStyle = '#142338'; ctx.lineWidth = Math.max(2, designCanvas.width * 0.003)
          ctx.beginPath(); ctx.arc(w / 2, h / 2, Math.max(9, designCanvas.width * 0.014), 0, Math.PI * 2); ctx.fill(); ctx.stroke()
          ctx.restore()
        }
      }
      if (!preview) {
        const printDim = cardPrintDimensions(project)
        const safePxX = designCanvas.width * project.print.safeMargin / (printDim.w * 25.4)
        const safePxY = designCanvas.height * project.print.safeMargin / (printDim.h * 25.4)
        ctx.save(); ctx.strokeStyle = 'rgba(255,255,255,.42)'; ctx.lineWidth = Math.max(1, designCanvas.width / 1300); ctx.setLineDash([designCanvas.width * 0.004, designCanvas.width * 0.004])
        ctx.strokeRect(safePxX, safePxY, designCanvas.width - safePxX * 2, designCanvas.height - safePxY * 2)
        ctx.restore()
      }
      drawDragGuides(ctx, 0, 0, designCanvas.width, designCanvas.height)
    }
  }
  drawPreviewRef.current = drawPreview
  useEffect(() => {
    if (!animate) { drawPreview(); return }
    let raf = 0, start = 0
    const tick = (now: number) => {
      if (!start) start = now
      const canvas = canvasRef.current
      if (!canvas) return
      const elapsed = (now - start) / 1000
      if (project.mode === 'trifold') {
        const sheetWidth = 1440, sheetHeight = Math.round(sheetWidth / triFoldAspect)
        const sheet = drawTriSheet(project, sheetInside, occasion, fonts, imagesRef.current, sheetWidth, sheetHeight, project.print.foldGuides)
        canvas.width = sheet.width; canvas.height = sheet.height
        const ctx = canvas.getContext('2d'); if (ctx) { ctx.drawImage(sheet, 0, 0); if (!sheetIsBlank) drawThemeDecor(ctx, canvas.width, canvas.height, occasion, theme.accent, 'stars', elapsed) }
      } else {
        const s = currentSize, scale = Math.min(1, 1600 / Math.max(s.w, s.h))
        canvas.width = Math.round(s.w * scale); canvas.height = Math.round(s.h * scale)
        const ctx = canvas.getContext('2d')
        if (ctx) drawDesign(ctx, canvas.width, canvas.height, design, occasion, fonts, imagesRef.current, elapsed, project.brand, project.activeFace)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [project, animate, occasion, fonts, theme, sheetInside, currentSize.w, currentSize.h, design, triFoldAspect])
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault(); if (e.shiftKey) redo(); else undo(); return
      }
      const target = e.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      if (e.key === 'Escape') { setSelectedLayer(null); return }
      if (!selectedLayer) return
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteLayer(selectedLayer); return }
      const step = e.shiftKey ? 0.02 : 0.005
      const layer = design.layers.find(item => item.id === selectedLayer)
      if (!layer) return
      if (e.key === 'ArrowLeft') { e.preventDefault(); updateLayer({ x: Math.max(0, layer.x - step) }) }
      if (e.key === 'ArrowRight') { e.preventDefault(); updateLayer({ x: Math.min(1 - layer.w, layer.x + step) }) }
      if (e.key === 'ArrowUp') { e.preventDefault(); updateLayer({ y: Math.max(0, layer.y - step) }) }
      if (e.key === 'ArrowDown') { e.preventDefault(); updateLayer({ y: Math.min(1 - layer.h, layer.y + step) }) }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [project, selectedLayer, design])
  useEffect(() => { if (!animate) drawPreview() }, [project, stickerList, qrData, animate, preview, selectedLayer, dragGuides])

  const panelFractions = () => {
    if (sheetInside) return [1 / 3, 1 / 3, 1 / 3]
    const tuck = (1 / 3) * 0.965
    const expanded = (1 - tuck) / 2
    return [tuck, expanded, expanded]
  }
  const pointerToFace = (e: PointerEvent<Element>) => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return null
    const rawX = (e.clientX - rect.left) / rect.width
    const rawY = (e.clientY - rect.top) / rect.height
    if (project.mode !== 'trifold') return { face: project.activeFace, px: Math.max(0, Math.min(1, rawX)), py: Math.max(0, Math.min(1, rawY)) }
    const fractions = panelFractions()
    let panelIndex = 2
    let panelStart = fractions[0] + fractions[1]
    if (rawX < fractions[0]) { panelIndex = 0; panelStart = 0 }
    else if (rawX < fractions[0] + fractions[1]) { panelIndex = 1; panelStart = fractions[0] }
    return {
      face: currentSheet[panelIndex],
      px: Math.max(0, Math.min(1, (rawX - panelStart) / fractions[panelIndex])),
      py: Math.max(0, Math.min(1, rawY)),
    }
  }
  const layerContains = (layer: Layer, px: number, py: number) => {
    const cx = layer.x + layer.w / 2, cy = layer.y + layer.h / 2
    const angle = -layer.rotation * Math.PI / 180
    const dx = px - cx, dy = py - cy
    const localX = cx + dx * Math.cos(angle) - dy * Math.sin(angle)
    const localY = cy + dx * Math.sin(angle) + dy * Math.cos(angle)
    const padX = 0.02, padY = 0.02
    return localX >= layer.x - padX && localX <= layer.x + layer.w + padX && localY >= layer.y - padY && localY <= layer.y + layer.h + padY
  }
  const onPointerDown = (e: PointerEvent<Element>, forceResize = false, forceRotate = false) => {
    if (preview) return
    const point = pointerToFace(e)
    const canvas = canvasRef.current
    if (!point || !canvas) return
    const { face, px, py } = point
    const faceDesign = project.faces[face]
    if (face !== project.activeFace) setProject(old => ({ ...old, activeFace: face }))
    const rect = canvas.getBoundingClientRect()
    const selected = faceDesign.layers.find(layer => layer.id === selectedLayer)
    const handleRadius = Math.max(0.022, 14 / Math.max(1, rect.width))
    const onResizeHandle = !!selected && (forceResize || (Math.abs(px - (selected.x + selected.w)) <= handleRadius && Math.abs(py - (selected.y + selected.h)) <= handleRadius))
    const found = forceRotate ? selected : onResizeHandle ? selected : [...faceDesign.layers].reverse().find(layer => layerContains(layer, px, py))
    if (!found) { setSelectedLayer(null); if (project.mode === 'trifold') setStatus(faceName(face) + ' panel selected. Edit it with the controls.') ; return }
    e.preventDefault()
    setSelectedLayer(found.id)
    dragRef.current = { face, id: found.id, mode: forceRotate ? 'rotate' : onResizeHandle ? 'resize' : 'move', x: found.x, y: found.y, w: found.w, h: found.h, startX: px, startY: py, project }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const moveFrameRef = useRef<number | null>(null)
  const pendingMoveRef = useRef<{ clientX: number; clientY: number } | null>(null)
  const applyPointerMove = (e: { clientX: number; clientY: number }) => {
    const drag = dragRef.current
    if (!drag) return
    const point = pointerToFace(e as PointerEvent<Element>)
    if (!point) return
    // In tri-fold, keep dragging inside the originating panel even if the pointer crosses a fold.
    let px = point.px, py = point.py
    if (project.mode === 'trifold' && point.face !== drag.face) {
      const canvas = canvasRef.current; if (!canvas) return
      const rect = canvas.getBoundingClientRect()
      const panelIndex = currentSheet.indexOf(drag.face)
      const fractions = panelFractions()
      const panelStart = fractions.slice(0, panelIndex).reduce((a, b) => a + b, 0)
      px = Math.max(0, Math.min(1, (((e.clientX - rect.left) / rect.width) - panelStart) / fractions[panelIndex]))
    }
    const dx = px - drag.startX, dy = py - drag.startY
    // Gentle centre/middle snapping while moving (Christmas studio): when the
    // layer centre nears the card/panel centre, snap exactly and show the
    // dotted guide for that axis until the pointer is released.
    let snapX: number | null = null, snapY: number | null = null
    if (drag.mode === 'move' && isAppStudio) {
      const canvas = canvasRef.current
      const rect = canvas?.getBoundingClientRect()
      const panelFraction = project.mode === 'trifold' ? panelFractions()[currentSheet.indexOf(drag.face)] : 1
      const thresholdX = rect ? Math.min(0.035, 12 / Math.max(1, rect.width * panelFraction)) : 0.015
      const thresholdY = rect ? Math.min(0.035, 12 / Math.max(1, rect.height)) : 0.015
      const candidateX = Math.max(0, Math.min(1 - drag.w, drag.x + dx))
      const candidateY = Math.max(0, Math.min(1 - drag.h, drag.y + dy))
      if (Math.abs(candidateX + drag.w / 2 - 0.5) <= thresholdX) snapX = 0.5 - drag.w / 2
      if (Math.abs(candidateY + drag.h / 2 - 0.5) <= thresholdY) snapY = 0.5 - drag.h / 2
      setDragGuides(prev => {
        const next = snapX !== null || snapY !== null ? { face: drag.face, center: snapX !== null, middle: snapY !== null } : null
        return prev?.face === next?.face && prev?.center === next?.center && prev?.middle === next?.middle ? prev : next
      })
    } else if (dragGuides) setDragGuides(null)
    if (drag.mode === 'rotate') {
      const canvas = canvasRef.current
      if (!canvas) return
      const rect = canvas.getBoundingClientRect()
      const fractions = project.mode === 'trifold' ? panelFractions() : [1]
      const panelIndex = project.mode === 'trifold' ? currentSheet.indexOf(drag.face) : 0
      const panelStart = fractions.slice(0, panelIndex).reduce((a, b) => a + b, 0)
      const centerPxX = (panelStart + (drag.x + drag.w / 2) * fractions[panelIndex]) * rect.width
      const centerPxY = (drag.y + drag.h / 2) * rect.height
      let rotation = Math.atan2((e.clientY - rect.top) - centerPxY, (e.clientX - rect.left) - centerPxX) * 180 / Math.PI + 90
      rotation = ((rotation + 180) % 360 + 360) % 360 - 180
      // Gentle snap to upright / sideways so shapes square up easily.
      for (const snap of [0, 90, -90, 180, -180]) if (Math.abs(rotation - snap) <= 4) rotation = snap === 180 ? -180 : snap
      setProject(old => ({ ...old, faces: { ...old.faces, [drag.face]: { ...old.faces[drag.face], layers: old.faces[drag.face].layers.map(layer => layer.id === drag.id ? { ...layer, rotation: Math.round(rotation) } : layer) } } }))
      return
    }
    setProject(old => ({ ...old, faces: { ...old.faces, [drag.face]: { ...old.faces[drag.face], layers: old.faces[drag.face].layers.map(layer => {
      if (layer.id !== drag.id) return layer
      if (drag.mode === 'resize' && layer.kind === 'shape') {
        return { ...layer, w: Math.max(0.035, Math.min(1 - drag.x, drag.w + dx)), h: Math.max(0.02, Math.min(1 - drag.y, drag.h + dy)) }
      }
      if (drag.mode === 'resize') {
        const ratio = drag.h / Math.max(0.001, drag.w)
        let w = Math.max(0.035, Math.min(1 - drag.x, drag.w + dx))
        let h = w * ratio
        if (drag.y + h > 1) { h = Math.max(0.035, 1 - drag.y); w = h / ratio }
        return { ...layer, w, h }
      }
      return { ...layer, x: snapX ?? Math.max(0, Math.min(1 - drag.w, drag.x + dx)), y: snapY ?? Math.max(0, Math.min(1 - drag.h, drag.y + dy)) }
    }) } } }))
  }
  const onPointerMove = (e: PointerEvent<Element>) => {
    if (!dragRef.current) return
    pendingMoveRef.current = { clientX: e.clientX, clientY: e.clientY }
    if (moveFrameRef.current !== null) return
    moveFrameRef.current = window.requestAnimationFrame(() => {
      moveFrameRef.current = null
      const pending = pendingMoveRef.current; pendingMoveRef.current = null
      if (pending && dragRef.current) applyPointerMove(pending)
    })
  }
  const onPointerUp = () => {
    if (moveFrameRef.current !== null) { window.cancelAnimationFrame(moveFrameRef.current); moveFrameRef.current = null }
    const pending = pendingMoveRef.current; pendingMoveRef.current = null
    if (pending && dragRef.current) applyPointerMove(pending)
    setDragGuides(null); if (dragRef.current) { historyRef.current.past.push(JSON.stringify(dragRef.current.project)); historyRef.current.future = []; dragRef.current = null } }

  const pngForFace = async (face: FaceKey, type: 'image/png' | 'image/jpeg' = 'image/png') => {
    const dpi = Number(project.print.quality)
    const bleed = project.print.bleed / 25.4
    if (project.mode === 'trifold') {
      const p = PRINT_SIZES[project.print.paper]
      const wIn = isLandscapePaper(project.print.paper) ? p.w : p.h
      const hIn = isLandscapePaper(project.print.paper) ? p.h : p.w
      const canvas = drawTriSheet(project, TRI_INSIDE.includes(face), occasion, fonts, imagesRef.current, Math.round((wIn + bleed * 2) * dpi), Math.round((hIn + bleed * 2) * dpi))
      return canvasBlob(canvas, type)
    }
    const print = cardPrintDimensions(project)
    const w = Math.round((print.w + bleed * 2) * dpi), h = Math.round((print.h + bleed * 2) * dpi)
    const bleedPxX = Math.round(w * bleed / (print.w + bleed * 2))
    const bleedPxY = Math.round(h * bleed / (print.h + bleed * 2))
    const artwork = makeFaceCanvas(project, face, occasion, fonts, imagesRef.current, w - bleedPxX * 2, h - bleedPxY * 2)
    const canvas = makeCanvas(w, h)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Canvas rendering is not supported in this browser.')
    drawArtworkWithBleed(ctx, artwork, bleedPxX, bleedPxY, bleedPxX, bleedPxY, bleedPxX, bleedPxY)
    return canvasBlob(canvas, type)
  }
  const exportImage = async (type: 'image/png' | 'image/jpeg' = 'image/png') => {
    setBusy(true); setStatus('Preparing your high-resolution artwork…')
    try {
      const face = project.activeFace
      const blob = project.mode === 'card'
        ? await canvasBlob(makeFaceCanvas(project, face, occasion, fonts, imagesRef.current, currentSize.w, currentSize.h), type)
        : await pngForFace(face, type)
      const extension = type === 'image/jpeg' ? 'jpg' : 'png'
      downloadBlob(blob, 'digitalivez-' + occasion + '-' + face + '.' + extension)
      setStatus(project.mode === 'card' ? currentSize.label + ' artwork exported.' : faceName(face, project.mode) + ' print artwork exported at ' + project.print.quality + ' DPI.')
    } catch (err) { setStatus(err instanceof Error ? err.message : 'Image export failed.') }
    finally { setBusy(false) }
  }
  const exportProject = () => {
    const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' })
    downloadBlob(blob, 'digitalivez-' + occasion + '-studio-project.json')
    setStatus('Editable studio project saved as JSON. Use Load project to reopen it whenever you need to continue editing.')
  }
  const importProject = (file?: File) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const incoming = JSON.parse(String(reader.result || '')) as Project
        if (!incoming.faces || !incoming.faces.front || !incoming.brand || !incoming.print) throw new Error('This file is not a Digitalivez studio project.')
        commit({ ...createProject(occasion), ...incoming }, true)
        setStatus('Project loaded. Review every side before printing.')
      } catch (err) { setStatus(err instanceof Error ? err.message : 'Could not import this project.') }
    }
    reader.readAsText(file)
  }
  const exportPdf = async () => {
    setBusy(true); setStatus('Preparing print-ready PDF…')
    try {
      const pdf = await PDFDocument.create()
      const dpi = Number(project.print.quality)
      const bleedIn = project.print.bleed / 25.4
      const addCanvasPage = async (canvas: HTMLCanvasElement, wIn: number, hIn: number, crop: boolean) => {
        const bytes = await canvasBlob(canvas)
        const image = await pdf.embedPng(new Uint8Array(await bytes.arrayBuffer()))
        const pageW = (wIn + bleedIn * 2) * 72, pageH = (hIn + bleedIn * 2) * 72
        const page = pdf.addPage([pageW, pageH])
        page.drawImage(image, { x: 0, y: 0, width: pageW, height: pageH })
        if (crop && project.print.cropMarks) {
          const inset = bleedIn * 72, len = 7
          const draw = (x1: number, y1: number, x2: number, y2: number) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.45 })
          for (const x of [inset, pageW - inset]) for (const y of [inset, pageH - inset]) {
            draw(x - len, y, x + len, y); draw(x, y - len, x, y + len)
          }
        }
      }
      if (project.mode === 'trifold') {
        const paper = PRINT_SIZES[project.print.paper]
        const wIn = isLandscapePaper(project.print.paper) ? paper.w : paper.h
        const hIn = isLandscapePaper(project.print.paper) ? paper.h : paper.w
        for (const inside of [false, true]) {
          const canvas = drawTriSheet(project, inside, occasion, fonts, imagesRef.current, Math.round((wIn + bleedIn * 2) * dpi), Math.round((hIn + bleedIn * 2) * dpi), project.print.foldGuides)
          await addCanvasPage(canvas, wIn, hIn, true)
        }
      } else {
        const p = cardPrintDimensions(project)
        const wIn = p.w, hIn = p.h
        const faces: FaceKey[] = project.print.includeBack ? ['front', 'back'] : [project.activeFace]
        for (const face of faces) {
          const canvas = makeFaceCanvas(project, face, occasion, fonts, imagesRef.current, Math.round((wIn + bleedIn * 2) * dpi), Math.round((hIn + bleedIn * 2) * dpi))
          await addCanvasPage(canvas, wIn, hIn, true)
        }
      }
      const bytes = await pdf.save()
      downloadBlob(new Blob([new Uint8Array(bytes).buffer], { type: 'application/pdf' }), 'digitalivez-' + occasion + (project.mode === 'trifold' ? '-tri-fold-print' : '-two-sided-card') + '.pdf')
      setStatus(project.mode === 'trifold' ? 'Two-page tri-fold PDF ready: outside first, inside second.' : project.print.includeBack ? 'Two-sided PDF ready: front page first, reverse side second.' : 'Print PDF ready.')
    } catch (err) { setStatus(err instanceof Error ? err.message : 'PDF export failed.') }
    finally { setBusy(false) }
  }
  const exportBundle = async () => {
    setBusy(true); setStatus('Packing all sides and the editable project…')
    try {
      const zip = new JSZip()
      zip.file('studio-project.json', JSON.stringify(project, null, 2))
      if (project.mode === 'trifold') {
        zip.file('outside-trifold.png', await pngForFace('front'))
        zip.file('inside-trifold.png', await pngForFace('insideCenter'))
      } else {
        zip.file('front.png', await pngForFace('front'))
        if (project.print.includeBack) zip.file('back.png', await pngForFace('back'))
      }
      const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' })
      downloadBlob(blob, 'digitalivez-' + occasion + '-complete-design.zip')
      setStatus('Complete design bundle downloaded with editable project and every printable side.')
    } catch (err) { setStatus(err instanceof Error ? err.message : 'Could not create the bundle.') }
    finally { setBusy(false) }
  }
  const exportGif = async () => {
    setBusy(true); setStatus('Creating an animated greeting…')
    try {
      const s = project.mode === 'trifold'
        ? { w: 720, h: Math.round(720 / triFoldAspect) }
        : { w: 480, h: Math.round(480 / (currentSize.w / currentSize.h)) }
      const frames = []
      const canvas = makeCanvas(s.w, s.h)
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Animation canvas unavailable.')
      for (let i = 0; i < 20; i++) {
        if (project.mode === 'trifold') {
          const sheet = drawTriSheet(project, sheetInside, occasion, fonts, imagesRef.current, s.w, s.h)
          ctx.drawImage(sheet, 0, 0)
          if (!sheetIsBlank) drawThemeDecor(ctx, s.w, s.h, occasion, theme.accent, 'stars', i / 5)
        } else drawDesign(ctx, s.w, s.h, design, occasion, fonts, imagesRef.current, i / 5, project.brand, project.activeFace)
        frames.push({ data: ctx.getImageData(0, 0, s.w, s.h).data, delayCs: 16 })
        if (i % 5 === 0) await new Promise(resolve => setTimeout(resolve, 0))
      }
      downloadBlob(encodeGif(s.w, s.h, frames), 'digitalivez-' + occasion + '-animated.gif')
      setStatus('Animated GIF created. Use it in messaging or digital campaigns.')
    } catch (err) { setStatus(err instanceof Error ? err.message : 'GIF export failed.') }
    finally { setBusy(false) }
  }
  const exportVideo = async () => {
    setBusy(true); setStatus('Rendering the motion preview…')
    try {
      const s = project.mode === 'trifold'
        ? { w: 960, h: Math.round(960 / triFoldAspect) }
        : { w: 720, h: Math.round(720 / (currentSize.w / currentSize.h)) }
      const canvas = makeCanvas(s.w, s.h), ctx = canvas.getContext('2d')
      if (!ctx || !('captureStream' in canvas) || typeof MediaRecorder === 'undefined') throw new Error('Video export is not supported in this browser. Try the animated GIF instead.')
      const stream = canvas.captureStream(30)
      const mime = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(type => MediaRecorder.isTypeSupported(type)) || ''
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
      const chunks: BlobPart[] = []
      const done = new Promise<Blob>((resolve, reject) => {
        recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data) }
        recorder.onerror = () => reject(new Error('Video recording failed.'))
        recorder.onstop = () => resolve(new Blob(chunks, { type: mime.startsWith('video/mp4') ? 'video/mp4' : 'video/webm' }))
      })
      recorder.start()
      const start = performance.now()
      await new Promise<void>(resolve => {
        const tick = (now: number) => {
          const t = (now - start) / 1000
          if (project.mode === 'trifold') {
            const sheet = drawTriSheet(project, sheetInside, occasion, fonts, imagesRef.current, s.w, s.h)
            ctx.drawImage(sheet, 0, 0); if (!sheetIsBlank) drawThemeDecor(ctx, s.w, s.h, occasion, theme.accent, 'stars', t)
          } else drawDesign(ctx, s.w, s.h, design, occasion, fonts, imagesRef.current, t, project.brand, project.activeFace)
          if (t < 4) requestAnimationFrame(tick); else resolve()
        }
        requestAnimationFrame(tick)
      })
      recorder.stop()
      const blob = await done
      downloadBlob(blob, 'digitalivez-' + occasion + '-motion.' + (mime.startsWith('video/mp4') ? 'mp4' : 'webm'))
      stream.getTracks().forEach(track => track.stop())
      setStatus('Motion greeting exported as ' + (mime.startsWith('video/mp4') ? 'MP4' : 'WebM') + ' video.')
    } catch (err) { setStatus(err instanceof Error ? err.message : 'Video export failed.') }
    finally { setBusy(false) }
  }
  const shareDesign = async () => {
    try {
      const blob = project.mode === 'card'
        ? await canvasBlob(makeFaceCanvas(project, project.activeFace, occasion, fonts, imagesRef.current, currentSize.w, currentSize.h))
        : await pngForFace(project.activeFace)
      const file = new File([blob], 'greeting-' + occasion + '.png', { type: 'image/png' })
      if (navigator.share && navigator.canShare?.({ files: [file] })) await navigator.share({ title: theme.name + ' greeting', text: design.headline, files: [file] })
      else downloadBlob(blob, 'greeting-' + occasion + '.png')
      setStatus('Your greeting is ready to share.')
    } catch { setStatus('Sharing was cancelled or is not supported here. Use Download PNG instead.') }
  }
  const shareCaption = encodeURIComponent(design.headline + ' — ' + design.message + ' · Made with Digitalivez')
  const sharePage = encodeURIComponent('https://tools.digitalivez.com/design-tools/' + occasion + '-card-maker')
  const shareSubject = encodeURIComponent(theme.name + ' greeting from Digitalivez')
  const clearProject = () => {
    if (!window.confirm('Start a new project? Your current design will be replaced.')) return
    historyRef.current = { past: [], future: [] }
    preBlankRef.current = null
    const blank = createProject(occasion)
    setProject(blank); setSelectedLayer(null); setStatus('A fresh studio project is ready.')
  }
  const switchMode = (mode: StudioMode) => {
    historyRef.current.past.push(snapshot())
    setProject(old => ({
      ...old, mode, activeFace: 'front',
      print: { ...old.print, paper: mode === 'trifold' && old.print.paper === '5x7' ? 'a4' : old.print.paper },
    }))
    setSelectedLayer(null)
    setStatus(mode === 'trifold' ? 'Tri-fold studio opened. Select any of the six panels to edit it independently.' : 'Two-sided card studio opened.')
  }

  const tabButton = (id: typeof tab, label: string, Icon: ComponentType<{ size?: number; className?: string }>) => (
    <button key={id} type="button" onClick={() => { setTab(id); setActivePanel(current => current === id ? null : id) }} aria-expanded={activePanel === id} aria-pressed={activePanel === id}
      className={'flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3.5 text-sm font-semibold transition ' + (activePanel === id ? 'bg-[#142f2c] text-[#fff3d5] shadow-lg shadow-[#122d2940]' : 'bg-white/70 text-[#51615d] hover:bg-white')}>
      <Icon size={16} />{label}
    </button>
  )
  const inputClass = 'w-full min-h-11 rounded-xl border border-[#d9ded8] bg-white px-3.5 py-2.5 text-sm text-[#20312d] outline-none transition placeholder:text-[#9aa49e] focus:border-[#a78b55] focus:ring-2 focus:ring-[#c4a66a30]'
  const labelClass = 'mb-1.5 block text-[11px] font-bold uppercase tracking-[.14em] text-[#748078]'
  const smallButton = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-[#d9ded8] bg-white px-3 py-2 text-xs font-semibold text-[#34433e] transition hover:border-[#b8a579] hover:bg-[#fffdf7] disabled:cursor-not-allowed disabled:opacity-45'
  const primaryButton = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#163e36] px-4 py-2.5 text-sm font-semibold text-[#fff4d7] shadow-lg shadow-[#0d332b22] transition hover:bg-[#1f5447] disabled:cursor-not-allowed disabled:opacity-50'
  const faceList: FaceKey[] = project.mode === 'card' ? ['front', 'back'] : (sheetInside ? TRI_INSIDE : TRI_OUTSIDE)
  const displayAspect = project.mode === 'trifold' ? String(triFoldAspect) : currentSize.w + ' / ' + currentSize.h
  const greetingsCategoryList = ['All', ...Array.from(new Set(availableGreetings.map(g => g.category)))]
  const linearChannel = (channel: number) => { const value = channel / 255; return value <= 0.04045 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2) }
  const colorLuminance = (value: string) => {
    const hex = /^#[\da-f]{6}$/i.test(value) ? value.slice(1) : 'ffffff'
    return 0.2126 * linearChannel(parseInt(hex.slice(0, 2), 16)) + 0.7152 * linearChannel(parseInt(hex.slice(2, 4), 16)) + 0.0722 * linearChannel(parseInt(hex.slice(4, 6), 16))
  }
  const cardLuminance = (colorLuminance(design.backgroundA) + colorLuminance(design.backgroundB)) / 2
  const lightCard = cardLuminance > 0.54
  const previewStageColor = lightCard ? '#202d27' : '#e9eeea'
  const previewEdgeColor = lightCard ? 'rgba(255,255,255,.52)' : 'rgba(24,42,33,.35)'
  const openFullPreview = () => {
    const canvas = canvasRef.current
    if (!canvas) { setStatus('The preview is not ready yet. Try again in a moment.'); return }
    try {
      const clean = project.mode === 'trifold'
        ? drawTriSheet(project, sheetInside, occasion, fonts, imagesRef.current, 1440, Math.round(1440 / triFoldAspect), false)
        : makeFaceCanvas(project, project.activeFace, occasion, fonts, imagesRef.current, currentSize.w, currentSize.h)
      setFullPreviewImage(clean.toDataURL('image/png'))
      setFullPreviewBackground(lightCard ? 'contrast' : 'white')
      setFullPreviewZoom(100)
      setFullPreview(true)
    } catch {
      setStatus('The current artwork could not be captured for full preview.')
    }
  }

  return (
    <section className={"premium-greeting-studio mx-auto w-full max-w-[1500px] overflow-hidden rounded-[28px] border border-[#243b36] bg-[#071814] shadow-[0_35px_100px_-48px_rgba(4,18,14,.75)]" + (isAppStudio ? " greeting-app-studio greeting-no-scroll-studio" : "") + " studio-mobile-app" + (appOpen ? " is-mobile-app" : "") + (previewCollapsed ? " is-preview-collapsed" : "")}>
      <div className="greeting-studio-header relative overflow-hidden border-b border-white/10 bg-[radial-gradient(ellipse_at_80%_-35%,rgba(211,177,105,.2),transparent_42%),linear-gradient(120deg,#102c27,#071814_62%,#101c2a)] px-4 py-5 text-white sm:px-7 sm:py-6">
        <div className="pointer-events-none absolute -right-20 -top-28 h-72 w-72 rounded-full border border-[#e4c77f1c] shadow-[0_0_120px_40px_rgba(212,177,105,.08)]" />
        <div className="relative flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0">
            <div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.22em] text-[#d7bb7b]">
              <Sparkles size={13} /> DIGITALIVEZ CREATIVE SUITE <span className="h-px w-7 bg-[#d7bb7b66]" />
              <span className="text-white/45">{theme.eyebrow}</span>
            </div>
            <h2 className="font-serif text-2xl font-medium tracking-tight text-[#fff5df] sm:text-3xl">{isAppStudio ? theme.name + " Card Maker" : theme.name + " Card & Print Studio"}</h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-[#e3e8dd]/65 sm:text-sm">{occasion === "christmas" ? "Create a personalised Christmas card, customise every detail and export a polished design for sharing or print." : occasion === "ramzan" ? "Create a personalised Ramzan card in English, Urdu or Roman Urdu, customise every detail and export a polished design for sharing or print." : occasion === "new-year" ? "Create a Happy New Year 2027 card with your name and photo in English, Urdu or Roman Urdu, then export a polished design for WhatsApp, social media or print." : "Create a personalised Eid card in English, Urdu or Roman Urdu, customise every detail and export a polished design for sharing or print."}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isAppStudio ? <>
              <button type="button" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/15 bg-white/[.06] px-3 text-xs font-semibold text-white/80 hover:bg-white/10" onClick={undo} title="Undo (Ctrl+Z)"><Undo2 size={15} /> Undo</button>
              <button type="button" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/15 bg-white/[.06] px-3 text-xs font-semibold text-white/80 hover:bg-white/10" onClick={redo} title="Redo (Ctrl+Shift+Z)"><Redo2 size={15} /> Redo</button>
              {appOpen && <button type="button" className="doc-preview-toggle" onClick={() => setPreviewCollapsed(v => !v)} aria-pressed={previewCollapsed}>{previewCollapsed ? <ChevronDown size={14}/> : <ChevronUp size={14}/>} {previewCollapsed ? 'Show preview' : 'Hide preview'}</button>}<button type="button" className="doc-app-toggle" onClick={() => setAppOpen(v => !v)} aria-pressed={appOpen}>{appOpen ? <Minimize2 size={14}/> : <Maximize2 size={14}/>} {appOpen ? 'Close app' : 'App view'}</button><button type="button" className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#d9bd7b] px-3 text-xs font-bold text-[#172820] shadow-lg shadow-black/20 hover:bg-[#ead29a]" onClick={() => { setTab('print'); setActivePanel('print') }}><Download size={15} /> Export</button>
            </> : <>
              <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/15 bg-white/[.06] px-3.5 text-xs font-semibold text-white/80 hover:bg-white/10" onClick={undo} title="Undo (Ctrl+Z)"><Undo2 size={15} /> Undo</button>
              <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/15 bg-white/[.06] px-3.5 text-xs font-semibold text-white/80 hover:bg-white/10" onClick={redo} title="Redo (Ctrl+Shift+Z)"><Redo2 size={15} /> Redo</button>
              <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/15 bg-white/[.06] px-3.5 text-xs font-semibold text-white/80 hover:bg-white/10" onClick={exportProject}><FileJson size={15} /> Save project</button>
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-white/15 bg-white/[.06] px-3.5 text-xs font-semibold text-white/80 hover:bg-white/10"><Upload size={15} /> Load project<input type="file" accept="application/json,.json" className="sr-only" onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; importProject(file) }} /></label>
              <button type="button" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#d9bd7b] px-4 text-xs font-bold text-[#172820] shadow-lg shadow-black/20 hover:bg-[#ead29a]" onClick={() => { setTab('print'); setActivePanel('print') }}><Printer size={15} /> Print studio</button>
            </>}
          </div>
        </div>
        {!isAppStudio && <div className="relative mt-5 flex flex-wrap items-center gap-2">
          <span className="mr-1 text-[10px] font-bold uppercase tracking-[.16em] text-white/40">Project type</span>
          <button type="button" onClick={() => switchMode('card')} aria-pressed={project.mode === 'card'} className={'inline-flex min-h-10 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition ' + (project.mode === 'card' ? 'border-[#d7bd7d] bg-[#d7bd7d] text-[#152820]' : 'border-white/15 bg-white/[.05] text-white/75 hover:bg-white/10')}><PanelTop size={15} /> Two-sided card</button>
          <button type="button" onClick={() => switchMode('trifold')} aria-pressed={project.mode === 'trifold'} className={'inline-flex min-h-10 items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold transition ' + (project.mode === 'trifold' ? 'border-[#d7bd7d] bg-[#d7bd7d] text-[#152820]' : 'border-white/15 bg-white/[.05] text-white/75 hover:bg-white/10')}><LayoutTemplate size={15} /> Tri-fold business brochure</button>
          <span className="ml-auto hidden items-center gap-1.5 text-[10px] text-white/40 sm:inline-flex"><ShieldCheck size={13} /> Autosaves on this device</span>
        </div>}
      </div>

      <div className="greeting-navigation-row flex flex-wrap items-center justify-between gap-3 border-b border-[#e6e5de] bg-[#f7f6f1] px-3 py-3 sm:px-5">
        <div className="greeting-tool-launchers flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Studio navigation">
          {isAppStudio && <button type="button" onClick={() => { stashBeforeBlank(); historyRef.current.past.push(snapshot()); historyRef.current.future = []; setProject(old => blankProject(old)); setSelectedLayer(null); setPanelExpanded(false); setActivePanel(null); setStatus('A blank ' + theme.name + ' canvas is ready on every side and panel. Add your text in Content. Undo restores your previous design.') }} className="flex min-h-11 shrink-0 items-center gap-2 rounded-xl border border-[#d9bd7b]/60 bg-[#fff8e9] px-3.5 text-sm font-semibold text-[#785316] transition hover:bg-white"><Plus size={16}/> Start with Blank</button>}
          <button type="button" onClick={() => setActivePanel(current => current === 'templates' ? null : 'templates')} aria-expanded={activePanel === 'templates'} aria-pressed={activePanel === 'templates'} className={'flex min-h-11 shrink-0 items-center gap-2 rounded-xl px-3.5 text-sm font-semibold transition ' + (activePanel === 'templates' ? 'bg-[#142f2c] text-[#fff3d5] shadow-lg shadow-[#122d2940]' : 'bg-white/70 text-[#51615d] hover:bg-white')}><LayoutTemplate size={16}/> Templates</button>

          {tabButton('design', 'Design', Palette)}
          {tabButton('content', 'Content', Type)}
          {tabButton('elements', 'Elements', Layers3)}
          {tabButton('brand', 'Business', BadgeCheck)}
          {tabButton('print', isAppStudio ? 'Export' : 'Print', Printer)}
          {isAppStudio && tabButton('share', 'Share & Send', Share2)}
          {isAppStudio && <label className="greeting-open-project" title="Open a saved project"><FolderOpen size={16}/><span>Open project</span><input type="file" accept="application/json,.json" className="sr-only" onChange={e => { const file = e.currentTarget.files?.[0]; e.currentTarget.value = ''; importProject(file) }}/></label>}
        </div>
        <span className="hidden shrink-0 text-[10px] font-semibold text-[#8b958d] sm:block">{project.mode === 'trifold' ? 'Six-panel brochure' : 'Two-sided greeting card'} · {faceName(project.activeFace, project.mode)}</span>
      </div>

      <div className={"greeting-studio-workspace relative grid min-h-[760px] grid-cols-1" + (activePanel ? " has-floating-panel" : "")}>
        <aside className={"greeting-floating-panel greeting-template-floating-panel " + (activePanel === 'templates' ? "is-open" : "is-closed") + (panelExpanded ? " is-expanded" : "") + " min-w-0 bg-[#f7f6f1] text-[#24342f]"} aria-label="Template library">
          <div className="greeting-floating-heading flex items-center justify-between gap-3 border-b border-[#e6e5de] p-4">
            <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#9a8456]">START WITH A STYLE</p><p className="mt-1 text-base font-semibold text-[#21352e]">Template library <span className="ml-1 text-[10px] font-medium text-[#909991]">{availableTemplates.length} designs</span></p></div>
            <div className="greeting-panel-actions">
              <button type="button" aria-label={panelExpanded ? "Collapse panel" : "Expand panel"} aria-expanded={panelExpanded} onClick={() => setPanelExpanded(value => !value)}><Expand size={15}/></button>
              <button type="button" aria-label="Close template panel" onClick={() => { setPanelExpanded(false); setActivePanel(null) }}><X size={15}/></button>
            </div>
          </div>
          <div className="grid max-h-[300px] grid-cols-2 gap-2 overflow-y-auto p-3 sm:grid-cols-3 xl:max-h-[calc(100vh-250px)] xl:grid-cols-1">
            {availableTemplates.map(t => <button key={t.id} type="button" onClick={() => applyTemplate(t.id)} aria-pressed={design.template === t.id}
              className={'group flex min-w-0 items-center gap-2 rounded-xl border p-2 text-left transition ' + (design.template === t.id ? 'border-[#ad925e] bg-white shadow-md ring-1 ring-[#ad925e]/35' : 'border-[#e1e2da] bg-white/65 hover:border-[#c2b58f]')}>
              <span className="relative flex h-12 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg" style={{ background: 'radial-gradient(circle at 50% 30%,' + t.accent + '55,transparent 46%),linear-gradient(135deg,' + t.a + ',' + t.b + ')' }}>
                <span className="absolute left-[8%] top-1/2 -translate-y-1/2 font-serif text-[18px] opacity-80" style={{ color: t.accent }}>{templateGlyph(t.pattern)}</span>
                <span className="font-serif text-[14px]" style={{ color: t.title }}>Aa</span>
                <span className="absolute bottom-0.5 right-[8%] font-serif text-[15px] opacity-80" style={{ color: t.accent }}>{templateGlyph(t.pattern)}</span>
              </span>
              <span className="min-w-0 flex-1"><span className="block truncate text-[10px] font-bold text-[#2c4038]">{t.name}</span><span className="mt-0.5 block text-[9px] leading-relaxed text-[#8b968d]">{t.note}</span></span>
            </button>)}
          </div>
        </aside>
        <div className={"greeting-preview-column relative flex min-w-0 flex-col bg-[radial-gradient(ellipse_at_50%_32%,rgba(196,166,106,.11),transparent_48%),linear-gradient(145deg,#10231f,#0a1717_55%,#111c28)] p-3 sm:p-5" + (activePanel ? " has-floating-panel" : "")}>
          <div className="greeting-preview-toolbar mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[.16em] text-slate-500">{project.mode === 'trifold' ? (sheetInside ? 'INSIDE SPREAD' : 'OUTSIDE SPREAD') : 'LIVE CANVAS'}</p>
              <p className="mt-1 text-sm font-semibold text-slate-800">{project.mode === 'trifold' ? 'Three panels · print layout' : faceName(project.activeFace, project.mode)}</p>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1.5">
              <button type="button" className="greeting-preview-action" onClick={() => { setPreview(!preview); setSelectedLayer(null) }}><Eye size={14} /> {preview ? 'Exit preview' : 'Clean preview'}</button>
              {selectedLayer && design.layers.some(layer => layer.id === selectedLayer) && <><button type="button" className="greeting-preview-action" onClick={() => { const layer = design.layers.find(item => item.id === selectedLayer); if (layer) duplicateLayer(layer) }} aria-label="Duplicate selected element" title="Duplicate selected element"><Copy size={14}/> Duplicate</button><button type="button" className="greeting-preview-action greeting-remove-sticker" onClick={() => deleteLayer(selectedLayer)} aria-label="Remove selected element" title="Remove selected element"><X size={14}/> Remove</button></>}
               <button type="button" className="greeting-preview-action greeting-preview-action-primary" onClick={openFullPreview}><Expand size={14} /> Full preview</button>
              <button type="button" className={'greeting-preview-action ' + (animate ? 'is-active' : '')} onClick={() => setAnimate(!animate)}><Sparkles size={14} /> {animate ? 'Stop motion' : 'Motion'}</button>
            </div>
          </div>
          {isAppStudio && <div className="greeting-face-switch-wrap" role="group" aria-label={project.mode === 'trifold' ? 'Choose brochure spread' : 'Choose card side'}>
            <span>{project.mode === 'trifold' ? 'BROCHURE VIEW' : 'CARD SIDE'}</span>
            <div className="greeting-face-switch">
              {project.mode === 'card' ? <>
                <button type="button" aria-pressed={project.activeFace === 'front'} onClick={() => setActiveFace('front')}>Front</button>
                <button type="button" aria-pressed={project.activeFace === 'back'} onClick={() => setActiveFace('back')}>Back</button>
              </> : <>
                <button type="button" aria-pressed={!sheetInside} onClick={() => setActiveFace('front')}>Outside</button>
                <button type="button" aria-pressed={sheetInside} onClick={() => setActiveFace('insideCenter')}>Inside</button>
                {currentSheet.map(face => <button key={face} type="button" aria-pressed={project.activeFace === face} aria-label={'Select ' + faceName(face, project.mode) + ' panel'} onClick={() => setActiveFace(face)}>{PANEL_POSITION[face]}</button>)}
              </>}
            </div>
          </div>}
          <div onPointerDown={e => { if (!(e.target instanceof Element) || !e.target.closest('canvas,button')) setSelectedLayer(null) }} className="greeting-canvas-stage relative flex min-h-[360px] flex-1 items-start justify-center overflow-hidden rounded-[24px] border px-3 pb-3 pt-3 sm:min-h-[480px] sm:px-5 sm:pb-5 sm:pt-4" style={{ backgroundColor: previewStageColor, borderColor: previewEdgeColor }}>
            <div className="pointer-events-none absolute inset-0 opacity-25" style={{ backgroundImage: 'radial-gradient(rgba(225,203,151,.35) .65px,transparent .65px)', backgroundSize: '22px 22px' }} />
            <div className="pointer-events-none absolute left-[12%] top-[15%] h-28 w-28 rounded-full bg-[#d9bd7b]/10 blur-3xl" />
            <div className="pointer-events-none absolute bottom-[9%] right-[14%] h-36 w-36 rounded-full bg-[#8fb6ac]/10 blur-3xl" />
            <div ref={canvasWrapRef} className="greeting-canvas-wrap relative z-10" style={{ ["--card-aspect" as string]: project.mode === 'trifold' ? triFoldAspect : currentSize.w / currentSize.h }}>
              <canvas ref={canvasRef} role="img" aria-label={project.mode === 'trifold' ? 'Tri-fold Left Center Right panel preview. Tap a panel to select it.' : theme.name + ' card design preview'}
                onPointerDown={e => onPointerDown(e)} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
                className="greeting-card-canvas block touch-none"
                style={{ border: '1px solid ' + previewEdgeColor, boxShadow: '0 28px 70px -20px rgba(0,0,0,.48)', ...(canvasDisplayW > 0 ? { width: canvasDisplayW + 'px', height: canvasDisplayH + 'px' } : {}) }} />
              {!preview && design.watermarkOn && hasWatermark(watermarkValueOf(design)) && canvasBox.w > 0 && (() => {
                const fractions = project.mode === 'trifold' ? panelFractions() : [1]
                const panelIndex = project.mode === 'trifold' ? currentSheet.indexOf(project.activeFace) : 0
                const panelStart = fractions.slice(0, panelIndex).reduce((a, b) => a + b, 0)
                const panelFraction = fractions[panelIndex]
                return <div style={{ position: 'absolute', left: canvasBox.x + panelStart * canvasBox.w, top: canvasBox.y, width: panelFraction * canvasBox.w, height: canvasBox.h, pointerEvents: 'none' }}>
                  <div style={{ position: 'relative', width: '100%', height: '100%', pointerEvents: 'none' }}>
                    <WatermarkOverlay value={watermarkValueOf(design)} ghost size="small" onChange={value => patchDesign(watermarkPatch(value))} onDelete={() => patchDesign(watermarkPatch(clearedWatermark(watermarkValueOf(design))))} />
                  </div>
                </div>
              })()}
              {!preview && selectedLayer && canvasBox.w > 0 && (() => {
                const layer = design.layers.find(item => item.id === selectedLayer)
                if (!layer) return null
                const fractions = project.mode === 'trifold' ? panelFractions() : [1]
                const panelIndex = project.mode === 'trifold' ? currentSheet.indexOf(project.activeFace) : 0
                const panelStart = fractions.slice(0, panelIndex).reduce((a, b) => a + b, 0)
                const panelFraction = fractions[panelIndex]
                const centerX = canvasBox.x + (panelStart + (layer.x + layer.w / 2) * panelFraction) * canvasBox.w
                const centerY = canvasBox.y + (layer.y + layer.h / 2) * canvasBox.h
                const halfW = layer.w * panelFraction * canvasBox.w / 2
                const halfH = layer.h * canvasBox.h / 2
                const angle = layer.rotation * Math.PI / 180
                const corner = (dx: number, dy: number) => ({ x: centerX + dx * Math.cos(angle) - dy * Math.sin(angle), y: centerY + dx * Math.sin(angle) + dy * Math.cos(angle) })
                const topRight = corner(halfW, -halfH)
                const bottomRight = corner(halfW, halfH)
                const topCenter = corner(0, -halfH - 30)
                const btn = 'greeting-layer-quick-btn'
                return <>
                <div className="greeting-layer-quick-actions" style={{ left: Math.max(2, Math.min(canvasBox.x + canvasBox.w - 24, topRight.x - 11)), top: Math.max(2, topRight.y - 11) }}>
                  <button type="button" className={btn + ' is-delete'} aria-label={'Delete selected ' + layer.kind} title="Delete"
                    onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); deleteLayer(layer.id); setStatus(layer.name + ' deleted.') }}><X size={10} /></button>
                  <button type="button" className={btn} aria-label={'Duplicate selected ' + layer.kind} title="Duplicate"
                    onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); duplicateLayer(layer) }}><Copy size={9} /></button>
                </div>
                <div className="greeting-layer-quick-actions" style={{ left: Math.max(2, Math.min(canvasBox.x + canvasBox.w - 24, topCenter.x - 11)), top: Math.max(2, topCenter.y - 11) }}>
                  <button type="button" className={btn} aria-label={'Rotate selected ' + layer.kind} title="Drag to rotate"
                    style={{ touchAction: 'none', cursor: 'grab' }}
                    onPointerDown={e => { e.stopPropagation(); onPointerDown(e, false, true) }} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}><RotateCw size={10} /></button>
                </div>
                {isAppStudio && <button type="button" className="greeting-layer-resize-handle" aria-label={'Resize selected ' + layer.kind} title="Drag to resize"
                  style={{ left: Math.max(2, Math.min(canvasBox.x + canvasBox.w - 28, bottomRight.x - 13)), top: Math.max(2, Math.min(canvasBox.y + canvasBox.h - 28, bottomRight.y - 13)) }}
                  onPointerDown={e => { e.stopPropagation(); onPointerDown(e, true) }} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}><MoveDiagonal size={13} /></button>}
                </>
              })()}
            </div>

          </div>
          <div className="sr-only" role="status" aria-live="polite">{busy ? 'Working. ' : ''}{status}</div>
        </div>

        <aside className={"greeting-floating-panel greeting-controls-floating-panel " + (activePanel && activePanel !== 'templates' ? "is-open" : "is-closed") + (panelExpanded ? " is-expanded" : "") + " flex min-w-0 flex-col border-t border-[#e4e3dc] bg-[#f7f6f1] text-[#24342f]"}>
          <div className="greeting-floating-heading border-b border-[#e6e5de] p-4 sm:p-5">
            <div className="flex min-w-0 items-center justify-between gap-3">
              <div><p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#9a8456]">CREATIVE WORKSPACE</p><p className="mt-1 text-base font-semibold tracking-tight text-[#21352e]">Edit your design</p></div>
              <div className="greeting-panel-actions">
                <button type="button" aria-label={panelExpanded ? "Collapse panel" : "Expand panel"} aria-expanded={panelExpanded} onClick={() => setPanelExpanded(value => !value)}><Expand size={15}/></button>
                <button type="button" aria-label="Close editor panel" onClick={() => { setPanelExpanded(false); setActivePanel(null) }}><X size={15}/></button>
              </div>
            </div>
            <button type="button" onClick={clearProject} className="mt-2 inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-[10px] font-semibold text-[#7c8880] hover:bg-white hover:text-[#9b4138]"><RotateCcw size={13} /> New project</button>
          </div>
          <div className="min-h-[500px] flex-1 space-y-5 overflow-y-auto p-4 sm:p-5">
            {busy && <div ref={progressRef} data-progress-anchor="true" className="processing-status" role="status" aria-live="polite"><div className="processing-label"><span>{status || 'Working on your card…'}</span></div><span className="processing-indeterminate" aria-hidden="true" /></div>}
            {tab === 'design' && <>
               <div className="rounded-xl border border-[#dfe2d8] bg-white p-3.5">
                 <p className={labelClass}>Project layout</p>
                 <div className="mt-2 grid grid-cols-2 gap-2">
                   <button type="button" aria-pressed={project.mode === 'card'} onClick={() => switchMode('card')} className={'min-h-20 rounded-xl border p-3 text-left ' + (project.mode === 'card' ? 'border-[#2563eb] bg-[#eff6ff]' : 'border-[#e2e3dc] bg-white')}><PanelTop size={18} className="mb-2 text-[#2563eb]" /><span className="block text-xs font-bold text-[#1e293b]">Two-sided card</span><span className="mt-1 block text-[10px] text-[#64748b]">Front + reverse</span></button>
                   <button type="button" aria-pressed={project.mode === 'trifold'} onClick={() => switchMode('trifold')} className={'min-h-20 rounded-xl border p-3 text-left ' + (project.mode === 'trifold' ? 'border-[#2563eb] bg-[#eff6ff]' : 'border-[#e2e3dc] bg-white')}><LayoutTemplate size={18} className="mb-2 text-[#2563eb]" /><span className="block text-xs font-bold text-[#1e293b]">Tri-fold brochure</span><span className="mt-1 block text-[10px] text-[#64748b]">Six independent panels</span></button>
                 </div>
               </div>
              <div className="border-t border-[#e5e5de] pt-4">
                <label className={labelClass}>Canvas format</label>
                <select className={inputClass} value={project.size} onChange={e => setProject(old => ({ ...old, size: e.target.value as Project['size'] }))}>
                  {Object.entries(CARD_SIZES).map(([id, v]) => <option key={id} value={id}>{v.label} · {v.w} × {v.h}</option>)}
                </select>
              </div>
              <div className="border-t border-[#e5e5de] pt-4">
                <p className={labelClass}>Colour direction</p>
                <div className="mb-3 grid grid-cols-3 gap-2">
                  <label className="text-[10px] text-[#7c8980]">Background 1<input aria-label="First background colour" type="color" className="mt-1 h-10 w-full cursor-pointer rounded-lg border border-[#d9ded8] bg-white p-1" value={design.backgroundA} onChange={e => patchDesign({ backgroundA: e.target.value })} /></label>
                  <label className="text-[10px] text-[#7c8980]">Background 2<input aria-label="Second background colour" type="color" className="mt-1 h-10 w-full cursor-pointer rounded-lg border border-[#d9ded8] bg-white p-1" value={design.backgroundB} onChange={e => patchDesign({ backgroundB: e.target.value })} /></label>
                  <label className="text-[10px] text-[#7c8980]">Accent<input aria-label="Accent colour" type="color" className="mt-1 h-10 w-full cursor-pointer rounded-lg border border-[#d9ded8] bg-white p-1" value={design.accent} onChange={e => patchDesign({ accent: e.target.value })} /></label>
                </div>
                <div className="flex flex-wrap gap-2">{PALETTE.map(c => <button key={c} type="button" aria-label={'Apply colour ' + c} aria-pressed={design.accent.toLowerCase() === c.toLowerCase()} onClick={() => patchDesign({ accent: c })} className={'h-8 w-8 rounded-full border-2 transition ' + (design.accent.toLowerCase() === c.toLowerCase() ? 'border-[#253c34] ring-2 ring-[#d6c49b]' : 'border-white shadow-sm')} style={{ backgroundColor: c }} />)}</div>
              </div>
              <div className="border-t border-[#e5e5de] pt-4">
                <label className={labelClass}>Frame & finish</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['none', 'thin', 'double', 'gold', 'dotted'] as Design['border'][]).map(b => <button key={b} type="button" aria-pressed={design.border === b} onClick={() => patchDesign({ border: b }, true)} className={'min-h-10 rounded-lg border text-[10px] font-semibold capitalize ' + (design.border === b ? 'border-[#9e8554] bg-[#eee8d9] text-[#604d2d]' : 'border-[#dfe1d9] bg-white text-[#647169]')}>{b === 'none' ? 'No frame' : b}</button>)}
                </div>
              </div>
              <div className="border-t border-[#e5e5de] pt-4">
                <div className="mb-2 flex items-center justify-between"><p className={labelClass}>Typography & composition</p><span className="text-[9px] text-[#9a8456]">Fine control</span></div>
                <label className={labelClass}>Typeface</label>
                <select className={inputClass} value={design.fontId} onChange={e => patchDesign({ fontId: e.target.value }, true)}>
                  {FONTS.map(font => <option key={font.id} value={font.id}>{font.name}</option>)}
                </select>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <label className="text-[10px] text-[#7c8980]">Headline colour<input type="color" aria-label="Headline colour" className="mt-1 h-10 w-full cursor-pointer rounded-lg border border-[#d9ded8] bg-white p-1" value={design.headlineColor} onChange={e => patchDesign({ headlineColor: e.target.value })} /></label>
                  <label className="text-[10px] text-[#7c8980]">Body colour<input type="color" aria-label="Body text colour" className="mt-1 h-10 w-full cursor-pointer rounded-lg border border-[#d9ded8] bg-white p-1" value={design.textColor} onChange={e => patchDesign({ textColor: e.target.value })} /></label>
                </div>
                <div className="mt-3">
                  <p className={labelClass}>Text alignment</p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {([{id:'left',Icon:AlignLeft},{id:'center',Icon:AlignCenter},{id:'right',Icon:AlignRight}] as const).map(item => <button key={item.id} type="button" aria-label={item.id + ' align'} aria-pressed={design.align === item.id} onClick={() => patchDesign({ align: item.id }, true)} className={'flex min-h-10 items-center justify-center rounded-lg border ' + (design.align === item.id ? 'border-[#a88e5a] bg-[#eee8d9] text-[#5d4b2e]' : 'border-[#e1e2da] bg-white text-[#758178]')}><item.Icon size={16}/></button>)}
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" aria-pressed={design.bold} onClick={() => patchDesign({ bold: !design.bold }, true)} className={'min-h-10 flex-1 rounded-lg border text-xs font-semibold ' + (design.bold ? 'border-[#a88e5a] bg-[#eee8d9] text-[#5d4b2e]' : 'border-[#e1e2da] bg-white text-[#758178]')}><Bold className="mr-1 inline" size={14}/> Bold</button>
                  <button type="button" aria-pressed={design.italic} onClick={() => patchDesign({ italic: !design.italic }, true)} className={'min-h-10 flex-1 rounded-lg border text-xs font-semibold ' + (design.italic ? 'border-[#a88e5a] bg-[#eee8d9] text-[#5d4b2e]' : 'border-[#e1e2da] bg-white text-[#758178]')}><Italic className="mr-1 inline" size={14}/> Italic</button>
                  <button type="button" aria-pressed={design.shadow} onClick={() => patchDesign({ shadow: !design.shadow }, true)} className={'min-h-10 flex-1 rounded-lg border text-xs font-semibold ' + (design.shadow ? 'border-[#a88e5a] bg-[#eee8d9] text-[#5d4b2e]' : 'border-[#e1e2da] bg-white text-[#758178]')}>Shadow</button>
                  <button type="button" aria-pressed={design.outline} onClick={() => patchDesign({ outline: !design.outline }, true)} className={'min-h-10 flex-1 rounded-lg border text-xs font-semibold ' + (design.outline ? 'border-[#a88e5a] bg-[#eee8d9] text-[#5d4b2e]' : 'border-[#e1e2da] bg-white text-[#758178]')}>Outline</button>
                </div>
                <label className="mt-3 block text-[10px] text-[#718078]">Headline size · {Math.round(design.headlineScale * 100)}%<input type="range" min="65" max="145" value={Math.round(design.headlineScale * 100)} onChange={e => patchDesign({ headlineScale: Number(e.target.value) / 100 })} className="mt-1 w-full accent-[#315c4d]"/></label>
                <label className="mt-3 block text-[10px] text-[#718078]">Message size · {Math.round(design.messageScale * 100)}%<input type="range" min="65" max="140" value={Math.round(design.messageScale * 100)} onChange={e => patchDesign({ messageScale: Number(e.target.value) / 100 })} className="mt-1 w-full accent-[#315c4d]"/></label>
                <label className="mt-3 block text-[10px] text-[#718078]">Line spacing · {design.lineSpacing.toFixed(2)}<input type="range" min="0.9" max="1.8" step="0.05" value={design.lineSpacing} onChange={e => patchDesign({ lineSpacing: Number(e.target.value) })} className="mt-1 w-full accent-[#315c4d]"/></label>
              </div>
              <div className="border-t border-[#e5e5de] pt-4">
                <WatermarkControls value={watermarkValueOf(design)} placeholder="Your brand, signature or URL" onChange={value => patchDesign(watermarkPatch(value))} note="Applies to this card side. Tap the watermark on the live preview to drag, resize, rotate or delete it. PNG, JPG, print PDF, GIF and live-card exports include it without the editing handles; Clean preview hides the handles." />
              </div>
            </>}

            {tab === 'content' && <>
              {occasion === 'eid' && <div className="rounded-xl border border-[#e4e1d7] bg-[#f1eee5] p-3">
                <p className="mb-2 text-[10px] font-bold uppercase tracking-[.14em] text-[#7f765f]">Eid occasion</p>
                <div className="grid grid-cols-2 gap-1.5">
                  <button type="button" aria-pressed={!isAdha} onClick={() => patchDesign({ headline: 'Eid-ul-Fitr Mubarak' }, true)} className={'min-h-10 rounded-lg text-xs font-semibold ' + (!isAdha ? 'bg-[#284b40] text-white' : 'bg-white text-[#68766d]')}>Eid-ul-Fitr</button>
                  <button type="button" aria-pressed={isAdha} onClick={() => patchDesign({ headline: 'Eid-ul-Adha Mubarak' }, true)} className={'min-h-10 rounded-lg text-xs font-semibold ' + (isAdha ? 'bg-[#284b40] text-white' : 'bg-white text-[#68766d]')}>Eid-ul-Adha</button>
                </div>
              </div>}
              <div className="flex items-start justify-between gap-3 rounded-xl border border-[#e3e3da] bg-white p-3">
                <div><p className="text-xs font-bold text-[#2d4138]">{faceName(project.activeFace, project.mode)}</p><p className="mt-1 text-[10px] text-[#879188]">{FACE_META[project.activeFace].sub}</p></div>
                <span className="rounded-full bg-[#edf2ec] px-2.5 py-1 text-[9px] font-bold uppercase tracking-wider text-[#527060]">Editing this side</span>
              </div>
              {occasion === 'new-year' && <div className="rounded-xl border border-[#e4e1d7] bg-[#f1eee5] p-3">
                <p className="mb-2 text-[10px] font-bold uppercase tracking-[.14em] text-[#7f765f]">Headline presets</p>
                <div className="flex flex-wrap gap-1.5">{['Happy New Year 2027', 'نیا سال مبارک', 'Naya Saal Mubarak', 'Happy 2027!', 'Welcome 2027'].map(preset => <button key={preset} type="button" dir="auto" aria-pressed={design.headline === preset} onClick={() => patchDesign({ headline: preset }, true)} className={'min-h-10 rounded-lg px-3 text-xs font-semibold ' + (design.headline === preset ? 'bg-[#284b40] text-white' : 'bg-white text-[#68766d]')}>{preset}</button>)}</div>
              </div>}
              <div><label className={labelClass} htmlFor="studio-recipient">Recipient / opening line</label><input id="studio-recipient" dir="auto" className={inputClass} value={design.recipient} onChange={e => patchDesign({ recipient: e.target.value })} placeholder="Dear friends, / پیارے..." /></div>
              <div><label className={labelClass} htmlFor="studio-headline">Main headline</label><input id="studio-headline" dir="auto" className={inputClass} value={design.headline} onChange={e => patchDesign({ headline: e.target.value })} placeholder="Your headline" /></div>
              <div><label className={labelClass} htmlFor="studio-message">Message</label><textarea id="studio-message" dir="auto" rows={5} className={inputClass + ' resize-y'} value={design.message} onChange={e => patchDesign({ message: e.target.value })} placeholder="Write a personal note or business message…" /><p className="mt-1 text-[10px] leading-relaxed text-[#89938b]">English, Urdu, Arabic and Roman Urdu supported. Text is fitted to the composition to reduce collisions.</p></div>
              <div><label className={labelClass} htmlFor="studio-sender">Sign-off / sender</label><input id="studio-sender" dir="auto" className={inputClass} value={design.sender} onChange={e => patchDesign({ sender: e.target.value })} placeholder="With love, The Ahmed Family" /></div>
              <div>
                <div className="mb-2 flex items-center justify-between"><p className={labelClass}>Curated message library</p><button type="button" className="text-[10px] font-semibold text-[#a18856]" onClick={() => patchDesign({ message: availableGreetings[Math.floor(Math.random() * availableGreetings.length)]?.text || design.message }, true)}>Surprise me</button></div>
                <div className="mb-2 flex gap-1 overflow-x-auto pb-1">{greetingsCategoryList.map(cat => <button key={cat} type="button" onClick={() => setGreetingCategory(cat)} className={'min-h-8 shrink-0 rounded-full px-3 text-[10px] font-semibold ' + (greetingCategory === cat ? 'bg-[#284b40] text-white' : 'bg-white text-[#68766d]')}>{cat}</button>)}</div>
                <div className="max-h-52 space-y-1 overflow-auto pr-1">{filteredGreetings.map((g, i) => <button key={i} type="button" dir="auto" className="block min-h-11 w-full rounded-lg border border-transparent bg-white px-3 py-2 text-left text-[11px] leading-relaxed text-[#536159] hover:border-[#c7b486] hover:bg-[#fffdf6]" onClick={() => patchDesign({ message: g.text }, true)}><span className="mr-1 font-bold text-[#9c8150]">{g.category} ·</span>{g.text}</button>)}</div>
              </div>
            </>}

            {tab === 'elements' && <>
              <div>
                <div className="mb-2 flex items-center justify-between"><p className={labelClass}>Shapes</p><span className="text-[10px] text-[#909991]">Tap to add to your card</span></div>
                <div className="grid grid-cols-4 gap-2">
                  {SHAPE_DEFS.map(def => <button key={def.kind} type="button" title={'Add ' + def.label + ' shape'} aria-label={'Add ' + def.label + ' shape'} onClick={() => addShape(def.kind, def.label)} className="flex aspect-square min-h-14 flex-col items-center justify-center gap-1 rounded-xl border border-[#e1e3da] bg-white shadow-sm transition hover:-translate-y-0.5 hover:border-[#bba36f] hover:shadow-md">
                    <ShapeGlyph kind={def.kind} fill={design.accent} stroke={def.kind === 'line' ? design.accent : 'none'} strokeWidth={def.kind === 'line' ? 7 : 4} style={{ width: 30, height: 30 }} />
                    <span className="px-0.5 text-center text-[8.5px] font-semibold leading-tight text-[#68766d]">{def.label.replace(' rectangle', '')}</span>
                  </button>)}
                </div>
                <p className="mt-2 text-[10px] leading-relaxed text-[#89938b]">Shapes land in the centre of this card side. Drag to move (dotted guides snap to centre/middle), use the corner handle to resize, the top handle to rotate, and the side buttons to copy or delete. Fill, outline and opacity are in the selected-layer editor below.</p>
              </div>
              <div className="border-t border-[#e5e5de] pt-4">
                <div className="mb-2 flex items-center justify-between"><p className={labelClass}>Sticker library</p><span className="text-[10px] text-[#909991]">Tap to add to your card</span></div>
                <div className="relative"><Search className="absolute left-3 top-3 text-[#9aa39c]" size={14} /><input className={inputClass + ' pl-9'} value={stickerSearch} onChange={e => setStickerSearch(e.target.value)} placeholder="Find a motif, sticker or symbol…" /></div>
                <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1">{stickerCategories.map(cat => <button key={cat} type="button" onClick={() => setStickerCategory(cat)} className={'min-h-8 shrink-0 rounded-full px-3 text-[10px] font-semibold ' + (stickerCategory === cat ? 'bg-[#284b40] text-white' : 'bg-white text-[#68766d]')}>{cat}</button>)}</div>
                <div className="mt-2 grid grid-cols-4 gap-2">
                  {filteredStickers.map((item: any, i) => <button key={(item.id || item.name) + i} type="button" title={'Add ' + item.name} onClick={() => addSticker({ name: item.name, emoji: item.emoji || '', src: item.src, ar: item.ar })} className="flex aspect-square min-h-14 items-center justify-center rounded-xl border border-[#e1e3da] bg-white text-2xl shadow-sm transition hover:-translate-y-0.5 hover:border-[#bba36f] hover:shadow-md">{item.src ? <img src={item.src} alt="" className="h-12 w-12 object-contain" /> : item.emoji}</button>)}
                </div>
                {filteredStickers.length === 0 && <p className="py-5 text-center text-xs text-[#879189]">No matching elements found.</p>}
              </div>
              <div className="border-t border-[#e5e5de] pt-4">
                <p className={labelClass}>Add your own elements</p>
                <div className="grid grid-cols-2 gap-2">
                  <label className={smallButton + ' cursor-pointer'}><ImagePlus size={14} /> Upload photo<input type="file" accept="image/*" className="sr-only" onChange={e => { addPhoto(e.target.files?.[0]); e.currentTarget.value = '' }} /></label>
                  <button type="button" className={smallButton} onClick={addTextLayer}><Plus size={14} /> Add text layer</button>
                </div>
              </div>
              <div className="border-t border-[#e5e5de] pt-4">
                <div className="mb-2 flex items-center justify-between"><p className={labelClass}>Layer stack</p><span className="text-[10px] text-[#879189]">{design.layers.length} elements</span></div>
                <div className="space-y-1.5">{design.layers.map((layer, i) => <div key={layer.id} className={'flex items-center gap-2 rounded-xl border p-2 ' + (selectedLayer === layer.id ? 'border-[#b49a66] bg-[#f0ebdf]' : 'border-[#e3e4dc] bg-white')}>
                  <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left" onClick={() => setSelectedLayer(layer.id)}><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#edf0e9] text-sm">{layer.kind === 'photo' ? '▧' : layer.kind === 'text' ? 'T' : layer.kind === 'shape' && layer.shape ? <ShapeGlyph kind={layer.shape} fill={layer.color} stroke={layer.stroke ?? 'none'} strokeWidth={Math.max(layer.strokeWidth ?? 0, layer.shape === 'line' ? 7 : 0)} style={{ width: 20, height: 20 }} /> : layer.emoji || '✦'}</span><span className="truncate text-[11px] font-semibold text-[#4c5a51]">{layer.name || ('Layer ' + (i + 1))}</span></button>
                  <button type="button" title="Move layer backward" aria-label="Move layer backward" disabled={i === 0} onClick={() => moveLayer(layer.id, -1)} className="rounded-lg p-2 text-[#829087] hover:bg-white disabled:opacity-30">↓</button>
                  <button type="button" title="Move layer forward" aria-label="Move layer forward" disabled={i === design.layers.length - 1} onClick={() => moveLayer(layer.id, 1)} className="rounded-lg p-2 text-[#829087] hover:bg-white disabled:opacity-30">↑</button>
                  <button type="button" title="Duplicate layer" onClick={() => duplicateLayer(layer)} className="rounded-lg p-2 text-[#829087] hover:bg-white"><Copy size={13} /></button>
                  <button type="button" title="Delete layer" onClick={() => deleteLayer(layer.id)} className="rounded-lg p-2 text-[#a66f68] hover:bg-white"><Trash2 size={13} /></button>
                </div>)}
                {design.layers.length === 0 && <p className="rounded-xl border border-dashed border-[#d6dcd3] bg-white/60 px-3 py-5 text-center text-xs text-[#89948b]">Your layers will appear here. Add a photo, motif or custom text to get started.</p>}
                </div>
              </div>
              {selectedLayer && design.layers.find(l => l.id === selectedLayer) && (() => {
                const layer = design.layers.find(l => l.id === selectedLayer)!
                return <div className="space-y-3 rounded-xl border border-[#dfe1d9] bg-white p-3">
                  <div className="flex items-center justify-between"><p className="text-xs font-bold text-[#34483e]">Edit selected layer</p><button type="button" className="rounded-lg p-1.5 text-[#88928b] hover:bg-[#f2f3ed]" onClick={() => setSelectedLayer(null)}><X size={14} /></button></div>
                  {layer.kind === 'text' && <div><label className={labelClass}>Text content</label><input className={inputClass} value={layer.text || ''} onChange={e => updateLayer({ text: e.target.value })} /></div>}
                  {layer.kind === 'shape' && layer.shape && <>
                    <div>
                      <p className={labelClass}>Shape</p>
                      <div className="flex flex-wrap gap-1.5">
                        {SHAPE_DEFS.map(def => <button key={def.kind} type="button" title={def.label} aria-label={'Change to ' + def.label + ' shape'} aria-pressed={layer.shape === def.kind} onClick={() => updateLayer({ shape: def.kind, name: def.label + ' shape' })} className={'flex h-10 w-10 items-center justify-center rounded-lg border ' + (layer.shape === def.kind ? 'border-[#2563eb] bg-[#eff6ff]' : 'border-[#e1e3da] bg-white')}>
                          <ShapeGlyph kind={def.kind} fill={layer.color} stroke={layer.stroke && layer.stroke !== 'none' ? layer.stroke : def.kind === 'line' ? layer.color : 'none'} strokeWidth={Math.max(layer.strokeWidth ?? 0, def.kind === 'line' ? 7 : 0)} style={{ width: 24, height: 24 }} />
                        </button>)}
                      </div>
                    </div>
                    {layer.shape !== 'line' && <ShapeColorChips label="Fill colour" value={layer.color} onChange={color => updateLayer({ color })} />}
                    <ShapeColorChips label={layer.shape === 'line' ? 'Line colour' : 'Outline colour'} value={layer.stroke ?? 'none'} onChange={stroke => updateLayer({ stroke, strokeWidth: stroke === 'none' ? layer.strokeWidth : Math.max(layer.strokeWidth ?? 0, 3) })} />
                    <label className="block text-[10px] text-[#718078]">{layer.shape === 'line' ? 'Line thickness' : 'Outline width'} · {layer.strokeWidth ?? 0}<input type="range" min="0" max="24" step="1" value={layer.strokeWidth ?? 0} onChange={e => updateLayer({ strokeWidth: Number(e.target.value), stroke: Number(e.target.value) > 0 && (!layer.stroke || layer.stroke === 'none') ? (layer.color === 'none' ? '#d8b66e' : layer.color) : layer.stroke })} className="mt-1 w-full accent-[#315c4d]" /></label>
                    <label className="block text-[10px] text-[#718078]">Width · {Math.round(layer.w * 100)}%<input type="range" min="4" max="96" value={Math.round(layer.w * 100)} onChange={e => { const w = Number(e.target.value) / 100; updateLayer({ w, x: Math.min(layer.x, 1 - w) }) }} className="mt-1 w-full accent-[#315c4d]" /></label>
                    <label className="block text-[10px] text-[#718078]">Height · {Math.round(layer.h * 100)}%<input type="range" min="2" max="96" value={Math.round(layer.h * 100)} onChange={e => { const h = Number(e.target.value) / 100; updateLayer({ h, y: Math.min(layer.y, 1 - h) }) }} className="mt-1 w-full accent-[#315c4d]" /></label>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" className={smallButton} onClick={() => duplicateLayer(layer)}><Copy size={13} /> Copy shape</button>
                      <button type="button" className={smallButton} onClick={() => updateLayer({ x: 0.5 - layer.w / 2 })}>Centre ↔</button>
                      <button type="button" className={smallButton} onClick={() => updateLayer({ y: 0.5 - layer.h / 2 })}>Middle ↕</button>
                      <button type="button" className={smallButton} onClick={() => { deleteLayer(layer.id); setStatus(layer.name + ' deleted.') }}><Trash2 size={13} /> Delete</button>
                    </div>
                  </>}
                  <label className="block text-[10px] text-[#718078]">Horizontal position · {Math.round(layer.x * 100)}%<input type="range" min="4" max="96" value={Math.round(layer.x * 100)} onChange={e => updateLayer({ x: Number(e.target.value) / 100 })} className="mt-1 w-full accent-[#315c4d]" /></label>
                  <label className="block text-[10px] text-[#718078]">Vertical position · {Math.round(layer.y * 100)}%<input type="range" min="4" max="96" value={Math.round(layer.y * 100)} onChange={e => updateLayer({ y: Number(e.target.value) / 100 })} className="mt-1 w-full accent-[#315c4d]" /></label>
                  <label className="block text-[10px] text-[#718078]">Scale · {Math.round(layer.w * 100)}%<input type="range" min="5" max="90" value={Math.round(layer.w * 100)} onChange={e => { const w = Number(e.target.value) / 100; updateLayer({ w, h: Math.min(0.96, w * layer.h / Math.max(0.001, layer.w)), x: Math.min(layer.x, 1 - w) }) }} className="mt-1 w-full accent-[#315c4d]" /></label>
                  <label className="block text-[10px] text-[#718078]">Rotation · {layer.rotation}°<input type="range" min="-180" max="180" value={layer.rotation} onChange={e => updateLayer({ rotation: Number(e.target.value) })} className="mt-1 w-full accent-[#315c4d]" /></label>
                  <label className="block text-[10px] text-[#718078]">Opacity · {Math.round(layer.opacity * 100)}%<input type="range" min="10" max="100" value={Math.round(layer.opacity * 100)} onChange={e => updateLayer({ opacity: Number(e.target.value) / 100 })} className="mt-1 w-full accent-[#315c4d]" /></label>
                  {layer.kind === 'photo' && <div><label className={labelClass}>Photo mask</label><select className={inputClass} value={layer.frame} onChange={e => updateLayer({ frame: e.target.value as Layer['frame'] })}><option value="none">No frame</option><option value="rounded">Rounded corners</option><option value="circle">Circle crop</option></select></div>}
                </div>
              })()}
            </>}

            {tab === 'brand' && <>
              <div className="rounded-xl border border-[#e1e3da] bg-white p-3.5">
                <div className="flex items-start justify-between gap-3"><div><p className="text-sm font-bold text-[#2f443a]">Business identity</p><p className="mt-1 text-[10px] leading-relaxed text-[#89938b]">Use the same brand identity across the outer and inner panels.</p></div><label className="flex min-h-9 items-center gap-2 text-[10px] font-semibold text-[#587061]"><input type="checkbox" checked={project.brand.enabled} onChange={e => patchBrand({ enabled: e.target.checked })} className="h-4 w-4 accent-[#315c4d]" /> Show brand</label></div>
              </div>
              <div><label className={labelClass}>Business / organisation name</label><input className={inputClass} value={project.brand.name} onChange={e => patchBrand({ name: e.target.value })} placeholder="Your business name" /></div>
              <div><label className={labelClass}>Tagline</label><input className={inputClass} value={project.brand.tagline} onChange={e => patchBrand({ tagline: e.target.value })} placeholder="A short brand promise" /></div>
              <div><label className={labelClass}>Website / landing page</label><div className="relative"><Globe className="absolute left-3 top-3 text-[#9aa39c]" size={14} /><input className={inputClass + ' pl-9'} value={project.brand.website} onChange={e => patchBrand({ website: e.target.value })} placeholder="https://yourbusiness.com" /></div></div>
              <div className="grid grid-cols-2 gap-2"><div><label className={labelClass}>Email</label><div className="relative"><Mail className="absolute left-3 top-3 text-[#9aa39c]" size={14} /><input className={inputClass + ' pl-8'} value={project.brand.email} onChange={e => patchBrand({ email: e.target.value })} placeholder="hello@..." /></div></div><div><label className={labelClass}>Phone</label><div className="relative"><Phone className="absolute left-3 top-3 text-[#9aa39c]" size={14} /><input className={inputClass + ' pl-8'} value={project.brand.phone} onChange={e => patchBrand({ phone: e.target.value })} placeholder="+92 ..." /></div></div></div>
              <div><label className={labelClass}>Address / location</label><input className={inputClass} value={project.brand.address} onChange={e => patchBrand({ address: e.target.value })} placeholder="Business address" /></div>
              <div><label className={labelClass}>Call to action</label><input className={inputClass} value={project.brand.cta} onChange={e => patchBrand({ cta: e.target.value })} placeholder="Book a consultation · Visit us" /></div>
              <div><label className={labelClass}>Logo file</label><label className={smallButton + ' w-full cursor-pointer'}><Upload size={14} /> {project.brand.logo ? 'Replace business logo' : 'Upload transparent logo'}<input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" className="sr-only" onChange={e => { const file = e.target.files?.[0]; e.currentTarget.value = ''; if (!file) return; if (file.size > 5 * 1024 * 1024) { setStatus('Logo must be smaller than 5 MB.'); return } const reader = new FileReader(); reader.onload = () => patchBrand({ logo: String(reader.result || ''), enabled: true }); reader.readAsDataURL(file) }} /></label>{project.brand.logo && <button type="button" onClick={() => patchBrand({ logo: '' })} className="mt-2 text-[10px] font-semibold text-[#a15f56]">Remove logo</button>}</div>
              <label className="flex min-h-11 items-center gap-2 text-xs text-[#68766d]"><input type="checkbox" checked={project.brand.qrEnabled} onChange={e => patchBrand({ qrEnabled: e.target.checked })} className="h-4 w-4 accent-[#315c4d]" /><QrCode size={15} /> Add a scannable QR code to the back / contact panel</label>
              <div className="rounded-xl border border-[#e2e4dd] bg-[#f0f2ec] p-3 text-[10px] leading-relaxed text-[#728078]">Business name, logo, contact details and QR are designed for the reverse side or inside-right panel. Review placement and safe margins before sending to print.</div>
            </>}

            {tab === 'share' && isAppStudio && <>
              <div className="rounded-xl border border-[#dfe2d8] bg-white p-3.5">
                <p className="text-sm font-bold text-[#31473b]">Share your card</p>
                <p className="mt-1 text-[10px] leading-relaxed text-[#89938b]">Share the current design using your device or a social channel.</p>
                <button type="button" className={primaryButton + ' mt-3 w-full'} disabled={busy} onClick={shareDesign}><Share2 size={14}/> Share image</button>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <a className={smallButton} href={'https://wa.me/?text=' + shareCaption + '%20' + sharePage} target="_blank" rel="noreferrer">WhatsApp</a>
                  <a className={smallButton} href={'https://t.me/share/url?url=' + sharePage + '&text=' + shareCaption} target="_blank" rel="noreferrer">Telegram</a>
                  <a className={smallButton} href={'https://twitter.com/intent/tweet?text=' + shareCaption + '&url=' + sharePage} target="_blank" rel="noreferrer">X</a>
                  <a className={smallButton} href={'https://www.facebook.com/sharer/sharer.php?u=' + sharePage} target="_blank" rel="noreferrer">Facebook</a>
                  <a className={smallButton + ' col-span-2'} href={'mailto:?subject=' + shareSubject + '&body=' + shareCaption + '%0A' + sharePage}>Email</a>
                </div>
              </div>
              <div className="rounded-xl border border-[#dfe2d8] bg-white p-3.5">
                <p className="text-sm font-bold text-[#31473b]">Send or download</p>
                <p className="mt-1 text-[10px] leading-relaxed text-[#89938b]">Choose a file format for printing, messaging or archiving.</p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button type="button" className={primaryButton + ' w-full'} disabled={busy} onClick={() => exportImage('image/png')}><Download size={14}/> PNG</button>
                  <button type="button" className={smallButton + ' w-full'} disabled={busy} onClick={() => exportImage('image/jpeg')}><FileImage size={14}/> JPEG</button>
                  <button type="button" className={smallButton + ' w-full'} disabled={busy} onClick={exportPdf}><FileText size={14}/> Print PDF</button>
                  <button type="button" className={smallButton + ' w-full'} disabled={busy} onClick={exportBundle}><FolderOpen size={14}/> Full bundle</button>
                </div>
              </div>
              <p className="text-[10px] leading-relaxed text-[#89938b]">Artwork is rendered locally in your browser. Social links share the greeting text and studio URL; Share image uses your device’s native share sheet where available.</p>
            </>}

            {tab === 'print' && <>
              {isAppStudio && <div className="rounded-xl border border-[#dfe2d8] bg-white p-3.5">
                <p className="text-sm font-bold text-[#31473b]">Quick exports</p>
                <p className="mt-1 text-[10px] leading-relaxed text-[#89938b]">Download the current card face or share it directly.</p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button type="button" className={primaryButton + ' w-full'} disabled={busy} onClick={() => exportImage('image/png')}><Download size={14}/> PNG</button>
                  <button type="button" className={smallButton + ' w-full'} disabled={busy} onClick={() => exportImage('image/jpeg')}><FileImage size={14}/> JPEG</button>
                  <button type="button" className={smallButton + ' w-full col-span-2'} disabled={busy} onClick={shareDesign}><Share2 size={14}/> Share image</button>
                </div>
              </div>}
              <div className="rounded-xl border border-[#dfe2d8] bg-white p-3.5">
                <p className="text-sm font-bold text-[#31473b]">Production setup</p>
                <p className="mt-1 text-[10px] leading-relaxed text-[#89938b]">Prepare artwork for home printing, a local print shop or a professional finishing workflow.</p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button type="button" aria-pressed={project.mode === 'card'} onClick={() => switchMode('card')} className={'min-h-20 rounded-xl border p-3 text-left ' + (project.mode === 'card' ? 'border-[#a58b5a] bg-[#f3eee2]' : 'border-[#e2e3dc] bg-white')}><PanelTop size={18} className="mb-2 text-[#876e42]" /><span className="block text-xs font-bold text-[#3e5147]">Two-sided card</span><span className="mt-1 block text-[9px] text-[#8b958d]">Front + reverse</span></button>
                  <button type="button" aria-pressed={project.mode === 'trifold'} onClick={() => switchMode('trifold')} className={'min-h-20 rounded-xl border p-3 text-left ' + (project.mode === 'trifold' ? 'border-[#a58b5a] bg-[#f3eee2]' : 'border-[#e2e3dc] bg-white')}><LayoutTemplate size={18} className="mb-2 text-[#876e42]" /><span className="block text-xs font-bold text-[#3e5147]">Tri-fold brochure</span><span className="mt-1 block text-[9px] text-[#8b958d]">Six independent panels</span></button>
                </div>
              </div>
              <div><label className={labelClass}>Print stock / sheet size</label><select className={inputClass} value={project.print.paper} onChange={e => patchPrint({ paper: e.target.value as PrintOptions['paper'] })}>{Object.entries(PRINT_SIZES).map(([id, p]) => <option key={id} value={id}>{p.label}</option>)}</select></div>
              <div><label className={labelClass}>Output resolution · {project.print.quality} DPI</label><select className={inputClass} value={project.print.quality} onChange={e => patchPrint({ quality: e.target.value as PrintOptions['quality'] })}><option value="300">300 DPI · professional print</option><option value="240">240 DPI · high quality</option><option value="150">150 DPI · draft / quick proof</option></select></div>
              <div><label className={labelClass}>Bleed · {project.print.bleed} mm</label><input type="range" min="0" max="5" step="0.5" className="w-full accent-[#315c4d]" value={project.print.bleed} onChange={e => patchPrint({ bleed: Number(e.target.value) })} /><p className="mt-1 text-[9px] text-[#89938b]">Adds printable artwork beyond the trim edge. Confirm your printer's specification.</p></div>
              <div><label className={labelClass}>Safe area · {project.print.safeMargin} mm</label><input type="range" min="2" max="12" step="1" className="w-full accent-[#315c4d]" value={project.print.safeMargin} onChange={e => patchPrint({ safeMargin: Number(e.target.value) })} /><p className="mt-1 text-[9px] text-[#89938b]">Keep text and logos inside this margin. Guide is shown in the studio; artwork exports clean.</p></div>
              <div className="space-y-2 rounded-xl border border-[#e1e3db] bg-white p-3">
                <label className="flex min-h-9 items-center gap-2 text-xs text-[#65736a]"><input type="checkbox" className="h-4 w-4 accent-[#315c4d]" checked={project.print.cropMarks} onChange={e => patchPrint({ cropMarks: e.target.checked })} /> Add crop marks to PDF</label>
                <label className="flex min-h-9 items-center gap-2 text-xs text-[#65736a]"><input type="checkbox" className="h-4 w-4 accent-[#315c4d]" checked={project.print.foldGuides} onChange={e => patchPrint({ foldGuides: e.target.checked })} /> Add fold guides to preview and PDF</label>
                {project.mode === 'card' && <label className="flex min-h-9 items-center gap-2 text-xs text-[#65736a]"><input type="checkbox" className="h-4 w-4 accent-[#315c4d]" checked={project.print.includeBack} onChange={e => patchPrint({ includeBack: e.target.checked })} /> Include back side in PDF</label>}
                {project.mode === 'card' && <div><label className={labelClass}>Duplex / flip orientation</label><select className={inputClass} value={project.print.duplex} onChange={e => patchPrint({ duplex: e.target.value as PrintOptions['duplex'] })}><option value="flip-short">Flip on short edge</option><option value="flip-long">Flip on long edge</option></select></div>}
              </div>
              <button type="button" className={primaryButton + ' w-full'} disabled={busy} onClick={exportPdf}><Printer size={15} /> Export print-ready PDF</button>
              <button type="button" className={smallButton + ' w-full'} disabled={busy} onClick={exportBundle}><FolderOpen size={14} /> Export full production bundle</button>
              <div className="rounded-xl border border-[#e2e4dd] bg-[#eff2ec] p-3.5">
                <button type="button" className="flex w-full items-center justify-between text-left text-xs font-bold text-[#40554a]" onClick={() => setShowPrintHelp(!showPrintHelp)}>Print shop hand-off notes <ChevronDown size={14} className={showPrintHelp ? 'rotate-180' : ''} /></button>
                {showPrintHelp && <div className="mt-2 space-y-2 text-[10px] leading-relaxed text-[#78847b]"><p><strong>Two-sided card:</strong> PDF page 1 is the front; page 2 is the reverse. The flip-edge selector is guidance for the print dialog; confirm the correct duplex setting with your printer before a full run.</p><p><strong>Tri-fold:</strong> PDF page 1 is the outside (Left, Center and Right panels). Page 2 is the inside (Left, Center and Right). Ask your printer to check panel creep and fold allowance on a proof.</p><p><strong>Colour:</strong> Export is RGB. A print shop may convert to its CMYK profile. Request a physical proof for brand-critical colours.</p><p><strong>Bleed:</strong> The PDF extends outside artwork edges into the selected bleed area and includes crop marks. Safe-area guides are a visual reminder, not an automatic content-repositioning lock.</p></div>}
              </div>
              <div className="grid grid-cols-2 gap-2 border-t border-[#e5e5de] pt-4">
                <button type="button" className={smallButton} disabled={busy} onClick={exportGif}><Sparkles size={14} /> Animated GIF</button>
                <button type="button" className={smallButton} disabled={busy} onClick={exportVideo}><Download size={14} /> Motion video</button>
              </div>
            </>}
          </div>
          <div className="border-t border-[#e2e3dc] bg-white/70 px-4 py-3 text-[9px] leading-relaxed text-[#8a958d] sm:px-5">
            <div className="flex items-center gap-1.5"><Cloud size={12} /> Private browser draft · No account required · Project export recommended before clearing browser data</div>
          </div>
        </aside>
      </div>

      {fullPreview && <div className={`stamp-full-preview preview-${fullPreviewBackground}`} role="dialog" aria-modal="true" aria-label="Full-screen greeting card preview">
        <div className="stamp-full-toolbar">
          <label>Preview background
            <select aria-label="Preview background" value={fullPreviewBackground} onChange={event => setFullPreviewBackground(event.target.value as typeof fullPreviewBackground)}>
              <option value="checkerboard">Transparency checkerboard</option>
              <option value="white">White paper</option>
              <option value="contrast">Neutral contrast</option>
            </select>
          </label>
          <div>
            <button type="button" className="studio-secondary" onClick={() => setFullPreviewZoom(100)}>Fit to window</button>
            <button type="button" className="studio-secondary" aria-label="Zoom out" onClick={() => setFullPreviewZoom(value => Math.max(50, value - 10))}><Minus/></button>
            <span>{fullPreviewZoom}%</span>
            <button type="button" className="studio-secondary" aria-label="Zoom in" onClick={() => setFullPreviewZoom(value => Math.min(180, value + 10))}><Plus/></button>
            <button type="button" className="studio-secondary" onClick={() => setFullPreviewZoom(100)}>Reset zoom</button>
            <button type="button" className="studio-icon-button" aria-label="Close full preview" onClick={() => setFullPreview(false)}><X/></button>
          </div>
        </div>
        <div className="stamp-full-art greeting-full-art" style={{ transform: `scale(${fullPreviewZoom / 100})` }}>
          <img src={fullPreviewImage} alt={theme.name + ' greeting card full preview'} />
        </div>
        <p>Press Escape to return to the editor</p>
      </div>}
<div className="studio-app-step-nav"><button type="button" disabled={appStepIndex <= 0} onClick={() => goAppStep(-1)}><ChevronLeft size={15}/> Back</button><span>{appStepLabels[appSteps[appStepIndex]]} · {appStepIndex + 1}/{appSteps.length}</span><button type="button" disabled={appStepIndex >= appSteps.length - 1} onClick={() => goAppStep(1)}>Next <ChevronRight size={15}/></button></div>
      <div className="greeting-studio-footer flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-[#0c1e19] px-4 py-3 text-[9px] text-white/40 sm:px-6">
        <span>Digitalivez Creative Studio · Designed for personal greetings and business print</span>
        <span className="flex items-center gap-1.5"><ShieldCheck size={12} /> Local editing · 300 DPI print export · Editable project file</span>
      </div>
    </section>
  )
}
function isLandscapePaper(paper: PrintOptions['paper']) { return paper === 'a4' || paper === 'letter' }
function cardPrintDimensions(project: Project) {
  const p = PRINT_SIZES[project.print.paper]
  let w = p.w, h = p.h
  if (project.size === 'square') return { w: Math.min(w, h), h: Math.min(w, h) }
  const landscape = project.size === 'landscape'
  if (landscape && w < h) [w, h] = [h, w]
  if (!landscape && w > h) [w, h] = [h, w]
  return { w, h }
}
