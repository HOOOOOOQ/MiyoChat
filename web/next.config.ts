import path from 'node:path';
import type { NextConfig } from 'next';

// Header keamanan untuk aplikasi web yang memegang access token di memory
// dan refresh token di cookie httpOnly (lihat lib/session.ts).
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=()' }
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Repo ini punya dua lockfile (root untuk fungsi API, web/ untuk Next).
  // Tanpa ini Next menebak workspace root dan bisa salah resolve saat build
  // di Vercel (root project = root repo).
  outputFileTracingRoot: path.join(__dirname),
  async headers() {
    return [
      { source: '/(.*)', headers: securityHeaders },
      {
        source: '/icon-:size.png',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=604800, immutable' }]
      }
    ];
  }
};

export default nextConfig;
