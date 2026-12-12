'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { useAuth, useSocket } from '@/components/providers';
import { PuzzleComboBar } from '@/components/PuzzleComboBar';
import { soundFX } from '@/components/SoundEffects';
import { UltimateBoard } from '@/components/UltimateBoard';
import { fenToState } from '@/engine/notation';
import { applyMove } from '@/engine/rules';
import { GameState, Move, PuzzleRecord } from '@/engine/types';
import { cn, formatClock } from '@/lib/utils';

interface BattleCompetitorState {
  userId: string;
  username: string;
  elo: number;
  avatarColor: string;
  isBot: boolean;
  score: number;
  strikes: number;
  puzzleIndex: number;
  results: boolean[];
  finished: boolean;
}

const BATTLE_DURATION_MS = 180_000;

export default function PuzzleBattlePage() {
  const { user, refreshUser } = useAuth();
  const { socket, connected } = useSocket();

  const [phase, setPhase] = useState<'lobby' | 'queued' | 'waiting_room' | 'playing' | 'summary'>('lobby');
  const [roomCode, setRoomCode] = useState('');
  const [joinInput, setJoinInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [localBotMode, setLocalBotMode] = useState(false);

  // Active battle state
  const [battleId, setBattleId] = useState<string | null>(null);
  const [yourRole, setYourRole] = useState<'A' | 'B'>('A');
  const [playerA, setPlayerA] = useState<BattleCompetitorState | null>(null);
  const [playerB, setPlayerB] = useState<BattleCompetitorState | null>(null);
  const [puzzles, setPuzzles] = useState<PuzzleRecord[]>([]);
  const [endsAt, setEndsAt] = useState<number>(0);
  const [remainingMs, setRemainingMs] = useState<number>(BATTLE_DURATION_MS);
  const [winnerId, setWinnerId] = useState<string | null>(null);

  // Local puzzle step state
  const [state, setState] = useState<GameState | null>(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [isAutoReplying, setIsAutoReplying] = useState(false);
  const [wrongFlash, setWrongFlash] = useState<Move | null>(null);

  const botTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finishedRef = useRef(false);

  const me = yourRole === 'A' ? playerA : playerB;
  const opp = yourRole === 'A' ? playerB : playerA;
  const currentPuzzle = me && puzzles[me.puzzleIndex] ? puzzles[me.puzzleIndex] : null;

  const finalizeLocalBattle = useCallback(
    (finalA: BattleCompetitorState, finalB: BattleCompetitorState) => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      if (botTimerRef.current) clearTimeout(botTimerRef.current);

      let winId = 'draw';
      if (finalA.score > finalB.score) winId = finalA.userId;
      else if (finalB.score > finalA.score) winId = finalB.userId;
      else if (finalA.strikes < finalB.strikes) winId = finalA.userId;
      else if (finalB.strikes < finalA.strikes) winId = finalB.userId;

      setWinnerId(winId);
      setPlayerA(finalA);
      setPlayerB(finalB);
      setPhase('summary');
      soundFX.playWin();

      const wonBool = winId === 'draw' ? null : winId === finalA.userId;
      void fetch('/api/puzzles/rush', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'battle',
          score: finalA.score,
          strikes: finalA.strikes,
          opponentName: finalB.username,
          opponentScore: finalB.score,
          won: wonBool,
          details: { myResults: finalA.results, oppResults: finalB.results },
        }),
      })
        .then(() => refreshUser())
        .catch(() => {});
    },
    [refreshUser]
  );

  // Timer loop
  useEffect(() => {
    if (phase !== 'playing') return;
    const interval = setInterval(() => {
      const rem = Math.max(0, endsAt - Date.now());
      setRemainingMs(rem);
      if (localBotMode && rem <= 0 && playerA && playerB && !finishedRef.current) {
        clearInterval(interval);
        finalizeLocalBattle(playerA, playerB);
      }
    }, 250);
    return () => clearInterval(interval);
  }, [phase, endsAt, localBotMode, playerA, playerB, finalizeLocalBattle]);

  // Local Rival Bot turn scheduler (used when Socket.IO is unavailable on serverless hosting)
  useEffect(() => {
    if (!localBotMode || phase !== 'playing' || !playerA || !playerB || finishedRef.current) return;

    // Early finish checks matching server logic
    if (
      (playerA.finished && playerB.finished) ||
      (playerA.finished && playerB.score > playerA.score) ||
      (playerB.finished && playerA.score > playerB.score)
    ) {
      finalizeLocalBattle(playerA, playerB);
      return;
    }

    if (playerB.finished) return;
    const botPuzzle = puzzles[playerB.puzzleIndex];
    if (!botPuzzle) return;

    const diffRatio = Math.max(0.5, botPuzzle.rating / Math.max(600, playerB.elo));
    const delayMs = 4500 + diffRatio * 3400 + Math.random() * 3500;

    botTimerRef.current = setTimeout(() => {
      if (finishedRef.current) return;
      const failChance = Math.min(0.45, Math.max(0.06, (botPuzzle.rating - playerB.elo + 150) / 1400));
      const solved = Math.random() >= failChance;

      const nextStrikes = playerB.strikes + (solved ? 0 : 1);
      const nextIndex = playerB.puzzleIndex + 1;
      const nextB: BattleCompetitorState = {
        ...playerB,
        score: playerB.score + (solved ? 1 : 0),
        strikes: nextStrikes,
        puzzleIndex: nextIndex,
        results: [...playerB.results, solved],
        finished: nextStrikes >= 3 || nextIndex >= puzzles.length,
      };
      setPlayerB(nextB);
    }, delayMs);

    return () => {
      if (botTimerRef.current) clearTimeout(botTimerRef.current);
    };
  }, [localBotMode, phase, playerA, playerB, puzzles, finalizeLocalBattle]);

  // Socket.IO events (when connected to custom Node server)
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

    const onStarted = (data: {
      battleId: string;
      yourRole: 'A' | 'B';
      endsAt: number;
      puzzles: PuzzleRecord[];
      playerA: BattleCompetitorState;
      playerB: BattleCompetitorState;
    }) => {
      setErrorMsg(null);
      setLocalBotMode(false);
      finishedRef.current = false;
      setBattleId(data.battleId);
      setYourRole(data.yourRole);
      setEndsAt(data.endsAt);
      setRemainingMs(Math.max(0, data.endsAt - Date.now()));
      setPuzzles(data.puzzles);
      setPlayerA(data.playerA);
      setPlayerB(data.playerB);
      setWinnerId(null);
      if (data.puzzles[0]) {
        setState(fenToState(data.puzzles[0].fen));
        setStepIdx(0);
      }
      setPhase('playing');
      soundFX.playCapture();
    };

    const onUpdate = (data: {
      battleId: string;
      playerA: BattleCompetitorState;
      playerB: BattleCompetitorState;
    }) => {
      setPlayerA(data.playerA);
      setPlayerB(data.playerB);
    };

    const onOver = (data: {
      winnerId: string;
      playerA: BattleCompetitorState;
      playerB: BattleCompetitorState;
    }) => {
      setWinnerId(data.winnerId);
      setPlayerA(data.playerA);
      setPlayerB(data.playerB);
      setPhase('summary');
      soundFX.playWin();
      void refreshUser();
    };

    const onError = (data: { message: string }) => {
      setErrorMsg(data.message);
    };

    socket.on('battle:queued', onQueued);
    socket.on('battle:room_created', onRoomCreated);
    socket.on('battle:started', onStarted);
    socket.on('battle:update', onUpdate);
    socket.on('battle:over', onOver);
    socket.on('battle:error', onError);

    return () => {
      socket.off('battle:queued', onQueued);
      socket.off('battle:room_created', onRoomCreated);
      socket.off('battle:started', onStarted);
      socket.off('battle:update', onUpdate);
      socket.off('battle:over', onOver);
      socket.off('battle:error', onError);
    };
  }, [socket, refreshUser]);

  const startLocalRivalBotBattle = async () => {
    setErrorMsg(null);
    try {
      const res = await fetch('/api/puzzles/rush?count=40', { cache: 'no-store' });
      const data = (await res.json()) as { puzzles?: PuzzleRecord[] };
      const deck = (data.puzzles ?? []).sort((a, b) => a.rating - b.rating);
      if (deck.length === 0) {
        setErrorMsg('No puzzles available.');
        return;
      }

      const myElo = user?.eloPuzzle ?? 1200;
      const rivalNames = ['Rival_Elena', 'Rival_Viktor', 'Rival_Nadia', 'Rival_Sven', 'Rival_Emir'];
      const rivalName = rivalNames[Math.floor(Math.random() * rivalNames.length)];
      const rivalElo = Math.max(750, Math.min(2200, myElo + Math.floor(Math.random() * 140) - 70));

      const compA: BattleCompetitorState = {
        userId: user?.id ?? 'local_player',
        username: user?.username ?? 'You',
        elo: myElo,
        avatarColor: user?.avatarColor ?? '#81b64c',
        isBot: false,
        score: 0,
        strikes: 0,
        puzzleIndex: 0,
        results: [],
        finished: false,
      };
      const compB: BattleCompetitorState = {
        userId: 'rival_bot',
        username: rivalName,
        elo: rivalElo,
        avatarColor: '#e68a2e',
        isBot: true,
        score: 0,
        strikes: 0,
        puzzleIndex: 0,
        results: [],
        finished: false,
      };

      finishedRef.current = false;
      setLocalBotMode(true);
      setBattleId(`local_${Date.now()}`);
      setYourRole('A');
      setPuzzles(deck);
      setPlayerA(compA);
      setPlayerB(compB);
      setWinnerId(null);
      const endTs = Date.now() + BATTLE_DURATION_MS;
      setEndsAt(endTs);
      setRemainingMs(BATTLE_DURATION_MS);
      setState(fenToState(deck[0].fen));
      setStepIdx(0);
      setIsAutoReplying(false);
      setPhase('playing');
      soundFX.playCapture();
    } catch {
      setErrorMsg('Failed to initialize Puzzle Battle deck.');
    }
  };

  const handleStartBotClick = () => {
    if (connected && socket) {
      socket.emit('battle:start_bot');
    } else {
      void startLocalRivalBotBattle();
    }
  };

  const handleFindOpponentClick = () => {
    if (connected && socket) {
      socket.emit('battle:queue');
    } else {
      void startLocalRivalBotBattle();
    }
  };

  const loadPuzzleAt = (idx: number) => {
    if (puzzles[idx]) {
      setState(fenToState(puzzles[idx].fen));
      setStepIdx(0);
      setIsAutoReplying(false);
    }
  };

  const submitMyPuzzleResult = (myIdx: number, solved: boolean) => {
    if (localBotMode && playerA) {
      const nextStrikes = playerA.strikes + (solved ? 0 : 1);
      const nextIdx = myIdx + 1;
      const nextA: BattleCompetitorState = {
        ...playerA,
        score: playerA.score + (solved ? 1 : 0),
        strikes: nextStrikes,
        puzzleIndex: nextIdx,
        results: [...playerA.results, solved],
        finished: nextStrikes >= 3 || nextIdx >= puzzles.length,
      };
      setPlayerA(nextA);
      if (!nextA.finished) loadPuzzleAt(nextIdx);
      return;
    }

    socket?.emit('battle:submit_puzzle', {
      battleId,
      puzzleIndex: myIdx,
      solved,
    });
    loadPuzzleAt(myIdx + 1);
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
        submitMyPuzzleResult(me.puzzleIndex, true);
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
        submitMyPuzzleResult(myIdx, false);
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
            <span
              className={cn(
                'text-[11px] font-bold px-2.5 py-0.5 rounded-full',
                connected
                  ? 'bg-[var(--accent-green-dim)] text-[var(--accent-green)]'
                  : 'bg-[#5c8bb0]/20 text-[#93c5fd]'
              )}
            >
              {connected ? 'Live PvP + Bot' : 'Rival Bot Ready'}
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
                Matching opponent... (auto-pairs with an Elo Rival Bot in 5s if queue is quiet)
              </div>
              <button
                type="button"
                onClick={() => {
                  socket?.emit('battle:cancel');
                  setPhase('lobby');
                }}
                className="px-4 py-2 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold text-white cursor-pointer"
              >
                Cancel
              </button>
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
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={handleFindOpponentClick}
                  className="py-3.5 px-4 rounded-xl bg-[var(--accent-green)] hover:bg-[var(--accent-green-hover)] text-white font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer shadow-lg"
                >
                  <Swords className="w-4.5 h-4.5" />
                  <span>{connected ? 'Find Battle Opponent' : 'Quick Rival Battle'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleStartBotClick}
                  className="py-3.5 px-4 rounded-xl bg-[#e68a2e] hover:opacity-90 text-white font-extrabold text-sm flex items-center justify-center gap-2 cursor-pointer shadow-lg"
                >
                  <Bot className="w-4.5 h-4.5" />
                  <span>Battle Rival Bot Now</span>
                </button>
              </div>

              <div className="border-t border-white/8 pt-4 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <span>Challenge a Friend (Socket.IO Live)</span>
                  {!connected && <span className="text-[10px] normal-case text-[#93c5fd]">Requires Node server</span>}
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    disabled={!connected}
                    onClick={() => socket?.emit('battle:create_room')}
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
                      disabled={!connected || !joinInput.trim()}
                      onClick={() => socket?.emit('battle:join_room', { code: joinInput.trim() })}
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
