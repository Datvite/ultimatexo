import { GameState, GameStatus, Move, Player } from './types';

/** 8 winning bitmasks on a 3x3 grid (bits 0..8) */
export const WIN_MASKS = [
  0b000000111, // Row 0 (0,1,2)
  0b000111000, // Row 1 (3,4,5)
  0b111000000, // Row 2 (6,7,8)
  0b001001001, // Col 0 (0,3,6)
  0b010010010, // Col 1 (1,4,7)
  0b100100100, // Col 2 (2,5,8)
  0b100010001, // Diag \ (0,4,8)
  0b001010100, // Diag / (2,4,6)
] as const;

export const WIN_LINE_CELLS: readonly [number, number, number][] = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

export const FULL_BOARD_MASK = 0b111111111; // 511

/**
 * WIN_TABLE[mask] = 0 if no 3-in-a-row, or 1..8 (1-based index into WIN_MASKS)
 */
export const WIN_TABLE = new Uint8Array(512);
export const POPCOUNT_TABLE = new Uint8Array(512);

for (let mask = 0; mask < 512; mask++) {
  let bits = 0;
  let tmp = mask;
  while (tmp) {
    bits += tmp & 1;
    tmp >>= 1;
  }
  POPCOUNT_TABLE[mask] = bits;

  for (let i = 0; i < WIN_MASKS.length; i++) {
    if ((mask & WIN_MASKS[i]) === WIN_MASKS[i]) {
      WIN_TABLE[mask] = i + 1;
      break;
    }
  }
}

/** Deterministic PRNG (xorshift32) for Zobrist keys */
function createZobristGenerator(seed: number) {
  let s = seed >>> 0;
  return () => {
    s ^= s << 13;
    s >>>= 0;
    s ^= s >>> 17;
    s >>>= 0;
    s ^= s << 5;
    s >>>= 0;
    return s;
  };
}

const nextRand32 = createZobristGenerator(0x9e3779b9);

// Zobrist tables: [2 players (0=X,1=O)][81 cells]
const ZOBRIST_PIECE_LO = new Uint32Array(2 * 81);
const ZOBRIST_PIECE_HI = new Uint32Array(2 * 81);
for (let i = 0; i < 2 * 81; i++) {
  ZOBRIST_PIECE_LO[i] = nextRand32();
  ZOBRIST_PIECE_HI[i] = nextRand32();
}

// Active board index 0..9 (where 9 represents -1 / free move)
const ZOBRIST_ACTIVE_LO = new Uint32Array(10);
const ZOBRIST_ACTIVE_HI = new Uint32Array(10);
for (let i = 0; i < 10; i++) {
  ZOBRIST_ACTIVE_LO[i] = nextRand32();
  ZOBRIST_ACTIVE_HI[i] = nextRand32();
}

const ZOBRIST_TURN_LO = nextRand32();
const ZOBRIST_TURN_HI = nextRand32();

export function computeZobristHash(state: Omit<GameState, 'hashLo' | 'hashHi'>): {
  hashLo: number;
  hashHi: number;
} {
  let lo = 0;
  let hi = 0;

  for (let b = 0; b < 9; b++) {
    const bx = state.localX[b];
    const bo = state.localO[b];
    for (let c = 0; c < 9; c++) {
      const bit = 1 << c;
      const idx = b * 9 + c;
      if (bx & bit) {
        lo = (lo ^ ZOBRIST_PIECE_LO[idx]) >>> 0;
        hi = (hi ^ ZOBRIST_PIECE_HI[idx]) >>> 0;
      } else if (bo & bit) {
        lo = (lo ^ ZOBRIST_PIECE_LO[81 + idx]) >>> 0;
        hi = (hi ^ ZOBRIST_PIECE_HI[81 + idx]) >>> 0;
      }
    }
  }

  const activeIdx = state.activeBoard === -1 ? 9 : state.activeBoard;
  lo = (lo ^ ZOBRIST_ACTIVE_LO[activeIdx]) >>> 0;
  hi = (hi ^ ZOBRIST_ACTIVE_HI[activeIdx]) >>> 0;

  if (state.turn === -1) {
    lo = (lo ^ ZOBRIST_TURN_LO) >>> 0;
    hi = (hi ^ ZOBRIST_TURN_HI) >>> 0;
  }

  return { hashLo: lo, hashHi: hi };
}

