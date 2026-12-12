import fs from 'fs';
import path from 'path';
import { BOT_PROFILES, pickBotMove } from '../src/engine/bots';
import { MATE_THRESHOLD, evaluateState } from '../src/engine/eval';
import { fenToState, formatBoard, formatMove, stateToFen } from '../src/engine/notation';
import {
  POPCOUNT_TABLE,
  WIN_MASKS,
  applyMove,
  createInitialState,
  getLegalMoves,
  isLegalMove,
} from '../src/engine/rules';
import { evaluatePlayedMove, searchBestMove } from '../src/engine/search';
import { GameState, Move, PuzzleRecord } from '../src/engine/types';
import { getDb } from '../src/server/db';

const QUOTAS: Record<number, number> = {
  1: 20, // Warm-ups for Puzzle Rush Score 0-2
  2: 65, // Tactical Combos (3 plies)
  3: 70, // Deep Combinations (5 plies)
  4: 35, // Master Combos (7 plies)
  5: 15, // Grandmaster Combos (9 plies)
};

const TOTAL_TARGET = Object.values(QUOTAS).reduce((a, b) => a + b, 0); // 205

function sameMove(a: Move | null, b: Move | null): boolean {
  return Boolean(a && b && a.board === b.board && a.cell === b.cell);
}

function countMacroTwoInRow(state: GameState, player: 1 | -1): number {
  const myMacro = player === 1 ? state.macroX : state.macroO;
  const oppMacro = player === 1 ? state.macroO : state.macroX;
  let c = 0;
  for (const mask of WIN_MASKS) {
    if (((oppMacro | state.macroDraw) & mask) === 0 && POPCOUNT_TABLE[myMacro & mask] === 2) {
      c++;
    }
  }
  return c;
}

function buildStepExplanation(
  stateBefore: GameState,
  move: Move,
  oppReply: Move | null,
  stepIdx: number,
  totalSteps: number,
  isTrap: boolean
): string {
  const mover = stateBefore.turn;
  const after = applyMove(stateBefore, move);
  const moveStr = formatMove(move);
  const boardStr = formatBoard(move.board);
  const routeStr = formatBoard(move.cell);

  const wonMacro =
    (mover === 1 && after.status === 'X_won') ||
    (mover === -1 && after.status === 'O_won');
  const myBefore = mover === 1 ? stateBefore.macroX : stateBefore.macroO;
  const myAfter = mover === 1 ? after.macroX : after.macroO;
  const wonLocal = POPCOUNT_TABLE[myAfter] > POPCOUNT_TABLE[myBefore];
  const gaveFree = after.status === 'playing' && after.activeBoard === -1;

  if (wonMacro) {
    return `Step ${stepIdx + 1}/${totalSteps}: ${moveStr} claims ${boardStr} to complete 3 macro boards in a row and win immediately.`;
  }
  if (gaveFree && !wonLocal) {
    return `Step ${stepIdx + 1}/${totalSteps}: ${moveStr} sacrifices a Free Move to overload key macro lines${oppReply ? `, forcing ${formatMove(oppReply)}` : ''}.`;
  }
  if (wonLocal) {
    return `Step ${stepIdx + 1}/${totalSteps}: ${moveStr} captures board ${boardStr}${oppReply ? ` and forces your opponent to defend with ${formatMove(oppReply)}` : ` while routing safely to ${routeStr}`}.`;
  }
  if (stepIdx === 0 && isTrap) {
    return `Step 1/${totalSteps}: Avoid the greedy capture—${moveStr} is a quiet forcing move that routes into ${routeStr} with a decisive follow-up.`;
  }
  return `Step ${stepIdx + 1}/${totalSteps}: ${moveStr} tightens macro control and steers play into ${routeStr}${oppReply ? `, leaving ${formatMove(oppReply)} as the only defense` : ''}.`;
}

