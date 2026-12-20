import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { pieceLengthBeats, type Note, type Piece } from '../types/piece'
import { usePieceStore } from '../store/pieceStore'
import { usePredictionConfigStore } from '../store/predictionConfigStore'
import { highlightPitches } from '../prediction/highlights'
import { audioEngine } from '../audio/engine'
import { MIN_CORD_BEATS, quantizeBeat, sameCord, type Cord } from '../audio/cord'

const PX_PER_BEAT = 48
const NOTE_H = 16
const PITCH_MIN_DEFAULT = 40
const PITCH_MAX_DEFAULT = 84
const KEY_W = 44
const HEADER_H = 40
const QUANTIZE = 0.25
const RESIZE_PX = 28
const PITCH_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const

type DragMode = 'move' | 'resize'

type CordDrag = {
  mode: 'start' | 'end' | 'new'
  anchor: number
  start: number
  end: number
  originX: number
  originY: number
  moved: boolean
}

/** Which edge a ruler click should move. The left half moves the start. */
function cordHandle(cord: Cord, x: number, pxPerBeat: number): 'start' | 'end' | null {
  const x1 = KEY_W + cord.start * pxPerBeat
  const x2 = KEY_W + cord.end * pxPerBeat
  const pad = 18
  if (x < x1 - pad || x > x2 + pad) return null
  return x <= (x1 + x2) / 2 ? 'start' : 'end'
}

/** The vertical edge lines in the roll. A narrow target so notes stay editable. */
function cordEdgeLine(cord: Cord, x: number, pxPerBeat: number): 'start' | 'end' | null {
  const x1 = KEY_W + cord.start * pxPerBeat
  const x2 = KEY_W + cord.end * pxPerBeat
  const reach = 14
  const distStart = Math.abs(x - x1)
  const distEnd = Math.abs(x - x2)
  if (distStart > reach && distEnd > reach) return null
  return distStart <= distEnd ? 'start' : 'end'
}

type DragState = {
  mode: DragMode
  trackId: string
  noteId: string
  originX: number
  originY: number
  origStart: number
  origPitch: number
  origDuration: number
  moved: boolean
  soundedPitch: number
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n))
}

/**
 * Slide the score with the playhead when the song is wider than the screen.
 * While playing, the marker stays about a third of the way across so the
 * notes ahead stay visible. Otherwise only pull the marker back on screen
 * when it actually moves, so editing somewhere else is left alone.
 */
function followPlayhead(
  el: HTMLDivElement,
  playheadBeats: number,
  pxPerBeat: number,
  playing: boolean,
) {
  const maxScroll = el.scrollWidth - el.clientWidth
  if (maxScroll <= 1) return
  const playheadX = KEY_W + playheadBeats * pxPerBeat
  if (!playing) {
    const margin = 32
    const visible =
      playheadX >= el.scrollLeft + margin &&
      playheadX <= el.scrollLeft + el.clientWidth - margin
    if (visible) return
  }
  const anchor = Math.min(el.clientWidth * 0.32, 320)
  const target = clamp(playheadX - anchor, 0, maxScroll)
  if (Math.abs(el.scrollLeft - target) < 1) return
  el.scrollLeft = target
}

function quantize(value: number): number {
  return Math.round(value / QUANTIZE) * QUANTIZE
}

function pitchName(pitch: number): string {
  const rounded = Math.round(pitch)
  const pc = ((rounded % 12) + 12) % 12
  const octave = Math.floor(rounded / 12) - 1
  return `${PITCH_NAMES[pc]}${octave}`
}

function isBlackKey(pitch: number): boolean {
  const pc = ((Math.round(pitch) % 12) + 12) % 12
  return pc === 1 || pc === 3 || pc === 6 || pc === 8 || pc === 10
}

