import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installDom } from './testDom'

let dom: ReturnType<typeof installDom>

const cues = [
  { start: 1, end: 3, text: 'Hello' },
  { start: 4, end: 6, text: 'World' },
]
const info = {
  id: 'jNQXAC9IVRw',
  title: 'Me: at the zoo?',
  tracks: [
    { languageCode: 'th', name: 'Thai', auto: true, url: 'https://www.youtube.com/api/timedtext?a=1' },
    { languageCode: 'en', name: 'English', auto: false, url: 'https://www.youtube.com/api/timedtext?a=2' },
  ],
}
const fetchVideoInfo = vi.fn()
const fetchCues = vi.fn()

beforeEach(() => {
  vi.resetModules()
  dom = installDom()
  vi.stubGlobal('requestAnimationFrame', () => 1)
  vi.stubGlobal('cancelAnimationFrame', () => undefined)
  vi.stubGlobal('location', { origin: 'https://qareadar.pages.dev' })
  fetchVideoInfo.mockReset().mockResolvedValue(info)
  fetchCues.mockReset().mockResolvedValue(cues)
  vi.doMock('../lib/youtube/transcript', async (original) => ({
    ...(await original<typeof import('../lib/youtube/transcript')>()),
    fetchVideoInfo,
    fetchCues,
  }))
})

afterEach(() => {
  vi.doUnmock('../lib/youtube/transcript')
  vi.unstubAllGlobals()
})

async function setup() {
  const { createYoutubeTab } = await import('./youtubeTab')
  const tab = createYoutubeTab()
  const one = <T = HTMLElement>(selector: string): T => tab.element.querySelector(selector) as unknown as T
  const load = async (link: string): Promise<void> => {
    one<HTMLInputElement>('.yt-url').value = link
    dom.fire(one('.yt-left .btn.primary'), 'click')
    await vi.waitFor(() => expect(one('.yt-status').textContent).not.toMatch(/Loading/))
  }
  return { tab, one, load }
}

