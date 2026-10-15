/** Load the pronunciation engine from the data folder. Used by the app's main process and by the scripts. */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { PoemResult, Report, UserWord, WordLookup, Work } from '@core/api'
import { parseMetre, type Metre } from '@core/aruz'
import type { LibPoem } from '@core/ganjoor'
import { Library } from '@core/library'
import { lexKey, splitPoem, stripHarakat } from '@core/normalize'
import { toLatin } from '@core/sounds'
import { EzafeModel } from '@core/ezafe'
import { commonMetres, Lexicon, Vocalizer } from '@core/vocalize'

interface RhythmRow {
  id: number
  rhythm: string
  verseCount: number
}

const USER_FILE = 'user_lexicon.tsv'
/** Which Ganjoor section each library file holds, and when it was fetched. */
const FETCHED_FILE = 'ganjoor/fetched.json'
/** Sections fetched before that record was kept. */
const KNOWN: Record<string, string> = {
  'hafez-ghazal': 'hafez/ghazal',
  'saadi-ghazal': 'saadi/divan/ghazals',
  'saadi-bustan': 'saadi/boostan',
  masnavi: 'moulavi/masnavi',
  'shams-ghazal': 'moulavi/shams/ghazalsh',
  shahname: 'ferdousi/shahname'
}

/** Poet and work of a section: what all its poems' titles ("حافظ » غزلیات » غزل شمارهٔ ۱") begin with. */
function nameOf(poems: LibPoem[]): { poet: string; title: string } {
  let common: string[] | null = null
  for (const p of poems) {
    const parts = p.title.split(' » ').slice(0, -1)
    if (common === null) common = parts
    else {
      const k = common.findIndex((x, i) => x !== parts[i])
      if (k >= 0) common = common.slice(0, k)
    }
    if (common.length <= 1) break
  }
  const parts = common ?? []
  return { poet: parts[0] ?? '', title: parts.slice(1).join(' » ') || parts[0] || '' }
}

export class Engine {
  lexicon = new Lexicon()
  library = new Library()
  /** the fetched sections, one per file in data/library */
  works: Work[] = []
  vocalizer = new Vocalizer(this.lexicon)
  private metres: Metre[] = []

  /** `useEzafeTable: false` reads without the ezafe table, as when the table itself is being built. */
  constructor(
    readonly dataDir: string,
    private useEzafeTable = true
  ) {
    this.reload()
    this.reloadLibrary()
  }

  private read(name: string): string {
    const file = join(this.dataDir, name)
    return existsSync(file) ? readFileSync(file, 'utf8') : ''
  }

  /** Read the dictionaries again. Your own list wins, then the hand-written one, then Wiktionary. */
  reload(): void {
    this.lexicon = new Lexicon()
    this.lexicon.addTsv(this.read(USER_FILE), 'user', 0, true)
    this.lexicon.addTsv(this.read('lexicon_core.tsv'), 'lexicon', 0)
    // the big list costs more than a hand-written word plus an ending (0 + 0.3), so that
    // دلم is read dil-am (my heart) before a rare dictionary word spelled the same way
    this.lexicon.addTsv(this.read('lexicon_dari.tsv'), 'lexicon', 0.4)
    const counts = this.useEzafeTable ? this.read('ezafe.tsv') : ''
    this.vocalizer = new Vocalizer(this.lexicon, counts ? new EzafeModel(counts) : null)
    const rhythms: RhythmRow[] = JSON.parse(this.read('ganjoor/rhythms.json') || '[]')
    this.metres = commonMetres(rhythms)
  }

  reloadLibrary(): void {
    this.library = new Library()
    this.works = []
    const fetched = this.fetched()
    const dir = join(this.dataDir, 'library')
    for (const f of existsSync(dir) ? readdirSync(dir) : []) {
      if (!f.endsWith('.json')) continue
      const poems = JSON.parse(readFileSync(join(dir, f), 'utf8')) as LibPoem[]
      this.library.add(poems)
      const name = f.slice(0, -5)
      const verses = poems.reduce((n, p) => n + p.verses.filter((v) => v.pos === 0 || v.pos === 1).length, 0)
      const record = fetched[name]
      this.works.push({ name, ...nameOf(poems), poems: poems.length, verses, section: record?.section ?? KNOWN[name] ?? name.replace(/-/g, '/'), fetched: record?.date ?? null })
    }
  }

  /** The record of fetched sections: file name → Ganjoor address and date. */
  private fetched(): Record<string, { section: string; date: string }> {
    return JSON.parse(this.read(FETCHED_FILE) || '{}')
  }

