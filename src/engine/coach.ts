import { isBookMove } from './book';
import { formatBoard, formatMove } from './notation';
import { POPCOUNT_TABLE, WIN_MASKS, applyMove, getClosedMacroMask } from './rules';
import {
  CoachInsight,
  CoachMotif,
  GameState,
  Move,
  MoveClassification,
} from './types';

export interface CoachAnalysisInput {
  stateBefore: GameState;
  stateAfter: GameState;
  playedMove: Move;
  bestMove: Move | null;
  classification: MoveClassification;
  winPctLoss: number;
  prevWinPctLoss: number;
  secondBestGapPct: number;
  evalBeforeCp: number;
  evalAfterCp: number;
  mateAfter: number | null;
  bestMate: number | null;
  pvPlayed: Move[];
  pvBest: Move[];
}

function hasImmediateLocalWin(state: GameState, board: number, player: 1 | -1): boolean {
  if (board < 0 || board > 8) return false;
  if (getClosedMacroMask(state) & (1 << board)) return false;
  const myLocal = player === 1 ? state.localX[board] : state.localO[board];
  const oppLocal = player === 1 ? state.localO[board] : state.localX[board];
  for (let i = 0; i < 8; i++) {
    const mask = WIN_MASKS[i];
    if ((oppLocal & mask) === 0 && POPCOUNT_TABLE[myLocal & mask] === 2) {
      return true;
    }
  }
  return false;
}

function countLiveTwoInRowMacro(state: GameState, player: 1 | -1): number {
  const myMacro = player === 1 ? state.macroX : state.macroO;
  const oppMacro = player === 1 ? state.macroO : state.macroX;
  let count = 0;
  for (let i = 0; i < 8; i++) {
    const mask = WIN_MASKS[i];
    if (((oppMacro | state.macroDraw) & mask) === 0 && POPCOUNT_TABLE[myMacro & mask] === 2) {
      count++;
    }
  }
  return count;
}

function countLocalThreats(state: GameState, board: number, player: 1 | -1): number {
  if (getClosedMacroMask(state) & (1 << board)) return 0;
  const myLocal = player === 1 ? state.localX[board] : state.localO[board];
  const oppLocal = player === 1 ? state.localO[board] : state.localX[board];
  let count = 0;
  for (let i = 0; i < 8; i++) {
    const mask = WIN_MASKS[i];
    if ((oppLocal & mask) === 0 && POPCOUNT_TABLE[myLocal & mask] === 2) {
      count++;
    }
  }
  return count;
}

function sameMove(a: Move | null, b: Move | null): boolean {
  return Boolean(a && b && a.board === b.board && a.cell === b.cell);
}

/**
 * Deterministic 14-motif Ultimate TTT Coach analyzer generating Chess.com-style commentary.
 */
