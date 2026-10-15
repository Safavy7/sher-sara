/**
 * Build data/lexicon_dari.tsv from the Wiktionary Persian extract (kaikki.org, CC BY-SA 4.0).
 * Each sense that has a formal Dari reading becomes a row: word, pronunciation, kind, meaning.
 * Verbs also give their two stems, so that every verb form can be read.
 *
 *   npx tsx scripts/build-lexicon.ts
 */
import { createReadStream, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { lexKey, normalizeLine } from '../src/core/normalize'
import { invalidSounds } from '../src/core/sounds'
import { allows } from '../src/core/spell'

const SOURCE = 'data/sources/wiktionary-fa.jsonl'
const OUT = 'data/lexicon_dari.tsv'

const IPA: [RegExp, string][] = [
  [/ʃ/g, 'š'], [/ʒ/g, 'ž'], [/[χx]/g, 'x'], [/[ʁɣ]/g, 'ɣ'], [/[ɢq]/g, 'q'],
  [/[ɾɹr]/g, 'r'], [/[ɦh]/g, 'h'], [/[ŋɱɴɲ]/g, 'n'], [/ɡ/g, 'g'], [/v/g, 'w'],
  [/[ɑɒ]ː?/g, 'ā'], [/iː/g, 'ī'], [/uː/g, 'ū'], [/eː/g, 'ē'], [/oː/g, 'ō'],
  // without a length mark, [i e] are the short i and [u o] the short u (lowered before h, shortened before y)
  [/[æəa]/g, 'a'], [/[ɪie]/g, 'i'], [/[ʊuo]/g, 'u'],
  [/j/g, 'y'], [/C/g, 'č'], [/J/g, 'j']
]

/** Narrow Dari IPA from Wiktionary → the app's sound symbols. */
export function fromDariIpa(ipa: string, word: string): string {
  let s = ipa
    .normalize('NFD')
    // only a tie bar makes an affricate; plain t + ʃ are two sounds (زیست‌شناسی)
    .replace(/t͡ʃ/g, 'C')
    .replace(/d͡ʒ/g, 'J')
    .replace(/[̀-ͯ]/g, '') // stress, dental, lowering, …
    .replace(/[[\]/().ˈˌʰʱ‿~\s]/g, '')
    .replace(/tC/g, 'CC')
    .replace(/dJ/g, 'JJ')
    .replace(/([^aeiouɑɒæəɪʊː])ː/g, '$1$1')
  for (const [re, to] of IPA) s = s.replace(re, to)
  // words written with ا or آ open on the vowel itself; the glottal stop is not a sound of the word
  if (/^[اآ]/.test(word)) s = s.replace(/^ʔ/, '')
  // Wiktionary's Dari drops a final h after a long vowel (راه, صباح); recitation keeps it
  if (/[āīūēō]$/.test(s) && /(ح|[اویآ]ه)$/.test(word)) s += 'h'
  return s.normalize('NFC')
}

/** Wiktionary's classical romanization (rēz, xwāh) → the app's sound symbols. */
function fromRoman(roman: string): string {
  return roman
    .trim()
    .normalize('NFC')
    .toLowerCase()
    .replace(/xw(?=[āa])/g, 'x')
    .replace(/â/g, 'ā')
    .replace(/[ġğ]/g, 'ɣ')
    .replace(/['’ʿʾ]/g, 'ʔ')
    .replace(/v/g, 'w')
    .replace(/-/g, '')
}

interface Row {
  key: string
  pron: string
  kinds: Set<string>
  gloss: string
}

interface Form {
  form: string
  roman?: string
  source?: string
  tags?: string[]
}

async function main(): Promise<void> {
  const rows = new Map<string, Row>()
  const stats = { entries: 0, withDari: 0, fromRoman: 0, rows: 0, pastStems: 0, presentStems: 0, notAllowed: 0 }
  const add = (key: string, pron: string, kind: string, gloss: string): void => {
    const id = `${key}\t${pron}`
    const old = rows.get(id)
    if (old) old.kinds.add(kind)
    else rows.set(id, { key, pron, kinds: new Set([kind]), gloss })
  }
  const rl = createInterface({ input: createReadStream(SOURCE, 'utf8') })
  for await (const line of rl) {
    if (!line.trim()) continue
    const e = JSON.parse(line)
    stats.entries++
    const word = normalizeLine(e.word ?? '')
    if (!word || !/^[؀-ۿ‌]+$/.test(word) || /\d/.test(word)) continue
    const ipas: string[] = (e.sounds ?? [])
      .filter((s: { ipa?: string; tags?: string[] }) => s.ipa && s.tags?.includes('Dari') && s.tags.includes('formal'))
      .map((s: { ipa: string }) => s.ipa)
    const key = lexKey(word)
    const gloss = String(e.senses?.[0]?.glosses?.[0] ?? '').replace(/\s+/g, ' ').slice(0, 60)
    if (!ipas.length) {
      // no Dari reading: the classical romanization (šēr, rōz) uses the same sounds
      const roman = ((e.forms ?? []) as Form[]).find((f) => f.tags?.includes('romanization'))?.form
      const pron = roman && !/[âeo\s]/.test(roman) ? fromRoman(roman) : ''
      if (pron && !invalidSounds(pron).length && allows(word, pron)) {
        add(key, pron, e.pos, gloss)
        stats.fromRoman++
      }
      continue
    }
    stats.withDari++
    for (const ipa of new Set(ipas)) {
      // ن before ب is heard as m and Wiktionary writes it so; keep the n of the word (see spell.ts)
      const pron = /نب/.test(word) ? fromDariIpa(ipa, word).replace(/mb/g, 'nb') : fromDariIpa(ipa, word)
      if (invalidSounds(pron).length || !allows(word, pron)) {
        stats.notAllowed++
        continue
      }
      add(key, pron, e.pos, gloss)
      // کردن kardan → کرد kard
      if (e.pos === 'verb' && key.endsWith('ن') && pron.endsWith('an')) {
        add(key.slice(0, -1), pron.slice(0, -2), 'vpast', gloss)
        stats.pastStems++
      }
      // نالیدن nālīdan → نال nāl: regular verbs give their present stem too
      if (e.pos === 'verb' && key.endsWith('یدن') && pron.endsWith('īdan') && key.length > 4) {
        add(key.slice(0, -3), pron.slice(0, -4), 'vpres', gloss)
        stats.presentStems++
      }
    }
    if (e.pos !== 'verb') continue
    for (const f of (e.forms ?? []) as Form[]) {
      if (!f.roman || f.source || !f.tags?.includes('present') || !f.tags.includes('stem')) continue
      const form = normalizeLine(f.form)
      const pron = fromRoman(f.roman.split('/')[0])
      if (invalidSounds(pron).length || !allows(form, pron)) continue
      add(lexKey(form), pron, 'vpres', gloss)
      stats.presentStems++
    }
  }
  stats.rows = rows.size
  const body = [...rows.values()].map((r) => [r.key, r.pron, [...r.kinds].join(','), r.gloss].join('\t'))
  const head = '# word\tpronunciation\tkind\tmeaning — from Wiktionary (CC BY-SA 4.0), formal Dari readings\n'
  writeFileSync(OUT, head + body.join('\n') + '\n', 'utf8')
  console.log(stats, 'words:', new Set([...rows.values()].map((r) => r.key)).size)
}

main()
