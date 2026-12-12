'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Bot,
  Flag,
  Lightbulb,
  Microscope,
  Play,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { BotAvatar } from '@/components/BotAvatar';
import { EvalBar } from '@/components/EvalBar';
import { MoveList } from '@/components/MoveList';
import { PlayerBanner } from '@/components/PlayerBanner';
import { useAuth } from '@/components/providers';
import { soundFX } from '@/components/SoundEffects';
import { UltimateBoard } from '@/components/UltimateBoard';
import { BOT_PROFILES, getBotById, pickBotQuip } from '@/engine/bots';
import { formatMove, stateToFen } from '@/engine/notation';
import {
  POPCOUNT_TABLE,
  applyMove,
  countBoardsWon,
  createInitialState,
} from '@/engine/rules';
import { EvalResult, GameState, Move, RecordedMove } from '@/engine/types';
import { engineClient } from '@/lib/engineClient';
import { cn } from '@/lib/utils';

export default function PlayBotsPage() {
  const { user, refreshUser } = useAuth();

  const [selectedBotId, setSelectedBotId] = useState<string>('martin-xo');
  const [playMode, setPlayMode] = useState<'challenge' | 'coach'>('challenge');
  const [sideChoice, setSideChoice] = useState<'X' | 'O' | 'random'>('X');
  const [userSide, setUserSide] = useState<'X' | 'O'>('X');

  const [phase, setPhase] = useState<'setup' | 'playing' | 'gameover'>('setup');
  const [moves, setMoves] = useState<RecordedMove[]>([]);
  const [viewPly, setViewPly] = useState<number>(0);
  const [botThinking, setBotThinking] = useState(false);
  const [botQuip, setBotQuip] = useState<string | null>(null);
  const [hintMove, setHintMove] = useState<Move | null>(null);

  const [liveEval, setLiveEval] = useState<EvalResult>({
    scoreCp: 0,
    mateIn: null,
    winPctX: 50,
    bestMove: null,
    pv: [],
    depth: 0,
    nodes: 0,
    lines: [],
  });

  const [savedGameId, setSavedGameId] = useState<string | null>(null);
  const [eloDelta, setEloDelta] = useState<number>(0);
  const [terminationText, setTerminationText] = useState<string>('');
  const savingRef = useRef(false);

  const bot = useMemo(() => getBotById(selectedBotId), [selectedBotId]);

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

  const isLatestView = viewPly === moves.length;
  const userTurnSymbol = userSide;
  const isUserTurn =
    phase === 'playing' &&
    isLatestView &&
    ((liveState.turn === 1 && userTurnSymbol === 'X') ||
      (liveState.turn === -1 && userTurnSymbol === 'O'));

  // Run live engine evaluation whenever position changes (for Eval Bar & Coach Mode)
  useEffect(() => {
    let cancelled = false;
    const fen = stateToFen(displayState);
    engineClient
      .evaluate(fen, { maxDepth: 5, maxTimeMs: 120, multiPV: 1 })
      .then((res) => {
        if (!cancelled) setLiveEval(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [displayState]);

  const persistCompletedGame = useCallback(
    async (
      finalMoves: RecordedMove[],
      result: 'X' | 'O' | 'draw',
      termination: string,
      side: 'X' | 'O'
    ) => {
      if (savingRef.current) return;
      savingRef.current = true;
      try {
        const res = await fetch('/api/games', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'bot',
            timeControl: 'untimed',
            rated: playMode === 'challenge',
            botId: bot.id,
            userSide: side,
            result,
            termination,
            moves: finalMoves.map((m) => ({ board: m.board, cell: m.cell })),
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            game: { id: string };
            eloDelta: number;
          };
          setSavedGameId(data.game.id);
          setEloDelta(data.eloDelta ?? 0);
          void refreshUser();
        }
      } finally {
        savingRef.current = false;
      }
    },
    [bot.id, playMode, refreshUser]
  );

  const finalizeIfTerminal = useCallback(
    (nextState: GameState, nextMoves: RecordedMove[], side: 'X' | 'O') => {
      if (nextState.status === 'playing') return false;
      const result: 'X' | 'O' | 'draw' =
        nextState.status === 'X_won' ? 'X' : nextState.status === 'O_won' ? 'O' : 'draw';
      const userWon = result === side;
      setPhase('gameover');
      setTerminationText(
        result === 'draw'
          ? 'Game Drawn'
          : userWon
            ? 'Victory! You won 3 macro boards in a row'
            : `${bot.name} won 3 macro boards in a row`
      );
      if (result === 'draw') {
        soundFX.playMove();
      } else if (userWon) {
        soundFX.playWin();
        setBotQuip(pickBotQuip(bot, 'botLoss'));
      } else {
        soundFX.playLoss();
        setBotQuip(pickBotQuip(bot, 'botWin'));
      }
      void persistCompletedGame(
        nextMoves,
        result,
        result === 'draw' ? 'draw' : 'macro_win',
        side
      );
      return true;
    },
    [bot, persistCompletedGame]
  );

  // Bot move scheduler
  useEffect(() => {
    if (phase !== 'playing' || liveState.status !== 'playing') return;
    const isBotTurn =
      (liveState.turn === 1 && userSide === 'O') ||
      (liveState.turn === -1 && userSide === 'X');
    if (!isBotTurn) return;

    let cancelled = false;
    setBotThinking(true);

    const thinkDelay = Math.min(850, Math.max(260, bot.timeMs + 180));
    const timer = setTimeout(async () => {
      try {
        const fen = stateToFen(liveState);
        const { move } = await engineClient.pickBotMove(fen, bot.id);
        if (cancelled) return;

        const botSymbol = liveState.turn === 1 ? 'X' : 'O';
        const nextState = applyMove(liveState, move);
        const nextMoveRecord: RecordedMove = {
          board: move.board,
          cell: move.cell,
          ply: moves.length + 1,
          player: botSymbol,
          notation: formatMove(move),
        };
        const nextMoves = [...moves, nextMoveRecord];

        const botMacroBefore = botSymbol === 'X' ? liveState.macroX : liveState.macroO;
        const botMacroAfter = botSymbol === 'X' ? nextState.macroX : nextState.macroO;
        const botCapturedBoard =
          POPCOUNT_TABLE[botMacroAfter] > POPCOUNT_TABLE[botMacroBefore];

        if (botCapturedBoard) {
          soundFX.playCapture();
          setBotQuip(pickBotQuip(bot, 'localWin'));
        } else {
          soundFX.playMove();
        }

        setMoves(nextMoves);
        setViewPly(nextMoves.length);
        setHintMove(null);
        finalizeIfTerminal(nextState, nextMoves, userSide);
      } finally {
        if (!cancelled) setBotThinking(false);
      }
    }, thinkDelay);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [phase, liveState, moves, userSide, bot, finalizeIfTerminal]);

  const startNewGame = (overrideBotId?: string) => {
    if (overrideBotId) setSelectedBotId(overrideBotId);
    const chosenBot = overrideBotId ? getBotById(overrideBotId) : bot;
    const resolvedSide: 'X' | 'O' =
      sideChoice === 'random' ? (Math.random() < 0.5 ? 'X' : 'O') : sideChoice;

    savingRef.current = false;
    setUserSide(resolvedSide);
    setMoves([]);
    setViewPly(0);
    setHintMove(null);
    setSavedGameId(null);
    setEloDelta(0);
    setTerminationText('');
    setBotThinking(false);
    setBotQuip(pickBotQuip(chosenBot, 'opening'));
    setPhase('playing');
  };

  const handleUserMove = (move: Move) => {
    if (!isUserTurn || botThinking) return;
    const playerSymbol = liveState.turn === 1 ? 'X' : 'O';
    const nextState = applyMove(liveState, move);
    const nextMoveRecord: RecordedMove = {
      board: move.board,
      cell: move.cell,
      ply: moves.length + 1,
      player: playerSymbol,
      notation: formatMove(move),
    };
    const nextMoves = [...moves, nextMoveRecord];

    const myMacroBefore = playerSymbol === 'X' ? liveState.macroX : liveState.macroO;
    const myMacroAfter = playerSymbol === 'X' ? nextState.macroX : nextState.macroO;
    if (POPCOUNT_TABLE[myMacroAfter] > POPCOUNT_TABLE[myMacroBefore]) {
      soundFX.playCapture();
    } else {
      soundFX.playMove();
    }

    if (nextState.status === 'playing' && nextState.activeBoard === -1) {
      setBotQuip(pickBotQuip(bot, 'freeMoveReceived'));
    }

    setMoves(nextMoves);
    setViewPly(nextMoves.length);
    setHintMove(null);
    finalizeIfTerminal(nextState, nextMoves, userSide);
  };

  const handleResign = () => {
    if (phase !== 'playing') return;
    const winner: 'X' | 'O' = userSide === 'X' ? 'O' : 'X';
    soundFX.playLoss();
    setPhase('gameover');
    setTerminationText('You resigned');
    setBotQuip(pickBotQuip(bot, 'botWin'));
    void persistCompletedGame(moves, winner, 'resign', userSide);
  };

  const handleTakeback = () => {
    if (playMode !== 'coach' || phase !== 'playing' || botThinking) return;
    // Undo back to user's previous turn
    if (moves.length >= 2) {
      const sliced = moves.slice(0, moves.length - 2);
      setMoves(sliced);
      setViewPly(sliced.length);
      setHintMove(null);
    } else if (moves.length === 1 && userSide === 'X') {
      setMoves([]);
      setViewPly(0);
      setHintMove(null);
    }
  };

  const showEvalBar = playMode === 'coach' || phase === 'gameover';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left/Center Board Column */}
        <div className="lg:col-span-7 xl:col-span-7 flex flex-col gap-3">
          {/* Top Player Banner (Bot) */}
          <PlayerBanner
            name={bot.name}
            elo={bot.elo}
            side={userSide === 'X' ? 'O' : 'X'}
            boardsWon={userSide === 'X' ? boardsWon.O : boardsWon.X}
            isTurn={
              phase === 'playing' &&
              ((liveState.turn === 1 && userSide === 'O') ||
                (liveState.turn === -1 && userSide === 'X'))
            }
            isBot
            botId={bot.id}
            thinkingText={botThinking ? 'Thinking...' : null}
            eloDelta={phase === 'gameover' ? -eloDelta : null}
          />

          {/* Bot Speech Bubble */}
          {botQuip && (
            <div className="rounded-xl bg-[var(--bg-panel)] border border-white/10 px-3.5 py-2 text-xs text-[var(--text-secondary)] flex items-center gap-2">
              <span className="font-bold text-white shrink-0">{bot.name}:</span>
              <span className="italic">&ldquo;{botQuip}&rdquo;</span>
            </div>
          )}

          {/* Eval Bar + Ultimate Board */}
          <div className="flex items-stretch gap-2.5 sm:gap-3 justify-center">
            {showEvalBar && (
              <EvalBar
                scoreCp={liveEval.scoreCp}
                mateIn={liveEval.mateIn}
                winPctX={liveEval.winPctX}
                orientation={userSide}
                className="min-h-[300px]"
              />
            )}

            <UltimateBoard
              state={displayState}
              onCellClick={handleUserMove}
              interactive={isUserTurn && !botThinking}
              lastMove={
                viewPly > 0 && moves[viewPly - 1]
                  ? { board: moves[viewPly - 1].board, cell: moves[viewPly - 1].cell }
                  : null
              }
              showRoutingHints={playMode === 'coach'}
              bestMoveOverlay={hintMove}
              className="flex-1 max-w-[540px]"
            />
          </div>

          {/* Bottom Player Banner (Human) */}
          <PlayerBanner
            name={user?.username ?? 'You'}
            elo={user?.eloBot ?? 1200}
            side={userSide}
            boardsWon={userSide === 'X' ? boardsWon.X : boardsWon.O}
            isTurn={isUserTurn}
            avatarColor={user?.avatarColor}
            eloDelta={phase === 'gameover' ? eloDelta : null}
          />
        </div>

        {/* Right Controls & Bot Selector */}
        <div className="lg:col-span-5 space-y-4">
          {/* Post-Game Summary Banner */}
          {phase === 'gameover' && (
            <div className="rounded-2xl bg-[var(--bg-panel)] border border-[var(--accent-green)]/50 p-5 shadow-xl space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent-green)]">
                    Match Complete
                  </span>
                  <h2 className="text-xl font-extrabold text-white mt-0.5">
                    {terminationText}
                  </h2>
                </div>
                {playMode === 'challenge' && (
                  <div className="text-right">
                    <div className="text-[10px] font-bold uppercase text-[var(--text-muted)]">
                      Bot Elo
                    </div>
                    <div
                      className={cn(
                        'font-mono-tabular text-lg font-extrabold',
                        eloDelta > 0
                          ? 'text-[var(--accent-green)]'
                          : eloDelta < 0
                            ? 'text-[#ff6b6b]'
                            : 'text-white'
                      )}
                    >
                      {user?.eloBot ?? 1200}{' '}
                      <span className="text-xs">
                        ({eloDelta >= 0 ? `+${eloDelta}` : eloDelta})
                      </span>
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                {savedGameId ? (
                  <Link
                    href={`/review/${savedGameId}`}
                    className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[var(--accent-green)] hover:bg-[var(--accent-green-hover)] text-white font-extrabold text-sm shadow-lg"
                  >
                    <Microscope className="w-4 h-4" />
                    <span>Game Review</span>
                  </Link>
                ) : (
                  <div className="flex items-center justify-center py-2.5 px-4 rounded-xl bg-white/10 text-xs text-[var(--text-secondary)]">
                    Saving game...
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => startNewGame()}
                  className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[var(--bg-panel-elevated)] hover:bg-[var(--bg-panel-hover)] text-white font-bold text-sm cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Play Again</span>
                </button>
              </div>
            </div>
          )}

          {/* Setup / Bot Roster */}
          {phase === 'setup' ? (
            <div className="rounded-2xl bg-[var(--bg-panel)] border border-white/10 p-5 space-y-4 shadow-lg">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Bot className="w-5 h-5 text-[var(--accent-green)]" />
                  <h1 className="text-lg font-extrabold text-white">Choose a Bot</h1>
                </div>
                <span className="text-xs font-mono-tabular text-[var(--text-muted)]">
                  Your Bot Elo: {user?.eloBot ?? 1200}
                </span>
              </div>

              {/* 8 Bot Cards */}
              <div className="grid grid-cols-2 gap-2 max-h-72 overflow-y-auto pr-1">
                {BOT_PROFILES.map((b) => {
                  const selected = b.id === selectedBotId;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setSelectedBotId(b.id)}
                      className={cn(
                        'flex items-center gap-2.5 p-2.5 rounded-xl border text-left cursor-pointer transition-all',
                        selected
                          ? 'bg-[var(--accent-green-dim)] border-[var(--accent-green)] shadow-md'
                          : 'bg-[var(--bg-sidebar)] border-white/8 hover:border-white/20'
                      )}
                    >
                      <BotAvatar botId={b.id} size={40} />
                      <div className="min-w-0">
                        <div className="font-bold text-xs sm:text-sm text-white truncate">
                          {b.name}
                        </div>
                        <div className="font-mono-tabular text-[11px] font-bold text-[var(--accent-green)]">
                          {b.elo} · {b.tier}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Selected Bot Bio */}
              <div className="rounded-xl bg-[var(--bg-sidebar)] border border-white/8 p-3 flex items-center gap-3">
                <BotAvatar botId={bot.id} size={48} />
                <div>
                  <div className="text-sm font-extrabold text-white">
                    {bot.name} <span className="font-mono-tabular text-xs text-[var(--text-muted)]">({bot.elo})</span>
                  </div>
                  <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                    {bot.description}
                  </div>
                </div>
              </div>

              {/* Mode Selector */}
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                  Mode
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPlayMode('challenge')}
                    className={cn(
                      'p-3 rounded-xl border text-left cursor-pointer transition-colors',
                      playMode === 'challenge'
                        ? 'bg-[var(--bg-panel-elevated)] border-[var(--accent-green)]'
                        : 'bg-[var(--bg-sidebar)] border-white/8 hover:border-white/20'
                    )}
                  >
                    <div className="text-xs font-extrabold text-white flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5 text-[var(--accent-green)]" />
                      <span>Challenge (Rated)</span>
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      No eval bar or hints · Counts for Bot Elo
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setPlayMode('coach')}
                    className={cn(
                      'p-3 rounded-xl border text-left cursor-pointer transition-colors',
                      playMode === 'coach'
                        ? 'bg-[var(--bg-panel-elevated)] border-[#5c8bb0]'
                        : 'bg-[var(--bg-sidebar)] border-white/8 hover:border-white/20'
                    )}
                  >
                    <div className="text-xs font-extrabold text-white flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-[#5c8bb0]" />
                      <span>Coach Mode</span>
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      Live Eval Bar, Hints &amp; Takebacks
                    </div>
                  </button>
                </div>
              </div>

              {/* Side Picker */}
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)] mb-2">
                  Play As
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { id: 'X', label: 'X (First)' },
                      { id: 'O', label: 'O (Second)' },
                      { id: 'random', label: 'Random' },
                    ] as const
                  ).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setSideChoice(s.id)}
                      className={cn(
                        'py-2 rounded-lg text-xs font-bold border cursor-pointer',
                        sideChoice === s.id
                          ? 'bg-[var(--bg-panel-elevated)] border-white/40 text-white'
                          : 'bg-[var(--bg-sidebar)] border-white/8 text-[var(--text-secondary)]'
                      )}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => startNewGame()}
                className="w-full py-3.5 rounded-xl bg-[var(--accent-green)] hover:bg-[var(--accent-green-hover)] text-white font-extrabold text-base shadow-lg flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                <Play className="w-5 h-5 fill-current" />
                <span>Play {bot.name}</span>
              </button>
            </div>
          ) : (
            /* In-Game Move List & Controls */
            <div className="space-y-3">
              <MoveList
                moves={moves}
                currentPly={viewPly}
                onSelectPly={setViewPly}
              />

              {phase === 'playing' && (
                <div className="rounded-xl bg-[var(--bg-panel)] border border-white/10 p-3 flex flex-wrap gap-2">
                  {playMode === 'coach' && (
                    <>
                      <button
                        type="button"
                        disabled={!isUserTurn || !liveEval.bestMove}
                        onClick={() => setHintMove(liveEval.bestMove)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#f5b642]/20 hover:bg-[#f5b642]/30 text-[#f5b642] text-xs font-bold cursor-pointer disabled:opacity-40"
                      >
                        <Lightbulb className="w-4 h-4" />
                        <span>Hint</span>
                      </button>

                      <button
                        type="button"
                        disabled={moves.length === 0 || botThinking}
                        onClick={handleTakeback}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[var(--bg-panel-elevated)] hover:bg-[var(--bg-panel-hover)] text-white text-xs font-bold cursor-pointer disabled:opacity-40"
                      >
                        <Undo2 className="w-4 h-4" />
                        <span>Takeback</span>
                      </button>
                    </>
                  )}

                  <button
                    type="button"
                    onClick={handleResign}
                    className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-[#ca3431]/20 hover:bg-[#ca3431]/35 text-[#ff8785] text-xs font-bold cursor-pointer"
                  >
                    <Flag className="w-4 h-4" />
                    <span>Resign</span>
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setPhase('setup');
                  setMoves([]);
                  setViewPly(0);
                  setBotQuip(null);
                  setSavedGameId(null);
                }}
                className="w-full py-2.5 rounded-xl bg-[var(--bg-panel)] hover:bg-[var(--bg-panel-elevated)] border border-white/10 text-xs font-bold text-[var(--text-secondary)] hover:text-white cursor-pointer"
              >
                Change Bot / New Setup
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
