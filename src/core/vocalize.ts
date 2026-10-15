/**
 * Fill in the hidden vowels of a line. Each word gets candidate readings from the dictionary
 * (directly, or as stem + ending), each with and without an ezafe; the metre then chooses the
 * combination that fits. Vowel marks already written in the text narrow the candidates.
 */
import { parseMetre, scan, type Candidate, type Metre, type ScannedSyllable } from './aruz'
import type { EzafeModel, NextKind } from './ezafe'
import { HAMZA_ABOVE, KASRA, lexKey, partKey, stripHarakat, tokenize, ZWNJ, type Token } from './normalize'
import { isVowel } from './sounds'
import { allows, markUp, readings } from './spell'

export interface Reading {
  pron: string
  cost: number
  /** where it came from: your own list, the dictionary, a stem plus ending, or a guess from the letters */
  source: 'user' | 'lexicon' | 'derived' | 'guess'
  gloss: string
  /** a finite verb or small word: an ezafe cannot follow */
  noEzafe: boolean
  /** a verb stem or verb form: verb prefixes (می, ب, ن) may attach */
  verb: boolean
  /** an Arabic article read into the word before it (الیقین as ul-yaqīn): not at the start of a line */
  joins?: boolean
}

interface Entry extends Reading {
  kinds: string[]
}

const COST = { derived: 0.3, nounPrefix: 0.4, verbPrefix: 0.05, compound: 1, guess: 3, doubtful: 0.5, ezafe: 0.4, ezafeUnmarked: 1.5, ezafeWeight: 0.4, ezafeSkipped: 0.5 }

/** Letters that the Arabic article assimilates to: الرحمن = ar-rahmān. */
const SUN_LETTERS = 'تثدذرزسشصضطظلن'

/** A line that leaves its metre in more places than this is not read by the metre at all. */
const NEAR_MISSES = 2

/** Stands for "no word follows" (a comma, a full stop) where the ezafe table asks for the next word. */
export const NO_WORD = '.'

/** The price of a choice the ezafe table gives this chance: nothing when it is the usual one. */
const surprise = (chance: number): number => Math.min(2, -Math.log(chance) * COST.ezafeWeight)

/** Where a word stands, as far as an ezafe after it goes. */
export interface Context {
  /** key of the next word, or NO_WORD */
  next: string
  /** what the next word is */
  kind: NextKind
}

/** What a line that fits its metre shows about one word's ezafe. */
export interface EzafeEvidence extends Context {
  word: string
  ezafe: boolean
  /** the metre settles it: the line does not scan with the word read the other way */
  sure: boolean
}

export class Lexicon {
  private map = new Map<string, Entry[]>()

  /** Rows: word, pronunciation, kinds, meaning. Later sources never displace an "only" row. */
  addTsv(text: string, source: Reading['source'], cost: number, exclusive = false): void {
    const fresh = new Map<string, Entry[]>()
    for (const line of text.split(/\r?\n/)) {
      if (!line || line.startsWith('#')) continue
      const [word, pron, kind = '', gloss = '', rarity = ''] = line.split('\t')
      if (!word || !pron) continue
      const kinds = kind.split(',')
      const key = lexKey(word)
      const verb = kinds.includes('vpres') || kinds.includes('vpast') || kinds.includes('verb')
      // a past stem standing alone is a finished verb (رفت "went"), which takes no ezafe
      const finished = kinds.includes('vpast') && !kinds.some((k) => k === 'noun' || k === 'adj' || k === 'name')
      const entry: Entry = { pron: pron.normalize('NFC'), cost: cost + (Number(rarity) || 0), source, gloss, kinds, verb, noEzafe: kinds.includes('fn') || finished }
      fresh.set(key, [...(fresh.get(key) ?? []), entry])
    }
    for (const [key, entries] of fresh) {
      const old = this.map.get(key) ?? []
      if (old.some((e) => e.kinds.includes('only') || (e.source === 'user' && source !== 'user'))) continue
      const replace = exclusive || entries.some((e) => e.kinds.includes('only'))
      const merged = replace ? entries : [...old, ...entries.filter((e) => !old.some((o) => o.pron === e.pron))]
      this.map.set(key, merged)
    }
  }

  get(key: string): Entry[] {
    return this.map.get(key) ?? []
  }

  get size(): number {
    return this.map.size
  }
}

const endsInVowel = (p: string): boolean => isVowel(p.slice(-1))
const endsInA = (p: string): boolean => p.endsWith('a')

