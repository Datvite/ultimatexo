'use client';

import React, { useMemo, useState } from 'react';
import { formatBoard, formatMove } from '@/engine/notation';
import {
  FULL_BOARD_MASK,
  WIN_TABLE,
  getClosedMacroMask,
  getLocalBoardOutcome,
  getMacroWinLine,
  isLegalMove,
} from '@/engine/rules';
import { GameState, Move, MoveClassification } from '@/engine/types';
import { cn } from '@/lib/utils';
import { ClassificationIcon } from './ClassificationBadge';

export interface UltimateBoardProps {
  state: GameState;
  onCellClick?: (move: Move) => void;
  interactive?: boolean;
  lastMove?: Move | null;
  showRoutingHints?: boolean;
  badgeOverlay?: { move: Move; classification: MoveClassification } | null;
  bestMoveOverlay?: Move | null;
  followUpSequence?: Move[];
  hintBoard?: number | null;
  hintCell?: Move | null;
  wrongMoveFlash?: Move | null;
  compact?: boolean;
  className?: string;
}

const BOARD_COORDS_COL = ['A', 'B', 'C'] as const;
const BOARD_COORDS_ROW = ['1', '2', '3'] as const;

function PieceX({ className, strokeWidth = 3.6 }: { className?: string; strokeWidth?: number }) {
  return (
    <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
      <line
        x1="8"
        y1="8"
        x2="28"
        y2="28"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
      <line
        x1="28"
        y1="8"
        x2="8"
        y2="28"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
      />
    </svg>
  );
}

function PieceO({ className, strokeWidth = 3.6 }: { className?: string; strokeWidth?: number }) {
  return (
    <svg viewBox="0 0 36 36" className={className} aria-hidden="true">
      <circle
        cx="18"
        cy="18"
        r="10.5"
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
      />
    </svg>
  );
}

