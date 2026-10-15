/**
 * Classical metre (عروض): turn a metre name into a pattern of short and long syllables, and
 * check whether a pronounced line fits it.
 *
 * A line is given as words, each with one or more candidate pronunciations. The scanner picks
 * the candidates and the joins between words that fit the metre at the lowest cost, where
 * every poetic licence used (a lengthened ezafe, two shorts read as one long, …) costs a little.
 */
import { stripHarakat, ZWNJ } from './normalize'
import { isLongVowel, isVowel } from './sounds'

/** Feet as Ganjoor names them, S = short, L = long. */
const FEET: Record<string, string> = {
  فاعلاتن: 'LSLL', فاعلات: 'LSLS', فاعلن: 'LSL', فاعل: 'LSS', فاع: 'LS', فع: 'L', لن: 'L', تن: 'L',
  فعلاتن: 'SSLL', فعلات: 'SSLS', فعلن: 'SSL', فعل: 'SL',
  فعولن: 'SLL', فعول: 'SLS',
  مفاعیلن: 'SLLL', مفاعیل: 'SLLS', مفاعلن: 'SLSL', مفاعل: 'SLSS', مفاعلتن: 'SLSSL', مفاعلاتن: 'SLSLL',
  مفعول: 'LLS', مفعولن: 'LLL', مفعولات: 'LLLS',
  مستفعلن: 'LLSL', مستفعل: 'LLSS', مستفعلتن: 'LLSSL',
  مفتعلن: 'LSSL', مفتعلات: 'LSSLS',
  متفاعلن: 'SSLSL', متفاعلتن: 'SSLSSL', متفاعلاتن: 'SSLSLL', متفعلن: 'SLSL'
}

/** The rubai metre: its second foot may also be read مفاعلن. */
const RUBAI = 'LLSSLLSSLLSSL'
const RUBAI_ALT = 'LLSSLSLSLLSSL'

export interface Metre {
  id?: number
  /** Ganjoor's full name, e.g. "فعولن فعولن فعولن فعل (متقارب مثمن محذوف یا وزن شاهنامه)" */
  rhythm: string
  feet: string[]
  /** patterns to try, the plain one first */
  patterns: string[]
  /** where a two-part metre pauses in the middle; an overlong syllable there counts as long */
  caesura?: number
}

export function parseMetre(rhythm: string, id?: number): Metre | null {
  const feet = stripHarakat(rhythm.split('(')[0]).replaceAll(ZWNJ, ' ').trim().split(/\s+/)
  const parts = feet.map((f) => FEET[f])
  if (feet[0] === '' || parts.some((p) => p === undefined)) return null
  const pattern = parts.join('')
  const metre: Metre = { id, rhythm, feet, patterns: pattern === RUBAI ? [RUBAI, RUBAI_ALT] : [pattern] }
  const twoPart = feet.length === 4 && feet[0] === feet[2] && feet[1] === feet[3] && feet[0] !== feet[1]
  if (twoPart) metre.caesura = pattern.length / 2
  return metre
}

/** One possible reading of a word. `cost` says how unlikely it is before the metre is considered. */
export interface Candidate {
  pron: string
  cost?: number
}

export type Licence = 'lengthen' | 'shorten' | 'taskin' | 'first' | 'caesura' | 'final' | 'nun' | 'miss'

export interface ScannedSyllable {
  /** sounds of the syllable */
  text: string
  /** index of the word its vowel belongs to */
  word: number
  /** natural weight: short, long, or overlong (a long plus a short) */
  kind: 'S' | 'L' | 'X'
  /** the pattern positions it fills */
  fills: string
  licence?: Licence
}

export interface ScanResult {
  cost: number
  pattern: string
  /** chosen candidate for each word */
  choice: number[]
  syllables: ScannedSyllable[]
  /** places where the line leaves the metre; always 0 unless a near fit was asked for */
  misses: number
}

// a miss costs more than all the licences and rare readings of a line together: fewest misses first
const COST = { lengthen: 1, shorten: 1.5, first: 1, taskin: 2, taskinLast: 0.5, noLiaison: 0.25, nun: 1.5, altPattern: 1, miss: 100 }

/** A syllable whose coda is not settled yet: the next word may take its last consonant. */
interface Pending {
  onset: string
  vowel: string
  coda: string
  /** the word ended on this vowel */
  open: boolean
  word: number
  /** not the last syllable of its word */
  inner?: boolean
}

type Event = { choice: [word: number, cand: number] } | { syl: ScannedSyllable }
interface Path {
  prev: Path | null
  ev: Event
}
interface Branch {
  pi: number
  cost: number
  path: Path | null
}
interface State extends Branch {
  pend: Pending | null
}

type Step = [pi: number, cost: number, fills: string, licence?: Licence]

