import './globals.css';
import './themes.generated.css';
import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://miyochat.vercel.app';

// Metadata Next.js: judul, deskripsi, ikon, dan kartu sosial memakai aset brand
// hasil tools/build_assets.sh (web/public/*.png).
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'MiyoChat — Chat, Simply. End-to-End Encrypted.',
    template: '%s · MiyoChat'
  },
  description:
    'MiyoChat adalah messenger ringan dengan enkripsi end-to-end per perangkat, tema anime-glass, dan aplikasi Android. Tautkan browser lewat QR, tanpa password.',
  applicationName: 'MiyoChat',
  keywords: ['MiyoChat', 'chat', 'E2EE', 'Flutter', 'Next.js', 'messenger'],
  authors: [{ name: 'MiyoChat' }],
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/favicon-32.png', type: 'image/png', sizes: '32x32' },
      { url: '/icon-192.png', type: 'image/png', sizes: '192x192' }
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }]
  },
  manifest: '/manifest.webmanifest',
  openGraph: {
    type: 'website',
    siteName: 'MiyoChat',
    title: 'MiyoChat — Chat, Simply. End-to-End Encrypted.',
    description: 'Messenger dengan E2EE per perangkat. Tautkan browser lewat QR.',
    url: SITE_URL,
    images: [{ url: '/og-banner.png', width: 1200, height: 630, alt: 'MiyoChat' }]
  },
  twitter: {
    card: 'summary_large_image',
    title: 'MiyoChat — Chat, Simply.',
    description: 'Messenger dengan E2EE per perangkat.',
    images: ['/og-banner.png']
  },
  robots: { index: true, follow: true }
};

export const viewport: Viewport = {
  themeColor: '#8B5CF6',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover'
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="id">
      <body>{children}</body>
    </html>
  );
}
