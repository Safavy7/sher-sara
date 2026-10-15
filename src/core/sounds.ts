/**
 * Dari sound inventory.
 *
 * Every sound is exactly one character, so a pronunciation is a plain string ("xudāwand")
 * that can be indexed safely. The friendlier spellings (kh, sh, …) are for display only.
 * The two-vowel glides are written as vowel + consonant: "aw" (نو = naw), "ay" (می = may).
 */

export type SoundKind = 'short' | 'long' | 'consonant'

export interface Sound {
  /** internal one-character symbol */
  sym: string
  /** reader-friendly Latin spelling */
  latin: string
  /** symbols handed to the voice */
  ipa: string
  kind: SoundKind
  /** how it is usually written */
  letters: string
  /** example word: script, pronunciation, English */
  example: [string, string, string]
}

export const SOUNDS: Sound[] = [
  { sym: 'a', latin: 'a', ipa: 'a', kind: 'short', letters: 'زبر  ـَ', example: ['دَر', 'dar', 'door'] },
  { sym: 'i', latin: 'i', ipa: 'ɪ', kind: 'short', letters: 'زیر  ـِ', example: ['دِل', 'dil', 'heart'] },
  { sym: 'u', latin: 'u', ipa: 'ʊ', kind: 'short', letters: 'پیش  ـُ', example: ['گُل', 'gul', 'flower'] },
  { sym: 'ā', latin: 'ā', ipa: 'ɑː', kind: 'long', letters: 'آ  ا', example: ['باد', 'bād', 'wind'] },
  { sym: 'ī', latin: 'ī', ipa: 'iː', kind: 'long', letters: 'ی (یای معروف)', example: ['شیر', 'šīr', 'milk'] },
  { sym: 'ē', latin: 'ē', ipa: 'eː', kind: 'long', letters: 'ی (یای مجهول)', example: ['شیر', 'šēr', 'lion'] },
  { sym: 'ū', latin: 'ū', ipa: 'uː', kind: 'long', letters: 'و (واو معروف)', example: ['دور', 'dūr', 'far'] },
  { sym: 'ō', latin: 'ō', ipa: 'oː', kind: 'long', letters: 'و (واو مجهول)', example: ['روز', 'rōz', 'day'] },

  { sym: 'b', latin: 'b', ipa: 'b', kind: 'consonant', letters: 'ب', example: ['برگ', 'barg', 'leaf'] },
  { sym: 'p', latin: 'p', ipa: 'p', kind: 'consonant', letters: 'پ', example: ['پدر', 'padar', 'father'] },
  { sym: 't', latin: 't', ipa: 't', kind: 'consonant', letters: 'ت  ط', example: ['تو', 'tu', 'you'] },
  { sym: 's', latin: 's', ipa: 's', kind: 'consonant', letters: 'س  ص  ث', example: ['سر', 'sar', 'head'] },
  { sym: 'j', latin: 'j', ipa: 'dʒ', kind: 'consonant', letters: 'ج', example: ['جان', 'jān', 'soul'] },
  { sym: 'č', latin: 'ch', ipa: 'tʃ', kind: 'consonant', letters: 'چ', example: ['چشم', 'čašm', 'eye'] },
  { sym: 'h', latin: 'h', ipa: 'h', kind: 'consonant', letters: 'ه  ح', example: ['هوا', 'hawā', 'air'] },
  { sym: 'x', latin: 'kh', ipa: 'x', kind: 'consonant', letters: 'خ', example: ['خدا', 'xudā', 'God'] },
  { sym: 'd', latin: 'd', ipa: 'd', kind: 'consonant', letters: 'د', example: ['دوست', 'dōst', 'friend'] },
  { sym: 'z', latin: 'z', ipa: 'z', kind: 'consonant', letters: 'ز  ذ  ض  ظ', example: ['زر', 'zar', 'gold'] },
  { sym: 'r', latin: 'r', ipa: 'ɾ', kind: 'consonant', letters: 'ر', example: ['راه', 'rāh', 'road'] },
  { sym: 'ž', latin: 'zh', ipa: 'ʒ', kind: 'consonant', letters: 'ژ', example: ['مژه', 'miža', 'eyelash'] },
  { sym: 'š', latin: 'sh', ipa: 'ʃ', kind: 'consonant', letters: 'ش', example: ['شب', 'šab', 'night'] },
  { sym: 'ʔ', latin: 'ʼ', ipa: 'ʔ', kind: 'consonant', letters: 'ع  ء', example: ['عشق', 'ʔišq', 'love'] },
  { sym: 'ɣ', latin: 'gh', ipa: 'ɣ', kind: 'consonant', letters: 'غ', example: ['غم', 'ɣam', 'sorrow'] },
  { sym: 'f', latin: 'f', ipa: 'f', kind: 'consonant', letters: 'ف', example: ['فردا', 'fardā', 'tomorrow'] },
  { sym: 'q', latin: 'q', ipa: 'q', kind: 'consonant', letters: 'ق', example: ['قلم', 'qalam', 'pen'] },
  { sym: 'k', latin: 'k', ipa: 'k', kind: 'consonant', letters: 'ک', example: ['کار', 'kār', 'work'] },
  { sym: 'g', latin: 'g', ipa: 'ɡ', kind: 'consonant', letters: 'گ', example: ['گاو', 'gāw', 'cow'] },
  { sym: 'l', latin: 'l', ipa: 'l', kind: 'consonant', letters: 'ل', example: ['لب', 'lab', 'lip'] },
  { sym: 'm', latin: 'm', ipa: 'm', kind: 'consonant', letters: 'م', example: ['ماه', 'māh', 'moon'] },
  { sym: 'n', latin: 'n', ipa: 'n', kind: 'consonant', letters: 'ن', example: ['نان', 'nān', 'bread'] },
  { sym: 'w', latin: 'w', ipa: 'w', kind: 'consonant', letters: 'و', example: ['ورق', 'waraq', 'page'] },
  { sym: 'y', latin: 'y', ipa: 'j', kind: 'consonant', letters: 'ی', example: ['یار', 'yār', 'friend'] }
]

