// New Year 2027 premium stickers: original code-drawn vector artwork (no third-party assets, no licence risk).
// Delivered as SVG data URIs so they render on canvas and in exports like the other sticker sets.
export type StickerDef = { id: string; name: string; cat: string; ar: number; src: string }

const GOLD = '#c9a45c'
const GOLD_LIGHT = '#e7c476'
const NAVY = '#1d2f47'
const PEARL = '#f8f1e4'

const svg = (inner: string) =>
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240">${inner}</svg>`)

const burst = (cx: number, cy: number, r: number, color: string) => {
  let rays = ''
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6
    const inner = r * 0.38
    const outer = r * (i % 2 ? 0.76 : 1)
    const x1 = (cx + Math.cos(a) * inner).toFixed(1)
    const y1 = (cy + Math.sin(a) * inner).toFixed(1)
    const x2 = (cx + Math.cos(a) * outer).toFixed(1)
    const y2 = (cy + Math.sin(a) * outer).toFixed(1)
    rays += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${color}" stroke-width="5" stroke-linecap="round"/><circle cx="${x2}" cy="${y2}" r="5" fill="${color}"/>`
  }
  return rays + `<circle cx="${cx}" cy="${cy}" r="8" fill="${color}"/>`
}

const star = (cx: number, cy: number, r: number, color: string) => {
  let points = ''
  for (let i = 0; i < 16; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 8
    const rad = i % 2 === 0 ? r : r * 0.43
    points += `${(cx + Math.cos(a) * rad).toFixed(1)},${(cy + Math.sin(a) * rad).toFixed(1)} `
  }
  return `<polygon points="${points.trim()}" fill="${color}"/>`
}

