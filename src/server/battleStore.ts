import crypto from 'crypto';
import { PuzzleRecord } from '@/engine/types';
import { PublicUser } from './auth';
import { getDb, rowToPuzzleRecord } from './db';
import { kvDelete, kvGet, kvSet } from './sharedStore';

const BATTLE_DURATION_MS = 180_000;
const MAX_STRIKES = 3;

export interface BattlePlayerState {
  clientId: string;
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

export interface BattleMatchRecord {
  id: string;
  puzzles: PuzzleRecord[];
  startedAt: number;
  endsAt: number;
  playerA: BattlePlayerState;
  playerB: BattlePlayerState;
  status: 'playing' | 'finished';
  winnerId: string | null;
  nextBotMoveAt: number | null;
}

interface BattleQueueSlot {
  ticketId: string;
  player: BattlePlayerState;
  createdAt: number;
}

interface BattleTicketStatus {
  status: 'queued' | 'matched';
  battleId?: string;
  yourRole?: 'A' | 'B';
  createdAt: number;
}

interface BattleFriendRoom {
  code: string;
  host: BattlePlayerState;
  status: 'waiting' | 'matched';
  battleId?: string;
  createdAt: number;
}

export function buildEscalatingBattleDeck(count = 40): PuzzleRecord[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM puzzles ORDER BY move_count ASC, rating ASC').all();
  if (rows.length === 0) return [];
  const allPuzzles = rows.map(rowToPuzzleRecord);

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

    const fallback =
      candidates.length > 0
        ? candidates
        : allPuzzles.filter((p) => !usedIds.has(p.id) && p.playerMoveCount >= minMoves);

    const pool = fallback.length > 0 ? fallback : allPuzzles.filter((p) => !usedIds.has(p.id));
    if (pool.length === 0) break;

    const pick = pool[Math.floor(Math.random() * Math.min(8, pool.length))];
    usedIds.add(pick.id);
    deck.push(pick);
  }
  return deck;
}

function userToBattlePlayer(user: PublicUser | null, clientId: string): BattlePlayerState {
  return {
    clientId,
    userId: user?.id ?? `anon_${clientId.slice(0, 8)}`,
    username: user?.username ?? `Guest_${clientId.slice(0, 4).toUpperCase()}`,
    elo: user?.eloPuzzle ?? 1200,
    avatarColor: user?.avatarColor ?? '#81b64c',
    isBot: false,
    score: 0,
    strikes: 0,
    puzzleIndex: 0,
    results: [],
    finished: false,
  };
}

function createRivalBotPlayer(targetElo: number): BattlePlayerState {
  const names = ['Rival_Elena', 'Rival_Viktor', 'Rival_Nadia', 'Rival_Sven', 'Rival_Emir'];
  const name = names[Math.floor(Math.random() * names.length)];
  const elo = Math.max(750, Math.min(2200, targetElo + Math.floor(Math.random() * 140) - 70));
  return {
    clientId: `rbot_${crypto.randomBytes(4).toString('hex')}`,
    userId: `rival_${crypto.randomBytes(3).toString('hex')}`,
    username: name,
    elo,
    avatarColor: '#e68a2e',
    isBot: true,
    score: 0,
    strikes: 0,
    puzzleIndex: 0,
    results: [],
    finished: false,
  };
}

async function createBattleMatch(
  playerA: BattlePlayerState,
  playerB: BattlePlayerState
): Promise<BattleMatchRecord> {
  const puzzles = buildEscalatingBattleDeck(40);
  const now = Date.now();
  const id = `btl_${crypto.randomUUID()}`;
  const battle: BattleMatchRecord = {
    id,
    puzzles,
    startedAt: now,
    endsAt: now + BATTLE_DURATION_MS,
    playerA,
    playerB,
    status: 'playing',
    winnerId: null,
    nextBotMoveAt: playerB.isBot ? now + 5200 : null,
  };
  await kvSet(`battle:match:${id}`, battle, 1800);
  return battle;
}

function resolveWinner(a: BattlePlayerState, b: BattlePlayerState): string {
  if (a.score > b.score) return a.userId;
  if (b.score > a.score) return b.userId;
  if (a.strikes < b.strikes) return a.userId;
  if (b.strikes < a.strikes) return b.userId;
  return 'draw';
}

