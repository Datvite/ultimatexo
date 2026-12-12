'use client';

import { cn } from '@/lib/utils';

export function RatingChart({
  points,
  accentColor = '#81b64c',
  className,
}: {
  points: { rating: number; delta: number; createdAt: number }[];
  accentColor?: string;
  className?: string;
}) {
  if (!points || points.length === 0) {
    return (
      <div className="h-40 flex items-center justify-center text-xs text-[var(--text-muted)]">
        No rating history recorded yet.
      </div>
    );
  }

  const normalized =
    points.length === 1
      ? [points[0], { ...points[0], createdAt: points[0].createdAt + 1 }]
      : points;

  const ratings = normalized.map((p) => p.rating);
  const minR = Math.min(...ratings) - 40;
  const maxR = Math.max(...ratings) + 40;
  const range = Math.max(80, maxR - minR);

  const w = 480;
  const h = 150;
  const padX = 10;
  const padY = 14;

  const coords = normalized.map((p, i) => {
    const x = padX + (i / (normalized.length - 1)) * (w - padX * 2);
    const y = h - padY - ((p.rating - minR) / range) * (h - padY * 2);
    return { x, y, rating: p.rating };
  });

  const linePath = coords
    .map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${h - padY} L ${coords[0].x.toFixed(1)} ${h - padY} Z`;

  return (
    <div className={cn('w-full', className)}>
      <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-40 overflow-visible">
        <defs>
          <linearGradient id="elo-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={accentColor} stopOpacity="0.35" />
            <stop offset="100%" stopColor={accentColor} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <line
          x1={padX}
          y1={h / 2}
          x2={w - padX}
          y2={h / 2}
          stroke="rgba(255,255,255,0.08)"
          strokeDasharray="4 4"
        />
        <path d={areaPath} fill="url(#elo-area)" />
        <path
          d={linePath}
          fill="none"
          stroke={accentColor}
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {coords.map((c, idx) => (
          <circle
            key={idx}
            cx={c.x}
            cy={c.y}
            r={idx === coords.length - 1 ? 4.5 : 2.5}
            fill={accentColor}
            stroke="#1e1c19"
            strokeWidth="1.2"
          />
        ))}
      </svg>
      <div className="flex justify-between text-[11px] font-mono-tabular text-[var(--text-muted)] px-1">
        <span>Start: {normalized[0].rating}</span>
        <span>Peak: {Math.max(...ratings)}</span>
        <span className="text-white font-bold">Current: {normalized[normalized.length - 1].rating}</span>
      </div>
    </div>
  );
}