interface Suffix {
  suf: string
  /** pronunciations of stem + ending; empty when the ending cannot follow this stem */
  make: (pron: string, stemKey: string) => string[]
  /** which stems it attaches to */
  on: 'noun' | 'pres' | 'past'
  /** key of the stem when it is not simply the word minus the ending */
  stemKey?: (rest: string) => string
  noEzafe?: boolean
  verb?: boolean
  /** may also follow a small word: کجاست, کیست, گرت */
  onSmall?: boolean
  /** extra cost, for an ending rarer than whole words that happen to end the same way */
  rare?: number
}

/** ī + vowel ending: the ī shortens and a glide joins them (ساقی + ان = sāqiyān). */
const joinV = (end: string) => (p: string) =>
  !endsInVowel(p) ? [p + end] : p.endsWith('ī') ? [p.slice(0, -1) + 'iy' + end] : /[ūō]$/.test(p) ? [p.slice(0, -1) + 'uw' + end] : []

const afterC = (...ends: string[]) => (p: string) => (endsInVowel(p) ? [] : ends.map((e) => p + e))
/** An ending joined straight onto a single last consonant, as verse sometimes does: پدرت = pidart. */
const bare = (end: string) => (p: string) => (/[aiuāīūēō][^aiuāīūēō]$/.test(p) ? [p + end] : [])
const afterAny = (cEnd: string, vEnd: string) => (p: string) => [p + (endsInVowel(p) ? vEnd : cEnd)]

