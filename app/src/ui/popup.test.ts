import { describe, expect, it, vi } from 'vitest'
import { appEscAction, closeOnEsc, popupOpen, registerPopup } from './popup'

const esc = (key = 'Escape') => ({ key, preventDefault: vi.fn(), stopPropagation: vi.fn(), stopImmediatePropagation: vi.fn() })

describe('popup flag', () => {
  it('is open while any popup is registered and counts several', () => {
    expect(popupOpen()).toBe(false)
    const a = registerPopup()
    const b = registerPopup()
    expect(popupOpen()).toBe(true)
    a()
    a() // releasing twice does not steal another popup's count
    expect(popupOpen()).toBe(true)
    b()
    expect(popupOpen()).toBe(false)
  })
})

describe('app Esc', () => {
  it('does nothing while a popup is open, even in a field', () => {
    expect(appEscAction({ typing: true, page: 'todo', popup: true })).toBe('ignore')
    expect(appEscAction({ typing: false, page: 'todo', popup: true })).toBe('ignore')
  })
  it('behaves as before with no popup', () => {
    expect(appEscAction({ typing: true, page: 'todo', popup: false })).toBe('blur')
    expect(appEscAction({ typing: false, page: 'todo', popup: false })).toBe('close-page')
    expect(appEscAction({ typing: false, page: 'glance', popup: false })).toBe('ignore')
    expect(appEscAction({ typing: false, page: null, popup: false })).toBe('ignore')
  })
})

describe('popup Esc', () => {
  it('closes only the popup and stops the event', () => {
    const close = vi.fn()
    const e = esc()
    expect(closeOnEsc(e, close)).toBe(true)
    expect(close).toHaveBeenCalledOnce()
    expect(e.stopPropagation).toHaveBeenCalled()
    expect(e.stopImmediatePropagation).toHaveBeenCalled()
  })
  it('ignores other keys', () => {
    const close = vi.fn()
    expect(closeOnEsc(esc('a'), close)).toBe(false)
    expect(close).not.toHaveBeenCalled()
  })
})
