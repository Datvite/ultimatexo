import {
  MATE_SCORE,
  MATE_THRESHOLD,
  evaluateState,
  extractMateIn,
  scoreToWinPctX,
} from './eval';
import { formatMove } from './notation';
import {
  FULL_BOARD_MASK,
  WIN_TABLE,
  cloneState,
  getClosedMacroMask,
  getLegalMoves,
  makeMove,
  unmakeMove,
} from './rules';
import { EvalResult, GameState, Move, MultiPVLine } from './types';

const TT_SIZE = 1 << 16; // 65536 entries
const TT_MASK = TT_SIZE - 1;
const FLAG_EXACT = 1;
const FLAG_LOWER = 2;
const FLAG_UPPER = 3;

const CELL_ORDER_SCORE = [3, 1, 3, 1, 5, 1, 3, 1, 3] as const;

export interface SearchOptions {
  maxDepth?: number;
  maxTimeMs?: number;
  multiPV?: number;
  excludeMoves?: Move[];
}

interface SearchContext {
  nodes: number;
  deadline: number;
  aborted: boolean;
  killers: Int16Array; // MAX_PLY * 2
  history: Int32Array; // 2 * 81
  ttKeyLo: Uint32Array;
  ttKeyHi: Uint32Array;
  ttScore: Int32Array;
  ttDepth: Int8Array;
  ttFlag: Uint8Array;
  ttMove: Int16Array;
}

const MAX_PLY = 96;

// Reusable context per worker/thread so TT persists cleanly across searches or resets cleanly
let sharedCtx: SearchContext | null = null;

function getSearchContext(): SearchContext {
  if (!sharedCtx) {
    sharedCtx = {
      nodes: 0,
      deadline: 0,
      aborted: false,
      killers: new Int16Array(MAX_PLY * 2).fill(-1),
      history: new Int32Array(2 * 81),
      ttKeyLo: new Uint32Array(TT_SIZE),
      ttKeyHi: new Uint32Array(TT_SIZE),
      ttScore: new Int32Array(TT_SIZE),
      ttDepth: new Int8Array(TT_SIZE),
      ttFlag: new Uint8Array(TT_SIZE),
      ttMove: new Int16Array(TT_SIZE).fill(-1),
    };
  }
  return sharedCtx;
}

function encodeMove(m: Move): number {
  return m.board * 9 + m.cell;
}

function decodeMove(code: number): Move {
  return { board: Math.floor(code / 9), cell: code % 9 };
}

function movesEqual(a: Move, b: Move): boolean {
  return a.board === b.board && a.cell === b.cell;
}

function scoreMoves(
  state: GameState,
  moves: Move[],
  ttMoveCode: number,
  ply: number,
  ctx: SearchContext
): Move[] {
  const myTurn = state.turn;
  const myLocal = myTurn === 1 ? state.localX : state.localO;
  const oppLocal = myTurn === 1 ? state.localO : state.localX;
  const myMacro = myTurn === 1 ? state.macroX : state.macroO;
  const closed = getClosedMacroMask(state);
  const killer1 = ctx.killers[ply * 2];
  const killer2 = ctx.killers[ply * 2 + 1];
  const turnOffset = myTurn === 1 ? 0 : 81;

  const scored = new Array<{ move: Move; prio: number }>(moves.length);
  for (let i = 0; i < moves.length; i++) {
    const m = moves[i];
    const code = encodeMove(m);
    let prio = CELL_ORDER_SCORE[m.cell] * 10;

    if (code === ttMoveCode) {
      prio += 1_000_000;
    } else {
      const bit = 1 << m.cell;
      const nextLocal = myLocal[m.board] | bit;
      const winsLocal = WIN_TABLE[nextLocal] !== 0;

      if (winsLocal) {
        if (WIN_TABLE[myMacro | (1 << m.board)] !== 0) {
          prio += 900_000; // Immediate macro win
        } else {
          prio += 40_000; // Local board capture
        }
      } else if (WIN_TABLE[oppLocal[m.board] | bit] !== 0) {
        prio += 15_000; // Blocks opponent local win
      }

      // Penalty if sending opponent to an already decided/full board (gives free move!)
      const nextClosed =
        closed | (winsLocal || (nextLocal | oppLocal[m.board]) === FULL_BOARD_MASK ? 1 << m.board : 0);
      if (nextClosed & (1 << m.cell)) {
        prio -= 8_000;
      }

      if (code === killer1) prio += 12_000;
      else if (code === killer2) prio += 10_000;

      prio += Math.min(5_000, ctx.history[turnOffset + code]);
    }

    scored[i] = { move: m, prio };
  }

  scored.sort((a, b) => b.prio - a.prio);
  return scored.map((s) => s.move);
}

