import { useState } from 'react'
import { t, type Lang } from './i18n'
import { Recite } from './Recite'
import { TABS, Train, type TrainTab } from './Train'

// ?view=… opens a given screen (used when taking pictures of the app); the old names of the
// library's parts open the library
const view = new URLSearchParams(location.search).get('view') ?? ''
const trainView = (['sounds', 'dictionary'].includes(view) ? 'library' : view) as TrainTab

export function App() {
  const [lang, setLang] = useState<Lang>('fa')
  const [part, setPart] = useState<'recite' | 'train'>(TABS.includes(trainView) ? 'train' : 'recite')

  return (
    <div className="app" dir={lang === 'fa' ? 'rtl' : 'ltr'} lang={lang}>
      <header className="top">
        <h1>{t(lang, 'appName')}</h1>
        <nav className="switch" role="tablist">
          {(['recite', 'train'] as const).map((p) => (
            <button key={p} role="tab" aria-selected={part === p} className={part === p ? 'on' : ''} onClick={() => setPart(p)}>
              {t(lang, p)}
            </button>
          ))}
        </nav>
        <button className="ghost" onClick={() => setLang(lang === 'fa' ? 'en' : 'fa')}>
          {lang === 'fa' ? 'English' : 'فارسی'}
        </button>
      </header>
      {/* both parts stay mounted, so a poem being read is not lost when looking at the other part */}
      <main hidden={part !== 'recite'}>
        <Recite lang={lang} sample={view} />
      </main>
      <main hidden={part !== 'train'}>
        <Train lang={lang} first={TABS.includes(trainView) ? trainView : 'library'} />
      </main>
    </div>
  )
}
