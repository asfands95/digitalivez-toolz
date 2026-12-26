import type { Metadata, Viewport } from 'next'
import './globals.css'
import './image-tools-studio.css'
import './pdf-tools-studio.css'
import './calculators-studio.css'
import './seo-studio.css'
import './video-studio.css'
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
    images: [{ url: '/og-image.png', width: 1424, height: 752, alt: 'Digitalivez Tools — free business calculators, PDF and image tools' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Free Business Tools & Calculators | Digitalivez Tools',
    description: 'Free calculators, PDF utilities, and image tools for small businesses and independent professionals.',
    images: ['/og-image.png'],
  },
  applicationName: 'Digitalivez Tools',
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
  themeColor: '#0b1f4a',
  // The on-screen keyboard overlays the visual viewport instead of resizing
  // the layout, so opening it never collapses or scrolls the studio preview.
  interactiveWidget: 'resizes-visual',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body className="antialiased">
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
