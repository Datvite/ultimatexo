import crypto from 'crypto';
import { BOT_PROFILES, getBotById, pickBotMove, pickBotQuip } from '@/engine/bots';
import { fenToState, formatMove, stateToFen } from '@/engine/notation';
import { applyMove, createInitialState, isLegalMove } from '@/engine/rules';
import { Move, RecordedMove, TimeControlCategory } from '@/engine/types';
import { PublicUser } from './auth';
import { getDb } from './db';
import { applyUserRatingUpdate } from './elo';
import { kvDelete, kvGet, kvSet } from './sharedStore';

export type OnlineTimeControlKey = 'bullet_1_0' | 'blitz_3_0' | 'blitz_5_0' | 'rapid_10_0';

export const ONLINE_TIME_CONTROLS: Record<
  OnlineTimeControlKey,
  { initialMs: number; incrementMs: number; category: TimeControlCategory; label: string }
> = {
  bullet_1_0: { initialMs: 60_000, incrementMs: 0, category: 'bullet', label: '1 min' },
  blitz_3_0: { initialMs: 180_000, incrementMs: 0, category: 'blitz', label: '3 min' },
  blitz_5_0: { initialMs: 300_000, incrementMs: 0, category: 'blitz', label: '5 min' },
  rapid_10_0: { initialMs: 600_000, incrementMs: 0, category: 'rapid', label: '10 min' },
};

export interface OnlinePlayerSlot {
  clientId: string;
  userId: string;
  username: string;
  elo: number;
  avatarColor: string;
  isBot?: boolean;
  botId?: string;
}

export interface OnlineChatMessage {
  sender: string;
  text: string;
  at: number;
}

export interface OnlineMatchRecord {
  id: string;
  timeControl: OnlineTimeControlKey;
  category: TimeControlCategory;
  rated: boolean;
  playerX: OnlinePlayerSlot;
  playerO: OnlinePlayerSlot;
  fen: string;
  moves: RecordedMove[];
  clockXMs: number;
  clockOMs: number;
  lastTickAt: number;
  drawOfferFrom: 'X' | 'O' | null;
  chat: OnlineChatMessage[];
  status: 'playing' | 'finished';
  result: 'X' | 'O' | 'draw' | null;
  termination: string | null;
  eloDeltaX: number;
  eloDeltaO: number;
  botMoveAt: number | null;
  createdAt: number;
}

interface QueueSlot {
  ticketId: string;
  player: OnlinePlayerSlot;
  timeControl: OnlineTimeControlKey;
  rated: boolean;
  createdAt: number;
}

interface TicketStatus {
  status: 'queued' | 'matched';
  gameId?: string;
  yourSide?: 'X' | 'O';
  createdAt: number;
}

interface FriendRoomRecord {
  code: string;
  host: OnlinePlayerSlot;
  timeControl: OnlineTimeControlKey;
  rated: boolean;
  status: 'waiting' | 'matched';
  gameId?: string;
  hostSide?: 'X' | 'O';
  createdAt: number;
}

export function userToOnlineSlot(
  user: PublicUser | null,
  clientId: string,
  category: TimeControlCategory
): OnlinePlayerSlot {
  if (!user) {
    return {
      clientId,
      userId: `anon_${clientId.slice(0, 8)}`,
      username: `Guest_${clientId.slice(0, 4).toUpperCase()}`,
      elo: 1200,
      avatarColor: '#81b64c',
    };
  }
  const elo =
    category === 'bullet'
      ? user.eloBullet
      : category === 'blitz'
        ? user.eloBlitz
        : category === 'rapid'
          ? user.eloRapid
          : user.eloBot;
  return {
    clientId,
    userId: user.id,
    username: user.username,
    elo,
    avatarColor: user.avatarColor,
  };
}

function pickClosestBot(targetElo: number) {
  let closest = BOT_PROFILES[2];
  let bestDiff = Infinity;
  for (const b of BOT_PROFILES) {
    const diff = Math.abs(b.elo - targetElo);
    if (diff < bestDiff) {
      bestDiff = diff;
      closest = b;
    }
  }
  return closest;
}

