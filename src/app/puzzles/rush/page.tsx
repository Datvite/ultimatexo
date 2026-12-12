'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Check,
  Clock,
  Flame,
  Infinity as InfinityIcon,
  Play,
  RotateCcw,
  Trophy,
  X,
} from 'lucide-react';
import { useAuth } from '@/components/providers';
import { PuzzleComboBar } from '@/components/PuzzleComboBar';
import { soundFX } from '@/components/SoundEffects';
import { UltimateBoard } from '@/components/UltimateBoard';
import { fenToState } from '@/engine/notation';
import { applyMove } from '@/engine/rules';
import { GameState, Move, PuzzleRecord, RushMode } from '@/engine/types';
import { cn, formatClock } from '@/lib/utils';

const MODES: {
  id: RushMode;
  title: string;
  subtitle: string;
  durationMs: number | null;
}[] = [
  { id: 'rush3', title: '3 Minutes', subtitle: 'Fast-paced 180s tactical sprint', durationMs: 180_000 },
  { id: 'rush5', title: '5 Minutes', subtitle: 'Extended 300s calculation marathon', durationMs: 300_000 },
  { id: 'survival', title: 'Survival', subtitle: 'No timer — 3 strikes & out', durationMs: null },
];

interface RushTier {
  label: string;
  minRating: number;
  maxRating: number;
  minMoves: number;
  maxMoves: number;
  preferTrap: boolean;
  badgeColor: string;
}

function getTierForScore(score: number): RushTier {
  if (score <= 2) {
    return {
      label: 'Warm-Up',
      minRating: 700,
      maxRating: 980,
      minMoves: 1,
      maxMoves: 2,
      preferTrap: false,
      badgeColor: 'text-[#95af8a] bg-[#95af8a]/18 border-[#95af8a]/40',
    };
  }
  if (score <= 6) {
    return {
      label: 'Club',
      minRating: 960,
      maxRating: 1380,
      minMoves: 2,
      maxMoves: 2,
      preferTrap: false,
      badgeColor: 'text-[#5c8bb0] bg-[#5c8bb0]/18 border-[#5c8bb0]/40',
    };
  }
  if (score <= 11) {
    return {
      label: 'Tactical',
      minRating: 1350,
      maxRating: 1750,
      minMoves: 2,
      maxMoves: 3,
      preferTrap: false,
      badgeColor: 'text-[#f5b642] bg-[#f5b642]/18 border-[#f5b642]/40',
    };
  }
  if (score <= 17) {
    return {
      label: 'Expert',
      minRating: 1700,
      maxRating: 2100,
      minMoves: 3,
      maxMoves: 3,
      preferTrap: false,
      badgeColor: 'text-[#e68a2e] bg-[#e68a2e]/18 border-[#e68a2e]/40',
    };
  }
  if (score <= 24) {
    return {
      label: 'Master',
      minRating: 2050,
      maxRating: 2400,
      minMoves: 3,
      maxMoves: 4,
      preferTrap: true,
      badgeColor: 'text-[#a855f7] bg-[#a855f7]/20 border-[#a855f7]/45',
    };
  }
  return {
    label: 'Grandmaster',
    minRating: 2300,
    maxRating: 2650,
    minMoves: 4,
    maxMoves: 5,
    preferTrap: true,
    badgeColor: 'text-[#ff6b6b] bg-[#ca3431]/22 border-[#ca3431]/45',
  };
}

