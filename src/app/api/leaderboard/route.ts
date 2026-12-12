import { NextResponse } from 'next/server';
import { getDb } from '@/server/db';

const CATEGORY_MAP: Record<string, { col: string; gamesCol?: string }> = {
  rapid: { col: 'elo_rapid', gamesCol: 'games_rapid' },
  blitz: { col: 'elo_blitz', gamesCol: 'games_blitz' },
  bullet: { col: 'elo_bullet', gamesCol: 'games_bullet' },
  bot: { col: 'elo_bot', gamesCol: 'games_bot' },
  puzzle: { col: 'elo_puzzle', gamesCol: 'puzzles_solved' },
  rush3: { col: 'rush3_best' },
  rush5: { col: 'rush5_best' },
  survival: { col: 'survival_best' },
};

export async function GET(req: Request) {
  const url = new URL(req.url);
  const category = url.searchParams.get('category') ?? 'rapid';
  const cfg = CATEGORY_MAP[category] ?? CATEGORY_MAP.rapid;

  const db = getDb();
  const rows = db
    .prepare(
      `SELECT id, username, is_guest, avatar_color,
              ${cfg.col} AS score,
              ${cfg.gamesCol ? `${cfg.gamesCol} AS games_count` : 'battle_wins AS games_count'},
              elo_rapid, elo_blitz, elo_bullet, elo_bot, elo_puzzle,
              rush3_best, rush5_best, survival_best, battle_wins, battle_losses
       FROM users
       ORDER BY ${cfg.col} DESC, created_at ASC
       LIMIT 30`
    )
    .all();

  const entries = rows.map((r, idx) => ({
    rank: idx + 1,
    id: String(r.id),
    username: String(r.username),
    isGuest: Number(r.is_guest) === 1,
    avatarColor: String(r.avatar_color ?? '#81b64c'),
    score: Number(r.score ?? 0),
    gamesCount: Number(r.games_count ?? 0),
    battleWins: Number(r.battle_wins ?? 0),
    battleLosses: Number(r.battle_losses ?? 0),
  }));

  return NextResponse.json({ category, entries });
}
