import { useMemo, useState } from 'react'
import systemPrompt from '../ai/systemPrompt.txt?raw'
import { buildClipboardPayload, importFromAI } from '../ai/adapter'
import { PieceValidationError } from '../types/piece'
import { usePieceStore } from '../store/pieceStore'

export function AiPanel() {
  const piece = usePieceStore((s) => s.piece)
  const setPiece = usePieceStore((s) => s.setPiece)
  const [instruction, setInstruction] = useState('')
  const [paste, setPaste] = useState('')
  const [fallback, setFallback] = useState<null | 'copy' | 'paste'>(null)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  const payload = useMemo(
    () => buildClipboardPayload(piece, instruction, systemPrompt),
    [piece, instruction],
  )

  const applyText = (text: string) => {
    try {
      if (!window.confirm('Replace the current piece with this AI JSON?')) return
      setPiece(importFromAI(text))
      setPaste('')
      setFallback(null)
      setError(null)
      setStatus('Applied.')
    } catch (err) {
      setError(
        err instanceof PieceValidationError || err instanceof Error
          ? err.message
          : 'Invalid AI JSON',
      )
    }
  }

  const copyForAi = async () => {
    try {
      await navigator.clipboard.writeText(payload)
      setFallback(null)
      setStatus('Copied. Paste into a chat, then paste the JSON reply back.')
      setError(null)
    } catch {
      setFallback('copy')
      setStatus('Select the text below and copy it.')
      setError(null)
    }
  }

  const pasteReply = async () => {
    setError(null)
    try {
      const text = await navigator.clipboard.readText()
      if (text.trim()) {
        applyText(text)
        return
      }
    } catch {
      // fall through to manual paste
    }
    setFallback('paste')
    setStatus('Paste the JSON reply below.')
  }

  return (
    <div className="ai-panel">
      <textarea
        className="ai-instruction"
        value={instruction}
        onChange={(e) => setInstruction(e.target.value)}
        rows={3}
        placeholder="Decorate the upper line, let the bass climb…"
      />
      <div className="settings-row">
        <button type="button" className="ai-copy" onClick={() => void copyForAi()}>
          Copy
        </button>
        <button type="button" onClick={() => void pasteReply()}>
          Paste reply
        </button>
      </div>
      {fallback === 'copy' && (
        <textarea className="ai-fallback" value={payload} readOnly rows={6} />
      )}
      {fallback === 'paste' && (
        <div className="ai-paste">
          <textarea
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
            rows={6}
            placeholder='{ "version": 1, ... }'
          />
          <button type="button" onClick={() => applyText(paste)} disabled={!paste.trim()}>
            Apply
          </button>
        </div>
      )}
      {status && <p className="ai-status">{status}</p>}
      {error && <p className="ai-error">{error}</p>}
    </div>
  )
}
