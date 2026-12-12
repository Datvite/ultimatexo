import { isBookMove } from './book';
import { generateCoachInsight } from './coach';
import { MATE_THRESHOLD, evaluateState, scoreToWinPctX } from './eval';
import { formatMove, stateToFen } from './notation';
import { POPCOUNT_TABLE, applyMove, createInitialState, getClosedMacroMask } from './rules';
import { evaluatePlayedMove, searchBestMove } from './search';
import {
  ClassificationSummary,
  GameReviewResult,
  GameState,
  Move,
  MoveAnalysis,
  MoveClassification,
} from './types';

function emptySummary(): ClassificationSummary {
  return {
    book: 0,
    brilliant: 0,
    great: 0,
    best: 0,
    excellent: 0,
    good: 0,
    inaccuracy: 0,
    mistake: 0,
    miss: 0,
    blunder: 0,
  };
}

function sameMove(a: Move | null, b: Move | null): boolean {
  return Boolean(a && b && a.board === b.board && a.cell === b.cell);
}

export interface ClassifyParams {
  stateBefore: GameState;
  stateAfter: GameState;
  playedMove: Move;
  bestMove: Move | null;
  bestEvalCp: number;
  playedEvalCp: number;
  bestWinPctX: number;
  playedWinPctX: number;
  secondBestWinPctX: number | null;
  prevWinPctLoss: number;
}

export function classifyMove(params: ClassifyParams): {
  classification: MoveClassification;
  winPctLoss: number;
  secondBestGapPct: number;
} {
  const {
    stateBefore,
    stateAfter,
    playedMove,
    bestMove,
    bestEvalCp,
    playedEvalCp,
    bestWinPctX,
    playedWinPctX,
    secondBestWinPctX,
    prevWinPctLoss,
  } = params;

  const mover = stateBefore.turn;
  const bestForMover = mover === 1 ? bestWinPctX : 100 - bestWinPctX;
  const playedForMover = mover === 1 ? playedWinPctX : 100 - playedWinPctX;
  const winPctLoss = Math.max(0, bestForMover - playedForMover);

  const secondForMover =
    secondBestWinPctX !== null
      ? mover === 1
        ? secondBestWinPctX
        : 100 - secondBestWinPctX
      : null;
  const secondBestGapPct =
    secondForMover !== null ? Math.max(0, bestForMover - secondForMover) : 0;

  // Book move (plies 0..3) if it doesn't lose heavily
  if (isBookMove(stateBefore, playedMove) && winPctLoss <= 4.5) {
    return { classification: 'book', winPctLoss, secondBestGapPct };
  }

  // Immediate game-winning move is at least Best (or Great/Brilliant if unique)
  const wonMacro =
    (mover === 1 && stateAfter.status === 'X_won') ||
    (mover === -1 && stateAfter.status === 'O_won');

  const isTopMove = sameMove(playedMove, bestMove) || winPctLoss <= 0.5;

  // Check tactical sacrifice for Brilliant (!!):
  // Top/near-top move, significantly better than 2nd choice (>= 14% win gap),
  // AND gives opponent a Free Move OR allows opponent to capture a local board on the next turn
  const gaveFreeMove = stateAfter.status === 'playing' && stateAfter.activeBoard === -1;
  const moverMacroBefore = mover === 1 ? stateBefore.macroX : stateBefore.macroO;
  const moverMacroAfter = mover === 1 ? stateAfter.macroX : stateAfter.macroO;
  const didWinLocal = POPCOUNT_TABLE[moverMacroAfter] > POPCOUNT_TABLE[moverMacroBefore];

  if (
    !wonMacro &&
    winPctLoss <= 1.8 &&
    secondBestGapPct >= 14 &&
    (gaveFreeMove || (!didWinLocal && stateBefore.moveCount >= 6)) &&
    playedForMover >= 52
  ) {
    return { classification: 'brilliant', winPctLoss, secondBestGapPct };
  }

  if (winPctLoss <= 1.5 && secondBestGapPct >= 14 && stateBefore.moveCount >= 4) {
    return { classification: 'great', winPctLoss, secondBestGapPct };
  }

  if (wonMacro || isTopMove) {
    return { classification: 'best', winPctLoss, secondBestGapPct };
  }

  // Miss: opponent just made a major error (prevWinPctLoss >= 18) and mover failed to punish
  if (prevWinPctLoss >= 18 && winPctLoss >= 12) {
    return { classification: 'miss', winPctLoss, secondBestGapPct };
  }

  // Forced mate check: throwing away forced mate or walking into forced mate
  const bestMateForMover =
    (mover === 1 && bestEvalCp >= MATE_THRESHOLD) ||
    (mover === -1 && bestEvalCp <= -MATE_THRESHOLD);
  const playedAllowsOppMate =
    (mover === 1 && playedEvalCp <= -MATE_THRESHOLD) ||
    (mover === -1 && playedEvalCp >= MATE_THRESHOLD);

  if (playedAllowsOppMate && !bestMateForMover) {
    return { classification: 'blunder', winPctLoss: Math.max(winPctLoss, 30), secondBestGapPct };
  }

  if (winPctLoss <= 3.0) return { classification: 'excellent', winPctLoss, secondBestGapPct };
  if (winPctLoss <= 6.0) return { classification: 'good', winPctLoss, secondBestGapPct };
  if (winPctLoss <= 12.0) return { classification: 'inaccuracy', winPctLoss, secondBestGapPct };
  if (winPctLoss <= 22.0) return { classification: 'mistake', winPctLoss, secondBestGapPct };
  return { classification: 'blunder', winPctLoss, secondBestGapPct };
}

