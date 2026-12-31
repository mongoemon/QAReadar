import { inflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { diagramKind } from './kind'
import { encodePlantUml, plantUmlUrl, withStartTag } from './plantuml'

const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_'

function decode(encoded: string): string {
  const bits = [...encoded].map((ch) => ALPHABET.indexOf(ch).toString(2).padStart(6, '0')).join('')
  const bytes = bits.match(/.{8}/g)?.map((b) => parseInt(b, 2)) ?? []
  return inflateRawSync(Uint8Array.from(bytes)).toString('utf8')
}

describe('diagramKind', () => {
  it.each([
    ['mermaid', 'mermaid'],
    ['Mermaid', 'mermaid'],
    ['dot', 'graphviz'],
    ['graphviz', 'graphviz'],
    ['plantuml', 'plantuml'],
    ['puml', 'plantuml'],
  ])('reads the %s fence as %s', (language, kind) => {
    expect(diagramKind(language)).toBe(kind)
  })

  it.each(['', 'js', 'mermaidjs', 'constructor', null, undefined])('ignores %s', (language) => {
    expect(diagramKind(language)).toBeNull()
  })
})

describe('plantuml', () => {
  it('adds the start and end tags only when they are missing', () => {
    expect(withStartTag('A -> B')).toBe('@startuml\nA -> B\n@enduml')
    expect(withStartTag('@startmindmap\n* a\n@endmindmap')).toBe('@startmindmap\n* a\n@endmindmap')
  })

  it('encodes so the server can inflate the same text, Thai included', async () => {
    const source = '@startuml\nผู้ใช้ -> ระบบ: เข้าสู่ระบบ\n@enduml'
    expect(decode(await encodePlantUml(source))).toBe(source)
  })

  it('builds an https SVG address', async () => {
    expect(await plantUmlUrl('A -> B')).toMatch(/^https:\/\/www\.plantuml\.com\/plantuml\/svg\/[0-9A-Za-z_-]+$/)
  })
})
