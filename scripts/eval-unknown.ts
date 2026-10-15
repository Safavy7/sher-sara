/**
 * How well does the engine read a poem it has never seen? Each sampled library poem is read twice:
 * as if pasted from elsewhere (no vowel marks, metre not given), and with everything the library
 * knows. The second reading is the reference the first is compared with.
 *
 *   npx tsx scripts/eval-unknown.ts [poems per work] [lines per poem] [mode] [table]
 *
 * mode: detect (default) finds the metre; none reads without any metre, as for free verse.
 * table: "off" reads without the ezafe table, to see what the table adds.
 *
 * Only every tenth poem is sampled: the ones build-ezafe.ts leaves out when run with "holdout".
 * Ezafe is judged by the marks the editors wrote: how many of those the bare reading finds, and
 * how many of the ezafes it reads in such lines the editors had marked. The second number is a
 * floor, not the share that is right: the editors leave the plainest ezafes unmarked.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { parseMetre } from '../src/core/aruz'
import type { LibPoem } from '../src/core/ganjoor'
import { stripHarakat } from '../src/core/normalize'
import { Engine } from '../src/main/engine'

const [perWork = '60', perPoem = '16', mode = 'detect', table = 'on'] = process.argv.slice(2)
const engine = new Engine('data', table !== 'off')
// the reference always has the table: it is the best reading there is
const best = table === 'off' ? new Engine('data') : engine
const pct = (a: number, b: number): string => (b ? `${((100 * a) / b).toFixed(1)}%` : '–')
const EZAFE_MARK = /ِ[ً-ْ]*(?=\s|$)/
/** an ezafe written on the word: a kasra, or the small hamza on a final ه */
const WRITTEN = /[ِٔ][ً-ْ]*$/

const zero = { poems: 0, right: 0, wrong: 0, none: 0, lines: 0, fit: 0, words: 0, same: 0, ezRef: 0, ezHit: 0, ezGot: 0 }
type Tally = typeof zero
const total: Tally = { ...zero }
const show = (name: string, t: Tally): string =>
  `${name.padEnd(13)} poems ${t.poems}: metre right ${pct(t.right, t.poems)}, wrong ${t.wrong}, none ${t.none} | lines in metre ${pct(t.fit, t.lines)} | words as reference ${pct(t.same, t.words)} | editors' ezafe marks (${t.ezRef}): found ${pct(t.ezHit, t.ezRef)}; of the ezafes read in those lines, marked by them ${pct(t.ezHit, t.ezGot)}`
const started = Date.now()

for (const file of readdirSync('data/library').filter((f) => f.endsWith('.json'))) {
  const held = (JSON.parse(readFileSync(`data/library/${file}`, 'utf8')) as LibPoem[]).filter((p, i) => i % 10 === 5 && p.rhythm && parseMetre(p.rhythm))
  const step = Math.max(1, Math.floor(held.length / Number(perWork)))
  const t: Tally = { ...zero }
  const mistakes: string[] = []
  for (let i = 0; i < held.length; i += step) {
    const poem = held[i]
    const truth = parseMetre(poem.rhythm ?? '')!
    const verses = poem.verses.filter((v) => v.pos === 0 || v.pos === 1).slice(0, Number(perPoem))
    if (verses.length < 2) continue
    const bare = verses.map((v) => stripHarakat(v.text))
    const metre = mode === 'none' ? null : engine.detect(bare)
    t.poems++
    if (!metre) t.none++
    else if (metre.patterns[0] === truth.patterns[0]) t.right++
    else {
      t.wrong++
      if (mistakes.length < 4) mistakes.push(`${truth.feet.join(' ')}  read as  ${metre.feet.join(' ')}`)
    }
    verses.forEach((v, n) => {
      const ref = best.vocalizer.line(v.text, truth)
      const got = engine.vocalizer.line(bare[n], metre)
      t.lines++
      if (got.fits) t.fit++
      if (!ref.fits) return
      const marked = EZAFE_MARK.test(v.text)
      const a = ref.words.filter((w) => w.kind === 'word')
      const b = got.words.filter((w) => w.kind === 'word')
      a.forEach((w, k) => {
        t.words++
        if (b[k]?.pron === w.pron) t.same++
        if (!marked) return
        const written = WRITTEN.test(w.text)
        if (written) t.ezRef++
        if (b[k]?.ezafe) t.ezGot++
        if (written && b[k]?.ezafe) t.ezHit++
      })
    })
  }
  for (const k of Object.keys(t) as (keyof Tally)[]) total[k] += t[k]
  console.log(show(file.replace('.json', ''), t))
  for (const m of mistakes) console.log('    ' + m)
}
console.log(show('ALL', total) + `  (${((Date.now() - started) / 1000).toFixed(0)}s)`)
