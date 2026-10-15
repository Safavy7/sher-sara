/**
 * How well does the engine read the library? For every hemistich whose metre Ganjoor states,
 * vocalize it and check that the result fits that metre.
 *
 *   npx tsx scripts/eval.ts [file name in data/library] [number of failing lines to show] [only the first N poems]
 */
import { readFileSync } from 'node:fs'
import { parseMetre } from '../src/core/aruz'
import type { LibPoem } from '../src/core/ganjoor'
import { toLatin } from '../src/core/sounds'
import { Engine } from '../src/main/engine'

const [name = 'hafez-ghazal', show = '12', firstPoems = '0'] = process.argv.slice(2)
const engine = new Engine('data')
// a third argument limits the run to the first poems of the file, for a quick look
const poems: LibPoem[] = (JSON.parse(readFileSync(`data/library/${name}.json`, 'utf8')) as LibPoem[]).slice(0, Number(firstPoems) || undefined)

let lines = 0
let fitted = 0
let words = 0
let guessed = 0
const unknown = new Map<string, number>()
const failures: string[] = []
const started = Date.now()

for (const poem of poems) {
  const metre = poem.rhythm ? parseMetre(poem.rhythm) : null
  if (!metre) continue
  for (const verse of poem.verses) {
    if (verse.pos !== 0 && verse.pos !== 1) continue
    const r = engine.vocalizer.line(verse.text, metre)
    lines++
    if (r.fits) fitted++
    for (const w of r.words) {
      if (w.kind !== 'word') continue
      words++
      const known = engine.vocalizer.options(w.text, false, false).some((o) => o.source !== 'guess')
      if (!known) {
        guessed++
        unknown.set(w.text, (unknown.get(w.text) ?? 0) + 1)
      }
    }
    if (!r.fits && failures.length < Number(show) && lines % 7 === 0) {
      failures.push(`${verse.text}\n      ${r.words.filter((w) => w.kind === 'word').map((w) => toLatin(w.pron)).join(' ')}`)
    }
  }
}

const pct = (a: number, b: number): string => `${((100 * a) / b).toFixed(1)}%`
console.log(`${name}: ${poems.length} poems, ${lines} hemistichs, ${((Date.now() - started) / 1000).toFixed(1)}s`)
console.log(`fit their metre: ${fitted} (${pct(fitted, lines)})`)
console.log(`words: ${words}, not in the dictionary: ${guessed} (${pct(guessed, words)}), distinct: ${unknown.size}`)
console.log('most frequent unknown words:', [...unknown.entries()].sort((a, b) => b[1] - a[1]).slice(0, 60).map(([w, n]) => `${w}×${n}`).join('  '))
console.log('\nsample lines that do not fit:')
for (const f of failures) console.log('  ' + f)
