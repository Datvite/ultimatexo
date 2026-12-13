import { NextResponse } from 'next/server';
import { GameReviewResult } from '@/engine/types';
import { getDb } from '@/server/db';
import { kvGet, kvSet } from '@/server/sharedStore';

export async function POST(
  req: Request,
  context: { params: Promise<{ gameId: string }> }
) {
  const { gameId } = await context.params;
  const db = getDb();
  const existsInDb = db.prepare('SELECT id FROM games WHERE id = ?').get(gameId);
  const existsInKv = existsInDb ? true : Boolean(await kvGet(`game:record:${gameId}`));

  if (!existsInDb && !existsInKv) {
    return NextResponse.json({ error: 'Game not found' }, { status: 404 });
  }

  const review = (await req.json()) as GameReviewResult;
  const now = Date.now();

  if (existsInDb) {
    db.prepare(
      `INSERT INTO game_reviews (game_id, review_json, created_at)
       VALUES (?, ?, ?)
       ON CONFLICT(game_id) DO UPDATE SET
         review_json = excluded.review_json,
         created_at = excluded.created_at`
    ).run(gameId, JSON.stringify(review), now);

    db.prepare(`UPDATE games SET accuracy_x = ?, accuracy_o = ? WHERE id = ?`).run(
      review.accuracyX,
      review.accuracyO,
      gameId
    );
  }

  await kvSet(`review:record:${gameId}`, review, 24 * 3600);
  return NextResponse.json({ ok: true });
}
