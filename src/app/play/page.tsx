'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Bot,
  Check,
  Copy,
  Flag,
  Handshake,
  Loader2,
  Microscope,
  Send,
  Swords,
  Users,
} from 'lucide-react';
import { MoveList } from '@/components/MoveList';
import { PlayerBanner } from '@/components/PlayerBanner';
import { useAuth } from '@/components/providers';
import { soundFX } from '@/components/SoundEffects';
import { UltimateBoard } from '@/components/UltimateBoard';
import { formatMove } from '@/engine/notation';
import { applyMove, countBoardsWon, createInitialState } from '@/engine/rules';
import { GameState, Move, RecordedMove } from '@/engine/types';
import { cn } from '@/lib/utils';
import type {
  OnlineMatchRecord,
  OnlinePlayerSlot,
  OnlineTimeControlKey,
} from '@/server/onlineStore';

const TIME_CONTROLS: {
  id: OnlineTimeControlKey;
  label: string;
  tag: string;
}[] = [
  { id: 'bullet_1_0', label: '1 min', tag: 'Bullet' },
  { id: 'blitz_3_0', label: '3 min', tag: 'Blitz' },
  { id: 'blitz_5_0', label: '5 min', tag: 'Blitz' },
  { id: 'rapid_10_0', label: '10 min', tag: 'Rapid' },
];

const QUEUE_FALLBACK_SEC = 5;

