/** Recording studio: which lines to read, and where the takes are kept. */
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Clip, Prompt, StudioState } from '@core/api'
import { parseMetre } from '@core/aruz'
import type { LibPoem } from '@core/ganjoor'
import { decodeWav, encodeWav, mendBreaks } from '@core/qc'
import { toIpa, toLatin } from '@core/sounds'
import type { Engine } from './engine'

/** Baits offered for recording: far more than the two hours a good voice needs. */
const PROMPT_COUNT = 900
/** How many baits to analyse when choosing; the library may hold hundreds of thousands. */
const ANALYSE = 9000
/** The list of baits. (An older list of single lines, prompts.json, is no longer read.) */
const PROMPTS_FILE = 'baits.json'

export class Studio {
  private dir: string
  /** the copies of the takes that training reads */
  private trainingAudio: string
  private prompts: Prompt[] | null = null

  constructor(
    dataDir: string,
    private engine: Engine
  ) {
    this.dir = join(dataDir, 'recordings')
    this.trainingAudio = join(dataDir, 'training', 'audio')
  }

  private file(name: string): string {
    return join(this.dir, name)
  }

  private clips(): Record<string, Clip> {
    return existsSync(this.file('clips.json')) ? JSON.parse(readFileSync(this.file('clips.json'), 'utf8')) : {}
  }

