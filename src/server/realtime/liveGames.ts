import crypto from 'crypto';
import type { Server, Socket } from 'socket.io';
import { formatMove, stateToFen } from '@/engine/notation';
import { applyMove, createInitialState, isLegalMove } from '@/engine/rules';
import { GameState, Move, RecordedMove, TimeControlCategory } from '@/engine/types';
import { getUserBySessionId, parseSessionCookieFromHeader, PublicUser } from '../auth';
import { getDb } from '../db';
import { applyUserRatingUpdate } from '../elo';

export type OnlineTimeControlKey = 'bullet_1_0' | 'blitz_3_0' | 'blitz_5_0' | 'rapid_10_0';

const TIME_CONTROL_CONFIG: Record<
  OnlineTimeControlKey,
  { initialMs: number; incrementMs: number; category: TimeControlCategory; label: string }
> = {
  bullet_1_0: { initialMs: 60_000, incrementMs: 0, category: 'bullet', label: '1 min' },
  blitz_3_0: { initialMs: 180_000, incrementMs: 0, category: 'blitz', label: '3 min' },
  blitz_5_0: { initialMs: 300_000, incrementMs: 0, category: 'blitz', label: '5 min' },
  rapid_10_0: { initialMs: 600_000, incrementMs: 0, category: 'rapid', label: '10 min' },
};

interface PlayerSlot {
  socketId: string;
  userId: string;
  username: string;
  elo: number;
  avatarColor: string;
}

interface QueueEntry {
  slot: PlayerSlot;
  timeControl: OnlineTimeControlKey;
  rated: boolean;
  joinedAt: number;
}

interface PrivateRoom {
  code: string;
  host: PlayerSlot;
  timeControl: OnlineTimeControlKey;
  rated: boolean;
  createdAt: number;
}

interface ActiveOnlineGame {
  id: string;
  roomId: string;
  timeControl: OnlineTimeControlKey;
  category: TimeControlCategory;
  rated: boolean;
  playerX: PlayerSlot;
  playerO: PlayerSlot;
  state: GameState;
  moves: RecordedMove[];
  clockXMs: number;
  clockOMs: number;
  lastTickAt: number;
  drawOfferFrom: 'X' | 'O' | null;
  finished: boolean;
}