export function createInitialState(): GameState {
  const base = {
    localX: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    localO: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    macroX: 0,
    macroO: 0,
    macroDraw: 0,
    turn: 1 as Player,
    activeBoard: -1,
    status: 'playing' as GameStatus,
    moveCount: 0,
  };
  const { hashLo, hashHi } = computeZobristHash(base);
  return { ...base, hashLo, hashHi };
}

export function cloneState(state: GameState): GameState {
  return {
    localX: state.localX.slice(),
    localO: state.localO.slice(),
    macroX: state.macroX,
    macroO: state.macroO,
    macroDraw: state.macroDraw,
    turn: state.turn,
    activeBoard: state.activeBoard,
    status: state.status,
    moveCount: state.moveCount,
    hashLo: state.hashLo,
    hashHi: state.hashHi,
  };
}

export function getClosedMacroMask(state: GameState): number {
  return state.macroX | state.macroO | state.macroDraw;
}

export function isBoardDecided(state: GameState, board: number): boolean {
  const bit = 1 << board;
  return (getClosedMacroMask(state) & bit) !== 0;
}

export function getLocalBoardOutcome(state: GameState, board: number): 'X' | 'O' | 'draw' | null {
  const bit = 1 << board;
  if (state.macroX & bit) return 'X';
  if (state.macroO & bit) return 'O';
  if (state.macroDraw & bit) return 'draw';
  return null;
}

export function getMacroWinLine(state: GameState): {
  winner: 'X' | 'O';
  cells: [number, number, number];
} | null {
  if (state.status === 'X_won') {
    const idx = WIN_TABLE[state.macroX];
    if (idx > 0) return { winner: 'X', cells: WIN_LINE_CELLS[idx - 1] };
  } else if (state.status === 'O_won') {
    const idx = WIN_TABLE[state.macroO];
    if (idx > 0) return { winner: 'O', cells: WIN_LINE_CELLS[idx - 1] };
  }
  return null;
}

export function getLegalMoves(state: GameState): Move[] {
  if (state.status !== 'playing') return [];

  const moves: Move[] = [];
  const closed = getClosedMacroMask(state);

  if (state.activeBoard !== -1 && (closed & (1 << state.activeBoard)) === 0) {
    const b = state.activeBoard;
    const occupied = state.localX[b] | state.localO[b];
    for (let c = 0; c < 9; c++) {
      if ((occupied & (1 << c)) === 0) {
        moves.push({ board: b, cell: c });
      }
    }
    return moves;
  }

  for (let b = 0; b < 9; b++) {
    if (closed & (1 << b)) continue;
    const occupied = state.localX[b] | state.localO[b];
    for (let c = 0; c < 9; c++) {
      if ((occupied & (1 << c)) === 0) {
        moves.push({ board: b, cell: c });
      }
    }
  }
  return moves;
}

export function isLegalMove(state: GameState, move: Move): boolean {
  if (state.status !== 'playing') return false;
  if (move.board < 0 || move.board > 8 || move.cell < 0 || move.cell > 8) return false;
  const closed = getClosedMacroMask(state);
  if (closed & (1 << move.board)) return false;
  if (state.activeBoard !== -1 && (closed & (1 << state.activeBoard)) === 0) {
    if (move.board !== state.activeBoard) return false;
  }
  const occupied = state.localX[move.board] | state.localO[move.board];
  return (occupied & (1 << move.cell)) === 0;
}

export interface UndoRecord {
  prevLocalX: number;
  prevLocalO: number;
  prevMacroX: number;
  prevMacroO: number;
  prevMacroDraw: number;
  prevTurn: Player;
  prevActiveBoard: number;
  prevStatus: GameStatus;
  prevMoveCount: number;
  prevHashLo: number;
  prevHashHi: number;
  board: number;
}

