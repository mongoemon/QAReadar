import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installDom } from './testDom'

const PARSE_DELAY_MS = 300

let dom: ReturnType<typeof installDom>
let fetched: string[]
let reply: () => Promise<Response>

beforeEach(() => {
  vi.resetModules()
  vi.useFakeTimers()
  dom = installDom()
  fetched = []
  reply = async () => new Response('{"ok":true}', { status: 200, statusText: 'OK' })
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(url)
    return reply()
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

async function setup() {
  const { setLang } = await import('../lib/i18n')
  setLang('en')
  const { createCurlTab } = await import('./curlTab')
  const tab = createCurlTab()
  const all = <T = HTMLInputElement>(selector: string): T[] => [...tab.element.querySelectorAll(selector)] as unknown as T[]
  const one = <T = HTMLInputElement>(selector: string): T => all<T>(selector)[0]
  const source = one<HTMLTextAreaElement>('.curl-source')
  const fire = (target: unknown, type: string): void => dom.fire(target as EventTarget, type)
  const type = (target: HTMLInputElement | HTMLTextAreaElement, value: string): void => {
    target.value = value
    fire(target, 'input')
  }
  const paste = (text: string): void => {
    type(source, text)
    vi.advanceTimersByTime(PARSE_DELAY_MS)
  }
  const rows = () => all<Element>('.curl-row').map((row) => [...row.querySelectorAll('.curl-input')].map((input) => (input as HTMLInputElement).value))
  const send = async (): Promise<void> => {
    fire(one('.curl-send'), 'click')
    await vi.runAllTimersAsync()
  }
  return {
    tab, all, one, fire, source, type, paste, rows, send,
    status: () => one<Element>('.curl-status').textContent,
    output: () => one<Element>('.curl-output').textContent,
    notes: () => one<Element>('.curl-notes').textContent,
  }
}

describe('cURL tab', () => {
  it('keeps later edits dirty and ignores a save completion for a replaced document', async () => {
    const { tab, paste } = await setup()
    const original = { name: 'request.curl', text: 'curl https://a.test', handle: null }
    tab.open(original)
    const target = tab.captureSave!()
    paste('curl https://b.test')
    target.complete({ name: 'saved.curl', handle: null })
    expect(tab.snapshot()).toMatchObject({ name: 'saved.curl', text: 'curl https://b.test' })
    expect(tab.isDirty()).toBe(true)

    const pending = tab.captureSave!()
    tab.open(pending.snapshot)
    pending.complete({ name: 'stale.curl', handle: null })
    expect(tab.snapshot().name).toBe('saved.curl')
  })

  it('splits a pasted command into fields', async () => {
    const t = await setup()
    t.paste(`curl 'https://a.test/items?page=2' -H 'X-A: 1' -d 'user=me'`)
    expect(t.one('.curl-url').value).toBe('https://a.test/items')
    expect(t.rows()).toEqual([['page', '2'], ['X-A', '1'], ['user', 'me']])
    expect(t.tab.isDirty()).toBe(true)
  })

  it('rewrites the command when a field is edited, and sends the edited request', async () => {
    const t = await setup()
    t.paste(`curl 'https://a.test/items?page=2'`)
    t.type(t.one('.curl-value'), '9 & up')
    expect(t.source.value).toBe(`curl 'https://a.test/items?page=9%20%26%20up'`)
    await t.send()
    expect(fetched).toEqual(['https://a.test/items?page=9%20%26%20up'])
    expect(t.status()).toMatch(/^200 OK/)
    expect(t.output()).toBe('{\n  "ok": true\n}')
  })

  it('leaves out a row that is switched off or removed', async () => {
    const t = await setup()
    t.paste(`curl 'https://a.test/?a=1&b=2'`)
    const toggle = t.one('.curl-toggle')
    toggle.checked = false
    t.fire(toggle, 'change')
    expect(t.source.value).toBe(`curl 'https://a.test/?b=2'`)
    t.fire(t.all('.curl-remove')[1], 'click')
    expect(t.source.value).toBe(`curl 'https://a.test/'`)
  })

  it('uses what was typed even before the debounce ran', async () => {
    const t = await setup()
    t.type(t.source, 'curl https://a.test/now')
    await t.send()
    expect(fetched).toEqual(['https://a.test/now'])
  })

  it('explains a command it cannot read and does not send it', async () => {
    const t = await setup()
    t.paste(`curl 'https://a.test`)
    expect(t.notes()).toBe('A quote is not closed')
    await t.send()
    expect(fetched).toEqual([])
  })

  it('reports an invalid URL and a failed request', async () => {
    const t = await setup()
    await t.send()
    expect(t.status()).toContain('Not a valid http(s) URL')
    t.paste('curl https://a.test')
    reply = async () => {
      throw new TypeError('Failed to fetch')
    }
    await t.send()
    expect(t.status()).toContain('CORS')
  })

  it('warns about headers the browser drops, and shows response headers', async () => {
    const t = await setup()
    reply = async () => new Response('x', { headers: { 'x-trace': 'abc' } })
    t.paste(`curl https://a.test -H 'Cookie: a=1'`)
    await t.send()
    expect(t.notes()).toBe('The browser will not send these headers: Cookie')
    t.fire(t.all('.btn.small[aria-pressed]')[1], 'click')
    expect(t.output()).toContain('x-trace: abc')
  })

  it('opens and saves the command text, dropping the old response', async () => {
    const t = await setup()
    t.paste('curl https://a.test')
    await t.send()
    t.tab.open({ name: 'login.curl', text: 'curl -X DELETE https://b.test/1', handle: null })
    expect(t.one('.curl-url').value).toBe('https://b.test/1')
    expect(t.status()).toBe('No response yet')
    expect(t.tab.isDirty()).toBe(false)
    expect(t.tab.snapshot()).toMatchObject({ name: 'login.curl', text: 'curl -X DELETE https://b.test/1' })
    t.paste('curl https://b.test/2')
    t.tab.markSaved('two.curl', null)
    expect(t.tab.isDirty()).toBe(false)
  })
})
