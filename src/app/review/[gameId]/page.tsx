'use client';

import React, { use, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  CheckCircle2,
  Compass,
  FastForward,
  Loader2,
  Microscope,
  Sparkles,
  XCircle,
} from 'lucide-react';
import {
  CLASSIFICATION_META,
  ClassificationIcon,
} from '@/components/ClassificationBadge';
import { CoachPanel } from '@/components/CoachPanel';
import { EvalBar } from '@/components/EvalBar';
import { EvalGraph } from '@/components/EvalGraph';
import { MoveList } from '@/components/MoveList';
import { PlayerBanner } from '@/components/PlayerBanner';
import { soundFX } from '@/components/SoundEffects';
import { UltimateBoard } from '@/components/UltimateBoard';
import { formatEvalLabel } from '@/engine/eval';
import { fenToState, formatMove, stateToFen } from '@/engine/notation';
import { applyMove, countBoardsWon, createInitialState } from '@/engine/rules';
import {
  EvalResult,
  GameReviewResult,
  GameState,
  Move,
  MoveClassification,
  RecordedMove,
} from '@/engine/types';
import { engineClient } from '@/lib/engineClient';
import { cn } from '@/lib/utils';

interface LoadedGame {
  id: string;
  mode: string;
  timeControl: string;
  playerXName: string;
  playerXElo: number;
  playerOName: string;
  playerOElo: number;
  botId: string | null;
  result: 'X' | 'O' | 'draw';
  termination: string;
  moves: RecordedMove[];
}

const SUMMARY_ORDER: MoveClassification[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];