/** Mutates state in place for fast tree search; call unmakeMove to restore */
export function makeMove(state: GameState, move: Move): UndoRecord {
  const b = move.board;
  const c = move.cell;
  const undo: UndoRecord = {
    prevLocalX: state.localX[b],
    prevLocalO: state.localO[b],
    prevMacroX: state.macroX,
    prevMacroO: state.macroO,
    prevMacroDraw: state.macroDraw,
    prevTurn: state.turn,
    prevActiveBoard: state.activeBoard,
    prevStatus: state.status,
    prevMoveCount: state.moveCount,
    prevHashLo: state.hashLo,
    prevHashHi: state.hashHi,
    board: b,
  };

  const cellBit = 1 << c;
  const boardBit = 1 << b;
  const oldActiveIdx = state.activeBoard === -1 ? 9 : state.activeBoard;
  let lo = (state.hashLo ^ ZOBRIST_ACTIVE_LO[oldActiveIdx] ^ ZOBRIST_TURN_LO) >>> 0;
  let hi = (state.hashHi ^ ZOBRIST_ACTIVE_HI[oldActiveIdx] ^ ZOBRIST_TURN_HI) >>> 0;

  const pieceIdx = (state.turn === 1 ? 0 : 81) + b * 9 + c;
  lo = (lo ^ ZOBRIST_PIECE_LO[pieceIdx]) >>> 0;
  hi = (hi ^ ZOBRIST_PIECE_HI[pieceIdx]) >>> 0;

  if (state.turn === 1) {
    const nextLocal = state.localX[b] | cellBit;
    state.localX[b] = nextLocal;
    if (WIN_TABLE[nextLocal] !== 0) {
      state.macroX |= boardBit;
      if (WIN_TABLE[state.macroX] !== 0) {
        state.status = 'X_won';
      }
    } else if ((nextLocal | state.localO[b]) === FULL_BOARD_MASK) {
      state.macroDraw |= boardBit;
    }
  } else {
    const nextLocal = state.localO[b] | cellBit;
    state.localO[b] = nextLocal;
    if (WIN_TABLE[nextLocal] !== 0) {
      state.macroO |= boardBit;
      if (WIN_TABLE[state.macroO] !== 0) {
        state.status = 'O_won';
      }
    } else if ((state.localX[b] | nextLocal) === FULL_BOARD_MASK) {
      state.macroDraw |= boardBit;
    }
  }

  const closed = state.macroX | state.macroO | state.macroDraw;
  if (state.status === 'playing' && closed === FULL_BOARD_MASK) {
    state.status = 'draw';
  }

  const nextActive = (closed & (1 << c)) !== 0 ? -1 : c;
  state.activeBoard = nextActive;
  const newActiveIdx = nextActive === -1 ? 9 : nextActive;
  lo = (lo ^ ZOBRIST_ACTIVE_LO[newActiveIdx]) >>> 0;
  hi = (hi ^ ZOBRIST_ACTIVE_HI[newActiveIdx]) >>> 0;

  state.turn = (state.turn === 1 ? -1 : 1) as Player;
  state.moveCount += 1;
  state.hashLo = lo;
  state.hashHi = hi;

  return undo;
}

export function unmakeMove(state: GameState, undo: UndoRecord): void {
  const b = undo.board;
  state.localX[b] = undo.prevLocalX;
  state.localO[b] = undo.prevLocalO;
  state.macroX = undo.prevMacroX;
  state.macroO = undo.prevMacroO;
  state.macroDraw = undo.prevMacroDraw;
  state.turn = undo.prevTurn;
  state.activeBoard = undo.prevActiveBoard;
  state.status = undo.prevStatus;
  state.moveCount = undo.prevMoveCount;
  state.hashLo = undo.prevHashLo;
  state.hashHi = undo.prevHashHi;
}

/** Pure immutable transition */
export function applyMove(state: GameState, move: Move): GameState {
  if (!isLegalMove(state, move)) {
    throw new Error(`Illegal move: board=${move.board}, cell=${move.cell}`);
  }
  const next = cloneState(state);
  makeMove(next, move);
  return next;
}

export function isTerminal(state: GameState): boolean {
  return state.status !== 'playing';
}

export function countBoardsWon(state: GameState): { X: number; O: number; draw: number } {
  return {
    X: POPCOUNT_TABLE[state.macroX],
    O: POPCOUNT_TABLE[state.macroO],
    draw: POPCOUNT_TABLE[state.macroDraw],
  };
}
