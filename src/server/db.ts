import fs from 'fs';
import path from 'path';
import { PuzzleRecord } from '@/engine/types';
import bundledPuzzlesSeed from '../../data/puzzles.seed.json';

export interface SqliteStatement {
  run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint };
  get(...params: unknown[]): Record<string, unknown> | undefined;
  all(...params: unknown[]): Record<string, unknown>[];
}

export interface SqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): SqliteStatement;
  close(): void;
}

interface GlobalWithDb {
  __uxoDb?: SqliteDatabase;
  __uxoSeeded?: boolean;
}

const g = globalThis as unknown as GlobalWithDb;

export function runMigrations(db: SqliteDatabase): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT,
      is_guest INTEGER NOT NULL DEFAULT 1,
      avatar_color TEXT NOT NULL DEFAULT '#81b64c',
      board_theme TEXT NOT NULL DEFAULT 'classic',
      elo_rapid INTEGER NOT NULL DEFAULT 1200,
      elo_blitz INTEGER NOT NULL DEFAULT 1200,
      elo_bullet INTEGER NOT NULL DEFAULT 1200,
      elo_bot INTEGER NOT NULL DEFAULT 1200,
      elo_puzzle INTEGER NOT NULL DEFAULT 1200,
      games_rapid INTEGER NOT NULL DEFAULT 0,
      games_blitz INTEGER NOT NULL DEFAULT 0,
      games_bullet INTEGER NOT NULL DEFAULT 0,
      games_bot INTEGER NOT NULL DEFAULT 0,
      puzzles_solved INTEGER NOT NULL DEFAULT 0,
      puzzles_attempted INTEGER NOT NULL DEFAULT 0,
      rush3_best INTEGER NOT NULL DEFAULT 0,
      rush5_best INTEGER NOT NULL DEFAULT 0,
      survival_best INTEGER NOT NULL DEFAULT 0,
      battle_wins INTEGER NOT NULL DEFAULT 0,
      battle_losses INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS games (
      id TEXT PRIMARY KEY,
      mode TEXT NOT NULL,
      time_control TEXT NOT NULL,
      rated INTEGER NOT NULL DEFAULT 1,
      player_x_id TEXT,
      player_x_name TEXT NOT NULL,
      player_x_elo INTEGER NOT NULL,
      player_o_id TEXT,
      player_o_name TEXT NOT NULL,
      player_o_elo INTEGER NOT NULL,
      bot_id TEXT,
      result TEXT NOT NULL,
      termination TEXT NOT NULL,
      moves_json TEXT NOT NULL,
      elo_delta_x INTEGER NOT NULL DEFAULT 0,
      elo_delta_o INTEGER NOT NULL DEFAULT 0,
      accuracy_x REAL,
      accuracy_o REAL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS game_reviews (
      game_id TEXT PRIMARY KEY REFERENCES games(id) ON DELETE CASCADE,
      review_json TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rating_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      rating INTEGER NOT NULL,
      delta INTEGER NOT NULL,
      game_id TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS puzzles (
      id TEXT PRIMARY KEY,
      fen TEXT NOT NULL UNIQUE,
      setup_move_json TEXT,
      solution_json TEXT NOT NULL,
      rating INTEGER NOT NULL,
      themes_json TEXT NOT NULL,
      coach_hint TEXT NOT NULL,
      coach_explanation TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      solves INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS puzzle_runs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      mode TEXT NOT NULL,
      score INTEGER NOT NULL,
      strikes INTEGER NOT NULL,
      opponent_name TEXT,
      opponent_score INTEGER,
      won INTEGER,
      details_json TEXT,
      created_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_games_player_x ON games(player_x_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_games_player_o ON games(player_o_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_games_created ON games(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_rating_hist_user ON rating_history(user_id, category, created_at ASC);
    CREATE INDEX IF NOT EXISTS idx_puzzles_rating ON puzzles(rating);
    CREATE INDEX IF NOT EXISTS idx_puzzle_runs_user ON puzzle_runs(user_id, created_at DESC);
  `);

  // Idempotent migration for enriched multi-move puzzle columns
  const cols = db.prepare('PRAGMA table_info(puzzles)').all();
  const colNames = new Set(cols.map((c) => String(c.name)));
  const alterStmts: [string, string][] = [
    ['move_count', 'ALTER TABLE puzzles ADD COLUMN move_count INTEGER NOT NULL DEFAULT 1'],
    ['eval_before_cp', 'ALTER TABLE puzzles ADD COLUMN eval_before_cp INTEGER NOT NULL DEFAULT 0'],
    ['eval_after_cp', 'ALTER TABLE puzzles ADD COLUMN eval_after_cp INTEGER NOT NULL DEFAULT 0'],
    ['eval_gap_cp', 'ALTER TABLE puzzles ADD COLUMN eval_gap_cp INTEGER NOT NULL DEFAULT 250'],
    ['is_horizon_trap', 'ALTER TABLE puzzles ADD COLUMN is_horizon_trap INTEGER NOT NULL DEFAULT 0'],
    ['step_explanations_json', "ALTER TABLE puzzles ADD COLUMN step_explanations_json TEXT NOT NULL DEFAULT '[]'"],
  ];
  for (const [col, sql] of alterStmts) {
    if (!colNames.has(col)) {
      db.exec(sql);
    }
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_puzzles_moves_rating ON puzzles(move_count, rating)');
}

export function openDatabase(dbPath: string): SqliteDatabase {
  const sqliteModule = process.getBuiltinModule('node:sqlite') as
    | { DatabaseSync: new (filePath: string) => SqliteDatabase }
    | undefined;
  if (!sqliteModule) {
    throw new Error('Built-in node:sqlite module is unavailable in this Node runtime');
  }

  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new sqliteModule.DatabaseSync(dbPath);
  runMigrations(db);
  return db;
}

export function rowToPuzzleRecord(row: Record<string, unknown>): PuzzleRecord {
  const solutionMoves = JSON.parse(String(row.solution_json)) as PuzzleRecord['solutionMoves'];
  const fallbackCount = Math.ceil(solutionMoves.length / 2);
  return {
    id: String(row.id),
    fen: String(row.fen),
    setupMove: row.setup_move_json ? JSON.parse(String(row.setup_move_json)) : null,
    solutionMoves,
    playerMoveCount: Number(row.move_count ?? fallbackCount) || fallbackCount,
    rating: Number(row.rating),
    evalBeforeCp: Number(row.eval_before_cp ?? 0),
    evalAfterCp: Number(row.eval_after_cp ?? 0),
    evalGapCp: Number(row.eval_gap_cp ?? 250),
    isHorizonTrap: Number(row.is_horizon_trap ?? 0) === 1,
    themes: JSON.parse(String(row.themes_json)),
    coachHint: String(row.coach_hint),
    coachExplanation: String(row.coach_explanation),
    stepExplanations: row.step_explanations_json
      ? (JSON.parse(String(row.step_explanations_json)) as string[])
      : [],
  };
}

export function seedPuzzlesFromSnapshot(db: SqliteDatabase, seedFilePath?: string): number {
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM puzzles').get();
  const deepRow = db.prepare('SELECT COUNT(*) AS cnt FROM puzzles WHERE move_count >= 3').get();
  const existingCount = Number(countRow?.cnt ?? 0);
  const deepCount = Number(deepRow?.cnt ?? 0);
  if (existingCount > 0 && deepCount > 0) return existingCount;

  let puzzles: PuzzleRecord[];
  const targetPath = seedFilePath ?? path.join(process.cwd(), 'data', 'puzzles.seed.json');
  if (fs.existsSync(targetPath)) {
    const raw = fs.readFileSync(targetPath, 'utf-8');
    puzzles = JSON.parse(raw) as PuzzleRecord[];
  } else {
    puzzles = bundledPuzzlesSeed as unknown as PuzzleRecord[];
  }
  if (!puzzles || puzzles.length === 0) {
    return existingCount;
  }
  const upsert = db.prepare(`
    INSERT INTO puzzles (
      id, fen, setup_move_json, solution_json, rating, themes_json, coach_hint, coach_explanation,
      move_count, eval_before_cp, eval_after_cp, eval_gap_cp, is_horizon_trap, step_explanations_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(fen) DO UPDATE SET
      id = excluded.id,
      setup_move_json = excluded.setup_move_json,
      solution_json = excluded.solution_json,
      rating = excluded.rating,
      themes_json = excluded.themes_json,
      coach_hint = excluded.coach_hint,
      coach_explanation = excluded.coach_explanation,
      move_count = excluded.move_count,
      eval_before_cp = excluded.eval_before_cp,
      eval_after_cp = excluded.eval_after_cp,
      eval_gap_cp = excluded.eval_gap_cp,
      is_horizon_trap = excluded.is_horizon_trap,
      step_explanations_json = excluded.step_explanations_json
  `);

  db.exec('BEGIN');
  try {
    // If upgrading from legacy v1 puzzles without deep combinations, replace legacy rows cleanly
    if (existingCount > 0 && deepCount === 0) {
      db.exec('DELETE FROM puzzles');
    }
    for (const p of puzzles) {
      const moveCount = p.playerMoveCount ?? Math.ceil(p.solutionMoves.length / 2);
      upsert.run(
        p.id,
        p.fen,
        p.setupMove ? JSON.stringify(p.setupMove) : null,
        JSON.stringify(p.solutionMoves),
        p.rating,
        JSON.stringify(p.themes),
        p.coachHint,
        p.coachExplanation,
        moveCount,
        p.evalBeforeCp ?? 0,
        p.evalAfterCp ?? 0,
        p.evalGapCp ?? 250,
        p.isHorizonTrap ? 1 : 0,
        JSON.stringify(p.stepExplanations ?? [])
      );
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return puzzles.length;
}

export function getDb(): SqliteDatabase {
  if (!g.__uxoDb) {
    const defaultPath = process.env.VERCEL
      ? '/tmp/ultimatexo.db'
      : path.join(process.cwd(), 'data', 'ultimatexo.db');
    const dbPath = process.env.UXO_DB_PATH || defaultPath;
    g.__uxoDb = openDatabase(dbPath);
  }
  if (!g.__uxoSeeded) {
    g.__uxoSeeded = true;
    seedPuzzlesFromSnapshot(g.__uxoDb);
  }
  return g.__uxoDb;
}
