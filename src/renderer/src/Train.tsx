import { useState } from 'react'
import { t, type Lang } from './i18n'
import { LibraryPane } from './Library'
import { Record } from './Record'
import { TrainVoice } from './TrainVoice'

export type TrainTab = 'library' | 'record' | 'trainVoice'
export const TABS: TrainTab[] = ['library', 'record', 'trainVoice']

export function Train({ lang, first }: { lang: Lang; first: TrainTab }) {
  const [tab, setTab] = useState<TrainTab>(first)
  return (
    <div className="train">
      <nav className="side">
        {TABS.map((x) => (
          <button key={x} className={tab === x ? 'on' : ''} onClick={() => setTab(x)}>
            {t(lang, x)}
          </button>
        ))}
      </nav>
      <section className="pane">
        {tab === 'library' && <LibraryPane lang={lang} />}
        {tab === 'record' && <Record lang={lang} />}
        {tab === 'trainVoice' && <TrainVoice lang={lang} />}
      </section>
    </div>
  )
}