function pickNextPuzzleForScore(
  pool: PuzzleRecord[],
  usedIds: Set<string>,
  currentScore: number
): PuzzleRecord | null {
  const tier = getTierForScore(currentScore);
  const unused = pool.filter((p) => !usedIds.has(p.id));
  if (unused.length === 0) return null;

  // 1. Strict match on both rating range AND combo move depth
  let candidates = unused.filter(
    (p) =>
      p.rating >= tier.minRating &&
      p.rating <= tier.maxRating &&
      p.playerMoveCount >= tier.minMoves &&
      p.playerMoveCount <= tier.maxMoves
  );

  // 2. Relax rating range slightly while preserving minMoves requirement
  if (candidates.length === 0) {
    candidates = unused.filter((p) => p.playerMoveCount >= tier.minMoves);
  }

  // 3. Fallback to any remaining unused puzzle ordered near tier rating
  if (candidates.length === 0) {
    const mid = (tier.minRating + tier.maxRating) / 2;
    candidates = [...unused].sort((a, b) => Math.abs(a.rating - mid) - Math.abs(b.rating - mid));
  }

  if (tier.preferTrap) {
    const trapMatches = candidates.filter((p) => p.isHorizonTrap);
    if (trapMatches.length > 0 && Math.random() < 0.6) {
      candidates = trapMatches;
    }
  }

  // Sort within candidates close to target progression inside tier
  const targetMid = (tier.minRating + tier.maxRating) / 2;
  candidates.sort((a, b) => Math.abs(a.rating - targetMid) - Math.abs(b.rating - targetMid));
  const topSlice = candidates.slice(0, Math.min(6, candidates.length));
  return topSlice[Math.floor(Math.random() * topSlice.length)];
}

interface RushHistoryItem {
  puzzle: PuzzleRecord;
  solved: boolean;
}

