import { describe, expect, it } from 'vitest'
import { externalLink, isMacApp } from './maclinks'

const click = { button: 0, defaultPrevented: false }
const APP = 'tauri://localhost'

describe('Mac app link clicks', () => {
  it('only runs in the Mac app', () => {
    expect(isMacApp('Mozilla/5.0 AppleWebKit JarvisMac/1.0')).toBe(true)
    expect(isMacApp('Mozilla/5.0 (iPhone) Safari')).toBe(false)
  })
  it('a plain click on a new-tab news link opens it in the browser', () => {
    expect(externalLink({ href: 'https://thehill.com/a', target: '_blank' }, click, APP)).toBe('https://thehill.com/a')
    expect(externalLink({ href: 'http://example.org/x', target: '_blank' }, click, 'https://jarvis.test')).toBe('http://example.org/x')
  })
  it('leaves other clicks alone', () => {
    expect(externalLink(null, click, APP)).toBeNull()
    expect(externalLink({ href: 'https://thehill.com/a', target: '' }, click, APP)).toBeNull() // same-window links
    expect(externalLink({ href: 'https://thehill.com/a', target: '_blank' }, { ...click, button: 1 }, APP)).toBeNull()
    expect(externalLink({ href: 'https://thehill.com/a', target: '_blank' }, { ...click, defaultPrevented: true }, APP)).toBeNull()
    expect(externalLink({ href: '#/', target: '_blank' }, click, APP)).toBeNull() // Glance "Open Jarvis"
    expect(externalLink({ href: 'javascript:alert(1)', target: '_blank' }, click, APP)).toBeNull()
    expect(externalLink({ href: 'file:///etc/passwd', target: '_blank' }, click, APP)).toBeNull()
    expect(externalLink({ href: 'https://jarvis.test/#/news', target: '_blank' }, click, 'https://jarvis.test')).toBeNull()
  })
})
