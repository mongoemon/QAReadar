// PlantUML is drawn by the public server: the diagram source travels inside the image address.
// Nothing here makes a request; ui/diagram decides whether the address is ever loaded.

const SERVER = 'https://www.plantuml.com/plantuml/svg/'
/** PlantUML's own base64 alphabet. */
const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_'

export const withStartTag = (source: string): string =>
  /^\s*@start/.test(source) ? source : `@startuml\n${source}\n@enduml`

async function deflateRaw(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

export async function encodePlantUml(source: string): Promise<string> {
  const bytes = await deflateRaw(source)
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const group = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0)
    for (let shift = 18; shift >= 0; shift -= 6) out += ALPHABET[(group >> shift) & 63]
  }
  return out
}

export const plantUmlUrl = async (source: string): Promise<string> => SERVER + (await encodePlantUml(withStartTag(source)))
