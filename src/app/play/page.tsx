'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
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
import { useAuth, useSocket } from '@/components/providers';
import { soundFX } from '@/components/SoundEffects';
import { UltimateBoard } from '@/components/UltimateBoard';
import { formatMove } from '@/engine/notation';
import { applyMove, countBoardsWon, createInitialState } from '@/engine/rules';
import { GameState, Move, RecordedMove } from '@/engine/types';
import { cn } from '@/lib/utils';
import type { OnlineTimeControlKey } from '@/server/realtime/liveGames';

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

interface OnlineSlot {
  userId: string;
  username: string;
  elo: number;
  avatarColor: string;
}

export default function PlayOnlinePage() {
  const { user, refreshUser } = useAuth();
  const { socket, connected } = useSocket();

  const [tab, setTab] = useState<'online' | 'friend' | 'local'>('online');
  const [selectedTc, setSelectedTc] = useState<OnlineTimeControlKey>('blitz_3_0');
  const [rated, setRated] = useState(true);

  const [phase, setPhase] = useState<'lobby' | 'queued' | 'waiting_room' | 'playing' | 'gameover'>('lobby');
  const [roomCode, setRoomCode] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Active match state
  const [gameId, setGameId] = useState<string | null>(null);
  const [yourSide, setYourSide] = useState<'X' | 'O'>('X');
  const [playerX, setPlayerX] = useState<OnlineSlot | null>(null);
  const [playerO, setPlayerO] = useState<OnlineSlot | null>(null);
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

  // Client-side smooth clock display between server updates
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

  // Socket.IO event wiring
  useEffect(() => {
    if (!socket) return;

    const onQueued = () => {
      setErrorMsg(null);
      setPhase('queued');
    };

    const onRoomCreated = (data: { code: string }) => {
      setErrorMsg(null);
      setRoomCode(data.code);
      setPhase('waiting_room');
    };

    const onMatched = (data: {
      gameId: string;
      yourSide: 'X' | 'O';
      playerX: OnlineSlot;
      playerO: OnlineSlot;
      moves: RecordedMove[];
      clockXMs: number;
      clockOMs: number;
    }) => {
      setErrorMsg(null);
      setIsLocalMode(false);
      setGameId(data.gameId);
      setYourSide(data.yourSide);
      setPlayerX(data.playerX);
      setPlayerO(data.playerO);
      setMoves(data.moves);
      setViewPly(data.moves.length);
      setClockXMs(data.clockXMs);
      setClockOMs(data.clockOMs);
      setDrawOfferedBy(null);
      setChatMessages([]);
      setResultText('');
      setEloDeltaX(0);
      setEloDeltaO(0);
      setPhase('playing');
      soundFX.playCapture();
    };

    const onState = (data: {
      gameId: string;
      moves: RecordedMove[];
      clockXMs: number;
      clockOMs: number;
      drawOfferFrom: 'X' | 'O' | null;
    }) => {
      setMoves(data.moves);
      setViewPly(data.moves.length);
      setClockXMs(data.clockXMs);
      setClockOMs(data.clockOMs);
      setDrawOfferedBy(data.drawOfferFrom);
      soundFX.playMove();
    };

    const onDrawOffered = (data: { from: 'X' | 'O' }) => {
      setDrawOfferedBy(data.from);
    };

    const onChat = (data: { sender: string; text: string }) => {
      setChatMessages((prev) => [...prev, data]);
    };

    const onGameOver = (data: {
      gameId: string;
      result: 'X' | 'O' | 'draw';
      termination: string;
      eloDeltaX: number;
      eloDeltaO: number;
      clockXMs: number;
      clockOMs: number;
    }) => {
      setGameId(data.gameId);
      setClockXMs(data.clockXMs);
      setClockOMs(data.clockOMs);
      setEloDeltaX(data.eloDeltaX);
      setEloDeltaO(data.eloDeltaO);
      setPhase('gameover');

      const label =
        data.result === 'draw'
          ? `Game Drawn (${data.termination})`
          : `${data.result} Won by ${data.termination.replace('_', ' ')}`;
      setResultText(label);
      soundFX.playWin();
      void refreshUser();
    };

    const onError = (data: { message: string }) => {
      setErrorMsg(data.message);
    };

    socket.on('online:queued', onQueued);
    socket.on('online:room_created', onRoomCreated);
    socket.on('online:matched', onMatched);
    socket.on('online:state', onState);
    socket.on('online:draw_offered', onDrawOffered);
    socket.on('online:chat_msg', onChat);
    socket.on('online:game_over', onGameOver);
    socket.on('online:error', onError);

    return () => {
      socket.off('online:queued', onQueued);
      socket.off('online:room_created', onRoomCreated);
      socket.off('online:matched', onMatched);
      socket.off('online:state', onState);
      socket.off('online:draw_offered', onDrawOffered);
      socket.off('online:chat_msg', onChat);
      socket.off('online:game_over', onGameOver);
      socket.off('online:error', onError);
    };
  }, [socket, refreshUser]);

  const startLocalPassAndPlay = () => {
    setErrorMsg(null);
    setIsLocalMode(true);
    setGameId(null);
    setYourSide('X');
    setPlayerX({
      userId: user?.id ?? 'local_x',
      username: user ? `${user.username} (X)` : 'Player X',
      elo: user?.eloRapid ?? 1200,
      avatarColor: user?.avatarColor ?? '#e56b55',
    });
    setPlayerO({
      userId: 'local_o',
      username: 'Player O (Local)',
      elo: 1200,
      avatarColor: '#5bb2e6',
    });
    setMoves([]);
    setViewPly(0);
    setResultText('');
    setEloDeltaX(0);
    setEloDeltaO(0);
    setPhase('playing');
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
    if (!isMyTurn || !socket || !gameId) return;

    socket.emit('online:move', { gameId, move });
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
              avatarColor={topPlayer.avatarColor}
              clockMs={isLocalMode ? null : topSide === 'X' ? clockXMs : clockOMs}
              eloDelta={
                phase === 'gameover' ? (topSide === 'X' ? eloDeltaX : eloDeltaO) : null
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
                <span
                  className={cn(
                    'text-[11px] font-semibold px-2 py-0.5 rounded-full',
                    connected
                      ? 'bg-[var(--accent-green-dim)] text-[var(--accent-green)]'
                      : 'bg-[#5c8bb0]/20 text-[#93c5fd]'
                  )}
                >
                  {connected ? 'Live Server Ready' : 'Local Pass & Play Ready'}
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
                        Searching for opponent ({selectedTc.replace('_', ' ')})...
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          socket?.emit('online:queue_leave');
                          setPhase('lobby');
                        }}
                        className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold text-white cursor-pointer"
                      >
                        Cancel Search
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={!connected}
                      onClick={() =>
                        socket?.emit('online:queue_join', {
                          timeControl: selectedTc,
                          rated,
                        })
                      }
                      className="w-full py-3.5 rounded-xl bg-[var(--accent-green)] hover:bg-[var(--accent-green-hover)] text-white font-extrabold text-base shadow-lg cursor-pointer disabled:opacity-50"
                    >
                      Find Online Opponent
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
                    </div>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={!connected}
                        onClick={() =>
                          socket?.emit('online:room_create', {
                            timeControl: selectedTc,
                            rated,
                          })
                        }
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
                          disabled={!connected || !joinCodeInput.trim()}
                          onClick={() =>
                            socket?.emit('online:room_join', { code: joinCodeInput.trim() })
                          }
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
                        onClick={() => gameId && socket?.emit('online:draw_accept', { gameId })}
                        className="px-3 py-1.5 rounded-lg bg-[#f5b642] text-black text-xs font-extrabold cursor-pointer"
                      >
                        Accept Draw
                      </button>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => gameId && socket?.emit('online:draw_offer', { gameId })}
                      className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-[var(--bg-panel)] hover:bg-[var(--bg-panel-elevated)] border border-white/10 text-xs font-bold text-white cursor-pointer"
                    >
                      <Handshake className="w-4 h-4" />
                      <span>Offer Draw</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => gameId && socket?.emit('online:resign', { gameId })}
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
                        if (!chatInput.trim() || !gameId) return;
                        socket?.emit('online:chat', { gameId, text: chatInput.trim() });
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
