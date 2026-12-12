'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  Compass,
  Eye,
  Lightbulb,
  Puzzle,
  XCircle,
} from 'lucide-react';
import { CoachAvatar } from '@/components/BotAvatar';
import { useAuth } from '@/components/providers';
import { PuzzleComboBar } from '@/components/PuzzleComboBar';
import { soundFX } from '@/components/SoundEffects';
import { UltimateBoard } from '@/components/UltimateBoard';
import { fenToState, formatBoard, formatMove } from '@/engine/notation';
import { POPCOUNT_TABLE, WIN_MASKS, applyMove, getClosedMacroMask } from '@/engine/rules';
import { GameState, Move, PuzzleRecord } from '@/engine/types';
import { cn } from '@/lib/utils';

type PuzzleFilterMode = 'rated' | '2moves' | '3moves' | '4plus' | 'traps';

const FILTER_OPTIONS: { id: PuzzleFilterMode; label: string; hint: string }[] = [
  { id: 'rated', label: 'Rated Adaptive', hint: 'Elo-matched multi-move tactics' },
  { id: '2moves', label: '2 Moves', hint: 'Practice 2-move combos' },
  { id: '3moves', label: '3 Moves', hint: 'Practice 3-move combos' },
  { id: '4plus', label: '4+ Moves', hint: 'Deep master combinations' },
  { id: 'traps', label: 'Horizon Traps', hint: 'Refute tempting greedy moves' },
];

function buildWrongMoveMessage(stateBefore: GameState, played: Move, expected: Move): string {
  const after = applyMove(stateBefore, played);
  const playedStr = formatMove(played);
  const mover = stateBefore.turn;
  const opp: 1 | -1 = mover === 1 ? -1 : 1;

  if (after.status === 'playing' && after.activeBoard === -1) {
    return `${playedStr} sends your opponent to completed board ${formatBoard(played.cell)}, gifting them a Free Move anywhere!`;
  }

  if (after.status === 'playing' && after.activeBoard !== -1) {
    const b = after.activeBoard;
    if ((getClosedMacroMask(after) & (1 << b)) === 0) {
      const oppLocal = opp === 1 ? after.localX[b] : after.localO[b];
      const myLocal = opp === 1 ? after.localO[b] : after.localX[b];
      for (const mask of WIN_MASKS) {
        if ((myLocal & mask) === 0 && POPCOUNT_TABLE[oppLocal & mask] === 2) {
          return `${playedStr} routes your opponent straight into ${formatBoard(b)}, where they immediately capture a local board!`;
        }
      }
    }
  }

  return `${playedStr} loses the forcing initiative. Look for how ${formatBoard(expected.board)} restricts your opponent's best reply.`;
}