function getSocketUser(socket: Socket): PlayerSlot {
  const sid = parseSessionCookieFromHeader(socket.handshake.headers.cookie);
  const user: PublicUser | null = getUserBySessionId(sid);
  if (user) {
    return {
      socketId: socket.id,
      userId: user.id,
      username: user.username,
      elo: user.eloBlitz,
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

function getCategoryElo(userId: string, category: TimeControlCategory): number {
  if (userId.startsWith('anon_')) return 1200;
  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!row) return 1200;
  switch (category) {
    case 'bullet':
      return Number(row.elo_bullet ?? 1200);
    case 'blitz':
      return Number(row.elo_blitz ?? 1200);
    case 'rapid':
      return Number(row.elo_rapid ?? 1200);
    default:
      return 1200;
  }
}

export function registerLiveGamesHandlers(io: Server): void {
  const queue = new Map<string, QueueEntry>();
  const rooms = new Map<string, PrivateRoom>();
  const games = new Map<string, ActiveOnlineGame>();

  function finalizeOnlineGame(
    game: ActiveOnlineGame,
    result: 'X' | 'O' | 'draw',
    termination: 'macro_win' | 'draw' | 'resign' | 'timeout' | 'agreement'
  ) {
    if (game.finished) return;
    game.finished = true;

    const db = getDb();
    let deltaX = 0;
    let deltaO = 0;

    const isSameRealUser = game.playerX.userId === game.playerO.userId;
    const xIsReal = !game.playerX.userId.startsWith('anon_');
    const oIsReal = !game.playerO.userId.startsWith('anon_');

    if (game.rated && !isSameRealUser) {
      const scoreX: 1 | 0.5 | 0 = result === 'X' ? 1 : result === 'O' ? 0 : 0.5;
      const scoreO: 1 | 0.5 | 0 = result === 'O' ? 1 : result === 'X' ? 0 : 0.5;

      if (xIsReal) {
        deltaX = applyUserRatingUpdate(
          game.playerX.userId,
          game.category,
          game.playerO.elo,
          scoreX,
          game.id
        ).delta;
      }
      if (oIsReal) {
        deltaO = applyUserRatingUpdate(
          game.playerO.userId,
          game.category,
          game.playerX.elo,
          scoreO,
          game.id
        ).delta;
      }
    }

    db.prepare(
      `INSERT INTO games (
        id, mode, time_control, rated,
        player_x_id, player_x_name, player_x_elo,
        player_o_id, player_o_name, player_o_elo,
        bot_id, result, termination, moves_json,
        elo_delta_x, elo_delta_o, created_at
      ) VALUES (?, 'online', ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`
    ).run(
      game.id,
      game.category,
      game.rated ? 1 : 0,
      xIsReal ? game.playerX.userId : null,
      game.playerX.username,
      game.playerX.elo,
      oIsReal ? game.playerO.userId : null,
      game.playerO.username,
      game.playerO.elo,
      result,
      termination,
      JSON.stringify(game.moves),
      deltaX,
      deltaO,
      Date.now()
    );

    io.to(game.roomId).emit('online:game_over', {
      gameId: game.id,
      result,
      termination,
      eloDeltaX: deltaX,
      eloDeltaO: deltaO,
      clockXMs: game.clockXMs,
      clockOMs: game.clockOMs,
      fen: stateToFen(game.state),
      moves: game.moves,
    });

    setTimeout(() => {
      games.delete(game.id);
    }, 30_000);
  }

  function startMatch(
    slotA: PlayerSlot,
    slotB: PlayerSlot,
    timeControl: OnlineTimeControlKey,
    rated: boolean
  ) {
    const cfg = TIME_CONTROL_CONFIG[timeControl];
    slotA.elo = getCategoryElo(slotA.userId, cfg.category);
    slotB.elo = getCategoryElo(slotB.userId, cfg.category);

    const aIsX = Math.random() < 0.5;
    const playerX = aIsX ? slotA : slotB;
    const playerO = aIsX ? slotB : slotA;

    const gameId = `gm_${crypto.randomUUID()}`;
    const roomId = `online_${gameId}`;

    const game: ActiveOnlineGame = {
      id: gameId,
      roomId,
      timeControl,
      category: cfg.category,
      rated,
      playerX,
      playerO,
      state: createInitialState(),
      moves: [],
      clockXMs: cfg.initialMs,
      clockOMs: cfg.initialMs,
      lastTickAt: Date.now(),
      drawOfferFrom: null,
      finished: false,
    };

    games.set(gameId, game);

    const sockX = io.sockets.sockets.get(playerX.socketId);
    const sockO = io.sockets.sockets.get(playerO.socketId);
    sockX?.join(roomId);
    sockO?.join(roomId);

    const basePayload = {
      gameId,
      timeControl,
      category: cfg.category,
      rated,
      playerX,
      playerO,
      fen: stateToFen(game.state),
      moves: [],
      clockXMs: game.clockXMs,
      clockOMs: game.clockOMs,
    };

    sockX?.emit('online:matched', { ...basePayload, yourSide: 'X' });
    sockO?.emit('online:matched', { ...basePayload, yourSide: 'O' });
  }

  // Server-authoritative clock ticker
  setInterval(() => {
    const now = Date.now();
    for (const game of games.values()) {
      if (game.finished) continue;
      if (game.moves.length === 0) {
        game.lastTickAt = now;
        continue;
      }
      const elapsed = now - game.lastTickAt;
      game.lastTickAt = now;

      if (game.state.turn === 1) {
        game.clockXMs = Math.max(0, game.clockXMs - elapsed);
        if (game.clockXMs <= 0) {
          finalizeOnlineGame(game, 'O', 'timeout');
        }
      } else {
        game.clockOMs = Math.max(0, game.clockOMs - elapsed);
        if (game.clockOMs <= 0) {
          finalizeOnlineGame(game, 'X', 'timeout');
        }
      }
    }
  }, 250);

  io.on('connection', (socket: Socket) => {
    socket.on(
      'online:queue_join',
      (payload: { timeControl?: OnlineTimeControlKey; rated?: boolean }) => {
        const tc = payload?.timeControl && TIME_CONTROL_CONFIG[payload.timeControl]
          ? payload.timeControl
          : 'blitz_3_0';
        const rated = payload?.rated !== false;
        const slot = getSocketUser(socket);

        // Look for waiting opponent with same time control & rated flag
        let matchEntry: QueueEntry | null = null;
        for (const entry of queue.values()) {
          if (
            entry.timeControl === tc &&
            entry.rated === rated &&
            entry.slot.socketId !== socket.id &&
            entry.slot.userId !== slot.userId
          ) {
            matchEntry = entry;
            break;
          }
        }

        if (matchEntry) {
          queue.delete(matchEntry.slot.socketId);
          queue.delete(socket.id);
          startMatch(matchEntry.slot, slot, tc, rated);
        } else {
          queue.set(socket.id, {
            slot,
            timeControl: tc,
            rated,
            joinedAt: Date.now(),
          });
          socket.emit('online:queued', { timeControl: tc, rated });
        }
      }
    );

    socket.on('online:queue_leave', () => {
      queue.delete(socket.id);
    });

    socket.on(
      'online:room_create',
      (payload: { timeControl?: OnlineTimeControlKey; rated?: boolean }) => {
        const tc = payload?.timeControl && TIME_CONTROL_CONFIG[payload.timeControl]
          ? payload.timeControl
          : 'blitz_5_0';
        const rated = payload?.rated === true;
        const code = `GAME-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
        const host = getSocketUser(socket);
        rooms.set(code, {
          code,
          host,
          timeControl: tc,
          rated,
          createdAt: Date.now(),
        });
        socket.emit('online:room_created', { code, timeControl: tc, rated });
      }
    );

    socket.on('online:room_join', (payload: { code: string }) => {
      const cleanCode = String(payload?.code ?? '').trim().toUpperCase();
      const room = rooms.get(cleanCode);
      if (!room) {
        socket.emit('online:error', { message: `Room ${cleanCode} not found or expired.` });
        return;
      }
      if (room.host.socketId === socket.id) {
        socket.emit('online:error', { message: 'You cannot join your own challenge link from the same tab.' });
        return;
      }
      rooms.delete(cleanCode);
      const guest = getSocketUser(socket);
      startMatch(room.host, guest, room.timeControl, room.rated);
    });

    socket.on('online:move', (payload: { gameId: string; move: Move }) => {
      const game = games.get(payload?.gameId);
      if (!game || game.finished) return;

      const isXTurn = game.state.turn === 1;
      const expectedSocketId = isXTurn ? game.playerX.socketId : game.playerO.socketId;
      if (socket.id !== expectedSocketId) return;

      if (!isLegalMove(game.state, payload.move)) {
        socket.emit('online:error', { message: 'Illegal move rejected by server.' });
        return;
      }

      const now = Date.now();
      if (game.moves.length > 0) {
        const elapsed = now - game.lastTickAt;
        if (isXTurn) game.clockXMs = Math.max(0, game.clockXMs - elapsed);
        else game.clockOMs = Math.max(0, game.clockOMs - elapsed);
      }
      game.lastTickAt = now;

      const cfg = TIME_CONTROL_CONFIG[game.timeControl];
      if (isXTurn && game.clockXMs > 0) game.clockXMs += cfg.incrementMs;
      if (!isXTurn && game.clockOMs > 0) game.clockOMs += cfg.incrementMs;

      const playerSymbol = isXTurn ? 'X' : 'O';
      game.state = applyMove(game.state, payload.move);
      game.moves.push({
        board: payload.move.board,
        cell: payload.move.cell,
        ply: game.moves.length + 1,
        player: playerSymbol,
        notation: formatMove(payload.move),
      });
      game.drawOfferFrom = null;

      io.to(game.roomId).emit('online:state', {
        gameId: game.id,
        fen: stateToFen(game.state),
        moves: game.moves,
        lastMove: payload.move,
        clockXMs: game.clockXMs,
        clockOMs: game.clockOMs,
        drawOfferFrom: null,
      });

      if (game.state.status === 'X_won') {
        finalizeOnlineGame(game, 'X', 'macro_win');
      } else if (game.state.status === 'O_won') {
        finalizeOnlineGame(game, 'O', 'macro_win');
      } else if (game.state.status === 'draw') {
        finalizeOnlineGame(game, 'draw', 'draw');
      }
    });

    socket.on('online:resign', (payload: { gameId: string }) => {
      const game = games.get(payload?.gameId);
      if (!game || game.finished) return;
      if (socket.id === game.playerX.socketId) {
        finalizeOnlineGame(game, 'O', 'resign');
      } else if (socket.id === game.playerO.socketId) {
        finalizeOnlineGame(game, 'X', 'resign');
      }
    });

    socket.on('online:draw_offer', (payload: { gameId: string }) => {
      const game = games.get(payload?.gameId);
      if (!game || game.finished) return;
      const side =
        socket.id === game.playerX.socketId
          ? 'X'
          : socket.id === game.playerO.socketId
            ? 'O'
            : null;
      if (!side) return;
      game.drawOfferFrom = side;
      io.to(game.roomId).emit('online:draw_offered', { from: side });
    });

    socket.on('online:draw_accept', (payload: { gameId: string }) => {
      const game = games.get(payload?.gameId);
      if (!game || game.finished || !game.drawOfferFrom) return;
      const isRecipient =
        (game.drawOfferFrom === 'X' && socket.id === game.playerO.socketId) ||
        (game.drawOfferFrom === 'O' && socket.id === game.playerX.socketId);
      if (isRecipient) {
        finalizeOnlineGame(game, 'draw', 'agreement');
      }
    });

    socket.on('online:chat', (payload: { gameId: string; text: string }) => {
      const game = games.get(payload?.gameId);
      if (!game) return;
      const sender =
        socket.id === game.playerX.socketId
          ? game.playerX.username
          : socket.id === game.playerO.socketId
            ? game.playerO.username
            : null;
      if (!sender) return;
      const clean = String(payload.text ?? '').trim().slice(0, 180);
      if (!clean) return;
      io.to(game.roomId).emit('online:chat_msg', {
        sender,
        text: clean,
        at: Date.now(),
      });
    });

    socket.on('disconnect', () => {
      queue.delete(socket.id);
      for (const [code, room] of rooms.entries()) {
        if (room.host.socketId === socket.id) {
          rooms.delete(code);
        }
      }
      // If disconnected during active game, resign after short check (immediate if 0 moves, else grace 15s)
      for (const game of games.values()) {
        if (game.finished) continue;
        if (socket.id === game.playerX.socketId || socket.id === game.playerO.socketId) {
          const disconnectedX = socket.id === game.playerX.socketId;
          setTimeout(() => {
            if (!game.finished) {
              finalizeOnlineGame(game, disconnectedX ? 'O' : 'X', 'resign');
            }
          }, 8000);
        }
      }
    });
  });
}