/**
 * CAPS-like accuracy curve: maps per-move Win% losses to [0..100].
 */
export function computeAccuracy(winLosses: number[]): number {
  if (winLosses.length === 0) return 100;
  let totalWeight = 0;
  let weightedAcc = 0;

  for (const dW of winLosses) {
    const moveAcc = Math.max(
      0,
      Math.min(100, 103.1668 * Math.exp(-0.04354 * Math.max(0, dW)) - 3.1669)
    );
    const weight = dW > 12 ? 1.35 : 1.0;
    weightedAcc += moveAcc * weight;
    totalWeight += weight;
  }

  return Math.round((weightedAcc / totalWeight) * 10) / 10;
}

export function estimatePerformanceElo(accuracy: number, opponentElo = 1200): number {
  // Maps ~50% accuracy -> ~650, ~75% -> ~1250, ~90% -> ~1850, ~98% -> ~2400
  const base = 400 + Math.pow(Math.max(0, accuracy) / 100, 1.45) * 2050;
  const blended = base * 0.75 + opponentElo * 0.25;
  return Math.max(250, Math.min(2650, Math.round(blended / 10) * 10));
}

export interface AnalyzeGameOptions {
  depth?: number;
  timePerMoveMs?: number;
  eloX?: number;
  eloO?: number;
  initialFen?: string;
}

/**
 * Performs a full Chess.com-style Game Review across a sequence of moves.
 */
