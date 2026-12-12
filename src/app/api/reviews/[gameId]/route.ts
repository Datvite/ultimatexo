import { NextResponse } from 'next/server';
import { GameReviewResult } from '@/engine/types';
import { getDb } from '@/server/db';

export async function POST(
  req: Request,
  context: { params: Promise<{ gameId: string }> }
) {
  const { gameId } = await context.params;
  const db = getDb();
  const exists = db.prepare('SELECT id FROM games WHERE id = ?').get(gameId);
  if (!exists) {
    return NextResponse.json({ error: 'Game not found' }, { status: 404 });
  }

  const review = (await req.json()) as GameReviewResult;
  const now = Date.now();

  db.prepare(
    `INSERT INTO game_reviews (game_id, review_json, created_at)
     VALUES (?, ?, ?)
     ON CONFLICT(game_id) DO UPDATE SET
       review_json = excluded.review_json,
       created_at = excluded.created_at`
  ).run(gameId, JSON.stringify(review), now);

  db.prepare(
    `UPDATE games SET accuracy_x = ?, accuracy_o = ? WHERE id = ?`
  ).run(review.accuracyX, review.accuracyO, gameId);

  return NextResponse.json({ ok: true });
}
