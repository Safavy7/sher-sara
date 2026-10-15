/** What the window can ask the main process to do. Shared by both sides. */
import type { LineResult } from './vocalize'

export interface PoemResult {
  /** rows as pasted; each row holds one or two hemistichs */
  rows: LineResult[][]
  metre: string | null
  /** how the metre was found: the library knew the poem, the lines gave it away, you chose it, or it was not found */
  metreFrom: 'library' | 'detected' | 'chosen' | 'none'
  /** title of the library poem, when the text was recognised */
  title: string | null
  fitted: number
  total: number
}

export interface VoiceInfo {
  id: string
  /** a ready-made Iranian voice standing in, or a voice trained on Dari sounds */
  kind: 'placeholder' | 'dari'
  sampleRate: number
}

/** One hemistich to speak. */
export interface SpeakLine {
  words: { pron: string; ezafe: boolean }[]
  /** silence after the line, in seconds */
  pause: number
  /** lines of one bait share a row; a voice that learned whole baits speaks them in one breath */
  row: number
}

export interface SpeakResult {
  /** a complete WAV file */
  wav: Uint8Array
  /** start time of each line, in seconds */
  starts: number[]
  duration: number
}

export interface Stats {
  words: number
  poems: number
  verses: number
  userWords: number
  /** what the library holds, one entry per fetched section */
  works: Work[]
}

/** One fetched section of Ganjoor, kept on this computer. */
export interface Work {
  /** file name in data/library */
  name: string
  poet: string
  /** the work, e.g. غزلیات or شاهنامه */
  title: string
  poems: number
  verses: number
  /** its address on Ganjoor, e.g. hafez/ghazal */
  section: string
  /** when it was fetched or last checked, as an ISO date; unknown for older fetches */
  fetched: string | null
}

export interface GanjoorPoet {
  name: string
  /** e.g. bidel */
  url: string
}

export interface GanjoorSection {
  title: string
  /** e.g. bidel/ghazalbi */
  url: string
}

/** What the app knows about one word, for the dictionary. */
export interface WordLookup {
  word: string
  /** your own reading, if you saved one */
  yours: string | null
  readings: { pron: string; gloss: string; source: string }[]
}

export interface Report {
  lines: number
  fitted: number
  seconds: number
  unknown: { word: string; count: number }[]
  failing: { title: string; text: string; reading: string }[]
}

export interface UserWord {
  word: string
  pron: string
}

export interface FetchProgress {
  section: string
  done: number
  total: number
  finished: boolean
  /** poems that were new; the ones already kept are never fetched again */
  added?: number
  error?: string
}

/** A bait to read aloud in the recording studio, in one take. */
export interface Prompt {
  id: string
  /** its hemistichs in order: the text with vowel marks, and the friendly Latin */
  lines: { text: string; latin: string }[]
  /** all its sounds, used to choose baits that cover the language early */
  pron: string
  /** the sound symbols the voice is trained on; a comma stands for the pause between the hemistichs */
  ipa: string
  syllables: number
  title: string
}

/** A kept recording of one prompt. */
export interface Clip {
  id: string
  /** the sound symbols shown when it was recorded */
  ipa: string
  seconds: number
  peak: number
  snr: number
  rate: number
}

export interface StudioState {
  prompts: Prompt[]
  clips: Record<string, Clip>
  /** total length of the kept clips */
  seconds: number
}

export interface TrainStatus {
  state: 'idle' | 'training' | 'exporting' | 'stopping' | 'done' | 'error'
  /** passes finished in this session, and how many were asked for */
  epoch: number
  epochs: number
  /** how far the voice's sound is from the recordings; lower is closer */
  loss: number | null
  /** a message key (missingTools, tooFewClips, stopped) or the tool's own last line */
  message: string
  voice: string
}

export interface Api {
  /** `rhythm` is a metre chosen by hand, by its Ganjoor name; leave it out to have it found */
  recite(text: string, pins: Record<string, string>, rhythm?: string): Promise<PoemResult>
  /** the metres that can be chosen by hand, most used first */
  metres(): Promise<string[]>
  speak(lines: SpeakLine[], voice: string, speed: number): Promise<SpeakResult>
  voices(): Promise<VoiceInfo[]>
  saveWav(wav: Uint8Array): Promise<string | null>
  userWords(): Promise<UserWord[]>
  saveWord(word: string, pron: string): Promise<void>
  removeWord(word: string): Promise<void>
  stats(): Promise<Stats>
  report(): Promise<Report>
  fetchSection(section: string, name: string): Promise<void>
  /** Ganjoor's poets, from a list kept on this computer and refreshed now and then */
  ganjoorPoets(): Promise<GanjoorPoet[]>
  /** the sections of one poet (or of one section) on Ganjoor */
  ganjoorSections(url: string): Promise<GanjoorSection[]>
  lookupWord(word: string): Promise<WordLookup>
  studio(): Promise<StudioState>
  saveClip(clip: Clip, wav: Uint8Array): Promise<void>
  trainStart(name: string, epochs: number): Promise<void>
  trainStop(): Promise<void>
  trainStatus(): Promise<TrainStatus>
  onTrainStatus(listener: (s: TrainStatus) => void): () => void
  onFetchProgress(listener: (p: FetchProgress) => void): () => void
}
