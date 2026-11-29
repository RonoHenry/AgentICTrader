import type { NextConfig } from 'next'

/**
 * The Console (frontend-suite). It reaches the Console API through its own /api, so the browser stays same-origin
 * (FE-D3, Requirement 21). The rewrite is fixed at build time: build with CONSOLE_API_URL set to reach another API
 * (the e2e build uses 127.0.0.1:8799).
 */
const api = process.env.CONSOLE_API_URL ?? 'http://127.0.0.1:8780'

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The Docker image builds a standalone server (its Dockerfile sets NEXT_OUTPUT); local builds don't.
  output: process.env.NEXT_OUTPUT === 'standalone' ? 'standalone' : undefined,
  // npm run verify and the e2e tests build into their own folders, so neither overwrites a dev server's .next.
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  // A `page.dev.tsx` (the style guide at /design) is a page under `next dev` only: no production build has the route
  // or its made-up samples (Requirements 2.2, 17.5).
  pageExtensions: process.env.NODE_ENV === 'development' ? ['dev.tsx', 'tsx', 'ts', 'jsx', 'js'] : ['tsx', 'ts', 'jsx', 'js'],
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${api}/api/:path*` }]
  },
}

export default nextConfig
