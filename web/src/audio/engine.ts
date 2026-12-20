import * as Tone from 'tone'
import type { Piece, Track } from '../types/piece'
import { pieceLengthBeats } from '../types/piece'
import { normalizeCord, type Cord } from './cord'

export type InstrumentId = 'organ' | 'piano'

type Voice = Tone.Sampler | OrganVoice

const PIANO_BASE_URL = 'https://tonejs.github.io/audio/salamander/'

/** Keep a note off the audio clock's past so a late callback does not click. */
const SCHEDULE_AHEAD = 0.05

/** Salamander grand, one sample every minor third (A, C, D#, F#). */
const PIANO_SAMPLES: Record<string, string> = {
  A0: 'A0.mp3',
  C1: 'C1.mp3',
  'D#1': 'Ds1.mp3',
  'F#1': 'Fs1.mp3',
  A1: 'A1.mp3',
  C2: 'C2.mp3',
  'D#2': 'Ds2.mp3',
  'F#2': 'Fs2.mp3',
  A2: 'A2.mp3',
  C3: 'C3.mp3',
  'D#3': 'Ds3.mp3',
  'F#3': 'Fs3.mp3',
  A3: 'A3.mp3',
  C4: 'C4.mp3',
  'D#4': 'Ds4.mp3',
  'F#4': 'Fs4.mp3',
  A4: 'A4.mp3',
  C5: 'C5.mp3',
  'D#5': 'Ds5.mp3',
  'F#5': 'Fs5.mp3',
  A5: 'A5.mp3',
  C6: 'C6.mp3',
  'D#6': 'Ds6.mp3',
  'F#6': 'Fs6.mp3',
  A6: 'A6.mp3',
  C7: 'C7.mp3',
  'D#7': 'Ds7.mp3',
  'F#7': 'Fs7.mp3',
  A7: 'A7.mp3',
  C8: 'C8.mp3',
}

const ORGAN_ENVELOPE = {
  attack: 0.12,
  attackCurve: 'sine' as const,
  decay: 0.18,
  sustain: 0.9,
  release: 1.05,
  releaseCurve: 'sine' as const,
}

function createOrganPoly(type: 'sine' | 'triangle', volume: number, cutoff: number, detune: number) {
  const poly = new Tone.PolySynth(Tone.MonoSynth, {
    volume,
    detune,
    oscillator: { type },
    envelope: ORGAN_ENVELOPE,
    filter: {
      type: 'lowpass',
      rolloff: -12,
      Q: 0.5,
    },
    filterEnvelope: {
      attack: 0.16,
      decay: 0.25,
      sustain: 0.9,
      release: 0.9,
      baseFrequency: cutoff,
      octaves: 0.4,
    },
  })
  poly.maxPolyphony = 24
  poly.volume.value = -8
  return poly
}

/** Sine plus a quieter triangle, 8 cents sharp, each through its own lowpass. */
class OrganVoice {
  private lead: Tone.PolySynth<Tone.MonoSynth>
  private body: Tone.PolySynth<Tone.MonoSynth>

  constructor(destination: Tone.ToneAudioNode) {
    this.lead = createOrganPoly('sine', -2, 3400, 0)
    this.body = createOrganPoly('triangle', -13, 1900, 8)
    this.lead.connect(destination)
    this.body.connect(destination)
  }

  triggerAttackRelease(note: string, duration: number, time: number, velocity: number): void {
    this.lead.triggerAttackRelease(note, duration, time, velocity)
    this.body.triggerAttackRelease(note, duration, time, velocity)
  }

  triggerAttack(note: string, time: number, velocity: number): void {
    this.lead.triggerAttack(note, time, velocity)
    this.body.triggerAttack(note, time, velocity)
  }

  releaseAll(time?: number): void {
    this.lead.releaseAll(time)
    this.body.releaseAll(time)
  }

  dispose(): void {
    this.lead.dispose()
    this.body.dispose()
  }
}

