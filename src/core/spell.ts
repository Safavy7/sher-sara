/**
 * Letters ↔ sounds. Persian script leaves most vowels out, so one spelling allows many readings.
 * `readings` lists the readings a spelling allows; given a `target` pronunciation it instead
 * checks that the spelling allows it, and returns the spelling with its vowel marks filled in.
 * Vowel marks already present in the word (as in Ganjoor's text) restrict the readings.
 */
import { DAMMA, FATHA, KASRA, SHADDA, SUKUN, ZWNJ } from './normalize'
import { isVowel } from './sounds'

const FATHATAN = 'ً'
const DAMMATAN = 'ٌ'
const KASRATAN = 'ٍ'
const MARK = /[ً-ٰٕ]/

const CONSONANT: Record<string, string> = {
  ب: 'b', پ: 'p', ت: 't', ط: 't', ث: 's', س: 's', ص: 's', ج: 'j', چ: 'č', ح: 'h', خ: 'x', د: 'd',
  ذ: 'z', ز: 'z', ض: 'z', ظ: 'z', ر: 'r', ژ: 'ž', ش: 'š', غ: 'ɣ', ف: 'f', ق: 'q', ک: 'k', گ: 'g',
  ل: 'l', م: 'm', ن: 'n'
}

interface Unit {
  ch: string
  marks: string
  /** a half-space follows: the end of a part of the word */
  partEnd: boolean
}

/** A way to read one letter. `carries` means a short vowel may follow it. */
interface Option {
  s: string
  carries: boolean
  cost: number
}

function toUnits(word: string): Unit[] {
  const out: Unit[] = []
  for (const ch of word) {
    if (ch === ZWNJ) {
      if (out.length) out[out.length - 1].partEnd = true
    } else if (MARK.test(ch)) {
      if (out.length) out[out.length - 1].marks += ch
    } else out.push({ ch, marks: '', partEnd: false })
  }
  return out
}

function options(u: Unit[], i: number): Option[] {
  const { ch } = u[i]
  const first = i === 0
  const last = i === u.length - 1
  const opt = (s: string, carries: boolean, cost = 0): Option => ({ s, carries, cost })
  if (CONSONANT[ch]) {
    return [opt(CONSONANT[ch], true)]
  }
  switch (ch) {
    case 'ه':
      return last || u[i].partEnd ? [opt('h', true, 0.2), opt('', false)] : [opt('h', true)]
    case 'ع':
      return [opt('ʔ', true), opt('', true, 1)]
    case 'ء':
      return [opt('ʔ', true), opt('', false, 0.5)]
    case 'ئ':
      return [opt('ʔ', true), opt('y', true)]
    case 'أ':
    case 'إ':
      return [opt('ʔ', true), opt('', true)]
    case 'ؤ':
      return [opt('ʔ', true), opt('w', true)]
    case 'آ':
      return first ? [opt('ā', false)] : [opt('ā', false), opt('ʔā', false)]
    case 'ا':
      if (first) return [opt('', true)] // carries the opening vowel: اَ اِ اُ, or nothing before ی / و
      // after a half-space it opens the ending and carries its vowel, a glottal stop, or the glide
      // that joins it to a word ending in a vowel: نافه‌ای = nāfa-yē, طرفه‌اش = turfa-ʔaš
      if (u[i - 1].partEnd) return [opt('', true), opt('ʔ', true), opt('y', false, 0.2), opt('ā', false, 0.5)]
      if (/[ً-ٍ]/.test(u[i - 1].marks)) return [opt('', false)]
      // inside a word, a marked ا opens a second part with a short vowel: بَراَفراخته = bar-afrāxta
      if (/[َ-ِ]/.test(u[i].marks)) return [opt('', true)]
      return [opt('ā', false)]
    case 'و': {
      // a و that carries a or i is the consonant (a damma on it is also written for the vowel itself)
      if (first || u[i].marks.includes(FATHA) || u[i].marks.includes(KASRA)) return [opt('w', true)]
      const out = [opt('ū', false), opt('ō', false, 0.5), opt('w', true, 0.3), opt('u', false, 1.5)]
      if (u[i - 1]?.ch === 'خ') out.push(opt('', false, 0.2)) // خواب = xāb
      return out
    }
    case 'ی': {
      // a ی that carries a short vowel is the consonant: پِیَش = payaš
      if (first || /[َ-ِ]/.test(u[i].marks)) return [opt('y', true)]
      const out = [opt('ī', false), opt('ē', false, 0.5), opt('y', true, 0.3)]
      if (last) out.push(opt('ā', false, 1.5)) // موسی = mūsā
      return out
    }
    case 'ة':
      return [opt('t', true), opt('', false)]
    default:
      return []
  }
}

/** Short vowels that may follow a letter, given its marks. '' = none. */
function vowelsAfter(u: Unit[], i: number): [string, number][] {
  const { marks } = u[i]
  const next = u[i + 1]?.ch
  if (marks.includes(FATHATAN)) return [['an', 0]]
  if (marks.includes(KASRATAN)) return [['in', 0]]
  if (marks.includes(DAMMATAN)) return [['un', 0]]
  if (marks.includes(SUKUN)) return [['', 0]]
  // a mark before a vowel letter may belong to that long vowel: شِیر = šīr
  if (marks.includes(FATHA)) return next === 'ا' ? [['a', 0], ['', 0]] : [['a', 0]]
  // Ganjoor marks the glides the Iranian way: مِی = mey, نُو = now; in Dari these are may, naw
  if (marks.includes(KASRA)) return next === 'ی' ? [['i', 0], ['', 0], ['a', 0]] : [['i', 0]]
  if (marks.includes(DAMMA)) return next === 'و' ? [['u', 0], ['', 0], ['a', 0]] : [['u', 0]]
  // no vowel can end a word unless a letter or a mark writes it
  if (i === u.length - 1) return [['', 0]]
  return [['', 0], ['a', 0], ['i', 0.3], ['u', 0.4]]
}

