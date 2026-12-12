'use client';

import { BOT_PROFILES } from '@/engine/bots';
import { cn } from '@/lib/utils';

export function BotAvatar({
  botId,
  size = 44,
  className,
}: {
  botId: string;
  size?: number;
  className?: string;
}) {
  const bot = BOT_PROFILES.find((b) => b.id === botId);
  const bg = bot?.accentColor ?? '#81b64c';
  const initials = (bot?.name ?? 'XO').slice(0, 2).toUpperCase();

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={cn('rounded-lg shrink-0 shadow-md border border-white/15', className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`grad-${botId}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={bg} stopOpacity="0.95" />
          <stop offset="100%" stopColor="#1b1a17" stopOpacity="0.95" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="10" fill={`url(#grad-${botId})`} />
      {/* Stylized robotic crown / tactical grid accent */}
      <rect x="14" y="18" width="36" height="28" rx="8" fill="#181715" fillOpacity="0.82" />
      <circle cx="25" cy="30" r="3.5" fill={bg} />
      <circle cx="39" cy="30" r="3.5" fill={bg} />
      <path d="M24 39 Q32 43 40 39" stroke="#f1f0ee" strokeWidth="2.4" fill="none" strokeLinecap="round" />
      <text
        x="32"
        y="12"
        textAnchor="middle"
        fill="#f1f0ee"
        fontSize="8.5"
        fontWeight="800"
        fontFamily="monospace"
      >
        {initials}
      </text>
    </svg>
  );
}

export function CoachAvatar({ size = 44, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className={cn('rounded-xl shrink-0 shadow-md border border-[#81b64c]/40', className)}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="coach-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#81b64c" />
          <stop offset="100%" stopColor="#2f5222" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="12" fill="url(#coach-grad)" />
      <circle cx="32" cy="27" r="11" fill="#f1f0ee" />
      <path d="M16 54 C16 42 48 42 48 54" fill="#f1f0ee" />
      {/* Glasses */}
      <rect x="23" y="23" width="7.5" height="5.5" rx="1.5" fill="none" stroke="#262421" strokeWidth="2" />
      <rect x="33.5" y="23" width="7.5" height="5.5" rx="1.5" fill="none" stroke="#262421" strokeWidth="2" />
      <line x1="30.5" y1="25.5" x2="33.5" y2="25.5" stroke="#262421" strokeWidth="2" />
    </svg>
  );
}

export function UserAvatar({
  username,
  color = '#81b64c',
  size = 36,
  className,
}: {
  username: string;
  color?: string;
  size?: number;
  className?: string;
}) {
  const initial = (username || 'P').replace(/^Guest_/, 'G').slice(0, 2).toUpperCase();
  return (
    <div
      style={{ width: size, height: size, backgroundColor: color }}
      className={cn(
        'rounded-lg flex items-center justify-center font-bold text-white shadow-sm border border-white/15 shrink-0 select-none',
        size >= 44 ? 'text-base' : 'text-xs',
        className
      )}
    >
      {initial}
    </div>
  );
}
