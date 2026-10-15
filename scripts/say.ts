/**
 * Read a poem aloud into a WAV file, without opening the app.
 *
 *   npx tsx scripts/say.ts poem.txt out.wav [voice] [speed]
 */
import { readFileSync, writeFileSync } from 'node:fs'
import type { SpeakLine } from '../src/core/api'
import { toLatin } from '../src/core/sounds'
import { Engine } from '../src/main/engine'
import { Voices } from '../src/main/voice'

async function main(): Promise<void> {
  const [textFile, outFile = 'out.wav', voiceId, speed = '1'] = process.argv.slice(2)
  if (!textFile) throw new Error('usage: say.ts <text file> [out.wav] [voice] [speed]')
  const engine = new Engine('data')
  const voices = new Voices('data/voices')
  const result = engine.recite(readFileSync(textFile, 'utf8'))
  console.log(`${result.title ?? 'not in the library'} | metre: ${result.metre ?? 'unknown'} (${result.metreFrom}) | ${result.fitted}/${result.total} lines fit`)
  const lines: SpeakLine[] = []
  result.rows.forEach((row, r) => {
    row.forEach((line, i) => {
      const words = line.words.filter((w) => w.kind === 'word')
      console.log(`${line.fits ? ' ' : '!'} ${words.map((w) => toLatin(w.pron)).join(' ')}`)
      lines.push({ words: words.map((w) => ({ pron: w.pron, ezafe: w.ezafe })), pause: i === row.length - 1 ? 0.7 : 0.3, row: r })
    })
  })
  const voice = await voices.get(voiceId ?? voices.list()[0])
  const started = Date.now()
  const spoken = await voice.speak(lines, Number(speed))
  writeFileSync(outFile, spoken.wav)
  // loudness check: a silent or broken file would show an RMS near zero
  const pcm = new Int16Array(spoken.wav.buffer, spoken.wav.byteOffset + 44, (spoken.wav.byteLength - 44) / 2)
  let sum = 0
  let peak = 0
  for (const x of pcm) {
    sum += x * x
    peak = Math.max(peak, Math.abs(x))
  }
  console.log(`voice ${voice.info.id} (${voice.info.kind}) | ${spoken.duration.toFixed(1)}s audio in ${((Date.now() - started) / 1000).toFixed(1)}s | rms ${Math.round(Math.sqrt(sum / pcm.length))} peak ${peak} | ${outFile}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