export default function PuzzleRushPage() {
  const { user, refreshUser } = useAuth();
  const [selectedMode, setSelectedMode] = useState<RushMode>('rush3');
  const [phase, setPhase] = useState<'lobby' | 'playing' | 'summary'>('lobby');
  const [pool, setPool] = useState<PuzzleRecord[]>([]);
  const [usedIds, setUsedIds] = useState<Set<string>>(new Set());
  const [activePuzzle, setActivePuzzle] = useState<PuzzleRecord | null>(null);
  const [attemptNum, setAttemptNum] = useState(1);
  const [state, setState] = useState<GameState | null>(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [isAutoReplying, setIsAutoReplying] = useState(false);
  const [score, setScore] = useState(0);
  const [strikes, setStrikes] = useState(0);
  const [remainingMs, setRemainingMs] = useState<number>(180_000);
  const [history, setHistory] = useState<RushHistoryItem[]>([]);
  const [personalBest, setPersonalBest] = useState<number | null>(null);
  const [wrongFlash, setWrongFlash] = useState<Move | null>(null);
  const [loadingDeck, setLoadingDeck] = useState(false);

  const endRun = useCallback(
    async (finalScore: number, finalStrikes: number, finalHistory: RushHistoryItem[]) => {
      setPhase('summary');
      soundFX.playWin();
      const res = await fetch('/api/puzzles/rush', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: selectedMode,
          score: finalScore,
          strikes: finalStrikes,
          details: finalHistory.map((h) => ({
            id: h.puzzle.id,
            rating: h.puzzle.rating,
            moves: h.puzzle.playerMoveCount,
            solved: h.solved,
          })),
        }),
      });
      if (res.ok) {
        const d = (await res.json()) as { personalBest: number | null };
        setPersonalBest(d.personalBest);
        void refreshUser();
      }
    },
    [selectedMode, refreshUser]
  );

  const startRush = async (mode: RushMode) => {
    setSelectedMode(mode);
    setLoadingDeck(true);
    try {
      const res = await fetch('/api/puzzles/rush?count=120', { cache: 'no-store' });
      const data = (await res.json()) as { puzzles: PuzzleRecord[] };
      if (!data.puzzles || data.puzzles.length === 0) return;
      const cfg = MODES.find((m) => m.id === mode)!;

      const initialUsed = new Set<string>();
      const first = pickNextPuzzleForScore(data.puzzles, initialUsed, 0);
      if (!first) return;
      initialUsed.add(first.id);

      setPool(data.puzzles);
      setUsedIds(initialUsed);
      setActivePuzzle(first);
      setAttemptNum(1);
      setState(fenToState(first.fen));
      setStepIdx(0);
      setIsAutoReplying(false);
      setScore(0);
      setStrikes(0);
      setHistory([]);
      setPersonalBest(null);
      setRemainingMs(cfg.durationMs ?? 0);
      setPhase('playing');
    } finally {
      setLoadingDeck(false);
    }
  };

  useEffect(() => {
    if (phase !== 'playing') return;
    const cfg = MODES.find((m) => m.id === selectedMode)!;
    if (cfg.durationMs === null) return;

    const timer = setInterval(() => {
      setRemainingMs((prev) => {
        const next = Math.max(0, prev - 250);
        if (next <= 0) {
          clearInterval(timer);
          void endRun(score, strikes, history);
        }
        return next;
      });
    }, 250);

    return () => clearInterval(timer);
  }, [phase, selectedMode, score, strikes, history, endRun]);

  const advancePuzzle = (nextScore: number, nextStrikes: number, nextHist: RushHistoryItem[]) => {
    if (nextStrikes >= 3) {
      void endRun(nextScore, nextStrikes, nextHist);
      return;
    }
    const nextPuzzle = pickNextPuzzleForScore(pool, usedIds, nextScore);
    if (!nextPuzzle) {
      void endRun(nextScore, nextStrikes, nextHist);
      return;
    }
    const nextUsed = new Set(usedIds);
    nextUsed.add(nextPuzzle.id);
    setUsedIds(nextUsed);
    setActivePuzzle(nextPuzzle);
    setAttemptNum((n) => n + 1);
    setState(fenToState(nextPuzzle.fen));
    setStepIdx(0);
    setIsAutoReplying(false);
  };

  const handleCellClick = (move: Move) => {
    if (phase !== 'playing' || !activePuzzle || !state || isAutoReplying) return;
    const expected = activePuzzle.solutionMoves[stepIdx];
    if (!expected) return;

    const mover = state.turn;
    const candidateState = applyMove(state, move);
    const isFinalMoveWin =
      stepIdx === activePuzzle.solutionMoves.length - 1 &&
      ((mover === 1 && candidateState.status === 'X_won') ||
        (mover === -1 && candidateState.status === 'O_won'));

    if ((move.board === expected.board && move.cell === expected.cell) || isFinalMoveWin) {
      const nextStep = stepIdx + 1;

      if (nextStep >= activePuzzle.solutionMoves.length || isFinalMoveWin) {
        soundFX.playPuzzleCorrect();
        const nextScore = score + 1;
        const nextHist = [...history, { puzzle: activePuzzle, solved: true }];
        setScore(nextScore);
        setHistory(nextHist);
        advancePuzzle(nextScore, strikes, nextHist);
        return;
      }

      soundFX.playMove();
      setState(candidateState);
      setStepIdx(nextStep);
      setIsAutoReplying(true);
      const oppReply = activePuzzle.solutionMoves[nextStep];
      setTimeout(() => {
        const afterOpp = applyMove(candidateState, oppReply);
        setState(afterOpp);
        setStepIdx(nextStep + 1);
        setIsAutoReplying(false);
        soundFX.playMove();
      }, 240);
    } else {
      soundFX.playStrike();
      setWrongFlash(move);
      setIsAutoReplying(true);
      const nextStrikes = strikes + 1;
      const nextHist = [...history, { puzzle: activePuzzle, solved: false }];
      setStrikes(nextStrikes);
      setHistory(nextHist);

      setTimeout(() => {
        setWrongFlash(null);
        advancePuzzle(score, nextStrikes, nextHist);
      }, 380);
    }
  };

  const currentTier = getTierForScore(score);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
      {phase === 'lobby' && (
        <div className="max-w-3xl mx-auto space-y-6">
          <div className="rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-6 shadow-xl flex items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-xl bg-[#e68a2e]/20 border border-[#e68a2e]/40 flex items-center justify-center text-[#e68a2e]">
                <Flame className="w-7 h-7" />
              </div>
              <div>
                <h1 className="text-2xl font-extrabold text-white">Puzzle Rush</h1>
                <p className="text-sm text-[var(--text-secondary)]">
                  Difficulty scales directly with your score—climbing from Warm-Up strikes to 4–5 move Grandmaster combinations.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {MODES.map((m) => {
              const best =
                m.id === 'rush3'
                  ? user?.rush3Best ?? 0
                  : m.id === 'rush5'
                    ? user?.rush5Best ?? 0
                    : user?.survivalBest ?? 0;

              return (
                <div
                  key={m.id}
                  className="rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-5 flex flex-col justify-between gap-4 shadow-lg"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="text-lg font-extrabold text-white">{m.title}</span>
                      {m.durationMs === null ? (
                        <InfinityIcon className="w-5 h-5 text-[#1baca6]" />
                      ) : (
                        <Clock className="w-5 h-5 text-[#e68a2e]" />
                      )}
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-1">{m.subtitle}</p>
                    <div className="mt-4 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[var(--bg-sidebar)] text-xs font-mono-tabular text-[#f5b642]">
                      <Trophy className="w-3.5 h-3.5" />
                      <span>Best: {best}</span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={loadingDeck}
                    onClick={() => void startRush(m.id)}
                    className="w-full py-3 rounded-xl bg-[var(--accent-green)] hover:bg-[var(--accent-green-hover)] text-white font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    <span>Start {m.title}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {phase === 'playing' && state && activePuzzle && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 flex justify-center">
            <UltimateBoard
              state={state}
              onCellClick={handleCellClick}
              interactive={!isAutoReplying}
              lastMove={
                stepIdx > 0
                  ? activePuzzle.solutionMoves[stepIdx - 1]
                  : activePuzzle.setupMove
              }
              wrongMoveFlash={wrongFlash}
              showRoutingHints={false}
              className="w-full max-w-[540px]"
            />
          </div>

          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-5 space-y-4 shadow-xl">
              {/* Escalation Tier Header */}
              <div className="flex items-center justify-between">
                <span
                  className={cn(
                    'px-2.5 py-1 rounded-md border text-xs font-extrabold uppercase tracking-wider',
                    currentTier.badgeColor
                  )}
                >
                  {currentTier.label} Tier
                </span>
                <span className="font-mono-tabular text-xs font-bold text-[#f5b642]">
                  Puzzle #{attemptNum} · Rated {activePuzzle.rating}
                </span>
              </div>

              {/* Timer + Score */}
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-[var(--bg-sidebar)] border border-white/8 p-4 text-center">
                  <div className="text-[11px] font-bold uppercase text-[var(--text-muted)]">
                    Score
                  </div>
                  <div className="font-mono-tabular text-4xl font-black text-[var(--accent-green)] mt-1">
                    {score}
                  </div>
                </div>

                <div className="rounded-xl bg-[var(--bg-sidebar)] border border-white/8 p-4 text-center">
                  <div className="text-[11px] font-bold uppercase text-[var(--text-muted)]">
                    {selectedMode === 'survival' ? 'Mode' : 'Time Left'}
                  </div>
                  <div
                    className={cn(
                      'font-mono-tabular text-3xl sm:text-4xl font-black mt-1',
                      selectedMode !== 'survival' && remainingMs < 15_000
                        ? 'text-[#ff6b6b]'
                        : 'text-white'
                    )}
                  >
                    {selectedMode === 'survival' ? '∞' : formatClock(remainingMs)}
                  </div>
                </div>
              </div>

              {/* Multi-Move Combo Progress Bar */}
              <PuzzleComboBar
                puzzle={activePuzzle}
                stepIdx={stepIdx}
                solved={false}
                compact
              />

              {/* 3 Strikes */}
              <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-[var(--bg-sidebar)] border border-white/8">
                <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                  Strikes
                </span>
                <div className="flex items-center gap-2">
                  {[0, 1, 2].map((i) => (
                    <span
                      key={i}
                      className={cn(
                        'w-8 h-8 rounded-lg flex items-center justify-center border font-black',
                        i < strikes
                          ? 'bg-[#ca3431]/30 border-[#ca3431] text-[#ff6b6b]'
                          : 'bg-black/25 border-white/10 text-[var(--text-muted)]'
                      )}
                    >
                      <X className="w-4.5 h-4.5" strokeWidth={3} />
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>Higher score unlocks deeper combos</span>
                <button
                  type="button"
                  onClick={() => void endRun(score, strikes, history)}
                  className="text-xs font-bold text-[#ff8785] hover:underline cursor-pointer"
                >
                  End Run
                </button>
              </div>

              {/* Mini ticker */}
              <div className="flex flex-wrap gap-1.5">
                {history.map((h, i) => (
                  <span
                    key={i}
                    className={cn(
                      'w-6 h-6 rounded flex items-center justify-center text-white text-[10px] font-bold',
                      h.solved ? 'bg-[var(--accent-green)]' : 'bg-[#ca3431]'
                    )}
                  >
                    {h.solved ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {phase === 'summary' && (
        <div className="max-w-3xl mx-auto rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-6 shadow-xl space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-[#e68a2e]">
                Puzzle Rush Complete · {MODES.find((m) => m.id === selectedMode)?.title}
              </div>
              <h1 className="text-3xl font-black text-white mt-1">
                Final Score: <span className="text-[var(--accent-green)]">{score}</span>
              </h1>
              {personalBest !== null && (
                <p className="text-xs text-[#f5b642] font-bold mt-1">
                  Personal Best: {personalBest} · Reached {currentTier.label} Tier
                </p>
              )}
            </div>

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={() => void startRush(selectedMode)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--accent-green)] hover:bg-[var(--accent-green-hover)] text-white text-sm font-extrabold cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Play Again</span>
              </button>
              <button
                type="button"
                onClick={() => setPhase('lobby')}
                className="px-4 py-2.5 rounded-xl bg-[var(--bg-panel-elevated)] hover:bg-[var(--bg-panel-hover)] text-white text-sm font-bold cursor-pointer"
              >
                Change Mode
              </button>
            </div>
          </div>

          <div>
            <h2 className="text-sm font-extrabold text-white mb-3">
              Puzzles Attempted (Click any puzzle to inspect in Analysis)
            </h2>
            {history.length === 0 ? (
              <div className="text-xs text-[var(--text-muted)] py-6 text-center">
                No puzzles submitted during this run.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {history.map((item, i) => (
                  <Link
                    key={`${item.puzzle.id}-${i}`}
                    href={`/analysis?fen=${encodeURIComponent(item.puzzle.fen)}`}
                    className={cn(
                      'rounded-xl border p-3 flex items-center justify-between transition-colors',
                      item.solved
                        ? 'bg-[var(--accent-green-dim)] border-[var(--accent-green)]/40 hover:border-[var(--accent-green)]'
                        : 'bg-[#ca3431]/15 border-[#ca3431]/40 hover:border-[#ca3431]'
                    )}
                  >
                    <div>
                      <div className="text-xs font-bold text-white">
                        #{i + 1} · {item.puzzle.playerMoveCount}m
                      </div>
                      <div className="font-mono-tabular text-[11px] text-[var(--text-secondary)]">
                        {item.puzzle.rating}
                      </div>
                    </div>
                    {item.solved ? (
                      <Check className="w-4 h-4 text-[var(--accent-green)]" />
                    ) : (
                      <X className="w-4 h-4 text-[#ff6b6b]" />
                    )}
                  </Link>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
