'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Bot,
  Check,
  Copy,
  Loader2,
  RotateCcw,
  Swords,
  Trophy,
  X,
} from 'lucide-react';
import { UserAvatar } from '@/components/BotAvatar';
import { useAuth } from '@/components/providers';
import { PuzzleComboBar } from '@/components/PuzzleComboBar';
import { soundFX } from '@/components/SoundEffects';
import { UltimateBoard } from '@/components/UltimateBoard';
import { fenToState } from '@/engine/notation';
import { applyMove } from '@/engine/rules';
import { GameState, Move, PuzzleRecord } from '@/engine/types';
import { cn, formatClock } from '@/lib/utils';
import type { BattleMatchRecord, BattlePlayerState } from '@/server/battleStore';

const QUEUE_FALLBACK_SEC = 5;

function getOrCreateClientId(): string {
  if (typeof window === 'undefined') return 'ssr_battle';
  const existing = sessionStorage.getItem('uxo_tab_client_id');
  if (existing) return existing;
  const fresh = `cli_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
  sessionStorage.setItem('uxo_tab_client_id', fresh);
  return fresh;
}

export default function PuzzleBattlePage() {
  const { refreshUser } = useAuth();
  const [clientId, setClientId] = useState<string>('cli_init');

  const [phase, setPhase] = useState<'lobby' | 'queued' | 'waiting_room' | 'playing' | 'summary'>('lobby');
  const [ticketId, setTicketId] = useState<string | null>(null);
  const [queueCountdown, setQueueCountdown] = useState(QUEUE_FALLBACK_SEC);
  const [roomCode, setRoomCode] = useState('');
  const [joinInput, setJoinInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Active battle state
  const [battleId, setBattleId] = useState<string | null>(null);
  const [yourRole, setYourRole] = useState<'A' | 'B'>('A');
  const [playerA, setPlayerA] = useState<BattlePlayerState | null>(null);
  const [playerB, setPlayerB] = useState<BattlePlayerState | null>(null);
  const [puzzles, setPuzzles] = useState<PuzzleRecord[]>([]);
  const [endsAt, setEndsAt] = useState<number>(0);
  const [remainingMs, setRemainingMs] = useState<number>(180_000);
  const [winnerId, setWinnerId] = useState<string | null>(null);

  // Local puzzle step state
  const [state, setState] = useState<GameState | null>(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [isAutoReplying, setIsAutoReplying] = useState(false);
  const [wrongFlash, setWrongFlash] = useState<Move | null>(null);

  useEffect(() => {
    setClientId(getOrCreateClientId());
  }, []);

  const me = yourRole === 'A' ? playerA : playerB;
  const opp = yourRole === 'A' ? playerB : playerA;
  const currentPuzzle = me && puzzles[me.puzzleIndex] ? puzzles[me.puzzleIndex] : null;

  const enterBattle = useCallback((battle: BattleMatchRecord, role: 'A' | 'B') => {
    setErrorMsg(null);
    setTicketId(null);
    setBattleId(battle.id);
    setYourRole(role);
    setPuzzles(battle.puzzles);
    setPlayerA(battle.playerA);
    setPlayerB(battle.playerB);
    setEndsAt(battle.endsAt);
    setRemainingMs(Math.max(0, battle.endsAt - Date.now()));
    setWinnerId(battle.winnerId);
    if (battle.puzzles[0]) {
      setState(fenToState(battle.puzzles[0].fen));
      setStepIdx(0);
    }
    setIsAutoReplying(false);
    setPhase('playing');
    soundFX.playCapture();
  }, []);

  const applyServerBattle = useCallback(
    (battle: BattleMatchRecord) => {
      setPlayerA(battle.playerA);
      setPlayerB(battle.playerB);
      if (battle.status === 'finished') {
        setWinnerId(battle.winnerId);
        setPhase((prev) => {
          if (prev !== 'summary') {
            soundFX.playWin();
            void refreshUser();
          }
          return 'summary';
        });
      }
    },
    [refreshUser]
  );

  const triggerRivalBotBattle = useCallback(async () => {
    setBusy(true);
    try {
      const res = await fetch('/api/battle/queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'bot_fallback', clientId, ticketId }),
      });
      const data = (await res.json()) as {
        battle?: BattleMatchRecord;
        yourRole?: 'A' | 'B';
        error?: string;
      };
      if (data.battle && data.yourRole) {
        enterBattle(data.battle, data.yourRole);
      } else if (data.error) {
        setErrorMsg(data.error);
        setPhase('lobby');
      }
    } catch {
      setErrorMsg('Could not start Rival Bot battle.');
      setPhase('lobby');
    } finally {
      setBusy(false);
    }
  }, [clientId, ticketId, enterBattle]);

  // Queue polling + 5s Rival Bot auto-match
  useEffect(() => {
    if (phase !== 'queued' || !ticketId) return;
    let cancelled = false;
    const poll = setInterval(async () => {
      if (cancelled) return;
      try {
        const res = await fetch(
          `/api/battle/queue?ticketId=${encodeURIComponent(ticketId)}`,
          { cache: 'no-store' }
        );
        const data = (await res.json()) as {
          status: 'queued' | 'matched' | 'expired';
          waitedMs?: number;
          battle?: BattleMatchRecord;
          yourRole?: 'A' | 'B';
        };
        if (cancelled) return;
        if (data.status === 'matched' && data.battle && data.yourRole) {
          enterBattle(data.battle, data.yourRole);
        } else if (data.status === 'queued') {
          const left = Math.max(0, QUEUE_FALLBACK_SEC - Math.floor((data.waitedMs ?? 0) / 1000));
          setQueueCountdown(left);
          if (left <= 0) {
            clearInterval(poll);
            void triggerRivalBotBattle();
          }
        }
      } catch {
        // retry next tick
      }
    }, 850);
    return () => {
      cancelled = true;
      clearInterval(poll);
    };
  }, [phase, ticketId, enterBattle, triggerRivalBotBattle]);

  // Friend room polling
  useEffect(() => {
    if (phase !== 'waiting_room' || !roomCode) return;
    let cancelled = false;
    const poll = setInterval(async () => {
      if (cancelled) return;
      try {
        const res = await fetch(
          `/api/battle/room?code=${encodeURIComponent(roomCode)}`,
          { cache: 'no-store' }
        );
        const data = (await res.json()) as {
          status: 'waiting' | 'matched' | 'not_found';
          battle?: BattleMatchRecord;
          yourRole?: 'A' | 'B';
        };
        if (cancelled) return;
        if (data.status === 'matched' && data.battle && data.yourRole) {
          enterBattle(data.battle, data.yourRole);
        }
      } catch {
        // ignore
      }
    }, 1000);
    return () => {
      cancelled = true;
      clearInterval(poll);
    };
  }, [phase, roomCode, enterBattle]);

  // Active battle polling (opponent progress + timer check)
  useEffect(() => {
    if (phase !== 'playing' || !battleId) return;
    let cancelled = false;

    const clockTick = setInterval(() => {
      setRemainingMs(Math.max(0, endsAt - Date.now()));
    }, 250);

    const syncPoll = setInterval(async () => {
      if (cancelled) return;
      try {
        const res = await fetch(`/api/battle/${encodeURIComponent(battleId)}`, {
          cache: 'no-store',
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { battle?: BattleMatchRecord };
        if (data.battle && !cancelled) {
          applyServerBattle(data.battle);
        }
      } catch {
        // ignore
      }
    }, 900);

    return () => {
      cancelled = true;
      clearInterval(clockTick);
      clearInterval(syncPoll);
    };
  }, [phase, battleId, endsAt, applyServerBattle]);

  const handleFindOpponent = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await fetch('/api/battle/queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'join', clientId }),
      });
      const data = (await res.json()) as {
        status?: 'queued' | 'matched';
        ticketId?: string;
        battle?: BattleMatchRecord;
        yourRole?: 'A' | 'B';
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error ?? 'Queue error.');
        return;
      }
      if (data.status === 'matched' && data.battle && data.yourRole) {
        enterBattle(data.battle, data.yourRole);
      } else if (data.ticketId) {
        setTicketId(data.ticketId);
        setQueueCountdown(QUEUE_FALLBACK_SEC);
        setPhase('queued');
      }
    } catch {
      setErrorMsg('Network error joining queue.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateRoom = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await fetch('/api/battle/room', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'create', clientId }),
      });
      const data = (await res.json()) as { code?: string; error?: string };
      if (!res.ok || !data.code) {
        setErrorMsg(data.error ?? 'Failed to create battle room.');
        return;
      }
      setRoomCode(data.code);
      setPhase('waiting_room');
    } catch {
      setErrorMsg('Network error creating room.');
    } finally {
      setBusy(false);
    }
  };

  const handleJoinRoom = async () => {
    const code = joinInput.trim().toUpperCase();
    if (!code) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await fetch('/api/battle/room', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'join', code, clientId }),
      });
      const data = (await res.json()) as {
        battle?: BattleMatchRecord;
        yourRole?: 'A' | 'B';
        error?: string;
      };
      if (!res.ok || !data.battle || !data.yourRole) {
        setErrorMsg(data.error ?? 'Could not join battle room.');
        return;
      }
      enterBattle(data.battle, data.yourRole);
    } catch {
      setErrorMsg('Network error joining battle room.');
    } finally {
      setBusy(false);
    }
  };

  const loadPuzzleAt = (idx: number) => {
    if (puzzles[idx]) {
      setState(fenToState(puzzles[idx].fen));
      setStepIdx(0);
      setIsAutoReplying(false);
    }
  };

  const submitMyPuzzleResult = async (myIdx: number, solved: boolean) => {
    if (!battleId) return;
    loadPuzzleAt(myIdx + 1);
    const res = await fetch(`/api/battle/${encodeURIComponent(battleId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId, puzzleIndex: myIdx, solved }),
    });
    if (res.ok) {
      const data = (await res.json()) as { battle?: BattleMatchRecord };
      if (data.battle) applyServerBattle(data.battle);
    }
  };

  const handleCellClick = (move: Move) => {
    if (
      phase !== 'playing' ||
      !battleId ||
      !me ||
      me.finished ||
      !currentPuzzle ||
      !state ||
      isAutoReplying
    ) {
      return;
    }
    const expected = currentPuzzle.solutionMoves[stepIdx];
    if (!expected) return;

    const mover = state.turn;
    const candidateState = applyMove(state, move);
    const isFinalMoveWin =
      stepIdx === currentPuzzle.solutionMoves.length - 1 &&
      ((mover === 1 && candidateState.status === 'X_won') ||
        (mover === -1 && candidateState.status === 'O_won'));

    if ((move.board === expected.board && move.cell === expected.cell) || isFinalMoveWin) {
      const nextStep = stepIdx + 1;
      if (nextStep >= currentPuzzle.solutionMoves.length || isFinalMoveWin) {
        soundFX.playPuzzleCorrect();
        void submitMyPuzzleResult(me.puzzleIndex, true);
        return;
      }

      soundFX.playMove();
      setState(candidateState);
      setStepIdx(nextStep);
      setIsAutoReplying(true);
      const oppReply = currentPuzzle.solutionMoves[nextStep];
      setTimeout(() => {
        const afterOpp = applyMove(candidateState, oppReply);
        setState(afterOpp);
        setStepIdx(nextStep + 1);
        setIsAutoReplying(false);
        soundFX.playMove();
      }, 220);
    } else {
      soundFX.playStrike();
      setWrongFlash(move);
      setIsAutoReplying(true);
      const myIdx = me.puzzleIndex;
      setTimeout(() => {
        setWrongFlash(null);
        void submitMyPuzzleResult(myIdx, false);
      }, 330);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6">
      {(phase === 'lobby' || phase === 'queued' || phase === 'waiting_room') && (
        <div className="max-w-2xl mx-auto rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-6 shadow-xl space-y-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-[#f5b642]/20 border border-[#f5b642]/40 flex items-center justify-center text-[#f5b642]">
                <Swords className="w-6 h-6" />
              </div>
              <div>
                <h1 className="text-2xl font-extrabold text-white">Puzzle Battle (1v1)</h1>
                <p className="text-xs text-[var(--text-secondary)]">
                  Race head-to-head on identical escalating puzzles. 3 minutes, 3 strikes!
                </p>
              </div>
            </div>
            <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-[var(--accent-green-dim)] text-[var(--accent-green)]">
              Online Arena Ready
            </span>
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-[#ca3431]/20 border border-[#ca3431]/40 px-3.5 py-2.5 text-xs text-[#ff8785]">
              {errorMsg}
            </div>
          )}

          {phase === 'queued' ? (
            <div className="rounded-xl bg-[var(--bg-sidebar)] border border-[var(--accent-green)]/40 p-6 text-center space-y-3">
              <Loader2 className="w-7 h-7 animate-spin text-[var(--accent-green)] mx-auto" />
              <div className="text-sm font-bold text-white">
                Matching opponent... (auto-pairs with an Elo Rival Bot in{' '}
                <strong className="font-mono-tabular">{queueCountdown}s</strong>)
              </div>
              <div className="flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void triggerRivalBotBattle()}
                  className="px-4 py-2 rounded-lg bg-[var(--accent-green)] text-xs font-extrabold text-white cursor-pointer"
                >
                  Start vs Rival Bot Now
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const t = ticketId;
                    setTicketId(null);
                    setPhase('lobby');
                    await fetch('/api/battle/queue', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ action: 'leave', ticketId: t }),
                    }).catch(() => {});
                  }}
                  className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : phase === 'waiting_room' ? (
            <div className="rounded-xl bg-[var(--bg-sidebar)] border border-[#f5b642]/40 p-6 text-center space-y-3">
              <div className="text-xs text-[var(--text-secondary)]">
                Share this code with your opponent:
              </div>
              <div className="flex items-center justify-center gap-2">
                <span className="font-mono-tabular text-xl font-black tracking-wider text-white bg-black/40 px-4 py-2 rounded-lg border border-white/15">
                  {roomCode}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(roomCode);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  }}
                  className="p-2.5 rounded-lg bg-[var(--bg-panel-elevated)] text-white cursor-pointer"
                  aria-label="Copy battle code"
                >
                  {copied ? <Check className="w-4 h-4 text-[var(--accent-green)]" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
              <div className="text-xs text-[var(--text-muted)] animate-pulse">
                Waiting for challenger to join...
              </div>
              <button
                type="button"
                onClick={() => setPhase('lobby')}
                className="px-3 py-1.5 rounded-lg bg-white/10 text-xs font-bold text-white cursor-pointer"
              >
                Cancel
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleFindOpponent()}
                  className="py-3.5 px-4 rounded-xl bg-[var(--accent-green)] hover:bg-[var(--accent-green-hover)] text-white font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-lg"
                >
                  <Swords className="w-4.5 h-4.5" />
                  <span>Find Battle Opponent</span>
                </button>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void triggerRivalBotBattle()}
                  className="py-3.5 px-4 rounded-xl bg-[#e68a2e] hover:opacity-90 text-white font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-lg"
                >
                  <Bot className="w-4.5 h-4.5" />
                  <span>Battle Rival Bot Now</span>
                </button>
              </div>

              <div className="border-t border-white/8 pt-4 space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Challenge a Friend
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCreateRoom()}
                    className="px-4 py-2.5 rounded-xl bg-[var(--bg-panel-elevated)] hover:bg-[var(--bg-panel-hover)] text-white text-xs font-bold cursor-pointer disabled:opacity-40"
                  >
                    Create Battle Code
                  </button>
                  <div className="flex-1 flex gap-2">
                    <input
                      type="text"
                      value={joinInput}
                      onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                      placeholder="Enter BATTLE-XXXX"
                      className="flex-1 rounded-xl bg-[var(--bg-sidebar)] border border-white/10 px-3 py-2 font-mono-tabular text-sm text-white uppercase focus:outline-none focus:ring-2 focus:ring-[var(--accent-green)]"
                    />
                    <button
                      type="button"
                      disabled={busy || !joinInput.trim()}
                      onClick={() => void handleJoinRoom()}
                      className="px-4 py-2 rounded-xl bg-[#5c8bb0] hover:opacity-90 text-white text-xs font-bold cursor-pointer disabled:opacity-40"
                    >
                      Join
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {phase === 'playing' && me && opp && state && currentPuzzle && (
        <div className="space-y-4">
          {/* Live Split Battle HUD */}
          <div className="rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-4 shadow-lg grid grid-cols-[1fr_auto_1fr] items-center gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <UserAvatar username={me.username} color={me.avatarColor} size={40} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-extrabold text-white truncate">
                  {me.username} <span className="text-xs text-[var(--text-muted)]">({me.elo})</span>
                </div>
                <div className="flex items-center gap-1 mt-1 flex-wrap">
                  {me.results.slice(-10).map((ok, i) => (
                    <span
                      key={i}
                      className={cn(
                        'w-3.5 h-3.5 rounded-xs inline-block',
                        ok ? 'bg-[var(--accent-green)]' : 'bg-[#ca3431]'
                      )}
                    />
                  ))}
                  {Array.from({ length: 3 }, (_, i) => (
                    <span
                      key={`st-${i}`}
                      className={cn(
                        'text-[10px] font-black ml-0.5',
                        i < me.strikes ? 'text-[#ff6b6b]' : 'text-white/15'
                      )}
                    >
                      ✕
                    </span>
                  ))}
                </div>
              </div>
              <div className="font-mono-tabular text-3xl font-black text-[var(--accent-green)]">
                {me.score}
              </div>
            </div>

            <div className="px-4 py-2 rounded-xl bg-[var(--bg-sidebar)] border border-white/12 text-center">
              <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">Time</div>
              <div
                className={cn(
                  'font-mono-tabular text-xl sm:text-2xl font-black',
                  remainingMs < 15_000 ? 'text-[#ff6b6b]' : 'text-white'
                )}
              >
                {formatClock(remainingMs)}
              </div>
            </div>

            <div className="flex items-center gap-3 min-w-0 flex-row-reverse text-right">
              <UserAvatar username={opp.username} color={opp.avatarColor} size={40} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-extrabold text-white truncate">
                  {opp.username} <span className="text-xs text-[var(--text-muted)]">({opp.elo})</span>
                </div>
                <div className="flex items-center justify-end gap-1 mt-1 flex-wrap">
                  {Array.from({ length: 3 }, (_, i) => (
                    <span
                      key={`opp-st-${i}`}
                      className={cn(
                        'text-[10px] font-black mr-0.5',
                        i < opp.strikes ? 'text-[#ff6b6b]' : 'text-white/15'
                      )}
                    >
                      ✕
                    </span>
                  ))}
                  {opp.results.slice(-10).map((ok, i) => (
                    <span
                      key={i}
                      className={cn(
                        'w-3.5 h-3.5 rounded-xs inline-block',
                        ok ? 'bg-[var(--accent-green)]' : 'bg-[#ca3431]'
                      )}
                    />
                  ))}
                </div>
              </div>
              <div className="font-mono-tabular text-3xl font-black text-[#e68a2e]">
                {opp.score}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 flex justify-center">
              {me.finished ? (
                <div className="w-full max-w-[540px] rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-10 text-center space-y-3">
                  <X className="w-10 h-10 text-[#ff6b6b] mx-auto" />
                  <h2 className="text-xl font-extrabold text-white">You Struck Out (3/3)</h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Waiting for opponent to finish or time to expire...
                  </p>
                </div>
              ) : (
                <UltimateBoard
                  state={state}
                  onCellClick={handleCellClick}
                  interactive={!isAutoReplying}
                  lastMove={
                    stepIdx > 0
                      ? currentPuzzle.solutionMoves[stepIdx - 1]
                      : currentPuzzle.setupMove
                  }
                  wrongMoveFlash={wrongFlash}
                  showRoutingHints={false}
                  className="w-full max-w-[540px]"
                />
              )}
            </div>

            <div className="lg:col-span-5 rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-5 space-y-3 shadow-lg">
              <div className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Current Tactical Puzzle
              </div>
              <div className="text-lg font-extrabold text-white">
                Puzzle #{me.puzzleIndex + 1} · Rated{' '}
                <span className="font-mono-tabular text-[#f5b642]">{currentPuzzle.rating}</span>
              </div>
              <PuzzleComboBar
                puzzle={currentPuzzle}
                stepIdx={stepIdx}
                solved={false}
                compact
              />
              <p className="text-xs text-[var(--text-secondary)]">
                Find the forcing sequence for{' '}
                <strong className="text-white">{state.turn === 1 ? 'X' : 'O'}</strong> before your opponent!
              </p>
            </div>
          </div>
        </div>
      )}

      {phase === 'summary' && me && opp && (
        <div className="max-w-3xl mx-auto rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-6 shadow-xl space-y-6">
          <div className="text-center space-y-2 border-b border-white/10 pb-5">
            <Trophy
              className={cn(
                'w-10 h-10 mx-auto',
                winnerId === me.userId
                  ? 'text-[#f5b642]'
                  : winnerId === 'draw'
                    ? 'text-[#5c8bb0]'
                    : 'text-[var(--text-muted)]'
              )}
            />
            <h1 className="text-3xl font-black text-white">
              {winnerId === me.userId
                ? 'Battle Victory!'
                : winnerId === 'draw'
                  ? 'Battle Drawn!'
                  : 'Battle Defeat'}
            </h1>
            <div className="flex items-center justify-center gap-6 pt-2 font-mono-tabular">
              <div>
                <div className="text-xs text-[var(--text-muted)]">{me.username}</div>
                <div className="text-2xl font-black text-[var(--accent-green)]">{me.score}</div>
              </div>
              <span className="text-lg font-bold text-[var(--text-muted)]">vs</span>
              <div>
                <div className="text-xs text-[var(--text-muted)]">{opp.username}</div>
                <div className="text-2xl font-black text-[#e68a2e]">{opp.score}</div>
              </div>
            </div>
          </div>

          <div>
            <h2 className="text-sm font-extrabold text-white mb-3">
              Puzzle Comparison (Click any to inspect)
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {puzzles.slice(0, Math.max(me.results.length, opp.results.length)).map((p, idx) => {
                const myOk = me.results[idx];
                const oppOk = opp.results[idx];
                return (
                  <Link
                    key={p.id}
                    href={`/analysis?fen=${encodeURIComponent(p.fen)}`}
                    className="rounded-xl bg-[var(--bg-sidebar)] border border-white/8 hover:border-white/25 p-2.5 flex items-center justify-between text-xs"
                  >
                    <span className="font-mono-tabular font-bold text-white">#{idx + 1}</span>
                    <div className="flex items-center gap-2">
                      {myOk !== undefined && (
                        <span className={myOk ? 'text-[var(--accent-green)]' : 'text-[#ff6b6b]'}>
                          {myOk ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                        </span>
                      )}
                      {oppOk !== undefined && (
                        <span className={oppOk ? 'text-[#f5b642]' : 'text-white/25'}>
                          {oppOk ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
                        </span>
                      )}
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>

          <div className="flex justify-center gap-3">
            <button
              type="button"
              onClick={() => setPhase('lobby')}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[var(--accent-green)] hover:bg-[var(--accent-green-hover)] text-white text-sm font-extrabold cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Play Another Battle</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
