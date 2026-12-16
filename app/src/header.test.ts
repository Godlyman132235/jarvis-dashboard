// The home-screen header and the phone/home-screen metadata: the word "Dashboard" everywhere, no status-bar style, the night colour.
import { afterEach, describe, expect, it, vi } from 'vitest'
import indexHtml from '../index.html?raw'
import manifest from '../manifest.json'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('HEADER_NAME', () => {
  it('is Dashboard in the normal edition', async () => {
    vi.unstubAllGlobals()
    vi.resetModules()
    const { HEADER_NAME } = await import('./edition')
    expect(HEADER_NAME).toBe('Dashboard')
  })
  it('is Dashboard when the edition is dashboard (VITE_EDITION=dashboard)', async () => {
    // edition.ts reads __APP_EDITION__, which vite.config.ts writes at build time
    vi.stubGlobal('__APP_EDITION__', 'dashboard')
    vi.resetModules()
    const { HEADER_NAME, EDITION } = await import('./edition')
    expect(EDITION).toBe('dashboard')
    expect(HEADER_NAME).toBe('Dashboard')
  })
})

describe('index.html', () => {
  it('has no apple-mobile-web-app-status-bar-style meta tag', () => {
    expect(indexHtml).not.toMatch(/<meta\b[^>]*apple-mobile-web-app-status-bar-style/)
  })
  it('keeps viewport-fit=cover', () => {
    expect(indexHtml).toMatch(/<meta name="viewport"[^>]*viewport-fit=cover/)
  })
  it('sets the iPhone home-screen title to Dashboard', () => {
    expect(indexHtml).toMatch(/<meta name="apple-mobile-web-app-title" content="Dashboard"/)
  })
  it('sets theme-color to #04080c', () => {
    expect(indexHtml).toMatch(/<meta name="theme-color" content="#04080c"/)
  })
})

describe('manifest.json', () => {
  it('uses #04080c for theme_color and background_color', () => {
    expect(manifest.theme_color).toBe('#04080c')
    expect(manifest.background_color).toBe('#04080c')
  })
})