describe('YouTube tab', () => {
  it('shows every subtitle line, prefers the human track, and loads the video', async () => {
    const { tab, one, load } = await setup()
    await load('https://youtu.be/jNQXAC9IVRw')
    expect(fetchCues).toHaveBeenCalledWith(info.tracks[1], expect.anything())
    expect([...tab.element.querySelectorAll('.yt-text')].map((n) => n.textContent)).toEqual(['Hello', 'World'])
    expect(one('.yt-frame').getAttribute('src')).toContain('/embed/jNQXAC9IVRw')
    expect(tab.snapshot()).toMatchObject({ name: 'Me at the zoo.srt' })
    expect(tab.snapshot().text).toContain('00:00:04,000 --> 00:00:06,000\nWorld')
    expect(tab.isDirty()).toBe(false)
  })

  it('says plainly whether the subtitles are the owner\'s or auto-generated', async () => {
    const { one, load } = await setup()
    await load('jNQXAC9IVRw')
    expect(one('.yt-source').getAttribute('data-kind')).toBe('owner')
    expect(one<HTMLElement>('.yt-source').hidden).toBe(false)

    fetchVideoInfo.mockResolvedValue({ ...info, tracks: [info.tracks[0]] })
    await load('jNQXAC9IVRw')
    expect(one('.yt-source').getAttribute('data-kind')).toBe('auto')
    expect(one('.yt-source').textContent).toMatch(/Auto-generated/)
    expect(one('.yt-track').textContent).toMatch(/auto-generated/)
  })

  it('rejects a link that is not YouTube without loading anything', async () => {
    const { one, load } = await setup()
    await load('https://example.com/watch?v=jNQXAC9IVRw')
    expect(fetchVideoInfo).not.toHaveBeenCalled()
    expect(one('.yt-status').getAttribute('data-kind')).toBe('error')
  })

  it('keeps the video and says why when subtitles fail', async () => {
    fetchVideoInfo.mockRejectedValue(new Error('boom'))
    const { one, load } = await setup()
    await load('jNQXAC9IVRw')
    expect(one('.yt-status').textContent).toBe('boom')
    expect(one('.yt-frame').getAttribute('src')).toBeTruthy()
  })

  it('flips the picture and shows the state', async () => {
    const { one, load } = await setup()
    await load('jNQXAC9IVRw')
    const horizontal = one('button[aria-label="Flip video left-right"]')
    const vertical = one('button[aria-label="Flip video top-bottom"]')
    dom.fire(horizontal, 'click')
    expect(one('.yt-frame').style.transform).toBe('scale(-1, 1)')
    expect(horizontal.getAttribute('aria-pressed')).toBe('true')
    dom.fire(vertical, 'click')
    expect(one('.yt-frame').style.transform).toBe('scale(-1, -1)')
    dom.fire(horizontal, 'click')
    dom.fire(vertical, 'click')
    expect(one('.yt-frame').style.transform).toBe('')
  })

  it('goes full screen on the frame around the video so the flip survives', async () => {
    const { one, load } = await setup()
    await load('jNQXAC9IVRw')
    expect(one('.yt-frame').getAttribute('allow')).not.toMatch(/fullscreen/)
    expect(one('.yt-frame').hasAttribute('allowfullscreen')).toBe(false)
    const requested = vi.fn(async () => undefined)
    ;(one('.yt-player') as unknown as { requestFullscreen: () => Promise<void> }).requestFullscreen = requested
    dom.fire(one('button[aria-label^="Full screen"]'), 'click')
    expect(requested).toHaveBeenCalledOnce()
  })

  it('can show only the line being spoken instead of the whole video', async () => {
    const { tab, one, load } = await setup()
    await load('jNQXAC9IVRw')
    const [all, now] = [...one('.yt-right').querySelectorAll('.pane-bar .btn.small')] as HTMLElement[]
    expect(one('.yt-cues').hidden).toBe(false)
    dom.fire(now, 'click')
    expect(one('.yt-cues').hidden).toBe(true)
    expect(one<HTMLElement>('.yt-now').hidden).toBe(false)
    expect(now.getAttribute('aria-pressed')).toBe('true')
    dom.fire(all, 'click')
    expect(one('.yt-cues').hidden).toBe(false)
    expect(tab.element.querySelectorAll('.yt-text')).toHaveLength(2)
  })

  it('steps the speed by 0.05 within YouTube\'s 0.25–2 range and resets on click', async () => {
    const { stepRate } = await import('./youtubeTab')
    expect(stepRate(1, 1)).toBe(1.05)
    expect(stepRate(1.1, -1)).toBe(1.05)
    expect(stepRate(0.3, -1)).toBe(0.25)
    expect(stepRate(0.25, -1)).toBe(0.25)
    expect(stepRate(1.95, 1)).toBe(2)
    expect(stepRate(2, 1)).toBe(2)
    expect(stepRate(0.7, 1)).toBe(0.75)

    const { one, load } = await setup()
    await load('jNQXAC9IVRw')
    const slower = one('button[aria-label^="Slower"]')
    const faster = one('button[aria-label^="Faster"]')
    const readout = one('.yt-rate')
    expect(readout.textContent).toBe('1.00×')
    dom.fire(faster, 'click')
    dom.fire(faster, 'click')
    expect(readout.textContent).toBe('1.10×')
    dom.fire(slower, 'click')
    expect(readout.textContent).toBe('1.05×')
    dom.fire(readout, 'click')
    expect(readout.textContent).toBe('1.00×')
  })

  it('reads an .srt file without a video', async () => {
    const { tab, one } = await setup()
    tab.open({ name: 'talk.srt', text: '1\n00:00:01,000 --> 00:00:02,000\nHi\n', handle: null })
    expect([...tab.element.querySelectorAll('.yt-text')].map((n) => n.textContent)).toEqual(['Hi'])
    expect(one('.yt-player').hidden).toBe(true)
    expect(tab.snapshot().name).toBe('talk.srt')
  })
})
