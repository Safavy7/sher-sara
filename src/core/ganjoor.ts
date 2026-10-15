/** Read poems from Ganjoor's open API (api.ganjoor.net): text with the editors' vowel marks, and the metre. */
import { normalizeLine } from './normalize'

const API = 'https://api.ganjoor.net/api/ganjoor'
const HEADERS = { 'User-Agent': 'sher-sara/0.1 (personal poetry reciter)' }
const POEM_PARTS = 'catInfo=false&catPoems=false&rhymes=false&recitations=false&images=false&songs=false&comments=false&verseDetails=true&navigation=false&relatedpoems=false'

export interface LibVerse {
  text: string
  /** 0 = first hemistich, 1 = second; other values are refrains, single lines or prose */
  pos: number
  couplet: number
}

export interface LibPoem {
  id: number
  url: string
  title: string
  /** Ganjoor's metre name, when the poem has one */
  rhythm: string | null
  verses: LibVerse[]
}

export interface PoemRef {
  id: number
  url: string
  title: string
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

async function getJson<T>(url: string): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { headers: HEADERS })
      if (res.ok) return (await res.json()) as T
      if (res.status < 500 && res.status !== 429) throw new Error(`Ganjoor answered ${res.status} for ${url}`)
    } catch (err) {
      if (attempt >= 3 || (err instanceof Error && err.message.startsWith('Ganjoor answered'))) throw err
    }
    if (attempt >= 3) throw new Error(`Ganjoor did not answer for ${url}`)
    await sleep(1500 * (attempt + 1))
  }
}

interface CatResponse {
  cat: { fullUrl: string; children?: { fullUrl: string }[]; poems?: { id: number; title: string; urlSlug: string }[] }
}

/** Ganjoor's poets: name and address. */
export async function listPoets(): Promise<{ name: string; url: string }[]> {
  const poets = await getJson<{ name: string; fullUrl: string; published?: boolean }[]>(`${API}/poets`)
  return poets.filter((p) => p.published !== false).map((p) => ({ name: p.name, url: p.fullUrl.replace(/^\/+/, '') }))
}

/** The sections directly under a poet or a section: title and address. */
export async function listSections(url: string): Promise<{ title: string; url: string }[]> {
  const { cat } = await getJson<{ cat: { children?: { title: string; fullUrl: string }[] } }>(`${API}/cat?url=${encodeURI('/' + url.replace(/^\/+/, ''))}&poems=false&mainSections=false`)
  return (cat.children ?? []).map((c) => ({ title: c.title.trim(), url: c.fullUrl.replace(/^\/+/, '') }))
}

/** Every poem under a section such as /hafez/ghazal, including its sub-sections. */
export async function listPoems(catUrl: string): Promise<PoemRef[]> {
  const { cat } = await getJson<CatResponse>(`${API}/cat?url=${encodeURI(catUrl)}&poems=true&mainSections=false`)
  const out: PoemRef[] = (cat.poems ?? []).map((p) => ({ id: p.id, url: `${cat.fullUrl}/${p.urlSlug}`, title: p.title }))
  for (const child of cat.children ?? []) out.push(...(await listPoems(child.fullUrl)))
  return out
}

interface PoemResponse {
  id: number
  fullUrl: string
  fullTitle: string
  verses: { text: string; versePosition: number; coupletIndex: number }[]
  sections?: { ganjoorMetre?: { rhythm?: string } | null }[]
}

export async function fetchPoem(ref: PoemRef): Promise<LibPoem> {
  const d = await getJson<PoemResponse>(`${API}/poem?url=${encodeURI(ref.url)}&${POEM_PARTS}`)
  const rhythm = d.sections?.find((s) => s.ganjoorMetre?.rhythm)?.ganjoorMetre?.rhythm ?? null
  const verses = d.verses.map((v) => ({ text: normalizeLine(v.text), pos: v.versePosition, couplet: v.coupletIndex }))
  return { id: d.id, url: d.fullUrl, title: d.fullTitle, rhythm, verses }
}

/**
 * Fetch many poems, a few at a time with a pause between them. `have` lists ids already stored,
 * so an interrupted run can continue. Calls `onPoem` for each poem as it arrives.
 */
export async function fetchPoems(refs: PoemRef[], have: Set<number>, onPoem: (p: LibPoem, done: number, total: number) => void): Promise<void> {
  const todo = refs.filter((r) => !have.has(r.id))
  let next = 0
  let done = 0
  const worker = async (): Promise<void> => {
    while (next < todo.length) {
      const ref = todo[next++]
      const poem = await fetchPoem(ref)
      onPoem(poem, ++done, todo.length)
      await sleep(250)
    }
  }
  await Promise.all([worker(), worker(), worker()])
}