const SUFFIXES: Suffix[] = [
  { suf: 'ها', on: 'noun', make: (p) => [p + 'hā'] },
  { suf: 'های', on: 'noun', make: (p) => [p + 'hāy'] },
  { suf: 'هایی', on: 'noun', make: (p) => [p + 'hāyē', p + 'hāyī'] },
  { suf: 'ان', on: 'noun', make: joinV('ān') },
  { suf: 'ا', on: 'noun', make: joinV('ā'), noEzafe: true },
  { suf: 'ا', on: 'past', make: (p) => [p + 'ā'], noEzafe: true },
  { suf: 'یان', on: 'noun', make: (p) => (/[āūō]$/.test(p) ? [p + 'yān'] : []) },
  { suf: 'گان', on: 'noun', stemKey: (r) => r + 'ه', make: (p) => (endsInA(p) ? [p + 'gān'] : []) },
  { suf: 'م', on: 'noun', make: afterC('am'), onSmall: true },
  { suf: 'ت', on: 'noun', make: afterC('at'), onSmall: true },
  { suf: 'ش', on: 'noun', make: afterC('aš'), onSmall: true },
  { suf: 'یم', on: 'noun', make: (p) => (/[āūō]$/.test(p) ? [p + 'yam'] : []) },
  { suf: 'یت', on: 'noun', make: (p) => (/[āūō]$/.test(p) ? [p + 'yat'] : []) },
  { suf: 'یش', on: 'noun', make: (p) => (/[āūō]$/.test(p) ? [p + 'yaš'] : []) },
  // "am, are, is" written onto a word make a verb form of it: دیده‌ام، مستیم، خوش‌ست
  { suf: 'ام', on: 'noun', make: (p) => (/[aiu]$/.test(p) ? [p + 'ʔam'] : []), noEzafe: true, verb: true, onSmall: true },
  { suf: 'ات', on: 'noun', make: (p) => (endsInA(p) ? [p + 'ʔat'] : []) },
  { suf: 'اش', on: 'noun', make: (p) => (endsInA(p) ? [p + 'ʔaš'] : []) },
  // after a vowel the ending joins directly: حمله‌شان = hamlašān
  // (dearer than a whole word from the big list: بوستان is the garden, not بوس + تان)
  { suf: 'مان', on: 'noun', make: (p) => (endsInVowel(p) ? [p + 'mān'] : [p + 'imān', p + 'amān']), rare: 0.3, onSmall: true },
  { suf: 'تان', on: 'noun', make: (p) => (endsInVowel(p) ? [p + 'tān'] : [p + 'itān', p + 'atān']), rare: 0.3, onSmall: true },
  { suf: 'شان', on: 'noun', make: (p) => (endsInVowel(p) ? [p + 'šān'] : [p + 'išān', p + 'ašān']), rare: 0.3, onSmall: true },
  // in verse they may also join a consonant directly (دلشان = dilšān); only when the metre asks for it
  { suf: 'مان', on: 'noun', make: bare('mān'), rare: 1.2, onSmall: true },
  { suf: 'تان', on: 'noun', make: bare('tān'), rare: 1.2, onSmall: true },
  { suf: 'شان', on: 'noun', make: bare('šān'), rare: 1.2, onSmall: true },
  { suf: 'مند', on: 'noun', make: (p) => [p + 'mand'] },
  // بیگانه + ی = بیگانگی
  { suf: 'گی', on: 'noun', stemKey: (r) => r + 'ه', make: (p) => (endsInA(p) ? [p + 'gī'] : []) },
  // "we are, you are, they are" written onto a noun: شطرنجیم = šatranjēm
  { suf: 'یم', on: 'noun', make: afterC('ēm'), noEzafe: true, verb: true, rare: 0.3 },
  { suf: 'ید', on: 'noun', make: afterC('ēd'), noEzafe: true, verb: true, rare: 0.3 },
  { suf: 'ند', on: 'noun', make: afterC('and'), noEzafe: true, verb: true, rare: 0.3 },
  // after a long vowel the ی is the glide that carries an ezafe: هوای = hawāy
  // after ī the ی of "a, one" joins with a glide: روزیی = rōzīyē
  { suf: 'ی', on: 'noun', make: (p) => (/[āūōa]$/.test(p) ? [p + 'y'] : p.endsWith('ī') ? [p + 'yē', p.slice(0, -1) + 'iyē'] : endsInVowel(p) ? [] : [p + 'ī', p + 'ē']) },
  { suf: 'ایم', on: 'noun', make: (p) => (endsInA(p) ? [p + 'ʔēm'] : []), noEzafe: true, verb: true },
  { suf: 'اید', on: 'noun', make: (p) => (endsInA(p) ? [p + 'ʔēd'] : []), noEzafe: true, verb: true },
  // "a, one" or "you are" written onto a word (جایی، خانه‌ای، مایی): no ezafe can follow
  { suf: 'یی', on: 'noun', make: (p) => (/[āūō]$/.test(p) ? [p + 'yī', p + 'yē'] : []), noEzafe: true },
  { suf: 'ای', on: 'noun', make: (p) => (endsInA(p) ? [p + 'yē', p + 'yī'] : []), noEzafe: true },
  { suf: 'تر', on: 'noun', make: (p) => [p + 'tar'] },
  { suf: 'ترین', on: 'noun', make: (p) => [p + 'tarīn'] },
  { suf: 'را', on: 'noun', make: (p) => [p + 'rā'], noEzafe: true },
  { suf: 'ست', on: 'noun', make: afterAny('ast', 'st'), noEzafe: true, verb: true, onSmall: true },
  // بازی‌اند = bāziyand: after ī a glide joins, and the ī may shorten
  { suf: 'اند', on: 'noun', make: (p) => (endsInA(p) ? [p + 'ʔand'] : p.endsWith('ī') ? [p.slice(0, -1) + 'iyand', p + 'yand'] : []), noEzafe: true, verb: true },
  { suf: 'ک', on: 'noun', make: afterC('ak') },
  // present stem
  { suf: 'م', on: 'pres', make: afterC('am'), noEzafe: true, verb: true },
  { suf: 'ی', on: 'pres', make: afterC('ī'), noEzafe: true, verb: true },
  { suf: 'د', on: 'pres', make: afterC('ad'), noEzafe: true, verb: true },
  { suf: 'یم', on: 'pres', make: afterC('ēm'), noEzafe: true, verb: true },
  { suf: 'ید', on: 'pres', make: afterC('ēd'), noEzafe: true, verb: true, rare: 0.4 },
  { suf: 'ند', on: 'pres', make: afterC('and'), noEzafe: true, verb: true },
  { suf: 'نده', on: 'pres', make: afterC('anda') },
  { suf: 'ان', on: 'pres', make: afterC('ān') },
  { suf: 'ش', on: 'pres', make: afterC('iš') },
  // past stem
  { suf: 'م', on: 'past', make: (p) => [p + 'am'], noEzafe: true, verb: true },
  { suf: 'ی', on: 'past', make: (p) => [p + 'ī'], noEzafe: true, verb: true },
  { suf: 'یم', on: 'past', make: (p) => [p + 'ēm'], noEzafe: true, verb: true },
  { suf: 'ید', on: 'past', make: (p) => [p + 'ēd'], noEzafe: true, verb: true },
  { suf: 'ند', on: 'past', make: (p) => [p + 'and'], noEzafe: true, verb: true },
  // the old "you (all)": آمدیت = āmadēt
  { suf: 'یت', on: 'past', make: (p) => [p + 'ēt'], noEzafe: true, verb: true, rare: 0.5 },
  { suf: 'یت', on: 'pres', make: afterC('ēt'), noEzafe: true, verb: true, rare: 0.5 },
  { suf: 'ه', on: 'past', make: (p) => [p + 'a'] },
  { suf: 'ن', on: 'past', make: (p) => [p + 'an'] }
]

