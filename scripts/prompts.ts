/**
 * Build (or show) the list of lines to record, and how well it covers the sounds.
 *
 *   npx tsx scripts/prompts.ts            show the list
 *   npx tsx scripts/prompts.ts rebuild    choose the lines again with the current dictionary
 */
import { Engine } from '../src/main/engine'
import { Studio } from '../src/main/studio'

const studio = new Studio('data', new Engine('data'))
if (process.argv[2] === 'rebuild') studio.rebuildPrompts()
const { prompts, clips, seconds } = studio.state()
const pairsAfter = (n: number): number => new Set(prompts.slice(0, n).flatMap((p) => [...p.pron].slice(1).map((c, k) => p.pron[k] + c))).size
const syllables = (n: number): number => prompts.slice(0, n).reduce((sum, p) => sum + p.syllables, 0)
console.log(`${prompts.length} baits to record; ${Object.keys(clips).length} recorded (${(seconds / 60).toFixed(1)} min)`)
for (const n of [60, 360, 720, prompts.length]) {
  // a recited bait runs at about three syllables a second, pause included
  console.log(`  first ${n}: about ${Math.round(syllables(n) / 3 / 60)} min of speech, ${pairsAfter(n)} different sound pairs`)
}
const poets = new Map<string, number>()
for (const p of prompts) poets.set(p.title.split(' » ')[0], (poets.get(p.title.split(' » ')[0]) ?? 0) + 1)
console.log('  by poet:', [...poets.entries()].map(([k, n]) => `${k} ${n}`).join(', '))
for (const p of prompts.slice(0, 3)) console.log(p.lines.map((l) => `  ${l.text}\n      ${l.latin}`).join('\n') + '\n')
