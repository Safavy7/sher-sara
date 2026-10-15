/** Checks on a recorded clip, and the WAV encoding used to store it. */

export type Problem = 'tooQuiet' | 'clipped' | 'noisy' | 'tooFast' | 'tooSlow' | 'tooShort'

export interface ClipCheck {
  /** the clip without the silence before and after, keeping a short margin */
  samples: Float32Array
  seconds: number
  /** loudest sample, 0…1 */
  peak: number
  /** speech level over room noise, in dB */
  snr: number
  /** syllables per second */
  rate: number
  problems: Problem[]
}

const FRAME = 0.02
const MARGIN = 0.15

const rms = (x: Float32Array, from: number, to: number): number => {
  let sum = 0
  for (let i = from; i < to; i++) sum += x[i] * x[i]
  return Math.sqrt(sum / Math.max(1, to - from))
}

/**
 * Trim and judge one take. `noise` is the room's level measured while nobody speaks;
 * `syllables` is how many the line has, to tell a rushed or dragged reading.
 */
export function checkClip(samples: Float32Array, sampleRate: number, noise: number, syllables: number): ClipCheck {
  const frame = Math.round(FRAME * sampleRate)
  const frames = Math.floor(samples.length / frame)
  const threshold = Math.max(noise * 4, 0.008)
  let first = -1
  let last = -1
  for (let f = 0; f < frames; f++) {
    if (rms(samples, f * frame, (f + 1) * frame) > threshold) {
      if (first < 0) first = f
      last = f
    }
  }
  if (first < 0) return { samples: new Float32Array(0), seconds: 0, peak: 0, snr: 0, rate: 0, problems: ['tooQuiet'] }
  const margin = Math.round(MARGIN * sampleRate)
  const from = Math.max(0, first * frame - margin)
  const to = Math.min(samples.length, (last + 1) * frame + margin)
  const cut = samples.slice(from, to)
  let peak = 0
  let hot = 0
  for (const x of cut) {
    const a = Math.abs(x)
    if (a > peak) peak = a
    if (a >= 0.99) hot++
  }
  const speech = rms(samples, first * frame, (last + 1) * frame)
  const floor = Math.max(noise, first > 2 ? rms(samples, 0, first * frame) : noise, 1e-5)
  const snr = 20 * Math.log10(speech / floor)
  const spoken = ((last - first + 1) * frame) / sampleRate
  const rate = syllables / spoken
  const problems: Problem[] = []
  if (peak < 0.1) problems.push('tooQuiet')
  if (hot > 3) problems.push('clipped')
  if (snr < 25) problems.push('noisy')
  if (spoken < 0.6) problems.push('tooShort')
  else if (rate > 7.5) problems.push('tooFast')
  // a bait includes the pause between its two halves, so the floor is low
  else if (rate < 1.4) problems.push('tooSlow')
  return { samples: cut, seconds: cut.length / sampleRate, peak, snr, rate, problems }
}

/**
 * Smooth over the breaks an earlier version of the recorder left in some takes: where a piece of sound
 * went missing, the wave jumps from one sample to the next as a voice never does, and that jump clicks.
 * Each jump is spread over a millisecond either side. Works in place; returns how many were mended.
 * (The missing piece itself cannot be brought back; the click goes.)
 */
export function mendBreaks(x: Float32Array, sampleRate = 48000): number {
  const reach = Math.round(sampleRate / 1000)
  let mended = 0
  for (let i = 9; i < x.length - 9; i++) {
    const step = x[i] - x[i - 1]
    if (Math.abs(step) <= 0.05) continue
    // how far neighbouring samples move around it: a jump many times larger is a break, not a voice
    let around = 0
    for (let k = 2; k <= 8; k++) around += Math.abs(x[i - k] - x[i - k - 1]) + Math.abs(x[i + k] - x[i + k - 1])
    if (Math.abs(step) <= (8 * around) / 14) continue
    // lift the side before and lower the side after, each by half the jump, fading out over `reach`
    const half = step / 2
    for (let k = 0; k < reach; k++) {
      const fade = 0.5 + 0.5 * Math.cos((Math.PI * k) / reach)
      if (i - 1 - k >= 0) x[i - 1 - k] += half * fade
      if (i + k < x.length) x[i + k] -= half * fade
    }
    mended++
    i += reach
  }
  return mended
}

/** Samples of a 16-bit mono WAV, as written by `encodeWav`. */
export function decodeWav(wav: Uint8Array): { samples: Float32Array; sampleRate: number } {
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
  const sampleRate = view.getUint32(24, true)
  const samples = new Float32Array((wav.byteLength - 44) / 2)
  for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(44 + i * 2, true) / 32768
  return { samples, sampleRate }
}

/** 16-bit mono WAV. */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const out = new DataView(new ArrayBuffer(44 + samples.length * 2))
  const text = (at: number, s: string): void => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  out.setUint32(4, 36 + samples.length * 2, true)
  text(8, 'WAVEfmt ')
  out.setUint32(16, 16, true)
  out.setUint16(20, 1, true)
  out.setUint16(22, 1, true)
  out.setUint32(24, sampleRate, true)
  out.setUint32(28, sampleRate * 2, true)
  out.setUint16(32, 2, true)
  out.setUint16(34, 16, true)
  text(36, 'data')
  out.setUint32(40, samples.length * 2, true)
  samples.forEach((x, i) => out.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, x)) * 32767), true))
  return new Uint8Array(out.buffer)
}
