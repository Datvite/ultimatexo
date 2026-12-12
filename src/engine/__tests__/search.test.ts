import { describe, expect, it } from 'vitest';
import { BOT_PROFILES, pickBotMove } from '../bots';
import { MATE_THRESHOLD, evaluateState } from '../eval';
import { fenToState } from '../notation';
import { applyMove, createInitialState } from '../rules';
import { searchBestMove } from '../search';

describe('Alpha-Beta Search, Evaluation & Bots', () => {
  it('maintains strict X/O sign symmetry in static evaluation', () => {
    const fenX = 'X..O...../.X...O.../........./....X..../....O..../........./........./........./......... X 4';
    const fenO = 'O..X...../.O...X.../........./....O..../....X..../........./........./........./......... O 4';
    const sX = fenToState(fenX);
    const sO = fenToState(fenO);
    expect(evaluateState(sX)).toBe(-evaluateState(sO));
  });

  it('finds immediate Macro-Win-in-1 (M1) for both X and O', () => {
    const fenX = 'XXX....../XXX....../XX..OO.../........./........./........./........./........./......... X 2';
    const resX = searchBestMove(fenToState(fenX), { maxDepth: 4, maxTimeMs: 120 });
    expect(resX.bestMove).toEqual({ board: 2, cell: 2 });
    expect(resX.scoreCp).toBeGreaterThanOrEqual(MATE_THRESHOLD);
    expect(resX.mateIn).toBe(1);

    const fenO = 'OOO....../OOO....../OO..XX.../........./........./........./........./........./......... O 2';
    const resO = searchBestMove(fenToState(fenO), { maxDepth: 4, maxTimeMs: 120 });
    expect(resO.bestMove).toEqual({ board: 2, cell: 2 });
    expect(resO.scoreCp).toBeLessThanOrEqual(-MATE_THRESHOLD);
    expect(resO.mateIn).toBe(-1);
  });

  it('returns distinct Multi-PV lines ordered by strength', () => {
    const s = applyMove(createInitialState(), { board: 4, cell: 4 });
    const res = searchBestMove(s, { maxDepth: 4, maxTimeMs: 160, multiPV: 3 });
    expect(res.lines).toHaveLength(3);
    // O wants lower/more negative X-perspective scores
    expect(res.lines[0].scoreCp).toBeLessThanOrEqual(res.lines[1].scoreCp);
    expect(res.lines[1].scoreCp).toBeLessThanOrEqual(res.lines[2].scoreCp);
  });

  it('avoids gifting a free move when opponent has an immediate macro win ready', () => {
    // O has boards 0 and 1, and 2-in-a-row in board 2 (missing cell 2).
    // Board 3 is already won by X. If X plays in board 4 cell 3 -> gives O free move -> O wins in board 2!
    const fen = 'OOO....../OOO....../OO..XX.../XXX....../....X..O./........./........./........./......... X 4';
    const res = searchBestMove(fenToState(fen), { maxDepth: 5, maxTimeMs: 180, multiPV: 2 });
    expect(res.bestMove).not.toEqual({ board: 4, cell: 3 });
  });

  it('higher-Elo bot outperforms lower-Elo bot in direct head-to-head match', () => {
    const low = BOT_PROFILES[0]; // Martin-XO 400
    const high = BOT_PROFILES[5]; // Viktor 1900

    let highPoints = 0;
    const rounds = 4;

    for (let r = 0; r < rounds; r++) {
      let s = createInitialState();
      const highIsX = r % 2 === 0;
      while (s.status === 'playing') {
        const useHigh = (s.turn === 1 && highIsX) || (s.turn === -1 && !highIsX);
        const { move } = pickBotMove(s, useHigh ? high : low);
        s = applyMove(s, move);
      }
      if (s.status === 'draw') highPoints += 0.5;
      else if ((s.status === 'X_won' && highIsX) || (s.status === 'O_won' && !highIsX)) {
        highPoints += 1;
      }
    }

    expect(highPoints).toBeGreaterThanOrEqual(3);
  });
});
