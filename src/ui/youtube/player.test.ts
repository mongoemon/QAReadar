import { describe, expect, it } from 'vitest'
import { embedUrl } from './player'

describe('embedUrl', () => {
  it('uses the privacy host and enables the message API', () => {
    const url = new URL(embedUrl('jNQXAC9IVRw', 'https://qareadar.pages.dev'))
    expect(url.origin).toBe('https://www.youtube-nocookie.com')
    expect(url.pathname).toBe('/embed/jNQXAC9IVRw')
    expect(url.searchParams.get('enablejsapi')).toBe('1')
    expect(url.searchParams.get('origin')).toBe('https://qareadar.pages.dev')
  })

  it('leaves the origin out for a file:// page', () => {
    expect(new URL(embedUrl('jNQXAC9IVRw', 'file://')).searchParams.has('origin')).toBe(false)
    expect(new URL(embedUrl('jNQXAC9IVRw', 'null')).searchParams.has('origin')).toBe(false)
  })
})