interface Prefix {
  pre: string
  add: string[]
  /** attaches to verb forms only, or to nouns and adjectives only */
  on: 'verb' | 'noun'
  /** ب ن م join closely: a glide before a vowel (بیاید), a dropped vowel after (بشنو = bišnaw) */
  close?: boolean
  /** extra cost, for a reading that is seldom the right one */
  rare?: number
}

const PREFIXES: Prefix[] = [
  { pre: 'می', add: ['mē'], on: 'verb' },
  { pre: 'همی', add: ['hamē'], on: 'verb' },
  { pre: 'نمی', add: ['namē'], on: 'verb' },
  { pre: 'ب', add: ['bi', 'bu'], on: 'verb', close: true },
  { pre: 'ن', add: ['na'], on: 'verb', close: true },
  { pre: 'م', add: ['ma'], on: 'verb', close: true },
  { pre: 'بر', add: ['bar'], on: 'verb' },
  { pre: 'در', add: ['dar'], on: 'verb' },
  { pre: 'باز', add: ['bāz'], on: 'verb' },
  { pre: 'فرو', add: ['furō'], on: 'verb' },
  { pre: 'فرا', add: ['farā'], on: 'verb' },
  { pre: 'وا', add: ['wā'], on: 'verb' },
  { pre: 'بی', add: ['bē'], on: 'noun' },
  { pre: 'در', add: ['dar'], on: 'noun' },
  { pre: 'بر', add: ['bar'], on: 'noun' },
  { pre: 'نا', add: ['nā'], on: 'noun' },
  { pre: 'هم', add: ['ham'], on: 'noun' },
  { pre: 'ب', add: ['ba'], on: 'noun', rare: 0.8 }
]

export interface WordResult {
  /** the word as written in the line */
  text: string
  kind: 'word' | 'punct'
  /** chosen pronunciation, ezafe included */
  pron: string
  /** the word with its vowel marks */
  marked: string
  ezafe: boolean
  /** not from the dictionary, or the line did not fit its metre: worth a look */
  uncertain: boolean
  gloss: string
  /** the reading without its ezafe */
  base: string
  /** other readings to choose from */
  options: { pron: string; gloss: string; ezafe: boolean; base: string }[]
}

export interface LineResult {
  text: string
  words: WordResult[]
  /** the line fits the metre */
  fits: boolean
  syllables: ScannedSyllable[]
}

interface Option extends Reading {
  ezafe: boolean
  base: string
}

export class Vocalizer {
  private memo = new Map<string, Reading[]>()

  constructor(
    private lex: Lexicon,
    private ezafe: EzafeModel | null = null
  ) {}

