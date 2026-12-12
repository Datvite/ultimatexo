'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Compass,
  Flame,
  Microscope,
  Puzzle,
  Sparkles,
  Swords,
  Trophy,
} from 'lucide-react';
import { useAuth } from '@/components/providers';
import { PuzzleComboBar } from '@/components/PuzzleComboBar';
import { soundFX } from '@/components/SoundEffects';
import { UltimateBoard } from '@/components/UltimateBoard';
import { fenToState } from '@/engine/notation';
import { applyMove } from '@/engine/rules';
import { GameState, Move, PuzzleRecord } from '@/engine/types';
import { cn, formatRelativeTime } from '@/lib/utils';

interface GameListItem {
  id: string;
  mode: string;
  timeControl: string;
  playerXId: string | null;
  playerXName: string;
  playerXElo: number;
  playerOId: string | null;
  playerOName: string;
  playerOElo: number;
  result: 'X' | 'O' | 'draw';
  eloDeltaX: number;
  eloDeltaO: number;
  accuracyX: number | null;
  accuracyO: number | null;
  createdAt: number;
}

export default function HomePage() {
  const { user } = useAuth();
  const [dailyPuzzle, setDailyPuzzle] = useState<PuzzleRecord | null>(null);
  const [puzzleState, setPuzzleState] = useState<GameState | null>(null);
  const [puzzleStep, setPuzzleStep] = useState(0);
  const [puzzleStatus, setPuzzleStatus] = useState<'solving' | 'solved' | 'failed'>('solving');
  const [isAutoReplying, setIsAutoReplying] = useState(false);
  const [wrongFlash, setWrongFlash] = useState<Move | null>(null);
  const [recentGames, setRecentGames] = useState<GameListItem[]>([]);

  useEffect(() => {
    fetch('/api/puzzles/next?daily=1')
      .then((r) => r.json())
      .then((d: { puzzle?: PuzzleRecord }) => {
        if (d.puzzle) {
          setDailyPuzzle(d.puzzle);
          setPuzzleState(fenToState(d.puzzle.fen));
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!user) return;
    fetch(`/api/games?userId=${encodeURIComponent(user.id)}&limit=6`)
      .then((r) => r.json())
      .then((d: { games?: GameListItem[] }) => {
        if (d.games) setRecentGames(d.games);
      })
      .catch(() => {});
  }, [user]);

  const handleDailyCellClick = (move: Move) => {
    if (!dailyPuzzle || !puzzleState || puzzleStatus !== 'solving' || isAutoReplying) return;
    const expected = dailyPuzzle.solutionMoves[puzzleStep];
    if (!expected) return;

    const mover = puzzleState.turn;
    const candidateState = applyMove(puzzleState, move);
    const isFinalMoveWin =
      puzzleStep === dailyPuzzle.solutionMoves.length - 1 &&
      ((mover === 1 && candidateState.status === 'X_won') ||
        (mover === -1 && candidateState.status === 'O_won'));

    if ((move.board === expected.board && move.cell === expected.cell) || isFinalMoveWin) {
      const nextStep = puzzleStep + 1;

      if (nextStep >= dailyPuzzle.solutionMoves.length || isFinalMoveWin) {
        soundFX.playPuzzleCorrect();
        setPuzzleState(candidateState);
        setPuzzleStep(dailyPuzzle.solutionMoves.length);
        setPuzzleStatus('solved');
        return;
      }

      // Auto-play opponent's forced reply
      soundFX.playMove();
      setPuzzleState(candidateState);
      setPuzzleStep(nextStep);
      setIsAutoReplying(true);

      const oppReply = dailyPuzzle.solutionMoves[nextStep];
      setTimeout(() => {
        const afterOpp = applyMove(candidateState, oppReply);
        setPuzzleState(afterOpp);
        setPuzzleStep(nextStep + 1);
        setIsAutoReplying(false);
        soundFX.playMove();
      }, 320);
    } else {
      soundFX.playStrike();
      setWrongFlash(move);
      setPuzzleStatus('failed');
      setTimeout(() => setWrongFlash(null), 500);
    }
  };

  const resetDaily = () => {
    if (!dailyPuzzle) return;
    setPuzzleState(fenToState(dailyPuzzle.fen));
    setPuzzleStep(0);
    setIsAutoReplying(false);
    setPuzzleStatus('solving');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Top Welcome + Elo Summary */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-[var(--bg-panel)] border border-white/10 rounded-2xl p-5 shadow-lg">
        <div>
          <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--accent-green)]">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Ultimate Tic-Tac-Toe Arena</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white mt-1 tracking-tight">
            Play, Analyze, and Master the 9×9 Grid
          </h1>
          <p className="text-sm text-[var(--text-secondary)] mt-1 max-w-2xl">
            Challenge 8 Elo-calibrated bots, review every move with Brilliant/Blunder grading and your Virtual Coach, or race the clock in Puzzle Rush &amp; 1v1 Puzzle Battle.
          </p>
        </div>

        {user && (
          <div className="grid grid-cols-5 gap-2 shrink-0">
            {[
              { label: 'Rapid', val: user.eloRapid },
              { label: 'Blitz', val: user.eloBlitz },
              { label: 'Bullet', val: user.eloBullet },
              { label: 'Bots', val: user.eloBot },
              { label: 'Puzzles', val: user.eloPuzzle },
            ].map((stat) => (
              <div
                key={stat.label}
                className="rounded-xl bg-[var(--bg-sidebar)] border border-white/8 px-3 py-2 text-center"
              >
                <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  {stat.label}
                </div>
                <div className="font-mono-tabular text-sm sm:text-base font-extrabold text-white mt-0.5">
                  {stat.val}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Main Split: Daily Puzzle + Quick Action Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Daily Puzzle */}
        <section className="lg:col-span-6 bg-[var(--bg-panel)] border border-white/10 rounded-2xl p-4 sm:p-5 shadow-lg">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Puzzle className="w-5 h-5 text-[#f5b642]" />
              <h2 className="text-lg font-extrabold text-white">Daily Tactical Puzzle</h2>
            </div>
            {dailyPuzzle && (
              <span className="font-mono-tabular text-xs font-bold px-2.5 py-1 rounded-md bg-[var(--bg-sidebar)] text-[#f5b642] border border-[#f5b642]/30">
                Rated {dailyPuzzle.rating}
              </span>
            )}
          </div>

          {puzzleState && dailyPuzzle ? (
            <>
              <UltimateBoard
                state={puzzleState}
                onCellClick={handleDailyCellClick}
                interactive={puzzleStatus === 'solving' && !isAutoReplying}
                lastMove={
                  puzzleStep > 0
                    ? dailyPuzzle.solutionMoves[puzzleStep - 1]
                    : dailyPuzzle.setupMove
                }
                wrongMoveFlash={wrongFlash}
                showRoutingHints={false}
                className="max-w-[440px] mx-auto"
              />

              <PuzzleComboBar
                puzzle={dailyPuzzle}
                stepIdx={puzzleStep}
                solved={puzzleStatus === 'solved'}
                compact={puzzleStatus !== 'solved'}
                className="mt-3"
              />

              <div className="mt-4 rounded-xl bg-[var(--bg-sidebar)] border border-white/8 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                {puzzleStatus === 'solved' ? (
                  <>
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-5 h-5 text-[var(--accent-green)] shrink-0 mt-0.5" />
                      <div>
                        <div className="text-sm font-bold text-[var(--accent-green)]">
                          Solved!
                        </div>
                        <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                          {dailyPuzzle?.coachExplanation}
                        </p>
                      </div>
                    </div>
                    <Link
                      href="/puzzles"
                      className="shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--accent-green)] hover:bg-[var(--accent-green-hover)] text-white text-xs font-bold"
                    >
                      <span>More Puzzles</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  </>
                ) : puzzleStatus === 'failed' ? (
                  <>
                    <div className="text-xs text-[#ff8785] font-semibold">
                      Not quite! Try finding a sharper routing or tactical capture.
                    </div>
                    <button
                      type="button"
                      onClick={resetDaily}
                      className="px-3.5 py-2 rounded-lg bg-[var(--bg-panel-elevated)] hover:bg-[var(--bg-panel-hover)] text-white text-xs font-bold cursor-pointer"
                    >
                      Retry Puzzle
                    </button>
                  </>
                ) : (
                  <>
                    <div className="text-xs text-[var(--text-secondary)]">
                      Find the best continuation for{' '}
                      <strong className="text-white">
                        {puzzleState.turn === 1 ? 'X' : 'O'}
                      </strong>
                      .
                    </div>
                    <Link
                      href="/puzzles"
                      className="text-xs font-bold text-[var(--accent-green)] hover:underline shrink-0"
                    >
                      Open Rated Queue →
                    </Link>
                  </>
                )}
              </div>
            </>
          ) : (
            <div className="aspect-square max-w-[440px] mx-auto rounded-xl bg-[var(--bg-sidebar)] animate-pulse" />
          )}
        </section>

        {/* Action Hub */}
        <section className="lg:col-span-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <Link
              href="/play"
              className="group rounded-2xl bg-[var(--accent-green)] hover:bg-[var(--accent-green-hover)] p-5 shadow-lg transition-all flex flex-col justify-between min-h-[132px]"
            >
              <div className="flex items-center justify-between">
                <Swords className="w-7 h-7 text-white" />
                <ArrowRight className="w-5 h-5 text-white/80 group-hover:translate-x-1 transition-transform" />
              </div>
              <div className="mt-4">
                <div className="text-lg font-extrabold text-white">Play Online</div>
                <div className="text-xs text-white/90 mt-0.5">
                  Bullet, Blitz, Rapid matchmaking or Friend Link
                </div>
              </div>
            </Link>

            <Link
              href="/play/bots"
              className="group rounded-2xl bg-[var(--bg-panel)] hover:bg-[var(--bg-panel-elevated)] border border-white/10 p-5 shadow-lg transition-all flex flex-col justify-between min-h-[132px]"
            >
              <div className="flex items-center justify-between">
                <Bot className="w-7 h-7 text-[#5c8bb0]" />
                <ArrowRight className="w-5 h-5 text-[var(--text-muted)] group-hover:translate-x-1 transition-transform" />
              </div>
              <div className="mt-4">
                <div className="text-lg font-extrabold text-white">Play vs Bots</div>
                <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                  8 AI personalities from 400 to 2500 Elo + Coach Mode
                </div>
              </div>
            </Link>

            <Link
              href="/puzzles/rush"
              className="group rounded-2xl bg-[var(--bg-panel)] hover:bg-[var(--bg-panel-elevated)] border border-white/10 p-5 shadow-lg transition-all flex flex-col justify-between min-h-[126px]"
            >
              <div className="flex items-center justify-between">
                <Flame className="w-7 h-7 text-[#e68a2e]" />
                <span className="font-mono-tabular text-xs font-bold text-[#e68a2e]">
                  Best: {user?.rush3Best ?? 0}
                </span>
              </div>
              <div className="mt-3">
                <div className="text-base font-extrabold text-white">Puzzle Rush</div>
                <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                  3m, 5m &amp; Survival · 3 strikes &amp; escalating tactics
                </div>
              </div>
            </Link>

            <Link
              href="/puzzles/battle"
              className="group rounded-2xl bg-[var(--bg-panel)] hover:bg-[var(--bg-panel-elevated)] border border-white/10 p-5 shadow-lg transition-all flex flex-col justify-between min-h-[126px]"
            >
              <div className="flex items-center justify-between">
                <Trophy className="w-7 h-7 text-[#f5b642]" />
                <span className="font-mono-tabular text-xs font-bold text-[#f5b642]">
                  {user?.battleWins ?? 0}W - {user?.battleLosses ?? 0}L
                </span>
              </div>
              <div className="mt-3">
                <div className="text-base font-extrabold text-white">Puzzle Battle</div>
                <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                  Real-time 1v1 sprint on synchronized puzzle decks
                </div>
              </div>
            </Link>
          </div>

          <Link
            href="/analysis"
            className="group flex items-center justify-between rounded-2xl bg-[var(--bg-panel)] hover:bg-[var(--bg-panel-elevated)] border border-white/10 p-4 shadow-md transition-colors"
          >
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-[#1baca6]/18 border border-[#1baca6]/35 flex items-center justify-center text-[#1baca6]">
                <Compass className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-extrabold text-white">
                  Analysis Board &amp; Multi-PV Engine
                </div>
                <div className="text-xs text-[var(--text-secondary)]">
                  Explore variations with Top-3 engine lines, Eval Bar, and UTTT-FEN import
                </div>
              </div>
            </div>
            <ArrowRight className="w-5 h-5 text-[var(--text-muted)] group-hover:translate-x-1 transition-transform" />
          </Link>

          {/* Recent Games + Game Review CTAs */}
          <div className="rounded-2xl bg-[var(--bg-panel)] border border-white/10 overflow-hidden shadow-lg">
            <div className="px-4 py-3 border-b border-white/8 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Microscope className="w-4.5 h-4.5 text-[var(--accent-green)]" />
                <h2 className="text-sm font-extrabold text-white">Recent Games</h2>
              </div>
              <Link href="/profile" className="text-xs font-semibold text-[var(--accent-green)] hover:underline">
                View Archive
              </Link>
            </div>

            {recentGames.length === 0 ? (
              <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                No games played yet. Challenge a Bot or queue Online to see your history and run Game Review!
              </div>
            ) : (
              <div className="divide-y divide-white/6">
                {recentGames.map((g) => {
                  const userIsX = g.playerXId === user?.id;
                  const won =
                    (userIsX && g.result === 'X') || (!userIsX && g.result === 'O');
                  const lost =
                    (userIsX && g.result === 'O') || (!userIsX && g.result === 'X');
                  const opponentName = userIsX ? g.playerOName : g.playerXName;
                  const opponentElo = userIsX ? g.playerOElo : g.playerXElo;
                  const delta = userIsX ? g.eloDeltaX : g.eloDeltaO;
                  const myAcc = userIsX ? g.accuracyX : g.accuracyO;

                  return (
                    <div
                      key={g.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-white/3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={cn(
                            'w-2 h-2 rounded-full shrink-0',
                            won
                              ? 'bg-[var(--accent-green)]'
                              : lost
                                ? 'bg-[#ca3431]'
                                : 'bg-[var(--text-muted)]'
                          )}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white truncate">
                            vs {opponentName}{' '}
                            <span className="font-mono-tabular text-[var(--text-muted)]">
                              ({opponentElo})
                            </span>
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-2">
                            <span className="capitalize">{g.mode}</span>
                            <span>·</span>
                            <span>{formatRelativeTime(g.createdAt)}</span>
                            {myAcc !== null && (
                              <>
                                <span>·</span>
                                <span className="font-mono-tabular text-[var(--text-secondary)]">
                                  {myAcc.toFixed(1)}% Acc
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        {delta !== 0 && (
                          <span
                            className={cn(
                              'font-mono-tabular text-xs font-bold',
                              delta > 0 ? 'text-[var(--accent-green)]' : 'text-[#ff6b6b]'
                            )}
                          >
                            {delta > 0 ? `+${delta}` : delta}
                          </span>
                        )}
                        <Link
                          href={`/review/${g.id}`}
                          className="px-2.5 py-1 rounded-md bg-[var(--bg-panel-elevated)] hover:bg-[var(--accent-green)] text-white text-xs font-bold transition-colors"
                        >
                          Review
                        </Link>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