export function UltimateBoard({
  state,
  onCellClick,
  interactive = true,
  lastMove = null,
  showRoutingHints = true,
  badgeOverlay = null,
  bestMoveOverlay = null,
  followUpSequence = [],
  hintBoard = null,
  hintCell = null,
  wrongMoveFlash = null,
  compact = false,
  className,
}: UltimateBoardProps) {
  const [hovered, setHovered] = useState<Move | null>(null);

  const closedMask = getClosedMacroMask(state);
  const isFreeMoveState =
    state.status === 'playing' &&
    (state.activeBoard === -1 || (closedMask & (1 << state.activeBoard)) !== 0);

  const macroWinLine = useMemo(() => getMacroWinLine(state), [state]);

  // Determine routing destination of currently hovered move
  const hoverRouteInfo = useMemo(() => {
    if (!hovered || !interactive || state.status !== 'playing') return null;
    if (!isLegalMove(state, hovered)) return null;

    const b = hovered.board;
    const c = hovered.cell;
    const myLocal = state.turn === 1 ? state.localX[b] : state.localO[b];
    const oppLocal = state.turn === 1 ? state.localO[b] : state.localX[b];
    const nextLocal = myLocal | (1 << c);
    const closesBoard =
      WIN_TABLE[nextLocal] !== 0 || (nextLocal | oppLocal) === FULL_BOARD_MASK;
    const nextClosed = closedMask | (closesBoard ? 1 << b : 0);
    const grantsFreeMove = (nextClosed & (1 << c)) !== 0;

    return {
      targetBoard: c,
      grantsFreeMove,
    };
  }, [hovered, interactive, state, closedMask]);

  const winCoords = useMemo(() => {
    if (!macroWinLine) return null;
    const start = macroWinLine.cells[0];
    const end = macroWinLine.cells[2];
    const center = (idx: number) => ({
      x: ((idx % 3) * 2 + 1) * (100 / 6),
      y: (Math.floor(idx / 3) * 2 + 1) * (100 / 6),
    });
    return {
      p1: center(start),
      p2: center(end),
      winner: macroWinLine.winner,
    };
  }, [macroWinLine]);

  return (
    <div className={cn('relative select-none', className)}>
      {/* Status ribbon for Free Move */}
      {!compact && state.status === 'playing' && (
        <div className="mb-2 flex items-center justify-between text-xs min-h-[24px]">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full font-bold border',
                state.turn === 1
                  ? 'bg-[var(--color-x-soft)] text-[var(--color-x)] border-[var(--color-x)]/40'
                  : 'bg-[var(--color-o-soft)] text-[var(--color-o)] border-[var(--color-o)]/40'
              )}
            >
              {state.turn === 1 ? 'X to Move' : 'O to Move'}
            </span>

            {isFreeMoveState ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-bold bg-[#f5b642]/18 text-[#f5b642] border border-[#f5b642]/40">
                FREE MOVE — Any open board
              </span>
            ) : (
              <span className="text-[var(--text-secondary)] font-medium">
                Active board:{' '}
                <strong className="font-mono-tabular text-white">
                  {formatBoard(state.activeBoard)}
                </strong>
              </span>
            )}
          </div>

          {showRoutingHints && hoverRouteInfo && (
            <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-medium">
              {hoverRouteInfo.grantsFreeMove ? (
                <span className="px-2 py-0.5 rounded bg-[#e68a2e]/20 text-[#f5b642] border border-[#e68a2e]/40">
                  Sends opponent: FREE MOVE
                </span>
              ) : (
                <span className="text-[var(--text-muted)]">
                  Sends opponent →{' '}
                  <strong className="font-mono-tabular text-[var(--text-secondary)]">
                    {formatBoard(hoverRouteInfo.targetBoard)}
                  </strong>
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* Board Frame + Coordinate Labels */}
      <div className="relative rounded-xl bg-[var(--board-frame)] p-2 sm:p-3 border border-white/10 shadow-2xl">
        {/* Top Macro Columns A B C */}
        {!compact && (
          <div className="grid grid-cols-3 gap-2 sm:gap-2.5 pl-4 pb-1 text-[10px] font-mono-tabular font-bold text-[var(--text-muted)] text-center">
            {BOARD_COORDS_COL.map((col) => (
              <span key={col}>{col}</span>
            ))}
          </div>
        )}

        <div className="flex">
          {/* Left Macro Rows 1 2 3 */}
          {!compact && (
            <div className="grid grid-rows-3 gap-2 sm:gap-2.5 pr-1.5 text-[10px] font-mono-tabular font-bold text-[var(--text-muted)] items-center">
              {BOARD_COORDS_ROW.map((row) => (
                <span key={row}>{row}</span>
              ))}
            </div>
          )}

          {/* 3x3 Macro Grid */}
          <div className="relative flex-1 aspect-square grid grid-cols-3 grid-rows-3 gap-1.5 sm:gap-2.5">
            {Array.from({ length: 9 }, (_, b) => {
              const outcome = getLocalBoardOutcome(state, b);
              const isActiveTarget =
                state.status === 'playing' &&
                outcome === null &&
                (isFreeMoveState || state.activeBoard === b);
              const isHoverRouteDest =
                showRoutingHints &&
                hoverRouteInfo &&
                !hoverRouteInfo.grantsFreeMove &&
                hoverRouteInfo.targetBoard === b;
              const isHoverRouteWarn =
                showRoutingHints &&
                hoverRouteInfo &&
                hoverRouteInfo.grantsFreeMove &&
                hovered?.board === b;
              const isHintBoard = hintBoard === b;

              return (
                <div
                  key={b}
                  data-board={b}
                  className={cn(
                    'relative grid grid-cols-3 grid-rows-3 gap-[2px] sm:gap-[3px] p-1 sm:p-1.5 rounded-lg bg-[var(--board-sub-bg)] transition-all duration-150',
                    isActiveTarget &&
                      'ring-2 ring-[var(--board-active-ring)] shadow-[0_0_14px_var(--board-active-glow)]',
                    !isActiveTarget && state.status === 'playing' && outcome === null && 'opacity-75',
                    isHoverRouteDest && 'ring-2 ring-[#5c8bb0]',
                    isHoverRouteWarn && 'ring-2 ring-[#e68a2e]',
                    isHintBoard && 'ring-2 ring-[#f5b642] shadow-[0_0_16px_rgba(245,182,66,0.4)]'
                  )}
                >
                  {Array.from({ length: 9 }, (_, c) => {
                    const bit = 1 << c;
                    const hasX = (state.localX[b] & bit) !== 0;
                    const hasO = (state.localO[b] & bit) !== 0;
                    const legal = interactive && isLegalMove(state, { board: b, cell: c });
                    const isLast = lastMove?.board === b && lastMove?.cell === c;
                    const isHovered = hovered?.board === b && hovered?.cell === c;
                    const isBadge =
                      badgeOverlay && badgeOverlay.move.board === b && badgeOverlay.move.cell === c;
                    const isBest =
                      bestMoveOverlay && bestMoveOverlay.board === b && bestMoveOverlay.cell === c;
                    const isHintCell = hintCell && hintCell.board === b && hintCell.cell === c;
                    const isWrongFlash =
                      wrongMoveFlash && wrongMoveFlash.board === b && wrongMoveFlash.cell === c;
                    const followUpIdx = followUpSequence.findIndex(
                      (m) => m.board === b && m.cell === c
                    );

                    const checkerDark = (b + c) % 2 === 1;

                    return (
                      <button
                        key={c}
                        type="button"
                        disabled={!legal}
                        onClick={() => legal && onCellClick?.({ board: b, cell: c })}
                        onMouseEnter={() => legal && setHovered({ board: b, cell: c })}
                        onMouseLeave={() => setHovered((prev) => (prev?.board === b && prev?.cell === c ? null : prev))}
                        aria-label={`Square ${formatMove({ board: b, cell: c })}${hasX ? ' X' : hasO ? ' O' : ''}`}
                        className={cn(
                          'relative flex items-center justify-center rounded-[4px] transition-colors duration-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-white',
                          checkerDark ? 'bg-[var(--board-cell-dark)]' : 'bg-[var(--board-cell-light)]',
                          legal && 'cursor-pointer hover:bg-[var(--board-cell-hover)]',
                          !legal && 'cursor-default',
                          isLast && 'bg-[var(--board-last-move)]',
                          isBest && 'ring-2 ring-[#96bc4b] bg-[#96bc4b]/20',
                          isHintCell && 'ring-2 ring-[#f5b642] bg-[#f5b642]/25',
                          isWrongFlash && 'ring-2 ring-[#ca3431] bg-[#ca3431]/30'
                        )}
                      >
                        {hasX && (
                          <PieceX className="w-[74%] h-[74%] text-[var(--color-x)] animate-piece-pop" />
                        )}
                        {hasO && (
                          <PieceO className="w-[74%] h-[74%] text-[var(--color-o)] animate-piece-pop" />
                        )}
                        {!hasX && !hasO && legal && isHovered && (
                          state.turn === 1 ? (
                            <PieceX className="w-[68%] h-[68%] text-[var(--color-x)] opacity-40" />
                          ) : (
                            <PieceO className="w-[68%] h-[68%] text-[var(--color-o)] opacity-40" />
                          )
                        )}

                        {/* Follow-up PV numbered overlay */}
                        {followUpIdx !== -1 && (
                          <span
                            className={cn(
                              'absolute inset-1 rounded flex items-center justify-center font-mono-tabular font-black text-[11px] sm:text-xs shadow-md border border-white/30 z-10',
                              (state.turn === 1 ? followUpIdx % 2 === 0 : followUpIdx % 2 === 1)
                                ? 'bg-[var(--color-x)]/90 text-white'
                                : 'bg-[var(--color-o)]/90 text-white'
                            )}
                          >
                            {followUpIdx + 1}
                          </span>
                        )}

                        {/* Best move dot indicator when empty */}
                        {isBest && !hasX && !hasO && followUpIdx === -1 && (
                          <span className="w-2.5 h-2.5 rounded-full bg-[#96bc4b] shadow-[0_0_8px_#96bc4b]" />
                        )}

                        {/* Classification badge tucked at top-right */}
                        {isBadge && badgeOverlay && (
                          <span className="absolute -top-1.5 -right-1.5 z-20 pointer-events-none">
                            <ClassificationIcon classification={badgeOverlay.classification} size="xs" />
                          </span>
                        )}
                      </button>
                    );
                  })}

                  {/* Local Board Outcome Overlay */}
                  {outcome && (
                    <div
                      className={cn(
                        'pointer-events-none absolute inset-0 rounded-lg flex items-center justify-center backdrop-blur-[0.5px] z-10',
                        outcome === 'X' && 'bg-[#e56b55]/18 border border-[#e56b55]/45',
                        outcome === 'O' && 'bg-[#5bb2e6]/18 border border-[#5bb2e6]/45',
                        outcome === 'draw' && 'bg-black/35 border border-white/15'
                      )}
                    >
                      {outcome === 'X' && (
                        <PieceX className="w-[66%] h-[66%] text-[var(--color-x)] opacity-85 drop-shadow-md" strokeWidth={4.2} />
                      )}
                      {outcome === 'O' && (
                        <PieceO className="w-[66%] h-[66%] text-[var(--color-o)] opacity-85 drop-shadow-md" strokeWidth={4.2} />
                      )}
                      {outcome === 'draw' && (
                        <span className="px-2 py-0.5 rounded bg-black/70 text-[10px] font-bold uppercase tracking-widest text-[var(--text-secondary)]">
                          Tie
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Macro Winning Strike Line */}
            {winCoords && (
              <svg
                viewBox="0 0 100 100"
                className="pointer-events-none absolute inset-0 w-full h-full z-20"
                aria-hidden="true"
              >
                <line
                  x1={winCoords.p1.x}
                  y1={winCoords.p1.y}
                  x2={winCoords.p2.x}
                  y2={winCoords.p2.y}
                  stroke={winCoords.winner === 'X' ? '#e56b55' : '#5bb2e6'}
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  className="animate-win-line drop-shadow-[0_0_8px_rgba(0,0,0,0.85)]"
                />
              </svg>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
