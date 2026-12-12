import { NextResponse } from 'next/server';
import { getDb, rowToPuzzleRecord } from '@/server/db';
import { getRequestUser } from '@/server/requestAuth';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const daily = url.searchParams.get('daily') === '1';
  const excludeParam = url.searchParams.get('exclude') ?? '';
  const excludeIds = new Set(excludeParam.split(',').filter(Boolean));
  const minMovesParam = url.searchParams.get('minMoves');
  const maxMovesParam = url.searchParams.get('maxMoves');
  const trapOnly = url.searchParams.get('trapOnly') === '1';

  const db = getDb();
  const user = await getRequestUser();
  const targetElo = Number(url.searchParams.get('rating') ?? user?.eloPuzzle ?? 1200);

  if (daily) {
    // Daily puzzle showcases deep multi-move tactical calculation (3+ player moves)
    let deepRows = db
      .prepare('SELECT * FROM puzzles WHERE move_count >= 3 ORDER BY id ASC')
      .all();
    if (deepRows.length === 0) {
      deepRows = db.prepare('SELECT * FROM puzzles ORDER BY id ASC').all();
    }
    if (deepRows.length === 0) {
      return NextResponse.json({ error: 'No puzzles seeded' }, { status: 404 });
    }
    const dayIndex = Math.floor(Date.now() / (24 * 60 * 60 * 1000)) % deepRows.length;
    return NextResponse.json({ puzzle: rowToPuzzleRecord(deepRows[dayIndex]) });
  }

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (minMovesParam !== null) {
    const minM = Math.max(1, Math.min(5, Number(minMovesParam)));
    conditions.push('move_count >= ?');
    params.push(minM);
  }
  if (maxMovesParam !== null) {
    const maxM = Math.max(1, Math.min(5, Number(maxMovesParam)));
    conditions.push('move_count <= ?');
    params.push(maxM);
  }
  if (trapOnly) {
    conditions.push('is_horizon_trap = 1');
  }

  // Default Rated Adaptive: always prioritize multi-move combinations (move_count >= 2)
  if (minMovesParam === null && maxMovesParam === null && !trapOnly) {
    conditions.push('move_count >= 2');
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  let rows = db
    .prepare(
      `SELECT * FROM puzzles
       ${whereClause}
       ORDER BY ABS(rating - ?) ASC, RANDOM()
       LIMIT 35`
    )
    .all(...params, targetElo);

  // Fallback if filter matched nothing
  if (rows.length === 0) {
    rows = db
      .prepare('SELECT * FROM puzzles ORDER BY ABS(rating - ?) ASC, RANDOM() LIMIT 25')
      .all(targetElo);
  }

  const filtered = rows.filter((r) => !excludeIds.has(String(r.id)));
  const pool = filtered.length > 0 ? filtered : rows;
  if (pool.length === 0) {
    return NextResponse.json({ error: 'No puzzles available' }, { status: 404 });
  }

  const topPool = pool.slice(0, Math.min(8, pool.length));
  const picked = topPool[Math.floor(Math.random() * topPool.length)];
  return NextResponse.json({ puzzle: rowToPuzzleRecord(picked) });
}
