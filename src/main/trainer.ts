/** Run voice training (the hidden Python worker in trainer/) and report its progress. */
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TrainStatus } from '@core/api'
import type { Studio } from './studio'

const MIN_CLIPS = 20

export class Trainer {
  private proc: ChildProcess | null = null
  private status: TrainStatus = { state: 'idle', epoch: 0, epochs: 0, loss: null, message: '', voice: '' }
  private python: string
  private base: string

  constructor(
    private root: string,
    private dataDir: string,
    private studio: Studio,
    private onChange: (s: TrainStatus) => void
  ) {
    this.python = join(root, 'trainer', '.venv', 'Scripts', 'python.exe')
    this.base = join(dataDir, 'training', 'base', 'lessac-medium.ckpt')
  }

  get current(): TrainStatus {
    return this.status
  }

  private set(change: Partial<TrainStatus>): void {
    this.status = { ...this.status, ...change }
    this.onChange(this.status)
  }

  /** Run one of the trainer's scripts, handing each output line to `onLine`. Resolves with its exit code. */
  private run(script: string, args: string[], onLine: (line: string) => void): Promise<number> {
    return new Promise((resolve) => {
      // PYTHONUTF8: the clip list holds sound symbols outside the Windows default code page
      const proc = spawn(this.python, [join(this.root, 'trainer', script), ...args], { cwd: this.root, env: { ...process.env, PYTHONUTF8: '1' } })
      this.proc = proc
      let rest = ''
      const read = (chunk: Buffer): void => {
        const lines = (rest + chunk.toString('utf8')).split(/[\r\n]+/)
        rest = lines.pop() ?? ''
        lines.forEach(onLine)
      }
      proc.stdout.on('data', read)
      proc.stderr.on('data', read)
      proc.on('close', (code) => {
        this.proc = null
        resolve(code ?? 1)
      })
    })
  }

  /** Train `epochs` more passes for the voice `name` (continuing its earlier run if there is one), then export it. */
  async start(name: string, epochs: number): Promise<void> {
    if (this.proc) return
    const voice = name.trim().replace(/[^\w-]+/g, '-') || 'my-voice'
    if (!existsSync(this.python) || !existsSync(this.base)) {
      this.set({ state: 'error', message: 'missingTools', voice })
      return
    }
    const data = this.studio.exportDataset()
    if (data.clips < MIN_CLIPS) {
      this.set({ state: 'error', message: 'tooFewClips', voice })
      return
    }
    const run = join(this.dataDir, 'training', `run-${voice}`)
    this.set({ state: 'training', epoch: 0, epochs, loss: null, message: '', voice })
    let first = -1
    let lastLine = ''
    const trained = await this.run('train.py', ['--csv', data.csv, '--audio', data.audioDir, '--base', this.base, '--out', run, '--epochs', String(epochs), '--name', voice], (line) => {
      const m = /EPOCH (\d+)\/(\d+) val_mel=([\d.]+|nan)/.exec(line)
      if (m) {
        // a continued run counts on from its earlier epochs; show only this session's share
        if (first < 0) first = Number(m[1]) - 1
        this.set({ epoch: Number(m[1]) - first, loss: m[3] === 'nan' ? null : Number(m[3]) })
      } else if (line.trim() && !line.includes('it/s')) lastLine = line.trim().slice(0, 300)
    })
    if (this.status.state === 'stopping') {
      this.set({ state: 'idle', message: 'stopped' })
      return
    }
    if (trained !== 0) {
      this.set({ state: 'error', message: lastLine || `train.py exited with ${trained}` })
      return
    }
    this.set({ state: 'exporting' })
    const exported = await this.run('export.py', ['--run', run, '--voice', join(this.dataDir, 'voices', voice)], (line) => {
      if (line.trim()) lastLine = line.trim().slice(0, 300)
    })
    if (exported !== 0) {
      this.set({ state: 'error', message: lastLine })
      return
    }
    // note what the voice was trained on; reciting uses it to decide whether to say a bait in one breath
    const settings = join(this.dataDir, 'voices', voice, 'voice.onnx.json')
    const config = JSON.parse(readFileSync(settings, 'utf8'))
    writeFileSync(settings, JSON.stringify({ ...config, shersara: { clips: data.clips, baits: data.baits } }, null, 2), 'utf8')
    this.set({ state: 'done', message: '' })
  }

  /** Stop after the current step. The run keeps its last saved epoch and can be continued. */
  stop(): void {
    if (!this.proc) return
    this.set({ state: 'stopping' })
    this.proc.kill()
  }
}
