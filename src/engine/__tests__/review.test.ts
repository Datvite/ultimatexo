import { describe, expect, it } from 'vitest';
import { generateCoachInsight } from '../coach';
import { fenToState } from '../notation';
import { applyMove, createInitialState } from '../rules';
import { analyzeGame, classifyMove, computeAccuracy } from '../review';
import { Move } from '../types';

describe('Move Classification, CAPS Accuracy & Virtual Coach', () => {
  it('classifies center opening move as Book', () => {
    const s0 = createInitialState();
    const m: Move = { board: 4, cell: 4 };
    const s1 = applyMove(s0, m);
    const res = classifyMove({
      stateBefore: s0,
      stateAfter: s1,
      playedMove: m,
      bestMove: m,
      bestEvalCp: 40,
      playedEvalCp: 40,
      bestWinPctX: 54,
      playedWinPctX: 54,
      secondBestWinPctX: 51,
      prevWinPctLoss: 0,
    });
    expect(res.classification).toBe('book');
  });

  it('classifies unique critical survival move as Great', () => {
    let s = createInitialState();
    for (const mv of [
      { board: 4, cell: 4 },
      { board: 4, cell: 0 },
      { board: 0, cell: 4 },
      { board: 4, cell: 2 },
    ]) {
      s = applyMove(s, mv);
    }
    const m: Move = { board: 2, cell: 4 };
    const sAfter = applyMove(s, m);
    const res = classifyMove({
      stateBefore: s,
      stateAfter: sAfter,
      playedMove: m,
      bestMove: m,
      bestEvalCp: 120,
      playedEvalCp: 120,
      bestWinPctX: 62,
      playedWinPctX: 62,
      secondBestWinPctX: 40, // 22% gap!
      prevWinPctLoss: 0,
    });
    expect(res.classification).toBe('great');
  });

  it('classifies severe Win% collapse or walking into mate as Blunder', () => {
    const s = fenToState('OOO....../OOO....../OO..XX.../XXX....../....X..O./........./........./........./......... X 4');
    const blunderMove: Move = { board: 4, cell: 3 }; // gives free move to O who immediately wins!
    const sAfter = applyMove(s, blunderMove);

    const res = classifyMove({
      stateBefore: s,
      stateAfter: sAfter,
      playedMove: blunderMove,
      bestMove: { board: 4, cell: 1 },
      bestEvalCp: -100,
      playedEvalCp: -99999,
      bestWinPctX: 40,
      playedWinPctX: 0.1,
      secondBestWinPctX: 35,
      prevWinPctLoss: 0,
    });
    expect(res.classification).toBe('blunder');

    const coach = generateCoachInsight({
      stateBefore: s,
      stateAfter: sAfter,
      playedMove: blunderMove,
      bestMove: { board: 4, cell: 1 },
      classification: 'blunder',
      winPctLoss: 39.9,
      prevWinPctLoss: 0,
      secondBestGapPct: 5,
      evalBeforeCp: -100,
      evalAfterCp: -99999,
      mateAfter: -1,
      bestMate: null,
      pvPlayed: [{ board: 2, cell: 2 }],
      pvBest: [{ board: 4, cell: 1 }],
    });

    expect(coach.motifs).toContain('FREE_MOVE_GIFT');
    expect(coach.message.toLowerCase()).toContain('free move');
    expect(coach.followUpPv.length).toBeGreaterThan(0);
  });

  it('computes bounded, monotonic CAPS accuracy scores', () => {
    const perfect = computeAccuracy([0, 0, 0, 0]);
    const solid = computeAccuracy([1, 2, 3, 1.5]);
    const sloppy = computeAccuracy([10, 18, 28, 15]);
    expect(perfect).toBeGreaterThanOrEqual(99);
    expect(perfect).toBeLessThanOrEqual(100);
    expect(solid).toBeGreaterThan(sloppy);
    expect(sloppy).toBeGreaterThanOrEqual(0);
  });

  it('analyzes a full move list and outputs GameReviewResult', () => {
    const sampleMoves: Move[] = [
      { board: 4, cell: 4 },
      { board: 4, cell: 0 },
      { board: 0, cell: 4 },
      { board: 4, cell: 2 },
      { board: 2, cell: 4 },
      { board: 4, cell: 8 },
    ];
    const progressCalls: number[] = [];
    const review = analyzeGame(
      sampleMoves,
      { depth: 3, timePerMoveMs: 40 },
      (cur) => progressCalls.push(cur)
    );
    expect(review.moves).toHaveLength(6);
    expect(progressCalls).toEqual([1, 2, 3, 4, 5, 6]);
    expect(review.accuracyX).toBeGreaterThan(0);
    expect(review.accuracyO).toBeGreaterThan(0);
    expect(review.moves[0].classification).toBe('book');
  });
});
