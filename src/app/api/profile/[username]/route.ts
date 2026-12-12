import { NextResponse } from 'next/server';
import { rowToPublicUser } from '@/server/auth';
import { getDb } from '@/server/db';

export async function GET(
  _req: Request,
  context: { params: Promise<{ username: string }> }
) {
  const { username } = await context.params;
  const decoded = decodeURIComponent(username);
  const db = getDb();

  const row = db
    .prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?) OR id = ?')
    .get(decoded, decoded);

  if (!row) {
    return NextResponse.json({ error: 'Player not found' }, { status: 404 });
  }

  const user = rowToPublicUser(row);

  const histRows = db
    .prepare(
      `SELECT category, rating, delta, created_at
       FROM rating_history
       WHERE user_id = ?
       ORDER BY created_at ASC`
    )
    .all(user.id);

  const historyByCategory: Record<
    string,
    { rating: number; delta: number; createdAt: number }[]
  > = {
    rapid: [],
    blitz: [],
    bullet: [],
    bot: [],
    puzzle: [],
  };

  for (const h of histRows) {
    const cat = String(h.category);
    if (!historyByCategory[cat]) historyByCategory[cat] = [];
    historyByCategory[cat].push({
      rating: Number(h.rating),
      delta: Number(h.delta),
      createdAt: Number(h.created_at),
    });
  }

  const gameRows = db
    .prepare(
      `SELECT id, mode, time_control, rated,
              player_x_id, player_x_name, player_x_elo,
              player_o_id, player_o_name, player_o_elo,
              bot_id, result, termination, elo_delta_x, elo_delta_o,
              accuracy_x, accuracy_o, created_at
       FROM games
       WHERE player_x_id = ? OR player_o_id = ?
       ORDER BY created_at DESC
       LIMIT 25`
    )
    .all(user.id, user.id);

  const games = gameRows.map((g) => ({
    id: String(g.id),
    mode: String(g.mode),
    timeControl: String(g.time_control),
    rated: Number(g.rated) === 1,
    playerXId: g.player_x_id ? String(g.player_x_id) : null,
    playerXName: String(g.player_x_name),
    playerXElo: Number(g.player_x_elo),
    playerOId: g.player_o_id ? String(g.player_o_id) : null,
    playerOName: String(g.player_o_name),
    playerOElo: Number(g.player_o_elo),
    botId: g.bot_id ? String(g.bot_id) : null,
    result: String(g.result) as 'X' | 'O' | 'draw',
    termination: String(g.termination),
    eloDeltaX: Number(g.elo_delta_x ?? 0),
    eloDeltaO: Number(g.elo_delta_o ?? 0),
    accuracyX: g.accuracy_x !== null && g.accuracy_x !== undefined ? Number(g.accuracy_x) : null,
    accuracyO: g.accuracy_o !== null && g.accuracy_o !== undefined ? Number(g.accuracy_o) : null,
    createdAt: Number(g.created_at),
  }));

  const runRows = db
    .prepare(
      `SELECT id, mode, score, strikes, opponent_name, opponent_score, won, created_at
       FROM puzzle_runs
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 15`
    )
    .all(user.id);

  const puzzleRuns = runRows.map((r) => ({
    id: String(r.id),
    mode: String(r.mode),
    score: Number(r.score),
    strikes: Number(r.strikes),
    opponentName: r.opponent_name ? String(r.opponent_name) : null,
    opponentScore: r.opponent_score !== null && r.opponent_score !== undefined ? Number(r.opponent_score) : null,
    won: r.won !== null && r.won !== undefined ? Number(r.won) === 1 : null,
    createdAt: Number(r.created_at),
  }));

  return NextResponse.json({
    user,
    historyByCategory,
    games,
    puzzleRuns,
  });
}
