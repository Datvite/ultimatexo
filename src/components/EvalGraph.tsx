'use client';

import { MoveAnalysis } from '@/engine/types';
import { cn } from '@/lib/utils';
import { CLASSIFICATION_META } from './ClassificationBadge';

export function EvalGraph({
  moves,
  currentPly,
  onSelectPly,
  className,
}: {
  moves: MoveAnalysis[];
  currentPly: number;
  onSelectPly: (ply: number) => void;
  className?: string;
}) {
  if (moves.length === 0) return null;

  const width = 400;
  const height = 84;
  const midY = height / 2;

  const points = [
    { ply: 0, pct: 50 },
    ...moves.map((m) => ({ ply: m.ply, pct: m.winPctXAfter })),
  ];

  const coords = points.map((pt, i) => {
    const x = points.length === 1 ? 0 : (i / (points.length - 1)) * width;
    const y = height - (Math.max(2, Math.min(98, pt.pct)) / 100) * height;
    return { x, y, ply: pt.ply };
  });

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${width} ${height} L 0 ${height} Z`;

  const activeCoord = coords[Math.min(currentPly, coords.length - 1)];

  return (
    <div
      className={cn(
        'rounded-xl bg-[var(--bg-sidebar)] border border-white/10 p-2.5 select-none',
        className
      )}
    >
      <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-1.5">
        <span>Advantage Graph</span>
        <span className="flex items-center gap-2">
          <span className="text-[var(--color-x)]">X Advantage</span>
          <span>·</span>
          <span className="text-[var(--color-o)]">O Advantage</span>
        </span>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-20 cursor-pointer overflow-visible rounded bg-[#1a1917]"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
          const targetPly = Math.round(ratio * moves.length);
          onSelectPly(targetPly);
        }}
      >
        {/* O dark blue top half */}
        <rect x="0" y="0" width={width} height={height} fill="#1f2d38" />

        {/* X coral fill area below curve */}
        <path d={areaPath} fill="#e56b55" fillOpacity="0.65" />

        {/* 50% Equal line */}
        <line
          x1="0"
          y1={midY}
          x2={width}
          y2={midY}
          stroke="rgba(255,255,255,0.2)"
          strokeDasharray="4 4"
          strokeWidth="1"
        />

        {/* Evaluation curve */}
        <path d={linePath} fill="none" stroke="#f1f0ee" strokeWidth="1.8" />

        {/* Key moment dots */}
        {moves.map((m) => {
          if (!m.isKeyMoment) return null;
          const pt = coords[m.ply];
          if (!pt) return null;
          const color = CLASSIFICATION_META[m.classification].color;
          return (
            <circle
              key={m.ply}
              cx={pt.x}
              cy={pt.y}
              r="3.2"
              fill={color}
              stroke="#181715"
              strokeWidth="1"
              onClick={(e) => {
                e.stopPropagation();
                onSelectPly(m.ply);
              }}
            />
          );
        })}

        {/* Current ply cursor */}
        {activeCoord && (
          <g>
            <line
              x1={activeCoord.x}
              y1="0"
              x2={activeCoord.x}
              y2={height}
              stroke="#81b64c"
              strokeWidth="1.6"
            />
            <circle
              cx={activeCoord.x}
              cy={activeCoord.y}
              r="4.2"
              fill="#81b64c"
              stroke="#ffffff"
              strokeWidth="1.4"
            />
          </g>
        )}
      </svg>
    </div>
  );
}