  /** Readings of a bare word (no vowel marks), from the dictionary and from stem + ending. */
  analyse(key: string, depth = 3): Reading[] {
    const id = `${key}|${depth}`
    const hit = this.memo.get(id)
    if (hit) return hit
    const out = new Map<string, Reading>()
    const put = (r: Reading): void => {
      const id = `${r.pron}|${r.verb}|${r.noEzafe}`
      const old = out.get(id)
      if (!old || r.cost < old.cost) out.set(id, r)
    }
    const whole = this.lex.get(lexKey(key))
    for (const e of whole) put(e)
    // an "only" word is never taken apart: جوی is the stream, not جو + ی
    if (depth > 0 && key.length > 1 && !whole.some((e) => e.kinds.includes('only'))) {
      for (const s of SUFFIXES) {
        if (!key.endsWith(s.suf) || key.length - s.suf.length < 2) continue
        const rest = key.slice(0, -s.suf.length).replace(new RegExp(`${ZWNJ}$`), '')
        const stemKey = s.stemKey ? s.stemKey(rest) : rest
        const stems = s.on === 'noun' ? this.analyse(stemKey, depth - 1).filter((r) => s.onSmall || !r.noEzafe) : this.stems(stemKey, s.on)
        for (const stem of stems) {
          for (const pron of s.make(stem.pron, stemKey)) {
            put({ pron, cost: stem.cost + COST.derived + (s.rare ?? 0), source: 'derived', gloss: stem.gloss, noEzafe: !!s.noEzafe, verb: !!s.verb })
          }
        }
      }
      for (const p of PREFIXES) {
        if (!key.startsWith(p.pre) || key.length === p.pre.length) continue
        const rest = key.slice(p.pre.length).replace(new RegExp(`^${ZWNJ}`), '')
        for (const stem of this.analyse(rest, depth - 1)) {
          if (stem.verb !== (p.on === 'verb') || (p.on === 'noun' && stem.noEzafe)) continue
          for (const add of p.add) {
            const glide = p.close && isVowel(stem.pron[0]) ? 'y' : ''
            // a noun prefix is a weaker guess than a verb prefix: نامه is nāma, seldom nā + mah
            const cost = stem.cost + COST.derived + (p.on === 'noun' ? COST.nounPrefix : -COST.verbPrefix) + (p.rare ?? 0)
            put({ ...stem, pron: add + glide + stem.pron, cost, source: 'derived', noEzafe: stem.noEzafe || p.on === 'verb' })
            // بشنو = bišnaw, بگذر = bugzar: the stem's first short vowel drops
            const m = p.close ? /^([^aiuāīūēō])[iu]([^aiuāīūēō][aiuāīūēō].*)$/.exec(stem.pron) : null
            if (m) put({ ...stem, pron: add + m[1] + m[2], cost: stem.cost + COST.derived, source: 'derived', noEzafe: true })
          }
        }
      }
      // بیا…, نا…: the آ of the stem is written as plain ا after the prefix (بیاید biyāyad, ناید nāyad)
      const joined = /^(بیا|نیا|میا)/.test(key) ? 3 : /^[نم]ا/.test(key) ? 2 : 0
      if (joined) {
        const add = joined === 3 ? ({ ب: 'biy', ن: 'nay', م: 'may' }[key[0]] as string) : key[0] === 'ن' ? 'n' : 'm'
        for (const stem of this.analyse('آ' + key.slice(joined), depth - 1)) {
          if (stem.verb) put({ ...stem, pron: add + stem.pron, cost: stem.cost + COST.derived, source: 'derived' })
        }
      }
      // بیفکند، بیندیش، نیفتاد: before a stem that opens with a short vowel the ا is not written
      if (/^(بی|نی|می)/.test(key) && key.length > 3) {
        const add = { ب: 'biy', ن: 'nay', م: 'may' }[key[0]] as string
        for (const stem of this.analyse('ا' + key.slice(2), depth - 1)) {
          if (stem.verb && /^[aiu]/.test(stem.pron)) put({ ...stem, pron: add + stem.pron, cost: stem.cost + COST.derived, source: 'derived' })
        }
      }
      // مندیش، نندیشد: the same without the glide
      if (/^[نم]/.test(key) && key.length > 3) {
        for (const stem of this.analyse('ا' + key.slice(1), depth - 1)) {
          if (stem.verb && stem.pron.startsWith('a')) put({ ...stem, pron: (key[0] === 'ن' ? 'n' : 'm') + stem.pron, cost: stem.cost + COST.derived, source: 'derived' })
        }
      }
      // کآن, زآن, وآن: که / از / و run into a word that opens with آ
      if (/^[کزو]آ/.test(key)) {
        const add = { ک: 'k', ز: 'z', و: 'w' }[key[0]] as string
        for (const w of this.analyse(key.slice(1), depth - 1)) put({ ...w, pron: add + w.pron, cost: w.cost + COST.derived, source: 'derived' })
      }
    }
    const result = [...out.values()]
    this.memo.set(id, result)
    return result
  }

  private stems(key: string, on: 'pres' | 'past'): Reading[] {
    const kind = on === 'pres' ? 'vpres' : 'vpast'
    return this.lex.get(lexKey(key)).filter((e) => e.kinds.includes(kind))
  }

  /** Two dictionary words written as one (میخانه = may + xāna). A half-space in `key` is kept: no part may run across it. */
  private compound(key: string): Reading[] {
    const out: Reading[] = []
    for (let i = 2; i <= key.length - 2; i++) {
      if (key[i - 1] === ZWNJ) continue
      const left = this.lex.get(lexKey(key.slice(0, i))).filter((e) => !e.noEzafe)
      if (!left.length || key.slice(0, i).includes(ZWNJ)) continue
      for (const b of this.analyse(key.slice(i).replace(new RegExp(`^${ZWNJ}`), ''), 1).filter((e) => !e.noEzafe && e.source !== 'guess')) {
        for (const a of left) out.push({ ...b, pron: a.pron + b.pron, cost: a.cost + b.cost + COST.compound, source: 'derived', gloss: `${a.gloss} + ${b.gloss}` })
      }
    }
    return out.sort((x, y) => x.cost - y.cost).slice(0, 12)
  }