function createBotRivalSlot(targetElo: number): OnlinePlayerSlot {
  const bot = pickClosestBot(targetElo);
  const jitter = Math.floor(Math.random() * 90) - 45;
  const displayElo = Math.max(400, Math.min(2500, bot.elo + jitter));
  return {
    clientId: `bot_${crypto.randomBytes(4).toString('hex')}`,
    userId: `bot_${bot.id}`,
    username: bot.name,
    elo: displayElo,
    avatarColor: bot.accentColor,
    isBot: true,
    botId: bot.id,
  };
}

async function createMatch(
  slotA: OnlinePlayerSlot,
  slotB: OnlinePlayerSlot,
  timeControl: OnlineTimeControlKey,
  rated: boolean
): Promise<{ match: OnlineMatchRecord; aSide: 'X' | 'O'; bSide: 'X' | 'O' }> {
  const cfg = ONLINE_TIME_CONTROLS[timeControl];
  const aIsX = Math.random() < 0.5;
  const playerX = aIsX ? slotA : slotB;
  const playerO = aIsX ? slotB : slotA;

  const now = Date.now();
  const initialState = createInitialState();
  const gameId = `gm_${crypto.randomUUID()}`;

  const botGoesFirst = Boolean(playerX.isBot);
  const chat: OnlineChatMessage[] = [];
  if (playerX.isBot && playerX.botId) {
    const quip = pickBotQuip(getBotById(playerX.botId), 'opening');
    if (quip) chat.push({ sender: playerX.username, text: quip, at: now });
  } else if (playerO.isBot && playerO.botId) {
    const quip = pickBotQuip(getBotById(playerO.botId), 'opening');
    if (quip) chat.push({ sender: playerO.username, text: quip, at: now });
  }

  const match: OnlineMatchRecord = {
    id: gameId,
    timeControl,
    category: cfg.category,
    rated,
    playerX,
    playerO,
    fen: stateToFen(initialState),
    moves: [],
    clockXMs: cfg.initialMs,
    clockOMs: cfg.initialMs,
    lastTickAt: now,
    drawOfferFrom: null,
    chat,
    status: 'playing',
    result: null,
    termination: null,
    eloDeltaX: 0,
    eloDeltaO: 0,
    botMoveAt: botGoesFirst ? now + 700 : null,
    createdAt: now,
  };

  await kvSet(`online:match:${gameId}`, match, 3600);
  return {
    match,
    aSide: aIsX ? 'X' : 'O',
    bSide: aIsX ? 'O' : 'X',
  };
}