export default function GameReviewPage({
  params,
}: {
  params: Promise<{ gameId: string }>;
}) {
  const { gameId } = use(params);

  const [game, setGame] = useState<LoadedGame | null>(null);
  const [review, setReview] = useState<GameReviewResult | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ current: number; total: number } | null>(null);

  const [activeTab, setActiveTab] = useState<'review' | 'analysis'>('review');
  const [currentPly, setCurrentPly] = useState<number>(0);
  const [showFollowUp, setShowFollowUp] = useState(false);

  // Retry Mistake state
  const [retryActive, setRetryActive] = useState(false);
  const [retryResult, setRetryResult] = useState<'pending' | 'solved' | 'wrong'>('pending');
  const [wrongFlash, setWrongFlash] = useState<Move | null>(null);

  // Analysis branch state (custom moves played off a position)
  const [sandboxState, setSandboxState] = useState<GameState | null>(null);
  const [sandboxMoves, setSandboxMoves] = useState<RecordedMove[]>([]);
  const [sandboxEval, setSandboxEval] = useState<EvalResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);

    fetch(`/api/games/${encodeURIComponent(gameId)}`, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error('Game not found');
        return (await res.json()) as {
          game: LoadedGame;
          review: GameReviewResult | null;
        };
      })
      .then(async ({ game: loadedGame, review: cachedReview }) => {
        if (cancelled) return;
        setGame(loadedGame);

        if (cachedReview) {
          setReview(cachedReview);
          setCurrentPly(loadedGame.moves.length);
          return;
        }

        // Run Web Worker review
        setProgress({ current: 0, total: loadedGame.moves.length });
        const computed = await engineClient.analyzeGame(
          loadedGame.moves.map((m) => ({ board: m.board, cell: m.cell })),
          {
            depth: 5,
            timePerMoveMs: 95,
            eloX: loadedGame.playerXElo,
            eloO: loadedGame.playerOElo,
          },
          (cur, total) => {
            if (!cancelled) setProgress({ current: cur, total });
          }
        );

        if (cancelled) return;
        setReview(computed);
        setProgress(null);
        setCurrentPly(loadedGame.moves.length);

        void fetch(`/api/reviews/${encodeURIComponent(loadedGame.id)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(computed),
        }).catch(() => {});
      })
      .catch((err) => {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : 'Failed to load game');
      });

    return () => {
      cancelled = true;
    };
  }, [gameId]);

  const states = useMemo(() => {
    const arr: GameState[] = [createInitialState()];
    if (!game) return arr;
    let cur = arr[0];
    for (const m of game.moves) {
      cur = applyMove(cur, { board: m.board, cell: m.cell });
      arr.push(cur);
    }
    return arr;
  }, [game]);

  const currentAnalysis = useMemo(() => {
    if (!review || currentPly <= 0) return null;
    return review.moves[currentPly - 1] ?? null;
  }, [review, currentPly]);

  // Reset retry/follow-up when stepping moves
  const selectPly = (ply: number) => {
    setCurrentPly(ply);
    setShowFollowUp(false);
    setRetryActive(false);
    setRetryResult('pending');
    if (activeTab === 'analysis') {
      const base = states[Math.min(ply, states.length - 1)];
      setSandboxState(base);
      setSandboxMoves([]);
    }
  };

  // Switch to Analysis tab synced to current position
  const switchToAnalysis = () => {
    const base = states[Math.min(currentPly, states.length - 1)];
    setSandboxState(base);
    setSandboxMoves([]);
    setActiveTab('analysis');
  };

  // Live Multi-PV evaluation when in Analysis tab
  useEffect(() => {
    if (activeTab !== 'analysis' || !sandboxState) return;
    let cancelled = false;
    const fen = stateToFen(sandboxState);
    engineClient
      .evaluate(fen, { maxDepth: 6, maxTimeMs: 180, multiPV: 3 })
      .then((res) => {
        if (!cancelled) setSandboxEval(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeTab, sandboxState]);

  const handleBoardClick = (move: Move) => {
    if (activeTab === 'analysis' && sandboxState) {
      const next = applyMove(sandboxState, move);
      const sym = sandboxState.turn === 1 ? 'X' : 'O';
      setSandboxState(next);
      setSandboxMoves((prev) => [
        ...prev,
        {
          board: move.board,
          cell: move.cell,
          ply: currentPly + prev.length + 1,
          player: sym,
          notation: formatMove(move),
        },
      ]);
      soundFX.playMove();
      return;
    }

    if (retryActive && currentAnalysis) {
      const best = currentAnalysis.bestMove;
      if (best && move.board === best.board && move.cell === best.cell) {
        soundFX.playPuzzleCorrect();
        setRetryResult('solved');
      } else {
        soundFX.playStrike();
        setWrongFlash(move);
        setRetryResult('wrong');
        setTimeout(() => setWrongFlash(null), 500);
      }
    }
  };

  const jumpNextKeyMoment = () => {
    if (!review || review.keyMoments.length === 0) return;
    const next = review.keyMoments.find((p) => p > currentPly);
    selectPly(next ?? review.keyMoments[0]);
  };

  if (loadError) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-12 text-center space-y-4">
        <h1 className="text-xl font-extrabold text-white">{loadError}</h1>
        <Link
          href="/play/bots"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--accent-green)] text-white text-sm font-bold"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Play</span>
        </Link>
      </div>
    );
  }

  if (!game) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-16 flex flex-col items-center gap-3 text-[var(--text-secondary)]">
        <Loader2 className="w-8 h-8 animate-spin text-[var(--accent-green)]" />
        <p className="text-sm font-semibold">Loading match record...</p>
      </div>
    );
  }

  const displayedState =
    activeTab === 'analysis' && sandboxState
      ? sandboxState
      : retryActive && currentAnalysis
        ? fenToState(currentAnalysis.fenBefore)
        : states[Math.min(currentPly, states.length - 1)];

  const boardsWon = countBoardsWon(displayedState);

  const evalScoreCp =
    activeTab === 'analysis' && sandboxEval
      ? sandboxEval.scoreCp
      : currentAnalysis
        ? currentAnalysis.evalAfterCp
        : 0;
  const evalMate =
    activeTab === 'analysis' && sandboxEval
      ? sandboxEval.mateIn
      : currentAnalysis
        ? currentAnalysis.mateAfter
        : null;
  const evalWinPct =
    activeTab === 'analysis' && sandboxEval
      ? sandboxEval.winPctX
      : currentAnalysis
        ? currentAnalysis.winPctXAfter
        : 50;

  const canRetryThisMove = Boolean(
    activeTab === 'review' &&
      currentAnalysis &&
      (currentAnalysis.classification === 'inaccuracy' ||
        currentAnalysis.classification === 'mistake' ||
        currentAnalysis.classification === 'miss' ||
        currentAnalysis.classification === 'blunder') &&
      currentAnalysis.bestMove
  );

  const lastMoveToHighlight =
    activeTab === 'analysis'
      ? sandboxMoves.length > 0
        ? {
            board: sandboxMoves[sandboxMoves.length - 1].board,
            cell: sandboxMoves[sandboxMoves.length - 1].cell,
          }
        : currentPly > 0 && game.moves[currentPly - 1]
          ? { board: game.moves[currentPly - 1].board, cell: game.moves[currentPly - 1].cell }
          : null
      : retryActive
        ? null
        : currentPly > 0 && game.moves[currentPly - 1]
          ? { board: game.moves[currentPly - 1].board, cell: game.moves[currentPly - 1].cell }
          : null;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="p-2 rounded-lg bg-[var(--bg-panel)] hover:bg-[var(--bg-panel-elevated)] text-[var(--text-secondary)] hover:text-white border border-white/10"
            aria-label="Back to Home"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <Microscope className="w-5 h-5 text-[var(--accent-green)]" />
              <h1 className="text-lg sm:text-xl font-extrabold text-white">
                Game Review
              </h1>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {game.playerXName} ({game.playerXElo}) vs {game.playerOName} ({game.playerOElo}) ·{' '}
              Result: <strong className="text-white">{game.result === 'draw' ? 'Draw' : `${game.result} Won`}</strong>
            </p>
          </div>
        </div>

        {/* Review vs Analysis Tabs */}
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--bg-sidebar)] border border-white/8">
          <button
            type="button"
            onClick={() => setActiveTab('review')}
            className={cn(
              'inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors',
              activeTab === 'review'
                ? 'bg-[var(--accent-green)] text-white'
                : 'text-[var(--text-secondary)] hover:text-white'
            )}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Game Review</span>
          </button>
          <button
            type="button"
            onClick={switchToAnalysis}
            className={cn(
              'inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors',
              activeTab === 'analysis'
                ? 'bg-[#5c8bb0] text-white'
                : 'text-[var(--text-secondary)] hover:text-white'
            )}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>Analysis</span>
          </button>
        </div>
      </div>

      {/* Main Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Board + Eval Bar */}
        <div className="lg:col-span-7 flex flex-col gap-3">
          <PlayerBanner
            name={game.playerOName}
            elo={game.playerOElo}
            side="O"
            boardsWon={boardsWon.O}
            isTurn={displayedState.turn === -1 && displayedState.status === 'playing'}
            isBot={Boolean(game.botId)}
            botId={game.botId ?? undefined}
          />

          <div className="flex items-stretch gap-2.5 sm:gap-3 justify-center">
            <EvalBar
              scoreCp={evalScoreCp}
              mateIn={evalMate}
              winPctX={evalWinPct}
              orientation="X"
              className="min-h-[300px]"
            />

            <UltimateBoard
              state={displayedState}
              onCellClick={handleBoardClick}
              interactive={activeTab === 'analysis' || (retryActive && retryResult !== 'solved')}
              lastMove={lastMoveToHighlight}
              showRoutingHints={activeTab === 'analysis'}
              badgeOverlay={
                activeTab === 'review' && !retryActive && currentAnalysis
                  ? {
                      move: currentAnalysis.move,
                      classification: currentAnalysis.classification,
                    }
                  : null
              }
              bestMoveOverlay={
                activeTab === 'review' &&
                !retryActive &&
                currentAnalysis &&
                currentAnalysis.bestMove &&
                (currentAnalysis.bestMove.board !== currentAnalysis.move.board ||
                  currentAnalysis.bestMove.cell !== currentAnalysis.move.cell)
                  ? currentAnalysis.bestMove
                  : activeTab === 'analysis' && sandboxEval?.bestMove
                    ? sandboxEval.bestMove
                    : null
              }
              followUpSequence={
                activeTab === 'review' && showFollowUp && currentAnalysis
                  ? currentAnalysis.coach.followUpPv
                  : []
              }
              wrongMoveFlash={wrongFlash}
              className="flex-1 max-w-[540px]"
            />
          </div>

          <PlayerBanner
            name={game.playerXName}
            elo={game.playerXElo}
            side="X"
            boardsWon={boardsWon.X}
            isTurn={displayedState.turn === 1 && displayedState.status === 'playing'}
          />
        </div>

        {/* Right Review / Analysis Column */}
        <div className="lg:col-span-5 space-y-4">
          {progress && !review && (
            <div className="rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-5 space-y-3 shadow-lg">
              <div className="flex items-center justify-between text-sm font-bold text-white">
                <span className="flex items-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-[var(--accent-green)]" />
                  <span>Analyzing Game with Engine...</span>
                </span>
                <span className="font-mono-tabular text-xs text-[var(--accent-green)]">
                  {progress.current} / {progress.total}
                </span>
              </div>
              <div className="h-2.5 rounded-full bg-[var(--bg-sidebar)] overflow-hidden">
                <div
                  className="h-full bg-[var(--accent-green)] transition-all duration-150"
                  style={{
                    width: `${progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0}%`,
                  }}
                />
              </div>
            </div>
          )}

          {activeTab === 'review' && review && (
            <>
              {/* Retry Mistake Banner */}
              {retryActive && currentAnalysis && (
                <div className="rounded-xl bg-[#f5b642]/15 border border-[#f5b642]/45 p-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 text-xs">
                    {retryResult === 'solved' ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 text-[var(--accent-green)] shrink-0" />
                        <span className="font-bold text-[var(--accent-green)]">
                          Great find! {currentAnalysis.bestMoveNotation} was the engine’s top choice!
                        </span>
                      </>
                    ) : retryResult === 'wrong' ? (
                      <>
                        <XCircle className="w-4 h-4 text-[#ff6b6b] shrink-0" />
                        <span className="font-semibold text-[#ff8785]">
                          Not the best move — try another square in that board!
                        </span>
                      </>
                    ) : (
                      <span className="font-semibold text-[#f5b642]">
                        Retry Mode: Click the Best Move for {currentAnalysis.player} instead of {currentAnalysis.notation}.
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Virtual Coach Panel */}
              <CoachPanel
                insight={currentAnalysis?.coach ?? null}
                classification={currentAnalysis?.classification ?? null}
                showFollowUp={showFollowUp}
                onToggleFollowUp={() => setShowFollowUp((s) => !s)}
                canRetry={canRetryThisMove}
                retryActive={retryActive}
                onRetryMistake={() => {
                  setRetryActive((prev) => !prev);
                  setRetryResult('pending');
                  setShowFollowUp(false);
                }}
              />

              {/* Eval Graph */}
              <EvalGraph
                moves={review.moves}
                currentPly={currentPly}
                onSelectPly={selectPly}
              />

              {/* Key Moments Jump */}
              {review.keyMoments.length > 0 && (
                <button
                  type="button"
                  onClick={jumpNextKeyMoment}
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[var(--accent-green)] hover:bg-[var(--accent-green-hover)] text-white text-xs font-extrabold cursor-pointer transition-colors shadow-md"
                >
                  <FastForward className="w-4 h-4" />
                  <span>
                    Next Key Moment ({review.keyMoments.length} turning points)
                  </span>
                </button>
              )}

              {/* Move List */}
              <MoveList
                moves={game.moves}
                analyses={review.moves}
                currentPly={currentPly}
                onSelectPly={selectPly}
              />

              {/* Accuracy & Breakdown Card */}
              <div className="rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-4 space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl bg-[var(--bg-sidebar)] p-3 border border-[var(--color-x)]/30 text-center">
                    <div className="text-[11px] font-bold text-[var(--color-x)] uppercase">
                      X Accuracy
                    </div>
                    <div className="font-mono-tabular text-2xl font-black text-white mt-0.5">
                      {review.accuracyX.toFixed(1)}%
                    </div>
                    <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                      Perf Elo: {review.estimatedEloX}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--bg-sidebar)] p-3 border border-[var(--color-o)]/30 text-center">
                    <div className="text-[11px] font-bold text-[var(--color-o)] uppercase">
                      O Accuracy
                    </div>
                    <div className="font-mono-tabular text-2xl font-black text-white mt-0.5">
                      {review.accuracyO.toFixed(1)}%
                    </div>
                    <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                      Perf Elo: {review.estimatedEloO}
                    </div>
                  </div>
                </div>

                {/* Move Classifications Table */}
                <div className="divide-y divide-white/6 text-xs">
                  {SUMMARY_ORDER.map((cls) => {
                    const countX = review.summaryX[cls];
                    const countO = review.summaryO[cls];
                    if (countX === 0 && countO === 0) return null;
                    const meta = CLASSIFICATION_META[cls];
                    return (
                      <div key={cls} className="py-1.5 grid grid-cols-[1fr_3rem_3rem] items-center">
                        <div className="flex items-center gap-2">
                          <ClassificationIcon classification={cls} size="xs" />
                          <span className="font-semibold" style={{ color: meta.color }}>
                            {meta.label}
                          </span>
                        </div>
                        <span className="font-mono-tabular text-center font-bold text-white">
                          {countX}
                        </span>
                        <span className="font-mono-tabular text-center font-bold text-white">
                          {countO}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {activeTab === 'analysis' && (
            <div className="space-y-4">
              <div className="rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-extrabold text-white">
                    Top Engine Lines (Multi-PV)
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      const base = states[Math.min(currentPly, states.length - 1)];
                      setSandboxState(base);
                      setSandboxMoves([]);
                    }}
                    className="text-xs font-bold text-[var(--accent-green)] hover:underline cursor-pointer"
                  >
                    Reset Variation
                  </button>
                </div>

                {sandboxEval && sandboxEval.lines.length > 0 ? (
                  <div className="space-y-2">
                    {sandboxEval.lines.map((line, i) => (
                      <button
                        key={line.notation}
                        type="button"
                        onClick={() => handleBoardClick(line.move)}
                        className="w-full text-left rounded-xl bg-[var(--bg-sidebar)] hover:bg-[var(--bg-panel-elevated)] border border-white/8 px-3 py-2 flex items-center gap-3 cursor-pointer transition-colors"
                      >
                        <span
                          className={cn(
                            'font-mono-tabular text-xs font-extrabold px-2 py-0.5 rounded shrink-0',
                            line.scoreCp >= 0
                              ? 'bg-[var(--color-x-soft)] text-[var(--color-x)]'
                              : 'bg-[var(--color-o-soft)] text-[var(--color-o)]'
                          )}
                        >
                          {formatEvalLabel(line.scoreCp, line.mateIn)}
                        </span>
                        <div className="min-w-0 flex-1 font-mono-tabular text-xs text-[var(--text-secondary)] truncate">
                          <strong className="text-white mr-1.5">#{i + 1}</strong>
                          {line.pv.map((m) => formatMove(m)).join('  ')}
                        </div>
                        <span className="text-[10px] font-mono-tabular text-[var(--text-muted)]">
                          d{line.depth}
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="py-4 text-center text-xs text-[var(--text-muted)]">
                    Game finished or evaluating position...
                  </div>
                )}
              </div>

              <MoveList
                moves={game.moves}
                analyses={review?.moves}
                currentPly={currentPly}
                onSelectPly={selectPly}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
