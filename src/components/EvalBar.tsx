'use client';

import { formatEvalLabel } from '@/engine/eval';
import { cn } from '@/lib/utils';

export function EvalBar({
  scoreCp,
  mateIn = null,
  winPctX,
  orientation = 'X',
  className,
}: {
  scoreCp: number;
  mateIn?: number | null;
  winPctX: number;
  orientation?: 'X' | 'O';
  className?: string;
}) {
  const clampedX = Math.max(3, Math.min(97, winPctX));
  const label = formatEvalLabel(scoreCp, mateIn);
  const xWinning = scoreCp >= 0;

  // Bottom color represents bottom player (orientation). By default X is at bottom.
  const bottomPct = orientation === 'X' ? clampedX : 100 - clampedX;
  const bottomIsX = orientation === 'X';

  return (
    <div
      className={cn(
        'relative w-7 sm:w-8 rounded-lg overflow-hidden border border-white/15 bg-[#1c1b18] flex flex-col justify-end select-none shrink-0 shadow-inner',
        className
      )}
      aria-label={`Position evaluation ${label}, X win probability ${Math.round(winPctX)}%`}
    >
      {/* Top portion (Opponent) */}
      <div
        className="w-full transition-all duration-300 ease-out flex items-start justify-center pt-1.5"
        style={{
          height: `${100 - bottomPct}%`,
          backgroundColor: bottomIsX ? '#253947' : '#4a2621',
        }}
      >
        {!xWinning && orientation === 'X' && (
          <span className="font-mono-tabular text-[10px] font-extrabold text-[#9cd4f5] leading-none">
            {label}
          </span>
        )}
        {xWinning && orientation === 'O' && (
          <span className="font-mono-tabular text-[10px] font-extrabold text-[#ffb5a8] leading-none">
            {label}
          </span>
        )}
      </div>

      {/* Bottom portion (Primary side) */}
      <div
        className="w-full transition-all duration-300 ease-out flex items-end justify-center pb-1.5"
        style={{
          height: `${bottomPct}%`,
          backgroundColor: bottomIsX ? '#e56b55' : '#5bb2e6',
        }}
      >
        {xWinning && orientation === 'X' && (
          <span className="font-mono-tabular text-[10px] font-extrabold text-white leading-none drop-shadow">
            {label}
          </span>
        )}
        {!xWinning && orientation === 'O' && (
          <span className="font-mono-tabular text-[10px] font-extrabold text-white leading-none drop-shadow">
            {label}
          </span>
        )}
      </div>
    </div>
  );
}
