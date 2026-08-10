import type { Piece } from '../types/piece'
import { parsePieceJson } from '../types/piece'

export interface AIEvolutionRequest {
  piece: Piece
  instruction: string
}

export interface AIPort {
  /**
   * v1 Manual: prepare panel payload and resolve when the user applies pasted JSON.
   * Later: POST to an LLM API or local Python service and return the evolved piece.
   */
  requestEvolution(piece: Piece, instruction: string): Promise<Piece>
}

export function exportForAI(piece: Piece, instruction: string): AIEvolutionRequest {
  return { piece, instruction }
}

export function importFromAI(raw: string): Piece {
  const trimmed = raw.trim()
  // Allow fenced markdown responses from chat models
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/)
  const jsonText = fence ? fence[1].trim() : trimmed
  return parsePieceJson(jsonText)
}

export function buildClipboardPayload(piece: Piece, instruction: string, systemPrompt: string): string {
  const request = exportForAI(piece, instruction)
  return [
    systemPrompt.trim(),
    '',
    '## Instruction',
    instruction.trim() || '(no instruction — lightly improve voice independence)',
    '',
    '## Current piece JSON',
    JSON.stringify(request.piece, null, 2),
  ].join('\n')
}

type PanelHandlers = {
  onOpen: (piece: Piece, instruction: string) => void
}

/**
 * Manual copy/paste adapter. UI registers open/apply hooks;
 * requestEvolution resolves when applyResult is called with valid JSON.
 */
export class ManualAIAdapter implements AIPort {
  private handlers: PanelHandlers | null = null
  private pending:
    | {
        resolve: (piece: Piece) => void
        reject: (error: Error) => void
      }
    | null = null

  registerPanel(handlers: PanelHandlers): () => void {
    this.handlers = handlers
    return () => {
      if (this.handlers === handlers) this.handlers = null
    }
  }

  async requestEvolution(piece: Piece, instruction: string): Promise<Piece> {
    if (this.pending) {
      this.pending.reject(new Error('Superseded by a new AI request'))
      this.pending = null
    }

    this.handlers?.onOpen(piece, instruction)

    return new Promise<Piece>((resolve, reject) => {
      this.pending = { resolve, reject }
    })
  }

  applyResult(raw: string): Piece {
    const piece = importFromAI(raw)
    this.pending?.resolve(piece)
    this.pending = null
    return piece
  }

  cancel(reason = 'Cancelled'): void {
    this.pending?.reject(new Error(reason))
    this.pending = null
  }
}

/** Active AI transport — swap this instance later for HttpAIAdapter. */
export const aiAdapter = new ManualAIAdapter()
