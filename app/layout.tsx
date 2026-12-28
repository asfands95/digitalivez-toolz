import type { Metadata, Viewport } from 'next'
import './globals.css'
import './image-tools-studio.css'
import './pdf-tools-studio.css'
import './calculators-studio.css'
import './seo-studio.css'
import './video-studio.css'
import './moon-studio.css'
import { NavigationProgress } from '@/components/navigation-progress'
import { CookieConsent } from '@/components/cookie-consent'
import { SiteSchema } from '@/components/site-schema'
import { FloatingActions } from '@/components/floating-actions'

export const metadata: Metadata = {
  metadataBase: new URL('https://tools.digitalivez.com'),
  title: { default: 'Free Business Tools & Calculators | Digitalivez Tools', template: '%s | Digitalivez Tools' },
  description: 'Free business calculators, browser-based PDF tools, and image tools for freelancers, small businesses, and independent professionals. Smarter tools. Better business decisions.',
  openGraph: {
    title: 'Free Business Tools & Calculators | Digitalivez Tools',
    description: 'Free calculators, PDF utilities, and image tools for small businesses and independent professionals.',
    url: 'https://tools.digitalivez.com/',
    siteName: 'Digitalivez Tools',
    type: 'website',
    images: [{ url: '/og-image-v3.png', width: 1200, height: 630, alt: 'Digitalivez Tools — free studio tools, beautifully made' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Free Business Tools & Calculators | Digitalivez Tools',
    description: 'Free calculators, PDF utilities, and image tools for small businesses and independent professionals.',
    images: ['/og-image-v3.png'],
  },
  applicationName: 'Digitalivez Tools',
  other: { 'google-adsense-account': 'ca-pub-9255177826180888' },
  generator: 'Next.js',
  icons: {
    icon: [
      { url: '/digitalivez-favicon-32.png', type: 'image/png', sizes: '32x32' },
      { url: '/digitalivez-favicon.png', type: 'image/png', sizes: '512x512' },
      { url: '/digitalivez-favicon.ico', type: 'image/x-icon' },
    ],
    apple: [{ url: '/apple-icon.png', type: 'image/png', sizes: '180x180' }],
  },
}

export const viewport: Viewport = {
  colorScheme: 'light dark',
  // Light default; the theme init script / toggle swap this to #0b1220 in dark.
  themeColor: '#ffffff',
  // The on-screen keyboard overlays the visual viewport instead of resizing
  // the layout, so opening it never collapses or scrolls the studio preview.
  interactiveWidget: 'resizes-visual',
}

// Runs before first paint (parser-blocking, first node in <body>) so a
// stored/system dark preference never flashes light. Keep the storage key
// and values in sync with components/theme-toggle.tsx. CSP allows
// 'unsafe-inline' scripts (public/_headers, vercel.json).
const themeInitScript = `(function(){try{var p=localStorage.getItem('digitalivez-theme');if(p!=='light'&&p!=='dark'&&p!=='system')p='system';var d=p==='dark'||(p==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);var r=document.documentElement;r.classList.toggle('dark',d);r.dataset.theme=p;r.style.colorScheme=d?'dark':'light';var m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute('content',d?'#0b1220':'#ffffff')}catch(e){}})()`

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    // suppressHydrationWarning: the inline script sets class/data-theme/
    // color-scheme on <html> before React hydrates.
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning>
      <body className="antialiased">
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <NavigationProgress>
          {children}
        </NavigationProgress>
        <SiteSchema />
        <CookieConsent />
        <FloatingActions />
      </body>
    </html>
  )
}
