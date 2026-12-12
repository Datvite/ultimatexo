import crypto from 'crypto';
import type { Server, Socket } from 'socket.io';
import { PuzzleRecord } from '@/engine/types';
import { getUserBySessionId, parseSessionCookieFromHeader } from '../auth';
import { getDb, rowToPuzzleRecord } from '../db';

const BATTLE_DURATION_MS = 180_000; // 3 minutes
const MAX_STRIKES = 3;

interface BattleCompetitor {
  socketId: string | null; // null for Rival Bot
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

interface BattleRoom {
  code: string;
  host: {
    socketId: string;
    userId: string;
    username: string;
    elo: number;
    avatarColor: string;
  };
  createdAt: number;
}

interface ActiveBattle {
  id: string;
  roomId: string;
  puzzles: PuzzleRecord[];
  startedAt: number;
  endsAt: number;
  playerA: BattleCompetitor;
  playerB: BattleCompetitor;
  ended: boolean;
  botTimeout?: NodeJS.Timeout;
  endTimeout?: NodeJS.Timeout;
}

function getBattleDeck(count = 40): PuzzleRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM puzzles ORDER BY move_count ASC, rating ASC')
    .all();

  if (rows.length === 0) return [];
  const allPuzzles = rows.map(rowToPuzzleRecord);

  // Escalate both rating (700 -> 2600) AND combination depth (1-2 -> 2 -> 3 -> 4-5 moves)
  const deck: PuzzleRecord[] = [];
  const usedIds = new Set<string>();

  for (let i = 0; i < count; i++) {
    let minMoves = 2;
    let maxMoves = 2;
    let targetRating = 1100;

    if (i <= 2) {
      minMoves = 1;
      maxMoves = 2;
      targetRating = 750 + i * 90;
    } else if (i <= 9) {
      minMoves = 2;
      maxMoves = 2;
      targetRating = 1000 + (i - 3) * 65;
    } else if (i <= 21) {
      minMoves = 2;
      maxMoves = 3;
      targetRating = 1400 + (i - 10) * 45;
    } else if (i <= 31) {
      minMoves = 3;
      maxMoves = 4;
      targetRating = 1850 + (i - 22) * 45;
    } else {
      minMoves = 4;
      maxMoves = 5;
      targetRating = 2200 + (i - 32) * 50;
    }

    const candidates = allPuzzles.filter(
      (p) =>
        !usedIds.has(p.id) &&
        p.playerMoveCount >= minMoves &&
        p.playerMoveCount <= maxMoves &&
        Math.abs(p.rating - targetRating) <= 320
    );

    const fallbackPool =
      candidates.length > 0
        ? candidates
        : allPuzzles.filter(
            (p) => !usedIds.has(p.id) && p.playerMoveCount >= minMoves
          );

    const finalPool =
      fallbackPool.length > 0
        ? fallbackPool
        : allPuzzles.filter((p) => !usedIds.has(p.id));

    if (finalPool.length === 0) break;

    const pick = finalPool[Math.floor(Math.random() * Math.min(8, finalPool.length))];
    usedIds.add(pick.id);
    deck.push(pick);
  }

  return deck;
}

function getUserProfileForBattle(socket: Socket) {
  const sid = parseSessionCookieFromHeader(socket.handshake.headers.cookie);
  const user = getUserBySessionId(sid);
  if (user) {
    return {
      socketId: socket.id,
      userId: user.id,
      username: user.username,
      elo: user.eloPuzzle,
      avatarColor: user.avatarColor,
    };
  }
  return {
    socketId: socket.id,
    userId: `anon_${socket.id}`,
    username: `Guest_${socket.id.slice(0, 4)}`,
    elo: 1200,
    avatarColor: '#81b64c',
  };
}

