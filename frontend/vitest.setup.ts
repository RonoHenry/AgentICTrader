import '@testing-library/jest-dom'
import { afterAll, afterEach, beforeAll, vi } from 'vitest'
import React from 'react'

import { server } from './src/test/server'

// MSW answers the tests' requests (frontend-suite Requirement 22.3). A request no handler answers fails its test,
// so no test reaches a real API.
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

// Mock ResizeObserver since jsdom doesn't support it
global.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

// Mock matchMedia (jsdom only: a test may run in the node environment, which has no window)
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  })
}

// Mock next/navigation (used by NavSidebar and other components)
vi.mock('next/navigation', () => ({
  usePathname: () => '/dashboard',
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    back: vi.fn(),
  }),
  useSearchParams: () => new URLSearchParams(),
  redirect: vi.fn(),
}))

// Mock next/link to render a plain anchor tag in tests
vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    className,
    ...props
  }: {
    href: string
    children: React.ReactNode
    className?: string
    [key: string]: unknown
  }) =>
    React.createElement('a', { href, className, ...props }, children),
}))

// Recharts calls SVG measuring methods jsdom lacks: stub them on the real SVGElement. (Replacing SVGElement itself, as
// this file once did, made every real <svg> fail jest-dom's element checks.)
if (typeof window !== 'undefined' && window.SVGElement) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const svg = window.SVGElement.prototype as any
  svg.getTotalLength ??= () => 0
  svg.getBBox ??= () => ({ x: 0, y: 0, width: 0, height: 0 })
}
