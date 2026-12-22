import { describe, expect, it } from 'vitest'
import { handleImageEvent } from './brokenImages'
import { installDom } from '../testDom'

describe('handleImageEvent', () => {
  installDom()
  const img = (): HTMLImageElement => document.createElement('img')

  it('marks an image that failed to load', () => {
    const el = img()
    handleImageEvent({ type: 'error', target: el })
    expect(el.classList.contains('img-broken')).toBe(true)
  })

  it('clears the mark once the image loads', () => {
    const el = img()
    handleImageEvent({ type: 'error', target: el })
    handleImageEvent({ type: 'load', target: el })
    expect(el.classList.contains('img-broken')).toBe(false)
  })

  it('ignores errors from anything that is not an image', () => {
    const el = document.createElement('div')
    handleImageEvent({ type: 'error', target: el })
    expect(el.classList.contains('img-broken')).toBe(false)
  })
})
