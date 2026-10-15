import { useEffect, useRef, useState } from 'react'
import type { StudioState, TrainStatus, VoiceInfo } from '@core/api'
import { t, type Lang, type TextKey } from './i18n'
import { PauseIcon, PlayIcon, Spinner } from './icons'
import { toSpeakLines, wavUrl } from './speech'

const TRY_TEXT = 'بشنو این نی چون شکایت می‌کند\tاز جدایی‌ها حکایت می‌کند'

export function TrainVoice({ lang }: { lang: Lang }) {
  const [studio, setStudio] = useState<StudioState | null>(null)
  const [status, setStatus] = useState<TrainStatus | null>(null)
  const [name, setName] = useState('my-voice')
  const [epochs, setEpochs] = useState(300)

  useEffect(() => {
    window.api.studio().then(setStudio)
    window.api.trainStatus().then(setStatus)
    return window.api.onTrainStatus((s) => {
      setStatus(s)
      // the reciting part offers the new voice as soon as it exists
      if (s.state === 'done') window.dispatchEvent(new Event('voices-changed'))
    })
  }, [])

  if (!studio || !status) return <p className="hint">{t(lang, 'working')}</p>
  const busy = status.state === 'training' || status.state === 'exporting' || status.state === 'stopping'
  const clips = Object.keys(studio.clips).length
  const baits = Object.values(studio.clips).filter((c) => c.ipa.includes(', ')).length
  // messages the trainer names by key are translated; anything else is the tool's own last line
  const known = ['missingTools', 'tooFewClips', 'stopped'].includes(status.message)

  return (
    <>
      <p className="hint">{t(lang, 'trainIntro')}</p>
      <div className="facts">
        <span className="chip"><span className="num">{clips}</span> {t(lang, 'clips')}</span>
        <span className="chip"><span className="num">{(studio.seconds / 60).toFixed(1)}</span> {t(lang, 'minutes')}</span>
        <span className={baits >= 20 ? 'chip good' : 'chip warn'}><span className="num">{baits}</span> {t(lang, 'wholeBaits')}</span>
      </div>
      <div className="bar">
        <label>
          {t(lang, 'voiceName')}
          <input dir="ltr" value={name} disabled={busy} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          {t(lang, 'passes')}
          <input dir="ltr" type="number" min={1} max={5000} value={epochs} disabled={busy} onChange={(e) => setEpochs(Number(e.target.value))} />
        </label>
        {busy ? (
          <button disabled={status.state !== 'training'} onClick={() => window.api.trainStop()}>■ {t(lang, 'stop')}</button>
        ) : (
          <button className="primary" onClick={() => window.api.trainStart(name, epochs)}>{t(lang, 'startTraining')}</button>
        )}
      </div>
      <p className="hint">{t(lang, 'trainTips')}</p>
      {baits < 20 && <p className="hint">{t(lang, 'baitNote')}</p>}

      {status.state !== 'idle' || status.message ? (
        <div className="soon">
          <div className="facts">
            <span className={`chip${status.state === 'done' ? ' good' : status.state === 'error' ? ' warn' : ''}`}>{t(lang, `state_${status.state}` as TextKey)}</span>
            {status.epochs > 0 && <span className="chip"><span className="num">{status.epoch}/{status.epochs}</span> {t(lang, 'passes')}</span>}
            {status.loss !== null && <span className="chip">{t(lang, 'error')} <span className="num">{status.loss.toFixed(3)}</span></span>}
            {status.epochs > 0 && <progress value={status.epoch} max={status.epochs} />}
          </div>
          {status.message && <p className={status.state === 'error' ? 'note bad' : 'note'} dir={known ? undefined : 'ltr'}>{known ? t(lang, status.message as TextKey) : status.message}</p>}
          {status.state === 'done' && <p className="note">{t(lang, 'voiceReady')} <strong dir="ltr">{status.voice}</strong></p>}
        </div>
      ) : null}

      <TryVoice lang={lang} fresh={status.state === 'done' ? status.voice : ''} />
    </>
  )
}

/** Hear a bait in any voice: after each training, the new voice is tried here. */
function TryVoice({ lang, fresh }: { lang: Lang; fresh: string }) {
  const [voices, setVoices] = useState<VoiceInfo[]>([])
  const [voice, setVoice] = useState('')
  const [text, setText] = useState(TRY_TEXT)
  const [state, setState] = useState<'idle' | 'loading' | 'playing'>('idle')
  const player = useRef<HTMLAudioElement | null>(null)

  useEffect(() => {
    void window.api.voices().then((v) => {
      setVoices(v)
      // a voice just made, else the newest trained one
      setVoice(fresh || (v.filter((x) => x.kind === 'dari').pop() ?? v[0])?.id || '')
    })
  }, [fresh])
  useEffect(() => () => player.current?.pause(), [])

  async function play() {
    if (state !== 'idle') {
      player.current?.pause()
      setState('idle')
      return
    }
    setState('loading')
    try {
      const spoken = await window.api.speak(toSpeakLines(await window.api.recite(text, {})), voice, 0.9)
      const audio = new Audio(wavUrl(spoken.wav))
      audio.onended = () => setState('idle')
      player.current = audio
      await audio.play()
      setState('playing')
    } catch {
      setState('idle')
    }
  }

  return (
    <section className="tryvoice">
      <h3>{t(lang, 'tryTitle')}</h3>
      <p className="hint">{t(lang, 'tryIntro')}</p>
      <textarea className="short" value={text} onChange={(e) => setText(e.target.value)} dir="rtl" spellCheck={false} />
      <div className="bar">
        <select value={voice} onChange={(e) => setVoice(e.target.value)} aria-label={t(lang, 'voice')}>
          {voices.map((v) => (
            <option key={v.id} value={v.id}>
              {v.id}
            </option>
          ))}
        </select>
        <button className="primary" disabled={!voice || !text.trim()} onClick={play}>
          {state === 'loading' ? <Spinner /> : state === 'playing' ? <PauseIcon size={16} /> : <PlayIcon size={16} />} {t(lang, state === 'idle' ? 'play' : 'stop')}
        </button>
      </div>
    </section>
  )
}
