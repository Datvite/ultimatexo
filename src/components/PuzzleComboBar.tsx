'use client';

import React from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Layers,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { formatEvalLabel } from '@/engine/eval';
import { formatMove } from '@/engine/notation';
import { PuzzleRecord } from '@/engine/types';
import { cn } from '@/lib/utils';

export function getComboBadgeLabel(playerMoveCount: number): string {
  if (playerMoveCount <= 1) return '1-Move Strike';
  if (playerMoveCount === 2) return '2-Move Combo';
  if (playerMoveCount === 3) return '3-Move Combo';
  if (playerMoveCount === 4) return '4-Move Master';
  return `${playerMoveCount}-Move GM`;
}

export function PuzzleComboBar({
  puzzle,
  stepIdx,
  solved,
  replayPly,
  onReplayStep,
  compact = false,
  className,
}: {
  puzzle: PuzzleRecord;
  stepIdx: number;
  solved: boolean;
  replayPly?: number;
  onReplayStep?: (ply: number) => void;
  compact?: boolean;
  className?: string;
}) {
  const totalPlayerMoves = puzzle.playerMoveCount || Math.ceil(puzzle.solutionMoves.length / 2);
  const completedPlayerMoves = solved
    ? totalPlayerMoves
    : Math.min(totalPlayerMoves, Math.floor(stepIdx / 2));

  const visibleMoves = solved
    ? puzzle.solutionMoves
    : puzzle.solutionMoves.slice(0, stepIdx);

  const isXTurnStart = puzzle.fen.trim().split(/\s+/)[1] === 'X';
  const moverSign = isXTurnStart ? 1 : -1;
  const sideEvalBefore = puzzle.evalBeforeCp * moverSign;
  const sideEvalAfter = puzzle.evalAfterCp * moverSign;
  const gained = sideEvalAfter - sideEvalBefore;

  return (
    <div
      className={cn(
        'rounded-xl bg-[var(--bg-sidebar)] border border-white/10 p-3 space-y-2.5',
        className
      )}
    >
      {/* Top badges + step dots */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span
            className={cn(
              'inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-extrabold border',
              totalPlayerMoves >= 4
                ? 'bg-[#a855f7]/20 text-[#d8b4fe] border-[#a855f7]/40'
                : totalPlayerMoves === 3
                  ? 'bg-[#e68a2e]/20 text-[#fdba74] border-[#e68a2e]/40'
                  : 'bg-[#5c8bb0]/20 text-[#93c5fd] border-[#5c8bb0]/40'
            )}
          >
            <Layers className="w-3 h-3" />
            <span>{getComboBadgeLabel(totalPlayerMoves)}</span>
          </span>

          {puzzle.isHorizonTrap && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-extrabold bg-[#ca3431]/20 text-[#fca5a5] border border-[#ca3431]/40">
              <AlertTriangle className="w-3 h-3" />
              <span>Horizon Trap</span>
            </span>
          )}
        </div>

        {/* Step dots */}
        <div className="flex items-center gap-1.5" aria-label={`Move ${Math.min(totalPlayerMoves, completedPlayerMoves + (solved ? 0 : 1))} of ${totalPlayerMoves}`}>
          <span className="text-[11px] font-mono-tabular font-bold text-[var(--text-secondary)] mr-1">
            {solved
              ? `${totalPlayerMoves}/${totalPlayerMoves}`
              : `Move ${Math.min(totalPlayerMoves, completedPlayerMoves + 1)}/${totalPlayerMoves}`}
          </span>
          {Array.from({ length: totalPlayerMoves }, (_, i) => {
            const done = i < completedPlayerMoves;
            const active = !solved && i === completedPlayerMoves;
            return (
              <span
                key={i}
                className={cn(
                  'w-2.5 h-2.5 rounded-full transition-all',
                  done
                    ? 'bg-[var(--accent-green)]'
                    : active
                      ? 'bg-[#f5b642] ring-2 ring-[#f5b642]/40 animate-pulse'
                      : 'bg-white/15'
                )}
              />
            );
          })}
        </div>
      </div>

      {/* Played move notation trail */}
      {!compact && visibleMoves.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono-tabular">
          {visibleMoves.map((m, idx) => {
            const isPlayerMove = idx % 2 === 0;
            const isReplayActive = solved && replayPly !== undefined && idx === replayPly - 1;
            return (
              <button
                key={`${idx}-${m.board}-${m.cell}`}
                type="button"
                disabled={!solved || !onReplayStep}
                onClick={() => solved && onReplayStep?.(idx + 1)}
                className={cn(
                  'px-2 py-0.5 rounded border transition-colors',
                  isReplayActive
                    ? 'bg-[var(--accent-green)] text-white border-[var(--accent-green)] font-bold'
                    : isPlayerMove
                      ? 'bg-[var(--bg-panel)] text-white border-white/12'
                      : 'bg-black/25 text-[var(--text-muted)] border-white/6',
                  solved && onReplayStep && 'cursor-pointer hover:border-white/30'
                )}
              >
                {isPlayerMove ? `${Math.floor(idx / 2) + 1}. ` : ''}
                {formatMove(m)}
              </button>
            );
          })}
        </div>
      )}

      {/* Post-solve Advantage Secured + Replay */}
      {solved && !compact && (
        <div className="pt-2 border-t border-white/8 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            <TrendingUp className="w-4 h-4 text-[var(--accent-green)] shrink-0" />
            <span className="text-[var(--text-secondary)]">
              Eval:{' '}
              <strong className="font-mono-tabular text-white">
                {formatEvalLabel(puzzle.evalBeforeCp)} → {formatEvalLabel(puzzle.evalAfterCp)}
              </strong>
              {gained >= 100 && (
                <span className="ml-1.5 text-[var(--accent-green)] font-bold">
                  (+{(gained / 100).toFixed(1)} swing)
                </span>
              )}
            </span>
          </div>

          {onReplayStep && replayPly !== undefined && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={replayPly <= 0}
                onClick={() => onReplayStep(Math.max(0, replayPly - 1))}
                aria-label="Previous solution step"
                className="p-1.5 rounded bg-[var(--bg-panel)] hover:bg-[var(--bg-panel-elevated)] text-white disabled:opacity-35 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="text-[10px] font-mono-tabular text-[var(--text-muted)] px-1">
                {replayPly}/{puzzle.solutionMoves.length}
              </span>
              <button
                type="button"
                disabled={replayPly >= puzzle.solutionMoves.length}
                onClick={() =>
                  onReplayStep(Math.min(puzzle.solutionMoves.length, replayPly + 1))
                }
                aria-label="Next solution step"
                className="p-1.5 rounded bg-[var(--bg-panel)] hover:bg-[var(--bg-panel-elevated)] text-white disabled:opacity-35 cursor-pointer"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Subtle instructional cue during multi-move */}
      {!solved && totalPlayerMoves >= 2 && stepIdx > 0 && stepIdx % 2 === 0 && (
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--accent-green)]">
          <Sparkles className="w-3.5 h-3.5 shrink-0" />
          <span>
            Good move! Find move {completedPlayerMoves + 1} of {totalPlayerMoves} to maximize your advantage.
          </span>
        </div>
      )}
    </div>
  );
}
