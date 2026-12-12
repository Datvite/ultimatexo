'use client';

import React, { useEffect } from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { MoveAnalysis, RecordedMove } from '@/engine/types';
import { cn } from '@/lib/utils';
import { ClassificationIcon } from './ClassificationBadge';

export function MoveList({
  moves,
  analyses,
  currentPly,
  onSelectPly,
  enableKeyboard = true,
  className,
}: {
  moves: RecordedMove[];
  analyses?: MoveAnalysis[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
  enableKeyboard?: boolean;
  className?: string;
}) {
  useEffect(() => {
    if (!enableKeyboard) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onSelectPly(Math.max(0, currentPly - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onSelectPly(Math.min(moves.length, currentPly + 1));
      } else if (e.key === 'Home') {
        e.preventDefault();
        onSelectPly(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        onSelectPly(moves.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enableKeyboard, currentPly, moves.length, onSelectPly]);

  // Pair moves into turns: (1: X, O), (2: X, O), ...
  const rows: { turnNumber: number; x?: RecordedMove; o?: RecordedMove }[] = [];
  for (let i = 0; i < moves.length; i += 2) {
    rows.push({
      turnNumber: Math.floor(i / 2) + 1,
      x: moves[i],
      o: moves[i + 1],
    });
  }

  const getAnalysis = (ply: number) => analyses?.find((a) => a.ply === ply);

  return (
    <div
      className={cn(
        'flex flex-col rounded-xl bg-[var(--bg-panel)] border border-white/10 overflow-hidden',
        className
      )}
    >
      <div className="px-3.5 py-2.5 border-b border-white/8 flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
        <span>Move List</span>
        <span className="font-mono-tabular text-[11px]">{moves.length} plies</span>
      </div>

      <div className="flex-1 overflow-y-auto max-h-60 sm:max-h-72 p-1.5 space-y-0.5">
        {rows.length === 0 ? (
          <div className="py-8 text-center text-xs text-[var(--text-muted)]">
            No moves played yet.
          </div>
        ) : (
          rows.map((row) => {
            const xAnalysis = row.x ? getAnalysis(row.x.ply) : undefined;
            const oAnalysis = row.o ? getAnalysis(row.o.ply) : undefined;

            return (
              <div
                key={row.turnNumber}
                className="grid grid-cols-[2.2rem_1fr_1fr] items-center gap-1 text-xs rounded-md"
              >
                <span className="font-mono-tabular text-[11px] text-[var(--text-muted)] text-center py-1">
                  {row.turnNumber}.
                </span>

                {row.x ? (
                  <button
                    type="button"
                    onClick={() => onSelectPly(row.x!.ply)}
                    className={cn(
                      'flex items-center justify-between gap-1.5 px-2 py-1 rounded text-left font-mono-tabular font-semibold cursor-pointer transition-colors',
                      currentPly === row.x.ply
                        ? 'bg-[var(--accent-green-dim)] text-white ring-1 ring-[var(--accent-green)]/50'
                        : 'text-[var(--text-primary)] hover:bg-white/6'
                    )}
                  >
                    <span>{row.x.notation}</span>
                    {xAnalysis && (
                      <ClassificationIcon classification={xAnalysis.classification} size="xs" />
                    )}
                  </button>
                ) : (
                  <span />
                )}

                {row.o ? (
                  <button
                    type="button"
                    onClick={() => onSelectPly(row.o!.ply)}
                    className={cn(
                      'flex items-center justify-between gap-1.5 px-2 py-1 rounded text-left font-mono-tabular font-semibold cursor-pointer transition-colors',
                      currentPly === row.o.ply
                        ? 'bg-[var(--accent-green-dim)] text-white ring-1 ring-[var(--accent-green)]/50'
                        : 'text-[var(--text-primary)] hover:bg-white/6'
                    )}
                  >
                    <span>{row.o.notation}</span>
                    {oAnalysis && (
                      <ClassificationIcon classification={oAnalysis.classification} size="xs" />
                    )}
                  </button>
                ) : (
                  <span />
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Navigation controls */}
      <div className="grid grid-cols-4 gap-1 p-1.5 border-t border-white/8 bg-[var(--bg-sidebar)]">
        <button
          type="button"
          onClick={() => onSelectPly(0)}
          disabled={currentPly === 0}
          aria-label="First position"
          className="flex items-center justify-center py-2 rounded-md bg-[var(--bg-panel)] hover:bg-[var(--bg-panel-elevated)] text-[var(--text-secondary)] hover:text-white disabled:opacity-35 cursor-pointer"
        >
          <ChevronsLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onSelectPly(Math.max(0, currentPly - 1))}
          disabled={currentPly === 0}
          aria-label="Previous move"
          className="flex items-center justify-center py-2 rounded-md bg-[var(--bg-panel)] hover:bg-[var(--bg-panel-elevated)] text-[var(--text-secondary)] hover:text-white disabled:opacity-35 cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onSelectPly(Math.min(moves.length, currentPly + 1))}
          disabled={currentPly >= moves.length}
          aria-label="Next move"
          className="flex items-center justify-center py-2 rounded-md bg-[var(--bg-panel)] hover:bg-[var(--bg-panel-elevated)] text-[var(--text-secondary)] hover:text-white disabled:opacity-35 cursor-pointer"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onSelectPly(moves.length)}
          disabled={currentPly >= moves.length}
          aria-label="Latest move"
          className="flex items-center justify-center py-2 rounded-md bg-[var(--bg-panel)] hover:bg-[var(--bg-panel-elevated)] text-[var(--text-secondary)] hover:text-white disabled:opacity-35 cursor-pointer"
        >
          <ChevronsRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