function scheduleTime(time: number): number {
  return Math.max(time, Tone.immediate() + SCHEDULE_AHEAD)
}

/** Spread notes around the usual 0.8 so softer and louder lines separate. */
function shapeVelocity(velocity: number): number {
  const pivot = 0.8
  const shaped = pivot * (velocity / pivot) ** 1.65
  return Math.min(1, Math.max(0, shaped))
}

function trackAudible(track: Track, anySolo: boolean): boolean {
  if (anySolo) return track.solo
  return !track.muted
}

class AudioEngine {
  private parts: Tone.Part[] = []
  private eq = new Tone.Filter({
    type: 'lowpass',
    frequency: 7200,
    rolloff: -12,
    Q: 0.4,
  })
  /** Headroom before the dry output and the reverb sends. */
  private master = new Tone.Volume(-14)
  private hallSend = new Tone.Volume(-12)
  private roomSend = new Tone.Volume(-16)
  private hall = new Tone.Reverb({ decay: 1.9, preDelay: 0.018, wet: 1 })
  private room = new Tone.Reverb({ decay: 1.3, preDelay: 0.012, wet: 1 })
  private ambience = new Tone.CrossFade(0)
  private chorus = new Tone.Chorus({
    frequency: 0.22,
    delayTime: 2.6,
    depth: 0.14,
    spread: 150,
    wet: 0.22,
  })
  private organ: OrganVoice | null = null
  private piano: Tone.Sampler | null = null
  private pianoLoading: Promise<Tone.Sampler> | null = null
  private instrument: InstrumentId = 'organ'
  private voiceGen = 0
  private loadedLengthBeats = 8
  private loadedBpm = 96
  private connected = false
  private disposed = false
  private cord: Cord | null = null
  private cordWatch = 0
  private onEnded: (() => void) | null = null
  /** Beat clock for a sung take. Independent of the transport wrapping the piece. */
  private take: { originBeat: number; audioTime: number } | null = null
  /** While set, piece reloads must not replace the accompaniment for this take. */
  private takeLock = false
  /** Beat whose tones are held until pause. Transport stays stopped. */
  private heldBeat: number | null = null
  /** Short tone for trying a pitch. Separate from the piece so a drag does not smear. */
  private preview: Tone.PolySynth<Tone.Synth> | null = null
  private previewToken = 0

  constructor() {
    this.chorus.connect(this.eq)
    this.eq.connect(this.master)
    this.master.toDestination()
    this.master.connect(this.hallSend)
    this.master.connect(this.roomSend)
    this.hallSend.connect(this.hall)
    this.roomSend.connect(this.room)
    this.hall.connect(this.ambience.a)
    this.room.connect(this.ambience.b)
    this.ambience.toDestination()
    this.ensureOrgan()
    this.applyAmbience()
  }

  get playing(): boolean {
    return Tone.getTransport().state === 'started'
  }

  private get voice(): Voice | null {
    if (this.instrument === 'piano') return this.piano ?? this.organ
    return this.organ
  }

  isHolding(): boolean {
    return this.heldBeat != null
  }

  async setInstrument(id: InstrumentId): Promise<void> {
    const gen = ++this.voiceGen
    this.heldBeat = null
    this.releaseVoices()
    this.instrument = id

    if (id === 'piano') {
      try {
        await this.ensurePiano()
      } catch {
        if (this.disposed || gen !== this.voiceGen) return
        this.instrument = 'organ'
        this.ensureOrgan()
      }
    } else {
      this.ensureOrgan()
    }

    if (this.disposed || gen !== this.voiceGen) return
    this.applyAmbience()
  }

  getInstrument(): InstrumentId {
    return this.instrument
  }

  async ensureStarted(): Promise<void> {
    await Tone.start()
    if (!this.connected) {
      this.chorus.start()
      this.connected = true
    }
    if (this.instrument === 'piano') {
      try {
        await this.ensurePiano()
      } catch {
        this.instrument = 'organ'
        this.ensureOrgan()
      }
    } else {
      this.ensureOrgan()
    }
    this.applyAmbience()
  }

