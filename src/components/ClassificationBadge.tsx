'use client';

import { BookOpen, Check, Star, X } from 'lucide-react';
import { MoveClassification } from '@/engine/types';
import { cn } from '@/lib/utils';

export const CLASSIFICATION_META: Record<
  MoveClassification,
  {
    label: string;
    symbol: string;
    color: string;
    bg: string;
    description: string;
  }
> = {
  brilliant: {
    label: 'Brilliant',
    symbol: '!!',
    color: '#1baca6',
    bg: 'rgba(27, 172, 166, 0.18)',
    description: 'A daring, hard-to-find sacrifice or winning tactical masterstroke',
  },
  great: {
    label: 'Great',
    symbol: '!',
    color: '#5c8bb0',
    bg: 'rgba(92, 139, 176, 0.18)',
    description: 'The only move that preserves or wins the advantage',
  },
  best: {
    label: 'Best',
    symbol: '★',
    color: '#96bc4b',
    bg: 'rgba(150, 188, 75, 0.18)',
    description: 'The top move recommended by the engine',
  },
  excellent: {
    label: 'Excellent',
    symbol: '✓',
    color: '#96bc4b',
    bg: 'rgba(150, 188, 75, 0.14)',
    description: 'Nearly optimal play, losing minimal advantage',
  },
  good: {
    label: 'Good',
    symbol: '•',
    color: '#95af8a',
    bg: 'rgba(149, 175, 138, 0.14)',
    description: 'A solid playable move',
  },
  book: {
    label: 'Book',
    symbol: 'BK',
    color: '#a88865',
    bg: 'rgba(168, 136, 101, 0.2)',
    description: 'Established Ultimate Tic-Tac-Toe opening theory',
  },
  inaccuracy: {
    label: 'Inaccuracy',
    symbol: '?!',
    color: '#f7c631',
    bg: 'rgba(247, 198, 49, 0.18)',
    description: 'Weakens your position slightly; a sharper line existed',
  },
  mistake: {
    label: 'Mistake',
    symbol: '?',
    color: '#e68a2e',
    bg: 'rgba(230, 138, 46, 0.18)',
    description: 'Surrenders significant macro control or advantage',
  },
  miss: {
    label: 'Miss',
    symbol: '✕',
    color: '#ff6b6b',
    bg: 'rgba(255, 107, 107, 0.18)',
    description: 'Missed a clear chance to punish your opponent’s error',
  },
  blunder: {
    label: 'Blunder',
    symbol: '??',
    color: '#ca3431',
    bg: 'rgba(202, 52, 49, 0.22)',
    description: 'A severe error that drops a won game or gifts a forced win',
  },
};

export function ClassificationIcon({
  classification,
  size = 'sm',
  className,
}: {
  classification: MoveClassification;
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}) {
  const meta = CLASSIFICATION_META[classification];
  const dims =
    size === 'xs'
      ? 'w-4 h-4 text-[9px]'
      : size === 'sm'
        ? 'w-5 h-5 text-[10px]'
        : 'w-7 h-7 text-xs';

  return (
    <span
      title={`${meta.label} — ${meta.description}`}
      style={{ backgroundColor: meta.color }}
      className={cn(
        'inline-flex items-center justify-center rounded-full font-extrabold text-white shadow-sm select-none shrink-0 leading-none tracking-tighter',
        dims,
        className
      )}
    >
      {classification === 'book' ? (
        <BookOpen className={size === 'xs' ? 'w-2.5 h-2.5' : size === 'sm' ? 'w-3 h-3' : 'w-4 h-4'} />
      ) : classification === 'best' ? (
        <Star className={cn('fill-current', size === 'xs' ? 'w-2.5 h-2.5' : size === 'sm' ? 'w-3 h-3' : 'w-4 h-4')} />
      ) : classification === 'excellent' ? (
        <Check className={size === 'xs' ? 'w-2.5 h-2.5' : size === 'sm' ? 'w-3 h-3' : 'w-4 h-4'} strokeWidth={3} />
      ) : classification === 'miss' ? (
        <X className={size === 'xs' ? 'w-2.5 h-2.5' : size === 'sm' ? 'w-3 h-3' : 'w-4 h-4'} strokeWidth={3} />
      ) : (
        meta.symbol
      )}
    </span>
  );
}

export function ClassificationPill({
  classification,
}: {
  classification: MoveClassification;
}) {
  const meta = CLASSIFICATION_META[classification];
  return (
    <span
      style={{ backgroundColor: meta.bg, color: meta.color, borderColor: `${meta.color}40` }}
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-bold"
    >
      <ClassificationIcon classification={classification} size="xs" />
      <span>{meta.label}</span>
    </span>
  );
}
