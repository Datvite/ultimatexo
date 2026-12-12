'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Trophy } from 'lucide-react';
import { UserAvatar } from '@/components/BotAvatar';
import { cn } from '@/lib/utils';

const CATEGORIES = [
  { id: 'rapid', label: 'Rapid' },
  { id: 'blitz', label: 'Blitz' },
  { id: 'bullet', label: 'Bullet' },
  { id: 'bot', label: 'Bot Elo' },
  { id: 'puzzle', label: 'Puzzles' },
  { id: 'rush3', label: 'Rush 3m' },
  { id: 'rush5', label: 'Rush 5m' },
  { id: 'survival', label: 'Survival' },
] as const;

interface LeaderboardEntry {
  rank: number;
  id: string;
  username: string;
  isGuest: boolean;
  avatarColor: string;
  score: number;
  gamesCount: number;
  battleWins: number;
  battleLosses: number;
}

export default function LeaderboardPage() {
  const [category, setCategory] = useState<string>('bot');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    fetch(`/api/leaderboard?category=${encodeURIComponent(category)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d: { entries?: LeaderboardEntry[] }) => {
        setEntries(d.entries ?? []);
      })
      .finally(() => setLoading(false));
  }, [category]);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-5">
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-xl bg-[#f5b642]/20 border border-[#f5b642]/40 flex items-center justify-center text-[#f5b642]">
          <Trophy className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-2xl font-extrabold text-white">Global Leaderboard</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Top UltimateXO competitors across Elo ratings and Puzzle Rush records
          </p>
        </div>
      </div>

      {/* Category Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1.5 rounded-xl bg-[var(--bg-sidebar)] border border-white/8">
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => setCategory(c.id)}
            className={cn(
              'px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors',
              category === c.id
                ? 'bg-[var(--accent-green)] text-white'
                : 'text-[var(--text-secondary)] hover:text-white hover:bg-white/5'
            )}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Standings Table */}
      <div className="rounded-2xl bg-[var(--bg-panel)] border border-white/10 overflow-hidden shadow-xl">
        <div className="grid grid-cols-[3.5rem_1fr_6rem_6rem] px-4 py-3 border-b border-white/8 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
          <span>Rank</span>
          <span>Player</span>
          <span className="text-right">Score</span>
          <span className="text-right">Activity</span>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)]">Loading rankings...</div>
        ) : entries.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)]">
            No players ranked yet. Play a match to enter the leaderboard!
          </div>
        ) : (
          <div className="divide-y divide-white/6">
            {entries.map((row) => (
              <Link
                key={row.id}
                href={`/profile/${encodeURIComponent(row.username)}`}
                className="grid grid-cols-[3.5rem_1fr_6rem_6rem] items-center px-4 py-3 hover:bg-white/4 transition-colors"
              >
                <span
                  className={cn(
                    'font-mono-tabular text-sm font-black',
                    row.rank === 1
                      ? 'text-[#f5b642]'
                      : row.rank === 2
                        ? 'text-[#cbd5e1]'
                        : row.rank === 3
                          ? 'text-[#e68a2e]'
                          : 'text-[var(--text-muted)]'
                  )}
                >
                  #{row.rank}
                </span>

                <div className="flex items-center gap-2.5 min-w-0">
                  <UserAvatar username={row.username} color={row.avatarColor} size={30} />
                  <span className="font-bold text-sm text-white truncate">{row.username}</span>
                </div>

                <span className="font-mono-tabular text-sm font-extrabold text-[var(--accent-green)] text-right">
                  {row.score}
                </span>

                <span className="font-mono-tabular text-xs text-[var(--text-secondary)] text-right">
                  {row.gamesCount}
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
