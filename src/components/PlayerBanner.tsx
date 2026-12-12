'use client';

import { Clock } from 'lucide-react';
import { cn, formatClock } from '@/lib/utils';
import { BotAvatar, UserAvatar } from './BotAvatar';

export function PlayerBanner({
  name,
  elo,
  side,
  boardsWon,
  isTurn,
  isBot = false,
  botId,
  avatarColor = '#81b64c',
  clockMs,
  eloDelta,
  thinkingText,
}: {
  name: string;
  elo: number;
  side: 'X' | 'O';
  boardsWon: number;
  isTurn: boolean;
  isBot?: boolean;
  botId?: string;
  avatarColor?: string;
  clockMs?: number | null;
  eloDelta?: number | null;
  thinkingText?: string | null;
}) {
  const isLowTime = clockMs !== null && clockMs !== undefined && clockMs > 0 && clockMs < 15_000;

  return (
    <div
      className={cn(
        'flex items-center justify-between gap-3 px-3 py-2 rounded-xl bg-[var(--bg-panel)] border transition-colors',
        isTurn ? 'border-[var(--accent-green)]/70 shadow-sm' : 'border-white/8'
      )}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        {isBot && botId ? (
          <BotAvatar botId={botId} size={38} />
        ) : (
          <UserAvatar username={name} color={avatarColor} size={38} />
        )}

        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className={cn(
                'inline-flex items-center justify-center w-4.5 h-4.5 rounded text-[11px] font-black',
                side === 'X'
                  ? 'bg-[var(--color-x-soft)] text-[var(--color-x)]'
                  : 'bg-[var(--color-o-soft)] text-[var(--color-o)]'
              )}
            >
              {side}
            </span>
            <span className="font-bold text-sm text-white truncate max-w-[160px] sm:max-w-[220px]">
              {name}
            </span>
            <span className="font-mono-tabular text-xs font-semibold text-[var(--text-muted)]">
              ({elo})
            </span>
            {eloDelta !== null && eloDelta !== undefined && eloDelta !== 0 && (
              <span
                className={cn(
                  'font-mono-tabular text-xs font-bold',
                  eloDelta > 0 ? 'text-[var(--accent-green)]' : 'text-[#ff6b6b]'
                )}
              >
                {eloDelta > 0 ? `+${eloDelta}` : eloDelta}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] mt-0.5">
            <span>
              Boards won: <strong className="font-mono-tabular text-white">{boardsWon}</strong>
            </span>
            {thinkingText && (
              <span className="text-[var(--accent-green)] font-medium animate-pulse">
                · {thinkingText}
              </span>
            )}
          </div>
        </div>
      </div>

      {clockMs !== null && clockMs !== undefined && (
        <div
          className={cn(
            'flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-mono-tabular font-extrabold text-sm sm:text-base border shrink-0',
            isTurn
              ? isLowTime
                ? 'bg-[#ca3431]/30 border-[#ca3431] text-[#ff8785]'
                : 'bg-white text-[#181715] border-white'
              : 'bg-[var(--bg-sidebar)] border-white/10 text-[var(--text-secondary)]'
          )}
        >
          <Clock className="w-3.5 h-3.5 opacity-75" />
          <span>{formatClock(clockMs)}</span>
        </div>
      )}
    </div>
  );
}
