/**
 * The most frequent word forms in the library that the dictionary cannot read (neither directly
 * nor as stem + ending). These are the words most worth adding to data/lexicon_core.tsv.
 *
 *   npx tsx scripts/unknown.ts [how many] [skip]
 */
import { lexKey, tokenize } from '../src/core/normalize'
import { Engine } from '../src/main/engine'

const [count = '150', skip = '0'] = process.argv.slice(2)
const engine = new Engine('data')
const freq = new Map<string, number>()
let words = 0
for (const poem of engine.library.poems) {
  for (const verse of poem.verses) {
    for (const tok of tokenize(verse.text)) {
      if (tok.kind !== 'word') continue
      words++
      // an ezafe mark or هٔ at the end is not part of the word
      const key = lexKey(tok.text.replace(/[ً-ٔ]+$/, ''))
      freq.set(key, (freq.get(key) ?? 0) + 1)
    }
  }
}
const unknown = [...freq.entries()].filter(([key]) => engine.vocalizer.analyse(key).length === 0).sort((a, b) => b[1] - a[1])
const missing = unknown.reduce((n, [, c]) => n + c, 0)
console.log(`${words} words, ${freq.size} different forms; unknown: ${unknown.length} forms, ${missing} words (${((100 * missing) / words).toFixed(1)}%)`)
console.log(unknown.slice(Number(skip), Number(skip) + Number(count)).map(([k, n]) => `${k}×${n}`).join('  '))
