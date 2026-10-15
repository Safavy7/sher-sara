/**
 * Bring a section of Ganjoor into the local library.
 *
 *   npx tsx scripts/fetch-library.ts hafez/ghazal hafez-ghazal
 *
 * Safe to stop and run again: poems already stored are skipped.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fetchPoems, listPoems, type LibPoem } from '../src/core/ganjoor'

async function main(): Promise<void> {
  const [section, name] = process.argv.slice(2)
  if (!section || !name) throw new Error('usage: fetch-library.ts <ganjoor section, e.g. hafez/ghazal> <file name>')
  // no leading slash on the command line: Git Bash would rewrite it into a Windows path
  const catUrl = '/' + section.replace(/^\/+/, '')
  mkdirSync('data/library', { recursive: true })
  const file = `data/library/${name}.json`
  const poems: LibPoem[] = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []
  const refs = await listPoems(catUrl)
  console.log(`${catUrl}: ${refs.length} poems, ${poems.length} already stored`)
  const save = (): void => {
    const order = new Map(refs.map((r, i) => [r.id, i]))
    poems.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
    writeFileSync(file, JSON.stringify(poems), 'utf8')
  }
  await fetchPoems(refs, new Set(poems.map((p) => p.id)), (poem, done, total) => {
    poems.push(poem)
    if (done % 50 === 0 || done === total) {
      save()
      console.log(`  ${done}/${total}`)
    }
  })
  save()
  console.log(`stored ${poems.length} poems, ${poems.reduce((n, p) => n + p.verses.length, 0)} verses in ${file}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