  getPositionBeats(): number {
    if (this.take) {
      const elapsed = Tone.now() - this.take.audioTime
      if (elapsed <= 0) return this.take.originBeat
      return this.take.originBeat + (elapsed * this.loadedBpm) / 60
    }
    if (this.heldBeat != null) return this.heldBeat
    const beats = this.rawBeats()
    const transport = Tone.getTransport()
    if (transport.state !== 'started') return Math.max(0, beats)
    if (!this.cord) {
      const loop = this.loadedLengthBeats
      if (loop <= 0) return 0
      return ((beats % loop) + loop) % loop
    }
    if (!transport.loop) return beats
    const { start, end } = this.cord
    const span = end - start
    if (span <= 0) return start
    return start + ((((beats - start) % span) + span) % span)
  }

  /** Limit playback to this span. Null plays the whole piece. */
  setCord(cord: Cord | null): void {
    if (this.takeLock) return
    this.cord = cord
  }

  setOnEnded(cb: (() => void) | null): void {
    this.onEnded = cb
  }

  seekBeats(beats: number): void {
    if (this.takeLock) return
    const beatSec = 60 / this.loadedBpm
    if (beatSec <= 0) return
    Tone.getTransport().seconds = Math.max(0, beats) * beatSec
  }

  /** Jump to the start of the cord when the playhead is outside it. */
  placeForCord(): void {
    if (this.takeLock) return
    if (!this.cord) return
    const beats = this.rawBeats()
    if (beats < this.cord.start - 0.001 || beats >= this.cord.end - 0.001) {
      this.seekBeats(this.cord.start)
    }
  }

  loadPiece(piece: Piece, opts?: { silentTrackId?: string; ignoreSolo?: boolean }): void {
    if (this.takeLock) return
    this.disposeParts()

    const transport = Tone.getTransport()
    this.loadedBpm = piece.bpm
    this.loadedLengthBeats = pieceLengthBeats(piece)
    this.cord = normalizeCord(this.cord, this.loadedLengthBeats)
    transport.bpm.value = piece.bpm
    transport.loop = true
    const beatSec = 60 / piece.bpm
    const windowStart = this.cord?.start ?? 0
    const windowEnd = this.cord?.end ?? this.loadedLengthBeats
    transport.loopStart = windowStart * beatSec
    transport.loopEnd = windowEnd * beatSec

    const anySolo = opts?.ignoreSolo ? false : piece.tracks.some((t) => t.solo)
    const cord = this.cord

    piece.tracks.forEach((track) => {
      const audible = trackAudible(track, anySolo) && track.id !== opts?.silentTrackId
      const events: { time: number; pitch: number; duration: number; velocity: number }[] = []
      for (const note of track.notes) {
        let startBeat = note.start
        let durationBeats = note.duration
        if (cord) {
          const noteEnd = note.start + note.duration
          if (noteEnd <= cord.start || note.start >= cord.end) continue
          startBeat = Math.max(note.start, cord.start)
          durationBeats = Math.min(noteEnd, cord.end) - startBeat
          if (durationBeats <= 0) continue
        }
        events.push({
          time: startBeat * beatSec,
          pitch: note.pitch,
          duration: Math.max(0.05, durationBeats * beatSec),
          velocity: note.velocity,
        })
      }

      const part = new Tone.Part((time, value) => {
        const voice = this.voice
        if (!audible || !voice) return
        const when = scheduleTime(time)
        const velocity = shapeVelocity(value.velocity)
        const name = Tone.Frequency(value.pitch, 'midi').toNote()
        voice.triggerAttackRelease(name, value.duration, when, velocity)
      }, events)

      part.start(0)
      this.parts.push(part)
    })
  }