  /** The poems a section file already holds (empty if none). */
  sectionPoems(name: string): LibPoem[] {
    const file = join(this.dataDir, 'library', `${name}.json`)
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as LibPoem[]) : []
  }

  /** Ids of every poem in the library, so that none is fetched twice. */
  poemIds(): Set<number> {
    return new Set(this.library.poems.map((p) => p.id))
  }

  /** Store one section's poems, replacing an earlier copy of the same section, and note where they came from. */
  saveSection(name: string, poems: LibPoem[], section?: string): void {
    const dir = join(this.dataDir, 'library')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, `${name}.json`), JSON.stringify(poems), 'utf8')
    if (section) {
      mkdirSync(join(this.dataDir, 'ganjoor'), { recursive: true })
      const fetched = { ...this.fetched(), [name]: { section, date: new Date().toISOString() } }
      writeFileSync(join(this.dataDir, FETCHED_FILE), JSON.stringify(fetched, null, 1), 'utf8')
    }
  }

  /** What the app can make of a word: your reading, then its own, likeliest first. */
  lookup(word: string): WordLookup {
    const bare = stripHarakat(word.trim())
    const key = lexKey(bare)
    const yours = this.userWords().find((w) => lexKey(w.word) === key)?.pron ?? null
    const seen = new Set<string>()
    const readings = this.vocalizer
      .options(bare, true, false)
      .sort((a, b) => a.cost - b.cost)
      .filter((o) => !seen.has(o.pron) && seen.add(o.pron))
      .slice(0, 8)
      .map((o) => ({ pron: o.pron, gloss: o.gloss, source: o.source }))
    return { word: bare, yours, readings }
  }

  userWords(): UserWord[] {
    return this.read(USER_FILE)
      .split(/\r?\n/)
      .filter((l) => l && !l.startsWith('#'))
      .map((l) => l.split('\t'))
      .map(([word, pron]) => ({ word, pron }))
  }

  /** Your reading of a word. It replaces every other reading of that word; pass no pron to forget it. */
  saveWord(word: string, pron?: string): void {
    const key = lexKey(word)
    const rows = this.userWords().filter((w) => lexKey(w.word) !== key)
    if (pron) rows.push({ word: key, pron: pron.normalize('NFC') })
    const head = '# word\tpronunciation — your own readings; they win over the dictionary\n'
    writeFileSync(join(this.dataDir, USER_FILE), head + rows.map((w) => `${w.word}\t${w.pron}\tuser\t`).join('\n') + '\n', 'utf8')
    this.reload()
  }

  /** The metre of lines that are not in the library, or null when they follow none of the usual ones. */
  detect(lines: string[]): Metre | null {
    return this.vocalizer.detectMetre(lines.slice(0, 12), this.metres)?.metre ?? null
  }

  /** The metres a poem can be read in when its own is not found: Ganjoor's names, most used first. */
  metreNames(): string[] {
    return this.metres.map((m) => m.rhythm)
  }

  /**
   * Vocalize pasted text. A pin "row.hemistich.word" → pronunciation fixes that one word.
   * `rhythm` is a metre chosen by hand; it is used for every line.
   */
  recite(text: string, pins: Record<string, string> = {}, rhythm?: string): PoemResult {
    const rows = splitPoem(text)
    const flat = rows.flat()
    const match = this.library.match(flat)
    const chosen = rhythm ? parseMetre(rhythm) : null
    let metre: Metre | null = chosen ?? (match?.poem.rhythm ? parseMetre(match.poem.rhythm) : null)
    let metreFrom: PoemResult['metreFrom'] = chosen ? 'chosen' : metre ? 'library' : 'none'
    // the library's own text carries the editors' vowel marks; prefer it to the pasted line
    const source = flat.map((line, i) => match?.lines[i]?.verse.text ?? line)
    if (!metre && flat.length) {
      metre = this.detect(source)
      if (metre) metreFrom = 'detected'
    }
    let n = 0
    const out = rows.map((row, r) =>
      row.map((_, h) => {
        const linePins: Record<number, string> = {}
        for (const [key, pron] of Object.entries(pins)) {
          const [pr, ph, pw] = key.split('.').map(Number)
          if (pr === r && ph === h) linePins[pw] = pron
        }
        // a line pasted from another poem is read in that poem's own metre
        const own = match?.lines[n]?.poem
        const lineMetre = !chosen && own && own !== match?.poem && own.rhythm ? (parseMetre(own.rhythm) ?? metre) : metre
        return this.vocalizer.line(source[n++], lineMetre, linePins)
      })
    )
    const lines = out.flat()
    return {
      rows: out,
      metre: metre?.rhythm ?? null,
      metreFrom,
      title: match?.poem.title ?? null,
      fitted: lines.filter((l) => l.fits).length,
      total: lines.length
    }
  }

  /** Read the whole library and report what still does not fit its metre. */
  report(): Report {
    const started = Date.now()
    const unknown = new Map<string, number>()
    const failing: Report['failing'] = []
    let lines = 0
    let fitted = 0
    // a large library is checked on an even sample of about this many lines
    const every = Math.max(1, Math.round(this.library.verseCount / 6000))
    let seen = 0
    for (const poem of this.library.poems) {
      const metre = poem.rhythm ? parseMetre(poem.rhythm) : null
      if (!metre) continue
      for (const verse of poem.verses) {
        if ((verse.pos !== 0 && verse.pos !== 1) || seen++ % every !== 0) continue
        const r = this.vocalizer.line(verse.text, metre)
        lines++
        if (r.fits) {
          fitted++
          continue
        }
        const words = r.words.filter((w) => w.kind === 'word')
        for (const w of words) {
          if (w.options.length === 0 || this.vocalizer.options(w.text, false, false).every((o) => o.source === 'guess')) {
            const key = lexKey(w.text)
            unknown.set(key, (unknown.get(key) ?? 0) + 1)
          }
        }
        if (failing.length < 200) failing.push({ title: poem.title, text: verse.text, reading: words.map((w) => toLatin(w.pron)).join(' ') })
      }
    }
    const top = [...unknown.entries()].sort((a, b) => b[1] - a[1]).slice(0, 120)
    return { lines, fitted, seconds: (Date.now() - started) / 1000, unknown: top.map(([word, count]) => ({ word, count })), failing }
  }
}
