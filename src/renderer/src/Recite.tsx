import { useEffect, useRef, useState, type MouseEvent } from 'react'
import type { PoemResult, VoiceInfo } from '@core/api'
import { stripHarakat } from '@core/normalize'
import { toLatin } from '@core/sounds'
import type { WordResult } from '@core/vocalize'
import { t, type Lang, type TextKey } from './i18n'
import { EditIcon, NextIcon, PasteIcon, PauseIcon, PlayIcon, PreviousIcon, SaveIcon, Spinner } from './icons'
import { usePlayer } from './player'
import { toSpeakLines } from './speech'
import { WordEditor } from './WordEditor'

/** Examples to start from; also opened by ?view=… when taking pictures of the app. */
const SAMPLES: Record<string, { label: TextKey; text: string }> = {
  demo: {
    label: 'sampleHafez',
    text: `اگر آن ترک شیرازی به دست آرد دل ما را\tبه خال هندویش بخشم سمرقند و بخارا را
بده ساقی می باقی که در جنت نخواهی یافت\tکنار آب رکن آباد و گلگشت مصلا را
فغان کاین لولیان شوخ شیرین‌کار شهرآشوب\tچنان بردند صبر از دل که ترکان خوان یغما را`
  },
  shahname: {
    label: 'sampleShahname',
    text: `به نام خداوند جان و خرد\tکزین برتر اندیشه برنگذرد
خداوند نام و خداوند جای\tخداوند روزی ده رهنمای
خداوند کیوان و گردان سپهر\tفروزندهٔ ماه و ناهید و مهر`
  },
  unseen: {
    label: 'sampleRudaki',
    text: `بوی جوی مولیان آید همی\tیاد یار مهربان آید همی
ریگ آموی و درشتی راه او\tزیر پایم پرنیان آید همی
آب جیحون از نشاط روی دوست\tخنگ ما را تا میان آید همی`
  },
  prose: {
    label: 'sampleProse',
    text: `دیروز با دوست قدیمی خود به باغ بزرگ شهر رفتم
صدای آب جوی و بوی گل دل ما را شاد کرد`
  }
}

const SPEEDS = [0.7, 0.8, 0.9, 1, 1.1, 1.25]
const KEPT_TEXT = 'shersara.text'

/** The last poem read, kept on this computer only; nothing breaks if the browser storage is unavailable. */
function remembered(): string {
  try {
    return localStorage.getItem(KEPT_TEXT) ?? ''
  } catch {
    return ''
  }
}

function remember(text: string): void {
  try {
    localStorage.setItem(KEPT_TEXT, text)
  } catch {
    // storage unavailable: the poem simply is not remembered
  }
}

interface Picked {
  row: number
  hem: number
  /** index among the words of the hemistich */
  word: number
  data: WordResult
}

