import { formatMove } from './notation';
import { getLegalMoves } from './rules';
import { GameState, Move } from './types';

/**
 * Curated opening theory moves for the first 4 plies of Ultimate Tic-Tac-Toe.
 * Center (B2·b2) is strongest theoretically, followed by strategic corner/center routing.
 */
const OPENING_KEY_MOVES: Record<string, string[]> = {
  // Ply 0: Initial empty board -> Center-Center is classic main line; corners also solid theory
  'root': ['B2·b2', 'A1·a1', 'C1·c1', 'A3·a3', 'C3·c3', 'B2·a1', 'B2·c3'],
  // Ply 1 after B2·b2: forced in B2 -> corners or edges inside B2
  'B2·b2': ['B2·a1', 'B2·c1', 'B2·a3', 'B2·c3', 'B2·b1', 'B2·a2'],
  // Ply 1 after corners -> play center cell of that corner or mirror opposite
  'A1·a1': ['A1·b2', 'A1·c3', 'A1·c1', 'A1·a3'],
  'C1·c1': ['C1·b2', 'C1·a3', 'C1·a1', 'C1·c3'],
  'A3·a3': ['A3·b2', 'A3·c1', 'A3·a1', 'A3·c3'],
  'C3·c3': ['C3·b2', 'C3·a1', 'C3·c1', 'C3·a3'],
};

function getPlacedMovesSignature(state: GameState): string | null {
  if (state.moveCount === 0) return 'root';
  if (state.moveCount === 1) {
    for (let b = 0; b < 9; b++) {
      const lx = state.localX[b];
      if (lx !== 0) {
        for (let c = 0; c < 9; c++) {
          if (lx & (1 << c)) {
            return formatMove({ board: b, cell: c });
          }
        }
      }
    }
  }
  return null;
}

/**
 * Checks whether a move in the given state qualifies as Opening Book theory (plies 0..3).
 */
export function isBookMove(state: GameState, move: Move): boolean {
  if (state.moveCount > 3) return false;
  const sig = getPlacedMovesSignature(state);
  const notation = formatMove(move);

  if (sig && OPENING_KEY_MOVES[sig]) {
    return OPENING_KEY_MOVES[sig].includes(notation);
  }

  // Plies 2..3: playing into center cell (b2) or any non-free-move corner/center cell
  // when board has no mistakes yet counts as sound opening theory
  if (state.moveCount <= 3) {
    if (move.cell === 4) return true;
    const isCornerCell = move.cell === 0 || move.cell === 2 || move.cell === 6 || move.cell === 8;
    if (move.board === 4 && isCornerCell) return true;
    if (isCornerCell) return true;
  }

  return false;
}

/**
 * Picks a weighted opening book move for bots using opening theory.
 */
export function pickBookMove(state: GameState, preferOptimal = false): Move | null {
  if (state.moveCount > 2) return null;
  const legal = getLegalMoves(state);
  if (legal.length === 0) return null;

  const sig = getPlacedMovesSignature(state);
  if (sig && OPENING_KEY_MOVES[sig]) {
    const candidates = OPENING_KEY_MOVES[sig]
      .map((not) => legal.find((m) => formatMove(m) === not))
      .filter((m): m is Move => Boolean(m));

    if (candidates.length > 0) {
      if (preferOptimal) return candidates[0];
      // Weighted bias toward earlier (stronger) book lines
      const r = Math.random();
      if (r < 0.55 || candidates.length === 1) return candidates[0];
      const idx = 1 + Math.floor(Math.random() * (candidates.length - 1));
      return candidates[idx];
    }
  }

  return null;
}
