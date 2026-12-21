// Find the 11-character video id in whatever the user pasted: a watch / short / embed / live link,
// a youtu.be link, or the bare id.
const ID = /^[\w-]{11}$/
const HOSTS = /^(?:www\.|m\.|music\.)?(?:youtube(?:-nocookie)?\.com|youtu\.be)$/i
const PATH_ID = /^\/(?:embed|shorts|live|v)\/([\w-]{11})(?:[/?#]|$)/

export function parseVideoId(input: string): string | null {
  const text = input.trim()
  if (ID.test(text)) return text
  let url: URL
  try {
    url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || !HOSTS.test(url.hostname)) return null
  if (url.hostname.toLowerCase() === 'youtu.be') {
    const id = url.pathname.slice(1).split('/')[0]
    return ID.test(id) ? id : null
  }
  const watched = url.searchParams.get('v')
  if (watched && ID.test(watched)) return watched
  return PATH_ID.exec(url.pathname)?.[1] ?? null
}
