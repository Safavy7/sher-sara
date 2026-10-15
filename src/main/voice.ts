/** Speak with a Piper voice model through ONNX Runtime. The model is given sound symbols, never raw text. */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as ort from 'onnxruntime-node'
import type { SpeakLine, SpeakResult, VoiceInfo } from '@core/api'
import { isVowel, toIpa } from '@core/sounds'

interface VoiceConfig {
  audio: { sample_rate: number }
  inference: { noise_scale: number; length_scale: number; noise_w: number }
  phoneme_type?: string
  phoneme_id_map: Record<string, number[]>
  /** written by this app when it trains a voice: what the voice was trained on */
  shersara?: { clips: number; baits: number }
}

/** With at least this many whole baits among its recordings, a voice is asked to say a bait in one breath. */
const BAITS_TO_JOIN = 20

/**
 * The ready-made Persian voice learned Iranian sounds as espeak-ng writes them. Dari sounds are
 * mapped to the nearest of those; ē, ō, w, and the ق/غ difference can only be approximated.
 */
const PLACEHOLDER: Record<string, string> = {
  a: 'a', i: 'e', u: 'o', ā: 'ɑ', ī: 'i', ū: 'uː', ē: 'eː', ō: 'oː',
  w: 'v', y: 'j', q: 'q1', ɣ: 'q1', g: 'ɡ', č: 'tʃ', j: 'dʒ', š: 'ʃ', ž: 'ʒ'
}

/** That voice also expects a stress mark before the stressed vowel: the last one, not counting an ezafe. */
function placeholderSymbols(pron: string, ezafe: boolean): string {
  const body = ezafe ? pron.replace(/y?i$/, '') : pron
  let stress = -1
  for (let i = body.length - 1; i >= 0 && stress < 0; i--) if (isVowel(body[i])) stress = i
  return [...pron].map((c, i) => (i === stress ? 'ˈ' : '') + (PLACEHOLDER[c] ?? c)).join('')
}

export class Voice {
  private constructor(
    readonly info: VoiceInfo,
    private session: ort.InferenceSession,
    private config: VoiceConfig
  ) {}

  static async load(dir: string, id: string): Promise<Voice> {
    const config: VoiceConfig = JSON.parse(readFileSync(join(dir, 'voice.onnx.json'), 'utf8'))
    const session = await ort.InferenceSession.create(join(dir, 'voice.onnx'))
    return new Voice(Voice.describe(config, id), session, config)
  }

  /** What a voice is, from its settings alone; the model itself is only opened when it first speaks. */
  static describe(config: VoiceConfig, id: string): VoiceInfo {
    return { id, kind: config.phoneme_type === 'text' ? 'dari' : 'placeholder', sampleRate: config.audio.sample_rate }
  }

  /** Was this voice trained on whole baits? Then it knows how to say two halves in one breath. */
  private get knowsBaits(): boolean {
    return this.info.kind === 'dari' && (this.config.shersara?.baits ?? 0) >= BAITS_TO_JOIN
  }

  private symbols(line: SpeakLine): string {
    return line.words
      .filter((w) => w.pron)
      .map((w) => (this.info.kind === 'dari' ? toIpa(w.pron) : placeholderSymbols(w.pron, w.ezafe)))
      .join(' ')
  }

  private ids(symbols: string): bigint[] {
    const map = this.config.phoneme_id_map
    const ids = [...map['^'], ...map['_']]
    for (const s of symbols) {
      if (map[s]) ids.push(...map[s], ...map['_'])
    }
    ids.push(...map['$'])
    return ids.map(BigInt)
  }

  /**
   * Speak the lines, with the given silence after each. `speed` 1 is the voice's own pace.
   * A voice that learned whole baits says the lines of one row together, and makes the pause
   * between them itself, the way it was recorded; other voices say one line at a time.
   */
  async speak(lines: SpeakLine[], speed: number): Promise<SpeakResult> {
    const rate = this.info.sampleRate
    const { noise_scale, length_scale, noise_w } = this.config.inference
    const groups: number[][] = []
    lines.forEach((line, i) => {
      const group = groups[groups.length - 1]
      if (this.knowsBaits && group && lines[group[0]].row === line.row) group.push(i)
      else groups.push([i])
    })
    const parts: Float32Array[] = []
    const starts: number[] = []
    let samples = 0
    for (const group of groups) {
      const texts = group.map((i) => this.symbols(lines[i]))
      const end = lines[group[group.length - 1]]
      // a Dari voice only ever saw lines that end in a full stop; the ready-made one also knows the comma
      const stop = this.info.kind === 'dari' || end === lines[lines.length - 1] || end.pause > 0.5 ? '.' : ','
      const ids = this.ids(texts.join(', ') + stop)
      const out = await this.session.run({
        input: new ort.Tensor('int64', BigInt64Array.from(ids), [1, ids.length]),
        input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
        scales: new ort.Tensor('float32', Float32Array.from([noise_scale, length_scale / speed, noise_w]), [3])
      })
      const audio = out[this.session.outputNames[0]].data as Float32Array
      // where each line of the group begins is estimated from its share of the symbols
      const total = texts.reduce((n, t) => n + t.length + 2, 0)
      let before = 0
      for (const t of texts) {
        starts.push((samples + (audio.length * before) / total) / rate)
        before += t.length + 2
      }
      const pause = Math.round(end.pause * rate)
      parts.push(audio, new Float32Array(pause))
      samples += audio.length + pause
    }
    return { wav: toWav(parts, samples, rate), starts, duration: samples / rate }
  }
}

function toWav(parts: Float32Array[], samples: number, rate: number): Uint8Array {
  const buf = Buffer.alloc(44 + samples * 2)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + samples * 2, 4)
  buf.write('WAVEfmt ', 8)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20) // PCM
  buf.writeUInt16LE(1, 22) // mono
  buf.writeUInt32LE(rate, 24)
  buf.writeUInt32LE(rate * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(samples * 2, 40)
  let at = 44
  for (const part of parts) {
    for (const x of part) {
      buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32767), at)
      at += 2
    }
  }
  return new Uint8Array(buf)
}

/** Voices are folders in data/voices that hold voice.onnx and voice.onnx.json. */
export class Voices {
  private loaded = new Map<string, Promise<Voice>>()

  constructor(private dir: string) {}

  list(): string[] {
    if (!existsSync(this.dir)) return []
    return readdirSync(this.dir).filter((id) => existsSync(join(this.dir, id, 'voice.onnx')) && existsSync(join(this.dir, id, 'voice.onnx.json')))
  }

  get(id: string): Promise<Voice> {
    let voice = this.loaded.get(id)
    if (!voice) {
      voice = Voice.load(join(this.dir, id), id)
      this.loaded.set(id, voice)
    }
    return voice
  }

  /** Drop a loaded voice, so that a newly exported file of the same name is used. */
  forget(id: string): void {
    this.loaded.delete(id)
  }

  infos(): VoiceInfo[] {
    return this.list().map((id) => Voice.describe(JSON.parse(readFileSync(join(this.dir, id, 'voice.onnx.json'), 'utf8')) as VoiceConfig, id))
  }
}
