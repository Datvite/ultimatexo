'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Bot,
  Compass,
  Flame,
  Home,
  LogIn,
  LogOut,
  Palette,
  Puzzle,
  Swords,
  Trophy,
  User,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { BoardTheme } from '@/engine/types';
import { cn } from '@/lib/utils';
import { UserAvatar } from './BotAvatar';
import { useAuth, usePreferences } from './providers';

const NAV_ITEMS = [
  { href: '/', label: 'Home', icon: Home },
  { href: '/play', label: 'Play Online', icon: Swords },
  { href: '/play/bots', label: 'Play Bots', icon: Bot },
  { href: '/puzzles', label: 'Puzzles', icon: Puzzle },
  { href: '/puzzles/rush', label: 'Puzzle Rush', icon: Flame },
  { href: '/puzzles/battle', label: 'Puzzle Battle', icon: Swords },
  { href: '/analysis', label: 'Analysis', icon: Compass },
  { href: '/leaderboard', label: 'Leaderboard', icon: Trophy },
  { href: '/profile', label: 'Profile', icon: User },
];

const THEMES: { id: BoardTheme; label: string; swatch: string }[] = [
  { id: 'classic', label: 'Charcoal Classic', swatch: '#81b64c' },
  { id: 'tournament', label: 'Tournament Green', swatch: '#4a6e51' },
  { id: 'obsidian', label: 'Obsidian Blue', swatch: '#38bdf8' },
  { id: 'walnut', label: 'Warm Walnut', swatch: '#c28538' },
];