const clock = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`

export function Recite({ lang, sample }: { lang: Lang; sample: string }) {
  const [text, setText] = useState(() => SAMPLES[sample]?.text ?? remembered())
  const [view, setView] = useState<'write' | 'read'>('write')
  const [result, setResult] = useState<PoemResult | null>(null)
  const [pins, setPins] = useState<Record<string, string>>({})
  /** a metre chosen by hand; empty = let the app find it */
  const [rhythm, setRhythm] = useState('')
  const [metres, setMetres] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [voices, setVoices] = useState<VoiceInfo[]>([])
  const [voice, setVoice] = useState('')
  const [speed, setSpeed] = useState(0.9)
  const [latin, setLatin] = useState(true)
  /** correcting readings: a click on a word opens it, instead of playing its bait */
  const [fixing, setFixing] = useState(false)
  const [picked, setPicked] = useState<Picked | null>(null)
  const [note, setNote] = useState('')
  const player = usePlayer(result, voice, speed)
  const root = useRef<HTMLDivElement>(null)
  const baitRows = useRef<(HTMLDivElement | null)[]>([])
  const rtl = lang === 'fa'

  useEffect(() => {
    const load = (): void =>
      void window.api.voices().then((v) => {
        setVoices(v)
        // a trained Dari voice is preferred to the ready-made stand-in
        setVoice((current) => (v.some((x) => x.id === current) ? current : ((v.find((x) => x.kind === 'dari') ?? v[0])?.id ?? '')))
      })
    load()
    void window.api.metres().then(setMetres)
    window.addEventListener('voices-changed', load)
    if (SAMPLES[sample]) void prepare(SAMPLES[sample].text, {}, '')
    return () => window.removeEventListener('voices-changed', load)
  }, [])

  // keyboard: Space plays and pauses, the arrows go to the next and previous bait
  const keys = useRef<(e: KeyboardEvent) => void>(() => undefined)
  keys.current = (e) => {
    const typing = e.target instanceof Element && e.target.closest('input, textarea, select')
    if (view !== 'read' || picked || !root.current?.offsetParent || typing) return
    const forward = rtl ? 'ArrowLeft' : 'ArrowRight'
    const back = rtl ? 'ArrowRight' : 'ArrowLeft'
    if (e.code === 'Space') player.toggle()
    else if (e.code === forward) player.next()
    else if (e.code === back) player.previous()
    else if (e.code === 'Home') player.play(0)
    else return
    e.preventDefault()
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => keys.current(e)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // keep the bait being read in sight
  useEffect(() => {
    if (player.playing) baitRows.current[player.bait]?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [player.bait, player.playing])

  async function prepare(source: string, withPins: Record<string, string>, withRhythm = rhythm) {
    if (!source.trim()) return
    setBusy(true)
    setNote('')
    try {
      setResult(await window.api.recite(source, withPins, withRhythm || undefined))
      setPins(withPins)
      setRhythm(withRhythm)
      setView('read')
      remember(source)
    } finally {
      setBusy(false)
    }
  }

  async function pasteFromClipboard() {
    try {
      const clip = await navigator.clipboard.readText()
      if (clip.trim()) setText(clip)
    } catch {
      // the clipboard could not be read: Ctrl+V in the box still works
    }
  }

  async function save() {
    if (!result || !voice) return
    setBusy(true)
    try {
      const spoken = await window.api.speak(toSpeakLines(result), voice, speed)
      const file = await window.api.saveWav(spoken.wav)
      if (file) setNote(`${t(lang, 'saved')}: ${file}`)
    } finally {
      setBusy(false)
    }
  }

  function open(row: number, hem: number, word: number, data: WordResult) {
    player.pause()
    setPicked({ row, hem, word, data })
  }

  /** a reading chosen in the word editor; `always` keeps it (without the ezafe, which depends on the line) for this word everywhere */
  async function apply(pron: string, base: string, always: boolean) {
    if (!picked) return
    const key = `${picked.row}.${picked.hem}.${picked.word}`
    setPicked(null)
    if (always) await window.api.saveWord(stripHarakat(picked.data.text), base)
    void prepare(text, { ...pins, [key]: pron })
  }

  /** a click on the timeline: that bait, from the point clicked */
  function seek(bait: number, e: MouseEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const share = Math.min(1, Math.max(0, (rtl ? box.right - e.clientX : e.clientX - box.left) / box.width))
    player.play(bait, share * player.lengths[bait])
  }

  if (view === 'write' || !result) {
    return (
      <div className="recite" ref={root}>
        <section className="composer">
          <h2>{t(lang, 'composeTitle')}</h2>
          <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder={t(lang, 'pasteHere')} dir="rtl" spellCheck={false} autoFocus />
          <div className="bar">
            <button className="primary large" disabled={busy || !text.trim()} onClick={() => prepare(text, {}, '')}>
              {busy ? <Spinner /> : <PlayIcon size={18} />} {t(lang, 'read')}
            </button>
            <button onClick={pasteFromClipboard}>
              <PasteIcon /> {t(lang, 'pasteClipboard')}
            </button>
            <select value="" onChange={(e) => e.target.value && setText(SAMPLES[e.target.value].text)} aria-label={t(lang, 'examples')}>
              <option value="">{t(lang, 'examples')}…</option>
              {Object.entries(SAMPLES).map(([id, s]) => (
                <option key={id} value={id}>
                  {t(lang, s.label)}
                </option>
              ))}
            </select>
            {result && (
              <button className="ghost" onClick={() => setView('read')}>
                {t(lang, 'backToPoem')}
              </button>
            )}
          </div>
        </section>
      </div>
    )
  }

  const placeholder = voices.find((v) => v.id === voice)?.kind === 'placeholder'
  const titleParts = result.title?.split(' » ') ?? []
  const elapsed = player.lengths.slice(0, Math.max(0, player.bait)).reduce((a, b) => a + b, 0) + (player.bait >= 0 ? player.time : 0)
  const total = player.lengths.reduce((a, b) => a + b, 0)
  const rough = player.estimated.some(Boolean)
  const found = result.metre?.split('(')[0].trim()
  const number = (n: number): string => n.toLocaleString(rtl ? 'fa-IR' : 'en')
  let lineNo = -1

  return (
    <div className="recite reading" ref={root}>
      <header className="poemhead">
        <div className="titles">
          <h2>{titleParts.length ? titleParts[titleParts.length - 1] : t(lang, 'notInLibrary')}</h2>
          <p className="dim">{titleParts.length ? titleParts.slice(0, -1).join(' · ') : t(lang, result.metreFrom === 'none' ? 'metreUnknown' : 'detectedHint')}</p>
        </div>
        <div className="tools">
          <div className="seg" role="radiogroup">
            <button role="radio" aria-checked={!fixing} className={fixing ? '' : 'on'} onClick={() => setFixing(false)}>
              <PlayIcon size={15} /> {t(lang, 'listenMode')}
            </button>
            <button role="radio" aria-checked={fixing} className={fixing ? 'on' : ''} onClick={() => setFixing(true)}>
              <EditIcon /> {t(lang, 'fixMode')}
            </button>
          </div>
          <label className="check">
            <input type="checkbox" checked={latin} onChange={(e) => setLatin(e.target.checked)} />
            {t(lang, 'latin')}
          </label>
          <button onClick={() => (player.pause(), setView('write'))}>{t(lang, 'editText')}</button>
        </div>
      </header>

      <div className="metreline">
        <label>
          <span className="dim">{t(lang, 'metre')}</span>
          <select className="metre" value={rhythm} disabled={busy} onChange={(e) => prepare(text, pins, e.target.value)}>
            <option value="">
              {t(lang, 'metreAuto')}
              {found ? ` — ${found}` : ` — ${t(lang, 'metreUnknown')}`}
            </option>
            {metres.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
        {result.metreFrom !== 'none' && <span className="chip">{t(lang, result.metreFrom === 'library' ? 'fromLibrary' : result.metreFrom)}</span>}
        <span className={result.fitted === result.total ? 'chip good' : 'chip warn'}>
          <span className="num">
            {number(result.fitted)}/{number(result.total)}
          </span>{' '}
          {t(lang, 'linesFit')}
        </span>
      </div>

      <p className="hint">
        {fixing ? t(lang, 'fixHint') : t(lang, 'listenHint')}
        {placeholder && ` ${t(lang, 'placeholderVoice')}`}
      </p>
      {result.metreFrom === 'none' && <p className="note bad">{t(lang, 'noMetreHint')}</p>}
      {note && <p className="note">{note}</p>}

      <article className={`poem${fixing ? ' fixing' : ''}`} dir="rtl">
        {result.rows.map((row, r) => (
          <div
            key={r}
            ref={(el) => {
              baitRows.current[r] = el
            }}
            className={`bait${r === player.bait ? ' now' : ''}`}
            onClick={() => !fixing && player.play(r)}
          >
            <button
              className="baitnum"
              title={t(lang, 'playFromHere')}
              onClick={(e) => {
                e.stopPropagation()
                if (r === player.bait && player.playing) player.pause()
                else player.play(r)
              }}
            >
              {r === player.bait && player.loading ? (
                <Spinner />
              ) : r === player.bait && player.playing ? (
                <PauseIcon size={14} />
              ) : (
                <>
                  <span className="n">{number(r + 1)}</span>
                  <span className="go">
                    <PlayIcon size={14} />
                  </span>
                </>
              )}
            </button>
            <div className="misras">
              {row.map((line, h) => {
                lineNo++
                let w = -1
                return (
                  <div key={h} className={`misra${lineNo === player.line ? ' speaking' : ''}${line.fits ? '' : ' off'}`}>
                    {line.words.map((word, i) => {
                      if (word.kind === 'punct') return <span key={i} className="punct">{word.text}</span>
                      const index = ++w
                      const body = (
                        <>
                          <span className="script">{word.marked}</span>
                          {latin && <span className="latin" dir="ltr">{toLatin(word.pron)}</span>}
                        </>
                      )
                      return fixing ? (
                        <button key={i} className={`word${word.uncertain ? ' unsure' : ''}`} title={word.gloss} onClick={() => open(r, h, index, word)}>
                          {body}
                        </button>
                      ) : (
                        <span
                          key={i}
                          className={`word${word.uncertain ? ' unsure' : ''}`}
                          title={word.gloss}
                          onDoubleClick={(e) => {
                            e.stopPropagation()
                            open(r, h, index, word)
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault()
                            open(r, h, index, word)
                          }}
                        >
                          {body}
                        </span>
                      )
                    })}
                  </div>
                )
              })}
            </div>
          </div>
        ))}
      </article>

      <footer className="player">
        <div className="transport">
          <button className="round" onClick={player.previous} disabled={!voice} title={t(lang, 'previousBait')} aria-label={t(lang, 'previousBait')}>
            <PreviousIcon />
          </button>
          <button className="round big" onClick={player.toggle} disabled={!voice} title={t(lang, 'playPause')} aria-label={t(lang, 'playPause')}>
            {player.loading ? <Spinner /> : player.playing ? <PauseIcon size={22} /> : <PlayIcon size={22} />}
          </button>
          <button className="round" onClick={player.next} disabled={!voice} title={t(lang, 'nextBait')} aria-label={t(lang, 'nextBait')}>
            <NextIcon />
          </button>
        </div>
        <div className="progress">
          <div className="where">
            <span>
              {t(lang, 'bait')} {number(Math.max(1, player.bait + 1))} / {number(player.lengths.length)}
            </span>
            <span className="num">
              {clock(elapsed)} / {rough ? '≈' : ''}
              {clock(total)}
            </span>
          </div>
          <div className="timeline">
            {player.lengths.map((len, i) => (
              <div key={i} className={`piece${i === player.bait ? ' now' : ''}`} style={{ flexGrow: len }} title={`${t(lang, 'bait')} ${number(i + 1)}`} onClick={(e) => seek(i, e)}>
                <div className="fill" style={{ width: i < player.bait ? '100%' : i === player.bait ? `${Math.min(100, (100 * player.time) / Math.max(len, 0.01))}%` : '0%' }} />
              </div>
            ))}
          </div>
          {player.error && <span className="note bad">{t(lang, 'error')}: {player.error}</span>}
        </div>
        <div className="settings">
          <select dir="ltr" value={speed} onChange={(e) => setSpeed(Number(e.target.value))} title={t(lang, 'speed')} aria-label={t(lang, 'speed')}>
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s}×
              </option>
            ))}
          </select>
          <select value={voice} onChange={(e) => setVoice(e.target.value)} title={t(lang, 'voice')} aria-label={t(lang, 'voice')}>
            {voices.map((v) => (
              <option key={v.id} value={v.id}>
                {v.id}
              </option>
            ))}
          </select>
          <button className="round" disabled={busy || !voice} onClick={save} title={t(lang, 'saveWav')} aria-label={t(lang, 'saveWav')}>
            {busy ? <Spinner /> : <SaveIcon />}
          </button>
        </div>
      </footer>

      {picked && (
        <WordEditor
          lang={lang}
          word={picked.data}
          onApply={apply}
          onPlay={() => {
            const row = picked.row
            setPicked(null)
            player.play(row)
          }}
          onClose={() => setPicked(null)}
        />
      )}
    </div>
  )
}
