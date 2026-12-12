import crypto from 'crypto';
import { SqliteDatabase, getDb } from './db';

export const SESSION_COOKIE_NAME = 'uxo_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

const AVATAR_COLORS = [
  '#81b64c',
  '#5c8bb0',
  '#e56b55',
  '#f5b642',
  '#1baca6',
  '#a855f7',
  '#e68a2e',
];

export interface PublicUser {
  id: string;
  username: string;
  isGuest: boolean;
  avatarColor: string;
  boardTheme: string;
  eloRapid: number;
  eloBlitz: number;
  eloBullet: number;
  eloBot: number;
  eloPuzzle: number;
  gamesRapid: number;
  gamesBlitz: number;
  gamesBullet: number;
  gamesBot: number;
  puzzlesSolved: number;
  puzzlesAttempted: number;
  rush3Best: number;
  rush5Best: number;
  survivalBest: number;
  battleWins: number;
  battleLosses: number;
  createdAt: number;
}

export function rowToPublicUser(row: Record<string, unknown>): PublicUser {
  return {
    id: String(row.id),
    username: String(row.username),
    isGuest: Number(row.is_guest) === 1,
    avatarColor: String(row.avatar_color ?? '#81b64c'),
    boardTheme: String(row.board_theme ?? 'classic'),
    eloRapid: Number(row.elo_rapid ?? 1200),
    eloBlitz: Number(row.elo_blitz ?? 1200),
    eloBullet: Number(row.elo_bullet ?? 1200),
    eloBot: Number(row.elo_bot ?? 1200),
    eloPuzzle: Number(row.elo_puzzle ?? 1200),
    gamesRapid: Number(row.games_rapid ?? 0),
    gamesBlitz: Number(row.games_blitz ?? 0),
    gamesBullet: Number(row.games_bullet ?? 0),
    gamesBot: Number(row.games_bot ?? 0),
    puzzlesSolved: Number(row.puzzles_solved ?? 0),
    puzzlesAttempted: Number(row.puzzles_attempted ?? 0),
    rush3Best: Number(row.rush3_best ?? 0),
    rush5Best: Number(row.rush5_best ?? 0),
    survivalBest: Number(row.survival_best ?? 0),
    battleWins: Number(row.battle_wins ?? 0),
    battleLosses: Number(row.battle_losses ?? 0),
    createdAt: Number(row.created_at ?? Date.now()),
  };
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function createSession(userId: string, customDb?: SqliteDatabase): {
  sessionId: string;
  expiresAt: number;
} {
  const db = customDb ?? getDb();
  const sessionId = crypto.randomBytes(24).toString('hex');
  const expiresAt = Date.now() + SESSION_TTL_MS;
  db.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').run(
    sessionId,
    userId,
    expiresAt
  );
  return { sessionId, expiresAt };
}

export function getUserBySessionId(
  sessionId: string | undefined | null,
  customDb?: SqliteDatabase
): PublicUser | null {
  if (!sessionId) return null;
  const db = customDb ?? getDb();
  const row = db
    .prepare(
      `SELECT u.* FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.expires_at > ?`
    )
    .get(sessionId, Date.now());
  if (!row) return null;
  return rowToPublicUser(row);
}

export function createGuestUser(customDb?: SqliteDatabase): {
  user: PublicUser;
  sessionId: string;
  expiresAt: number;
} {
  const db = customDb ?? getDb();
  const id = `usr_${crypto.randomUUID()}`;
  const suffix = crypto.randomInt(1000, 9999);
  const username = `Guest_${suffix}_${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const avatarColor = AVATAR_COLORS[crypto.randomInt(0, AVATAR_COLORS.length)];
  const now = Date.now();

  db.prepare(
    `INSERT INTO users (id, username, password_hash, is_guest, avatar_color, created_at)
     VALUES (?, ?, NULL, 1, ?, ?)`
  ).run(id, username, avatarColor, now);

  // Seed initial rating history point for charts
  const histInsert = db.prepare(
    `INSERT INTO rating_history (user_id, category, rating, delta, game_id, created_at)
     VALUES (?, ?, 1200, 0, NULL, ?)`
  );
  for (const cat of ['rapid', 'blitz', 'bullet', 'bot', 'puzzle']) {
    histInsert.run(id, cat, now);
  }

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id)!;
  const { sessionId, expiresAt } = createSession(id, db);
  return { user: rowToPublicUser(row), sessionId, expiresAt };
}

export function registerAccount(
  username: string,
  password: string,
  upgradeGuestId?: string,
  customDb?: SqliteDatabase
): { user: PublicUser; sessionId: string; expiresAt: number } {
  const db = customDb ?? getDb();
  const cleanName = username.trim();
  if (!/^[a-zA-Z0-9_-]{3,20}$/.test(cleanName)) {
    throw new Error('Username must be 3-20 characters (letters, numbers, _ or -)');
  }
  if (password.length < 4) {
    throw new Error('Password must be at least 4 characters');
  }

  const existing = db
    .prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)')
    .get(cleanName);
  if (existing) {
    throw new Error('Username is already taken');
  }

  const pwHash = hashPassword(password);

  if (upgradeGuestId) {
    const guestRow = db
      .prepare('SELECT * FROM users WHERE id = ? AND is_guest = 1')
      .get(upgradeGuestId);
    if (guestRow) {
      db.prepare(
        `UPDATE users SET username = ?, password_hash = ?, is_guest = 0 WHERE id = ?`
      ).run(cleanName, pwHash, upgradeGuestId);
      const updated = db.prepare('SELECT * FROM users WHERE id = ?').get(upgradeGuestId)!;
      const { sessionId, expiresAt } = createSession(upgradeGuestId, db);
      return { user: rowToPublicUser(updated), sessionId, expiresAt };
    }
  }

  const id = `usr_${crypto.randomUUID()}`;
  const avatarColor = AVATAR_COLORS[crypto.randomInt(0, AVATAR_COLORS.length)];
  const now = Date.now();
  db.prepare(
    `INSERT INTO users (id, username, password_hash, is_guest, avatar_color, created_at)
     VALUES (?, ?, ?, 0, ?, ?)`
  ).run(id, cleanName, pwHash, avatarColor, now);

  const histInsert = db.prepare(
    `INSERT INTO rating_history (user_id, category, rating, delta, game_id, created_at)
     VALUES (?, ?, 1200, 0, NULL, ?)`
  );
  for (const cat of ['rapid', 'blitz', 'bullet', 'bot', 'puzzle']) {
    histInsert.run(id, cat, now);
  }

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id)!;
  const { sessionId, expiresAt } = createSession(id, db);
  return { user: rowToPublicUser(row), sessionId, expiresAt };
}

export function loginAccount(
  username: string,
  password: string,
  customDb?: SqliteDatabase
): { user: PublicUser; sessionId: string; expiresAt: number } {
  const db = customDb ?? getDb();
  const row = db
    .prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?) AND is_guest = 0')
    .get(username.trim());
  if (!row || !row.password_hash) {
    throw new Error('Invalid username or password');
  }
  if (!verifyPassword(password, String(row.password_hash))) {
    throw new Error('Invalid username or password');
  }
  const user = rowToPublicUser(row);
  const { sessionId, expiresAt } = createSession(user.id, db);
  return { user, sessionId, expiresAt };
}

export function parseSessionCookieFromHeader(cookieHeader: string | undefined): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const [k, ...rest] = part.trim().split('=');
    if (k === SESSION_COOKIE_NAME) {
      return decodeURIComponent(rest.join('='));
    }
  }
  return null;
}