function getOrCreateClientId(): string {
  if (typeof window === 'undefined') return 'ssr_client';
  const existing = sessionStorage.getItem('uxo_tab_client_id');
  if (existing) return existing;
  const fresh = `cli_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
  sessionStorage.setItem('uxo_tab_client_id', fresh);
  return fresh;
}

export default function PlayOnlinePage() {
  const { user, refreshUser } = useAuth();
  const [clientId, setClientId] = useState<string>('cli_init');

  const [tab, setTab] = useState<'online' | 'friend' | 'local'>('online');
  const [selectedTc, setSelectedTc] = useState<OnlineTimeControlKey>('blitz_3_0');
  const [rated, setRated] = useState(true);

  const [phase, setPhase] = useState<'lobby' | 'queued' | 'waiting_room' | 'playing' | 'gameover'>('lobby');
  const [ticketId, setTicketId] = useState<string | null>(null);
  const [queueCountdown, setQueueCountdown] = useState(QUEUE_FALLBACK_SEC);
  const [roomCode, setRoomCode] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Active match state
  const [gameId, setGameId] = useState<string | null>(null);
  const [yourSide, setYourSide] = useState<'X' | 'O'>('X');
  const [playerX, setPlayerX] = useState<OnlinePlayerSlot | null>(null);
  const [playerO, setPlayerO] = useState<OnlinePlayerSlot | null>(null);
  const [moves, setMoves] = useState<RecordedMove[]>([]);
  const [viewPly, setViewPly] = useState(0);
  const [clockXMs, setClockXMs] = useState(180_000);
  const [clockOMs, setClockOMs] = useState(180_000);
  const [drawOfferedBy, setDrawOfferedBy] = useState<'X' | 'O' | null>(null);
  const [chatMessages, setChatMessages] = useState<{ sender: string; text: string }[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [resultText, setResultText] = useState('');
  const [eloDeltaX, setEloDeltaX] = useState(0);
  const [eloDeltaO, setEloDeltaO] = useState(0);
  const [isLocalMode, setIsLocalMode] = useState(false);

  const lastTickSoundRef = useRef(0);
  const prevMoveLenRef = useRef(0);

  useEffect(() => {
    setClientId(getOrCreateClientId());
  }, []);

  const states = useMemo(() => {
    const arr: GameState[] = [createInitialState()];
    let cur = arr[0];
    for (const m of moves) {
      cur = applyMove(cur, { board: m.board, cell: m.cell });
      arr.push(cur);
    }
    return arr;
  }, [moves]);

  const liveState = states[states.length - 1];
  const displayState = states[Math.min(viewPly, states.length - 1)];
  const boardsWon = countBoardsWon(displayState);

  const applyServerMatch = useCallback(
    (match: OnlineMatchRecord, sideOverride?: 'X' | 'O') => {
      if (sideOverride) setYourSide(sideOverride);
      setGameId(match.id);
      setPlayerX(match.playerX);
      setPlayerO(match.playerO);
      setClockXMs(match.clockXMs);
      setClockOMs(match.clockOMs);
      setDrawOfferedBy(match.drawOfferFrom);
      setChatMessages(match.chat);

      if (match.moves.length !== prevMoveLenRef.current) {
        if (match.moves.length > prevMoveLenRef.current) {
          soundFX.playMove();
        }
        prevMoveLenRef.current = match.moves.length;
        setMoves(match.moves);
        setViewPly(match.moves.length);
      }

      if (match.status === 'finished') {
        setEloDeltaX(match.eloDeltaX);
        setEloDeltaO(match.eloDeltaO);
        const term = (match.termination ?? 'finished').replace('_', ' ');
        setResultText(
          match.result === 'draw' ? `Game Drawn (${term})` : `${match.result} Won by ${term}`
        );
        setPhase((prev) => {
          if (prev !== 'gameover') {
            soundFX.playWin();
            void refreshUser();
          }
          return 'gameover';
        });
      }
    },
    [refreshUser]
  );

  const enterMatchedGame = useCallback(
    (match: OnlineMatchRecord, side: 'X' | 'O') => {
      setErrorMsg(null);
      setIsLocalMode(false);
      setTicketId(null);
      prevMoveLenRef.current = match.moves.length;
      setMoves(match.moves);
      setViewPly(match.moves.length);
      setEloDeltaX(0);
      setEloDeltaO(0);
      setResultText('');
      applyServerMatch(match, side);
      setPhase('playing');
      soundFX.playCapture();
    },
    [applyServerMatch]
  );

  // Trigger Rival Bot fallback automatically after 5s waiting in queue
  const triggerBotFallback = useCallback(async () => {
    try {
      const res = await fetch('/api/online/queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'bot_fallback',
          timeControl: selectedTc,
          rated,
          clientId,
          ticketId,
        }),
      });
      const data = (await res.json()) as {
        status?: string;
        yourSide?: 'X' | 'O';
        match?: OnlineMatchRecord;
        error?: string;
      };
      if (data.status === 'matched' && data.match && data.yourSide) {
        enterMatchedGame(data.match, data.yourSide);
      } else if (data.error) {
        setErrorMsg(data.error);
        setPhase('lobby');
      }
    } catch {
      setErrorMsg('Failed to connect to matchmaking service.');
      setPhase('lobby');
    }
  }, [selectedTc, rated, clientId, ticketId, enterMatchedGame]);

  // Queue polling + 5s auto Rival Bot countdown
  useEffect(() => {
    if (phase !== 'queued' || !ticketId) return;
    let cancelled = false;

    const pollInterval = setInterval(async () => {
      if (cancelled) return;
      try {
        const res = await fetch(
          `/api/online/queue?ticketId=${encodeURIComponent(ticketId)}`,
          { cache: 'no-store' }
        );
        const data = (await res.json()) as {
          status: 'queued' | 'matched' | 'expired';
          waitedMs?: number;
          yourSide?: 'X' | 'O';
          match?: OnlineMatchRecord;
        };
        if (cancelled) return;
        if (data.status === 'matched' && data.match && data.yourSide) {
          enterMatchedGame(data.match, data.yourSide);
        } else if (data.status === 'queued') {
          const waitedSec = Math.floor((data.waitedMs ?? 0) / 1000);
          const left = Math.max(0, QUEUE_FALLBACK_SEC - waitedSec);
          setQueueCountdown(left);
          if (left <= 0) {
            clearInterval(pollInterval);
            void triggerBotFallback();
          }
        }
      } catch {
        // retry next tick
      }
    }, 850);

    return () => {
      cancelled = true;
      clearInterval(pollInterval);
    };
  }, [phase, ticketId, enterMatchedGame, triggerBotFallback]);

  // Private friend room polling
  useEffect(() => {
    if (phase !== 'waiting_room' || !roomCode) return;
    let cancelled = false;

    const pollInterval = setInterval(async () => {
      if (cancelled) return;
      try {
        const res = await fetch(
          `/api/online/room?code=${encodeURIComponent(roomCode)}`,
          { cache: 'no-store' }
        );
        const data = (await res.json()) as {
          status: 'waiting' | 'matched' | 'not_found';
          yourSide?: 'X' | 'O';
          match?: OnlineMatchRecord;
        };
        if (cancelled) return;
        if (data.status === 'matched' && data.match && data.yourSide) {
          enterMatchedGame(data.match, data.yourSide);
        }
      } catch {
        // ignore transient poll error
      }
    }, 1000);

    return () => {
      cancelled = true;
      clearInterval(pollInterval);
    };
  }, [phase, roomCode, enterMatchedGame]);

  // Active match sync polling (moves, clocks, chat, opponent actions)
  useEffect(() => {
    if (phase !== 'playing' || isLocalMode || !gameId) return;
    let cancelled = false;

    const pollInterval = setInterval(async () => {
      if (cancelled) return;
      try {
        const res = await fetch(`/api/online/match/${encodeURIComponent(gameId)}`, {
          cache: 'no-store',
        });
        if (!res.ok || cancelled) return;
        const data = (await res.json()) as { match?: OnlineMatchRecord };
        if (data.match && !cancelled) {
          applyServerMatch(data.match);
        }
      } catch {
        // ignore transient error
      }
    }, 700);

    return () => {
      cancelled = true;
      clearInterval(pollInterval);
    };
  }, [phase, isLocalMode, gameId, applyServerMatch]);

  // Smooth local clock interpolation between server polls
  useEffect(() => {
    if (phase !== 'playing' || isLocalMode || moves.length === 0) return;
    const interval = setInterval(() => {
      if (liveState.turn === 1) {
        setClockXMs((prev) => {
          const next = Math.max(0, prev - 250);
          if (yourSide === 'X' && next > 0 && next < 10_000 && Date.now() - lastTickSoundRef.current > 950) {
            lastTickSoundRef.current = Date.now();
            soundFX.playTick();
          }
          return next;
        });
      } else {
        setClockOMs((prev) => {
          const next = Math.max(0, prev - 250);
          if (yourSide === 'O' && next > 0 && next < 10_000 && Date.now() - lastTickSoundRef.current > 950) {
            lastTickSoundRef.current = Date.now();
            soundFX.playTick();
          }
          return next;
        });
      }
    }, 250);
    return () => clearInterval(interval);
  }, [phase, isLocalMode, moves.length, liveState.turn, yourSide]);

  const handleFindOnlineOpponent = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await fetch('/api/online/queue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'join',
          timeControl: selectedTc,
          rated,
          clientId,
        }),
      });
      const data = (await res.json()) as {
        status?: 'queued' | 'matched';
        ticketId?: string;
        yourSide?: 'X' | 'O';
        match?: OnlineMatchRecord;
        error?: string;
      };
      if (!res.ok) {
        setErrorMsg(data.error ?? 'Could not join matchmaking queue.');
        return;
      }
      if (data.status === 'matched' && data.match && data.yourSide) {
        enterMatchedGame(data.match, data.yourSide);
      } else if (data.ticketId) {
        setTicketId(data.ticketId);
        setQueueCountdown(QUEUE_FALLBACK_SEC);
        setPhase('queued');
      }
    } catch {
      setErrorMsg('Network error starting matchmaking.');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelQueue = async () => {
    const t = ticketId;
    setTicketId(null);
    setPhase('lobby');
    await fetch('/api/online/queue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'leave',
        ticketId: t,
        timeControl: selectedTc,
        rated,
      }),
    }).catch(() => {});
  };

  const handleCreateRoom = async () => {
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await fetch('/api/online/room', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create',
          timeControl: selectedTc,
          rated,
          clientId,
        }),
      });
      const data = (await res.json()) as { code?: string; error?: string };
      if (!res.ok || !data.code) {
        setErrorMsg(data.error ?? 'Failed to create room.');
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
    const code = joinCodeInput.trim().toUpperCase();
    if (!code) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await fetch('/api/online/room', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'join',
          code,
          clientId,
        }),
      });
      const data = (await res.json()) as {
        status?: string;
        yourSide?: 'X' | 'O';
        match?: OnlineMatchRecord;
        error?: string;
      };
      if (!res.ok || !data.match || !data.yourSide) {
        setErrorMsg(data.error ?? 'Could not join challenge room.');
        return;
      }
      enterMatchedGame(data.match, data.yourSide);
    } catch {
      setErrorMsg('Network error joining room.');
    } finally {
      setBusy(false);
    }
  };

  const startLocalPassAndPlay = () => {
    setErrorMsg(null);
    setIsLocalMode(true);
    setGameId(null);
    setYourSide('X');
    setPlayerX({
      clientId: 'local_x',
      userId: user?.id ?? 'local_x',
      username: user ? `${user.username} (X)` : 'Player X',
      elo: user?.eloRapid ?? 1200,
      avatarColor: user?.avatarColor ?? '#e56b55',
    });
    setPlayerO({
      clientId: 'local_o',
      userId: 'local_o',
      username: 'Player O (Local)',
      elo: 1200,
      avatarColor: '#5bb2e6',
    });
    prevMoveLenRef.current = 0;
    setMoves([]);
    setViewPly(0);
    setResultText('');
    setEloDeltaX(0);
    setEloDeltaO(0);
    setPhase('playing');
  };

  const sendMatchAction = async (
    action: 'move' | 'resign' | 'draw_offer' | 'draw_accept' | 'chat',
    extra?: { move?: Move; text?: string }
  ) => {
    if (!gameId) return;
    const res = await fetch(`/api/online/match/${encodeURIComponent(gameId)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId, action, ...extra }),
    });
    if (res.ok) {
      const data = (await res.json()) as { match?: OnlineMatchRecord };
      if (data.match) applyServerMatch(data.match);
    }
  };

  const handleBoardClick = async (move: Move) => {
    if (phase !== 'playing' || viewPly !== moves.length) return;

    if (isLocalMode) {
      const symbol = liveState.turn === 1 ? 'X' : 'O';
      const nextState = applyMove(liveState, move);
      const nextMoves: RecordedMove[] = [
        ...moves,
        {
          board: move.board,
          cell: move.cell,
          ply: moves.length + 1,
          player: symbol,
          notation: formatMove(move),
        },
      ];
      prevMoveLenRef.current = nextMoves.length;
      setMoves(nextMoves);
      setViewPly(nextMoves.length);
      soundFX.playMove();

      if (nextState.status !== 'playing') {
        const res =
          nextState.status === 'X_won' ? 'X' : nextState.status === 'O_won' ? 'O' : 'draw';
        setPhase('gameover');
        setResultText(
          res === 'draw' ? 'Game Drawn' : `${res} Won 3 macro boards in a row!`
        );
        soundFX.playWin();

        const saved = await fetch('/api/games', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'local',
            timeControl: 'untimed',
            rated: false,
            result: res,
            termination: res === 'draw' ? 'draw' : 'macro_win',
            moves: nextMoves.map((m) => ({ board: m.board, cell: m.cell })),
          }),
        });
        if (saved.ok) {
          const data = (await saved.json()) as { game: { id: string } };
          setGameId(data.game.id);
        }
      }
      return;
    }

    const isMyTurn =
      (liveState.turn === 1 && yourSide === 'X') ||
      (liveState.turn === -1 && yourSide === 'O');
    if (!isMyTurn || !gameId) return;

    await sendMatchAction('move', { move });
  };

  const topSide = yourSide === 'X' ? 'O' : 'X';
  const bottomSide = yourSide;
  const topPlayer = topSide === 'X' ? playerX : playerO;
  const bottomPlayer = bottomSide === 'X' ? playerX : playerO;

  const isBoardInteractive =
    phase === 'playing' &&
    viewPly === moves.length &&
    (isLocalMode ||
      (liveState.turn === 1 && yourSide === 'X') ||
      (liveState.turn === -1 && yourSide === 'O'));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Board Column */}
        <div className="lg:col-span-7 flex flex-col gap-3">
          {topPlayer && (
            <PlayerBanner
              name={topPlayer.username}
              elo={topPlayer.elo}
              side={topSide}
              boardsWon={topSide === 'X' ? boardsWon.X : boardsWon.O}
              isTurn={
                phase === 'playing' &&
                ((liveState.turn === 1 && topSide === 'X') ||
                  (liveState.turn === -1 && topSide === 'O'))
              }
              isBot={Boolean(topPlayer.isBot)}
              botId={topPlayer.botId}
              avatarColor={topPlayer.avatarColor}
              clockMs={isLocalMode ? null : topSide === 'X' ? clockXMs : clockOMs}
              eloDelta={
                phase === 'gameover' ? (topSide === 'X' ? eloDeltaX : eloDeltaO) : null
              }
              thinkingText={
                phase === 'playing' &&
                topPlayer.isBot &&
                ((liveState.turn === 1 && topSide === 'X') ||
                  (liveState.turn === -1 && topSide === 'O'))
                  ? 'Thinking...'
                  : null
              }
            />
          )}

          <UltimateBoard
            state={displayState}
            onCellClick={handleBoardClick}
            interactive={isBoardInteractive}
            lastMove={
              viewPly > 0 && moves[viewPly - 1]
                ? { board: moves[viewPly - 1].board, cell: moves[viewPly - 1].cell }
                : null
            }
            showRoutingHints={isLocalMode}
            className="max-w-[540px] w-full mx-auto"
          />

          {bottomPlayer && (
            <PlayerBanner
              name={bottomPlayer.username}
              elo={bottomPlayer.elo}
              side={bottomSide}
              boardsWon={bottomSide === 'X' ? boardsWon.X : boardsWon.O}
              isTurn={
                phase === 'playing' &&
                ((liveState.turn === 1 && bottomSide === 'X') ||
                  (liveState.turn === -1 && bottomSide === 'O'))
              }
              avatarColor={bottomPlayer.avatarColor}
              clockMs={isLocalMode ? null : bottomSide === 'X' ? clockXMs : clockOMs}
              eloDelta={
                phase === 'gameover' ? (bottomSide === 'X' ? eloDeltaX : eloDeltaO) : null
              }
            />
          )}
        </div>

        {/* Right Lobby / Match Controls */}
        <div className="lg:col-span-5 space-y-4">
          {phase === 'gameover' && (
            <div className="rounded-2xl bg-[var(--bg-panel)] border border-[var(--accent-green)]/50 p-5 shadow-xl space-y-3">
              <div className="text-xs font-bold uppercase tracking-wider text-[var(--accent-green)]">
                Match Ended
              </div>
              <h2 className="text-xl font-extrabold text-white">{resultText}</h2>
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                {gameId && (
                  <Link
                    href={`/review/${gameId}`}
                    className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[var(--accent-green)] hover:bg-[var(--accent-green-hover)] text-white font-extrabold text-sm"
                  >
                    <Microscope className="w-4 h-4" />
                    <span>Game Review</span>
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => setPhase('lobby')}
                  className="py-2.5 px-4 rounded-xl bg-[var(--bg-panel-elevated)] hover:bg-[var(--bg-panel-hover)] text-white font-bold text-sm cursor-pointer"
                >
                  New Match
                </button>
              </div>
            </div>
          )}

          {phase === 'lobby' || phase === 'queued' || phase === 'waiting_room' ? (
            <div className="rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-5 space-y-4 shadow-lg">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Swords className="w-5 h-5 text-[var(--accent-green)]" />
                  <h1 className="text-lg font-extrabold text-white">Play Arena</h1>
                </div>
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-[var(--accent-green-dim)] text-[var(--accent-green)]">
                  Online Arena Ready
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--bg-sidebar)]">
                {(
                  [
                    { id: 'online', label: 'Matchmaking' },
                    { id: 'friend', label: 'Play Friend' },
                    { id: 'local', label: 'Pass & Play' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    disabled={phase !== 'lobby'}
                    onClick={() => {
                      setTab(t.id);
                      setErrorMsg(null);
                    }}
                    className={cn(
                      'py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors',
                      tab === t.id
                        ? 'bg-[var(--bg-panel-elevated)] text-white'
                        : 'text-[var(--text-secondary)] hover:text-white'
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {tab !== 'local' && (
                <>
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                      Time Control
                    </div>
                    <div className="grid grid-cols-4 gap-2">
                      {TIME_CONTROLS.map((tc) => (
                        <button
                          key={tc.id}
                          type="button"
                          disabled={phase !== 'lobby'}
                          onClick={() => setSelectedTc(tc.id)}
                          className={cn(
                            'p-2.5 rounded-xl border text-center cursor-pointer transition-colors',
                            selectedTc === tc.id
                              ? 'bg-[var(--accent-green-dim)] border-[var(--accent-green)] text-white'
                              : 'bg-[var(--bg-sidebar)] border-white/8 text-[var(--text-secondary)]'
                          )}
                        >
                          <div className="font-mono-tabular text-sm font-extrabold text-white">
                            {tc.label}
                          </div>
                          <div className="text-[10px] font-semibold text-[var(--text-muted)]">
                            {tc.tag}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex items-center justify-between rounded-xl bg-[var(--bg-sidebar)] px-3.5 py-2.5 border border-white/8 cursor-pointer">
                    <span className="text-xs font-bold text-white">Rated Match (Updates Elo)</span>
                    <input
                      type="checkbox"
                      checked={rated}
                      disabled={phase !== 'lobby'}
                      onChange={(e) => setRated(e.target.checked)}
                      className="accent-[#81b64c] w-4 h-4"
                    />
                  </label>
                </>
              )}

              {errorMsg && (
                <div className="rounded-lg bg-[#ca3431]/20 border border-[#ca3431]/40 px-3 py-2 text-xs text-[#ff8785]">
                  {errorMsg}
                </div>
              )}

              {tab === 'online' && (
                <>
                  {phase === 'queued' ? (
                    <div className="rounded-xl bg-[var(--bg-sidebar)] p-4 text-center space-y-3 border border-[var(--accent-green)]/40">
                      <Loader2 className="w-6 h-6 animate-spin text-[var(--accent-green)] mx-auto" />
                      <div className="text-sm font-bold text-white">
                        Searching for opponent ({selectedTc.replace(/_/g, ' ')})...
                      </div>
                      <p className="text-xs text-[var(--text-secondary)]">
                        Auto-matching with an Elo Rival in{' '}
                        <strong className="font-mono-tabular text-white">{queueCountdown}s</strong> if no human joins.
                      </p>
                      <div className="flex items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={() => void triggerBotFallback()}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--accent-green)] hover:bg-[var(--accent-green-hover)] text-xs font-extrabold text-white cursor-pointer"
                        >
                          <Bot className="w-3.5 h-3.5" />
                          <span>Match Elo Rival Now</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleCancelQueue()}
                          className="px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold text-white cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleFindOnlineOpponent()}
                      className="w-full py-3.5 rounded-xl bg-[var(--accent-green)] hover:bg-[var(--accent-green-hover)] text-white font-extrabold text-base shadow-lg cursor-pointer disabled:opacity-50"
                    >
                      {busy ? 'Joining Queue...' : 'Find Online Opponent'}
                    </button>
                  )}
                </>
              )}

              {tab === 'friend' && (
                <div className="space-y-3">
                  {phase === 'waiting_room' ? (
                    <div className="rounded-xl bg-[var(--bg-sidebar)] p-4 text-center space-y-3 border border-[var(--accent-green)]/40">
                      <div className="text-xs text-[var(--text-secondary)]">
                        Share this Challenge Code with a friend (or open a second browser tab):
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
                          className="p-2.5 rounded-lg bg-[var(--bg-panel-elevated)] hover:bg-[var(--bg-panel-hover)] text-white cursor-pointer"
                          aria-label="Copy room code"
                        >
                          {copied ? <Check className="w-4 h-4 text-[var(--accent-green)]" /> : <Copy className="w-4 h-4" />}
                        </button>
                      </div>
                      <div className="text-xs text-[var(--text-muted)] animate-pulse">
                        Waiting for friend to join...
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
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleCreateRoom()}
                        className="w-full py-3 rounded-xl bg-[var(--accent-green)] hover:bg-[var(--accent-green-hover)] text-white font-extrabold text-sm cursor-pointer disabled:opacity-50"
                      >
                        Create Challenge Code
                      </button>

                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={joinCodeInput}
                          onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                          placeholder="Enter GAME-XXXX"
                          className="flex-1 rounded-xl bg-[var(--bg-sidebar)] border border-white/12 px-3 py-2.5 font-mono-tabular text-sm text-white uppercase focus:outline-none focus:ring-2 focus:ring-[var(--accent-green)]"
                        />
                        <button
                          type="button"
                          disabled={busy || !joinCodeInput.trim()}
                          onClick={() => void handleJoinRoom()}
                          className="px-4 py-2.5 rounded-xl bg-[var(--bg-panel-elevated)] hover:bg-[var(--bg-panel-hover)] text-white text-sm font-bold cursor-pointer disabled:opacity-40"
                        >
                          Join
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {tab === 'local' && (
                <div className="space-y-3">
                  <div className="rounded-xl bg-[var(--bg-sidebar)] p-3.5 text-xs text-[var(--text-secondary)] flex items-start gap-2.5 border border-white/8">
                    <Users className="w-4.5 h-4.5 text-[var(--accent-green)] shrink-0 mt-0.5" />
                    <span>
                      Play two players on the same screen. When the match finishes, it saves to your archive so you can inspect it in Game Review!
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={startLocalPassAndPlay}
                    className="w-full py-3.5 rounded-xl bg-[var(--accent-green)] hover:bg-[var(--accent-green-hover)] text-white font-extrabold text-base cursor-pointer"
                  >
                    Start Local Match
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <MoveList moves={moves} currentPly={viewPly} onSelectPly={setViewPly} />

              {phase === 'playing' && !isLocalMode && (
                <>
                  {drawOfferedBy && drawOfferedBy !== yourSide && (
                    <div className="rounded-xl bg-[#f5b642]/18 border border-[#f5b642]/50 p-3 flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[#f5b642]">
                        Opponent offered a draw
                      </span>
                      <button
                        type="button"
                        onClick={() => void sendMatchAction('draw_accept')}
                        className="px-3 py-1.5 rounded-lg bg-[#f5b642] text-black text-xs font-extrabold cursor-pointer"
                      >
                        Accept Draw
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void sendMatchAction('draw_offer')}
                      className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[var(--bg-panel)] hover:bg-[var(--bg-panel-elevated)] border border-white/10 text-xs font-bold text-white cursor-pointer"
                    >
                      <Handshake className="w-4 h-4" />
                      <span>Offer Draw</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void sendMatchAction('resign')}
                      className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[#ca3431]/20 hover:bg-[#ca3431]/35 border border-[#ca3431]/30 text-xs font-bold text-[#ff8785] cursor-pointer"
                    >
                      <Flag className="w-4 h-4" />
                      <span>Resign</span>
                    </button>
                  </div>

                  {/* Live Match Chat */}
                  <div className="rounded-xl bg-[var(--bg-panel)] border border-white/10 overflow-hidden">
                    <div className="px-3 py-2 border-b border-white/8 text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                      Match Chat
                    </div>
                    <div className="h-28 overflow-y-auto p-2.5 space-y-1 text-xs">
                      {chatMessages.length === 0 ? (
                        <div className="text-[var(--text-muted)] text-center py-6">
                          Say good game or chat with your opponent
                        </div>
                      ) : (
                        chatMessages.map((msg, i) => (
                          <div key={i}>
                            <strong className="text-white">{msg.sender}:</strong>{' '}
                            <span className="text-[var(--text-secondary)]">{msg.text}</span>
                          </div>
                        ))
                      )}
                    </div>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!chatInput.trim()) return;
                        void sendMatchAction('chat', { text: chatInput.trim() });
                        setChatInput('');
                      }}
                      className="flex border-t border-white/8"
                    >
                      <input
                        type="text"
                        value={chatInput}
                        onChange={(e) => setChatInput(e.target.value)}
                        placeholder="Send message..."
                        className="flex-1 bg-[var(--bg-sidebar)] px-3 py-2 text-xs text-white focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="px-3 bg-[var(--bg-panel-elevated)] hover:bg-[var(--bg-panel-hover)] text-white cursor-pointer"
                        aria-label="Send chat message"
                      >
                        <Send className="w-3.5 h-3.5" />
                      </button>
                    </form>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