/** Glides, shown in the sound table. They are sequences, not extra symbols. */
export const GLIDES: { latin: string; example: [string, string, string] }[] = [
  { latin: 'aw', example: ['مولانا', 'mawlānā', 'Mawlana'] },
  { latin: 'ay', example: ['می', 'may', 'wine'] }
]

const BY_SYM = new Map(SOUNDS.map((s) => [s.sym, s]))

export const isVowel = (c: string): boolean => BY_SYM.get(c)?.kind === 'short' || BY_SYM.get(c)?.kind === 'long'
export const isLongVowel = (c: string): boolean => BY_SYM.get(c)?.kind === 'long'
export const isConsonant = (c: string): boolean => BY_SYM.get(c)?.kind === 'consonant'

/** Keys that are easy to type, for entering a pronunciation by hand. */
const TYPED: Record<string, string> = {
  A: 'ā', I: 'ī', U: 'ū', E: 'ē', O: 'ō',
  S: 'š', C: 'č', Z: 'ž', G: 'ɣ', X: 'x', "'": 'ʔ', '’': 'ʔ', 'ʼ': 'ʔ', 'ʿ': 'ʔ', 'ʾ': 'ʔ'
}

/** Turn hand-typed text into a pronunciation string. Unknown characters are kept so they can be reported. */
export function fromTyped(text: string): string {
  return [...text.normalize('NFC').trim()].map((c) => TYPED[c] ?? c).join('')
}

/** Characters of `pron` that are not Dari sounds. Empty means the pronunciation is valid. */
export function invalidSounds(pron: string): string[] {
  return [...pron].filter((c) => !BY_SYM.has(c))
}

/** Reader-friendly spelling, e.g. "šēr" → "shēr". */
export function toLatin(pron: string): string {
  return [...pron]
    // s + h are two sounds; the dot keeps them apart from "sh" (same for kh, gh, zh)
    .map((c, i) => (c === 'h' && i > 0 && 'skgz'.includes(pron[i - 1]) ? '·' : '') + (BY_SYM.get(c)?.latin ?? c))
    .join('')
}

/** Symbols for the voice, e.g. "jān" → "dʒɑːn". */
export function toIpa(pron: string): string {
  return [...pron].map((c) => BY_SYM.get(c)?.ipa ?? '').join('')
}
