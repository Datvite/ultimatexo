import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { getBotById } from '@/engine/bots';
import { formatMove } from '@/engine/notation';
import { applyMove, createInitialState, isLegalMove } from '@/engine/rules';
import { Move, RecordedMove } from '@/engine/types';
import { getDb } from '@/server/db';
import { applyUserRatingUpdate } from '@/server/elo';
import { getRequestUser } from '@/server/requestAuth';
import { kvSet } from '@/server/sharedStore';

function formatGameRow(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    mode: String(row.mode),
    timeControl: String(row.time_control),
    rated: Number(row.rated) === 1,
    playerXId: row.player_x_id ? String(row.player_x_id) : null,
    playerXName: String(row.player_x_name),
    playerXElo: Number(row.player_x_elo),
    playerOId: row.player_o_id ? String(row.player_o_id) : null,
    playerOName: String(row.player_o_name),
    playerOElo: Number(row.player_o_elo),
    botId: row.bot_id ? String(row.bot_id) : null,
    result: String(row.result) as 'X' | 'O' | 'draw',
    termination: String(row.termination),
    moves: JSON.parse(String(row.moves_json)) as RecordedMove[],
    eloDeltaX: Number(row.elo_delta_x ?? 0),
    eloDeltaO: Number(row.elo_delta_o ?? 0),
    accuracyX: row.accuracy_x !== null && row.accuracy_x !== undefined ? Number(row.accuracy_x) : null,
    accuracyO: row.accuracy_o !== null && row.accuracy_o !== undefined ? Number(row.accuracy_o) : null,
    createdAt: Number(row.created_at),
  };
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') ?? 15)));
  const userIdParam = url.searchParams.get('userId');
  const current = await getRequestUser();
  const targetUserId = userIdParam || current?.id;

  const db = getDb();
  let rows: Record<string, unknown>[];
  if (targetUserId && url.searchParams.get('scope') !== 'global') {
    rows = db
      .prepare(
        `SELECT * FROM games
         WHERE player_x_id = ? OR player_o_id = ?
         ORDER BY created_at DESC LIMIT ?`
      )
      .all(targetUserId, targetUserId, limit);
  } else {
    rows = db.prepare(`SELECT * FROM games ORDER BY created_at DESC LIMIT ?`).all(limit);
  }

  return NextResponse.json({ games: rows.map(formatGameRow) });
}

export async function POST(req: Request) {
  try {
    const user = await getRequestUser();
    const body = (await req.json()) as {
      mode?: 'bot' | 'local';
      timeControl?: string;
      rated?: boolean;
      botId?: string;
      userSide?: 'X' | 'O';
      result?: 'X' | 'O' | 'draw';
      termination?: string;
      moves?: Move[];
    };

    const mode = body.mode === 'local' ? 'local' : 'bot';
    const rawMoves = Array.isArray(body.moves) ? body.moves : [];
    let sim = createInitialState();
    const recordedMoves: RecordedMove[] = [];

    for (let i = 0; i < rawMoves.length; i++) {
      const m = rawMoves[i];
      if (!isLegalMove(sim, m)) {
        return NextResponse.json(
          { error: `Invalid move at ply ${i + 1}` },
          { status: 400 }
        );
      }
      const player = sim.turn === 1 ? 'X' : 'O';
      sim = applyMove(sim, m);
      recordedMoves.push({
        board: m.board,
        cell: m.cell,
        ply: i + 1,
        player,
        notation: formatMove(m),
      });
    }

    const gameId = `gm_${crypto.randomUUID()}`;
    const userSide = body.userSide === 'O' ? 'O' : 'X';
    const rated = mode === 'bot' && body.rated !== false && Boolean(user);
    const result: 'X' | 'O' | 'draw' =
      sim.status === 'X_won'
        ? 'X'
        : sim.status === 'O_won'
          ? 'O'
          : sim.status === 'draw'
            ? 'draw'
            : body.result === 'X' || body.result === 'O' || body.result === 'draw'
              ? body.result
              : 'draw';
    const termination = body.termination ?? (sim.status === 'playing' ? 'resign' : sim.status === 'draw' ? 'draw' : 'macro_win');

    let playerXId: string | null = null;
    let playerXName = 'Player X';
    let playerXElo = 1200;
    let playerOId: string | null = null;
    let playerOName = 'Player O';
    let playerOElo = 1200;
    let botId: string | null = null;
    let eloDeltaX = 0;
    let eloDeltaO = 0;
    let newUserElo: number | null = null;
    let userEloDelta = 0;

    if (mode === 'bot') {
      const bot = getBotById(body.botId ?? 'martin-xo');
      botId = bot.id;
      const humanName = user?.username ?? 'Player';
      const humanElo = user?.eloBot ?? 1200;

      if (userSide === 'X') {
        playerXId = user?.id ?? null;
        playerXName = humanName;
        playerXElo = humanElo;
        playerOName = bot.name;
        playerOElo = bot.elo;
      } else {
        playerXName = bot.name;
        playerXElo = bot.elo;
        playerOId = user?.id ?? null;
        playerOName = humanName;
        playerOElo = humanElo;
      }

      if (rated && user) {
        const scoreForHuman: 1 | 0.5 | 0 =
          result === 'draw' ? 0.5 : result === userSide ? 1 : 0;
        const update = applyUserRatingUpdate(user.id, 'bot', bot.elo, scoreForHuman, gameId);
        newUserElo = update.newRating;
        userEloDelta = update.delta;
        if (userSide === 'X') eloDeltaX = update.delta;
        else eloDeltaO = update.delta;
      }
    } else {
      playerXId = user?.id ?? null;
      playerXName = user ? `${user.username} (X)` : 'Player X';
      playerXElo = user?.eloRapid ?? 1200;
      playerOName = 'Local Player (O)';
      playerOElo = 1200;
    }

    const db = getDb();
    const now = Date.now();
    db.prepare(
      `INSERT INTO games (
        id, mode, time_control, rated,
        player_x_id, player_x_name, player_x_elo,
        player_o_id, player_o_name, player_o_elo,
        bot_id, result, termination, moves_json,
        elo_delta_x, elo_delta_o, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      gameId,
      mode,
      body.timeControl ?? 'untimed',
      rated ? 1 : 0,
      playerXId,
      playerXName,
      playerXElo,
      playerOId,
      playerOName,
      playerOElo,
      botId,
      result,
      termination,
      JSON.stringify(recordedMoves),
      eloDeltaX,
      eloDeltaO,
      now
    );

    const savedRow = db.prepare('SELECT * FROM games WHERE id = ?').get(gameId)!;
    const formatted = formatGameRow(savedRow);
    await kvSet(`game:record:${gameId}`, formatted, 24 * 3600);
    return NextResponse.json({
      game: formatted,
      eloDelta: userEloDelta,
      newElo: newUserElo,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Failed to save game' },
      { status: 500 }
    );
  }
}