function AuthModal() {
  const { user, login, register, authModalOpen, setAuthModalOpen } = useAuth();
  const [tab, setTab] = useState<'register' | 'login'>('register');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (!authModalOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (tab === 'register') {
        await register(username, password);
      } else {
        await login(username, password);
      }
      setUsername('');
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
    >
      <div className="w-full max-w-md rounded-xl bg-[var(--bg-panel)] border border-white/10 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <h2 id="auth-modal-title" className="text-lg font-bold text-white">
            {tab === 'register'
              ? user?.isGuest
                ? 'Claim & Save Your Account'
                : 'Create UltimateXO Account'
              : 'Sign In to UltimateXO'}
          </h2>
          <button
            type="button"
            onClick={() => setAuthModalOpen(false)}
            className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-white hover:bg-white/10 cursor-pointer"
            aria-label="Close dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5">
          {user?.isGuest && tab === 'register' && (
            <div className="mb-4 rounded-lg bg-[var(--accent-green-dim)] border border-[#81b64c]/30 px-3.5 py-2.5 text-xs text-[#c7e6a3]">
              Creating a username upgrades your current Guest profile so you keep all your Elo ratings, games, and Puzzle Rush high scores.
            </div>
          )}

          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-[var(--bg-sidebar)] mb-4">
            <button
              type="button"
              onClick={() => {
                setTab('register');
                setError(null);
              }}
              className={cn(
                'py-2 text-sm font-semibold rounded-md cursor-pointer transition-colors',
                tab === 'register'
                  ? 'bg-[var(--bg-panel-elevated)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-white'
              )}
            >
              Sign Up
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setError(null);
              }}
              className={cn(
                'py-2 text-sm font-semibold rounded-md cursor-pointer transition-colors',
                tab === 'login'
                  ? 'bg-[var(--bg-panel-elevated)] text-white'
                  : 'text-[var(--text-secondary)] hover:text-white'
              )}
            >
              Log In
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label htmlFor="auth-username" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Username
              </label>
              <input
                id="auth-username"
                type="text"
                required
                minLength={3}
                maxLength={20}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Grandmaster_99"
                className="w-full rounded-lg bg-[var(--bg-sidebar)] border border-white/10 px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[var(--accent-green)]"
              />
            </div>
            <div>
              <label htmlFor="auth-password" className="block text-xs font-semibold text-[var(--text-secondary)] mb-1">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={4}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 4 characters"
                className="w-full rounded-lg bg-[var(--bg-sidebar)] border border-white/10 px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[var(--accent-green)]"
              />
            </div>

            {error && (
              <p className="text-xs font-medium text-[#ff6b6b] bg-[#ca3431]/15 border border-[#ca3431]/30 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-2.5 rounded-lg bg-[var(--accent-green)] hover:bg-[var(--accent-green-hover)] text-white font-bold text-sm shadow-lg cursor-pointer transition-colors disabled:opacity-60"
            >
              {submitting
                ? 'Please wait...'
                : tab === 'register'
                  ? 'Save Account'
                  : 'Sign In'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, logout, setAuthModalOpen } = useAuth();
  const { boardTheme, setBoardTheme, soundEnabled, setSoundEnabled } = usePreferences();
  const [themeOpen, setThemeOpen] = useState(false);

  const isNavActive = (href: string) => {
    if (href === '/') return pathname === '/';
    if (href === '/play') return pathname === '/play';
    if (href === '/puzzles') return pathname === '/puzzles';
    return pathname.startsWith(href);
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Desktop Chess.com-style Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-56 xl:w-60 shrink-0 bg-[var(--bg-sidebar)] border-r border-white/8 sticky top-0 h-screen select-none">
        <Link
          href="/"
          className="flex items-center gap-2.5 px-4 py-4 border-b border-white/8 hover:bg-white/5 transition-colors"
        >
          <div className="w-8 h-8 rounded-lg bg-[var(--accent-green)] flex items-center justify-center shadow-md">
            <span className="font-black text-white text-sm tracking-tighter">XO</span>
          </div>
          <div>
            <div className="font-extrabold text-base tracking-tight text-white leading-none">
              Ultimate<span className="text-[var(--accent-green)]">XO</span>
            </div>
            <div className="text-[10px] font-semibold uppercase tracking-widest text-[var(--text-muted)] mt-0.5">
              Tactical Arena
            </div>
          </div>
        </Link>

        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isNavActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-semibold transition-colors',
                  active
                    ? 'bg-[var(--bg-panel-elevated)] text-white shadow-xs border-l-3 border-[var(--accent-green)]'
                    : 'text-[var(--text-secondary)] hover:text-white hover:bg-white/5'
                )}
              >
                <Icon className={cn('w-4.5 h-4.5 shrink-0', active && 'text-[var(--accent-green)]')} />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        {/* Bottom controls & account */}
        <div className="p-3 border-t border-white/8 space-y-2.5">
          <div className="relative flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSoundEnabled(!soundEnabled)}
              className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[var(--bg-panel)] hover:bg-[var(--bg-panel-elevated)] text-xs font-semibold text-[var(--text-secondary)] hover:text-white cursor-pointer transition-colors"
              aria-label={soundEnabled ? 'Mute sound effects' : 'Unmute sound effects'}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span>{soundEnabled ? 'Sound On' : 'Muted'}</span>
            </button>

            <button
              type="button"
              onClick={() => setThemeOpen(!themeOpen)}
              className="flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[var(--bg-panel)] hover:bg-[var(--bg-panel-elevated)] text-xs font-semibold text-[var(--text-secondary)] hover:text-white cursor-pointer transition-colors"
              aria-label="Change board theme"
            >
              <Palette className="w-3.5 h-3.5" />
              <span>Theme</span>
            </button>

            {themeOpen && (
              <div className="absolute bottom-11 left-0 right-0 z-30 rounded-xl bg-[var(--bg-panel-elevated)] border border-white/12 shadow-2xl p-2 space-y-1">
                {THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setBoardTheme(t.id);
                      setThemeOpen(false);
                    }}
                    className={cn(
                      'w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs font-semibold text-left cursor-pointer',
                      boardTheme === t.id
                        ? 'bg-[var(--accent-green-dim)] text-white'
                        : 'text-[var(--text-secondary)] hover:bg-white/5 hover:text-white'
                    )}
                  >
                    <span
                      className="w-3 h-3 rounded-full shrink-0 border border-white/20"
                      style={{ backgroundColor: t.swatch }}
                    />
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {user && (
            <div className="rounded-lg bg-[var(--bg-panel)] p-2.5 border border-white/8">
              <div className="flex items-center gap-2.5">
                <UserAvatar username={user.username} color={user.avatarColor} size={32} />
                <div className="min-w-0 flex-1">
                  <Link
                    href="/profile"
                    className="block truncate text-xs font-bold text-white hover:underline"
                  >
                    {user.username}
                  </Link>
                  <div className="text-[11px] font-mono-tabular text-[var(--text-muted)]">
                    Bot {user.eloBot} · Puz {user.eloPuzzle}
                  </div>
                </div>
              </div>
              <div className="mt-2 flex gap-1.5">
                {user.isGuest ? (
                  <button
                    type="button"
                    onClick={() => setAuthModalOpen(true)}
                    className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-md bg-[var(--accent-green)] hover:bg-[var(--accent-green-hover)] text-white text-xs font-bold cursor-pointer transition-colors"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Sign Up / Log In</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void logout()}
                    className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-md bg-white/5 hover:bg-white/10 text-[var(--text-secondary)] hover:text-white text-xs font-semibold cursor-pointer transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Log Out</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Top Header */}
      <header className="lg:hidden flex items-center justify-between px-4 py-2.5 bg-[var(--bg-sidebar)] border-b border-white/8 sticky top-0 z-30">
        <Link href="/" className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-md bg-[var(--accent-green)] flex items-center justify-center">
            <span className="font-black text-white text-xs">XO</span>
          </div>
          <span className="font-extrabold text-base text-white">
            Ultimate<span className="text-[var(--accent-green)]">XO</span>
          </span>
        </Link>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSoundEnabled(!soundEnabled)}
            className="p-2 rounded-lg bg-[var(--bg-panel)] text-[var(--text-secondary)] hover:text-white cursor-pointer"
            aria-label={soundEnabled ? 'Mute sound' : 'Unmute sound'}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>
          {user?.isGuest ? (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="px-3 py-1.5 rounded-lg bg-[var(--accent-green)] text-white text-xs font-bold cursor-pointer"
            >
              Sign In
            </button>
          ) : user ? (
            <Link href="/profile" className="flex items-center gap-1.5">
              <UserAvatar username={user.username} color={user.avatarColor} size={28} />
            </Link>
          ) : null}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-w-0 pb-20 lg:pb-6">
        {children}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[var(--bg-sidebar)] border-t border-white/10 grid grid-cols-5 px-1 py-1.5"
        aria-label="Mobile navigation"
      >
        {[
          { href: '/', label: 'Home', icon: Home },
          { href: '/play/bots', label: 'Bots', icon: Bot },
          { href: '/play', label: 'Online', icon: Swords },
          { href: '/puzzles/rush', label: 'Rush', icon: Flame },
          { href: '/analysis', label: 'Analyze', icon: Compass },
        ].map((item) => {
          const Icon = item.icon;
          const active = isNavActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex flex-col items-center justify-center py-1 rounded-md text-[10px] font-semibold',
                active ? 'text-[var(--accent-green)]' : 'text-[var(--text-secondary)]'
              )}
            >
              <Icon className="w-4.5 h-4.5 mb-0.5" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </nav>

      <AuthModal />
    </div>
  );
}
