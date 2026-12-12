import { POPCOUNT_TABLE, WIN_MASKS, getClosedMacroMask } from './rules';
import { GameState } from './types';

export const MATE_SCORE = 100000;
export const MATE_THRESHOLD = 90000;

const BOARD_BASE_VALUE = [115, 95, 115, 95, 145, 95, 115, 95, 115] as const;

// How many macro lines pass through each board (for quick static fallback)
// Center (4) = 4, Corners (0,2,6,8) = 3, Edges (1,3,5,7) = 2
const BOARD_MISSING_INDEX_BY_MASK: readonly [number, number, number][] = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

// Reusable buffers to keep evaluateState zero-allocation inside search
const liveLinesX = new Uint8Array(9);
const liveLinesO = new Uint8Array(9);

/**
 * Evaluates a position in centipawn-equivalent units from X's perspective
 * (+ = X advantage, - = O advantage).
 * Strictly zero-sum symmetric under X/O swap.
 */
export function evaluateState(state: GameState): number {
  if (state.status === 'X_won') return MATE_SCORE;
  if (state.status === 'O_won') return -MATE_SCORE;
  if (state.status === 'draw') return 0;

  let score = 0;

  liveLinesX.fill(0);
  liveLinesO.fill(0);

  let xTwoInRow = 0;
  let oTwoInRow = 0;
  let xCriticalMask = 0;
  let oCriticalMask = 0;

  const macroX = state.macroX;
  const macroO = state.macroO;
  const macroDraw = state.macroDraw;
  const closed = macroX | macroO | macroDraw;

  for (let i = 0; i < 8; i++) {
    const mask = WIN_MASKS[i];
    const hasX = (macroX & mask) !== 0;
    const hasO = (macroO & mask) !== 0;
    const hasD = (macroDraw & mask) !== 0;

    if (!hasO && !hasD) {
      const count = POPCOUNT_TABLE[macroX & mask];
      const cells = BOARD_MISSING_INDEX_BY_MASK[i];
      liveLinesX[cells[0]]++;
      liveLinesX[cells[1]]++;
      liveLinesX[cells[2]]++;

      if (count === 2) {
        score += 290;
        xTwoInRow++;
        xCriticalMask |= mask & ~macroX;
      } else if (count === 1) {
        score += 38;
      }
    }

    if (!hasX && !hasD) {
      const count = POPCOUNT_TABLE[macroO & mask];
      const cells = BOARD_MISSING_INDEX_BY_MASK[i];
      liveLinesO[cells[0]]++;
      liveLinesO[cells[1]]++;
      liveLinesO[cells[2]]++;

      if (count === 2) {
        score -= 290;
        oTwoInRow++;
        oCriticalMask |= mask & ~macroO;
      } else if (count === 1) {
        score -= 38;
      }
    }
  }

  if (xTwoInRow >= 2) score += 240 * (xTwoInRow - 1);
  if (oTwoInRow >= 2) score -= 240 * (oTwoInRow - 1);

  // Local board ownership & undecided board tactical potential
  for (let b = 0; b < 9; b++) {
    const bit = 1 << b;
    if (macroX & bit) {
      score += Math.round(BOARD_BASE_VALUE[b] * (0.35 + 0.32 * liveLinesX[b]));
      continue;
    }
    if (macroO & bit) {
      score -= Math.round(BOARD_BASE_VALUE[b] * (0.35 + 0.32 * liveLinesO[b]));
      continue;
    }
    if (macroDraw & bit) {
      continue;
    }

    const lx = state.localX[b];
    const lo = state.localO[b];

    let xLocalPts = 0;
    let oLocalPts = 0;
    let xThreats = 0;
    let oThreats = 0;

    for (let i = 0; i < 8; i++) {
      const mask = WIN_MASKS[i];
      if ((lo & mask) === 0) {
        const c = POPCOUNT_TABLE[lx & mask];
        if (c === 2) {
          xThreats++;
          xLocalPts += 28;
        } else if (c === 1) {
          xLocalPts += 6;
        }
      }
      if ((lx & mask) === 0) {
        const c = POPCOUNT_TABLE[lo & mask];
        if (c === 2) {
          oThreats++;
          oLocalPts += 28;
        } else if (c === 1) {
          oLocalPts += 6;
        }
      }
    }

    if (xThreats >= 2) xLocalPts += 42 * (xThreats - 1);
    if (oThreats >= 2) oLocalPts += 42 * (oThreats - 1);

    // Center & corner cell weights inside undecided board
    if (lx & (1 << 4)) xLocalPts += 11;
    if (lo & (1 << 4)) oLocalPts += 11;
    xLocalPts += POPCOUNT_TABLE[lx & 0b101000101] * 4;
    oLocalPts += POPCOUNT_TABLE[lo & 0b101000101] * 4;

    const relX = 0.4 + 0.32 * liveLinesX[b] + ((xCriticalMask & bit) ? 1.1 : 0);
    const relO = 0.4 + 0.32 * liveLinesO[b] + ((oCriticalMask & bit) ? 1.1 : 0);

    score += Math.round(xLocalPts * relX - oLocalPts * relO);
  }

  // Free move tempo bonus
  if (state.activeBoard === -1 || (closed & (1 << state.activeBoard)) !== 0) {
    score += 85 * state.turn;
  } else {
    // Immediate local board win tempo if side to move can capture activeBoard right now
    const b = state.activeBoard;
    const myLocal = state.turn === 1 ? state.localX[b] : state.localO[b];
    const oppLocal = state.turn === 1 ? state.localO[b] : state.localX[b];
    for (let i = 0; i < 8; i++) {
      const mask = WIN_MASKS[i];
      if ((oppLocal & mask) === 0 && POPCOUNT_TABLE[myLocal & mask] === 2) {
        score += 36 * state.turn;
        break;
      }
    }
  }

  // Slight first-move initiative compensation when position is otherwise balanced
  void getClosedMacroMask;
  return score;
}

/**
 * Converts centipawn score (from X perspective) to X win probability in [0, 100].
 */
export function scoreToWinPctX(scoreCp: number): number {
  if (scoreCp >= MATE_THRESHOLD) return 99.9;
  if (scoreCp <= -MATE_THRESHOLD) return 0.1;
  const clamped = Math.max(-2500, Math.min(2500, scoreCp));
  return 100 / (1 + Math.exp(-0.0042 * clamped));
}

export function extractMateIn(scoreCp: number): number | null {
  if (scoreCp >= MATE_THRESHOLD) {
    const plies = Math.max(1, MATE_SCORE - scoreCp);
    return Math.ceil(plies / 2);
  }
  if (scoreCp <= -MATE_THRESHOLD) {
    const plies = Math.max(1, MATE_SCORE + scoreCp);
    return -Math.ceil(plies / 2);
  }
  return null;
}

export function formatEvalLabel(scoreCp: number, mateIn?: number | null): string {
  const m = mateIn !== undefined ? mateIn : extractMateIn(scoreCp);
  if (m !== null) {
    return m > 0 ? `M${m}` : `-M${Math.abs(m)}`;
  }
  const pawns = scoreCp / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return pawns > 0 ? `+${pawns.toFixed(1)}` : pawns.toFixed(1);
}
