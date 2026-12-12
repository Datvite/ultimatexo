import { describe, expect, it } from 'vitest';
import { fenToState, formatMove, parseMove, stateToFen } from '../notation';
import {
  WIN_MASKS,
  WIN_TABLE,
  applyMove,
  createInitialState,
  getLegalMoves,
  isLegalMove,
  makeMove,
  unmakeMove,
} from '../rules';

describe('Ultimate Tic-Tac-Toe Rules & Bitboards', () => {
  it('initializes with all 81 moves legal and free active board', () => {
    const s = createInitialState();
    expect(s.turn).toBe(1);
    expect(s.activeBoard).toBe(-1);
    expect(s.status).toBe('playing');
    expect(getLegalMoves(s)).toHaveLength(81);
  });

  it('detects all 8 winning masks in WIN_TABLE', () => {
    for (const mask of WIN_MASKS) {
      expect(WIN_TABLE[mask]).toBeGreaterThan(0);
    }
    expect(WIN_TABLE[0]).toBe(0);
    expect(WIN_TABLE[0b000000011]).toBe(0);
  });

  it('routes opponent to board matching played cell, and grants Free Move when routed to decided board', () => {
    let s = createInitialState();
    // X plays in B2 (board 4), cell a1 (0) -> O forced into board 0 (A1)
    s = applyMove(s, { board: 4, cell: 0 });
    expect(s.turn).toBe(-1);
    expect(s.activeBoard).toBe(0);
    expect(getLegalMoves(s).every((m) => m.board === 0)).toBe(true);

    // Construct a position where board 0 is already won by X, and X routes O to cell 0
    const customFen = 'XXX....../........./........./........./........./........./........./........./......... X 4';
    const fState = fenToState(customFen);
    const afterRouteToWon = applyMove(fState, { board: 4, cell: 0 });
    expect(afterRouteToWon.activeBoard).toBe(-1);
    expect(getLegalMoves(afterRouteToWon).length).toBeGreaterThan(9);
  });

  it('detects macro 3-in-a-row win immediately upon winning 3rd local board', () => {
    // X already won boards 0 (A1) and 1 (B1); needs cell 8 in board 2 (C1) to complete top row
    const fen = 'XXX....../XXX....../XX..OO.../........./........./........./........./........./......... X 2';
    let s = fenToState(fen);
    expect(s.status).toBe('playing');
    s = applyMove(s, { board: 2, cell: 2 });
    expect(s.status).toBe('X_won');
    expect(getLegalMoves(s)).toHaveLength(0);
  });

  it('round-trips UTTT-FEN and move notation accurately', () => {
    const s0 = createInitialState();
    const s1 = applyMove(s0, { board: 4, cell: 4 });
    const s2 = applyMove(s1, { board: 4, cell: 0 });
    const fen = stateToFen(s2);
    const parsed = fenToState(fen);

    expect(parsed.localX).toEqual(s2.localX);
    expect(parsed.localO).toEqual(s2.localO);
    expect(parsed.activeBoard).toBe(s2.activeBoard);
    expect(parsed.turn).toBe(s2.turn);
    expect(parsed.hashLo).toBe(s2.hashLo);
    expect(parsed.hashHi).toBe(s2.hashHi);

    expect(formatMove({ board: 4, cell: 4 })).toBe('B2·b2');
    expect(parseMove('B2·b2')).toEqual({ board: 4, cell: 4 });
    expect(isLegalMove(s2, { board: 0, cell: 4 })).toBe(true);
    expect(isLegalMove(s2, { board: 4, cell: 1 })).toBe(false);
  });

  it('restores exact state and Zobrist hash across makeMove / unmakeMove', () => {
    const s = createInitialState();
    const origLo = s.hashLo;
    const origHi = s.hashHi;
    const u1 = makeMove(s, { board: 4, cell: 4 });
    const u2 = makeMove(s, { board: 4, cell: 2 });
    expect(s.moveCount).toBe(2);
    unmakeMove(s, u2);
    unmakeMove(s, u1);
    expect(s.moveCount).toBe(0);
    expect(s.hashLo).toBe(origLo);
    expect(s.hashHi).toBe(origHi);
    expect(s.activeBoard).toBe(-1);
    expect(s.turn).toBe(1);
  });
});
