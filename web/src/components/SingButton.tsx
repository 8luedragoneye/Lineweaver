import { formatBeat } from '../audio/cord'
import { midiName } from '../audio/sing'
import { usePieceStore } from '../store/pieceStore'

export function SingButton() {
  const singing = usePieceStore((s) => s.singing)
  const singPitch = usePieceStore((s) => s.singPitch)
  const singMessage = usePieceStore((s) => s.singMessage)
  const singTrackId = usePieceStore((s) => s.singTrackId)
  const tracks = usePieceStore((s) => s.piece.tracks)
  const activeTrackId = usePieceStore((s) => s.activeTrackId)
  const cord = usePieceStore((s) => s.cord)
  const startSinging = usePieceStore((s) => s.startSinging)
  const stopSinging = usePieceStore((s) => s.stopSinging)

  const trackId = singTrackId ?? activeTrackId
  const name = tracks.find((track) => track.id === trackId)?.name ?? 'Line'
  const label =
    singing === 'count'
      ? 'Cancel'
      : singing === 'listen'
        ? 'Stop'
        : cord
          ? `Sing ${name} ${formatBeat(cord.start)}–${formatBeat(cord.end)}`
          : `Sing ${name}`

  const status =
    singing === 'count'
      ? 'Headphones on. Sing after the clicks.'
      : singing === 'listen'
        ? `${name} · ${singPitch == null ? '…' : midiName(singPitch)}`
        : singMessage

  return (
    <>
      <button
        type="button"
        className={`sing-button${singing ? ' is-on' : ''}`}
        aria-pressed={singing != null}
        onClick={() => (singing ? stopSinging() : void startSinging())}
      >
        {label}
      </button>
      {status ? <p className="cord-hint">{status}</p> : null}
    </>
  )
}
