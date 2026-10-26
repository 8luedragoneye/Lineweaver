import { useMemo, useRef, useState } from 'react'
import { copyText, downloadJson } from '../file/download'
import { PieceValidationError, parsePieceText } from '../types/piece'
import { usePieceStore } from '../store/pieceStore'

function pieceJson(piece: unknown) {
  return JSON.stringify(piece, null, 2)
}

export function FileMenu() {
  const piece = usePieceStore((s) => s.piece)
  const setPiece = usePieceStore((s) => s.setPiece)
  const inputRef = useRef<HTMLInputElement>(null)
  const currentJson = useMemo(() => pieceJson(piece), [piece])
  const [draft, setDraft] = useState(currentJson)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  const applyText = (text: string) => {
    try {
      if (!window.confirm('Replace the current piece with this JSON?')) return
      const next = parsePieceText(text)
      setPiece(next)
      setDraft(pieceJson(next))
      setError(null)
      setStatus('Imported.')
    } catch (err) {
      setError(
        err instanceof PieceValidationError || err instanceof Error ? err.message : 'Invalid JSON',
      )
    }
  }

  const onFile = async (file: File | undefined) => {
    if (!file) return
    try {
      const text = await file.text()
      applyText(text)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load JSON')
    }
  }

  const copyCurrent = async () => {
    setDraft(currentJson)
    setError(null)
    const ok = await copyText(currentJson)
    setStatus(ok ? 'Copied. Paste it anywhere you like.' : 'Copy the text below.')
  }

  return (
    <div className="json-io">
      <div className="settings-row">
        <button type="button" onClick={() => inputRef.current?.click()}>
          Load file
        </button>
        <button type="button" onClick={() => downloadJson('lineweaver-piece.json', piece)}>
          Save file
        </button>
      </div>
      <textarea
        className="json-field"
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value)
          setStatus(null)
          setError(null)
        }}
        rows={8}
        placeholder='Paste piece JSON here, or tap Copy to fill from the current lines.'
        spellCheck={false}
      />
      <div className="settings-row">
        <button type="button" onClick={() => void copyCurrent()}>
          Copy
        </button>
        <button type="button" onClick={() => applyText(draft)} disabled={!draft.trim()}>
          Apply paste
        </button>
      </div>
      {status && <p className="ai-status">{status}</p>}
      {error && <p className="ai-error">{error}</p>}
      <input
        ref={inputRef}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={(e) => {
          void onFile(e.target.files?.[0])
          e.target.value = ''
        }}
      />
    </div>
  )
}
