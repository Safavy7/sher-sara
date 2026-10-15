/**
 * Learn from the library how likely an ezafe is after each word. Only lines that fit their metre
 * are used, and in them only the words where the metre decides: the line does not scan with the
 * word read the other way. (Written marks are not used as evidence: the editors mark an ezafe
 * mostly where a reader might miss it, so counting marks would count the unusual cases only.)
 *
 * From those words it fits how far each word leans towards an ezafe and how far each following
 * word invites one, so that a word seen only before a few kinds of words is still judged fairly.
 *
 *   npx tsx scripts/build-ezafe.ts [holdout]
 *
 * Writes data/ezafe.tsv. With "holdout", every tenth poem is left out, so that eval-unknown.ts
 * tests on poems the table has not seen; run it again without, for the table the app should use.
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { parseMetre } from '../src/core/aruz'
import type { LibPoem } from '../src/core/ganjoor'
import { Engine } from '../src/main/engine'

const holdout = process.argv[2] === 'holdout'
// the evidence must come from the metre alone, not from an earlier table
const engine = new Engine('data', false)

/** One word before one other word: how often with an ezafe, how often in all. */
interface Seen {
  word: string
  next: string
  kind: string
  ezafe: number
  total: number
}
const seen = new Map<string, Seen>()
let lines = 0
let unsure = 0
const started = Date.now()
for (const file of readdirSync('data/library').filter((f) => f.endsWith('.json'))) {
  const poems = JSON.parse(readFileSync(`data/library/${file}`, 'utf8')) as LibPoem[]
  poems.forEach((poem, index) => {
    const metre = poem.rhythm ? parseMetre(poem.rhythm) : null
    if (!metre || (holdout && index % 10 === 5)) return
    for (const verse of poem.verses) {
      if (verse.pos !== 0 && verse.pos !== 1) continue
      const evidence = engine.vocalizer.ezafeEvidence(verse.text, metre)
      if (evidence.length) lines++
      for (const e of evidence) {
        if (!e.sure) {
          unsure++
          continue
        }
        const id = `${e.word} ${e.next}`
        const s = seen.get(id) ?? seen.set(id, { word: e.word, next: e.next, kind: e.kind, ezafe: 0, total: 0 }).get(id)!
        s.total++
        if (e.ezafe) s.ezafe++
      }
    }
  })
  console.log(`${file}: ${lines} lines so far, ${((Date.now() - started) / 1000).toFixed(0)}s`)
}

// Fit: log-odds of an ezafe = base + leaning of the word + of the next word + of their endings
// + of what the next word is (a verb form, a small word, another word).
// Each group is improved in turn (one Newton step) while the others are held; `hold` pulls the
// leaning of a rarely seen key towards zero, so that it falls back on its ending.
const rows = [...seen.values()]
const groups: { name: string; key: (s: Seen) => string; hold: number; lean: Map<string, number> }[] = [
  { name: 'k', key: (s) => s.kind, hold: 0, lean: new Map() },
  { name: 'e', key: (s) => s.word.slice(-2), hold: 1, lean: new Map() },
  { name: 'f', key: (s) => s.next.slice(-2), hold: 1, lean: new Map() },
  { name: 'w', key: (s) => s.word, hold: 1.5, lean: new Map() },
  { name: 'n', key: (s) => s.next, hold: 1.5, lean: new Map() }
]
const counted = rows.reduce((n, s) => n + s.total, 0)
const withEzafe = rows.reduce((n, s) => n + s.ezafe, 0)
let base = Math.log(withEzafe / (counted - withEzafe))
const leanOf = (s: Seen): number => groups.reduce((sum, g) => sum + (g.lean.get(g.key(s)) ?? 0), base)
const chance = (s: Seen): number => 1 / (1 + Math.exp(-leanOf(s)))

for (let round = 0; round < 12; round++) {
  for (const g of groups) {
    const pull = new Map<string, [gradient: number, curve: number]>()
    for (const s of rows) {
      const p = chance(s)
      const k = g.key(s)
      const at = pull.get(k) ?? pull.set(k, [0, 0]).get(k)!
      at[0] += s.ezafe - s.total * p
      at[1] += s.total * p * (1 - p)
    }
    for (const [k, [gradient, curve]] of pull) {
      const old = g.lean.get(k) ?? 0
      // a step is kept short: far from the answer the curve is flat and a full step overshoots
      const step = Math.max(-2, Math.min(2, (gradient - g.hold * old) / (curve + g.hold)))
      g.lean.set(k, old + step)
    }
  }
  let gradient = 0
  let curve = 0
  for (const s of rows) {
    const p = chance(s)
    gradient += s.ezafe - s.total * p
    curve += s.total * p * (1 - p)
  }
  base += gradient / curve
}
const loss = rows.reduce((sum, s) => {
  const p = chance(s)
  return sum - s.ezafe * Math.log(p) - (s.total - s.ezafe) * Math.log(1 - p)
}, 0)

const out = [
  '# How likely is an ezafe after a word: learned from the library by scripts/build-ezafe.ts.',
  '# b = base; w = the word; n = the word after it; e, f = their last two letters; k = what the next word is: leanings, added up (log-odds).',
  '# p = a pair seen often: times with ezafe, times without.',
  `b\t\t${base.toFixed(3)}`
]
for (const g of groups) {
  for (const [k, v] of [...g.lean.entries()].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))) {
    if (Math.abs(v) >= 0.05) out.push(`${g.name}\t${k}\t${v.toFixed(2)}`)
  }
}
// a pair seen only a few times says little beyond its two words
const pairs = new Map<string, [number, number]>()
for (const s of rows) {
  const id = `${s.word} ${s.next}`
  const c = pairs.get(id) ?? pairs.set(id, [0, 0]).get(id)!
  c[0] += s.ezafe
  c[1] += s.total - s.ezafe
}
for (const [id, [ez, no]] of [...pairs.entries()].sort((a, b) => b[1][0] + b[1][1] - (a[1][0] + a[1][1]))) if (ez + no >= 3) out.push(`p\t${id}\t${ez}\t${no}`)
writeFileSync('data/ezafe.tsv', out.join('\n') + '\n', 'utf8')
console.log(
  `${lines} lines${holdout ? ' (every tenth poem left out)' : ''}: ${counted} words where the metre decides, ${((100 * withEzafe) / counted).toFixed(1)}% with ezafe; ${unsure} left out because the line scans both ways.`
)
console.log(`fit: ${(loss / counted).toFixed(4)} per word (${(-(withEzafe * Math.log(withEzafe / counted) + (counted - withEzafe) * Math.log(1 - withEzafe / counted)) / counted).toFixed(4)} knowing only the overall share). ${out.length - 3} rows written.`)
