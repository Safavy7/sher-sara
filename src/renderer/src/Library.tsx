/**
 * Everything the app knows, on one page: the poems kept on this computer, adding more from Ganjoor,
 * the words and how they are read, the Dari sounds, and how well the library is read.
 */
import { useEffect, useMemo, useState } from 'react'
import type { FetchProgress, GanjoorPoet, GanjoorSection, Report, Stats, UserWord, WordLookup, Work } from '@core/api'
import { fromTyped, GLIDES, invalidSounds, SOUNDS, toLatin } from '@core/sounds'
import { t, type Lang, type TextKey } from './i18n'
import { CheckIcon, SearchIcon, Spinner } from './icons'

/** "https://ganjoor.net/bidel/ghazalbi/" → "bidel/ghazalbi"; anything else → "" */
const addressOf = (text: string): string => {
  const s = text
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?ganjoor\.net/i, '')
    .replace(/[?#].*$/, '')
    .replace(/^\/+|\/+$/g, '')
  return /^[a-z0-9-]+(\/[a-z0-9-]+)*$/i.test(s) && (text.includes('/') || /ganjoor/i.test(text)) ? s : ''
}

/** The file a section is kept in. */
const fileFor = (section: string): string => section.replace(/\//g, '-')

export function LibraryPane({ lang }: { lang: Lang }) {
  const [stats, setStats] = useState<Stats | null>(null)
  const [progress, setProgress] = useState<Record<string, FetchProgress>>({})
  const reload = (): void => void window.api.stats().then(setStats)
  useEffect(() => {
    reload()
    return window.api.onFetchProgress((p) => {
      setProgress((all) => ({ ...all, [p.section]: p }))
      if (p.finished) reload()
    })
  }, [])
  const busy = Object.values(progress).some((p) => !p.finished)
  const fetchSection = (section: string): void => {
    setProgress((all) => ({ ...all, [section]: { section, done: 0, total: 0, finished: false } }))
    void window.api.fetchSection(section, fileFor(section))
  }
  const number = (n: number): string => n.toLocaleString(lang === 'fa' ? 'fa-IR' : 'en')

  return (
    <div className="library">
      {stats && (
        <p className="summary">
          {t(lang, 'onComputer')}: <strong>{number(stats.works.length)}</strong> {t(lang, 'worksWord')} · <strong>{number(stats.poems)}</strong> {t(lang, 'poems')} ·{' '}
          <strong>{number(stats.verses)}</strong> {t(lang, 'verses')} · <strong>{number(stats.words)}</strong> {t(lang, 'words')}
        </p>
      )}

      <section>
        <h3>{t(lang, 'worksTitle')}</h3>
        <p className="hint">{t(lang, 'worksIntro')}</p>
        <div className="works">
          {stats?.works.map((w) => (
            <WorkCard key={w.name} lang={lang} work={w} progress={progress[w.section]} busy={busy} onCheck={() => fetchSection(w.section)} number={number} />
          ))}
        </div>
      </section>

      <AddFromGanjoor lang={lang} works={stats?.works ?? []} progress={progress} busy={busy} onAdd={fetchSection} />

      <Words lang={lang} onChange={reload} />

      <details className="more">
        <summary>{t(lang, 'soundsTitle')}</summary>
        <Sounds lang={lang} />
      </details>

      <details className="more">
        <summary>{t(lang, 'checkTitle')}</summary>
        <Check lang={lang} />
      </details>
    </div>
  )
}

function WorkCard({ lang, work, progress, busy, onCheck, number }: { lang: Lang; work: Work; progress?: FetchProgress; busy: boolean; onCheck: () => void; number: (n: number) => string }) {
  const running = progress && !progress.finished
  return (
    <div className="workcard">
      <div className="poet">{work.poet}</div>
      <div className="worktitle">{work.title}</div>
      <div className="dim">
        {number(work.poems)} {t(lang, 'poems')} · {number(work.verses)} {t(lang, 'verses')}
      </div>
      <div className="state">
        {running ? (
          <>
            <Spinner /> {progress.total ? `${number(progress.done)}/${number(progress.total)}` : t(lang, 'working')}
          </>
        ) : progress?.error ? (
          <span className="bad">{t(lang, 'offline')}</span>
        ) : progress?.finished ? (
          <span className="good">
            <CheckIcon /> {progress.added ? `${number(progress.added)} ${t(lang, 'newPoems')}` : t(lang, 'upToDate')}
          </span>
        ) : (
          <span className="good">
            <CheckIcon /> {t(lang, 'kept')}
          </span>
        )}
        <button className="ghost small" disabled={busy} onClick={onCheck}>
          {t(lang, 'checkNew')}
        </button>
      </div>
    </div>
  )
}

function AddFromGanjoor({ lang, works, progress, busy, onAdd }: { lang: Lang; works: Work[]; progress: Record<string, FetchProgress>; busy: boolean; onAdd: (section: string) => void }) {
  const [query, setQuery] = useState('')
  const [poets, setPoets] = useState<GanjoorPoet[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [poet, setPoet] = useState<GanjoorPoet | null>(null)
  const [sections, setSections] = useState<GanjoorSection[] | null>(null)

  function loadPoets(): void {
    if (poets || failed) return
    window.api.ganjoorPoets().then(setPoets, () => setFailed(true))
  }

  async function choose(p: GanjoorPoet) {
    setPoet(p)
    setSections(null)
    try {
      setSections(await window.api.ganjoorSections(p.url))
    } catch {
      setFailed(true)
    }
  }

  const address = addressOf(query)
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q || !poets || address) return []
    return poets.filter((p) => p.name.includes(q) || p.url.includes(q)).slice(0, 14)
  }, [query, poets, address])
  const kept = (section: string): boolean => works.some((w) => w.section === section || section.startsWith(w.section + '/'))

  const sectionRow = (s: GanjoorSection) => {
    const p = progress[s.url]
    return (
      <li key={s.url}>
        <span>{s.title}</span>
        {p && !p.finished ? (
          <span className="dim">
            <Spinner /> {p.total ? `${p.done}/${p.total}` : t(lang, 'working')}
          </span>
        ) : p?.error ? (
          <span className="bad">{t(lang, 'offline')}</span>
        ) : kept(s.url) || p?.finished ? (
          <span className="good">
            <CheckIcon /> {t(lang, 'kept')}
          </span>
        ) : (
          <button disabled={busy} onClick={() => onAdd(s.url)}>
            {t(lang, 'add')}
          </button>
        )}
      </li>
    )
  }

  return (
    <section>
      <h3>{t(lang, 'addTitle')}</h3>
      <p className="hint">{t(lang, 'addIntro')}</p>
      <div className="searchbox">
        <SearchIcon />
        <input
          value={query}
          onFocus={loadPoets}
          onChange={(e) => {
            setQuery(e.target.value)
            setPoet(null)
            loadPoets()
          }}
          placeholder={t(lang, 'searchPoet')}
          spellCheck={false}
        />
      </div>
      {failed && <p className="note bad">{t(lang, 'offline')}</p>}
      {!poets && !failed && query && !address && (
        <p className="hint">
          <Spinner /> {t(lang, 'loadingList')}
        </p>
      )}
      {address && <ul className="list">{sectionRow({ title: address, url: address })}</ul>}
      {!poet && matches.length > 0 && (
        <div className="poets">
          {matches.map((p) => (
            <button key={p.url} onClick={() => choose(p)}>
              {p.name}
            </button>
          ))}
        </div>
      )}
      {!poet && poets && query.trim() && !address && matches.length === 0 && <p className="hint">{t(lang, 'noPoet')}</p>}
      {poet && (
        <div className="poetsections">
          <div className="bar">
            <strong>{poet.name}</strong>
            <button className="ghost small" onClick={() => setPoet(null)}>
              ×
            </button>
          </div>
          {!sections && !failed && (
            <p className="hint">
              <Spinner /> {t(lang, 'loadingList')}
            </p>
          )}
          {sections && (
            <ul className="list">
              {sections.map(sectionRow)}
              {sections.length > 1 && sectionRow({ title: t(lang, 'addAll'), url: poet.url })}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

const SOURCE: Record<string, TextKey> = { user: 'sourceUser', lexicon: 'sourceLexicon', derived: 'sourceDerived', guess: 'sourceGuess' }

function Words({ lang, onChange }: { lang: Lang; onChange: () => void }) {
  const [mine, setMine] = useState<UserWord[]>([])
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<WordLookup | null>(null)
  const [typed, setTyped] = useState('')
  const load = (): void => void window.api.userWords().then(setMine)
  useEffect(load, [])

  // look the word up a moment after typing stops
  useEffect(() => {
    const word = query.trim()
    if (!word || /\s/.test(word)) {
      setFound(null)
      return
    }
    const wait = setTimeout(() => void window.api.lookupWord(word).then(setFound), 250)
    return () => clearTimeout(wait)
  }, [query])

  async function keep(word: string, pron: string) {
    await window.api.saveWord(word, pron)
    setTyped('')
    load()
    onChange()
    setFound(await window.api.lookupWord(word))
  }

  async function forget(word: string) {
    await window.api.removeWord(word)
    load()
    onChange()
    if (found) setFound(await window.api.lookupWord(found.word))
  }

  const custom = fromTyped(typed)
  const bad = invalidSounds(custom)

  return (
    <section>
      <h3>{t(lang, 'wordsTitle')}</h3>
      <p className="hint">{t(lang, 'wordsIntro')}</p>
      <div className="searchbox">
        <SearchIcon />
        <input dir="rtl" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t(lang, 'searchWord')} spellCheck={false} />
      </div>
      {found && (
        <div className="lookup">
          <ul className="list">
            {found.readings.map((r) => (
              <li key={r.pron} className={found.yours === r.pron ? 'chosen' : ''}>
                <span className="latin big" dir="ltr">
                  {toLatin(r.pron)}
                </span>
                <span className="dim" dir="ltr">
                  {r.gloss}
                </span>
                <span className="tag">{found.yours === r.pron ? t(lang, 'yours') : t(lang, SOURCE[r.source] ?? 'sourceGuess')}</span>
                {found.yours !== r.pron && (
                  <button className="small" onClick={() => keep(found.word, r.pron)}>
                    {t(lang, 'keepThis')}
                  </button>
                )}
              </li>
            ))}
          </ul>
          <div className="bar">
            <input dir="ltr" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="xudAwand" />
            <button className="primary" disabled={!custom || bad.length > 0} onClick={() => keep(found.word, custom)}>
              {t(lang, 'remember')}
            </button>
            {typed && (
              <span className={bad.length ? 'note bad' : 'note'} dir="ltr">
                {bad.length ? `${t(lang, 'invalid')} ${bad.join(' ')}` : toLatin(custom)}
              </span>
            )}
          </div>
          <p className="hint">{t(lang, 'typeReading')}</p>
        </div>
      )}
      <h4>
        {t(lang, 'yourWords')} <span className="dim num">({mine.length})</span>
      </h4>
      {mine.length === 0 ? (
        <p className="hint">{t(lang, 'noUserWords')}</p>
      ) : (
        <ul className="list compact">
          {mine.map((w) => (
            <li key={w.word}>
              <span className="script">{w.word}</span>
              <span dir="ltr">{toLatin(w.pron)}</span>
              <button className="ghost small" onClick={() => forget(w.word)}>
                {t(lang, 'remove')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function Sounds({ lang }: { lang: Lang }) {
  const table = (kinds: string[]) => (
    <table>
      <tbody>
        {SOUNDS.filter((s) => kinds.includes(s.kind)).map((s) => (
          <tr key={s.sym}>
            <td className="sym" dir="ltr">
              {s.latin}
            </td>
            <td>{s.kind === 'consonant' ? '' : t(lang, s.kind === 'short' ? 'shortV' : 'longV')}</td>
            <td>{s.letters}</td>
            <td className="script">{s.example[0]}</td>
            <td dir="ltr">{toLatin(s.example[1])}</td>
            <td dir="ltr" className="dim">
              {s.example[2]}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
  return (
    <>
      <p className="hint">{t(lang, 'soundsIntro')}</p>
      <div className="cols">
        <div>
          <h4>{t(lang, 'vowels')}</h4>
          {table(['short', 'long'])}
          <h4>{t(lang, 'glides')}</h4>
          <table>
            <tbody>
              {GLIDES.map((g) => (
                <tr key={g.latin}>
                  <td className="sym" dir="ltr">
                    {g.latin}
                  </td>
                  <td className="script">{g.example[0]}</td>
                  <td dir="ltr">{toLatin(g.example[1])}</td>
                  <td dir="ltr" className="dim">
                    {g.example[2]}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <h4>{t(lang, 'consonants')}</h4>
          {table(['consonant'])}
        </div>
      </div>
    </>
  )
}

function Check({ lang }: { lang: Lang }) {
  const [report, setReport] = useState<Report | null>(null)
  const [busy, setBusy] = useState(false)

  async function check() {
    setBusy(true)
    try {
      setReport(await window.api.report())
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <p className="hint">{t(lang, 'checkIntro')}</p>
      <button className="primary" disabled={busy} onClick={check}>
        {busy ? t(lang, 'working') : t(lang, 'check')}
      </button>
      {report && (
        <>
          <div className="facts">
            <span className="chip good">
              <span className="num">{report.lines ? ((100 * report.fitted) / report.lines).toFixed(1) : '0'}%</span> {t(lang, 'linesFit')}
            </span>
            <span className="chip">
              <span className="num">
                {report.fitted.toLocaleString()}/{report.lines.toLocaleString()}
              </span>
            </span>
          </div>
          <h4>{t(lang, 'unknownWords')}</h4>
          <div className="cloud">
            {report.unknown.map((u) => (
              <span key={u.word} className="chip">
                <span className="script">{u.word}</span> <span className="num">{u.count}</span>
              </span>
            ))}
          </div>
          <h4>{t(lang, 'failingLines')}</h4>
          <ul className="list lines">
            {report.failing.map((f, i) => (
              <li key={i}>
                <span className="script">{f.text}</span>
                <span dir="ltr" className="dim">
                  {f.reading}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}
