/** The local poem library: find which known poem a pasted text belongs to. */
import type { LibPoem, LibVerse } from './ganjoor'
import { matchKey } from './normalize'

export interface PoemMatch {
  /** the poem most of the pasted lines belong to */
  poem: LibPoem
  /** for each pasted line, the library's verse (with its vowel marks) and its poem, or null if the line is unknown */
  lines: ({ poem: LibPoem; verse: LibVerse } | null)[]
}

export class Library {
  readonly poems: LibPoem[] = []
  private index = new Map<string, [poem: number, verse: number][]>()

  add(poems: LibPoem[]): void {
    for (const poem of poems) {
      const p = this.poems.push(poem) - 1
      poem.verses.forEach((v, i) => {
        const key = matchKey(v.text)
        if (key.length < 6) return
        const at = this.index.get(key)
        if (at) at.push([p, i])
        else this.index.set(key, [[p, i]])
      })
    }
  }

  get verseCount(): number {
    return this.poems.reduce((n, p) => n + p.verses.length, 0)
  }

  /** The poem most of the lines come from. One matching line is enough for a short paste. */
  match(lines: string[]): PoemMatch | null {
    const keys = lines.map(matchKey)
    const hits = new Map<number, number>()
    for (const key of keys) {
      for (const p of new Set((this.index.get(key) ?? []).map(([poem]) => poem))) hits.set(p, (hits.get(p) ?? 0) + 1)
    }
    let best = -1
    for (const [p, n] of hits) if (best < 0 || n > (hits.get(best) ?? 0)) best = p
    if (best < 0 || (hits.get(best) ?? 0) < Math.min(2, lines.length)) return null
    const poem = this.poems[best]
    const found = keys.map((key) => {
      const hits = this.index.get(key) ?? []
      // a line of the main poem; failing that, a line of another poem pasted along with it
      const at = hits.find(([p]) => p === best) ?? hits[0]
      return at ? { poem: this.poems[at[0]], verse: this.poems[at[0]].verses[at[1]] } : null
    })
    return { poem, lines: found }
  }
}