/** Dari words have no opening cluster and at most three consonants in a row inside. */
function pronounceable(pron: string): boolean {
  let run = 0
  let seenVowel = false
  for (const c of pron) {
    if (isVowel(c)) {
      seenVowel = true
      run = 0
    } else if (++run > (seenVowel ? 3 : 1)) return false
  }
  return seenVowel && run <= 2
}

/** Extra cost of a guessed reading that is hard to say: three consonants together, or a short vowel run into another vowel. */
function awkward(pron: string): number {
  let cost = 0
  let run = 0
  for (let i = 0; i < pron.length; i++) {
    if (!isVowel(pron[i])) {
      if (++run === 3) cost += 1.5
    } else {
      if (i > 0 && 'aiu'.includes(pron[i - 1])) cost += 1.5
      run = 0
    }
  }
  return cost
}

/** One letter of a word and what it stands for in a reading: its own sound, and the short vowel after it. */
export interface LetterPart {
  ch: string
  sound: string
  vowel: string
}

export interface Reading {
  pron: string
  /** how unusual the letter choices are */
  cost: number
  /** the spelling with vowel marks filled in */
  marked: string
  /** letter by letter, when a given reading was checked against the spelling */
  parts?: LetterPart[]
}

const MARK_FOR: Record<string, string> = { a: FATHA, i: KASRA, u: DAMMA }

/**
 * Readings that the spelling allows. With `target`, only that reading (if the spelling allows it).
 * Without it, every pronounceable reading, cheapest first, capped at `limit`.
 */
export function readings(word: string, target?: string, limit = 400): Reading[] {
  const u = toUnits(word)
  const out: Reading[] = []
  let budget = 150000
  const go = (i: number, pron: string, cost: number, marked: string, trail: LetterPart[] = []): void => {
    if (budget-- <= 0) return
    if (target !== undefined) {
      if (!target.startsWith(pron)) return
    } else {
      // stop early on a start that can never be said: an opening cluster, or four consonants in a row
      let run = 0
      while (run < pron.length && !isVowel(pron[pron.length - 1 - run])) run++
      if (run > (run === pron.length ? 1 : 3)) return
    }
    if (i === u.length) {
      if (target !== undefined ? pron === target : pronounceable(pron)) out.push({ pron, cost: target !== undefined ? cost : cost + awkward(pron), marked, ...(target !== undefined && { parts: trail }) })
      return
    }
    for (const o of options(u, i)) {
      const doubled = u[i].marks.includes(SHADDA) && o.s.length === 1 && !isVowel(o.s)
      // doubling is seldom written; accept it when the target has it
      const forms = doubled ? [o.s + o.s] : target !== undefined && o.s.length === 1 && !isVowel(o.s) ? [o.s, o.s + o.s] : [o.s]
      for (const s of forms) {
        const base = marked + u[i].ch + (s.length === 2 && s[0] === s[1] && !isVowel(s[0]) ? SHADDA : '') + (u[i].partEnd ? ZWNJ : '')
        // a silent ه stands for the vowel before it: after a bare consonant that vowel is a (کرشمه = kirišma)
        const silentH = u[i].ch === 'ه' && s === '' && pron !== '' && !isVowel(pron[pron.length - 1])
        const ch = u[i].ch
        if (silentH) go(i + 1, pron + 'a', cost + o.cost, base, [...trail, { ch, sound: 'a', vowel: '' }])
        else if (!o.carries) go(i + 1, pron + s, cost + o.cost, base, [...trail, { ch, sound: s, vowel: '' }])
        else {
          for (const [v, vc] of vowelsAfter(u, i)) {
            const mark = MARK_FOR[v[0]] ?? ''
            go(i + 1, pron + s + v, cost + o.cost + vc, u[i].partEnd ? base.slice(0, -1) + mark + ZWNJ : base + mark, [...trail, { ch, sound: s, vowel: v }])
          }
        }
      }
    }
  }
  go(0, '', 0, '')
  out.sort((a, b) => a.cost - b.cost)
  const seen = new Set<string>()
  return out.filter((r) => !seen.has(r.pron) && seen.add(r.pron)).slice(0, limit)
}

/** Letter by letter, how the spelling gives this pronunciation; null if it cannot. */
export const letterParts = (word: string, pron: string): LetterPart[] | null => readings(word, pron)[0]?.parts ?? null

/** For each letter of a bare word: the sounds it can stand for, and the short vowels that can follow each. */
export function letterChoices(word: string): { ch: string; sounds: { s: string; vowels: string[] }[] }[] {
  const u = toUnits(word)
  return u.map((unit, i) => {
    const sounds: { s: string; vowels: string[] }[] = []
    for (const o of options(u, i)) {
      // a silent ه stands for the a before it
      const s = unit.ch === 'ه' && o.s === '' ? 'a' : o.s
      if (!sounds.some((x) => x.s === s)) sounds.push({ s, vowels: o.carries ? vowelsAfter(u, i).map(([v]) => v) : [''] })
    }
    return { ch: unit.ch, sounds }
  })
}

/** Does the spelling (with any marks it carries) allow this pronunciation? */
export const allows = (word: string, pron: string): boolean => readings(word, pron).length > 0

/** The spelling with vowel marks for this pronunciation, or the word unchanged if it does not align. */
export const markUp = (word: string, pron: string): string => readings(word, pron)[0]?.marked ?? word
