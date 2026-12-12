import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { PuzzleRecord, RushMode } from '@/engine/types';
import { getDb, rowToPuzzleRecord } from '@/server/db';
import { getRequestUser } from '@/server/requestAuth';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const count = Math.min(180, Math.max(20, Number(url.searchParams.get('count') ?? 120)));
  const db = getDb();

  // Return a balanced multi-tier pool across all ratings & move depths so the client
  // can enforce strict score-driven difficulty escalation dynamically.
  const rows = db
    .prepare('SELECT * FROM puzzles ORDER BY move_count ASC, rating ASC')
    .all();

  if (rows.length === 0) {
    return NextResponse.json({ puzzles: [] });
  }

  const allPuzzles: PuzzleRecord[] = rows.map(rowToPuzzleRecord);
  if (allPuzzles.length <= count) {
    return NextResponse.json({ puzzles: allPuzzles });
  }

  // Stratified sample across move_count buckets 1..5
  const byMoves = new Map<number, PuzzleRecord[]>();
  for (const p of allPuzzles) {
    const arr = byMoves.get(p.playerMoveCount) ?? [];
    arr.push(p);
    byMoves.set(p.playerMoveCount, arr);
  }

  const sampled: PuzzleRecord[] = [];
  for (const [, list] of byMoves) {
    // Shuffle slightly within bucket then take proportional share
    const shuffled = [...list].sort(() => Math.random() - 0.5);
    const share = Math.max(10, Math.round((list.length / allPuzzles.length) * count));
    sampled.push(...shuffled.slice(0, share));
  }

  sampled.sort((a, b) => a.rating - b.rating);
  return NextResponse.json({ puzzles: sampled.slice(0, count) });
}

export async function POST(req: Request) {
  const user = await getRequestUser();
  if (!user) {
    return NextResponse.json({ ok: true, personalBest: null });
  }

  const body = (await req.json()) as {
    mode: RushMode | 'battle';
    score: number;
    strikes: number;
    opponentName?: string;
    opponentScore?: number;
    won?: boolean | null;
    details?: unknown;
  };

  const db = getDb();
  const runId = `prun_${crypto.randomUUID()}`;

  if (body.mode === 'battle') {
    const wonVal = body.won === true ? 1 : body.won === false ? 0 : null;
    db.prepare(
      `INSERT INTO puzzle_runs (
        id, user_id, mode, score, strikes, opponent_name, opponent_score, won, details_json, created_at
      ) VALUES (?, ?, 'battle', ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      runId,
      user.id,
      Math.max(0, Math.floor(body.score)),
      Math.max(0, Math.floor(body.strikes)),
      body.opponentName ?? 'Rival Bot',
      Math.max(0, Math.floor(body.opponentScore ?? 0)),
      wonVal,
      body.details ? JSON.stringify(body.details) : null,
      Date.now()
    );
    if (wonVal === 1) {
      db.prepare('UPDATE users SET battle_wins = battle_wins + 1 WHERE id = ?').run(user.id);
    } else if (wonVal === 0) {
      db.prepare('UPDATE users SET battle_losses = battle_losses + 1 WHERE id = ?').run(user.id);
    }
    return NextResponse.json({ ok: true, runId, personalBest: null });
  }

  const validMode: RushMode =
    body.mode === 'rush5' ? 'rush5' : body.mode === 'survival' ? 'survival' : 'rush3';

  db.prepare(
    `INSERT INTO puzzle_runs (
      id, user_id, mode, score, strikes, details_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    runId,
    user.id,
    validMode,
    Math.max(0, Math.floor(body.score)),
    Math.max(0, Math.floor(body.strikes)),
    body.details ? JSON.stringify(body.details) : null,
    Date.now()
  );

  const col =
    validMode === 'rush5'
      ? 'rush5_best'
      : validMode === 'survival'
        ? 'survival_best'
        : 'rush3_best';

  db.prepare(`UPDATE users SET ${col} = MAX(${col}, ?) WHERE id = ?`).run(
    Math.max(0, Math.floor(body.score)),
    user.id
  );

  const updated = db.prepare(`SELECT ${col} AS best FROM users WHERE id = ?`).get(user.id);
  return NextResponse.json({ ok: true, runId, personalBest: Number(updated?.best ?? body.score) });
}
