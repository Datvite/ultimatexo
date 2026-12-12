import { NextResponse } from 'next/server';
import { getDb } from '@/server/db';
import { applyUserRatingUpdate } from '@/server/elo';
import { getRequestUser } from '@/server/requestAuth';

export async function POST(req: Request) {
  const user = await getRequestUser();
  const body = (await req.json()) as { puzzleId: string; solved: boolean };
  const db = getDb();

  const puz = db.prepare('SELECT rating FROM puzzles WHERE id = ?').get(body.puzzleId);
  if (!puz) {
    return NextResponse.json({ error: 'Puzzle not found' }, { status: 404 });
  }
  const puzzleRating = Number(puz.rating);

  db.prepare(
    `UPDATE puzzles SET attempts = attempts + 1, solves = solves + ? WHERE id = ?`
  ).run(body.solved ? 1 : 0, body.puzzleId);

  if (!user) {
    return NextResponse.json({ prevElo: 1200, newElo: 1200, delta: 0 });
  }

  db.prepare(
    `UPDATE users
     SET puzzles_attempted = puzzles_attempted + 1,
         puzzles_solved = puzzles_solved + ?
     WHERE id = ?`
  ).run(body.solved ? 1 : 0, user.id);

  const update = applyUserRatingUpdate(
    user.id,
    'puzzle',
    puzzleRating,
    body.solved ? 1 : 0
  );

  return NextResponse.json({
    prevElo: update.prevRating,
    newElo: update.newRating,
    delta: update.delta,
  });
}