function adjustScoreToTT(score: number, ply: number): number {
  if (score >= MATE_THRESHOLD) return score + ply;
  if (score <= -MATE_THRESHOLD) return score - ply;
  return score;
}

function adjustScoreFromTT(score: number, ply: number): number {
  if (score >= MATE_THRESHOLD) return score - ply;
  if (score <= -MATE_THRESHOLD) return score + ply;
  return score;
}

function negamax(
  state: GameState,
  depth: number,
  alpha: number,
  beta: number,
  ply: number,
  ctx: SearchContext
): number {
  ctx.nodes++;
  if ((ctx.nodes & 1023) === 0 && Date.now() >= ctx.deadline) {
    ctx.aborted = true;
    return 0;
  }

  if (state.status !== 'playing') {
    if (state.status === 'draw') return 0;
    const xWon = state.status === 'X_won';
    const sideWon = (xWon && state.turn === 1) || (!xWon && state.turn === -1);
    return sideWon ? MATE_SCORE - ply : -(MATE_SCORE - ply);
  }

  if (depth <= 0 || ply >= MAX_PLY - 1) {
    return evaluateState(state) * state.turn;
  }

  const origAlpha = alpha;
  const idx = state.hashLo & TT_MASK;
  let ttMoveCode = -1;

  if (ctx.ttKeyLo[idx] === state.hashLo && ctx.ttKeyHi[idx] === state.hashHi) {
    ttMoveCode = ctx.ttMove[idx];
    if (ctx.ttDepth[idx] >= depth) {
      const ttVal = adjustScoreFromTT(ctx.ttScore[idx], ply);
      const flag = ctx.ttFlag[idx];
      if (flag === FLAG_EXACT) return ttVal;
      if (flag === FLAG_LOWER && ttVal > alpha) alpha = ttVal;
      else if (flag === FLAG_UPPER && ttVal < beta) beta = ttVal;
      if (alpha >= beta) return ttVal;
    }
  }

  const legal = getLegalMoves(state);
  if (legal.length === 0) return 0;

  const ordered = scoreMoves(state, legal, ttMoveCode, ply, ctx);
  let bestScore = -MATE_SCORE - 10;
  let bestMoveCode = encodeMove(ordered[0]);

  for (let i = 0; i < ordered.length; i++) {
    const m = ordered[i];
    const undo = makeMove(state, m);

    let score: number;
    if (i === 0) {
      score = -negamax(state, depth - 1, -beta, -alpha, ply + 1, ctx);
    } else {
      // Principal Variation Search (null window first)
      score = -negamax(state, depth - 1, -alpha - 1, -alpha, ply + 1, ctx);
      if (!ctx.aborted && score > alpha && score < beta) {
        score = -negamax(state, depth - 1, -beta, -alpha, ply + 1, ctx);
      }
    }

    unmakeMove(state, undo);
    if (ctx.aborted) return 0;

    if (score > bestScore) {
      bestScore = score;
      bestMoveCode = encodeMove(m);
    }
    if (score > alpha) {
      alpha = score;
      if (alpha >= beta) {
        // Killer & history update
        if (ctx.killers[ply * 2] !== bestMoveCode) {
          ctx.killers[ply * 2 + 1] = ctx.killers[ply * 2];
          ctx.killers[ply * 2] = bestMoveCode;
        }
        const turnOffset = state.turn === 1 ? 0 : 81;
        ctx.history[turnOffset + bestMoveCode] += depth * depth;
        break;
      }
    }
  }

  // Store in Transposition Table
  let flag = FLAG_EXACT;
  if (bestScore <= origAlpha) flag = FLAG_UPPER;
  else if (bestScore >= beta) flag = FLAG_LOWER;

  ctx.ttKeyLo[idx] = state.hashLo;
  ctx.ttKeyHi[idx] = state.hashHi;
  ctx.ttScore[idx] = adjustScoreToTT(bestScore, ply);
  ctx.ttDepth[idx] = depth;
  ctx.ttFlag[idx] = flag;
  ctx.ttMove[idx] = bestMoveCode;

  return bestScore;
}