function paintPitchKeys(
  ctx: CanvasRenderingContext2D,
  opts: {
    pitchMin: number
    pitchMax: number
    noteH: number
    width: number
    yForPitch: (pitch: number) => number
    hoverPitch: number | null
    highlightedPitches: ReadonlySet<number>
    clipTop: number
    clipBottom: number
  },
) {
  const { pitchMin, pitchMax, noteH, width, yForPitch, hoverPitch, highlightedPitches, clipTop, clipBottom } =
    opts
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, clipTop, width, Math.max(0, clipBottom - clipTop))
  ctx.clip()
  ctx.font = '11px ui-monospace, monospace'
  ctx.textBaseline = 'middle'
  for (let p = pitchMin; p <= pitchMax; p++) {
    const y = yForPitch(p)
    if (y + noteH < clipTop || y > clipBottom) continue
    const black = isBlackKey(p)
    const hot = p === hoverPitch
    const suggested = highlightedPitches.has(p)
    ctx.fillStyle = suggested
      ? black
        ? hot
          ? '#d4a017'
          : '#c49212'
        : hot
          ? '#ffe08a'
          : '#f0c94a'
      : black
        ? hot
          ? '#4a3f3a'
          : '#2c2e33'
        : hot
          ? '#fff7ef'
          : '#e4e6ea'
    ctx.fillRect(0, y, width, noteH + 0.5)
    if (!black) {
      ctx.fillStyle = '#1a1b1e'
      ctx.fillText(pitchName(p), 6, y + noteH / 2)
    }
    if (hot) {
      ctx.strokeStyle = '#e07a5f'
      ctx.lineWidth = 2
      ctx.strokeRect(1, y + 1, width - 2, Math.max(1, noteH - 2))
    }
  }
  ctx.restore()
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
  edgeBeats: number,
): { trackId: string; note: Note; edge: boolean } | null {
  for (let t = piece.tracks.length - 1; t >= 0; t--) {
    const track = piece.tracks[t]
    for (let i = track.notes.length - 1; i >= 0; i--) {
      const note = track.notes[i]
      if (note.pitch !== pitch) continue
      if (beat < note.start || beat > note.start + note.duration) continue
      const edge = beat >= note.start + note.duration - edgeBeats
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
  const cord = usePieceStore((s) => s.cord)
  const setCord = usePieceStore((s) => s.setCord)
  const playTonesAt = usePieceStore((s) => s.playTonesAt)

  const activeTrackId = usePieceStore((s) => s.activeTrackId)
  const setActiveTrackId = usePieceStore((s) => s.setActiveTrackId)
  const predictionConfig = usePredictionConfigStore((s) => s.config)
  const highlighted = useMemo(
    () => new Set(highlightPitches(piece, activeTrackId, predictionConfig)),
    [piece, activeTrackId, predictionConfig],
  )

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rulerRef = useRef<HTMLCanvasElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const keysRef = useRef<HTMLCanvasElement>(null)
  const tagRef = useRef<HTMLDivElement>(null)
  const hoverPitchRef = useRef<number | null>(null)
  const pointerRef = useRef<{ x: number; y: number; source: 'score' | 'keys' } | null>(null)
  const drawKeysRef = useRef<() => void>(() => {})
  const dragRef = useRef<DragState | null>(null)
  const cordDragRef = useRef<CordDrag | null>(null)
  const followedBeat = useRef<number | null>(null)
  const lastDown = useRef<{ t: number; x: number; y: number } | null>(null)
  const holdStamp = useRef(0)
  const [cordDraft, setCordDraft] = useState<Cord | null>(null)
  const [viewSize, setViewSize] = useState({ w: 0, h: 0 })

  const lengthBeats = pieceLengthBeats(piece)
  const { min: pitchMin, max: pitchMax } = useMemo(() => pitchRange(piece), [piece])
  const pitchCount = pitchMax - pitchMin + 1

  const width = Math.max(viewSize.w, KEY_W + lengthBeats * PX_PER_BEAT)
  const height = Math.max(viewSize.h, HEADER_H + pitchCount * NOTE_H)
  const pxPerBeat = (width - KEY_W) / lengthBeats
  const noteH = (height - HEADER_H) / pitchCount

  drawKeysRef.current = () => {
    const stage = stageRef.current
    const scroll = scrollRef.current
    const keys = keysRef.current
    if (!stage || !scroll || !keys) return
    const viewH = scroll.clientHeight
    if (viewH < 1) return
    const dpr = window.devicePixelRatio || 1
    const bw = Math.max(1, Math.floor(KEY_W * dpr))
    const bh = Math.max(1, Math.floor(viewH * dpr))
    if (keys.width !== bw || keys.height !== bh) {
      keys.width = bw
      keys.height = bh
    }
    const stageRect = stage.getBoundingClientRect()
    const scrollRect = scroll.getBoundingClientRect()
    keys.style.width = `${KEY_W}px`
    keys.style.height = `${viewH}px`
    keys.style.left = `${scrollRect.left - stageRect.left + scroll.clientLeft}px`
    keys.style.top = `${scrollRect.top - stageRect.top + scroll.clientTop}px`
    const kctx = keys.getContext('2d')
    if (!kctx) return
    kctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    kctx.clearRect(0, 0, KEY_W, viewH)
    const scrollTop = scroll.scrollTop
    paintPitchKeys(kctx, {
      pitchMin,
      pitchMax,
      noteH,
      width: KEY_W,
      yForPitch: (p) => (pitchMax - p) * noteH - scrollTop,
      hoverPitch: hoverPitchRef.current,
      highlightedPitches: highlighted,
      clipTop: 0,
      clipBottom: viewH,
    })
    keys.dataset.highlights = [...highlighted]
      .filter((pitch) => pitch >= pitchMin && pitch <= pitchMax)
      .sort((a, b) => a - b)
      .join(',')
  }

  const pitchInRange = (pitch: number) => (pitch < pitchMin || pitch > pitchMax ? null : pitch)

  const pitchFromScore = (clientY: number) => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const y = clientY - canvas.getBoundingClientRect().top
    if (y < HEADER_H) return null
    return pitchInRange(pitchMax - Math.floor((y - HEADER_H) / noteH))
  }

  const pitchFromKeys = (clientY: number) => {
    const keys = keysRef.current
    const scroll = scrollRef.current
    if (!keys || !scroll) return null
    const y = clientY - keys.getBoundingClientRect().top
    return pitchInRange(pitchMax - Math.floor((scroll.scrollTop + y) / noteH))
  }

  const hidePitchTag = () => {
    pointerRef.current = null
    const tag = tagRef.current
    if (tag) tag.hidden = true
    if (hoverPitchRef.current == null) return
    hoverPitchRef.current = null
    drawKeysRef.current()
  }

  const showPitchTag = (
    clientX: number,
    clientY: number,
    pitch: number,
    source: 'score' | 'keys',
  ) => {
    pointerRef.current = { x: clientX, y: clientY, source }
    const tag = tagRef.current
    if (tag) {
      tag.hidden = false
      tag.textContent = pitchName(pitch)
      tag.style.left = `${clientX}px`
      tag.style.top = `${clientY}px`
    }
    if (hoverPitchRef.current === pitch) return
    hoverPitchRef.current = pitch
    drawKeysRef.current()
  }

  const refreshPitchTag = () => {
    const pointer = pointerRef.current
    if (!pointer) return
    const pitch = pointer.source === 'keys' ? pitchFromKeys(pointer.y) : pitchFromScore(pointer.y)
    if (pitch == null) hidePitchTag()
    else showPitchTag(pointer.x, pointer.y, pitch, pointer.source)
  }

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const measure = () => {
      setViewSize({ w: Math.floor(el.clientWidth), h: Math.floor(el.clientHeight) })
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (!piece.tracks.some((t) => t.id === activeTrackId)) {
      setActiveTrackId(piece.tracks[0]?.id ?? '')
    }
  }, [piece.tracks, activeTrackId, setActiveTrackId])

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
      const x = KEY_W + b * pxPerBeat
      ctx.strokeStyle = b % 4 === 0 ? '#4a4e57' : '#2f3238'
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, height)
      ctx.stroke()
      if (b % 4 === 0) {
        ctx.fillText(String(b), x + 4, 22)
      }
    }

    // Pitch lanes
    for (let p = pitchMin; p <= pitchMax; p++) {
      const y = HEADER_H + (pitchMax - p) * noteH
      const isC = p % 12 === 0
      const isBlack = [1, 3, 6, 8, 10].includes(p % 12)
      ctx.fillStyle = isBlack ? '#15161a' : '#1e2024'
      ctx.fillRect(KEY_W, y, width - KEY_W, noteH)
      if (isC) {
        ctx.strokeStyle = '#3a3d45'
        ctx.beginPath()
        ctx.moveTo(KEY_W, y)
        ctx.lineTo(width, y)
        ctx.stroke()
      }
    }

    paintPitchKeys(ctx, {
      pitchMin,
      pitchMax,
      noteH,
      width: KEY_W,
      yForPitch: (p) => HEADER_H + (pitchMax - p) * noteH,
      hoverPitch: null,
      highlightedPitches: highlighted,
      clipTop: HEADER_H,
      clipBottom: height,
    })

    // Notes
    for (const track of piece.tracks) {
      for (const note of track.notes) {
        if (note.pitch < pitchMin || note.pitch > pitchMax) continue
        const x = KEY_W + note.start * pxPerBeat
        const y = HEADER_H + (pitchMax - note.pitch) * noteH
        const w = Math.max(4, note.duration * pxPerBeat - 1)
        const isSel = selected?.trackId === track.id && selected?.noteId === note.id
        ctx.fillStyle = track.color
        ctx.globalAlpha = track.muted ? 0.28 : track.id === activeTrackId ? 0.95 : 0.5
        ctx.fillRect(x, y + 1, w, noteH - 2)
        if (isSel) {
          ctx.globalAlpha = 1
          ctx.strokeStyle = '#ffffff'
          ctx.lineWidth = 1.5
          ctx.strokeRect(x, y + 1, w, noteH - 2)
        }
        ctx.globalAlpha = 0.5
        ctx.fillStyle = '#000'
        ctx.fillRect(x + w - 8, y + 2, 6, noteH - 4)
        ctx.globalAlpha = 1
      }
    }

    const region = cordDraft ?? cord
    if (region && region.end - region.start >= MIN_CORD_BEATS) {
      const x1 = KEY_W + region.start * pxPerBeat
      const x2 = KEY_W + region.end * pxPerBeat
      ctx.fillStyle = 'rgba(0, 0, 0, 0.28)'
      ctx.fillRect(KEY_W, HEADER_H, Math.max(0, x1 - KEY_W), height - HEADER_H)
      ctx.fillRect(x2, HEADER_H, Math.max(0, width - x2), height - HEADER_H)
      ctx.fillStyle = '#e07a5f'
      ctx.fillRect(x1, HEADER_H - 4, Math.max(2, x2 - x1), 4)
      ctx.fillRect(x1, 0, 1.5, height)
      ctx.fillRect(x2 - 1.5, 0, 1.5, height)
    } else if (cordDraft) {
      const x = KEY_W + cordDraft.start * pxPerBeat
      ctx.strokeStyle = '#e07a5f'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, height)
      ctx.stroke()
    }

    const ruler = rulerRef.current
    if (ruler) {
      const rulerW = Math.floor(width * dpr)
      const rulerH = Math.floor(HEADER_H * dpr)
      // Assigning the bitmap size clears the canvas and drops a double-click.
      if (ruler.width !== rulerW) ruler.width = rulerW
      if (ruler.height !== rulerH) ruler.height = rulerH
      ruler.style.width = `${width}px`
      ruler.style.height = `${HEADER_H}px`
      const scroller = scrollRef.current
      const beatMoved = followedBeat.current !== playheadBeats
      followedBeat.current = playheadBeats
      if (scroller && (isPlaying || beatMoved) && !dragRef.current && !cordDragRef.current) {
        followPlayhead(scroller, playheadBeats, pxPerBeat, isPlaying)
      }
      ruler.style.transform = `translateX(${-(scrollRef.current?.scrollLeft ?? 0)}px)`
      const r = ruler.getContext('2d')
      if (r) {
        r.setTransform(dpr, 0, 0, dpr, 0, 0)
        r.fillStyle = '#2a2c31'
        r.fillRect(0, 0, width, HEADER_H)
        r.font = '11px ui-monospace, monospace'
        r.fillStyle = '#9aa0a6'
        for (let b = 0; b <= lengthBeats; b++) {
          const x = KEY_W + b * pxPerBeat
          r.strokeStyle = b % 4 === 0 ? '#4a4e57' : '#3a3e46'
          r.beginPath()
          r.moveTo(x, 0)
          r.lineTo(x, HEADER_H)
          r.stroke()
          if (b % 4 === 0) r.fillText(String(b), x + 4, 24)
        }
        if (region && region.end - region.start >= MIN_CORD_BEATS) {
          const x1 = KEY_W + region.start * pxPerBeat
          const x2 = KEY_W + region.end * pxPerBeat
          r.fillStyle = 'rgba(224, 122, 95, 0.9)'
          r.fillRect(x1, HEADER_H - 5, Math.max(2, x2 - x1), 5)
          r.fillRect(x1 - 1, 6, 4, HEADER_H - 12)
          r.fillRect(x2 - 3, 6, 4, HEADER_H - 12)
        }
        const rulerHead = KEY_W + playheadBeats * pxPerBeat
        r.strokeStyle = '#f4f1de'
        r.lineWidth = 1.5
        r.beginPath()
        r.moveTo(rulerHead, 0)
        r.lineTo(rulerHead, HEADER_H)
        r.stroke()
        r.fillStyle = '#1a1b1e'
        r.fillRect(0, 0, KEY_W, HEADER_H)
      }
    }

    // Playhead
    const phx = KEY_W + playheadBeats * pxPerBeat
    ctx.strokeStyle = '#f4f1de'
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(phx, 0)
    ctx.lineTo(phx, height)
    ctx.stroke()
    drawKeysRef.current()
  }, [piece, selected, playheadBeats, isPlaying, cord, cordDraft, width, height, lengthBeats, pitchMin, pitchMax, activeTrackId, pxPerBeat, noteH, highlighted])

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
    const beat = (x - KEY_W) / pxPerBeat
    const pitch = pitchMax - Math.floor((y - HEADER_H) / noteH)
    return {
      beat: clamp(beat, 0, lengthBeats),
      pitch: clamp(pitch, pitchMin, pitchMax),
    }
  }

  const beatFromClient = (clientX: number, el: HTMLElement) => {
    const rect = el.getBoundingClientRect()
    return quantizeBeat(clamp((clientX - rect.left - KEY_W) / pxPerBeat, 0, lengthBeats))
  }

  const beatAt = (clientX: number, el: HTMLElement) => {
    const rect = el.getBoundingClientRect()
    return clamp((clientX - rect.left - KEY_W) / pxPerBeat, 0, lengthBeats)
  }

  const holdTonesAt = (beat: number) => {
    const now = performance.now()
    if (now - holdStamp.current < 450) return
    holdStamp.current = now
    dragRef.current = null
    cordDragRef.current = null
    setCordDraft(null)
    // Resume audio in this click, before the hold waits on the context.
    void audioEngine.ensureStarted()
    void playTonesAt(beat)
  }

  /** Two presses close together. The pointer event itself never reports the second click. */
  const isDoublePress = (e: { clientX: number; clientY: number }) => {
    const now = performance.now()
    const prev = lastDown.current
    lastDown.current = { t: now, x: e.clientX, y: e.clientY }
    if (!prev) return false
    const near = Math.hypot(e.clientX - prev.x, e.clientY - prev.y) <= 24
    return now - prev.t <= 550 && near
  }

  const beginCordDrag = (
    mode: 'start' | 'end' | 'new',
    beat: number,
    clientX: number,
    clientY: number,
  ) => {
    const gesture = { anchor: beat, originX: clientX, originY: clientY, moved: false }
    if ((mode === 'start' || mode === 'end') && cord) {
      cordDragRef.current = { ...gesture, mode, start: cord.start, end: cord.end }
      return
    }
    cordDragRef.current = { ...gesture, mode: 'new', start: beat, end: beat }
  }

  const onRulerDown = (e: React.PointerEvent) => {
    const ruler = rulerRef.current
    if (!ruler) return
    const x = e.clientX - ruler.getBoundingClientRect().left
    if (x < KEY_W) return
    if (isDoublePress(e)) {
      holdTonesAt(beatAt(e.clientX, ruler))
      return
    }
    const beat = beatFromClient(e.clientX, ruler)
    const handle = cord ? cordHandle(cord, x, pxPerBeat) : null
    beginCordDrag(handle ?? 'new', beat, e.clientX, e.clientY)
  }

  const onRulerDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const ruler = rulerRef.current
    if (!ruler) return
    const x = e.clientX - ruler.getBoundingClientRect().left
    if (x < KEY_W) return
    holdTonesAt(beatAt(e.clientX, ruler))
  }

  const onPointerDown = (e: React.PointerEvent) => {
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top
    if (cord && y >= HEADER_H) {
      const edge = cordEdgeLine(cord, x, pxPerBeat)
      if (edge) {
        beginCordDrag(edge, beatFromClient(e.clientX, canvas), e.clientX, e.clientY)
        return
      }
    }

    const pos = eventToMusic(e.clientX, e.clientY)
    if (!pos) return

    const hit = hitNote(piece, pos.beat, Math.round(pos.pitch), Math.max(0.25, RESIZE_PX / pxPerBeat))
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
        moved: false,
        soundedPitch: hit.note.pitch,
      }
      return
    }

    const trackId = activeTrackId || piece.tracks[0]?.id
    if (!trackId) return
    const id = `n-${Math.random().toString(36).slice(2, 10)}`
    const pitch = Math.round(pos.pitch)
    addNote(trackId, {
      id,
      pitch,
      start: quantize(pos.beat),
      duration: 1,
      velocity: 0.8,
    })
    setSelected({ trackId, noteId: id })
    audioEngine.previewPitch(pitch)
  }

  const onPointerMove = (e: React.PointerEvent) => {
    if (e.currentTarget === canvasRef.current) {
      const pitch = pitchFromScore(e.clientY)
      if (pitch == null) hidePitchTag()
      else showPitchTag(e.clientX, e.clientY, pitch, 'score')
    }
    const cordDrag = cordDragRef.current
    if (cordDrag) {
      const dist = Math.hypot(e.clientX - cordDrag.originX, e.clientY - cordDrag.originY)
      if (!cordDrag.moved) {
        if (dist < 5) return
        cordDrag.moved = true
        const target = e.currentTarget
        if (target instanceof HTMLElement) {
          try {
            target.setPointerCapture(e.pointerId)
          } catch {
            // Pointer capture is unavailable for this event.
          }
        }
      }
      const el = e.currentTarget instanceof HTMLElement ? e.currentTarget : rulerRef.current
      if (!el) return
      const beat = beatFromClient(e.clientX, el)
      if (cordDrag.mode === 'start') {
        let start = clamp(beat, 0, lengthBeats)
        if (cordDrag.end - start < MIN_CORD_BEATS) start = quantizeBeat(cordDrag.end - MIN_CORD_BEATS)
        cordDrag.start = start
      } else if (cordDrag.mode === 'end') {
        let end = clamp(beat, 0, lengthBeats)
        if (end - cordDrag.start < MIN_CORD_BEATS) end = quantizeBeat(cordDrag.start + MIN_CORD_BEATS)
        cordDrag.end = end
      } else {
        cordDrag.start = Math.min(cordDrag.anchor, beat)
        cordDrag.end = Math.max(cordDrag.anchor, beat)
      }
      setCordDraft({ start: cordDrag.start, end: cordDrag.end })
      return
    }

    const drag = dragRef.current
    if (!drag) return
    const dist = Math.hypot(e.clientX - drag.originX, e.clientY - drag.originY)
    if (!drag.moved) {
      if (dist < 4) return
      drag.moved = true
      const target = e.currentTarget
      if (target instanceof HTMLElement) {
        try {
          target.setPointerCapture(e.pointerId)
        } catch {
          // Pointer capture is unavailable for this event.
        }
      }
    }
    const dx = e.clientX - drag.originX
    const dy = e.clientY - drag.originY
    if (drag.mode === 'move') {
      const dBeats = quantize(dx / pxPerBeat)
      const dPitch = -Math.round(dy / noteH)
      const pitch = clamp(drag.origPitch + dPitch, 0, 127)
      if (pitch !== drag.soundedPitch) {
        drag.soundedPitch = pitch
        audioEngine.previewPitch(pitch)
      }
      updateNote(
        drag.trackId,
        drag.noteId,
        {
          start: Math.max(0, drag.origStart + dBeats),
          pitch,
        },
        { syncAudio: false },
      )
    } else {
      const dBeats = quantize(dx / pxPerBeat)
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
    const cordDrag = cordDragRef.current
    if (cordDrag) {
      const moved = cordDrag.moved
      cordDragRef.current = null
      setCordDraft(null)
      if (!moved) return
      const next = { start: cordDrag.start, end: cordDrag.end }
      if (next.end - next.start >= MIN_CORD_BEATS && !sameCord(cord, next)) {
        setCord(next)
      }
      return
    }
    if (dragRef.current) {
      const moved = dragRef.current.moved
      dragRef.current = null
      if (moved) syncAudio()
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

  const onKeysDown = (e: React.PointerEvent) => {
    const pitch = pitchFromKeys(e.clientY)
    if (pitch == null) return
    audioEngine.previewPitch(pitch)
  }

  const onKeysMove = (e: React.PointerEvent) => {
    const pitch = pitchFromKeys(e.clientY)
    if (pitch == null) hidePitchTag()
    else showPitchTag(e.clientX, e.clientY, pitch, 'keys')
  }

  const onScoreLeave = (e: React.PointerEvent) => {
    if (e.relatedTarget === keysRef.current) return
    hidePitchTag()
  }

  const onKeysLeave = (e: React.PointerEvent) => {
    if (e.relatedTarget === canvasRef.current) return
    hidePitchTag()
  }

  return (
    <div className="piano-roll">
      <div className="piano-ruler-view">
        <canvas
          ref={rulerRef}
          className="piano-ruler"
          aria-label="Beat ruler"
          title="Drag to set a cord. Double-click to hold the tones until pause."
          onPointerDown={onRulerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onDoubleClick={onRulerDoubleClick}
        />
        <div className="piano-ruler-corner" style={{ width: KEY_W }} />
      </div>
      <div className="piano-stage" ref={stageRef}>
        <div
          className="piano-roll-scroll"
          ref={scrollRef}
          onScroll={(e) => {
            const ruler = rulerRef.current
            if (ruler) ruler.style.transform = `translateX(${-e.currentTarget.scrollLeft}px)`
            drawKeysRef.current()
            refreshPitchTag()
          }}
        >
          <canvas
            ref={canvasRef}
            style={{ marginTop: -HEADER_H }}
            role="application"
            aria-label="Score"
            title="Tap empty to add · drag to move · edge to resize"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
            onPointerLeave={onScoreLeave}
          />
        </div>
        <canvas
          ref={keysRef}
          className="piano-keys"
          aria-label="Pitch keyboard"
          title="Click a pitch to hear it"
          data-highlights=""
          onPointerDown={onKeysDown}
          onPointerMove={onKeysMove}
          onPointerEnter={onKeysMove}
          onPointerLeave={onKeysLeave}
        />
      </div>
      <div ref={tagRef} className="pitch-tag" hidden />
    </div>
  )
}
