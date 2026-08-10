import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { pieceLengthBeats, type Note, type Piece } from '../types/piece'
import { usePieceStore } from '../store/pieceStore'
import { audioEngine } from '../audio/engine'

const PX_PER_BEAT = 48
const NOTE_H = 10
const PITCH_MIN_DEFAULT = 40
const PITCH_MAX_DEFAULT = 84
const KEY_W = 36
const HEADER_H = 24
const QUANTIZE = 0.25

type DragMode = 'move' | 'resize'

type DragState = {
  mode: DragMode
  trackId: string
  noteId: string
  originX: number
  originY: number
  origStart: number
  origPitch: number
  origDuration: number
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n))
}

function quantize(value: number): number {
  return Math.round(value / QUANTIZE) * QUANTIZE
}

function pitchRange(piece: Piece): { min: number; max: number } {
  let min = PITCH_MIN_DEFAULT
  let max = PITCH_MAX_DEFAULT
  for (const track of piece.tracks) {
    for (const note of track.notes) {
      min = Math.min(min, note.pitch)
      max = Math.max(max, note.pitch)
    }
  }
  min = Math.max(0, min - 2)
  max = Math.min(127, max + 2)
  if (max - min < 24) {
    const mid = (min + max) / 2
    min = Math.max(0, Math.floor(mid - 12))
    max = Math.min(127, Math.ceil(mid + 12))
  }
  return { min, max }
}

function hitNote(
  piece: Piece,
  beat: number,
  pitch: number,
): { trackId: string; note: Note; edge: boolean } | null {
  // Prefer topmost / later tracks for overlapping hits
  for (let t = piece.tracks.length - 1; t >= 0; t--) {
    const track = piece.tracks[t]
    for (let i = track.notes.length - 1; i >= 0; i--) {
      const note = track.notes[i]
      if (note.pitch !== pitch) continue
      if (beat < note.start || beat > note.start + note.duration) continue
      const edge = beat >= note.start + note.duration - 0.2
      return { trackId: track.id, note, edge }
    }
  }
  return null
}

