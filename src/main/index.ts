import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Clip, FetchProgress, GanjoorPoet, SpeakLine, Stats } from '@core/api'
import { fetchPoems, listPoems, listPoets, listSections, type LibPoem } from '@core/ganjoor'
import { Engine } from './engine'
import { Studio } from './studio'
import { Trainer } from './trainer'
import { Voices } from './voice'

// In development the data folder sits in the project; SHERSARA_DATA points somewhere else if needed.
const dataDir = process.env.SHERSARA_DATA ?? join(app.getAppPath(), 'data')
let engine: Engine
let voices: Voices
let studio: Studio
let trainer: Trainer
let win: BrowserWindow | null = null

function handlers(): void {
  ipcMain.handle('recite', (_e, text: string, pins: Record<string, string>, rhythm?: string) => engine.recite(text, pins, rhythm))
  ipcMain.handle('metres', () => engine.metreNames())
  ipcMain.handle('speak', async (_e, lines: SpeakLine[], voice: string, speed: number) => (await voices.get(voice)).speak(lines, speed))
  ipcMain.handle('voices', () => voices.infos())
  ipcMain.handle('saveWav', async (_e, wav: Uint8Array) => {
    const { filePath } = await dialog.showSaveDialog({ defaultPath: 'sher.wav', filters: [{ name: 'WAV', extensions: ['wav'] }] })
    if (!filePath) return null
    writeFileSync(filePath, wav)
    return filePath
  })
  ipcMain.handle('userWords', () => engine.userWords())
  ipcMain.handle('saveWord', (_e, word: string, pron: string) => engine.saveWord(word, pron))
  ipcMain.handle('removeWord', (_e, word: string) => engine.saveWord(word))
  ipcMain.handle('stats', (): Stats => ({
    words: engine.lexicon.size,
    poems: engine.library.poems.length,
    verses: engine.library.verseCount,
    userWords: engine.userWords().length,
    works: engine.works
  }))
  ipcMain.handle('lookupWord', (_e, word: string) => engine.lookup(word))
  ipcMain.handle('ganjoorPoets', () => poets())
  ipcMain.handle('ganjoorSections', (_e, url: string) => listSections(url))
  ipcMain.handle('report', () => engine.report())
  ipcMain.handle('studio', () => studio.state())
  ipcMain.handle('saveClip', (_e, clip: Clip, wav: Uint8Array) => studio.saveClip(clip, wav))
  // training runs for a long time: start it and report through trainStatus events
  ipcMain.handle('trainStart', (_e, name: string, epochs: number) => void trainer.start(name, epochs))
  ipcMain.handle('trainStop', () => trainer.stop())
  ipcMain.handle('trainStatus', () => trainer.current)
  // only poems not yet on this computer are fetched: fetching a kept section again just looks for new ones
  ipcMain.handle('fetchSection', async (_e, section: string, name: string) => {
    const send = (p: FetchProgress): void => win?.webContents.send('fetchProgress', p)
    section = section.replace(/^\/+|\/+$/g, '')
    try {
      send({ section, done: 0, total: 0, finished: false })
      const refs = await listPoems('/' + section)
      const kept = engine.sectionPoems(name)
      const fresh: LibPoem[] = []
      await fetchPoems(refs, engine.poemIds(), (poem, done, total) => {
        fresh.push(poem)
        if (done % 10 === 0 || done === total) send({ section, done, total, finished: false })
      })
      const order = new Map(refs.map((r, i) => [r.id, i]))
      const poems = [...kept, ...fresh].sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
      if (poems.length) {
        engine.saveSection(name, poems, section)
        engine.reloadLibrary()
      }
      send({ section, done: fresh.length, total: fresh.length, added: fresh.length, finished: true })
    } catch (err) {
      send({ section, done: 0, total: 0, finished: true, error: err instanceof Error ? err.message : String(err) })
    }
  })
}

/** Ganjoor's list of poets, kept in data/ganjoor and asked for again once a month. */
async function poets(): Promise<GanjoorPoet[]> {
  const file = join(dataDir, 'ganjoor', 'poets.json')
  const fresh = existsSync(file) && Date.now() - statSync(file).mtimeMs < 30 * 24 * 3600 * 1000
  if (fresh) return JSON.parse(readFileSync(file, 'utf8')) as GanjoorPoet[]
  try {
    const list = await listPoets()
    mkdirSync(join(dataDir, 'ganjoor'), { recursive: true })
    writeFileSync(file, JSON.stringify(list), 'utf8')
    return list
  } catch (err) {
    // offline: an old list is better than none
    if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')) as GanjoorPoet[]
    throw err
  }
}

function createWindow(): void {
  win = new BrowserWindow({
    width: 1240,
    height: 860,
    minWidth: 860,
    minHeight: 600,
    backgroundColor: '#f6f1e7',
    autoHideMenuBar: true,
    icon: join(app.getAppPath(), 'resources/icon.png'),
    webPreferences: { preload: join(__dirname, '../preload/index.js') }
  })
  // SHERSARA_VIEW opens a given screen with sample text; SHERSARA_CAPTURE saves a picture of it and quits.
  const query = process.env.SHERSARA_VIEW ? { view: process.env.SHERSARA_VIEW } : undefined
  if (process.env.ELECTRON_RENDERER_URL) win.loadURL(process.env.ELECTRON_RENDERER_URL + (query ? `?view=${query.view}` : ''))
  else win.loadFile(join(__dirname, '../renderer/index.html'), { query })
  const capture = process.env.SHERSARA_CAPTURE
  // pictures and test runs make no sound
  if (capture || process.env.SHERSARA_MUTE) win.webContents.setAudioMuted(true)
  if (capture) {
    // what the page reports goes to the terminal, to see why a picture looks wrong
    win.webContents.on('console-message', (e) => console.log(`[page] ${e.message}`))
    win.webContents.once('did-finish-load', async () => {
      // the first frames may not be ready to copy yet: try a few times, then quit either way
      for (let attempt = 0; attempt < 6; attempt++) {
        await new Promise((r) => setTimeout(r, attempt === 0 ? Number(process.env.SHERSARA_CAPTURE_WAIT) || 3500 : 1000))
        try {
          const image = await win!.webContents.capturePage()
          writeFileSync(capture, image.toPNG())
          break
        } catch {
          // not painted yet
        }
      }
      app.quit()
    })
  }
}

app.whenReady().then(() => {
  engine = new Engine(dataDir)
  voices = new Voices(join(dataDir, 'voices'))
  studio = new Studio(dataDir, engine)
  trainer = new Trainer(app.getAppPath(), dataDir, studio, (s) => {
    // a voice trained again under the same name must be read from disk again
    if (s.state === 'done') voices.forget(s.voice)
    win?.webContents.send('trainStatus', s)
  })
  handlers()
  createWindow()
})

app.on('window-all-closed', () => app.quit())
