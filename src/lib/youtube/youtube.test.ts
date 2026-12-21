import { describe, expect, it } from 'vitest'
import { activeCueIndex, formatClock, formatSrtTime, parseJson3, parseSrt, toSrt, type Cue } from './cues'
import { preferredTrack, readVideoInfo, TranscriptError } from './transcript'
import { parseVideoId } from './videoId'

describe('parseVideoId', () => {
  it.each([
    ['https://www.youtube.com/watch?v=jNQXAC9IVRw', 'jNQXAC9IVRw'],
    ['https://www.youtube.com/watch?list=PL1&v=jNQXAC9IVRw&t=5s', 'jNQXAC9IVRw'],
    ['https://youtu.be/jNQXAC9IVRw?si=abc', 'jNQXAC9IVRw'],
    ['youtube.com/shorts/jNQXAC9IVRw', 'jNQXAC9IVRw'],
    ['https://m.youtube.com/embed/jNQXAC9IVRw', 'jNQXAC9IVRw'],
    ['  jNQXAC9IVRw ', 'jNQXAC9IVRw'],
  ])('reads %s', (input, id) => expect(parseVideoId(input)).toBe(id))

  it.each(['', 'hello', 'https://example.com/watch?v=jNQXAC9IVRw', 'https://youtube.com.evil.com/watch?v=jNQXAC9IVRw', 'https://www.youtube.com/watch?v=short', 'javascript:alert(1)'])(
    'rejects %j',
    (input) => expect(parseVideoId(input)).toBeNull(),
  )
})

describe('parseJson3', () => {
  const json = JSON.stringify({
    events: [
      { tStartMs: 5000, dDurationMs: 2000, segs: [{ utf8: 'second\nline' }] },
      { tStartMs: 0, dDurationMs: 1500, segs: [{ utf8: 'Hel' }, { utf8: 'lo' }] },
      { tStartMs: 1500, dDurationMs: 100, segs: [{ utf8: '\n' }] },
      { tStartMs: 9000 },
    ],
  })

  it('joins segments, drops blanks and sorts by start', () => {
    expect(parseJson3(json)).toEqual([
      { start: 0, end: 1.5, text: 'Hello' },
      { start: 5, end: 7, text: 'second line' },
    ])
  })

  it('rejects other JSON', () => expect(() => parseJson3('{"a":1}')).toThrow())
})

describe('SRT', () => {
  const cues: Cue[] = [
    { start: 1.2, end: 3.5, text: 'One' },
    { start: 3725.04, end: 3727, text: 'Two' },
  ]

  it('round-trips', () => expect(parseSrt(toSrt(cues))).toEqual(cues))

  it('reads WebVTT without its header or tags', () => {
    const vtt = 'WEBVTT\n\n00:01.000 --> 00:02.000\nno\n\n00:00:01.000 --> 00:00:02.500 align:start\n<c>Hi</c> there\n'
    expect(parseSrt(vtt)).toEqual([{ start: 1, end: 2.5, text: 'Hi there' }])
  })

  it('formats times', () => {
    expect(formatSrtTime(3725.04)).toBe('01:02:05,040')
    expect(formatClock(65)).toBe('1:05')
    expect(formatClock(3725)).toBe('1:02:05')
  })
})

describe('activeCueIndex', () => {
  const cues: Cue[] = [
    { start: 1, end: 3, text: 'a' },
    { start: 2.5, end: 6, text: 'b' },
    { start: 10, end: 12, text: 'c' },
  ]

  it.each([
    [0.5, -1],
    [1, 0],
    [2.9, 1],
    [6, -1],
    [11, 2],
    [12, -1],
  ])('at %f is %i', (time, index) => expect(activeCueIndex(cues, time)).toBe(index))

  it('handles no cues', () => expect(activeCueIndex([], 4)).toBe(-1))
})

describe('readVideoInfo', () => {
  const track = (extra: object) => ({ baseUrl: 'https://www.youtube.com/api/timedtext?v=x', languageCode: 'th', ...extra })
  const reply = (tracks: unknown[], status = 'OK') => ({
    playabilityStatus: { status, reason: 'Private video' },
    videoDetails: { title: 'T' },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: tracks } },
  })

  it('lists the owner\'s tracks before auto-generated ones', () => {
    const info = readVideoInfo('id', reply([track({ kind: 'asr' }), track({ languageCode: 'en', name: { simpleText: 'English' } })]))
    expect(info.title).toBe('T')
    expect(info.tracks.map((t) => [t.languageCode, t.auto])).toEqual([['en', false], ['th', true]])
    expect(preferredTrack(info.tracks).languageCode).toBe('en')
  })

  it('ignores links to other hosts', () => {
    expect(() => readVideoInfo('id', reply([{ baseUrl: 'https://evil.example/x', languageCode: 'en' }]))).toThrow(TranscriptError)
  })

  it.each(['https://evilyoutube.com/x', 'https://youtube.com.evil.com/x', 'http://www.youtube.com/x'])('ignores %s', (baseUrl) => {
    expect(() => readVideoInfo('id', reply([{ baseUrl, languageCode: 'en' }]))).toThrow(TranscriptError)
  })

  it('reports unplayable videos and missing captions', () => {
    expect(() => readVideoInfo('id', reply([], 'LOGIN_REQUIRED'))).toThrow(expect.objectContaining({ code: 'unavailable' }))
    expect(() => readVideoInfo('id', { playabilityStatus: { status: 'OK' } })).toThrow(expect.objectContaining({ code: 'noCaptions' }))
  })
})
