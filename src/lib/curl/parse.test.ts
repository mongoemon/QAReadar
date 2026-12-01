import { describe, expect, it } from 'vitest'
import { CurlParseError, parseCurl } from './parse'
import { toCurl, toWire } from './request'
import { tokenize } from './tokenize'

const parse = (text: string) => parseCurl(text).request
const code = (text: string): string => {
  try {
    parseCurl(text)
  } catch (error) {
    return (error as CurlParseError).code
  }
  return 'ok'
}
const header = (text: string, name: string): string | undefined =>
  parse(text).headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value

describe('tokenize', () => {
  it('handles quotes, escapes and line continuations', () => {
    expect(tokenize(`curl 'a b' "c \\"d\\"" e\\ f \\\n  g`)).toEqual(['curl', 'a b', 'c "d"', 'e f', 'g'])
  })

  it("handles bash $'…' strings and an escaped single quote", () => {
    expect(tokenize(`$'a\\nb\\'c' 'it'\\''s'`)).toEqual(["a\nb'c", "it's"])
  })

  it('understands the Windows cmd form copied from DevTools', () => {
    expect(tokenize('curl ^"https://a.test/?x=1^&y=2^" ^\r\n  -H ^"A: ^\\^"q^\\^"^"')).toEqual([
      'curl', 'https://a.test/?x=1&y=2', '-H', 'A: "q"',
    ])
  })

  it('rejects an unclosed quote', () => {
    expect(() => tokenize(`curl 'abc`)).toThrow(CurlParseError)
  })
})

describe('parseCurl', () => {
  it('splits the query string into editable params', () => {
    const request = parse(`curl 'https://api.test/items?page=2&q=a%20b&flag#top'`)
    expect(request.method).toBe('GET')
    expect(request.url).toBe('https://api.test/items')
    expect(request.query.map((p) => [p.name, p.value])).toEqual([['page', '2'], ['q', 'a b'], ['flag', '']])
  })

  it('reads method, headers, auth, cookies and option flags', () => {
    const text = `curl -sSL -k -XPUT -H 'Accept: application/json' -u me:pw -b 'a=1; b=2' -A bot -m 5 api.test`
    const request = parse(text)
    expect(request).toMatchObject({ method: 'PUT', url: 'http://api.test', followRedirects: true, insecure: true, timeoutSec: 5 })
    expect(header(text, 'Authorization')).toBe(`Basic ${btoa('me:pw')}`)
    expect(header(text, 'Cookie')).toBe('a=1; b=2')
    expect(header(text, 'User-Agent')).toBe('bot')
  })

  it('keeps a JSON body as text, with the content type curl would send', () => {
    const request = parse(`curl https://a.test -d '{"a":1}'`)
    expect(request).toMatchObject({ method: 'POST', bodyType: 'text', body: '{"a":1}' })
    expect(request.headers).toEqual([{ name: 'Content-Type', value: 'application/x-www-form-urlencoded', enabled: true }])
  })

  it('splits form-encoded data into fields', () => {
    const request = parse(`curl https://a.test -d 'user=me&x=a%26b' --data-urlencode 'note=hi there'`)
    expect(request.bodyType).toBe('urlencoded')
    expect(request.fields.map((p) => [p.name, p.value])).toEqual([['user', 'me'], ['x', 'a&b'], ['note', 'hi there']])
  })

  it('handles --json, -F, -G and -I', () => {
    expect(header(`curl a.test --json '{}'`, 'Content-Type')).toBe('application/json')
    expect(parse(`curl a.test -F name=me -F 'b=2'`)).toMatchObject({ method: 'POST', bodyType: 'form' })
    const get = parse(`curl -G a.test -d q=1`)
    expect(get).toMatchObject({ method: 'GET', bodyType: 'none' })
    expect(get.query.map((p) => p.name)).toEqual(['q'])
    expect(parse('curl -I a.test').method).toBe('HEAD')
  })

  it('warns about what it cannot do instead of dropping it silently', () => {
    const { warnings } = parseCurl(`curl a.test -o out.txt --wat -F 'f=@a.png' -d @body.json -b jar.txt`)
    expect(warnings.map((w) => [w.code, w.detail])).toEqual([
      ['ignored', '-o'], ['unknown', '--wat'], ['file', 'f=@a.png'], ['file', '@body.json'], ['file', 'jar.txt'],
    ])
  })

  it('names what is wrong', () => {
    expect(code('wget a.test')).toBe('notCurl')
    expect(code('curl -s')).toBe('noUrl')
    expect(code('curl a.test -H')).toBe('noValue')
  })

  it('accepts a leading shell prompt', () => {
    expect(parse('$ curl a.test').url).toBe('http://a.test')
  })
})

