/**
 * Change how one word is read: pick another reading, or set its vowel marks letter by letter in
 * Persian script, with or without an ezafe. Works for every word, sure or not.
 */
import { useMemo, useState } from 'react'
import { HAMZA_ABOVE, KASRA, stripHarakat } from '@core/normalize'
import { fromTyped, invalidSounds, isVowel, toLatin } from '@core/sounds'
import { letterChoices, letterParts, markUp, type LetterPart } from '@core/spell'
import type { WordResult } from '@core/vocalize'
import { t, type Lang } from './i18n'
import { PlayIcon } from './icons'

/** A reading with an ezafe, the way the engine forms it. */
export function withEzafe(base: string): string {
  if (!base || !isVowel(base[base.length - 1])) return base + 'i'
  if (/[iu]$/.test(base)) return base
  return base + 'yi'
}

/** The word written with the vowel marks of a reading, and the ezafe mark when there is one. */
function written(bare: string, base: string, ezafe: boolean): string {
  const mark = !ezafe ? '' : bare.endsWith('ه') && base.endsWith('a') ? HAMZA_ABOVE : KASRA
  return markUp(bare, base) + mark
}

const VOWEL_MARK: Record<string, string> = { '': 'ـْ', a: 'ـَ', i: 'ـِ', u: 'ـُ' }

export function WordEditor({
  lang,
  word,
  onApply,
  onPlay,
  onClose
}: {
  lang: Lang
  word: WordResult
  /** use this reading here; `always` also keeps the reading (without its ezafe) for this word everywhere */
  onApply: (pron: string, base: string, always: boolean) => void
  onPlay: () => void
  onClose: () => void
}) {
  const bare = stripHarakat(word.text).replace(/ٔ$/, '')
  const choices = useMemo(() => letterChoices(bare), [bare])
  const [base, setBase] = useState(word.base)
  const [ezafe, setEzafe] = useState(word.ezafe)
  const [typed, setTyped] = useState('')
  // the letters as the current reading uses them; a reading the spelling cannot give has none
  const parts = useMemo(() => letterParts(bare, base), [bare, base])
  const pron = ezafe ? withEzafe(base) : base
  const custom = fromTyped(typed)
  const bad = invalidSounds(custom)

  function setPart(i: number, change: Partial<LetterPart>) {
    if (!parts) return
    const next = parts.map((p, k) => (k === i ? { ...p, ...change } : p))
    // a silent ه is the a itself: the letter before it then has no vowel of its own
    if (next[i].ch === 'ه' && next[i].sound === 'a' && i > 0) next[i - 1] = { ...next[i - 1], vowel: '' }
    setBase(next.map((p) => p.sound + p.vowel).join(''))
  }

  const seen = new Set<string>()
  const others = [{ pron: word.pron, base: word.base, ezafe: word.ezafe, gloss: word.gloss }, ...word.options].filter((o) => !seen.has(o.pron) && seen.add(o.pron))

  return (
    <div className="veil" onClick={onClose}>
      <div className="card editor" onClick={(e) => e.stopPropagation()}>
        <div className="preview">
          <span className="script big">{written(bare, base, ezafe)}</span>
          <span className="latin" dir="ltr">
            {toLatin(pron)}
          </span>
        </div>
        {word.gloss && (
          <p className="gloss" dir="ltr">
            {word.gloss}
          </p>
        )}

        <h4>{t(lang, 'marksTitle')}</h4>
        {parts ? (
          <div className="letters" dir="rtl">
            {parts.map((p, i) => {
              const choice = choices[i]
              const sound = choice?.sounds.find((s) => s.s === p.sound)
              const vowels = sound?.vowels ?? ['']
              return (
                <div key={i} className="letter">
                  <span className="glyph">{p.ch}</span>
                  {choice && choice.sounds.length > 1 && (
                    <div className="soundpick" dir="ltr">
                      {choice.sounds.map((s) => (
                        <button key={s.s} className={s.s === p.sound ? 'on' : ''} onClick={() => setPart(i, { sound: s.s, vowel: s.vowels.includes(p.vowel) ? p.vowel : '' })} title={s.s ? toLatin(s.s) : t(lang, 'silent')}>
                          {s.s ? toLatin(s.s) : '∅'}
                        </button>
                      ))}
                    </div>
                  )}
                  {vowels.length > 1 && (
                    <div className="vowelpick">
                      {vowels.map((v) => (
                        <button key={v} className={v === p.vowel ? 'on' : ''} onClick={() => setPart(i, { vowel: v })} title={v ? toLatin(v) : t(lang, 'noVowel')}>
                          {VOWEL_MARK[v]}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        ) : (
          <p className="hint">{t(lang, 'marksUnavailable')}</p>
        )}
        <label className="check">
          <input type="checkbox" checked={ezafe} onChange={(e) => setEzafe(e.target.checked)} />
          {t(lang, 'withEzafe')}
        </label>

        {others.length > 1 && (
          <>
            <h4>{t(lang, 'otherReadings')}</h4>
            <div className="choices">
              {others.map((o) => (
                <button
                  key={o.pron}
                  className={o.pron === pron ? 'on' : ''}
                  onClick={() => {
                    setBase(o.base)
                    setEzafe(o.ezafe)
                  }}
                >
                  <span className="script">{written(bare, o.base, o.ezafe)}</span>
                  <span className="latin" dir="ltr">
                    {toLatin(o.pron)}
                  </span>
                </button>
              ))}
            </div>
          </>
        )}

        <details className="typed">
          <summary>{t(lang, 'typeReading')}</summary>
          <div className="bar">
            <input dir="ltr" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="xudAwand" />
            <button
              disabled={!custom || bad.length > 0}
              onClick={() => {
                setBase(custom)
                setEzafe(false)
              }}
            >
              {t(lang, 'useTyped')}
            </button>
          </div>
          {typed && (
            <p className={bad.length ? 'note bad' : 'note'} dir="ltr">
              {bad.length ? `${t(lang, 'invalid')} ${bad.join(' ')}` : toLatin(custom)}
            </p>
          )}
        </details>

        <div className="bar actions">
          <button onClick={() => onApply(pron, base, false)}>{t(lang, 'useHere')}</button>
          <button className="primary" onClick={() => onApply(pron, base, true)}>
            {t(lang, 'remember')}
          </button>
          <button className="ghost" onClick={onPlay}>
            <PlayIcon size={15} /> {t(lang, 'playFromHere')}
          </button>
        </div>
      </div>
    </div>
  )
}
