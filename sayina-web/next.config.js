/** @type {import('next').NextConfig} */
const withPWA = require('next-pwa')({
  dest: 'public',
  register: true,
  skipWaiting: false,
  disable: process.env.NODE_ENV === 'development',
});

const rawApi = process.env.NEXT_PUBLIC_API_BASE_URL || process.env.NEXT_PUBLIC_API_URL || '';
const BACKEND_API = rawApi
  ? rawApi.replace(/\/api\/v1\/?$/, '')
  : 'https://api.sayina.co.za';

const nextConfig = {
  reactStrictMode: true,
  turbopack: {},
  // Proxy all /api/v1 calls to the Sayina API backend
  async rewrites() {
    return [
      {
        source: '/api/v1/:path*',
        destination: `${BACKEND_API}/api/v1/:path*`,
      },
    ];
  },
};

module.exports = withPWA(nextConfig);
