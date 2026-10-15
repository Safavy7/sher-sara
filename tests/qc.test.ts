import { describe, expect, it } from 'vitest'
import { decodeWav, encodeWav, mendBreaks } from '@core/qc'

const RATE = 48000
const tone = (seconds: number, hz = 220, amp = 0.5): Float32Array => Float32Array.from({ length: seconds * RATE }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / RATE))

/** A tone with a block of sound missing, as the old recorder dropped them. */
function broken(): Float32Array {
  const x = tone(1)
  const cut = 10000
  return Float32Array.from([...x.slice(0, cut), ...x.slice(cut + 4096 + 1000)])
}

const largestStep = (x: Float32Array): number => x.reduce((m, v, i) => (i ? Math.max(m, Math.abs(v - x[i - 1])) : m), 0)

describe('mendBreaks', () => {
  it('leaves a clean take alone', () => {
    const x = tone(1)
    const before = Float32Array.from(x)
    expect(mendBreaks(x)).toBe(0)
    expect(x).toEqual(before)
  })

  it('smooths the jump where a piece of sound is missing', () => {
    const x = broken()
    expect(largestStep(x)).toBeGreaterThan(0.2)
    expect(mendBreaks(x)).toBe(1)
    // no step is larger than the tone's own steepest one, give or take
    expect(largestStep(x)).toBeLessThan(0.03)
  })
})

describe('WAV', () => {
  it('reads back what it wrote', () => {
    const x = tone(0.1)
    const back = decodeWav(encodeWav(x, RATE))
    expect(back.sampleRate).toBe(RATE)
    expect(back.samples.length).toBe(x.length)
    expect(Math.max(...back.samples.map((v, i) => Math.abs(v - x[i])))).toBeLessThan(1e-4)
  })
})