  /**
   * A word whose last part, after a half-space, is a known ending (…ه‌ای، …‌ها) but whose stem is
   * not in the dictionary: the stem read from its letters, with the ending as it is.
   */
  private byParts(word: string): Reading[] {
    const at = word.lastIndexOf(ZWNJ)
    if (at <= 0) return []
    const stem = word.slice(0, at)
    const end = lexKey(word.slice(at + 1))
    const out: Reading[] = []
    for (const s of SUFFIXES) {
      if (s.on !== 'noun' || s.suf !== end) continue
      for (const r of this.guesses(stem)) {
        for (const pron of s.make(r.pron, lexKey(stem))) out.push({ ...r, pron, cost: r.cost + COST.derived + (s.rare ?? 0), noEzafe: !!s.noEzafe })
      }
    }
    return out.sort((a, b) => a.cost - b.cost).slice(0, 60)
  }

  /** Arabic phrases: the article ال joins the word before it (عین الیقین = ʿayn ul-yaqīn, فی الحال = fī l-hāl). */
  private article(key: string, parts: string): Reading[] {
    if (!key.startsWith('ال') || key.length <= 3 || this.lex.get(key).length) return []
    const rest = parts.slice(2)
    const c = rest[0]
    const sun = SUN_LETTERS.includes(c)
    const out: Reading[] = []
    for (const r of this.analyse(rest)) {
      // with a sun letter the l becomes that letter: ur-rahmān
      const first = r.pron[0]
      const forms: [string, number, boolean][] = sun ? [['u' + first, 0.2, true], [first, 0.3, true], ['a' + first, 0.4, false]] : [['ul', 0.2, true], ['l', 0.3, true], ['al', 0.4, false]]
      for (const [pre, cost, joins] of forms) out.push({ ...r, pron: pre + r.pron, cost: r.cost + cost, source: 'derived', joins })
    }
    return out
  }

  /** A word read from its letters alone. */
  private guesses(word: string): Reading[] {
    return readings(word, undefined, 120).map((r) => ({ pron: r.pron, cost: COST.guess + r.cost, source: 'guess' as const, gloss: '', noEzafe: false, verb: false }))
  }

  /**
   * All readings of a written word, with and without ezafe. `context` is where it stands in its line.
   * With `byLetters`, a word the dictionary knows only by a doubtful analysis (a rare stem with an
   * ending, two endings, two words joined) is also read from its letters: it may be another word
   * altogether, a name or a rare one. A plain stem + ending (رفته، دلم) and any verb form are
   * trusted as they are.
   */
  options(text: string, isLast: boolean, marksTrusted: boolean, context?: Context, byLetters = false): Option[] {
    // an ezafe may be written: a kasra on the last letter, or هٔ
    // (a shadda may sit after the kasra: سِرِّ)
    const tail = /[ً-ٔ]*$/.exec(text)![0]
    const forced = tail.includes(KASRA) || tail.includes(HAMZA_ABOVE)
    const word = forced ? text.slice(0, text.length - tail.length) + tail.replace(/[ِٔ]/g, '') : text
    const key = lexKey(word)
    const parts = partKey(word)
    let base = [...this.analyse(parts), ...this.article(key, parts)]
    if (!base.length) base = this.compound(parts)
    const hasMarks = stripHarakat(word) !== word
    if (hasMarks && base.length) {
      const ok = base.filter((r) => allows(word, r.pron))
      // marks the dictionary cannot satisfy: trust the marks and read the letters
      base = ok.length ? ok : []
    }
    if (!base.length) base = this.byParts(word)
    if (!base.length) base = this.guesses(word)
    else if (byLetters && base.every((r) => r.source === 'derived' && r.cost >= COST.doubtful && !r.verb)) {
      const have = new Set(base.map((r) => r.pron))
      base = [...base, ...this.guesses(word).filter((r) => !have.has(r.pron))]
    }
    // nothing readable (digits, another script): keep the word, say nothing
    if (!base.length) base = [{ pron: '', cost: 5, source: 'guess', gloss: '', noEzafe: true, verb: false }]
    // how usual an ezafe is here, by the library's counts; without them, one flat price
    const chance =
      this.ezafe && context && !forced && !isLast && base.some((r) => !r.noEzafe) ? this.ezafe.chance(key, context.next, context.kind) : null
    const plainCost = chance === null ? 0 : surprise(1 - chance)
    // in a line where the editors marked an ezafe they would have marked this one too, unless it is plain to see
    const ezafeCost = forced ? 0 : chance === null ? (marksTrusted ? COST.ezafeUnmarked : COST.ezafe) : surprise(chance) + (marksTrusted ? COST.ezafeSkipped : 0)
    const out: Option[] = []
    for (const r of base) {
      if (!forced) out.push({ ...r, cost: r.cost + plainCost, ezafe: false, base: r.pron })
      if (r.noEzafe || (isLast && !forced)) continue
      const cost = r.cost + ezafeCost
      const p = r.pron
      const forms = !endsInVowel(p) ? [p + 'i'] : /[īē]$/.test(p) ? [p + 'yi', p.slice(0, -1) + 'iyi'] : /[iu]$/.test(p) ? [] : [p + 'yi']
      forms.forEach((pron, i) => out.push({ ...r, pron, cost: cost + i * 0.5, ezafe: true, base: r.pron }))
    }
    // a forced ezafe on a word that cannot take one: keep the plain readings rather than nothing
    return out.length ? out : base.map((r) => ({ ...r, ezafe: false, base: r.pron }))
  }