function extractPV(state: GameState, firstMove: Move, maxLen: number, ctx: SearchContext): Move[] {
  const pv: Move[] = [firstMove];
  const sim = cloneState(state);
  makeMove(sim, firstMove);
  const seenHashes = new Set<string>();
  seenHashes.add(`${sim.hashLo}:${sim.hashHi}`);

  for (let i = 1; i < maxLen && sim.status === 'playing'; i++) {
    const idx = sim.hashLo & TT_MASK;
    if (ctx.ttKeyLo[idx] !== sim.hashLo || ctx.ttKeyHi[idx] !== sim.hashHi) break;
    const code = ctx.ttMove[idx];
    if (code < 0) break;
    const nextMove = decodeMove(code);
    const legal = getLegalMoves(sim);
    if (!legal.some((m) => movesEqual(m, nextMove))) break;
    pv.push(nextMove);
    makeMove(sim, nextMove);
    const key = `${sim.hashLo}:${sim.hashHi}`;
    if (seenHashes.has(key)) break;
    seenHashes.add(key);
  }
  return pv;
}

function searchRootSingle(
  rootState: GameState,
  legal: Move[],
  maxDepth: number,
  deadline: number,
  ctx: SearchContext
): { bestMove: Move; sideScore: number; depthReached: number; pv: Move[] } {
  let bestMove = legal[0];
  let bestSideScore = evaluateState(rootState) * rootState.turn;
  let depthReached = 0;

  // Age history slightly
  for (let i = 0; i < ctx.history.length; i++) {
    ctx.history[i] >>= 1;
  }

  const idx = rootState.hashLo & TT_MASK;
  let ttBestCode =
    ctx.ttKeyLo[idx] === rootState.hashLo && ctx.ttKeyHi[idx] === rootState.hashHi
      ? ctx.ttMove[idx]
      : -1;

  for (let depth = 1; depth <= maxDepth; depth++) {
    const ordered = scoreMoves(rootState, legal, ttBestCode, 0, ctx);
    let alpha = -MATE_SCORE - 10;
    const beta = MATE_SCORE + 10;
    let iterBestMove = ordered[0];
    let iterBestScore = -MATE_SCORE - 10;

    for (let i = 0; i < ordered.length; i++) {
      const m = ordered[i];
      const undo = makeMove(rootState, m);
      let score: number;
      if (i === 0) {
        score = -negamax(rootState, depth - 1, -beta, -alpha, 1, ctx);
      } else {
        score = -negamax(rootState, depth - 1, -alpha - 1, -alpha, 1, ctx);
        if (!ctx.aborted && score > alpha && score < beta) {
          score = -negamax(rootState, depth - 1, -beta, -alpha, 1, ctx);
        }
      }
      unmakeMove(rootState, undo);

      if (ctx.aborted) break;

      if (score > iterBestScore) {
        iterBestScore = score;
        iterBestMove = m;
      }
      if (score > alpha) {
        alpha = score;
      }
    }

    if (ctx.aborted) break;

    bestMove = iterBestMove;
    bestSideScore = iterBestScore;
    depthReached = depth;
    ttBestCode = encodeMove(bestMove);

    // Store root in TT for PV extraction
    ctx.ttKeyLo[idx] = rootState.hashLo;
    ctx.ttKeyHi[idx] = rootState.hashHi;
    ctx.ttScore[idx] = bestSideScore;
    ctx.ttDepth[idx] = depth;
    ctx.ttFlag[idx] = FLAG_EXACT;
    ctx.ttMove[idx] = ttBestCode;

    // Early exit if forced mate found at shallowest depth
    if (Math.abs(bestSideScore) >= MATE_THRESHOLD) break;
    if (Date.now() >= deadline) break;
  }

  const pv = extractPV(rootState, bestMove, Math.max(4, depthReached + 1), ctx);
  return { bestMove, sideScore: bestSideScore, depthReached, pv };
}

/**
 * Main engine entry point. All returned scores are normalized to X's perspective
 * (+ = X advantage, - = O advantage).
 */
