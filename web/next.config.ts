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