  /**
   * Vocalize one hemistich. `pins` fixes the pronunciation of chosen words (by word index).
   */
  line(text: string, metre: Metre | null, pins: Record<number, string> = {}): LineResult {
    let { tokens, opts, cands } = this.candidates(text, pins)
    const ready = metre !== null && cands.every((c) => c.length)
    let fit = ready ? scan(cands, metre) : null
    if (ready && !fit) {
      // a name or a rare word may look like a known stem with an ending (مولیان like مولی + ان):
      // read such words from their letters too, and see whether the line fits then
      const wider = this.candidates(text, pins, true)
      const again = wider.opts.some((o, i) => o.length > opts[i].length) ? scan(wider.cands, metre) : null
      if (again) {
        fit = again
        ;({ tokens, opts, cands } = wider)
      }
    }
    // nothing fits: take the reading that leaves the metre in the fewest places, so that the
    // rest of the line is still read by the metre, and only the words at fault are flagged
    const near = ready && !fit ? scan(cands, metre, true) : null
    const close = near && near.misses <= NEAR_MISSES ? near : null
    const atFault = new Set(close?.syllables.filter((s) => s.licence === 'miss').map((s) => s.word))
    const choice = (fit ?? close)?.choice ?? opts.map((o) => o.reduce((best, x, i) => (x.cost < o[best].cost ? i : best), 0))
    let count = 0
    const words: WordResult[] = tokens.map((t) => {
      if (t.kind === 'punct') return { text: t.text, kind: 'punct', pron: '', base: '', marked: t.text, ezafe: false, uncertain: false, gloss: '', options: [] }
      const n = count++
      const all = opts[n]
      const pick = all[choice[n]]
      const isPinned = pins[n] !== undefined
      const bare = stripHarakat(t.text).replace(/ٔ$/, '')
      // an ezafe is written as a kasra, or as هٔ after a silent ه
      const ezafeMark = !pick.ezafe ? '' : bare.endsWith('ه') && pick.base.endsWith('a') ? HAMZA_ABOVE : KASRA
      const marked = markUp(bare, pick.base) + ezafeMark
      const seen = new Set<string>([pick.pron])
      const options = all
        .filter((o) => !seen.has(o.pron) && seen.add(o.pron))
        .sort((a, b) => a.cost - b.cost)
        .slice(0, 10)
        .map((o) => ({ pron: o.pron, gloss: o.gloss, ezafe: o.ezafe, base: o.base }))
      const uncertain = !isPinned && (pick.source === 'guess' || (metre !== null && !fit && (!close || atFault.has(n))))
      return { text: t.text, kind: 'word', pron: pick.pron, base: pick.base, marked, ezafe: pick.ezafe, uncertain, gloss: pick.gloss, options }
    })
    return { text, words, fits: !!fit, syllables: fit?.syllables ?? [] }
  }

  /** Where the word at token `i` stands: the word after it, and what that word is. */
  private context(tokens: Token[], i: number): Context {
    const next = nextKey(tokens, i)
    return { next, kind: this.kindOf(next) }
  }

  /** What a following word is, as far as an ezafe before it goes: object and verb are not joined by one. */
  private kindOf(key: string): NextKind {
    if (key === NO_WORD) return 'end'
    const all = this.analyse(key)
    return all.some((r) => r.verb) ? 'verb' : all.length > 0 && all.every((r) => r.noEzafe) ? 'small' : 'word'
  }