function buildMetadata(
  initialState: GameState,
  solutionMoves: Move[],
  bestFirstScoreCp: number,
  secondFirstScoreCp: number,
  firstMateIn: number | null,
  finalEvalCp: number,
  isHorizonTrap: boolean,
  stepExplanations: string[]
): {
  themes: string[];
  rating: number;
  evalBeforeCp: number;
  evalAfterCp: number;
  evalGapCp: number;
  coachHint: string;
  coachExplanation: string;
} {
  const mover = initialState.turn;
  const firstMove = solutionMoves[0];
  const afterFirst = applyMove(initialState, firstMove);
  const finalState = solutionMoves.reduce((s, m) => applyMove(s, m), initialState);
  const playerMoveCount = Math.ceil(solutionMoves.length / 2);

  const themes: string[] = [];
  const wonGameAtEnd =
    (mover === 1 && finalState.status === 'X_won') ||
    (mover === -1 && finalState.status === 'O_won');
  const wonGameImmediately =
    (mover === 1 && afterFirst.status === 'X_won') ||
    (mover === -1 && afterFirst.status === 'O_won');

  const myMacroBefore = mover === 1 ? initialState.macroX : initialState.macroO;
  const myMacroAfterFirst = mover === 1 ? afterFirst.macroX : afterFirst.macroO;
  const firstWinsLocal = POPCOUNT_TABLE[myMacroAfterFirst] > POPCOUNT_TABLE[myMacroBefore];
  const quietFirstMove = !firstWinsLocal && !wonGameImmediately;
  const firstGivesFree = afterFirst.status === 'playing' && afterFirst.activeBoard === -1;

  const sideSecond = secondFirstScoreCp * mover;
  const sideBest = bestFirstScoreCp * mover;
  const evalGapCp = Math.max(0, Math.round(sideBest - sideSecond));
  const isDefensiveSave = sideSecond <= -180 && sideBest >= -50 && !wonGameImmediately;
  const createsFork =
    countMacroTwoInRow(finalState, mover) >= 2 &&
    countMacroTwoInRow(initialState, mover) < 2;

  if (isHorizonTrap) themes.push('Horizon Trap');
  if (wonGameAtEnd) themes.push('Macro Win');
  if (firstMateIn !== null && playerMoveCount >= 2) themes.push('Forced Mate');
  if (firstGivesFree && !wonGameImmediately) themes.push('Sacrifice');
  if (createsFork) themes.push('Fork');
  if (isDefensiveSave) themes.push('Defensive Save');
  if (initialState.activeBoard === -1) themes.push('Free-Move Trap');
  if (quietFirstMove && playerMoveCount >= 2) themes.push('Quiet Routing');
  if (firstWinsLocal && !wonGameImmediately) themes.push('Board Capture');
  if (themes.length === 0) themes.push('Tactical Combo');

  // Calibrate rating 700..2600 strictly reflecting move depth + traps + quiet routing
  let rating = 740;
  if (playerMoveCount === 1) {
    rating = initialState.activeBoard === -1 ? 860 : 740;
  } else if (playerMoveCount === 2) {
    rating = 1080;
  } else if (playerMoveCount === 3) {
    rating = 1540;
  } else if (playerMoveCount === 4) {
    rating = 2020;
  } else {
    rating = 2360;
  }

  if (isHorizonTrap) rating += 190;
  if (quietFirstMove && playerMoveCount >= 2) rating += 110;
  if (themes.includes('Sacrifice')) rating += 130;
  if (themes.includes('Defensive Save')) rating += 100;
  if (initialState.activeBoard === -1 && playerMoveCount >= 2) rating += 80;

  const jitter = ((firstMove.board * 23 + firstMove.cell * 37 + initialState.moveCount * 11) % 140) - 70;
  rating = Math.max(700, Math.min(2600, Math.round((rating + jitter) / 10) * 10));

  const targetBoardStr = formatBoard(firstMove.board);
  let coachHint = `Calculate a ${playerMoveCount}-move forcing sequence starting in ${targetBoardStr}.`;
  if (playerMoveCount === 1) {
    coachHint = `Spot the immediate winning strike in ${targetBoardStr}.`;
  } else if (isHorizonTrap) {
    coachHint = `Watch out for a greedy trap! Look past the obvious move and check your opponent's reply after ${targetBoardStr}.`;
  } else if (initialState.activeBoard === -1) {
    coachHint = `You hold a Free Move—choose the board that starts a ${playerMoveCount}-move winning chain.`;
  } else if (isDefensiveSave) {
    coachHint = `Neutralize the immediate threat in ${targetBoardStr} and follow through for ${playerMoveCount} moves.`;
  }

  const evalBeforeCp = evaluateState(initialState);
  const evalAfterCp = finalEvalCp;
  const coachExplanation =
    stepExplanations.length > 0
      ? stepExplanations.join(' ')
      : `${formatMove(firstMove)} launches the optimal continuation.`;

  return {
    themes: themes.slice(0, 3),
    rating,
    evalBeforeCp,
    evalAfterCp,
    evalGapCp,
    coachHint,
    coachExplanation,
  };
}