export const STICKER_DEFS: StickerDef[] = [
  {
    id: 'ny-2027-badge', name: '2027 gold badge', cat: '2027', ar: 1,
    src: svg(`<circle cx="120" cy="120" r="104" fill="${NAVY}"/><circle cx="120" cy="120" r="104" fill="none" stroke="${GOLD}" stroke-width="5"/><circle cx="120" cy="120" r="88" fill="none" stroke="${GOLD_LIGHT}" stroke-width="2"/>${star(120, 58, 16, GOLD_LIGHT)}<text x="120" y="140" text-anchor="middle" font-family="Georgia, serif" font-weight="700" font-size="58" fill="${PEARL}">2027</text><text x="120" y="176" text-anchor="middle" font-family="Georgia, serif" font-size="17" letter-spacing="4" fill="${GOLD_LIGHT}">NEW YEAR</text>`),
  },
  {
    id: 'ny-2027-pearl-badge', name: '2027 pearl badge', cat: '2027', ar: 1,
    src: svg(`<circle cx="120" cy="120" r="104" fill="${PEARL}"/><circle cx="120" cy="120" r="104" fill="none" stroke="${GOLD}" stroke-width="5"/><circle cx="120" cy="120" r="88" fill="none" stroke="${GOLD}" stroke-width="2"/>${star(120, 58, 16, GOLD)}<text x="120" y="140" text-anchor="middle" font-family="Georgia, serif" font-weight="700" font-size="58" fill="${NAVY}">2027</text><text x="120" y="176" text-anchor="middle" font-family="Georgia, serif" font-size="17" letter-spacing="4" fill="${GOLD}">NEW YEAR</text>`),
  },
  { id: 'ny-fireworks-gold', name: 'Gold fireworks', cat: 'Fireworks', ar: 1, src: svg(burst(120, 120, 100, GOLD)) },
  { id: 'ny-fireworks-navy', name: 'Navy fireworks', cat: 'Fireworks', ar: 1, src: svg(burst(120, 120, 100, NAVY) + burst(52, 52, 34, GOLD_LIGHT) + burst(192, 190, 30, GOLD_LIGHT)) },
  {
    id: 'ny-sparkler', name: 'Sparkler', cat: 'Fireworks', ar: 1,
    src: svg(`<line x1="78" y1="222" x2="138" y2="104" stroke="${NAVY}" stroke-width="7" stroke-linecap="round"/>${burst(152, 82, 72, GOLD)}`),
  },
  {
    id: 'ny-confetti', name: 'Gold confetti', cat: 'Celebration', ar: 1,
    src: svg(
      Array.from({ length: 22 }, (_, i) => {
        const x = 24 + ((i * 53) % 192)
        const y = 24 + ((i * 71) % 192)
        const color = [GOLD, NAVY, GOLD_LIGHT][i % 3]
        return i % 3 === 0
          ? `<circle cx="${x}" cy="${y}" r="7" fill="${color}"/>`
          : `<rect x="${x - 13}" y="${y - 4}" width="26" height="8" rx="3" fill="${color}" transform="rotate(${(i * 37) % 160} ${x} ${y})"/>`
      }).join('')
    ),
  },
  {
    id: 'ny-balloon-gold', name: 'Gold balloon', cat: 'Celebration', ar: 0.72,
    src: svg(`<ellipse cx="120" cy="92" rx="72" ry="84" fill="${GOLD}"/><ellipse cx="94" cy="62" rx="20" ry="34" fill="${GOLD_LIGHT}" opacity="0.75"/><polygon points="108,174 132,174 120,192" fill="${GOLD}"/><path d="M120 192 q-16 18 0 34 q14 14 2 14" fill="none" stroke="${NAVY}" stroke-width="4" stroke-linecap="round"/>`),
  },
  {
    id: 'ny-balloon-navy', name: 'Navy balloon', cat: 'Celebration', ar: 0.72,
    src: svg(`<ellipse cx="120" cy="92" rx="72" ry="84" fill="${NAVY}"/><ellipse cx="94" cy="62" rx="20" ry="34" fill="#3c5578" opacity="0.8"/>${star(138, 104, 22, GOLD_LIGHT)}<polygon points="108,174 132,174 120,192" fill="${NAVY}"/><path d="M120 192 q16 18 0 34 q-14 14 -2 14" fill="none" stroke="${GOLD}" stroke-width="4" stroke-linecap="round"/>`),
  },
  {
    id: 'ny-midnight-clock', name: 'Midnight clock', cat: '2027', ar: 1,
    src: svg(`<circle cx="120" cy="120" r="102" fill="${PEARL}"/><circle cx="120" cy="120" r="102" fill="none" stroke="${GOLD}" stroke-width="7"/><circle cx="120" cy="120" r="86" fill="none" stroke="${NAVY}" stroke-width="2"/>${Array.from({ length: 12 }, (_, i) => { const a = (i * Math.PI) / 6; const r1 = i % 3 === 0 ? 66 : 74; return `<line x1="${(120 + Math.cos(a) * r1).toFixed(1)}" y1="${(120 + Math.sin(a) * r1).toFixed(1)}" x2="${(120 + Math.cos(a) * 82).toFixed(1)}" y2="${(120 + Math.sin(a) * 82).toFixed(1)}" stroke="${NAVY}" stroke-width="${i % 3 === 0 ? 6 : 3}" stroke-linecap="round"/>` }).join('')}<line x1="120" y1="120" x2="120" y2="52" stroke="${NAVY}" stroke-width="9" stroke-linecap="round"/><line x1="120" y1="120" x2="120" y2="70" stroke="${GOLD}" stroke-width="7" stroke-linecap="round"/><circle cx="120" cy="120" r="9" fill="${GOLD}"/>`),
  },
  { id: 'ny-gold-star', name: 'Gold star', cat: 'Celebration', ar: 1, src: svg(star(120, 120, 104, GOLD) + star(120, 120, 58, GOLD_LIGHT)) },
  {
    id: 'ny-gift', name: 'Gift box', cat: 'Celebration', ar: 1,
    src: svg(`<rect x="42" y="104" width="156" height="112" rx="8" fill="${NAVY}"/><rect x="32" y="76" width="176" height="34" rx="8" fill="${NAVY}"/><rect x="108" y="76" width="24" height="140" fill="${GOLD}"/><ellipse cx="92" cy="56" rx="34" ry="20" fill="none" stroke="${GOLD}" stroke-width="10" transform="rotate(-24 92 56)"/><ellipse cx="148" cy="56" rx="34" ry="20" fill="none" stroke="${GOLD}" stroke-width="10" transform="rotate(24 148 56)"/>`),
  },
  {
    id: 'ny-calendar-2027', name: 'Calendar 2027', cat: '2027', ar: 1,
    src: svg(`<rect x="34" y="46" width="172" height="166" rx="14" fill="${PEARL}" stroke="${GOLD}" stroke-width="5"/><path d="M34 60 a14 14 0 0 1 14-14 h144 a14 14 0 0 1 14 14 v34 H34 Z" fill="${NAVY}"/><circle cx="76" cy="40" r="10" fill="${GOLD}"/><circle cx="164" cy="40" r="10" fill="${GOLD}"/><text x="120" y="160" text-anchor="middle" font-family="Georgia, serif" font-weight="700" font-size="54" fill="${NAVY}">2027</text><text x="120" y="194" text-anchor="middle" font-family="Georgia, serif" font-size="19" letter-spacing="5" fill="${GOLD}">JANUARY</text>`),
  },
]
