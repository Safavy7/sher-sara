/**
 * Check the hand-written dictionary: every reading must use valid sounds and must be a reading
 * that the word's spelling allows. A typing slip in data/lexicon_core.tsv shows up here.
 *
 *   npx tsx scripts/check-core.ts
 */
import { readFileSync } from 'node:fs'
import { invalidSounds } from '../src/core/sounds'
import { allows } from '../src/core/spell'

const bad: string[] = []
let rows = 0
for (const line of readFileSync('data/lexicon_core.tsv', 'utf8').split(/\r?\n/)) {
  if (!line || line.startsWith('#')) continue
  const [word, pron] = line.split('\t')
  rows++
  if (invalidSounds(pron).length) bad.push(`${word} ${pron}: not sounds: ${invalidSounds(pron).join(' ')}`)
  else if (!allows(word, pron)) bad.push(`${word} ${pron}: the spelling does not allow this reading`)
}
console.log(`${rows} rows, ${bad.length} to look at`)
console.log(bad.join('\n'))