function generateDeepPuzzles(): PuzzleRecord[] {
  const collected = new Map<string, PuzzleRecord>();
  const bucketCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const bots = [BOT_PROFILES[2], BOT_PROFILES[3], BOT_PROFILES[4], BOT_PROFILES[5]];

  const allBucketsFull = () =>
    [1, 2, 3, 4, 5].every((k) => bucketCounts[k] >= QUOTAS[k]);

  const maxGames = 950;
  let gameIdx = 0;

  while (!allBucketsFull() && gameIdx < maxGames) {
    gameIdx++;
    let state = createInitialState();
    let prevMove: Move | null = null;
    const botX = bots[gameIdx % bots.length];
    const botO = bots[(gameIdx + 1) % bots.length];

    // Varied early plies so candidate middlegames explore rich asymmetric shapes
    const randomPlies = 3 + (gameIdx % 6);

    while (state.status === 'playing' && state.moveCount < 58) {
      const legal = getLegalMoves(state);
      if (legal.length === 0) break;

      let chosenMove: Move;
      if (state.moveCount < randomPlies || (state.moveCount % 6 === 0 && gameIdx % 2 === 0)) {
        chosenMove = legal[Math.floor(Math.random() * legal.length)];
      } else {
        const bot = state.turn === 1 ? botX : botO;
        chosenMove = pickBotMove(state, bot).move;
      }

      // Candidate scan starting from move 10
      if (state.moveCount >= 10 && legal.length >= 2) {
        const fen = stateToFen(state);
        if (!collected.has(fen)) {
          // Stage 1: Fast pre-filter (depth 4)
          const fast = searchBestMove(state, {
            maxDepth: 4,
            maxTimeMs: 28,
            multiPV: 2,
          });
          const fBest = fast.lines[0];
          const fSecond = fast.lines[1];

          if (fBest && fSecond) {
            const mover = state.turn;
            const fastGap = (fBest.scoreCp - fSecond.scoreCp) * mover;
            const fastMateUnique =
              fBest.mateIn !== null &&
              Math.sign(fBest.scoreCp) === mover &&
              (fSecond.mateIn === null || Math.sign(fSecond.scoreCp) !== mover || fastGap >= 300);

            if (fastGap >= 150 || fastMateUnique) {
              // Stage 2: Deep verification (depth 6)
              const deep = searchBestMove(state, {
                maxDepth: 6,
                maxTimeMs: 85,
                multiPV: 2,
              });
              const dBest = deep.lines[0];
              const dSecond = deep.lines[1];

              if (dBest && dSecond) {
                const deepGap = (dBest.scoreCp - dSecond.scoreCp) * mover;
                const deepSide = dBest.scoreCp * mover;
                const deepSecondSide = dSecond.scoreCp * mover;

                const isSoundStart =
                  (deepGap >= 170 && (deepSide >= 120 || (deepSecondSide <= -180 && deepSide >= -50))) ||
                  (dBest.mateIn !== null &&
                    Math.sign(dBest.scoreCp) === mover &&
                    (dSecond.mateIn === null || Math.sign(dSecond.scoreCp) !== mover || deepGap >= 320));

                if (isSoundStart) {
                  // Horizon Trap Check (compare depth 1-2 greedy choice against deep best move)
                  let isHorizonTrap = false;
                  for (const trapDepth of [1, 2]) {
                    const shallow = searchBestMove(state, {
                      maxDepth: trapDepth,
                      maxTimeMs: 14,
                      multiPV: 1,
                    });
                    if (shallow.bestMove && !sameMove(shallow.bestMove, dBest.move)) {
                      const trapCheck = evaluatePlayedMove(state, shallow.bestMove, 5, 45);
                      const trapGap = (dBest.scoreCp - trapCheck.scoreCp) * mover;
                      if (trapGap >= 135) {
                        isHorizonTrap = true;
                        break;
                      }
                    }
                  }

                  // Extend forcing chain up to 5 player moves (9 plies)
                  const solutionMoves: Move[] = [dBest.move];
                  const stepSnapshots: { before: GameState; move: Move; oppReply: Move | null }[] = [];
                  let sim = applyMove(state, dBest.move);
                  let lastOppReply: Move | null = null;
                  let finalEvalCp = dBest.scoreCp;

                  while (sim.status === 'playing' && Math.ceil(solutionMoves.length / 2) < 5) {
                    // Opponent strongest defensive reply
                    const oppRes = searchBestMove(sim, {
                      maxDepth: 5,
                      maxTimeMs: 55,
                      multiPV: 1,
                    });
                    if (!oppRes.bestMove || !isLegalMove(sim, oppRes.bestMove)) break;

                    const oppReply = oppRes.bestMove;
                    const afterOpp = applyMove(sim, oppReply);
                    if (afterOpp.status !== 'playing') break;

                    // Player next move must also have a clear unique advantage
                    const pNextRes = searchBestMove(afterOpp, {
                      maxDepth: 6,
                      maxTimeMs: 75,
                      multiPV: 2,
                    });
                    const pNextBest = pNextRes.lines[0];
                    const pNextSecond = pNextRes.lines[1];
                    if (!pNextBest || !isLegalMove(afterOpp, pNextBest.move)) break;

                    const nextGap = pNextSecond
                      ? (pNextBest.scoreCp - pNextSecond.scoreCp) * mover
                      : 500;
                    const isUniqueMateStep =
                      pNextBest.mateIn !== null &&
                      Math.sign(pNextBest.scoreCp) === mover &&
                      (!pNextSecond ||
                        pNextSecond.mateIn === null ||
                        Math.sign(pNextSecond.scoreCp) !== mover ||
                        nextGap >= 200);
                    const isForcingNext = nextGap >= 130 || isUniqueMateStep;

                    if (!isForcingNext) break;

                    // Record previous player move paired with this opponent defense
                    stepSnapshots.push({
                      before:
                        solutionMoves.length === 1
                          ? state
                          : applyMoves(state, solutionMoves.slice(0, -1)),
                      move: solutionMoves[solutionMoves.length - 1],
                      oppReply,
                    });

                    solutionMoves.push(oppReply, pNextBest.move);
                    lastOppReply = oppReply;
                    finalEvalCp = pNextBest.scoreCp;
                    sim = applyMove(afterOpp, pNextBest.move);
                  }

                  // Push final player move snapshot
                  stepSnapshots.push({
                    before:
                      solutionMoves.length === 1
                        ? state
                        : applyMoves(state, solutionMoves.slice(0, -1)),
                    move: solutionMoves[solutionMoves.length - 1],
                    oppReply: null,
                  });
                  void lastOppReply;

                  // Final eval after full chain
                  if (sim.status !== 'playing') {
                    finalEvalCp = evaluateState(sim);
                  } else {
                    const endSearch = searchBestMove(sim, {
                      maxDepth: 4,
                      maxTimeMs: 35,
                      multiPV: 1,
                    });
                    finalEvalCp = endSearch.scoreCp;
                  }

                  const finalSideEval = finalEvalCp * mover;
                  const playerMoveCount = Math.ceil(solutionMoves.length / 2);

                  // Payoff verification: either clear winning edge, forced mate, or true defensive save
                  const validPayoff =
                    finalSideEval >= 150 ||
                    Math.abs(finalEvalCp) >= MATE_THRESHOLD ||
                    (deepSecondSide <= -200 && finalSideEval >= -50);

                  if (validPayoff && bucketCounts[playerMoveCount] < QUOTAS[playerMoveCount]) {
                    // Verify full legality round-trip
                    let verify = fenToState(fen);
                    let legalOk = true;
                    for (const m of solutionMoves) {
                      if (!isLegalMove(verify, m)) {
                        legalOk = false;
                        break;
                      }
                      verify = applyMove(verify, m);
                    }

                    if (legalOk) {
                      const stepExplanations = stepSnapshots.map((snap, idx) =>
                        buildStepExplanation(
                          snap.before,
                          snap.move,
                          snap.oppReply,
                          idx,
                          playerMoveCount,
                          isHorizonTrap
                        )
                      );

                      const meta = buildMetadata(
                        state,
                        solutionMoves,
                        dBest.scoreCp,
                        dSecond.scoreCp,
                        dBest.mateIn,
                        finalEvalCp,
                        isHorizonTrap,
                        stepExplanations
                      );

                      collected.set(fen, {
                        id: `puz_${String(collected.size + 1).padStart(4, '0')}`,
                        fen,
                        setupMove: prevMove,
                        solutionMoves,
                        playerMoveCount,
                        rating: meta.rating,
                        evalBeforeCp: meta.evalBeforeCp,
                        evalAfterCp: meta.evalAfterCp,
                        evalGapCp: meta.evalGapCp,
                        isHorizonTrap,
                        themes: meta.themes,
                        coachHint: meta.coachHint,
                        coachExplanation: meta.coachExplanation,
                        stepExplanations,
                      });

                      bucketCounts[playerMoveCount]++;
                      if (collected.size >= TOTAL_TARGET) break;
                    }
                  }
                }
              }
            }
          }
        }
      }

      prevMove = chosenMove;
      state = applyMove(state, chosenMove);
    }
  }

  console.log('Bucket counts by playerMoveCount:', bucketCounts);
  return Array.from(collected.values()).sort((a, b) => a.rating - b.rating);
}

