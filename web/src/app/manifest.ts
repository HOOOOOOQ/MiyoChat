import type { MetadataRoute } from 'next';

// PWA manifest minimal (instalable di Android/desktop).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'MiyoChat',
    short_name: 'MiyoChat',
    description: 'Chat, simply. End-to-end encrypted.',
    start_url: '/',
    display: 'standalone',
    background_color: '#0B1020',
    theme_color: '#8B5CF6',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
    ]
  };
}
