'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Flame, Microscope, Swords, Trophy } from 'lucide-react';
import { UserAvatar } from '@/components/BotAvatar';
import { useAuth } from '@/components/providers';
import { RatingChart } from '@/components/RatingChart';
import { cn, formatRelativeTime } from '@/lib/utils';
import type { PublicUser } from '@/server/auth';

interface ProfileResponse {
  user: PublicUser;
  historyByCategory: Record<
    string,
    { rating: number; delta: number; createdAt: number }[]
  >;
  games: {
    id: string;
    mode: string;
    timeControl: string;
    playerXId: string | null;
    playerXName: string;
    playerXElo: number;
    playerOId: string | null;
    playerOName: string;
    playerOElo: number;
    result: 'X' | 'O' | 'draw';
    termination: string;
    eloDeltaX: number;
    eloDeltaO: number;
    accuracyX: number | null;
    accuracyO: number | null;
    createdAt: number;
  }[];
  puzzleRuns: {
    id: string;
    mode: string;
    score: number;
    strikes: number;
    opponentName: string | null;
    opponentScore: number | null;
    won: boolean | null;
    createdAt: number;
  }[];
}

export function ProfileView({ targetUsername }: { targetUsername: string }) {
  const { user: currentUser, setAuthModalOpen } = useAuth();
  const [data, setData] = useState<ProfileResponse | null>(null);
  const [chartCat, setChartCat] = useState<'bot' | 'rapid' | 'blitz' | 'bullet' | 'puzzle'>('bot');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    fetch(`/api/profile/${encodeURIComponent(targetUsername)}`, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error('Player not found');
        return (await res.json()) as ProfileResponse;
      })
      .then((d) => setData(d))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load profile'));
  }, [targetUsername]);

  if (error) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-12 text-center text-sm text-[#ff8785]">
        {error}
      </div>
    );
  }

  if (!data) {
    return (
      <div className="max-w-5xl mx-auto px-4 py-12 text-center text-xs text-[var(--text-muted)]">
        Loading player profile...
      </div>
    );
  }

  const profile = data.user;
  const isMe = currentUser?.id === profile.id;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-6 shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <UserAvatar username={profile.username} color={profile.avatarColor} size={64} />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-black text-white">{profile.username}</h1>
              {profile.isGuest && (
                <span className="px-2 py-0.5 rounded bg-white/10 text-[10px] font-bold uppercase text-[var(--text-secondary)]">
                  Guest
                </span>
              )}
            </div>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Joined {new Date(profile.createdAt).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })} ·{' '}
              {profile.puzzlesSolved} Puzzles Solved · {profile.battleWins}W-{profile.battleLosses}L Battle Record
            </p>
          </div>
        </div>

        {isMe && profile.isGuest && (
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="px-4 py-2.5 rounded-xl bg-[var(--accent-green)] hover:bg-[var(--accent-green-hover)] text-white text-xs font-extrabold cursor-pointer shadow-lg"
          >
            Claim Username &amp; Save Stats
          </button>
        )}
      </div>

      {/* Elo Rating Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {(
          [
            { id: 'bot', label: 'Bot Rating', elo: profile.eloBot, games: profile.gamesBot },
            { id: 'rapid', label: 'Rapid', elo: profile.eloRapid, games: profile.gamesRapid },
            { id: 'blitz', label: 'Blitz', elo: profile.eloBlitz, games: profile.gamesBlitz },
            { id: 'bullet', label: 'Bullet', elo: profile.eloBullet, games: profile.gamesBullet },
            { id: 'puzzle', label: 'Puzzles', elo: profile.eloPuzzle, games: profile.puzzlesAttempted },
          ] as const
        ).map((card) => (
          <button
            key={card.id}
            type="button"
            onClick={() => setChartCat(card.id)}
            className={cn(
              'rounded-2xl border p-4 text-left cursor-pointer transition-colors',
              chartCat === card.id
                ? 'bg-[var(--accent-green-dim)] border-[var(--accent-green)]'
                : 'bg-[var(--bg-panel)] border-white/10 hover:border-white/25'
            )}
          >
            <div className="text-[11px] font-bold uppercase text-[var(--text-muted)]">
              {card.label}
            </div>
            <div className="font-mono-tabular text-2xl font-black text-white mt-1">
              {card.elo}
            </div>
            <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              {card.games} {card.id === 'puzzle' ? 'attempts' : 'games'}
            </div>
          </button>
        ))}
      </div>

      {/* Rating History Chart + Rush Personal Bests */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-5 shadow-lg">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-extrabold text-white capitalize">
              {chartCat} Rating Progression
            </h2>
          </div>
          <RatingChart points={data.historyByCategory[chartCat] ?? []} />
        </div>

        <div className="lg:col-span-4 rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-5 shadow-lg space-y-3">
          <div className="flex items-center gap-2">
            <Flame className="w-4.5 h-4.5 text-[#e68a2e]" />
            <h2 className="text-sm font-extrabold text-white">Puzzle Records</h2>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between rounded-xl bg-[var(--bg-sidebar)] px-3.5 py-2.5">
              <span className="text-[var(--text-secondary)] font-semibold">Rush 3 Minutes</span>
              <span className="font-mono-tabular font-black text-white">{profile.rush3Best}</span>
            </div>
            <div className="flex justify-between rounded-xl bg-[var(--bg-sidebar)] px-3.5 py-2.5">
              <span className="text-[var(--text-secondary)] font-semibold">Rush 5 Minutes</span>
              <span className="font-mono-tabular font-black text-white">{profile.rush5Best}</span>
            </div>
            <div className="flex justify-between rounded-xl bg-[var(--bg-sidebar)] px-3.5 py-2.5">
              <span className="text-[var(--text-secondary)] font-semibold">Survival Mode</span>
              <span className="font-mono-tabular font-black text-white">{profile.survivalBest}</span>
            </div>
            <div className="flex justify-between rounded-xl bg-[var(--bg-sidebar)] px-3.5 py-2.5">
              <span className="text-[var(--text-secondary)] font-semibold">Puzzle Battles</span>
              <span className="font-mono-tabular font-black text-[#f5b642]">
                {profile.battleWins}W / {profile.battleLosses}L
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Game Archive */}
      <div className="rounded-2xl bg-[var(--bg-panel)] border border-white/10 overflow-hidden shadow-lg">
        <div className="px-5 py-3.5 border-b border-white/8 flex items-center gap-2">
          <Microscope className="w-4.5 h-4.5 text-[var(--accent-green)]" />
          <h2 className="text-sm font-extrabold text-white">Game Archive</h2>
        </div>

        {data.games.length === 0 ? (
          <div className="p-8 text-center text-xs text-[var(--text-muted)]">
            No completed games recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-white/6">
            {data.games.map((g) => {
              const isX = g.playerXId === profile.id;
              const won = (isX && g.result === 'X') || (!isX && g.result === 'O');
              const lost = (isX && g.result === 'O') || (!isX && g.result === 'X');
              const oppName = isX ? g.playerOName : g.playerXName;
              const oppElo = isX ? g.playerOElo : g.playerXElo;
              const delta = isX ? g.eloDeltaX : g.eloDeltaO;
              const acc = isX ? g.accuracyX : g.accuracyO;

              return (
                <div
                  key={g.id}
                  className="px-5 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-white/3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={cn(
                        'px-2 py-0.5 rounded text-[10px] font-black uppercase',
                        won
                          ? 'bg-[var(--accent-green-dim)] text-[var(--accent-green)]'
                          : lost
                            ? 'bg-[#ca3431]/20 text-[#ff6b6b]'
                            : 'bg-white/10 text-[var(--text-secondary)]'
                      )}
                    >
                      {won ? 'Win' : lost ? 'Loss' : 'Draw'}
                    </span>
                    <div>
                      <div className="text-xs sm:text-sm font-bold text-white">
                        vs {oppName}{' '}
                        <span className="font-mono-tabular text-xs text-[var(--text-muted)]">
                          ({oppElo})
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {g.mode} · {g.termination.replace('_', ' ')} · {formatRelativeTime(g.createdAt)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3">
                    {acc !== null && (
                      <span className="font-mono-tabular text-xs font-bold text-[var(--text-secondary)]">
                        {acc.toFixed(1)}% Acc
                      </span>
                    )}
                    {delta !== 0 && (
                      <span
                        className={cn(
                          'font-mono-tabular text-xs font-extrabold',
                          delta > 0 ? 'text-[var(--accent-green)]' : 'text-[#ff6b6b]'
                        )}
                      >
                        {delta > 0 ? `+${delta}` : delta}
                      </span>
                    )}
                    <Link
                      href={`/review/${g.id}`}
                      className="px-3 py-1.5 rounded-lg bg-[var(--bg-panel-elevated)] hover:bg-[var(--accent-green)] text-white text-xs font-bold transition-colors"
                    >
                      Game Review
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Recent Puzzle Rush / Battle Runs */}
      {data.puzzleRuns.length > 0 && (
        <div className="rounded-2xl bg-[var(--bg-panel)] border border-white/10 overflow-hidden shadow-lg">
          <div className="px-5 py-3.5 border-b border-white/8 flex items-center gap-2">
            <Trophy className="w-4.5 h-4.5 text-[#f5b642]" />
            <h2 className="text-sm font-extrabold text-white">Recent Rush &amp; Battle Runs</h2>
          </div>
          <div className="divide-y divide-white/6">
            {data.puzzleRuns.map((run) => (
              <div key={run.id} className="px-5 py-2.5 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2.5">
                  <Swords className="w-4 h-4 text-[#e68a2e]" />
                  <span className="font-bold text-white uppercase">{run.mode}</span>
                  {run.opponentName && (
                    <span className="text-[var(--text-secondary)]">
                      vs {run.opponentName} ({run.opponentScore})
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 font-mono-tabular">
                  <span className="font-black text-[var(--accent-green)]">Score {run.score}</span>
                  <span className="text-[var(--text-muted)]">{formatRelativeTime(run.createdAt)}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