  /** Every word of a line with its possible readings. */
  private candidates(
    text: string,
    pins: Record<number, string> = {},
    byLetters = false
  ): { tokens: Token[]; wordIdx: number[]; marksTrusted: boolean; opts: Option[][]; cands: Candidate[][] } {
    const tokens = tokenize(text)
    const wordIdx = tokens.map((t, i) => (t.kind === 'word' ? i : -1)).filter((i) => i >= 0)
    const marksTrusted = tokens.some((t) => t.kind === 'word' && /ِ[ً-ْ]*$/.test(t.text))
    const opts = wordIdx.map((ti, n) => {
      const context = this.context(tokens, ti)
      let every = this.options(tokens[ti].text, n === wordIdx.length - 1, marksTrusted, context, byLetters)
      // a می standing alone is wine, unless a verb that can take the prefix follows (می رود = mē rawad)
      if (lexKey(tokens[ti].text) === 'می' && (context.kind !== 'verb' || /^[نبم]/.test(context.next))) {
        const wine = every.filter((o) => !o.pron.startsWith('mē'))
        if (wine.length) every = wine
      }
      // an article that leans on the word before it cannot open a line
      const opening = n === 0 ? every.filter((o) => !o.joins) : every
      const all = opening.length ? opening : every
      const pin = pins[n]
      if (pin === undefined) return all
      const kept = all.filter((o) => o.pron === pin)
      return kept.length ? kept : [{ pron: pin, cost: 0, source: 'user' as const, gloss: '', noEzafe: false, verb: false, ezafe: false, base: pin }]
    })
    return { tokens, wordIdx, marksTrusted, opts, cands: opts.map((o) => o.map(({ pron, cost }) => ({ pron, cost }))) }
  }

  /**
   * What a line says about ezafe, word by word, when it fits its metre: used to gather the counts
   * of the ezafe table. Words that cannot take one, and the last word, are left out.
   */
  ezafeEvidence(text: string, metre: Metre): EzafeEvidence[] {
    const { tokens, wordIdx, opts, cands } = this.candidates(text)
    const fit = cands.every((c) => c.length) ? scan(cands, metre) : null
    if (!fit) return []
    const out: EzafeEvidence[] = []
    for (let n = 0; n < wordIdx.length - 1; n++) {
      const all = opts[n]
      if (!all.some((o) => o.ezafe)) continue
      const pick = all[fit.choice[n]]
      // the same word read the other way; where the ezafe is written, its plain readings
      let flipped: Candidate[] = all.filter((o) => o.ezafe !== pick.ezafe).map(({ pron, cost }) => ({ pron, cost }))
      if (!flipped.length) flipped = [...new Set(all.map((o) => o.base))].map((pron) => ({ pron }))
      const sure = !scan(cands.map((c, i) => (i === n ? flipped : c)), metre)
      out.push({ word: lexKey(tokens[wordIdx[n]].text), ...this.context(tokens, wordIdx[n]), ezafe: pick.ezafe, sure })
    }
    return out
  }

  /**
   * The metre that most lines fit, among the given ones (most used first). Between metres that
   * fit as many lines, the one that needs fewer licences and rare readings wins.
   */
  detectMetre(lines: string[], metres: Metre[]): { metre: Metre; fitted: number } | null {
    const all = lines.map((text) => this.candidates(text).cands).filter((c) => c.length > 0 && c.every((w) => w.length))
    let best: { metre: Metre; fitted: number; cost: number } | null = null
    for (const metre of metres) {
      let fitted = 0
      let cost = 0
      for (const cands of all) {
        const r = scan(cands, metre)
        if (!r) continue
        fitted++
        cost += r.cost
      }
      if (fitted > 0 && (!best || fitted > best.fitted || (fitted === best.fitted && cost < best.cost - 0.5))) best = { metre, fitted, cost }
    }
    return best && best.fitted >= Math.max(1, Math.ceil(all.length / 2)) ? best : null
  }
}

/** Key of the word after token `i`, as the ezafe table wants it. */
function nextKey(tokens: Token[], i: number): string {
  const t = tokens[i + 1]
  return t?.kind === 'word' ? lexKey(t.text) : NO_WORD
}

/** The metres worth trying on an unknown poem: Ganjoor's catalogue, most used first. */
export function commonMetres(catalogue: { id: number; rhythm: string; verseCount: number }[], count = 30): Metre[] {
  return [...catalogue]
    .sort((a, b) => b.verseCount - a.verseCount)
    .slice(0, count)
    .map((r) => parseMetre(r.rhythm, r.id))
    .filter((m): m is Metre => m !== null)
}
