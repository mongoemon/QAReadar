// The embedded YouTube player, driven through its postMessage protocol so no script from youtube.com
// has to run in the app. Once we say "listening" the player reports its time; between reports the
// time is advanced locally so the highlight does not step.
import { el } from '../dom'

const EMBED_HOST = 'https://www.youtube-nocookie.com'
const LISTEN_RETRY_MS = 400
const MAX_LISTEN_TRIES = 25
const PLAYING = 1

export interface Player {
  readonly element: HTMLElement
  load(videoId: string): void
  clear(): void
  seek(seconds: number): void
  /** Ask for a playback speed; the player's own answer arrives through `onRate`. */
  setRate(rate: number): void
  /** Full screen the player, flipped picture included. Rejects when the browser refuses. */
  toggleFullscreen(): Promise<void>
  /** Mirror the picture left-right and / or top-bottom (how it is shown, not the video itself). */
  flip(horizontal: boolean, vertical: boolean): void
  destroy(): void
}

interface Clock {
  readonly time: number
  readonly at: number
  readonly rate: number
  readonly playing: boolean
}

const isYouTube = (origin: string): boolean => {
  try {
    return /(^|\.)youtube(-nocookie)?\.com$/.test(new URL(origin).hostname)
  } catch {
    return false
  }
}

export function embedUrl(videoId: string, pageOrigin: string): string {
  const url = new URL(`${EMBED_HOST}/embed/${encodeURIComponent(videoId)}`)
  url.searchParams.set('enablejsapi', '1')
  url.searchParams.set('playsinline', '1')
  url.searchParams.set('rel', '0')
  // A file:// page has the origin "null", which the player would reject.
  if (/^https?:\/\//.test(pageOrigin)) url.searchParams.set('origin', pageOrigin)
  return url.href
}

export function createPlayer(onTime: (seconds: number) => void, title: () => string, onRate: (rate: number) => void = () => undefined): Player {
  const frame = el('iframe', {
    class: 'yt-frame',
    // No `fullscreen`: the browser removes the transform from whatever goes full screen, which would
    // undo the flip. Full screen is done on the frame around it instead (see `fullscreen()`).
    allow: 'autoplay; encrypted-media; picture-in-picture',
  })
  const element = el('div', { class: 'yt-player' }, frame)
  let clock: Clock = { time: 0, at: 0, rate: 1, playing: false }
  let frameRequest = 0
  let listenTimer: number | undefined
  let heard = false

  const send = (message: object): void => {
    frame.contentWindow?.postMessage(JSON.stringify({ id: 1, channel: 'widget', ...message }), EMBED_HOST)
  }

  const now = (): number => clock.time + (clock.playing ? ((performance.now() - clock.at) / 1000) * clock.rate : 0)

  function tick(): void {
    frameRequest = 0
    onTime(now())
    if (clock.playing) frameRequest = requestAnimationFrame(tick)
  }

  function update(info: { currentTime?: unknown; playerState?: unknown; playbackRate?: unknown }): void {
    const time = typeof info.currentTime === 'number' ? info.currentTime : now()
    const playing = typeof info.playerState === 'number' ? info.playerState === PLAYING : clock.playing
    const rate = typeof info.playbackRate === 'number' && info.playbackRate > 0 ? info.playbackRate : clock.rate
    const changed = rate !== clock.rate
    clock = { time, at: performance.now(), rate, playing }
    if (changed) onRate(rate)
    if (frameRequest === 0) tick()
    else onTime(time)
  }

  function onMessage(event: MessageEvent): void {
    if (event.source !== frame.contentWindow || !isYouTube(event.origin) || typeof event.data !== 'string') return
    let message: { event?: string; info?: unknown }
    try {
      message = JSON.parse(event.data)
    } catch {
      return
    }
    heard = true
    window.clearInterval(listenTimer)
    if ((message.event === 'infoDelivery' || message.event === 'initialDelivery') && message.info && typeof message.info === 'object') {
      update(message.info as Record<string, unknown>)
    }
  }

  function startListening(): void {
    window.clearInterval(listenTimer)
    heard = false
    let tries = 0
    // The player ignores a "listening" sent before it is ready, so keep asking until it answers.
    listenTimer = window.setInterval(() => {
      if (heard || ++tries > MAX_LISTEN_TRIES) window.clearInterval(listenTimer)
      else send({ event: 'listening' })
    }, LISTEN_RETRY_MS)
  }

  frame.addEventListener('load', () => {
    if (frame.getAttribute('src')) startListening()
  })
  window.addEventListener('message', onMessage)

  function stop(): void {
    window.clearInterval(listenTimer)
    cancelAnimationFrame(frameRequest)
    frameRequest = 0
    clock = { time: 0, at: 0, rate: 1, playing: false }
  }

  return {
    element,
    load(videoId: string): void {
      stop()
      frame.title = title()
      frame.src = embedUrl(videoId, location.origin)
      element.hidden = false
    },
    clear(): void {
      stop()
      frame.removeAttribute('src')
      element.hidden = true
    },
    seek(seconds: number): void {
      send({ event: 'command', func: 'seekTo', args: [seconds, true] })
      clock = { ...clock, time: seconds, at: performance.now() }
      onTime(seconds)
    },
    toggleFullscreen(): Promise<void> {
      return document.fullscreenElement === element ? document.exitFullscreen() : element.requestFullscreen()
    },
    setRate(rate: number): void {
      send({ event: 'command', func: 'setPlaybackRate', args: [rate] })
      clock = { ...clock, time: now(), at: performance.now(), rate }
      onRate(rate)
    },
    flip(horizontal: boolean, vertical: boolean): void {
      frame.style.transform = horizontal || vertical ? `scale(${horizontal ? -1 : 1}, ${vertical ? -1 : 1})` : ''
    },
    destroy(): void {
      stop()
      window.removeEventListener('message', onMessage)
    },
  }
}
