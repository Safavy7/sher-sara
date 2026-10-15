/**
 * Words to review by hand: frequent word forms in the library that have several readings with
 * the same rhythm, so the metre cannot choose between them and the first one listed wins.
 * Each row shows the form, how often it occurs, and its readings in the order the engine prefers them.
 *
 *   npx tsx scripts/review.ts [how many] [skip]
 */
import { lexKey, stripHarakat, tokenize } from '../src/core/normalize'
import { isLongVowel, isVowel } from '../src/core/sounds'
import { Engine } from '../src/main/engine'

const [count = '80', skip = '0'] = process.argv.slice(2)
const engine = new Engine('data')

/** The rhythm of a reading: its vowels as short/long, and whether it ends in a consonant. */
const shape = (pron: string): string =>
  [...pron].filter(isVowel).map((v) => (isLongVowel(v) ? 'L' : 'S')).join('') + (isVowel(pron.slice(-1)) ? 'v' : 'c') + pron.replace(/[^aiuāīūēō]/g, '').length

const freq = new Map<string, number>()
for (const poem of engine.library.poems) {
  for (const verse of poem.verses) {
    for (const tok of tokenize(verse.text)) {
      // marked words are already decided by the editors' marks
      if (tok.kind !== 'word' || stripHarakat(tok.text) !== tok.text) continue
      const key = lexKey(tok.text)
      freq.set(key, (freq.get(key) ?? 0) + 1)
    }
  }
}

const rows: string[] = []
for (const [key, n] of [...freq.entries()].sort((a, b) => b[1] - a[1])) {
  if (n < 4) break
  const readings = engine.vocalizer.analyse(key).sort((a, b) => a.cost - b.cost)
  if (readings.length < 2) continue
  const best = readings[0]
  // rivals: same rhythm, different sounds, and not much less likely
  const rivals = readings.filter((r) => r.pron !== best.pron && shape(r.pron) === shape(best.pron) && r.cost - best.cost < 0.5)
  if (!rivals.length) continue
  rows.push(`${key}\t${n}\t${[best, ...rivals].map((r) => `${r.pron}${r.source === 'derived' ? '*' : ''}${r.gloss ? ` (${r.gloss.slice(0, 18)})` : ''}`).join(' | ')}`)
}
console.log(`${rows.length} frequent forms with rival readings of the same rhythm (* = stem + ending)`)
console.log(rows.slice(Number(skip), Number(skip) + Number(count)).join('\n'))