function weigh(p: Pending): { kind: 'S' | 'L' | 'X'; anceps: boolean } {
  const long = isLongVowel(p.vowel)
  // ن after a long vowel carries no weight: جان is long, not overlong
  const coda = p.coda.length - (long && p.coda[0] === 'n' ? 1 : 0)
  const kind = long ? (coda === 0 ? 'L' : 'X') : coda === 0 ? 'S' : coda === 1 ? 'L' : 'X'
  // a short vowel that ends its word (ezafe, که, تو, …) may be held long
  return { kind, anceps: kind === 'S' && p.open }
}

function longAt(pat: string, pi: number): Step[] {
  if (pat[pi] === 'L') return [[pi + 1, 0, 'L']]
  if (pat[pi] === 'S' && pat[pi + 1] === 'S') {
    // فعلاتن may open as فاعلاتن; elsewhere two shorts may be read as one long
    if (pi === 0) return [[1, COST.first, 'L', 'first']]
    // in the last foot this is ordinary (فعلن read as فع‌لن), so it costs little there
    return [[pi + 2, pi + 3 === pat.length ? COST.taskinLast : COST.taskin, 'SS', 'taskin']]
  }
  return []
}

function steps(pat: string, caesura: number | undefined, pi: number, p: Pending, nextOnset: string, near: boolean): Step[] {
  const { kind, anceps } = weigh(p)
  const out: Step[] = []
  if (kind === 'S') {
    if (pat[pi] === 'S') out.push([pi + 1, 0, 'S'])
    if (anceps && pat[pi] === 'L') out.push([pi + 1, COST.lengthen, 'L', 'lengthen'])
  } else if (kind === 'L') {
    out.push(...longAt(pat, pi))
    // ī, ū and ō may be read short before the glide y: هندویش = hin-du-yaš, سویِ = su-yi
    if (p.coda === '' && (p.vowel === 'ī' || p.vowel === 'ū' || p.vowel === 'ō') && nextOnset === 'y' && pat[pi] === 'S') out.push([pi + 1, COST.shorten, 'S', 'shorten'])
  } else {
    for (const [p1, cost, fills, licence] of longAt(pat, pi)) {
      if (pat[p1] === 'S') out.push([p1 + 1, cost, fills + 'S', licence])
      if (p1 === caesura) out.push([p1, cost, fills, 'caesura'])
    }
  }
  // inside a word the n after a long vowel may count after all, as in the old poets:
  // خواندند = xān-dand read – ⏑ –
  if (kind === 'L' && p.inner && p.coda === 'n' && isLongVowel(p.vowel)) {
    for (const [p1, cost, fills] of longAt(pat, pi)) if (pat[p1] === 'S') out.push([p1 + 1, cost + COST.nun, fills + 'S', 'nun'])
  }
  if (near) {
    // off the metre here: the wrong weight, a syllable too many, or one too few
    if (pi < pat.length) out.push([pi + 1, COST.miss, pat[pi], 'miss'])
    out.push([pi, COST.miss, '', 'miss'])
    if (pi + 2 <= pat.length) out.push([pi + 2, COST.miss, pat.slice(pi, pi + 2), 'miss'])
  }
  return out
}

const sylText = (p: Pending): string => p.onset + p.vowel + p.coda

function close(branches: Branch[], p: Pending, pat: string, caesura: number | undefined, nextOnset: string, near: boolean): Branch[] {
  const { kind } = weigh(p)
  const best = new Map<number, Branch>()
  for (const b of branches) {
    for (const [pi, cost, fills, licence] of steps(pat, caesura, b.pi, p, nextOnset, near)) {
      const old = best.get(pi)
      if (old && old.cost <= b.cost + cost) continue
      const syl: ScannedSyllable = { text: sylText(p), word: p.word, kind, fills, ...(licence && { licence }) }
      best.set(pi, { pi, cost: b.cost + cost, path: { prev: b.path, ev: { syl } } })
    }
  }
  return [...best.values()]
}

