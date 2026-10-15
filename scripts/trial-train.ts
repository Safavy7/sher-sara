/**
 * Test the app's own training runner on the stand-in clips (make them first with smoke-dataset.ts).
 * Trains a couple of passes, exports the voice, and moves it out of the voices folder again,
 * because a voice trained this briefly is only a test of the machinery.
 *
 *   npx tsx scripts/trial-train.ts [passes]
 */
import { existsSync, renameSync } from 'node:fs'
import type { Studio } from '../src/main/studio'
import { Trainer } from '../src/main/trainer'

async function main(): Promise<void> {
  const passes = Number(process.argv[2] ?? 2)
  const smoke = { exportDataset: () => ({ audioDir: 'data/training/smoke/clips', csv: 'data/training/smoke/metadata.csv', clips: 48, baits: 0 }) } as unknown as Studio
  let last = ''
  const trainer = new Trainer(process.cwd(), 'data', smoke, (s) => {
    const line = `${s.state} ${s.epoch}/${s.epochs} loss=${s.loss ?? '-'} ${s.message}`
    if (line !== last) console.log(line)
    last = line
  })
  await trainer.start('trial', passes)
  if (trainer.current.state === 'done' && existsSync('data/voices/trial')) {
    const kept = `data/training/smoke/voice-${Date.now()}`
    renameSync('data/voices/trial', kept)
    console.log(`trial voice moved to ${kept}`)
  }
  process.exit(trainer.current.state === 'done' ? 0 : 1)
}

main()
