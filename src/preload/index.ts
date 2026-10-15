import { contextBridge, ipcRenderer } from 'electron'
import type { Api, FetchProgress, TrainStatus } from '@core/api'

const call =
  (channel: string) =>
  (...args: unknown[]) =>
    ipcRenderer.invoke(channel, ...args)

const api: Api = {
  recite: call('recite'),
  metres: call('metres'),
  speak: call('speak'),
  voices: call('voices'),
  saveWav: call('saveWav'),
  userWords: call('userWords'),
  saveWord: call('saveWord'),
  removeWord: call('removeWord'),
  stats: call('stats'),
  report: call('report'),
  fetchSection: call('fetchSection'),
  ganjoorPoets: call('ganjoorPoets'),
  ganjoorSections: call('ganjoorSections'),
  lookupWord: call('lookupWord'),
  studio: call('studio'),
  saveClip: call('saveClip'),
  trainStart: call('trainStart'),
  trainStop: call('trainStop'),
  trainStatus: call('trainStatus'),
  onTrainStatus(listener) {
    const wrapped = (_e: unknown, s: TrainStatus): void => listener(s)
    ipcRenderer.on('trainStatus', wrapped)
    return () => ipcRenderer.removeListener('trainStatus', wrapped)
  },
  onFetchProgress(listener) {
    const wrapped = (_e: unknown, p: FetchProgress): void => listener(p)
    ipcRenderer.on('fetchProgress', wrapped)
    return () => ipcRenderer.removeListener('fetchProgress', wrapped)
  }
}

contextBridge.exposeInMainWorld('api', api)