function feed(s: State, pron: string, word: number, cand: number, pat: string, caesura: number | undefined, near: boolean): State[] {
  const path: Path = { prev: s.path, ev: { choice: [word, cand] } }
  let i = 0
  while (i < pron.length && !isVowel(pron[i])) i++
  const lead = pron.slice(0, i)
  const nuclei: { vowel: string; cons: string }[] = []
  while (i < pron.length) {
    let j = i + 1
    while (j < pron.length && !isVowel(pron[j])) j++
    nuclei.push({ vowel: pron[i], cons: pron.slice(i + 1, j) })
    i = j
  }
  if (nuclei.length === 0) {
    // no vowel of its own: the consonants lean on the syllable before
    const pend = s.pend && lead ? { ...s.pend, coda: s.pend.coda + lead, open: false } : s.pend
    return [{ ...s, pend, path }]
  }

  // how the word joins the one before: [syllable to close, onset of this word, cost]
  const joins: [Pending | null, string, number][] = []
  if (lead === '') {
    if (s.pend && s.pend.coda !== '') {
      // دل از → di-laz: the last consonant moves over
      joins.push([{ ...s.pend, coda: s.pend.coda.slice(0, -1) }, s.pend.coda.slice(-1), 0])
      joins.push([s.pend, '', COST.noLiaison])
    } else joins.push([s.pend, '', 0])
  } else {
    const extra = lead.slice(0, -1)
    joins.push([s.pend && extra ? { ...s.pend, coda: s.pend.coda + extra, open: false } : s.pend, lead.slice(-1), 0])
  }

  const out: State[] = []
  for (const [pend, firstOnset, joinCost] of joins) {
    let branches: Branch[] = [{ pi: s.pi, cost: s.cost + joinCost, path }]
    // with nothing between two vowels, a glide joins them: صوفی ار = sū-fi-yar
    if (pend) branches = close(branches, pend, pat, caesura, firstOnset || (lead === '' ? 'y' : ''), near)
    let onset = firstOnset
    for (let k = 0; k < nuclei.length - 1 && branches.length; k++) {
      const { vowel, cons } = nuclei[k]
      branches = close(branches, { onset, vowel, coda: cons.slice(0, -1), open: false, word, inner: true }, pat, caesura, cons.slice(-1), near)
      onset = cons.slice(-1)
    }
    const last = nuclei[nuclei.length - 1]
    for (const b of branches) {
      out.push({ ...b, pend: { onset, vowel: last.vowel, coda: last.cons, open: last.cons === '', word } })
    }
  }
  return out
}

/** The last syllable of a line counts as long whatever it is. */
function finish(s: State, pat: string, near: boolean): Branch | null {
  const rest = pat.slice(s.pi)
  if (!s.pend) return rest === '' ? s : near ? { ...s, pi: pat.length, cost: s.cost + COST.miss * rest.length } : null
  const { kind } = weigh(s.pend)
  if (rest === 'L' || (rest === 'LS' && kind !== 'S')) {
    const syl: ScannedSyllable = { text: sylText(s.pend), word: s.pend.word, kind, fills: rest, ...(kind !== 'L' && { licence: 'final' as const }) }
    return { pi: pat.length, cost: s.cost, path: { prev: s.path, ev: { syl } } }
  }
  if (!near) return null
  // the line ends too early or too late
  const syl: ScannedSyllable = { text: sylText(s.pend), word: s.pend.word, kind, fills: rest, licence: 'miss' }
  return { pi: pat.length, cost: s.cost + COST.miss * Math.max(1, Math.abs(rest.length - 1)), path: { prev: s.path, ev: { syl } } }
}

function scanPattern(words: Candidate[][], pat: string, caesura: number | undefined, near: boolean): ScanResult | null {
  let states = new Map<string, State>([['', { pi: 0, cost: 0, path: null, pend: null }]])
  for (let w = 0; w < words.length; w++) {
    const next = new Map<string, State>()
    for (let c = 0; c < words[w].length; c++) {
      const { pron, cost = 0 } = words[w][c]
      for (const s of states.values()) {
        for (const t of feed({ ...s, cost: s.cost + cost }, pron, w, c, pat, caesura, near)) {
          const key = t.pend ? `${t.pi}|${t.pend.vowel}|${t.pend.coda}|${t.pend.open}` : `${t.pi}|`
          const old = next.get(key)
          if (!old || t.cost < old.cost) next.set(key, t)
        }
      }
    }
    states = next
  }
  let best: Branch | null = null
  for (const s of states.values()) {
    const end = finish(s, pat, near)
    if (end && (!best || end.cost < best.cost)) best = end
  }
  if (!best) return null
  const choice: number[] = new Array(words.length).fill(0)
  const syllables: ScannedSyllable[] = []
  let plain = 0
  for (let p = best.path; p; p = p.prev) {
    if ('syl' in p.ev) syllables.push(p.ev.syl)
    else {
      choice[p.ev.choice[0]] = p.ev.choice[1]
      plain += words[p.ev.choice[0]][p.ev.choice[1]].cost ?? 0
    }
  }
  // each miss is dearer than everything else in a line together
  const misses = near ? Math.floor((best.cost - plain + 1e-6) / COST.miss) : 0
  return { cost: best.cost, pattern: pat, choice, syllables: syllables.reverse(), misses }
}

/**
 * Fit a line to a metre. `words[i]` lists the candidate readings of word i.
 * Returns the cheapest fit, or null when no combination of candidates fits.
 * With `near`, a line that does not fit still gets the reading that leaves the metre least;
 * its `misses` says in how many places.
 */
export function scan(words: Candidate[][], metre: Metre, near = false): ScanResult | null {
  let best: ScanResult | null = null
  for (let i = 0; i < metre.patterns.length; i++) {
    const r = scanPattern(words, metre.patterns[i], metre.caesura, near)
    if (!r) continue
    const cost = r.cost + i * COST.altPattern
    if (!best || cost < best.cost) best = { ...r, cost }
  }
  return best
}

/** Short/long marks for display: ⏑ and –. */
export const showPattern = (pattern: string): string => pattern.replace(/S/g, '⏑').replace(/L/g, '–')