  /**
   * Play every line except the one being sung, starting at `startAt` on the audio clock.
   * The sung line is written afterwards; it stays silent during the take.
   */
  beginTake(
    piece: Piece,
    silentTrackId: string,
    fromBeat: number,
    section: Cord | null,
    startAt: number,
  ): void {
    this.heldBeat = null
    this.releaseVoices()
    this.stopCordWatch()
    const transport = Tone.getTransport()
    if (transport.state !== 'stopped') transport.stop()
    this.cord = section
    this.loadPiece(piece, { silentTrackId, ignoreSolo: true })
    transport.loop = false
    this.seekBeats(fromBeat)
    this.take = { originBeat: fromBeat, audioTime: startAt }
    this.takeLock = true
    // A seek while stopped is not kept across a future start. Pass the position in.
    const beatSec = 60 / this.loadedBpm
    transport.start(startAt, fromBeat * beatSec)
  }

  /** Stop a sung take and release the transport back to normal playback. */
  endTake(): void {
    if (!this.takeLock) return
    this.takeLock = false
    this.take = null
    this.stopCordWatch()
    const transport = Tone.getTransport()
    transport.cancel(0)
    if (transport.state !== 'stopped') transport.stop()
    this.releaseVoices()
  }

  async play(): Promise<void> {
    if (this.takeLock) return
    if (this.heldBeat != null) {
      this.heldBeat = null
      this.releaseVoices()
    }
    await this.ensureStarted()
    const transport = Tone.getTransport()
    this.placeForCord()
    await transport.start()
    this.watchCordEnd()
  }

  /**
   * Start at `beats` now. A seek made while the transport is stopped is dropped
   * on the next start, so the position has to be passed in.
   */
  playFrom(beats: number): void {
    if (this.takeLock) return
    this.heldBeat = null
    this.releaseVoices()
    this.stopCordWatch()
    const transport = Tone.getTransport()
    if (transport.state !== 'stopped') transport.stop()
    const beatSec = 60 / this.loadedBpm
    if (beatSec <= 0) return
    transport.start(Tone.now(), Math.max(0, beats) * beatSec)
    this.watchCordEnd()
  }

  /**
   * Play one pitch immediately, without writing a note.
   * The first call starts audio; later calls sound every pitch they are given.
   */
  previewPitch(midi: number): void {
    if (this.disposed || this.takeLock) return
    const pitch = Math.round(midi)
    if (pitch < 0 || pitch > 127) return
    if (!this.connected) {
      const token = ++this.previewToken
      void this.ensureStarted().then(() => {
        if (this.disposed || token !== this.previewToken) return
        this.playPreview(pitch)
      })
      return
    }
    this.playPreview(pitch)
  }

  /** Hold these pitches until pause or stop. Replaces whatever was sounding. */
  async holdTones(notes: { pitch: number; velocity: number }[], beat: number): Promise<void> {
    if (this.takeLock) return
    await this.ensureStarted()
    this.stopCordWatch()
    const transport = Tone.getTransport()
    if (transport.state === 'started') transport.pause()
    this.releaseVoices()
    this.heldBeat = beat
    const voice = this.voice
    if (!voice || notes.length === 0) return
    const when = Tone.now()
    for (const note of notes) {
      const name = Tone.Frequency(note.pitch, 'midi').toNote()
      voice.triggerAttack(name, when, shapeVelocity(note.velocity))
    }
  }

  pause(): void {
    if (this.takeLock) return
    this.stopCordWatch()
    Tone.getTransport().pause()
    if (this.heldBeat != null) {
      this.heldBeat = null
      this.releaseVoices()
    }
  }

  stop(): void {
    if (this.takeLock) {
      this.endTake()
      return
    }
    this.heldBeat = null
    this.stopCordWatch()
    const transport = Tone.getTransport()
    transport.stop()
    this.seekBeats(this.cord?.start ?? 0)
    this.releaseVoices()
  }

  setLoop(enabled: boolean): void {
    if (this.takeLock) return
    Tone.getTransport().loop = enabled
    if (enabled) this.stopCordWatch()
    else if (Tone.getTransport().state === 'started') this.watchCordEnd()
  }