function persistBattleSummary(battle: BattleMatchRecord) {
  if (!battle.winnerId) return;
  try {
    const db = getDb();
    const saveSide = (me: BattlePlayerState, opp: BattlePlayerState) => {
      if (me.isBot || me.userId.startsWith('anon_')) return;
      const wonFlag = battle.winnerId === 'draw' ? null : battle.winnerId === me.userId ? 1 : 0;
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
    saveSide(battle.playerA, battle.playerB);
    saveSide(battle.playerB, battle.playerA);
  } catch {
    // Non-fatal in serverless
  }
}

async function advanceBattleRuntime(battle: BattleMatchRecord): Promise<BattleMatchRecord> {
  if (battle.status !== 'playing') return battle;

  const now = Date.now();
  let changed = false;

  // Simulate Rival Bot progress on server so state is authoritative
  if (battle.playerB.isBot && !battle.playerB.finished && battle.nextBotMoveAt && now >= battle.nextBotMoveAt) {
    const bot = battle.playerB;
    const puz = battle.puzzles[bot.puzzleIndex];
    if (puz) {
      const failChance = Math.min(0.45, Math.max(0.06, (puz.rating - bot.elo + 150) / 1400));
      const solved = Math.random() >= failChance;
      bot.results.push(solved);
      if (solved) bot.score += 1;
      else bot.strikes += 1;
      bot.puzzleIndex += 1;
      if (bot.strikes >= MAX_STRIKES || bot.puzzleIndex >= battle.puzzles.length) {
        bot.finished = true;
        battle.nextBotMoveAt = null;
      } else {
        const nextPuz = battle.puzzles[bot.puzzleIndex];
        const diffRatio = Math.max(0.5, (nextPuz?.rating ?? 1200) / Math.max(600, bot.elo));
        battle.nextBotMoveAt = now + 4500 + diffRatio * 3400 + Math.random() * 3200;
      }
      changed = true;
    } else {
      bot.finished = true;
      battle.nextBotMoveAt = null;
      changed = true;
    }
  }

  const a = battle.playerA;
  const b = battle.playerB;
  const shouldEnd =
    now >= battle.endsAt ||
    (a.finished && b.finished) ||
    (a.finished && b.score > a.score) ||
    (b.finished && a.score > b.score);

  if (shouldEnd) {
    battle.status = 'finished';
    battle.winnerId = resolveWinner(a, b);
    persistBattleSummary(battle);
    changed = true;
  }

  if (changed) {
    await kvSet(`battle:match:${battle.id}`, battle, 1800);
  }
  return battle;
}

export async function joinBattleQueue(user: PublicUser | null, clientId: string) {
  const player = userToBattlePlayer(user, clientId);
  const queueKey = 'battle:queue:global';
  const existing = await kvGet<BattleQueueSlot>(queueKey);
  const now = Date.now();

  if (existing && now - existing.createdAt < 25_000 && existing.player.clientId !== clientId) {
    await kvDelete(queueKey);
    const battle = await createBattleMatch(existing.player, player);
    await kvSet<BattleTicketStatus>(
      `battle:ticket:${existing.ticketId}`,
      { status: 'matched', battleId: battle.id, yourRole: 'A', createdAt: existing.createdAt },
      300
    );
    return { status: 'matched' as const, battleId: battle.id, yourRole: 'B' as const, battle };
  }

  const ticketId = `btkt_${crypto.randomBytes(6).toString('hex')}`;
  await kvSet<BattleQueueSlot>(queueKey, { ticketId, player, createdAt: now }, 40);
  await kvSet<BattleTicketStatus>(
    `battle:ticket:${ticketId}`,
    { status: 'queued', createdAt: now },
    60
  );
  return { status: 'queued' as const, ticketId };
}

export async function pollBattleQueue(ticketId: string) {
  const ticket = await kvGet<BattleTicketStatus>(`battle:ticket:${ticketId}`);
  if (!ticket) return { status: 'expired' as const };
  if (ticket.status === 'matched' && ticket.battleId && ticket.yourRole) {
    const battle = await getBattleMatch(ticket.battleId);
    if (battle) {
      return {
        status: 'matched' as const,
        battleId: ticket.battleId,
        yourRole: ticket.yourRole,
        battle,
      };
    }
  }
  return { status: 'queued' as const, waitedMs: Date.now() - ticket.createdAt };
}

export async function leaveBattleQueue(ticketId?: string) {
  const existing = await kvGet<BattleQueueSlot>('battle:queue:global');
  if (existing && (!ticketId || existing.ticketId === ticketId)) {
    await kvDelete('battle:queue:global');
  }
  if (ticketId) await kvDelete(`battle:ticket:${ticketId}`);
}

export async function startBattleWithRivalBot(
  user: PublicUser | null,
  clientId: string,
  ticketId?: string
) {
  await leaveBattleQueue(ticketId);
  const playerA = userToBattlePlayer(user, clientId);
  const playerB = createRivalBotPlayer(playerA.elo);
  const battle = await createBattleMatch(playerA, playerB);
  return { battleId: battle.id, yourRole: 'A' as const, battle };
}

export async function createBattleFriendRoom(user: PublicUser | null, clientId: string) {
  const code = `BATTLE-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const host = userToBattlePlayer(user, clientId);
  await kvSet<BattleFriendRoom>(
    `battle:room:${code}`,
    { code, host, status: 'waiting', createdAt: Date.now() },
    900
  );
  return { code };
}

export async function pollBattleFriendRoom(code: string) {
  const clean = code.trim().toUpperCase();
  const room = await kvGet<BattleFriendRoom>(`battle:room:${clean}`);
  if (!room) return { status: 'not_found' as const };
  if (room.status === 'matched' && room.battleId) {
    const battle = await getBattleMatch(room.battleId);
    if (battle) {
      return { status: 'matched' as const, battleId: room.battleId, yourRole: 'A' as const, battle };
    }
  }
  return { status: 'waiting' as const };
}

export async function joinBattleFriendRoom(
  code: string,
  user: PublicUser | null,
  clientId: string
) {
  const clean = code.trim().toUpperCase();
  const room = await kvGet<BattleFriendRoom>(`battle:room:${clean}`);
  if (!room) throw new Error(`Battle room ${clean} not found or expired.`);
  if (room.status === 'matched') throw new Error(`Battle room ${clean} already started.`);
  if (room.host.clientId === clientId) {
    throw new Error('Share this code with a friend or open a second browser tab to join.');
  }
  const guest = userToBattlePlayer(user, clientId);
  const battle = await createBattleMatch(room.host, guest);
  await kvSet<BattleFriendRoom>(
    `battle:room:${clean}`,
    { ...room, status: 'matched', battleId: battle.id },
    300
  );
  return { battleId: battle.id, yourRole: 'B' as const, battle };
}

export async function getBattleMatch(battleId: string): Promise<BattleMatchRecord | null> {
  const battle = await kvGet<BattleMatchRecord>(`battle:match:${battleId}`);
  if (!battle) return null;
  return advanceBattleRuntime(battle);
}

export async function submitBattlePuzzle(params: {
  battleId: string;
  clientId: string;
  puzzleIndex: number;
  solved: boolean;
}): Promise<BattleMatchRecord> {
  const raw = await kvGet<BattleMatchRecord>(`battle:match:${params.battleId}`);
  if (!raw) throw new Error('Battle not found.');

  const battle = await advanceBattleRuntime(raw);
  if (battle.status !== 'playing') return battle;

  const comp =
    battle.playerA.clientId === params.clientId
      ? battle.playerA
      : battle.playerB.clientId === params.clientId
        ? battle.playerB
        : null;

  if (!comp || comp.finished || params.puzzleIndex !== comp.puzzleIndex) {
    return battle;
  }

  comp.results.push(Boolean(params.solved));
  if (params.solved) comp.score += 1;
  else comp.strikes += 1;
  comp.puzzleIndex += 1;

  if (comp.strikes >= MAX_STRIKES || comp.puzzleIndex >= battle.puzzles.length) {
    comp.finished = true;
  }

  const updated = await advanceBattleRuntime(battle);
  await kvSet(`battle:match:${updated.id}`, updated, 1800);
  return updated;
}
