/**
 * Plays a prepared poem bait by bait, so that it can start from any bait and jump anywhere at once:
 * each bait is voiced when first needed (the next one while the current one plays) and kept until
 * the poem, the voice or the speed changes.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import type { PoemResult, SpeakLine } from '@core/api'
import { toSpeakLines, wavUrl } from './speech'

interface BaitAudio {
  url: string
  duration: number
  /** where each of its lines begins, in seconds from the start of the bait */
  starts: number[]
}

export interface Player {
  /** the bait playing or paused, -1 before anything was played */
  bait: number
  /** the line (counted over the whole poem) being spoken */
  line: number
  playing: boolean
  /** waiting for a bait to be voiced */
  loading: boolean
  /** seconds into the current bait */
  time: number
  /** length of each bait in seconds; an estimate until it has been voiced */
  lengths: number[]
  /** which lengths are still estimates */
  estimated: boolean[]
  error: string
  play(bait?: number, at?: number): void
  pause(): void
  toggle(): void
  next(): void
  previous(): void
}

/** About how long a bait takes before it is voiced: sound symbols at a recited pace, plus its pauses. */
const guess = (lines: SpeakLine[], speed: number): number =>
  lines.reduce((s, l) => s + (l.words.reduce((n, w) => n + w.pron.length + 1, 0) * 0.075) / speed + l.pause, 0)

export function usePlayer(result: PoemResult | null, voice: string, speed: number): Player {
  // the lines of each bait, and where each bait's first line sits in the whole poem
  const baits = useMemo(() => {
    const lines = result ? toSpeakLines(result) : []
    const out: SpeakLine[][] = []
    for (const line of lines) (out[line.row] ??= []).push(line)
    return out.filter(Boolean)
  }, [result])
  const firstLine = useMemo(() => baits.reduce<number[]>((acc, b, i) => (acc.push(i ? acc[i - 1] + baits[i - 1].length : 0), acc), []), [baits])

  const [bait, setBait] = useState(-1)
  const [playing, setPlaying] = useState(false)
  const [loading, setLoading] = useState(false)
  const [time, setTime] = useState(0)
  const [lengths, setLengths] = useState<number[]>([])
  const [estimated, setEstimated] = useState<boolean[]>([])
  const [error, setError] = useState('')
  const audio = useRef<HTMLAudioElement | null>(null)
  const cache = useRef(new Map<number, Promise<BaitAudio>>())
  const voiced = useRef(new Map<number, BaitAudio>())
  // each request to play gets a number; a slower earlier one that finishes late is ignored
  const turn = useRef(0)
  const now = useRef({ bait, baits })
  now.current = { bait, baits }

  if (!audio.current) audio.current = new Audio()

  // a new poem, voice or speed: what was voiced no longer fits
  useEffect(() => {
    turn.current++
    audio.current?.pause()
    setPlaying(false)
    setLoading(false)
    setTime(0)
    setError('')
    for (const a of voiced.current.values()) URL.revokeObjectURL(a.url)
    cache.current.clear()
    voiced.current.clear()
    setLengths(baits.map((b) => guess(b, speed)))
    setEstimated(baits.map(() => true))
    setBait((b) => Math.min(b, baits.length - 1))
  }, [baits, voice, speed])

  function load(i: number): Promise<BaitAudio> {
    let p = cache.current.get(i)
    if (!p) {
      p = window.api.speak(baits[i], voice, speed).then((r) => {
        const a = { url: wavUrl(r.wav), duration: r.duration, starts: r.starts }
        voiced.current.set(i, a)
        setLengths((l) => l.map((x, k) => (k === i ? r.duration : x)))
        setEstimated((e) => e.map((x, k) => (k === i ? false : x)))
        return a
      })
      // a failure is not kept, so that the next try asks again
      p.catch(() => cache.current.delete(i))
      cache.current.set(i, p)
    }
    return p
  }

  async function play(i = Math.max(0, now.current.bait), at = 0): Promise<void> {
    if (!voice || i < 0 || i >= baits.length) return
    const mine = ++turn.current
    setBait(i)
    setTime(at)
    setError('')
    setLoading(!voiced.current.has(i))
    try {
      const a = await load(i)
      if (mine !== turn.current) return
      const el = audio.current!
      el.src = a.url
      el.currentTime = Math.min(at, a.duration)
      await el.play()
      setPlaying(true)
      // voice the next bait while this one plays, so there is no wait between them
      if (i + 1 < baits.length) void load(i + 1).catch(() => undefined)
    } catch (err) {
      if (mine !== turn.current) return
      setPlaying(false)
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (mine === turn.current) setLoading(false)
    }
  }

  useEffect(() => {
    const el = audio.current!
    el.ontimeupdate = () => setTime(el.currentTime)
    el.onended = () => {
      const { bait, baits } = now.current
      if (bait + 1 < baits.length) void play(bait + 1)
      else setPlaying(false)
    }
    return () => {
      el.ontimeupdate = null
      el.onended = null
    }
  })

  // stop and let go of the voiced baits when the screen goes away
  useEffect(
    () => () => {
      audio.current?.pause()
      for (const a of voiced.current.values()) URL.revokeObjectURL(a.url)
    },
    []
  )

  function pause(): void {
    turn.current++
    audio.current?.pause()
    setPlaying(false)
    setLoading(false)
  }

  const current = voiced.current.get(bait)
  let line = -1
  if (bait >= 0 && current) {
    const within = current.starts.reduce((k, s, n) => (s <= time + 0.05 ? n : k), 0)
    line = firstLine[bait] + within
  } else if (bait >= 0) line = firstLine[bait]

  return {
    bait,
    line: playing || loading ? line : -1,
    playing,
    loading,
    time,
    lengths,
    estimated,
    error,
    play: (i, at) => void play(i, at),
    pause,
    // after a pause it goes on from the same point; after the last bait has ended, from the beginning
    toggle: () => {
      if (playing || loading) return pause()
      if (bait < 0) return void play(0)
      const ended = time >= (lengths[bait] ?? 0) - 0.1
      void (ended ? play(bait + 1 < baits.length ? bait + 1 : 0) : play(bait, time))
    },
    next: () => void play(Math.min(baits.length - 1, Math.max(0, bait + 1))),
    // a little way into a bait, "back" starts it again; at its start, it goes to the bait before
    previous: () => void play(time > 2 || bait <= 0 ? Math.max(0, bait) : bait - 1)
  }
}
