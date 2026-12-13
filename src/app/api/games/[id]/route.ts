import { NextResponse } from 'next/server';
import { GameReviewResult, RecordedMove } from '@/engine/types';
import { getDb } from '@/server/db';
import { kvGet } from '@/server/sharedStore';

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const db = getDb();
  const row = db.prepare('SELECT * FROM games WHERE id = ?').get(id);

  let game: Record<string, unknown> | null = null;
  if (row) {
    game = {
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
      accuracyX:
        row.accuracy_x !== null && row.accuracy_x !== undefined ? Number(row.accuracy_x) : null,
      accuracyO:
        row.accuracy_o !== null && row.accuracy_o !== undefined ? Number(row.accuracy_o) : null,
      createdAt: Number(row.created_at),
    };
  } else {
    game = await kvGet<Record<string, unknown>>(`game:record:${id}`);
  }

  if (!game) {
    return NextResponse.json({ error: 'Game not found' }, { status: 404 });
  }

  const reviewRow = db
    .prepare('SELECT review_json FROM game_reviews WHERE game_id = ?')
    .get(id);

  let review: GameReviewResult | null = reviewRow
    ? (JSON.parse(String(reviewRow.review_json)) as GameReviewResult)
    : null;

  if (!review) {
    review = await kvGet<GameReviewResult>(`review:record:${id}`);
  }

  return NextResponse.json({ game, review });
}