export default function RatedPuzzlesPage() {
  const { user, refreshUser } = useAuth();
  const [filterMode, setFilterMode] = useState<PuzzleFilterMode>('rated');
  const [puzzle, setPuzzle] = useState<PuzzleRecord | null>(null);
  const [state, setState] = useState<GameState | null>(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [replayPly, setReplayPly] = useState(0);
  const [status, setStatus] = useState<'solving' | 'solved' | 'failed'>('solving');
  const [isAutoReplying, setIsAutoReplying] = useState(false);
  const [hintLevel, setHintLevel] = useState<0 | 1 | 2>(0);
  const [wrongFlash, setWrongFlash] = useState<Move | null>(null);
  const [wrongMessage, setWrongMessage] = useState<string | null>(null);
  const [lastOppReplyText, setLastOppReplyText] = useState<string | null>(null);
  const [eloFeedback, setEloFeedback] = useState<{ newElo: number; delta: number } | null>(null);
  const [seenIds, setSeenIds] = useState<string[]>([]);
  const [attemptedThisPuzzle, setAttemptedThisPuzzle] = useState(false);

  const loadNextPuzzle = useCallback(
    async (exclude: string[], mode: PuzzleFilterMode) => {
      setStatus('solving');
      setHintLevel(0);
      setStepIdx(0);
      setReplayPly(0);
      setIsAutoReplying(false);
      setWrongFlash(null);
      setWrongMessage(null);
      setLastOppReplyText(null);
      setEloFeedback(null);
      setAttemptedThisPuzzle(false);

      const query = new URLSearchParams();
      if (exclude.length > 0) query.set('exclude', exclude.slice(-15).join(','));
      if (mode === '2moves') {
        query.set('minMoves', '2');
        query.set('maxMoves', '2');
      } else if (mode === '3moves') {
        query.set('minMoves', '3');
        query.set('maxMoves', '3');
      } else if (mode === '4plus') {
        query.set('minMoves', '4');
        query.set('maxMoves', '5');
      } else if (mode === 'traps') {
        query.set('trapOnly', '1');
      }

      const res = await fetch(`/api/puzzles/next?${query.toString()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { puzzle: PuzzleRecord };
      setPuzzle(data.puzzle);
      setState(fenToState(data.puzzle.fen));
      setSeenIds((prev) => [...prev.slice(-20), data.puzzle.id]);
    },
    []
  );

  useEffect(() => {
    void loadNextPuzzle([], filterMode);
  }, [filterMode, loadNextPuzzle]);

  const submitAttempt = async (solved: boolean) => {
    if (!puzzle || attemptedThisPuzzle || filterMode !== 'rated') return;
    setAttemptedThisPuzzle(true);
    const res = await fetch('/api/puzzles/attempt', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ puzzleId: puzzle.id, solved }),
    });
    if (res.ok) {
      const data = (await res.json()) as { newElo: number; delta: number };
      setEloFeedback(data);
      void refreshUser();
    }
  };

  const handleCellClick = (move: Move) => {
    if (!puzzle || !state || status !== 'solving' || isAutoReplying) return;
    const expected = puzzle.solutionMoves[stepIdx];
    if (!expected) return;

    const mover = state.turn;
    const candidateState = applyMove(state, move);
    const isFinalMoveWin =
      stepIdx === puzzle.solutionMoves.length - 1 &&
      ((mover === 1 && candidateState.status === 'X_won') ||
        (mover === -1 && candidateState.status === 'O_won'));

    if ((move.board === expected.board && move.cell === expected.cell) || isFinalMoveWin) {
      const nextStep = stepIdx + 1;
      setHintLevel(0);
      setWrongMessage(null);

      if (nextStep >= puzzle.solutionMoves.length || isFinalMoveWin) {
        soundFX.playPuzzleCorrect();
        setState(candidateState);
        setStepIdx(puzzle.solutionMoves.length);
        setReplayPly(puzzle.solutionMoves.length);
        setLastOppReplyText(null);
        setStatus('solved');
        void submitAttempt(true);
        return;
      }

      soundFX.playMove();
      setState(candidateState);
      setStepIdx(nextStep);
      setIsAutoReplying(true);

      const oppReply = puzzle.solutionMoves[nextStep];
      setTimeout(() => {
        const afterOpp = applyMove(candidateState, oppReply);
        setState(afterOpp);
        setStepIdx(nextStep + 1);
        setLastOppReplyText(`Opponent replied ${formatMove(oppReply)}`);
        setIsAutoReplying(false);
        soundFX.playMove();
      }, 320);
    } else {
      soundFX.playStrike();
      setWrongFlash(move);
      setWrongMessage(buildWrongMoveMessage(state, move, expected));
      setStatus('failed');
      setTimeout(() => setWrongFlash(null), 500);
      void submitAttempt(false);
    }
  };

  const jumpReplay = (targetPly: number) => {
    if (!puzzle) return;
    let sim = fenToState(puzzle.fen);
    const clamped = Math.max(0, Math.min(puzzle.solutionMoves.length, targetPly));
    for (let i = 0; i < clamped; i++) {
      sim = applyMove(sim, puzzle.solutionMoves[i]);
    }
    setState(sim);
    setReplayPly(clamped);
  };

  const revealSolution = () => {
    if (!puzzle) return;
    if (!attemptedThisPuzzle) void submitAttempt(false);
    jumpReplay(puzzle.solutionMoves.length);
    setStepIdx(puzzle.solutionMoves.length);
    setStatus('solved');
    setWrongMessage(null);
  };

  const expectedMove = puzzle?.solutionMoves[stepIdx] ?? null;
  const activeStepExplanation =
    puzzle && status === 'solved' && replayPly > 0 && puzzle.stepExplanations.length > 0
      ? puzzle.stepExplanations[
          Math.min(puzzle.stepExplanations.length - 1, Math.floor((replayPly - 1) / 2))
        ]
      : puzzle?.coachExplanation;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 space-y-4">
      {/* Mode / Difficulty Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--bg-panel)] border border-white/10 rounded-2xl p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilterMode(opt.id)}
              title={opt.hint}
              className={cn(
                'px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors',
                filterMode === opt.id
                  ? 'bg-[var(--accent-green)] text-white shadow-sm'
                  : 'bg-[var(--bg-sidebar)] text-[var(--text-secondary)] hover:text-white hover:bg-white/5'
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <span className="text-[11px] font-semibold text-[var(--text-muted)] px-2">
          {filterMode === 'rated' ? 'Rated Mode (Updates Puzzle Elo)' : 'Practice Mode (Unrated)'}
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Board */}
        <div className="lg:col-span-7 flex flex-col items-center">
          {state && puzzle ? (
            <UltimateBoard
              state={state}
              onCellClick={handleCellClick}
              interactive={status === 'solving' && !isAutoReplying}
              lastMove={
                status === 'solved'
                  ? replayPly > 0
                    ? puzzle.solutionMoves[replayPly - 1]
                    : puzzle.setupMove
                  : stepIdx > 0
                    ? puzzle.solutionMoves[stepIdx - 1]
                    : puzzle.setupMove
              }
              hintBoard={hintLevel >= 1 && expectedMove ? expectedMove.board : null}
              hintCell={hintLevel >= 2 && expectedMove ? expectedMove : null}
              wrongMoveFlash={wrongFlash}
              showRoutingHints={false}
              className="w-full max-w-[540px]"
            />
          ) : (
            <div className="w-full max-w-[540px] aspect-square rounded-xl bg-[var(--bg-panel)] animate-pulse" />
          )}
        </div>

        {/* Right Coach & Combo Progress */}
        <div className="lg:col-span-5 space-y-4">
          <div className="rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-5 shadow-lg space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Puzzle className="w-5 h-5 text-[#f5b642]" />
                <h1 className="text-lg font-extrabold text-white">
                  {FILTER_OPTIONS.find((f) => f.id === filterMode)?.label}
                </h1>
              </div>

              <div className="text-right">
                <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">
                  Puzzle Rating
                </div>
                <div className="font-mono-tabular text-lg font-black text-white flex items-center gap-1.5 justify-end">
                  <span>{eloFeedback?.newElo ?? user?.eloPuzzle ?? 1200}</span>
                  {eloFeedback && eloFeedback.delta !== 0 && (
                    <span
                      className={cn(
                        'text-xs font-extrabold',
                        eloFeedback.delta > 0 ? 'text-[var(--accent-green)]' : 'text-[#ff6b6b]'
                      )}
                    >
                      {eloFeedback.delta > 0 ? `+${eloFeedback.delta}` : eloFeedback.delta}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {puzzle && (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-1 rounded-md bg-[var(--bg-sidebar)] border border-white/10 font-mono-tabular text-xs font-bold text-[#f5b642]">
                    Target {puzzle.rating}
                  </span>
                  {puzzle.themes.map((t) => (
                    <span
                      key={t}
                      className="px-2 py-0.5 rounded bg-white/6 text-[11px] font-semibold text-[var(--text-secondary)]"
                    >
                      {t}
                    </span>
                  ))}
                </div>

                <PuzzleComboBar
                  puzzle={puzzle}
                  stepIdx={stepIdx}
                  solved={status === 'solved'}
                  replayPly={replayPly}
                  onReplayStep={jumpReplay}
                />
              </>
            )}

            {/* Coach Commentary Box */}
            <div className="rounded-xl bg-[var(--bg-sidebar)] border border-white/8 p-4 flex items-start gap-3">
              <CoachAvatar size={42} />
              <div className="min-w-0 flex-1">
                {status === 'solving' && state && (
                  <>
                    <div className="text-sm font-bold text-white">
                      {lastOppReplyText
                        ? `${lastOppReplyText} — keep calculating!`
                        : `Find the best combination for ${state.turn === 1 ? 'X' : 'O'}`}
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                      {hintLevel > 0 && puzzle
                        ? puzzle.coachHint
                        : puzzle
                          ? `Play the ${puzzle.playerMoveCount}-move forcing line that maximizes your position advantage.`
                          : 'Click the winning square on the board.'}
                    </p>
                  </>
                )}

                {status === 'solved' && puzzle && (
                  <>
                    <div className="flex items-center gap-1.5 text-sm font-extrabold text-[var(--accent-green)]">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Combination Solved!</span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                      {activeStepExplanation}
                    </p>
                  </>
                )}

                {status === 'failed' && (
                  <>
                    <div className="flex items-center gap-1.5 text-sm font-extrabold text-[#ff6b6b]">
                      <XCircle className="w-4 h-4" />
                      <span>Tactical Error</span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">
                      {wrongMessage ??
                        'That move allows your opponent strong counterplay. Retry to find the forcing line.'}
                    </p>
                  </>
                )}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap gap-2">
              {status === 'solving' && (
                <>
                  <button
                    type="button"
                    onClick={() => setHintLevel((h) => (h === 0 ? 1 : 2))}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[#f5b642]/20 hover:bg-[#f5b642]/30 text-[#f5b642] text-xs font-bold cursor-pointer"
                  >
                    <Lightbulb className="w-4 h-4" />
                    <span>{hintLevel === 0 ? 'Hint (Board)' : 'Hint (Square)'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={revealSolution}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl bg-[var(--bg-panel-elevated)] hover:bg-[var(--bg-panel-hover)] text-white text-xs font-bold cursor-pointer"
                  >
                    <Eye className="w-4 h-4" />
                    <span>Solution</span>
                  </button>
                </>
              )}

              {status === 'failed' && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (!puzzle) return;
                      setState(fenToState(puzzle.fen));
                      setStepIdx(0);
                      setLastOppReplyText(null);
                      setWrongMessage(null);
                      setStatus('solving');
                    }}
                    className="flex-1 py-2.5 px-3 rounded-xl bg-[var(--bg-panel-elevated)] hover:bg-[var(--bg-panel-hover)] text-white text-xs font-bold cursor-pointer"
                  >
                    Try Again
                  </button>
                  <button
                    type="button"
                    onClick={revealSolution}
                    className="flex-1 py-2.5 px-3 rounded-xl bg-[#5c8bb0] hover:opacity-90 text-white text-xs font-bold cursor-pointer"
                  >
                    View Solution
                  </button>
                </>
              )}

              {status === 'solved' && (
                <>
                  {puzzle && (
                    <Link
                      href={`/analysis?fen=${encodeURIComponent(puzzle.fen)}`}
                      className="inline-flex items-center justify-center gap-1.5 py-2.5 px-3.5 rounded-xl bg-[var(--bg-panel-elevated)] hover:bg-[var(--bg-panel-hover)] text-white text-xs font-bold"
                    >
                      <Compass className="w-4 h-4" />
                      <span>Analyze</span>
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => void loadNextPuzzle(seenIds, filterMode)}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-3 px-4 rounded-xl bg-[var(--accent-green)] hover:bg-[var(--accent-green-hover)] text-white text-sm font-extrabold cursor-pointer shadow-lg"
                  >
                    <span>Next Puzzle</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Quick Jump to Rush / Battle */}
          <div className="grid grid-cols-2 gap-3">
            <Link
              href="/puzzles/rush"
              className="rounded-xl bg-[var(--bg-panel)] hover:bg-[var(--bg-panel-elevated)] border border-white/10 p-3.5 text-center transition-colors"
            >
              <div className="text-xs font-extrabold text-[#e68a2e]">Puzzle Rush</div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5">Score-driven escalation</div>
            </Link>
            <Link
              href="/puzzles/battle"
              className="rounded-xl bg-[var(--bg-panel)] hover:bg-[var(--bg-panel-elevated)] border border-white/10 p-3.5 text-center transition-colors"
            >
              <div className="text-xs font-extrabold text-[#f5b642]">Puzzle Battle</div>
              <div className="text-[11px] text-[var(--text-muted)] mt-0.5">1v1 Live Sprint</div>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