async function persistFinishedMatch(match: OnlineMatchRecord): Promise<void> {
  if (!match.result || !match.termination) return;

  const isSameRealUser = match.playerX.userId === match.playerO.userId;
  const xIsHuman = !match.playerX.isBot && !match.playerX.userId.startsWith('anon_');
  const oIsHuman = !match.playerO.isBot && !match.playerO.userId.startsWith('anon_');

  let deltaX = 0;
  let deltaO = 0;

  try {
    const db = getDb();

    if (match.rated && !isSameRealUser) {
      const scoreX: 1 | 0.5 | 0 = match.result === 'X' ? 1 : match.result === 'O' ? 0 : 0.5;
      const scoreO: 1 | 0.5 | 0 = match.result === 'O' ? 1 : match.result === 'X' ? 0 : 0.5;

      if (xIsHuman) {
        deltaX = applyUserRatingUpdate(
          match.playerX.userId,
          match.category,
          match.playerO.elo,
          scoreX,
          match.id
        ).delta;
      }
      if (oIsHuman) {
        deltaO = applyUserRatingUpdate(
          match.playerO.userId,
          match.category,
          match.playerX.elo,
          scoreO,
          match.id
        ).delta;
      }
    }

    match.eloDeltaX = deltaX;
    match.eloDeltaO = deltaO;

    const botSlot = match.playerX.isBot ? match.playerX : match.playerO.isBot ? match.playerO : null;

    db.prepare(
      `INSERT OR IGNORE INTO games (
        id, mode, time_control, rated,
        player_x_id, player_x_name, player_x_elo,
        player_o_id, player_o_name, player_o_elo,
        bot_id, result, termination, moves_json,
        elo_delta_x, elo_delta_o, created_at
      ) VALUES (?, 'online', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      match.id,
      match.category,
      match.rated ? 1 : 0,
      xIsHuman ? match.playerX.userId : null,
      match.playerX.username,
      match.playerX.elo,
      oIsHuman ? match.playerO.userId : null,
      match.playerO.username,
      match.playerO.elo,
      botSlot?.botId ?? null,
      match.result,
      match.termination,
      JSON.stringify(match.moves),
      deltaX,
      deltaO,
      match.createdAt
    );
  } catch {
    // Non-fatal if DB unavailable in an edge container; sharedStore still preserves full game for Review
  }

  // Write-through cache for Game Review across serverless instances!
  const botSlot = match.playerX.isBot ? match.playerX : match.playerO.isBot ? match.playerO : null;
  await kvSet(
    `game:record:${match.id}`,
    {
      id: match.id,
      mode: 'online',
      timeControl: match.category,
      rated: match.rated,
      playerXId: xIsHuman ? match.playerX.userId : null,
      playerXName: match.playerX.username,
      playerXElo: match.playerX.elo,
      playerOId: oIsHuman ? match.playerO.userId : null,
      playerOName: match.playerO.username,
      playerOElo: match.playerO.elo,
      botId: botSlot?.botId ?? null,
      result: match.result,
      termination: match.termination,
      moves: match.moves,
      eloDeltaX: match.eloDeltaX,
      eloDeltaO: match.eloDeltaO,
      accuracyX: null,
      accuracyO: null,
      createdAt: match.createdAt,
    },
    24 * 3600
  );
}

async function advanceMatchRuntime(match: OnlineMatchRecord): Promise<OnlineMatchRecord> {
  if (match.status !== 'playing') return match;

  const now = Date.now();
  let changed = false;
  let state = fenToState(match.fen);

  // Tick active player's clock after move 1
  if (match.moves.length > 0) {
    const elapsed = Math.max(0, now - match.lastTickAt);
    if (elapsed > 0) {
      if (state.turn === 1) {
        match.clockXMs = Math.max(0, match.clockXMs - elapsed);
        if (match.clockXMs <= 0) {
          match.status = 'finished';
          match.result = 'O';
          match.termination = 'timeout';
          changed = true;
        }
      } else {
        match.clockOMs = Math.max(0, match.clockOMs - elapsed);
        if (match.clockOMs <= 0) {
          match.status = 'finished';
          match.result = 'X';
          match.termination = 'timeout';
          changed = true;
        }
      }
      match.lastTickAt = now;
      changed = true;
    }
  } else {
    match.lastTickAt = now;
  }

  // Trigger Rival Bot move if it's bot's turn and thinking delay elapsed
  if (match.status === 'playing') {
    const activeSlot = state.turn === 1 ? match.playerX : match.playerO;
    if (activeSlot.isBot && activeSlot.botId) {
      if (match.botMoveAt === null) {
        match.botMoveAt = now + 550;
        changed = true;
      } else if (now >= match.botMoveAt) {
        const botProfile = getBotById(activeSlot.botId);
        const { move } = pickBotMove(state, botProfile);
        const sym = state.turn === 1 ? 'X' : 'O';
        state = applyMove(state, move);
        match.fen = stateToFen(state);
        match.moves.push({
          board: move.board,
          cell: move.cell,
          ply: match.moves.length + 1,
          player: sym,
          notation: formatMove(move),
        });
        match.botMoveAt = null;
        match.drawOfferFrom = null;
        match.lastTickAt = now;
        changed = true;

        if (state.status === 'X_won') {
          match.status = 'finished';
          match.result = 'X';
          match.termination = 'macro_win';
        } else if (state.status === 'O_won') {
          match.status = 'finished';
          match.result = 'O';
          match.termination = 'macro_win';
        } else if (state.status === 'draw') {
          match.status = 'finished';
          match.result = 'draw';
          match.termination = 'draw';
        }
      }
    }
  }

  if (match.status === 'finished' && changed) {
    await persistFinishedMatch(match);
  }

  if (changed) {
    await kvSet(`online:match:${match.id}`, match, 3600);
  }
  return match;
}

export async function joinOnlineQueue(params: {
  user: PublicUser | null;
  clientId: string;
  timeControl: OnlineTimeControlKey;
  rated: boolean;
}): Promise<
  | { status: 'queued'; ticketId: string }
  | { status: 'matched'; gameId: string; yourSide: 'X' | 'O'; match: OnlineMatchRecord }
> {
  const cfg = ONLINE_TIME_CONTROLS[params.timeControl] ?? ONLINE_TIME_CONTROLS.blitz_3_0;
  const tc: OnlineTimeControlKey = ONLINE_TIME_CONTROLS[params.timeControl]
    ? params.timeControl
    : 'blitz_3_0';
  const slot = userToOnlineSlot(params.user, params.clientId, cfg.category);
  const queueKey = `online:queue:${tc}:${params.rated ? '1' : '0'}`;

  const existing = await kvGet<QueueSlot>(queueKey);
  const now = Date.now();

  if (
    existing &&
    now - existing.createdAt < 25_000 &&
    existing.player.clientId !== slot.clientId
  ) {
    await kvDelete(queueKey);
    const { match, aSide, bSide } = await createMatch(existing.player, slot, tc, params.rated);
    await kvSet<TicketStatus>(
      `online:ticket:${existing.ticketId}`,
      { status: 'matched', gameId: match.id, yourSide: aSide, createdAt: existing.createdAt },
      300
    );
    return { status: 'matched', gameId: match.id, yourSide: bSide, match };
  }

  const ticketId = `tkt_${crypto.randomBytes(6).toString('hex')}`;
  await kvSet<QueueSlot>(
    queueKey,
    { ticketId, player: slot, timeControl: tc, rated: params.rated, createdAt: now },
    40
  );
  await kvSet<TicketStatus>(
    `online:ticket:${ticketId}`,
    { status: 'queued', createdAt: now },
    60
  );
  return { status: 'queued', ticketId };
}

export async function pollOnlineQueue(ticketId: string): Promise<
  | { status: 'queued'; waitedMs: number }
  | { status: 'matched'; gameId: string; yourSide: 'X' | 'O'; match: OnlineMatchRecord }
  | { status: 'expired' }
> {
  const ticket = await kvGet<TicketStatus>(`online:ticket:${ticketId}`);
  if (!ticket) return { status: 'expired' };
  if (ticket.status === 'matched' && ticket.gameId && ticket.yourSide) {
    const match = await getOnlineMatch(ticket.gameId);
    if (match) {
      return { status: 'matched', gameId: ticket.gameId, yourSide: ticket.yourSide, match };
    }
  }
  return { status: 'queued', waitedMs: Date.now() - ticket.createdAt };
}

export async function leaveOnlineQueue(params: {
  ticketId?: string;
  timeControl: OnlineTimeControlKey;
  rated: boolean;
}): Promise<void> {
  const queueKey = `online:queue:${params.timeControl}:${params.rated ? '1' : '0'}`;
  const existing = await kvGet<QueueSlot>(queueKey);
  if (existing && (!params.ticketId || existing.ticketId === params.ticketId)) {
    await kvDelete(queueKey);
  }
  if (params.ticketId) {
    await kvDelete(`online:ticket:${params.ticketId}`);
  }
}

export async function matchOnlineWithRivalBot(params: {
  user: PublicUser | null;
  clientId: string;
  timeControl: OnlineTimeControlKey;
  rated: boolean;
  ticketId?: string;
}): Promise<{ gameId: string; yourSide: 'X' | 'O'; match: OnlineMatchRecord }> {
  const tc: OnlineTimeControlKey = ONLINE_TIME_CONTROLS[params.timeControl]
    ? params.timeControl
    : 'blitz_3_0';
  const cfg = ONLINE_TIME_CONTROLS[tc];
  await leaveOnlineQueue({ ticketId: params.ticketId, timeControl: tc, rated: params.rated });

  const humanSlot = userToOnlineSlot(params.user, params.clientId, cfg.category);
  const rivalSlot = createBotRivalSlot(humanSlot.elo);
  const { match, aSide } = await createMatch(humanSlot, rivalSlot, tc, params.rated);
  return { gameId: match.id, yourSide: aSide, match };
}

export async function createFriendRoom(params: {
  user: PublicUser | null;
  clientId: string;
  timeControl: OnlineTimeControlKey;
  rated: boolean;
}): Promise<{ code: string }> {
  const tc: OnlineTimeControlKey = ONLINE_TIME_CONTROLS[params.timeControl]
    ? params.timeControl
    : 'blitz_5_0';
  const cfg = ONLINE_TIME_CONTROLS[tc];
  const code = `GAME-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const host = userToOnlineSlot(params.user, params.clientId, cfg.category);

  await kvSet<FriendRoomRecord>(
    `online:room:${code}`,
    {
      code,
      host,
      timeControl: tc,
      rated: params.rated,
      status: 'waiting',
      createdAt: Date.now(),
    },
    900
  );
  return { code };
}

export async function pollFriendRoom(code: string): Promise<
  | { status: 'waiting' }
  | { status: 'matched'; gameId: string; yourSide: 'X' | 'O'; match: OnlineMatchRecord }
  | { status: 'not_found' }
> {
  const clean = code.trim().toUpperCase();
  const room = await kvGet<FriendRoomRecord>(`online:room:${clean}`);
  if (!room) return { status: 'not_found' };
  if (room.status === 'matched' && room.gameId && room.hostSide) {
    const match = await getOnlineMatch(room.gameId);
    if (match) {
      return { status: 'matched', gameId: room.gameId, yourSide: room.hostSide, match };
    }
  }
  return { status: 'waiting' };
}

export async function joinFriendRoom(params: {
  code: string;
  user: PublicUser | null;
  clientId: string;
}): Promise<{ gameId: string; yourSide: 'X' | 'O'; match: OnlineMatchRecord }> {
  const clean = params.code.trim().toUpperCase();
  const room = await kvGet<FriendRoomRecord>(`online:room:${clean}`);
  if (!room) {
    throw new Error(`Room ${clean} not found or expired.`);
  }
  if (room.status === 'matched') {
    throw new Error(`Room ${clean} has already started.`);
  }
  if (room.host.clientId === params.clientId) {
    throw new Error('Open a second browser tab or share this code with a friend to join.');
  }

  const cfg = ONLINE_TIME_CONTROLS[room.timeControl];
  const guest = userToOnlineSlot(params.user, params.clientId, cfg.category);
  const { match, aSide, bSide } = await createMatch(
    room.host,
    guest,
    room.timeControl,
    room.rated
  );

  await kvSet<FriendRoomRecord>(
    `online:room:${clean}`,
    {
      ...room,
      status: 'matched',
      gameId: match.id,
      hostSide: aSide,
    },
    300
  );

  return { gameId: match.id, yourSide: bSide, match };
}

export async function getOnlineMatch(gameId: string): Promise<OnlineMatchRecord | null> {
  const match = await kvGet<OnlineMatchRecord>(`online:match:${gameId}`);
  if (!match) return null;
  return advanceMatchRuntime(match);
}

export async function performOnlineMatchAction(params: {
  gameId: string;
  clientId: string;
  action: 'move' | 'resign' | 'draw_offer' | 'draw_accept' | 'chat';
  move?: Move;
  text?: string;
}): Promise<OnlineMatchRecord> {
  const raw = await kvGet<OnlineMatchRecord>(`online:match:${params.gameId}`);
  if (!raw) throw new Error('Match not found or expired.');

  const match = await advanceMatchRuntime(raw);
  const side: 'X' | 'O' | null =
    match.playerX.clientId === params.clientId
      ? 'X'
      : match.playerO.clientId === params.clientId
        ? 'O'
        : null;

  if (!side) throw new Error('You are not a participant in this match.');

  if (params.action === 'chat') {
    const clean = String(params.text ?? '').trim().slice(0, 180);
    if (clean) {
      const sender = side === 'X' ? match.playerX.username : match.playerO.username;
      match.chat.push({ sender, text: clean, at: Date.now() });
      await kvSet(`online:match:${match.id}`, match, 3600);
    }
    return match;
  }

  if (match.status !== 'playing') return match;

  if (params.action === 'resign') {
    match.status = 'finished';
    match.result = side === 'X' ? 'O' : 'X';
    match.termination = 'resign';
    await persistFinishedMatch(match);
    await kvSet(`online:match:${match.id}`, match, 3600);
    return match;
  }

  if (params.action === 'draw_offer') {
    const opp = side === 'X' ? match.playerO : match.playerX;
    if (opp.isBot) {
      // Bot politely declines draw offers unless dead equal late game
      match.chat.push({
        sender: opp.username,
        text: 'Let’s play this one out!',
        at: Date.now(),
      });
    } else {
      match.drawOfferFrom = side;
    }
    await kvSet(`online:match:${match.id}`, match, 3600);
    return match;
  }

  if (params.action === 'draw_accept') {
    if (match.drawOfferFrom && match.drawOfferFrom !== side) {
      match.status = 'finished';
      match.result = 'draw';
      match.termination = 'agreement';
      await persistFinishedMatch(match);
      await kvSet(`online:match:${match.id}`, match, 3600);
    }
    return match;
  }

  if (params.action === 'move' && params.move) {
    let state = fenToState(match.fen);
    const expectedSide = state.turn === 1 ? 'X' : 'O';
    if (side !== expectedSide) {
      throw new Error('Not your turn.');
    }
    if (!isLegalMove(state, params.move)) {
      throw new Error('Illegal move.');
    }

    const now = Date.now();
    const cfg = ONLINE_TIME_CONTROLS[match.timeControl];
    if (side === 'X' && match.clockXMs > 0) match.clockXMs += cfg.incrementMs;
    if (side === 'O' && match.clockOMs > 0) match.clockOMs += cfg.incrementMs;

    state = applyMove(state, params.move);
    match.fen = stateToFen(state);
    match.moves.push({
      board: params.move.board,
      cell: params.move.cell,
      ply: match.moves.length + 1,
      player: side,
      notation: formatMove(params.move),
    });
    match.drawOfferFrom = null;
    match.lastTickAt = now;

    if (state.status === 'X_won') {
      match.status = 'finished';
      match.result = 'X';
      match.termination = 'macro_win';
      await persistFinishedMatch(match);
    } else if (state.status === 'O_won') {
      match.status = 'finished';
      match.result = 'O';
      match.termination = 'macro_win';
      await persistFinishedMatch(match);
    } else if (state.status === 'draw') {
      match.status = 'finished';
      match.result = 'draw';
      match.termination = 'draw';
      await persistFinishedMatch(match);
    } else {
      const nextOpp = state.turn === 1 ? match.playerX : match.playerO;
      if (nextOpp.isBot) {
        const thinkMs = 550 + Math.floor(Math.random() * 650);
        match.botMoveAt = now + thinkMs;
      }
    }

    await kvSet(`online:match:${match.id}`, match, 3600);
    return match;
  }

  return match;
}