export function analyzeGame(
  moves: Move[],
  options: AnalyzeGameOptions = {},
  onProgress?: (currentPly: number, totalPlies: number) => void
): GameReviewResult {
  const depth = options.depth ?? 5;
  const timePerMoveMs = options.timePerMoveMs ?? 110;
  let state = createInitialState();

  const analyses: MoveAnalysis[] = [];
  const summaryX = emptySummary();
  const summaryO = emptySummary();
  const lossesX: number[] = [];
  const lossesO: number[] = [];

  let prevWinPctLoss = 0;
  let prevEvalCp = evaluateState(state);
  let prevWinPctX = scoreToWinPctX(prevEvalCp);
  let prevMate: number | null = null;

  for (let i = 0; i < moves.length; i++) {
    const move = moves[i];
    const ply = i + 1;
    const player = state.turn === 1 ? 'X' : 'O';
    const fenBefore = stateToFen(state);

    // Multi-PV(2) before move to find best move & gap to 2nd best
    const preSearch = searchBestMove(state, {
      maxDepth: depth,
      maxTimeMs: timePerMoveMs,
      multiPV: 2,
    });

    const bestLine = preSearch.lines[0];
    const secondLine = preSearch.lines[1] ?? null;
    const bestMove = bestLine?.move ?? null;
    const bestEvalCp = bestLine ? bestLine.scoreCp : prevEvalCp;
    const bestWinPctX = bestLine ? bestLine.winPctX : prevWinPctX;
    const bestMate = bestLine ? bestLine.mateIn : null;

    const stateAfter = applyMove(state, move);
    const fenAfter = stateToFen(stateAfter);

    let playedEvalCp = bestEvalCp;
    let playedWinPctX = bestWinPctX;
    let playedMate = bestMate;
    let pvPlayed = bestLine?.pv.slice(1) ?? [];

    if (!sameMove(move, bestMove)) {
      const evalRes = evaluatePlayedMove(state, move, depth, Math.max(60, Math.floor(timePerMoveMs * 0.75)));
      playedEvalCp = evalRes.scoreCp;
      playedWinPctX = evalRes.winPctX;
      playedMate = evalRes.mateIn;
      pvPlayed = evalRes.pv;
    }

    const { classification, winPctLoss, secondBestGapPct } = classifyMove({
      stateBefore: state,
      stateAfter,
      playedMove: move,
      bestMove,
      bestEvalCp,
      playedEvalCp,
      bestWinPctX,
      playedWinPctX,
      secondBestWinPctX: secondLine ? secondLine.winPctX : null,
      prevWinPctLoss,
    });

    if (player === 'X') {
      summaryX[classification]++;
      lossesX.push(winPctLoss);
    } else {
      summaryO[classification]++;
      lossesO.push(winPctLoss);
    }

    const coach = generateCoachInsight({
      stateBefore: state,
      stateAfter,
      playedMove: move,
      bestMove,
      classification,
      winPctLoss,
      prevWinPctLoss,
      secondBestGapPct,
      evalBeforeCp: bestEvalCp,
      evalAfterCp: playedEvalCp,
      mateAfter: playedMate,
      bestMate,
      pvPlayed,
      pvBest: bestLine?.pv ?? [],
    });

    const isKeyMoment =
      classification === 'brilliant' ||
      classification === 'great' ||
      classification === 'mistake' ||
      classification === 'miss' ||
      classification === 'blunder';

    analyses.push({
      ply,
      player,
      move,
      notation: formatMove(move),
      fenBefore,
      fenAfter,
      classification,
      evalBeforeCp: bestEvalCp,
      evalAfterCp: playedEvalCp,
      bestEvalCp,
      mateBefore: bestMate,
      mateAfter: playedMate,
      bestMate,
      winPctXBefore: bestWinPctX,
      winPctXAfter: playedWinPctX,
      bestWinPctX,
      winPctLoss: Math.round(winPctLoss * 10) / 10,
      bestMove,
      bestMoveNotation: bestMove ? formatMove(bestMove) : null,
      secondBestGapPct: Math.round(secondBestGapPct * 10) / 10,
      pv: pvPlayed,
      topLines: preSearch.lines,
      coach,
      isKeyMoment,
    });

    prevWinPctLoss = winPctLoss;
    prevEvalCp = playedEvalCp;
    prevWinPctX = playedWinPctX;
    prevMate = playedMate;
    state = stateAfter;

    if (onProgress) onProgress(ply, moves.length);
  }

  void getClosedMacroMask;
  void prevMate;

  const accuracyX = computeAccuracy(lossesX);
  const accuracyO = computeAccuracy(lossesO);

  return {
    accuracyX,
    accuracyO,
    estimatedEloX: estimatePerformanceElo(accuracyX, options.eloO ?? 1200),
    estimatedEloO: estimatePerformanceElo(accuracyO, options.eloX ?? 1200),
    summaryX,
    summaryO,
    moves: analyses,
    keyMoments: analyses.filter((m) => m.isKeyMoment).map((m) => m.ply),
    analyzedAt: Date.now(),
  };
}