export function searchBestMove(state: GameState, options: SearchOptions = {}): EvalResult {
  const maxDepth = options.maxDepth ?? 6;
  const maxTimeMs = options.maxTimeMs ?? 250;
  const multiPV = Math.max(1, options.multiPV ?? 1);
  const exclude = options.excludeMoves ?? [];

  if (state.status !== 'playing') {
    const terminalScore = evaluateState(state);
    return {
      scoreCp: terminalScore,
      mateIn: extractMateIn(terminalScore),
      winPctX: scoreToWinPctX(terminalScore),
      bestMove: null,
      pv: [],
      depth: 0,
      nodes: 1,
      lines: [],
    };
  }

  let legal = getLegalMoves(state);
  if (exclude.length > 0) {
    legal = legal.filter((m) => !exclude.some((ex) => movesEqual(m, ex)));
  }

  if (legal.length === 0) {
    const staticScore = evaluateState(state);
    return {
      scoreCp: staticScore,
      mateIn: extractMateIn(staticScore),
      winPctX: scoreToWinPctX(staticScore),
      bestMove: null,
      pv: [],
      depth: 0,
      nodes: 1,
      lines: [],
    };
  }

  const ctx = getSearchContext();
  ctx.nodes = 0;
  ctx.aborted = false;
  ctx.killers.fill(-1);
  const startTime = Date.now();
  ctx.deadline = startTime + maxTimeMs;

  const workingState = cloneState(state);
  const pvCount = Math.min(multiPV, legal.length);
  const lines: MultiPVLine[] = [];
  let remainingMoves = legal.slice();

  for (let pvIdx = 0; pvIdx < pvCount; pvIdx++) {
    // Share time budget gracefully across PV lines
    const remainingBudget = Math.max(15, Math.floor((startTime + maxTimeMs - Date.now()) / (pvCount - pvIdx)));
    ctx.aborted = false;
    ctx.deadline = Date.now() + (pvIdx === 0 ? Math.max(remainingBudget, Math.floor(maxTimeMs * 0.6)) : remainingBudget);

    const res = searchRootSingle(workingState, remainingMoves, maxDepth, ctx.deadline, ctx);
    const scoreCp = res.sideScore * workingState.turn; // Convert to X perspective
    const mateIn = extractMateIn(scoreCp);

    lines.push({
      move: res.bestMove,
      notation: formatMove(res.bestMove),
      scoreCp,
      mateIn,
      winPctX: scoreToWinPctX(scoreCp),
      pv: res.pv,
      depth: Math.max(1, res.depthReached),
    });

    remainingMoves = remainingMoves.filter((m) => !movesEqual(m, res.bestMove));
    if (remainingMoves.length === 0) break;
  }

  // Sort lines best-for-side-to-move first in case an outer search found an even better line
  lines.sort((a, b) => (b.scoreCp - a.scoreCp) * state.turn);

  const primary = lines[0];
  return {
    scoreCp: primary.scoreCp,
    mateIn: primary.mateIn,
    winPctX: primary.winPctX,
    bestMove: primary.move,
    pv: primary.pv,
    depth: primary.depth,
    nodes: ctx.nodes,
    lines,
  };
}

/**
 * Evaluates a specific move in a given state by applying it and searching from opponent's POV.
 */
export function evaluatePlayedMove(
  stateBefore: GameState,
  move: Move,
  maxDepth = 5,
  maxTimeMs = 120
): { scoreCp: number; mateIn: number | null; winPctX: number; pv: Move[] } {
  const after = cloneState(stateBefore);
  makeMove(after, move);

  if (after.status !== 'playing') {
    const terminalScore = evaluateState(after);
    return {
      scoreCp: terminalScore,
      mateIn: extractMateIn(terminalScore),
      winPctX: scoreToWinPctX(terminalScore),
      pv: [],
    };
  }

  const res = searchBestMove(after, { maxDepth: Math.max(1, maxDepth - 1), maxTimeMs, multiPV: 1 });
  // Preserve mate distance (+1 ply for the move just played)
  let scoreCp = res.scoreCp;
  if (scoreCp >= MATE_THRESHOLD) {
    scoreCp = Math.max(MATE_THRESHOLD, scoreCp - 1);
  } else if (scoreCp <= -MATE_THRESHOLD) {
    scoreCp = Math.min(-MATE_THRESHOLD, scoreCp + 1);
  }
  return {
    scoreCp,
    mateIn: extractMateIn(scoreCp),
    winPctX: scoreToWinPctX(scoreCp),
    pv: res.pv,
  };
}
