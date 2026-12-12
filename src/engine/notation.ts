import { FULL_BOARD_MASK, WIN_TABLE, computeZobristHash } from './rules';
import { GameState, GameStatus, Move, Player } from './types';

const BOARD_COLS = ['A', 'B', 'C'] as const;
const BOARD_ROWS = ['1', '2', '3'] as const;
const CELL_COLS = ['a', 'b', 'c'] as const;
const CELL_ROWS = ['1', '2', '3'] as const;

export function formatBoard(board: number): string {
  const r = Math.floor(board / 3);
  const c = board % 3;
  return `${BOARD_COLS[c]}${BOARD_ROWS[r]}`;
}

export function formatCell(cell: number): string {
  const r = Math.floor(cell / 3);
  const c = cell % 3;
  return `${CELL_COLS[c]}${CELL_ROWS[r]}`;
}

export function formatMove(move: Move): string {
  return `${formatBoard(move.board)}·${formatCell(move.cell)}`;
}

export function parseMove(text: string): Move | null {
  const cleaned = text.trim().replace(/[.\-·\s]+/g, '');
  if (cleaned.length !== 4) return null;
  const bCol = BOARD_COLS.indexOf(cleaned[0].toUpperCase() as (typeof BOARD_COLS)[number]);
  const bRow = BOARD_ROWS.indexOf(cleaned[1] as (typeof BOARD_ROWS)[number]);
  const cCol = CELL_COLS.indexOf(cleaned[2].toLowerCase() as (typeof CELL_COLS)[number]);
  const cRow = CELL_ROWS.indexOf(cleaned[3] as (typeof CELL_ROWS)[number]);
  if (bCol === -1 || bRow === -1 || cCol === -1 || cRow === -1) return null;
  return {
    board: bRow * 3 + bCol,
    cell: cRow * 3 + cCol,
  };
}

/**
 * Serializes a GameState into UTTT-FEN:
 * 9 local boards separated by '/' (each 9 chars of X, O, .),
 * followed by active turn ('X'|'O') and activeBoard ('0'..'8'|'*').
 */
export function stateToFen(state: GameState): string {
  const boards: string[] = [];
  for (let b = 0; b < 9; b++) {
    let s = '';
    const lx = state.localX[b];
    const lo = state.localO[b];
    for (let c = 0; c < 9; c++) {
      const bit = 1 << c;
      if (lx & bit) s += 'X';
      else if (lo & bit) s += 'O';
      else s += '.';
    }
    boards.push(s);
  }
  const turnChar = state.turn === 1 ? 'X' : 'O';
  const activeChar = state.activeBoard === -1 ? '*' : String(state.activeBoard);
  return `${boards.join('/')} ${turnChar} ${activeChar}`;
}

export function fenToState(fen: string): GameState {
  const parts = fen.trim().split(/\s+/);
  if (parts.length !== 3) {
    throw new Error(`Invalid UTTT-FEN format: "${fen}"`);
  }
  const [boardStr, turnStr, activeStr] = parts;
  const boardParts = boardStr.split('/');
  if (boardParts.length !== 9) {
    throw new Error(`Invalid board segments in UTTT-FEN: "${fen}"`);
  }

  const localX = new Array<number>(9).fill(0);
  const localO = new Array<number>(9).fill(0);
  let macroX = 0;
  let macroO = 0;
  let macroDraw = 0;
  let moveCount = 0;

  for (let b = 0; b < 9; b++) {
    const seg = boardParts[b];
    if (seg.length !== 9) {
      throw new Error(`Invalid local board length at index ${b}`);
    }
    let lx = 0;
    let lo = 0;
    for (let c = 0; c < 9; c++) {
      const ch = seg[c];
      if (ch === 'X') {
        lx |= 1 << c;
        moveCount++;
      } else if (ch === 'O') {
        lo |= 1 << c;
        moveCount++;
      } else if (ch !== '.') {
        throw new Error(`Invalid character "${ch}" in UTTT-FEN`);
      }
    }
    localX[b] = lx;
    localO[b] = lo;
    if (WIN_TABLE[lx] !== 0) {
      macroX |= 1 << b;
    } else if (WIN_TABLE[lo] !== 0) {
      macroO |= 1 << b;
    } else if ((lx | lo) === FULL_BOARD_MASK) {
      macroDraw |= 1 << b;
    }
  }

  if (turnStr !== 'X' && turnStr !== 'O') {
    throw new Error(`Invalid turn "${turnStr}" in UTTT-FEN`);
  }
  const turn: Player = turnStr === 'X' ? 1 : -1;

  let activeBoard = -1;
  if (activeStr !== '*') {
    const parsed = Number(activeStr);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 8) {
      throw new Error(`Invalid activeBoard "${activeStr}" in UTTT-FEN`);
    }
    const closed = macroX | macroO | macroDraw;
    activeBoard = (closed & (1 << parsed)) !== 0 ? -1 : parsed;
  }

  let status: GameStatus = 'playing';
  if (WIN_TABLE[macroX] !== 0) status = 'X_won';
  else if (WIN_TABLE[macroO] !== 0) status = 'O_won';
  else if ((macroX | macroO | macroDraw) === FULL_BOARD_MASK) status = 'draw';

  const base = {
    localX,
    localO,
    macroX,
    macroO,
    macroDraw,
    turn,
    activeBoard,
    status,
    moveCount,
  };
  const { hashLo, hashHi } = computeZobristHash(base);
  return { ...base, hashLo, hashHi };
}