export function PianoRoll() {
  const piece = usePieceStore((s) => s.piece)
  const selected = usePieceStore((s) => s.selected)
  const isPlaying = usePieceStore((s) => s.isPlaying)
  const playheadBeats = usePieceStore((s) => s.playheadBeats)
  const setSelected = usePieceStore((s) => s.setSelected)
  const setPlayheadBeats = usePieceStore((s) => s.setPlayheadBeats)
  const updateNote = usePieceStore((s) => s.updateNote)
  const addNote = usePieceStore((s) => s.addNote)
  const deleteSelected = usePieceStore((s) => s.deleteSelected)
  const syncAudio = usePieceStore((s) => s.syncAudio)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const [activeTrackId, setActiveTrackId] = useState(piece.tracks[0]?.id ?? '')

  const lengthBeats = pieceLengthBeats(piece)
  const { min: pitchMin, max: pitchMax } = useMemo(() => pitchRange(piece), [piece])
  const pitchCount = pitchMax - pitchMin + 1

  const width = KEY_W + lengthBeats * PX_PER_BEAT + 16
  const height = HEADER_H + pitchCount * NOTE_H

  useEffect(() => {
    if (!piece.tracks.some((t) => t.id === activeTrackId)) {
      setActiveTrackId(piece.tracks[0]?.id ?? '')
    }
  }, [piece.tracks, activeTrackId])

  useEffect(() => {
    if (!isPlaying) return
    let raf = 0
    const tick = () => {
      setPlayheadBeats(audioEngine.getPositionBeats())
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [isPlaying, setPlayheadBeats])

  const draw = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.floor(width * dpr)
    canvas.height = Math.floor(height * dpr)
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    ctx.fillStyle = '#1a1b1e'
    ctx.fillRect(0, 0, width, height)

    // Header beat markers
    ctx.fillStyle = '#2a2c31'
    ctx.fillRect(0, 0, width, HEADER_H)
    ctx.font = '11px ui-monospace, monospace'
    ctx.fillStyle = '#9aa0a6'
    for (let b = 0; b <= lengthBeats; b++) {
      const x = KEY_W + b * PX_PER_BEAT
      ctx.strokeStyle = b % 4 === 0 ? '#4a4e57' : '#2f3238'
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, height)
      ctx.stroke()
      if (b % 4 === 0) {
        ctx.fillText(String(b), x + 4, 16)
      }
    }

    // Pitch lanes
    for (let p = pitchMin; p <= pitchMax; p++) {
      const y = HEADER_H + (pitchMax - p) * NOTE_H
      const isC = p % 12 === 0
      const isBlack = [1, 3, 6, 8, 10].includes(p % 12)
      ctx.fillStyle = isBlack ? '#15161a' : '#1e2024'
      ctx.fillRect(KEY_W, y, width - KEY_W, NOTE_H)
      if (isC) {
        ctx.strokeStyle = '#3a3d45'
        ctx.beginPath()
        ctx.moveTo(KEY_W, y)
        ctx.lineTo(width, y)
        ctx.stroke()
      }
      ctx.fillStyle = '#6b7280'
      ctx.fillRect(0, y, KEY_W, NOTE_H)
      if (isC) {
        ctx.fillStyle = '#c5c9d0'
        ctx.fillText(`C${Math.floor(p / 12) - 1}`, 4, y + NOTE_H - 2)
      }
    }

    // Notes
    for (const track of piece.tracks) {
      for (const note of track.notes) {
        if (note.pitch < pitchMin || note.pitch > pitchMax) continue
        const x = KEY_W + note.start * PX_PER_BEAT
        const y = HEADER_H + (pitchMax - note.pitch) * NOTE_H
        const w = Math.max(4, note.duration * PX_PER_BEAT - 1)
        const isSel = selected?.trackId === track.id && selected?.noteId === note.id
        ctx.fillStyle = track.color
        ctx.globalAlpha = track.muted ? 0.35 : 0.9
        ctx.fillRect(x, y + 1, w, NOTE_H - 2)
        if (isSel) {
          ctx.globalAlpha = 1
          ctx.strokeStyle = '#ffffff'
          ctx.lineWidth = 1.5
          ctx.strokeRect(x, y + 1, w, NOTE_H - 2)
        }
        // resize handle hint
        ctx.globalAlpha = 0.5
        ctx.fillStyle = '#000'
        ctx.fillRect(x + w - 3, y + 2, 2, NOTE_H - 4)
        ctx.globalAlpha = 1
      }
    }

    // Playhead
    const phx = KEY_W + playheadBeats * PX_PER_BEAT
    ctx.strokeStyle = '#f4f1de'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(phx, 0)
    ctx.lineTo(phx, height)
    ctx.stroke()
  }, [piece, selected, playheadBeats, width, height, lengthBeats, pitchMin, pitchMax])

  useEffect(() => {
    draw()
  }, [draw])

  const eventToMusic = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    const x = clientX - rect.left
    const y = clientY - rect.top
    if (y < HEADER_H || x < KEY_W) return null
    const beat = (x - KEY_W) / PX_PER_BEAT
    const pitch = pitchMax - Math.floor((y - HEADER_H) / NOTE_H)
    return {
      beat: clamp(beat, 0, lengthBeats),
      pitch: clamp(pitch, pitchMin, pitchMax),
    }
  }

  const onPointerDown = (e: React.PointerEvent) => {
    const pos = eventToMusic(e.clientX, e.clientY)
    if (!pos) return
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)

    const hit = hitNote(piece, pos.beat, Math.round(pos.pitch))
    if (hit) {
      setSelected({ trackId: hit.trackId, noteId: hit.note.id })
      setActiveTrackId(hit.trackId)
      dragRef.current = {
        mode: hit.edge ? 'resize' : 'move',
        trackId: hit.trackId,
        noteId: hit.note.id,
        originX: e.clientX,
        originY: e.clientY,
        origStart: hit.note.start,
        origPitch: hit.note.pitch,
        origDuration: hit.note.duration,
      }
      return
    }

    // Add note on empty cell for active track
    const trackId = activeTrackId || piece.tracks[0]?.id
    if (!trackId) return
    const start = quantize(pos.beat)
    const pitch = Math.round(pos.pitch)
    const id = `n-${Math.random().toString(36).slice(2, 10)}`
    addNote(trackId, {
      id,
      pitch,
      start,
      duration: 1,
      velocity: 0.8,
    })
    setSelected({ trackId, noteId: id })
  }

  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current
    if (!drag) return
    const dx = e.clientX - drag.originX
    const dy = e.clientY - drag.originY
    if (drag.mode === 'move') {
      const dBeats = quantize(dx / PX_PER_BEAT)
      const dPitch = -Math.round(dy / NOTE_H)
      updateNote(
        drag.trackId,
        drag.noteId,
        {
          start: Math.max(0, drag.origStart + dBeats),
          pitch: clamp(drag.origPitch + dPitch, 0, 127),
        },
        { syncAudio: false },
      )
    } else {
      const dBeats = quantize(dx / PX_PER_BEAT)
      updateNote(
        drag.trackId,
        drag.noteId,
        {
          duration: Math.max(QUANTIZE, drag.origDuration + dBeats),
        },
        { syncAudio: false },
      )
    }
  }

  const onPointerUp = () => {
    if (dragRef.current) {
      dragRef.current = null
      syncAudio()
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Delete' || e.key === 'Backspace') {
        const tag = (e.target as HTMLElement)?.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA') return
        e.preventDefault()
        deleteSelected()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [deleteSelected])

  return (
    <div className="piano-roll">
      <div className="piano-roll-toolbar">
        <span>Draw on track:</span>
        <select
          value={activeTrackId}
          onChange={(e) => setActiveTrackId(e.target.value)}
        >
          {piece.tracks.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <span className="piano-roll-help">Drag note · edge to resize · click empty to add · Del to remove</span>
      </div>
      <div className="piano-roll-scroll">
        <canvas
          ref={canvasRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
      </div>
    </div>
  )
}
