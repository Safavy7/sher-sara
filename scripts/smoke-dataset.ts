/**
 * Make a small stand-in dataset to test the training chain before any real recording exists:
 * the ready-made voice reads the first lines of the recording list, and those files play the
 * part of your recordings. The voice trained from it is only a test of the machinery.
 *
 *   npx tsx scripts/smoke-dataset.ts [number of lines]
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { Engine } from '../src/main/engine'
import { Studio } from '../src/main/studio'
import { Voices } from '../src/main/voice'

async function main(): Promise<void> {
  const count = Number(process.argv[2] ?? 48)
  const studio = new Studio('data', new Engine('data'))
  const voice = await new Voices('data/voices').get('ganji_adabi')
  const dir = 'data/training/smoke'
  mkdirSync(`${dir}/clips`, { recursive: true })
  const rows: string[] = []
  let seconds = 0
  for (const p of studio.state().prompts.slice(0, count)) {
    const words = p.pron.split(' ').map((pron) => ({ pron, ezafe: false }))
    const spoken = await voice.speak([{ words, pause: 0, row: 0 }], 1)
    writeFileSync(`${dir}/clips/${p.id}.wav`, spoken.wav)
    rows.push(`${p.id}.wav|${p.ipa}`)
    seconds += spoken.duration
  }
  writeFileSync(`${dir}/metadata.csv`, rows.join('\n') + '\n', 'utf8')
  console.log(`${rows.length} clips, ${seconds.toFixed(0)}s, in ${dir}`)
  console.log('first row:', rows[0])
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