export function generateCoachInsight(input: CoachAnalysisInput): CoachInsight {
  const {
    stateBefore,
    stateAfter,
    playedMove,
    bestMove,
    classification,
    winPctLoss,
    prevWinPctLoss,
    secondBestGapPct,
    mateAfter,
    bestMate,
    pvPlayed,
    pvBest,
  } = input;

  const mover = stateBefore.turn;
  const opponent: 1 | -1 = mover === 1 ? -1 : 1;
  const playedStr = formatMove(playedMove);
  const bestStr = bestMove ? formatMove(bestMove) : null;
  const motifs: CoachMotif[] = [];

  const moverMacroBefore = mover === 1 ? stateBefore.macroX : stateBefore.macroO;
  const moverMacroAfter = mover === 1 ? stateAfter.macroX : stateAfter.macroO;
  const wonMacroGame =
    (mover === 1 && stateAfter.status === 'X_won') ||
    (mover === -1 && stateAfter.status === 'O_won');
  const wonLocalBoard = POPCOUNT_TABLE[moverMacroAfter] > POPCOUNT_TABLE[moverMacroBefore];

  let missedMacroWin = false;
  if (!wonMacroGame && bestMove) {
    const bestAfter = applyMove(stateBefore, bestMove);
    if (
      (mover === 1 && bestAfter.status === 'X_won') ||
      (mover === -1 && bestAfter.status === 'O_won')
    ) {
      missedMacroWin = true;
    }
  }

  const gaveFreeMove = stateAfter.status === 'playing' && stateAfter.activeBoard === -1;
  const oppHasMate =
    mateAfter !== null && ((mover === 1 && mateAfter < 0) || (mover === -1 && mateAfter > 0));
  const moverHasMate =
    mateAfter !== null && ((mover === 1 && mateAfter > 0) || (mover === -1 && mateAfter < 0));
  const missedForcedMate =
    !moverHasMate &&
    bestMate !== null &&
    ((mover === 1 && bestMate > 0) || (mover === -1 && bestMate < 0));

  const dangerousRouting =
    stateAfter.status === 'playing' &&
    stateAfter.activeBoard !== -1 &&
    hasImmediateLocalWin(stateAfter, stateAfter.activeBoard, opponent);

  const macroForksBefore = countLiveTwoInRowMacro(stateBefore, mover);
  const macroForksAfter = countLiveTwoInRowMacro(stateAfter, mover);
  const createdMacroFork = macroForksAfter >= 2 && macroForksAfter > macroForksBefore;

  const localThreatsBefore = countLocalThreats(stateBefore, playedMove.board, mover);
  const localThreatsAfter = countLocalThreats(stateAfter, playedMove.board, mover);
  const createdLocalFork = localThreatsAfter >= 2 && localThreatsAfter > localThreatsBefore;

  const targetBoardStr = formatBoard(playedMove.cell);
  const playedBoardStr = formatBoard(playedMove.board);

  // Collect tactical motifs
  if (wonMacroGame) motifs.push('MACRO_WIN_FOUND');
  if (missedMacroWin) motifs.push('MACRO_WIN_MISSED');
  if (moverHasMate && !wonMacroGame) motifs.push('FORCED_MATE_SEQUENCE');
  if (isBookMove(stateBefore, playedMove) && classification === 'book') motifs.push('OPENING_THEORY');
  if (wonLocalBoard) motifs.push('LOCAL_BOARD_CAPTURE');
  if (createdMacroFork) motifs.push('MACRO_FORK_CREATED');
  if (createdLocalFork) motifs.push('LOCAL_FORK_CREATED');

  if (gaveFreeMove) {
    if (classification === 'brilliant' || (winPctLoss <= 2.5 && secondBestGapPct >= 10)) {
      motifs.push('SMART_FREE_MOVE_SACRIFICE');
    } else if (winPctLoss >= 6) {
      motifs.push('FREE_MOVE_GIFT');
    }
  } else if (dangerousRouting && winPctLoss >= 7) {
    motifs.push('DANGEROUS_ROUTING');
  } else if (
    stateAfter.status === 'playing' &&
    stateAfter.activeBoard !== -1 &&
    !dangerousRouting &&
    winPctLoss <= 3
  ) {
    motifs.push('SAFE_ROUTING');
  }

  if (classification === 'miss' || (prevWinPctLoss >= 18 && winPctLoss >= 12)) {
    motifs.push('MISSED_PUNISHMENT');
  }
  if (classification === 'great' && secondBestGapPct >= 15) {
    motifs.push('ONLY_DEFENSE');
  }
  if (playedMove.board === 4 || playedMove.cell === 4) {
    motifs.push('CENTER_DOMINANCE');
  }

  // Choose follow-up line to animate
  const isError =
    classification === 'inaccuracy' ||
    classification === 'mistake' ||
    classification === 'miss' ||
    classification === 'blunder';

  const followUpPv = isError
    ? pvPlayed.length > 0
      ? pvPlayed.slice(0, 4)
      : bestMove
        ? [bestMove, ...pvBest.slice(0, 3)]
        : []
    : pvPlayed.length > 0
      ? pvPlayed.slice(0, 4)
      : [];

  // Build crisp Chess.com-style commentary
  let headline = `${playedStr} is a ${classification}`;
  let message = '';

  if (wonMacroGame) {
    headline = `${playedStr} wins the match!`;
    message = `You completed 3 boards in a row by taking ${playedBoardStr}. Game over!`;
  } else if (classification === 'book') {
    headline = `${playedStr} is a book move`;
    message =
      playedMove.board === 4 && playedMove.cell === 4
        ? `Claiming the center of the center board (${playedStr}) gives maximum control over all 4 macro lines.`
        : `Standard opening theory—building central and corner presence while keeping routing balanced.`;
  } else if (classification === 'brilliant') {
    headline = `${playedStr} is Brilliant!!`;
    message = gaveFreeMove
      ? `A bold tactical sacrifice! Even though ${playedStr} grants a free move, your macro threat creates an unstoppable winning position.`
      : `An extraordinary find! ${playedStr} is the unique winning idea that breaks the position wide open.`;
  } else if (classification === 'great') {
    headline = `${playedStr} is a Great move!`;
    message = wonLocalBoard
      ? `Crucial capture on ${playedBoardStr}! This was the only move that preserves your advantage.`
      : `Only move! Any alternative than ${playedStr} would have surrendered a huge swing to your opponent.`;
  } else if (missedMacroWin && bestStr) {
    headline = `${playedStr} misses an immediate win!`;
    message = `You could have won the entire match right now with ${bestStr} to complete three macro boards in a row.`;
  } else if (missedForcedMate && bestStr) {
    headline = `${playedStr} misses a forced win`;
    message = `${bestStr} started a forced winning sequence. After ${playedStr}, your opponent escapes the immediate trap.`;
  } else if (classification === 'miss' && bestStr) {
    headline = `${playedStr} is a Miss`;
    message = `Your opponent slipped on the previous turn, but ${playedStr} lets them off the hook. ${bestStr} would have seized a decisive advantage.`;
  } else if (isError) {
    const label =
      classification === 'blunder'
        ? 'a Blunder'
        : classification === 'mistake'
          ? 'a Mistake'
          : 'an Inaccuracy';
    headline = `${playedStr} is ${label}`;

    if (oppHasMate) {
      message = gaveFreeMove
        ? `Sending your opponent to finished board ${targetBoardStr} hands them a Free Move and allows a forced win!${bestStr ? ` ${bestStr} kept you alive.` : ''}`
        : `This loses control and allows your opponent a forced winning sequence.${bestStr ? ` Playing ${bestStr} was critical here.` : ''}`;
    } else if (gaveFreeMove) {
      message = `Playing ${playedStr} routes your opponent to completed board ${targetBoardStr}, gifting a Free Move anywhere!${bestStr ? ` ${bestStr} keeps them contained.` : ''}`;
    } else if (dangerousRouting) {
      message = `${playedStr} sends your opponent straight into ${targetBoardStr}, where they can immediately capture a local board!${bestStr ? ` ${bestStr} was much safer.` : ''}`;
    } else {
      message = `This weakens your macro-line coordination.${bestStr && !sameMove(playedMove, bestMove) ? ` ${bestStr} kept stronger control over key boards.` : ''}`;
    }
  } else if (moverHasMate) {
    headline = `${playedStr} finds a forced win!`;
    message = `Clean calculation—${playedStr} locks in a forced victory within ${Math.abs(mateAfter!)} moves.`;
  } else if (createdMacroFork) {
    headline = `${playedStr} creates a macro fork!`;
    message = `Capturing ${playedBoardStr} sets up two simultaneous macro 3-in-a-row threats that are nearly impossible to stop together.`;
  } else if (wonLocalBoard) {
    headline = `${playedStr} wins board ${playedBoardStr}`;
    message = `Capturing ${playedBoardStr} strengthens your macro presence while routing your opponent to ${targetBoardStr}.`;
  } else if (createdLocalFork) {
    headline = `${playedStr} sets up a double threat`;
    message = `Inside ${playedBoardStr}, ${playedStr} creates two ways to complete 3-in-a-row on your next visit.`;
  } else if (motifs.includes('SAFE_ROUTING')) {
    headline = `${playedStr} is ${classification === 'best' ? 'Best' : 'solid'}`;
    message = `Accurate routing—sending your opponent to ${targetBoardStr} gives them no immediate local capture while advancing your plan.`;
  } else {
    headline = `${playedStr} is ${classification === 'best' ? 'the Best move' : classification}`;
    message =
      classification === 'best'
        ? `Optimal play. ${playedStr} maintains maximum pressure across the board.`
        : `A reasonable continuation, keeping the position balanced${bestStr && !sameMove(playedMove, bestMove) ? ` (though ${bestStr} was slightly sharper)` : ''}.`;
  }

  return {
    headline,
    message,
    motifs: motifs.slice(0, 4),
    followUpPv,
    bestMoveText: bestStr,
    playedMoveText: playedStr,
  };
}
