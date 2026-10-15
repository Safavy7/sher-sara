/**
 * Microphone capture, run on the audio thread. It hands every sample to the page in batches, with the
 * level for the meter. The page may be busy drawing; its messages simply wait in line, so no sound is
 * lost. (The older ScriptProcessor ran on the page's own thread and dropped whole blocks when the page
 * was busy, which put small breaks into the recordings.)
 */
const BATCH = 2048

class Recorder extends AudioWorkletProcessor {
  constructor() {
    super()
    this.fresh()
  }

  fresh() {
    this.batch = new Float32Array(BATCH)
    this.filled = 0
    this.power = 0
  }

  process(inputs) {
    const channel = inputs[0] && inputs[0][0]
    if (!channel) return true
    for (let i = 0; i < channel.length; i++) {
      const x = channel[i]
      this.batch[this.filled++] = x
      this.power += x * x
      if (this.filled === BATCH) {
        const level = Math.sqrt(this.power / BATCH)
        this.port.postMessage({ samples: this.batch, level }, [this.batch.buffer])
        this.fresh()
      }
    }
    return true
  }
}

registerProcessor('recorder', Recorder)
