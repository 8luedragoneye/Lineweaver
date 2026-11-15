import * as Tone from 'tone'
import { audioEngine } from './engine'
import { hzToMidi, readPitch, rootMeanSquare } from './pitch'
import type { SungFrame } from './sing'

const COUNT_IN_BEATS = 4
const HOP_MS = 32
const CLARITY = 0.85

export async function recordLine(opts: {
  bpm: number
  untilBeat: number | null
  signal: AbortSignal
  onArmed: (startAt: number) => void
  onDownbeat: () => void
  onPitch: (midi: number | null) => void
}): Promise<SungFrame[]> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new DOMException('Microphone unavailable', 'NotFoundError')
  }

  let stream: MediaStream | null = null
  let source: MediaStreamAudioSourceNode | null = null
  let clickBus: Tone.Gain | null = null
  let closed = false
  let timer = 0
  let clicks: Tone.Synth | null = null
  const frames: SungFrame[] = []

  const stopMic = (next: MediaStream | null) => {
    if (closed && next) next.getTracks().forEach((track) => track.stop())
  }

  try {
    const pending = navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 1,
      },
    })
    pending.then(stopMic, () => undefined)

    await audioEngine.ensureStarted()
    stream = await pending
    if (opts.signal.aborted) throw abortError()

    const ctx = Tone.getContext().rawContext as AudioContext
    source = ctx.createMediaStreamSource(stream)
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 2048
    analyser.smoothingTimeConstant = 0
    source.connect(analyser)

    const beatSec = 60 / opts.bpm
    const t0 = Tone.now() + 0.08
    clickBus = new Tone.Gain(1).toDestination()
    clicks = new Tone.Synth({
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.02 },
      volume: -14,
    }).connect(clickBus)
    for (let i = 0; i < COUNT_IN_BEATS; i++) {
      const last = i === COUNT_IN_BEATS - 1
      clicks.triggerAttackRelease(last ? 'A5' : 'E5', 0.04, t0 + i * beatSec, last ? 0.95 : 0.55)
    }
    const startAt = t0 + COUNT_IN_BEATS * beatSec
    opts.onArmed(startAt)
    await waitUntil(startAt, opts.signal)
    opts.onDownbeat()

    const buf = new Float32Array(analyser.fftSize)
    await new Promise<void>((resolve) => {
      let settled = false
      const finish = () => {
        if (settled) return
        settled = true
        if (timer) window.clearInterval(timer)
        opts.signal.removeEventListener('abort', finish)
        resolve()
      }
      opts.signal.addEventListener('abort', finish)
      if (opts.signal.aborted) {
        finish()
        return
      }
      timer = window.setInterval(() => {
        const beat = audioEngine.getPositionBeats()
        if (opts.untilBeat != null && beat >= opts.untilBeat) {
          finish()
          return
        }
        analyser.getFloatTimeDomainData(buf)
        const rms = rootMeanSquare(buf)
        const reading = readPitch(buf, ctx.sampleRate)
        const midi = reading && rms >= 0.008 && reading.clarity >= CLARITY ? hzToMidi(reading.hz) : null
        frames.push({ beat, midi, rms })
        opts.onPitch(midi)
      }, HOP_MS)
    })

    return frames
  } finally {
    closed = true
    if (timer) window.clearInterval(timer)
    stream?.getTracks().forEach((track) => track.stop())
    source?.disconnect()
    if (clickBus) {
      clickBus.gain.cancelScheduledValues(Tone.now())
      clickBus.gain.value = 0
      clickBus.dispose()
    }
    clicks?.dispose()
  }
}

function waitUntil(audioTime: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (signal.aborted) {
        reject(abortError())
        return
      }
      if (Tone.now() >= audioTime) {
        resolve()
        return
      }
      requestAnimationFrame(tick)
    }
    tick()
  })
}

function abortError(): DOMException {
  return new DOMException('Aborted', 'AbortError')
}
