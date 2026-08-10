import * as Tone from 'tone'
import type { Piece, Track } from '../types/piece'
import { pieceLengthBeats } from '../types/piece'

type SynthLike = Tone.Synth | Tone.FMSynth | Tone.AMSynth

const OSC_PRESETS: Array<(volume: Tone.Volume) => SynthLike> = [
  (volume) =>
    new Tone.Synth({
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.01, decay: 0.1, sustain: 0.4, release: 0.2 },
    }).connect(volume),
  (volume) =>
    new Tone.FMSynth({
      harmonicity: 2,
      modulationIndex: 1.5,
      envelope: { attack: 0.02, decay: 0.15, sustain: 0.3, release: 0.3 },
    }).connect(volume),
  (volume) =>
    new Tone.AMSynth({
      harmonicity: 1.5,
      envelope: { attack: 0.01, decay: 0.2, sustain: 0.35, release: 0.25 },
    }).connect(volume),
]

function trackAudible(track: Track, anySolo: boolean): boolean {
  if (anySolo) return track.solo
  return !track.muted
}

class AudioEngine {
  private parts: Tone.Part[] = []
  private synths: SynthLike[] = []
  private volumes: Tone.Volume[] = []
  private master = new Tone.Volume(-4).toDestination()
  private loadedLengthBeats = 8
  private loadedBpm = 96

  async ensureStarted(): Promise<void> {
    await Tone.start()
  }

  get playing(): boolean {
    return Tone.getTransport().state === 'started'
  }

  getPositionBeats(): number {
    const seconds = Tone.getTransport().seconds
    const beatSec = 60 / this.loadedBpm
    if (beatSec <= 0) return 0
    const beats = seconds / beatSec
    const loop = this.loadedLengthBeats
    if (loop <= 0) return 0
    return ((beats % loop) + loop) % loop
  }

  loadPiece(piece: Piece): void {
    this.disposeParts()

    const transport = Tone.getTransport()
    this.loadedBpm = piece.bpm
    this.loadedLengthBeats = pieceLengthBeats(piece)
    transport.bpm.value = piece.bpm
    transport.loop = true
    transport.loopStart = 0
    transport.loopEnd = this.loadedLengthBeats * (60 / piece.bpm)

    const anySolo = piece.tracks.some((t) => t.solo)
    const beatSec = 60 / piece.bpm

    piece.tracks.forEach((track, index) => {
      const volume = this.volumes[index] ?? new Tone.Volume(0).connect(this.master)
      this.volumes[index] = volume
      volume.mute = !trackAudible(track, anySolo)

      let synth = this.synths[index]
      if (!synth) {
        const create = OSC_PRESETS[index % OSC_PRESETS.length]
        synth = create(volume)
        this.synths[index] = synth
      }

      const events = track.notes.map((note) => ({
        time: note.start * beatSec,
        pitch: note.pitch,
        duration: Math.max(0.05, note.duration * beatSec),
        velocity: note.velocity,
      }))

      const part = new Tone.Part((time, value) => {
        if (volume.mute) return
        const freq = Tone.Frequency(value.pitch, 'midi').toFrequency()
        synth.triggerAttackRelease(freq, value.duration, time, value.velocity)
      }, events)

      part.start(0)
      this.parts.push(part)
    })

    // Trim unused synths if track count shrank
    while (this.synths.length > piece.tracks.length) {
      const synth = this.synths.pop()
      const volume = this.volumes.pop()
      synth?.dispose()
      volume?.dispose()
    }
  }

  async play(): Promise<void> {
    await this.ensureStarted()
    await Tone.getTransport().start()
  }

  pause(): void {
    Tone.getTransport().pause()
  }

  stop(): void {
    const transport = Tone.getTransport()
    transport.stop()
    transport.position = 0
  }

  setLoop(enabled: boolean): void {
    Tone.getTransport().loop = enabled
  }

  private disposeParts(): void {
    for (const part of this.parts) {
      part.dispose()
    }
    this.parts = []
  }
}

export const audioEngine = new AudioEngine()