  dispose(): void {
    this.disposed = true
    this.stopCordWatch()
    this.disposeParts()
    Tone.getTransport().stop()
    Tone.getTransport().cancel()
    this.organ?.dispose()
    this.piano?.dispose()
    this.preview?.dispose()
    this.preview = null
    this.chorus.dispose()
    this.eq.dispose()
    this.hallSend.dispose()
    this.roomSend.dispose()
    this.hall.dispose()
    this.room.dispose()
    this.ambience.dispose()
    this.master.dispose()
    this.organ = null
    this.piano = null
  }

  private playPreview(pitch: number): void {
    const name = Tone.Frequency(pitch, 'midi').toNote()
    this.ensurePreview().triggerAttackRelease(name, 0.16, Tone.now(), 0.75)
  }

  private ensurePreview(): Tone.PolySynth<Tone.Synth> {
    if (this.preview) return this.preview
    const synth = new Tone.PolySynth(Tone.Synth, {
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.008, decay: 0.1, sustain: 0, release: 0.06 },
    })
    synth.maxPolyphony = 6
    synth.volume.value = -8
    synth.connect(this.master)
    this.preview = synth
    return synth
  }

  private ensureOrgan(): void {
    if (this.disposed || this.organ) return
    this.organ = new OrganVoice(this.chorus)
  }

  private async ensurePiano(): Promise<Tone.Sampler> {
    if (this.piano) return this.piano
    if (!this.pianoLoading) {
      this.pianoLoading = loadPiano(this.eq)
    }
    try {
      const sampler = await this.pianoLoading
      if (this.disposed) {
        sampler.dispose()
        throw new Error('Audio engine disposed')
      }
      this.piano = sampler
      return sampler
    } catch (err) {
      this.pianoLoading = null
      throw err
    }
  }

  private applyAmbience(): void {
    this.ambience.fade.value = this.instrument === 'organ' ? 0 : 1
  }

  private rawBeats(): number {
    const beatSec = 60 / this.loadedBpm
    if (beatSec <= 0) return 0
    return Tone.getTransport().seconds / beatSec
  }

  private releaseVoices(): void {
    this.organ?.releaseAll()
    this.piano?.releaseAll()
  }

  /** Stop just after the cord when loop is off. Watches the clock, not a scheduled callback, so short cords are not cut by Tone's lookahead. */
  private watchCordEnd(): void {
    this.stopCordWatch()
    const tick = () => {
      if (Tone.getTransport().state !== 'started') return
      const cord = this.cord
      if (!cord || Tone.getTransport().loop) return
      if (this.rawBeats() >= cord.end - 0.01) {
        Tone.getTransport().pause()
        this.onEnded?.()
        return
      }
      this.cordWatch = requestAnimationFrame(tick)
    }
    this.cordWatch = requestAnimationFrame(tick)
  }

  private stopCordWatch(): void {
    if (this.cordWatch) cancelAnimationFrame(this.cordWatch)
    this.cordWatch = 0
  }

  private disposeParts(): void {
    for (const part of this.parts) {
      part.dispose()
    }
    this.parts = []
    Tone.getTransport().cancel()
  }
}

function loadPiano(destination: Tone.ToneAudioNode): Promise<Tone.Sampler> {
  return new Promise((resolve, reject) => {
    let settled = false
    const sampler = new Tone.Sampler({
      urls: PIANO_SAMPLES,
      baseUrl: PIANO_BASE_URL,
      release: 1.85,
      attack: 0.004,
      onload: () => {
        if (settled) return
        settled = true
        resolve(sampler)
      },
      onerror: (err) => {
        if (settled) return
        settled = true
        sampler.dispose()
        reject(err)
      },
    })
    sampler.volume.value = -8
    sampler.connect(destination)

    window.setTimeout(() => {
      if (settled) return
      settled = true
      sampler.dispose()
      reject(new Error('Piano samples timed out'))
    }, 20000)
  })
}

export const audioEngine = new AudioEngine()

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    audioEngine.dispose()
  })
}