describe('toCurl', () => {
  it.each([
    `curl 'https://a.test/x?sig=a%2Fb+c&n=1' -H 'A: it'\\''s'`,
    `curl -X DELETE https://a.test/1`,
    `curl https://a.test -d 'a=1&b=2' -L -k -m 3`,
    `curl https://a.test -H 'Content-Type: application/json' --data-raw '{"a":"b c"}'`,
    `curl https://a.test -F a=1`,
    `curl -I https://a.test`,
    `curl -X GET https://a.test -d 'a=1'`,
  ])('round-trips %s', (text) => {
    expect(parse(toCurl(parse(text)))).toEqual(parse(text))
  })

  it('leaves out disabled params', () => {
    const request = parse(`curl 'a.test?a=1&b=2'`)
    const next = { ...request, query: [request.query[0], { ...request.query[1], enabled: false }] }
    expect(toCurl(next)).toBe("curl 'http://a.test?a=1'")
  })
})

describe('toWire', () => {
  it('sends untouched params byte for byte and encodes edited ones', () => {
    const request = parse(`curl 'https://a.test/x?sig=a%2Fb+c&n=1'`)
    const edited = { ...request, query: [request.query[0], { name: 'n', value: 'a b&c', enabled: true }] }
    expect(toWire(edited).url).toBe('https://a.test/x?sig=a%2Fb+c&n=a%20b%26c')
  })

  it('builds a multipart body for form fields', () => {
    const wire = toWire(parse(`curl a.test -F name=me`))
    const type = wire.headers.find(([name]) => name === 'Content-Type')?.[1] ?? ''
    const boundary = type.split('boundary=')[1]
    expect(wire.body).toBe(`--${boundary}\r\nContent-Disposition: form-data; name="name"\r\n\r\nme\r\n--${boundary}--\r\n`)
  })

  it('adds the content type of urlencoded fields', () => {
    const wire = toWire(parse('curl a.test -d a=1'))
    expect(wire).toMatchObject({ body: 'a=1', headers: [['Content-Type', 'application/x-www-form-urlencoded']] })
  })

  it('refuses anything that is not http(s)', () => {
    expect(() => toWire(parse('curl file:///etc/passwd'))).toThrow(CurlParseError)
    expect(() => toWire(parse('curl "http://"'))).toThrow(CurlParseError)
  })
})

describe('review findings', () => {
  it('does not mistake a caret inside bash quotes for the cmd form', () => {
    expect(tokenize(`curl 'http://h/?q=^a' -d '{"re":"^"}'`)).toEqual(['curl', 'http://h/?q=^a', '-d', '{"re":"^"}'])
  })

  it('sends the content type the shown command implies', () => {
    const request = { ...parse('curl a.test'), method: 'POST', bodyType: 'text' as const, body: '{}' }
    expect(toWire(request).headers).toEqual([['Content-Type', 'application/x-www-form-urlencoded']])
  })

  it('does not read the value of an unsupported option as the URL', () => {
    expect(parse('curl --max-redirs 5 --oauth2-bearer t https://a.test').url).toBe('https://a.test')
  })

  it('keeps the timeout a whole number of milliseconds, with a ceiling', () => {
    expect(toWire(parse('curl -m 2.01 a.test')).timeoutMs).toBe(2010)
    expect(toWire(parse('curl -m 99999999 a.test')).timeoutMs).toBe(600_000)
  })

  it('quotes an odd method so the command stays safe to paste into a shell', () => {
    expect(toCurl(parse(`curl -X 'x;id' a.test`))).toBe("curl -X 'X;ID' 'http://a.test'")
  })

  it('strips -F modifiers it cannot honour, and says so', () => {
    const { request, warnings } = parseCurl(`curl a.test -F 'meta={"a":1};type=application/json'`)
    expect(request.fields[0].value).toBe('{"a":1}')
    expect(warnings).toEqual([{ code: 'ignored', detail: ';type=application/json' }])
  })
})
