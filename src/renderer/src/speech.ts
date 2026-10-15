import type { PoemResult, SpeakLine } from '@core/api'

/** The lines to speak for a vocalized poem: a short pause inside a bait, a longer one after it. */
export function toSpeakLines(result: PoemResult): SpeakLine[] {
  return result.rows.flatMap((row, r) =>
    row.map((line, i) => ({
      words: line.words.filter((w) => w.kind === 'word').map((w) => ({ pron: w.pron, ezafe: w.ezafe })),
      pause: i === row.length - 1 ? 0.7 : 0.3,
      row: r
    }))
  )
}

export const wavUrl = (wav: Uint8Array): string => URL.createObjectURL(new Blob([wav as BlobPart], { type: 'audio/wav' }))