  /**
   * Baits worth recording: both halves fit the metre with no uncertain word, so their sounds are
   * known exactly. A whole bait is read in one take, so the voice also learns the pause and the
   * turn of feeling between its halves. They are ordered so that every pair of neighbouring
   * sounds turns up as early as possible; the first minutes of recording already cover the language.
   */
  private build(): Prompt[] {
    const pool: (Prompt & { pairs: string[] })[] = []
    const seen = new Set<string>()
    // every work (حافظ غزلیات, مثنوی, شاهنامه, …) gets the same share, however large it is,
    // so that the voice hears each poet and each kind of metre
    const works = new Map<string, LibPoem[]>()
    for (const poem of this.engine.library.poems) {
      if (!poem.rhythm) continue
      const work = poem.url.split('/').slice(1, 3).join('/')
      works.set(work, [...(works.get(work) ?? []), poem])
    }
    const share = Math.ceil(ANALYSE / Math.max(1, works.size))
    const chosen: [LibPoem, number][] = []
    for (const poems of works.values()) {
      // a few baits from each poem, spread through it; in a very large work, not every poem
      const perPoem = Math.max(1, Math.min(10, Math.ceil(share / poems.length)))
      const skip = Math.max(1, Math.floor((poems.length * perPoem) / share))
      for (let i = 0; i < poems.length; i += skip) chosen.push([poems[i], perPoem])
    }
    for (const [poem, perPoem] of chosen) {
      const metre = parseMetre(poem.rhythm!)
      if (!metre) continue
      const halves = new Map<number, [string?, string?]>()
      for (const v of poem.verses) {
        if (v.pos !== 0 && v.pos !== 1) continue
        const bait = halves.get(v.couplet) ?? []
        bait[v.pos] = v.text
        halves.set(v.couplet, bait)
      }
      const baits = [...halves.entries()].filter(([, b]) => b[0] && b[1])
      const step = Math.max(1, Math.floor(baits.length / perPoem))
      for (let k = 0; k < baits.length; k += step) {
        const [couplet, texts] = baits[k]
        const lines = texts.map((text) => this.engine.vocalizer.line(text!, metre))
        const words = lines.map((line) => line.words.filter((w) => w.kind === 'word'))
        const sure = lines.every((line, i) => line.fits && words[i].length >= 3 && words[i].length <= 11 && words[i].every((w) => !w.uncertain && w.pron))
        if (!sure) continue
        const pron = words.map((ws) => ws.map((w) => w.pron).join(' ')).join(' ')
        if (seen.has(pron)) continue
        seen.add(pron)
        pool.push({
          id: `${poem.id}-b${couplet}`,
          lines: lines.map((line, i) => ({
            text: line.words.map((w) => w.marked).join(' ').replace(/ ([،؛؟!.:])/g, '$1'),
            latin: words[i].map((w) => toLatin(w.pron)).join(' ')
          })),
          pron,
          ipa: words.map((ws) => ws.map((w) => toIpa(w.pron)).join(' ')).join(', ') + '.',
          syllables: lines.reduce((n, line) => n + line.syllables.length, 0),
          title: poem.title,
          pairs: [...new Set([...pron].slice(1).map((c, i) => pron[i] + c))]
        })
      }
    }
    // mix the works together (the same way every time), since each round below looks at the front of the pool
    let seed = 20261013
    const random = (): number => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32)
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[pool[i], pool[j]] = [pool[j], pool[i]]
    }
    const have = new Map<string, number>()
    const out: Prompt[] = []
    const left = new Set(pool.keys())
    while (out.length < PROMPT_COUNT && left.size) {
      let best = -1
      let bestScore = -1
      // look at a slice of the pool each round: enough to find a good line, and quick
      let looked = 0
      for (const k of left) {
        if (looked++ > 600) break
        // a pair heard fewer times is worth more
        const score = pool[k].pairs.reduce((n, p) => n + 1 / (1 + (have.get(p) ?? 0)) ** 2, 0) / Math.sqrt(pool[k].pairs.length)
        if (score > bestScore) {
          bestScore = score
          best = k
        }
      }
      left.delete(best)
      const { pairs, ...prompt } = pool[best]
      for (const p of pairs) have.set(p, (have.get(p) ?? 0) + 1)
      out.push(prompt)
    }
    return out
  }

  /** Choose the baits again with the library and dictionary as they are now. Recorded clips are kept. */
  rebuildPrompts(): void {
    mkdirSync(join(this.dir, 'clips'), { recursive: true })
    this.prompts = this.build()
    writeFileSync(this.file(PROMPTS_FILE), JSON.stringify(this.prompts), 'utf8')
  }

  state(): StudioState {
    if (!this.prompts) {
      if (existsSync(this.file(PROMPTS_FILE))) this.prompts = JSON.parse(readFileSync(this.file(PROMPTS_FILE), 'utf8')) as Prompt[]
      else this.rebuildPrompts()
    }
    const clips = this.clips()
    return { prompts: this.prompts!, clips, seconds: Object.values(clips).reduce((n, c) => n + c.seconds, 0) }
  }

  /** Keep a take. A new take of the same bait replaces the old one. */
  saveClip(clip: Clip, wav: Uint8Array): void {
    mkdirSync(join(this.dir, 'clips'), { recursive: true })
    writeFileSync(join(this.dir, 'clips', `${clip.id}.wav`), wav)
    writeFileSync(this.file('clips.json'), JSON.stringify({ ...this.clips(), [clip.id]: clip }), 'utf8')
  }

  /**
   * Write the training list Piper expects: one line per clip, "file.wav|sound symbols".
   * Returns the folder of the clips, the path of the list, and how many of the clips are whole baits.
   */
  /**
   * The clip list for training, and a training copy of every take. Takes made with the first version
   * of the recorder have small breaks; in the copies those are smoothed (see mendBreaks). The takes
   * themselves are never changed. A copy is made again only when its take is newer.
   */
  exportDataset(): { audioDir: string; csv: string; clips: number; baits: number; mended: number } {
    mkdirSync(this.trainingAudio, { recursive: true })
    let mended = 0
    const rows: string[] = []
    for (const c of Object.values(this.state().clips)) {
      const take = join(this.dir, 'clips', `${c.id}.wav`)
      if (!existsSync(take)) continue
      const copy = join(this.trainingAudio, `${c.id}.wav`)
      if (!existsSync(copy) || statSync(copy).mtimeMs < statSync(take).mtimeMs) {
        const { samples, sampleRate } = decodeWav(readFileSync(take))
        mended += mendBreaks(samples, sampleRate)
        writeFileSync(copy, encodeWav(samples, sampleRate))
      }
      rows.push(`${c.id}.wav|${c.ipa}`)
    }
    const csv = this.file('metadata.csv')
    writeFileSync(csv, rows.join('\n') + '\n', 'utf8')
    // a bait's symbols hold the comma that stands for the pause between its halves
    return { audioDir: this.trainingAudio, csv, clips: rows.length, baits: rows.filter((r) => r.includes(', ')).length, mended }
  }
}
