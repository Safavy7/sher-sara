import { useEffect, useRef, useState } from 'react'
import type { StudioState } from '@core/api'
import { checkClip, encodeWav, type ClipCheck } from '@core/qc'
import { t, type Lang, type TextKey } from './i18n'

/** Recording targets, in minutes. */
const GOALS = [5, 30, 60, 120]

export function Record({ lang }: { lang: Lang }) {
  const [state, setState] = useState<StudioState | null>(null)
  const [index, setIndex] = useState(0)
  const [mics, setMics] = useState<MediaDeviceInfo[]>([])
  const [mic, setMic] = useState('')
  const [phase, setPhase] = useState<'off' | 'quiet' | 'ready' | 'recording'>('off')
  const [level, setLevel] = useState(0)
  const [take, setTake] = useState<ClipCheck | null>(null)
  const [error, setError] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const audio = useRef<{ ctx: AudioContext; stream: MediaStream } | null>(null)
  const chunks = useRef<Float32Array[]>([])
  const noise = useRef(0.002)
  // the audio callback and the key handler outlive a render; they read the current values from here
  const live = useRef({ phase, take, index, state })
  live.current = { phase, take, index, state }

  useEffect(() => {
    window.api.studio().then((s) => {
      setState(s)
      const next = s.prompts.findIndex((p) => !s.clips[p.id])
      setIndex(next < 0 ? 0 : next)
    })
    navigator.mediaDevices.enumerateDevices().then((d) => setMics(d.filter((x) => x.kind === 'audioinput')))
    const onKey = (e: KeyboardEvent): void => {
      // only while this screen is showing, and never while typing somewhere
      if (!root.current?.offsetParent || (e.target as HTMLElement).closest('input, textarea, select')) return
      if (e.code === 'Space') toggle()
      else if (e.code === 'Enter') keep()
      else if (e.code === 'KeyR') setTake(null)
      else if (e.code === 'ArrowLeft' || e.code === 'KeyS') skip()
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      audio.current?.stream.getTracks().forEach((x) => x.stop())
      audio.current?.ctx.close()
    }
  }, [])

  async function turnOn() {
    setError('')
    try {
      // the browser's own clean-up filters change the voice; training needs the raw sound
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: mic ? { exact: mic } : undefined, channelCount: 1, sampleRate: 48000, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      })
      const ctx = new AudioContext({ sampleRate: 48000 })
      // the capture runs on the audio thread, so a busy screen can no longer drop pieces of a take
      await ctx.audioWorklet.addModule('recorder-worklet.js')
      const tap = new AudioWorkletNode(ctx, 'recorder')
      const mute = ctx.createGain()
      mute.gain.value = 0
      const quiet: number[] = []
      let shown = 0
      tap.port.onmessage = (e: MessageEvent<{ samples: Float32Array; level: number }>) => {
        const { samples, level } = e.data
        // the meter needs no more than a dozen updates a second
        if (performance.now() - shown > 80) {
          shown = performance.now()
          setLevel(level)
        }
        if (live.current.phase === 'recording') chunks.current.push(samples)
        else if (live.current.phase === 'quiet') {
          // the first second and a half measures the room while nobody speaks
          quiet.push(level)
          if (quiet.length * samples.length >= 1.5 * ctx.sampleRate) {
            const settled = quiet.slice(Math.floor(quiet.length / 4))
            noise.current = settled.reduce((a, b) => a + b, 0) / settled.length
            setPhase('ready')
          }
        }
      }
      ctx.createMediaStreamSource(stream).connect(tap)
      tap.connect(mute).connect(ctx.destination)
      audio.current = { ctx, stream }
      setMics((await navigator.mediaDevices.enumerateDevices()).filter((x) => x.kind === 'audioinput'))
      setPhase('quiet')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  function toggle() {
    const { phase, state, index } = live.current
    const prompt = state?.prompts[index]
    if (!prompt || !audio.current) return
    if (phase === 'ready') {
      chunks.current = []
      setTake(null)
      setPhase('recording')
    } else if (phase === 'recording') {
      setPhase('ready')
      const all = new Float32Array(chunks.current.reduce((n, c) => n + c.length, 0))
      chunks.current.reduce((at, c) => (all.set(c, at), at + c.length), 0)
      setTake(checkClip(all, audio.current.ctx.sampleRate, noise.current, prompt.syllables))
    }
  }

  async function keep() {
    const { take, state, index } = live.current
    const prompt = state?.prompts[index]
    if (!take || !take.samples.length || !prompt || !state || !audio.current) return
    const clip = { id: prompt.id, ipa: prompt.ipa, seconds: take.seconds, peak: take.peak, snr: take.snr, rate: take.rate }
    await window.api.saveClip(clip, encodeWav(take.samples, audio.current.ctx.sampleRate))
    const clips = { ...state.clips, [clip.id]: clip }
    setState({ ...state, clips, seconds: Object.values(clips).reduce((n, c) => n + c.seconds, 0) })
    setTake(null)
    setIndex(Math.min(index + 1, state.prompts.length - 1))
  }

  function skip() {
    const { state, index } = live.current
    if (!state) return
    setTake(null)
    setIndex(Math.min(index + 1, state.prompts.length - 1))
  }

  function listen() {
    if (take && audio.current) new Audio(URL.createObjectURL(new Blob([encodeWav(take.samples, audio.current.ctx.sampleRate) as BlobPart], { type: 'audio/wav' }))).play()
  }

  if (!state) return <p className="hint">{t(lang, 'working')}</p>
  const prompt = state.prompts[index]
  if (!prompt) return <p className="hint">{t(lang, 'noPrompts')}</p>
  const minutes = state.seconds / 60
  const goal = GOALS.find((g) => minutes < g) ?? GOALS[GOALS.length - 1]
  const kept = Object.keys(state.clips).length

  return (
    <div ref={root}>
      <p className="hint">{t(lang, 'recordIntro')}</p>
      <div className="facts">
        <span className="chip"><span className="num">{kept}</span> {t(lang, 'clips')}</span>
        <span className="chip"><span className="num">{Object.values(state.clips).filter((c) => c.ipa.includes(', ')).length}</span> {t(lang, 'wholeBaits')}</span>
        <span className="chip"><span className="num">{minutes.toFixed(1)}</span> {t(lang, 'minutes')}</span>
        <span className="chip">{t(lang, 'goal')}: <span className="num">{goal}</span> {t(lang, 'minutes')}</span>
        <progress value={Math.min(minutes, goal)} max={goal} />
      </div>

      {phase === 'off' ? (
        <div className="bar">
          <select value={mic} onChange={(e) => setMic(e.target.value)}>
            <option value="">{t(lang, 'defaultMic')}</option>
            {mics.filter((m) => m.label).map((m) => (
              <option key={m.deviceId} value={m.deviceId}>{m.label}</option>
            ))}
          </select>
          <button className="primary" onClick={turnOn}>{t(lang, 'micOn')}</button>
          {error && <span className="note bad" dir="ltr">{error}</span>}
        </div>
      ) : (
        <div className="bar">
          <span className={`dot ${phase}`} />
          <strong>{t(lang, phase === 'quiet' ? 'stayQuiet' : phase === 'recording' ? 'recordingNow' : 'pressSpace')}</strong>
          <meter min={0} max={0.35} high={0.3} value={Math.min(level, 0.35)} />
        </div>
      )}

      <div className={`prompt${phase === 'recording' ? ' live' : ''}`} dir="rtl">
        <span className="dim ptitle" title={prompt.title}>{index + 1} / {state.prompts.length} · {prompt.title}{state.clips[prompt.id] ? ` · ✓ ${t(lang, 'alreadyKept')}` : ''}</span>
        {prompt.lines.map((line, i) => (
          <div key={i} className="misra">
            <p className="script">{line.text}</p>
            <p className="latin" dir="ltr">{line.latin}</p>
          </div>
        ))}
      </div>

      {take && (
        <div className="facts">
          {take.problems.length === 0 ? <span className="chip good">✓ {t(lang, 'takeGood')}</span> : take.problems.map((p) => <span key={p} className="chip warn">{t(lang, p as TextKey)}</span>)}
          <span className="chip"><span className="num">{take.seconds.toFixed(1)}s</span></span>
          <span className="chip">{t(lang, 'loudness')} <span className="num">{Math.round(take.peak * 100)}%</span></span>
          <span className="chip">{t(lang, 'overNoise')} <span className="num">{Math.round(take.snr)} dB</span></span>
        </div>
      )}

      <div className="bar">
        <button disabled={phase !== 'ready' && phase !== 'recording'} onClick={toggle}>{phase === 'recording' ? `■ ${t(lang, 'stop')}` : `● ${t(lang, 'recordKey')}`}</button>
        <button disabled={!take?.samples.length} onClick={listen}>▶ {t(lang, 'listen')}</button>
        <button className="primary" disabled={!take?.samples.length} onClick={keep}>{t(lang, 'keepKey')}</button>
        <button disabled={!take} onClick={() => setTake(null)}>{t(lang, 'redoKey')}</button>
        <button onClick={skip}>{t(lang, 'skipKey')}</button>
        <button disabled={index === 0} onClick={() => (setTake(null), setIndex(index - 1))}>{t(lang, 'previous')}</button>
      </div>
      <p className="hint">{t(lang, 'recordTips')}</p>
    </div>
  )
}
