import { TimeControlCategory } from '@/engine/types';
import { SqliteDatabase, getDb } from './db';

export function getKFactor(rating: number, gamesPlayed: number): number {
  if (gamesPlayed < 20) return 40;
  if (rating < 2000) return 24;
  return 16;
}

export function calculateExpectedScore(ratingA: number, ratingB: number): number {
  return 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
}

/**
 * Returns integer rating change for player A against opponent B.
 * scoreA: 1 = win, 0.5 = draw, 0 = loss.
 */
export function calculateEloDelta(
  ratingA: number,
  ratingB: number,
  scoreA: 1 | 0.5 | 0,
  gamesPlayedA: number
): number {
  const k = getKFactor(ratingA, gamesPlayedA);
  const expected = calculateExpectedScore(ratingA, ratingB);
  const delta = Math.round(k * (scoreA - expected));
  const clampedNew = Math.max(100, ratingA + delta);
  return clampedNew - ratingA;
}

export function categoryToColumn(category: TimeControlCategory): {
  eloCol: string;
  gamesCol: string | null;
} {
  switch (category) {
    case 'bullet':
      return { eloCol: 'elo_bullet', gamesCol: 'games_bullet' };
    case 'blitz':
      return { eloCol: 'elo_blitz', gamesCol: 'games_blitz' };
    case 'rapid':
      return { eloCol: 'elo_rapid', gamesCol: 'games_rapid' };
    case 'bot':
      return { eloCol: 'elo_bot', gamesCol: 'games_bot' };
    case 'puzzle':
      return { eloCol: 'elo_puzzle', gamesCol: null };
  }
}

export function applyUserRatingUpdate(
  userId: string,
  category: TimeControlCategory,
  opponentRating: number,
  score: 1 | 0.5 | 0,
  gameId?: string,
  customDb?: SqliteDatabase
): { prevRating: number; newRating: number; delta: number } {
  const db = customDb ?? getDb();
  const { eloCol, gamesCol } = categoryToColumn(category);

  const row = db
    .prepare(
      `SELECT ${eloCol} AS rating ${gamesCol ? `, ${gamesCol} AS games` : ', puzzles_attempted AS games'} FROM users WHERE id = ?`
    )
    .get(userId);

  if (!row) {
    return { prevRating: 1200, newRating: 1200, delta: 0 };
  }

  const prevRating = Number(row.rating ?? 1200);
  const gamesPlayed = Number(row.games ?? 0);
  const delta = calculateEloDelta(prevRating, opponentRating, score, gamesPlayed);
  const newRating = Math.max(100, prevRating + delta);

  if (gamesCol) {
    db.prepare(
      `UPDATE users SET ${eloCol} = ?, ${gamesCol} = ${gamesCol} + 1 WHERE id = ?`
    ).run(newRating, userId);
  } else {
    db.prepare(`UPDATE users SET ${eloCol} = ? WHERE id = ?`).run(newRating, userId);
  }

  db.prepare(
    `INSERT INTO rating_history (user_id, category, rating, delta, game_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(userId, category, newRating, delta, gameId ?? null, Date.now());

  return { prevRating, newRating, delta };
}
