'use client';

import React, { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Check, Compass, Copy, RotateCcw, Undo2 } from 'lucide-react';
import { CoachPanel } from '@/components/CoachPanel';
import { EvalBar } from '@/components/EvalBar';
import { MoveList } from '@/components/MoveList';
import { soundFX } from '@/components/SoundEffects';
import { UltimateBoard } from '@/components/UltimateBoard';
import { generateCoachInsight } from '@/engine/coach';
import { formatEvalLabel, scoreToWinPctX } from '@/engine/eval';
import { fenToState, formatMove, stateToFen } from '@/engine/notation';
import { applyMove, createInitialState } from '@/engine/rules';
import { CoachInsight, EvalResult, GameState, Move, RecordedMove } from '@/engine/types';
import { engineClient } from '@/lib/engineClient';
import { cn } from '@/lib/utils';

function AnalysisSandboxInner() {
  const searchParams = useSearchParams();
  const initialFenParam = searchParams.get('fen');

  const [history, setHistory] = useState<{ state: GameState; move: RecordedMove | null }[]>(() => {
    if (initialFenParam) {
      try {
        return [{ state: fenToState(initialFenParam), move: null }];
      } catch {
        // fallback
      }
    }
    return [{ state: createInitialState(), move: null }];
  });

  const [viewIndex, setViewIndex] = useState<number>(0);
  const [evalRes, setEvalRes] = useState<EvalResult>({
    scoreCp: 0,
    mateIn: null,
    winPctX: 50,
    bestMove: null,
    pv: [],
    depth: 0,
    nodes: 0,
    lines: [],
  });
  const [coachInsight, setCoachInsight] = useState<CoachInsight | null>(null);
  const [showFollowUp, setShowFollowUp] = useState(false);
  const [fenInput, setFenInput] = useState('');
  const [fenError, setFenError] = useState<string | null>(null);
  const [copiedFen, setCopiedFen] = useState(false);

  const currentEntry = history[Math.min(viewIndex, history.length - 1)];
  const currentState = currentEntry.state;
  const currentFen = stateToFen(currentState);
  const recordedMoves = history
    .slice(1)
    .map((h) => h.move)
    .filter((m): m is RecordedMove => Boolean(m));

  useEffect(() => {
    setFenInput(currentFen);
    let cancelled = false;
    engineClient
      .evaluate(currentFen, { maxDepth: 6, maxTimeMs: 220, multiPV: 3 })
      .then((res) => {
        if (!cancelled) setEvalRes(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentFen]);

  const handlePlayMove = async (move: Move) => {
    if (currentState.status !== 'playing') return;
    const prevState = currentState;
    const prevEval = evalRes;
    const nextState = applyMove(prevState, move);
    const sym = prevState.turn === 1 ? 'X' : 'O';

    const nextMove: RecordedMove = {
      board: move.board,
      cell: move.cell,
      ply: viewIndex + 1,
      player: sym,
      notation: formatMove(move),
    };

    const sliced = history.slice(0, viewIndex + 1);
    const updated = [...sliced, { state: nextState, move: nextMove }];
    setHistory(updated);
    setViewIndex(updated.length - 1);
    setShowFollowUp(false);
    soundFX.playMove();

    // Quick Coach insight for the move just played
    try {
      const afterEval = await engineClient.evaluate(stateToFen(nextState), {
        maxDepth: 5,
        maxTimeMs: 120,
        multiPV: 1,
      });
      const bestForMover = prevState.turn === 1 ? prevEval.winPctX : 100 - prevEval.winPctX;
      const playedForMover = prevState.turn === 1 ? afterEval.winPctX : 100 - afterEval.winPctX;
      const loss = Math.max(0, bestForMover - playedForMover);
      const cls =
        prevEval.bestMove &&
        prevEval.bestMove.board === move.board &&
        prevEval.bestMove.cell === move.cell
          ? 'best'
          : loss <= 3
            ? 'excellent'
            : loss <= 6
              ? 'good'
              : loss <= 12
                ? 'inaccuracy'
                : loss <= 22
                  ? 'mistake'
                  : 'blunder';

      const secondPct = prevEval.lines[1] ? prevEval.lines[1].winPctX : null;
      const secondForMover =
        secondPct !== null ? (prevState.turn === 1 ? secondPct : 100 - secondPct) : null;
      const gap = secondForMover !== null ? Math.max(0, bestForMover - secondForMover) : 0;

      setCoachInsight(
        generateCoachInsight({
          stateBefore: prevState,
          stateAfter: nextState,
          playedMove: move,
          bestMove: prevEval.bestMove,
          classification: cls,
          winPctLoss: loss,
          prevWinPctLoss: 0,
          secondBestGapPct: gap,
          evalBeforeCp: prevEval.scoreCp,
          evalAfterCp: afterEval.scoreCp,
          mateAfter: afterEval.mateIn,
          bestMate: prevEval.mateIn,
          pvPlayed: afterEval.pv,
          pvBest: prevEval.pv,
        })
      );
    } catch {
      // ignore coach error
    }
  };

  const handleLoadFen = (e: React.FormEvent) => {
    e.preventDefault();
    setFenError(null);
    try {
      const parsed = fenToState(fenInput);
      setHistory([{ state: parsed, move: null }]);
      setViewIndex(0);
      setCoachInsight(null);
    } catch (err) {
      setFenError(err instanceof Error ? err.message : 'Invalid UTTT-FEN');
    }
  };

  const handleReset = () => {
    setHistory([{ state: createInitialState(), move: null }]);
    setViewIndex(0);
    setCoachInsight(null);
    setShowFollowUp(false);
  };

  const handleUndo = () => {
    if (viewIndex > 0) {
      setViewIndex(viewIndex - 1);
      setShowFollowUp(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Compass className="w-6 h-6 text-[#1baca6]" />
          <div>
            <h1 className="text-xl font-extrabold text-white">
              Analysis Board &amp; Engine Sandbox
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Live Alpha-Beta Multi-PV evaluation, Virtual Coach diagnostics, and UTTT-FEN explorer
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={viewIndex === 0}
            onClick={handleUndo}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--bg-panel)] hover:bg-[var(--bg-panel-elevated)] border border-white/10 text-xs font-bold text-white cursor-pointer disabled:opacity-40"
          >
            <Undo2 className="w-4 h-4" />
            <span>Step Back</span>
          </button>
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--bg-panel)] hover:bg-[var(--bg-panel-elevated)] border border-white/10 text-xs font-bold text-white cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Reset Board</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Eval Bar + Board */}
        <div className="lg:col-span-7 flex items-stretch gap-2.5 sm:gap-3 justify-center">
          <EvalBar
            scoreCp={evalRes.scoreCp}
            mateIn={evalRes.mateIn}
            winPctX={scoreToWinPctX(evalRes.scoreCp)}
            orientation="X"
            className="min-h-[300px]"
          />

          <UltimateBoard
            state={currentState}
            onCellClick={handlePlayMove}
            interactive={currentState.status === 'playing'}
            lastMove={
              currentEntry.move
                ? { board: currentEntry.move.board, cell: currentEntry.move.cell }
                : null
            }
            bestMoveOverlay={evalRes.bestMove}
            followUpSequence={showFollowUp && coachInsight ? coachInsight.followUpPv : []}
            showRoutingHints
            className="flex-1 max-w-[540px]"
          />
        </div>

        {/* Multi-PV + Coach + FEN */}
        <div className="lg:col-span-5 space-y-4">
          {/* Multi-PV Box */}
          <div className="rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-4 space-y-3 shadow-lg">
            <div className="flex items-center justify-between">
              <div className="text-sm font-extrabold text-white">
                Engine Multi-PV (Top 3 Lines)
              </div>
              <span className="font-mono-tabular text-[11px] text-[var(--text-muted)]">
                Depth {evalRes.depth} · {evalRes.nodes.toLocaleString()} nodes
              </span>
            </div>

            {evalRes.lines.length > 0 ? (
              <div className="space-y-2">
                {evalRes.lines.map((line, idx) => (
                  <button
                    key={line.notation}
                    type="button"
                    onClick={() => void handlePlayMove(line.move)}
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
                      <strong className="text-white mr-1.5">#{idx + 1}</strong>
                      {line.pv.map((m) => formatMove(m)).join('  ')}
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="py-3 text-center text-xs text-[var(--text-muted)]">
                Terminal position ({currentState.status.replace('_', ' ')}).
              </div>
            )}
          </div>

          <CoachPanel
            insight={coachInsight}
            showFollowUp={showFollowUp}
            onToggleFollowUp={() => setShowFollowUp((s) => !s)}
          />

          <MoveList
            moves={recordedMoves}
            currentPly={viewIndex}
            onSelectPly={(ply) => {
              setViewIndex(ply);
              setShowFollowUp(false);
            }}
          />

          {/* UTTT-FEN Import / Export */}
          <form
            onSubmit={handleLoadFen}
            className="rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-4 space-y-2"
          >
            <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              <span>UTTT-FEN Position</span>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(currentFen);
                  setCopiedFen(true);
                  setTimeout(() => setCopiedFen(false), 1500);
                }}
                className="inline-flex items-center gap-1 text-[var(--accent-green)] hover:underline cursor-pointer normal-case"
              >
                {copiedFen ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedFen ? 'Copied' : 'Copy FEN'}</span>
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={fenInput}
                onChange={(e) => setFenInput(e.target.value)}
                className="flex-1 rounded-lg bg-[var(--bg-sidebar)] border border-white/10 px-2.5 py-2 font-mono-tabular text-[11px] text-white focus:outline-none focus:ring-2 focus:ring-[var(--accent-green)]"
              />
              <button
                type="submit"
                className="px-3 py-2 rounded-lg bg-[var(--bg-panel-elevated)] hover:bg-[var(--bg-panel-hover)] text-white text-xs font-bold cursor-pointer"
              >
                Load
              </button>
            </div>
            {fenError && <p className="text-xs text-[#ff6b6b]">{fenError}</p>}
          </form>
        </div>
      </div>
    </div>
  );
}

export default function AnalysisPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-7xl mx-auto px-6 py-12 text-center text-sm text-[var(--text-muted)]">
          Loading Analysis Board...
        </div>
      }
    >
      <AnalysisSandboxInner />
    </Suspense>
  );
}