function applyMoves(initial: GameState, moves: Move[]): GameState {
  let cur = initial;
  for (const m of moves) cur = applyMove(cur, m);
  return cur;
}

async function main() {
  const startedAt = Date.now();
  console.log('Composing deep multi-move Ultimate Tic-Tac-Toe puzzles (depth 6 verification)...');
  const puzzles = generateDeepPuzzles();
  const traps = puzzles.filter((p) => p.isHorizonTrap).length;
  const multi = puzzles.filter((p) => p.playerMoveCount >= 2).length;
  console.log(
    `Generated ${puzzles.length} puzzles (${multi} multi-move, ${traps} horizon traps) in ${((Date.now() - startedAt) / 1000).toFixed(1)}s`
  );

  const dataDir = path.join(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }

  const snapshotPath = path.join(dataDir, 'puzzles.seed.json');
  fs.writeFileSync(snapshotPath, JSON.stringify(puzzles, null, 2), 'utf-8');
  console.log(`Saved snapshot to ${snapshotPath}`);

  const db = getDb();
  const upsert = db.prepare(`
    INSERT INTO puzzles (
      id, fen, setup_move_json, solution_json, rating, themes_json, coach_hint, coach_explanation,
      move_count, eval_before_cp, eval_after_cp, eval_gap_cp, is_horizon_trap, step_explanations_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(fen) DO UPDATE SET
      id = excluded.id,
      setup_move_json = excluded.setup_move_json,
      solution_json = excluded.solution_json,
      rating = excluded.rating,
      themes_json = excluded.themes_json,
      coach_hint = excluded.coach_hint,
      coach_explanation = excluded.coach_explanation,
      move_count = excluded.move_count,
      eval_before_cp = excluded.eval_before_cp,
      eval_after_cp = excluded.eval_after_cp,
      eval_gap_cp = excluded.eval_gap_cp,
      is_horizon_trap = excluded.is_horizon_trap,
      step_explanations_json = excluded.step_explanations_json
  `);

  db.exec('BEGIN');
  try {
    db.exec('DELETE FROM puzzles');
    for (const p of puzzles) {
      upsert.run(
        p.id,
        p.fen,
        p.setupMove ? JSON.stringify(p.setupMove) : null,
        JSON.stringify(p.solutionMoves),
        p.rating,
        JSON.stringify(p.themes),
        p.coachHint,
        p.coachExplanation,
        p.playerMoveCount,
        p.evalBeforeCp,
        p.evalAfterCp,
        p.evalGapCp,
        p.isHorizonTrap ? 1 : 0,
        JSON.stringify(p.stepExplanations)
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM puzzles').get();
  console.log(`SQLite puzzles table count: ${countRow?.cnt}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