export function registerPuzzleBattleHandlers(io: Server): void {
  const waitingQueue = new Map<
    string,
    {
      socket: Socket;
      user: ReturnType<typeof getUserProfileForBattle>;
      fallbackTimer: NodeJS.Timeout;
    }
  >();
  const rooms = new Map<string, BattleRoom>();
  const battles = new Map<string, ActiveBattle>();

  function serializeCompetitor(c: BattleCompetitor) {
    return {
      userId: c.userId,
      username: c.username,
      elo: c.elo,
      avatarColor: c.avatarColor,
      isBot: c.isBot,
      score: c.score,
      strikes: c.strikes,
      puzzleIndex: c.puzzleIndex,
      results: c.results,
      finished: c.finished,
    };
  }

  function finishBattle(battle: ActiveBattle) {
    if (battle.ended) return;
    battle.ended = true;
    if (battle.botTimeout) clearTimeout(battle.botTimeout);
    if (battle.endTimeout) clearTimeout(battle.endTimeout);

    const a = battle.playerA;
    const b = battle.playerB;

    let winnerId: string | 'draw' = 'draw';
    if (a.score > b.score) winnerId = a.userId;
    else if (b.score > a.score) winnerId = b.userId;
    else if (a.strikes < b.strikes) winnerId = a.userId;
    else if (b.strikes < a.strikes) winnerId = b.userId;

    const db = getDb();
    const recordRun = (me: BattleCompetitor, opp: BattleCompetitor) => {
      if (me.isBot || me.userId.startsWith('anon_')) return;
      const wonFlag = winnerId === 'draw' ? null : winnerId === me.userId ? 1 : 0;
      db.prepare(
        `INSERT INTO puzzle_runs (
          id, user_id, mode, score, strikes, opponent_name, opponent_score, won, details_json, created_at
        ) VALUES (?, ?, 'battle', ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        `prun_${crypto.randomUUID()}`,
        me.userId,
        me.score,
        me.strikes,
        opp.username,
        opp.score,
        wonFlag,
        JSON.stringify({ myResults: me.results, oppResults: opp.results }),
        Date.now()
      );
      if (wonFlag === 1) {
        db.prepare('UPDATE users SET battle_wins = battle_wins + 1 WHERE id = ?').run(me.userId);
      } else if (wonFlag === 0) {
        db.prepare('UPDATE users SET battle_losses = battle_losses + 1 WHERE id = ?').run(me.userId);
      }
    };

    recordRun(a, b);
    recordRun(b, a);

    io.to(battle.roomId).emit('battle:over', {
      battleId: battle.id,
      winnerId,
      playerA: serializeCompetitor(a),
      playerB: serializeCompetitor(b),
      puzzles: battle.puzzles,
    });

    setTimeout(() => {
      battles.delete(battle.id);
    }, 30_000);
  }

  function checkEarlyFinish(battle: ActiveBattle) {
    const a = battle.playerA;
    const b = battle.playerB;

    // If both finished (struck out or completed deck)
    if (a.finished && b.finished) {
      finishBattle(battle);
      return;
    }
    // If one struck out and the other already has strictly higher score
    if (a.finished && b.score > a.score) {
      finishBattle(battle);
      return;
    }
    if (b.finished && a.score > b.score) {
      finishBattle(battle);
    }
  }

  function scheduleBotTurn(battle: ActiveBattle) {
    if (battle.ended || !battle.playerB.isBot || battle.playerB.finished) return;
    const bot = battle.playerB;
    const puzzle = battle.puzzles[bot.puzzleIndex];
    if (!puzzle) {
      bot.finished = true;
      checkEarlyFinish(battle);
      return;
    }

    // Realistic solve duration based on puzzle difficulty vs bot rating
    const diffRatio = Math.max(0.5, puzzle.rating / Math.max(600, bot.elo));
    const baseMs = 4200 + diffRatio * 3400 + Math.random() * 3800;

    battle.botTimeout = setTimeout(() => {
      if (battle.ended || bot.finished) return;
      const failChance = Math.min(0.45, Math.max(0.05, (puzzle.rating - bot.elo + 150) / 1400));
      const solved = Math.random() >= failChance;

      bot.results.push(solved);
      if (solved) bot.score += 1;
      else bot.strikes += 1;
      bot.puzzleIndex += 1;

      if (bot.strikes >= MAX_STRIKES || bot.puzzleIndex >= battle.puzzles.length) {
        bot.finished = true;
      }

      io.to(battle.roomId).emit('battle:update', {
        battleId: battle.id,
        remainingMs: Math.max(0, battle.endsAt - Date.now()),
        playerA: serializeCompetitor(battle.playerA),
        playerB: serializeCompetitor(bot),
      });

      checkEarlyFinish(battle);
      if (!battle.ended && !bot.finished) {
        scheduleBotTurn(battle);
      }
    }, baseMs);
  }

  function startBattle(
    sockA: Socket,
    userA: ReturnType<typeof getUserProfileForBattle>,
    sockB: Socket | null,
    userB: { userId: string; username: string; elo: number; avatarColor: string; isBot: boolean }
  ) {
    const puzzles = getBattleDeck(40);
    if (puzzles.length === 0) {
      sockA.emit('battle:error', { message: 'Puzzle bank is empty. Run npm run seed:puzzles.' });
      return;
    }

    const battleId = `btl_${crypto.randomUUID()}`;
    const roomId = `battle_${battleId}`;
    const now = Date.now();

    const playerA: BattleCompetitor = {
      socketId: sockA.id,
      userId: userA.userId,
      username: userA.username,
      elo: userA.elo,
      avatarColor: userA.avatarColor,
      isBot: false,
      score: 0,
      strikes: 0,
      puzzleIndex: 0,
      results: [],
      finished: false,
    };

    const playerB: BattleCompetitor = {
      socketId: sockB ? sockB.id : null,
      userId: userB.userId,
      username: userB.username,
      elo: userB.elo,
      avatarColor: userB.avatarColor,
      isBot: userB.isBot,
      score: 0,
      strikes: 0,
      puzzleIndex: 0,
      results: [],
      finished: false,
    };

    const battle: ActiveBattle = {
      id: battleId,
      roomId,
      puzzles,
      startedAt: now,
      endsAt: now + BATTLE_DURATION_MS,
      playerA,
      playerB,
      ended: false,
    };

    battle.endTimeout = setTimeout(() => {
      finishBattle(battle);
    }, BATTLE_DURATION_MS);

    battles.set(battleId, battle);
    sockA.join(roomId);
    sockB?.join(roomId);

    const payloadBase = {
      battleId,
      durationMs: BATTLE_DURATION_MS,
      endsAt: battle.endsAt,
      puzzles,
      playerA: serializeCompetitor(playerA),
      playerB: serializeCompetitor(playerB),
    };

    sockA.emit('battle:started', { ...payloadBase, yourRole: 'A' });
    sockB?.emit('battle:started', { ...payloadBase, yourRole: 'B' });

    if (playerB.isBot) {
      scheduleBotTurn(battle);
    }
  }

  function launchRivalBotBattle(sock: Socket, user: ReturnType<typeof getUserProfileForBattle>) {
    const rivalElo = Math.max(700, Math.min(2100, user.elo + Math.floor(Math.random() * 140) - 70));
    const rivalNames = ['Rival_Elena', 'Rival_Viktor', 'Rival_Nadia', 'Rival_Sven', 'Rival_Emir'];
    const name = rivalNames[Math.floor(Math.random() * rivalNames.length)];
    startBattle(sock, user, null, {
      userId: `rival_${crypto.randomBytes(3).toString('hex')}`,
      username: name,
      elo: rivalElo,
      avatarColor: '#e68a2e',
      isBot: true,
    });
  }

  io.on('connection', (socket: Socket) => {
    socket.on('battle:queue', () => {
      const user = getUserProfileForBattle(socket);
      // Pair with another waiting human if present
      let matched: {
        socket: Socket;
        user: ReturnType<typeof getUserProfileForBattle>;
        fallbackTimer: NodeJS.Timeout;
      } | null = null;

      for (const entry of waitingQueue.values()) {
        if (entry.socket.id !== socket.id && entry.user.userId !== user.userId) {
          matched = entry;
          break;
        }
      }

      if (matched) {
        clearTimeout(matched.fallbackTimer);
        waitingQueue.delete(matched.socket.id);
        startBattle(matched.socket, matched.user, socket, { ...user, isBot: false });
        return;
      }

      const fallbackTimer = setTimeout(() => {
        const current = waitingQueue.get(socket.id);
        if (!current) return;
        waitingQueue.delete(socket.id);
        launchRivalBotBattle(socket, user);
      }, 5000);

      waitingQueue.set(socket.id, { socket, user, fallbackTimer });
      socket.emit('battle:queued', { fallbackInMs: 5000 });
    });

    socket.on('battle:cancel', () => {
      const existing = waitingQueue.get(socket.id);
      if (existing) {
        clearTimeout(existing.fallbackTimer);
        waitingQueue.delete(socket.id);
      }
    });

    socket.on('battle:start_bot', () => {
      const existing = waitingQueue.get(socket.id);
      if (existing) {
        clearTimeout(existing.fallbackTimer);
        waitingQueue.delete(socket.id);
      }
      const user = getUserProfileForBattle(socket);
      launchRivalBotBattle(socket, user);
    });

    socket.on('battle:create_room', () => {
      const code = `BATTLE-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const user = getUserProfileForBattle(socket);
      rooms.set(code, { code, host: user, createdAt: Date.now() });
      socket.emit('battle:room_created', { code });
    });

    socket.on('battle:join_room', (payload: { code: string }) => {
      const cleanCode = String(payload?.code ?? '').trim().toUpperCase();
      const room = rooms.get(cleanCode);
      if (!room) {
        socket.emit('battle:error', { message: `Battle room ${cleanCode} not found.` });
        return;
      }
      if (room.host.socketId === socket.id) {
        socket.emit('battle:error', { message: 'Share this code with another browser/player to join.' });
        return;
      }
      const hostSocket = io.sockets.sockets.get(room.host.socketId);
      if (!hostSocket) {
        rooms.delete(cleanCode);
        socket.emit('battle:error', { message: 'Host disconnected.' });
        return;
      }
      rooms.delete(cleanCode);
      const guest = getUserProfileForBattle(socket);
      startBattle(hostSocket, room.host, socket, { ...guest, isBot: false });
    });

    socket.on(
      'battle:submit_puzzle',
      (payload: { battleId: string; puzzleIndex: number; solved: boolean }) => {
        const battle = battles.get(payload?.battleId);
        if (!battle || battle.ended) return;

        const comp =
          battle.playerA.socketId === socket.id
            ? battle.playerA
            : battle.playerB.socketId === socket.id
              ? battle.playerB
              : null;

        if (!comp || comp.finished) return;
        if (payload.puzzleIndex !== comp.puzzleIndex) return;

        comp.results.push(Boolean(payload.solved));
        if (payload.solved) comp.score += 1;
        else comp.strikes += 1;
        comp.puzzleIndex += 1;

        if (comp.strikes >= MAX_STRIKES || comp.puzzleIndex >= battle.puzzles.length) {
          comp.finished = true;
        }

        io.to(battle.roomId).emit('battle:update', {
          battleId: battle.id,
          remainingMs: Math.max(0, battle.endsAt - Date.now()),
          playerA: serializeCompetitor(battle.playerA),
          playerB: serializeCompetitor(battle.playerB),
        });

        checkEarlyFinish(battle);
      }
    );

    socket.on('disconnect', () => {
      const existing = waitingQueue.get(socket.id);
      if (existing) {
        clearTimeout(existing.fallbackTimer);
        waitingQueue.delete(socket.id);
      }
      for (const [code, room] of rooms.entries()) {
        if (room.host.socketId === socket.id) {
          rooms.delete(code);
        }
      }
    });
  });
}
