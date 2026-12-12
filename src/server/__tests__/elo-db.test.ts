import path from 'path';
import { describe, expect, it } from 'vitest';
import { fenToState } from '@/engine/notation';
import { applyMove, isLegalMove } from '@/engine/rules';
import { createGuestUser, loginAccount, registerAccount } from '../auth';
import { openDatabase, rowToPuzzleRecord, seedPuzzlesFromSnapshot } from '../db';
import { applyUserRatingUpdate, calculateEloDelta, getKFactor } from '../elo';

describe('Elo System, Auth, SQLite Schema & Seeded Puzzles', () => {
  it('computes dynamic K-factors and symmetric Elo deltas', () => {
    expect(getKFactor(1200, 5)).toBe(40);
    expect(getKFactor(1500, 25)).toBe(24);
    expect(getKFactor(2100, 50)).toBe(16);

    const winDelta = calculateEloDelta(1200, 1200, 1, 10);
    const lossDelta = calculateEloDelta(1200, 1200, 0, 10);
    expect(winDelta).toBe(20);
    expect(lossDelta).toBe(-20);
    expect(calculateEloDelta(100, 2000, 0, 5)).toBe(0); // Rating floor 100
  });

  it('creates SQLite tables, upgrades guest accounts, and updates rating history', () => {
    const db = openDatabase(':memory:');
    const { user: guest } = createGuestUser(db);
    expect(guest.isGuest).toBe(true);
    expect(guest.eloBot).toBe(1200);

    const update = applyUserRatingUpdate(guest.id, 'bot', 1200, 1, 'gm_test_1', db);
    expect(update.delta).toBe(20);
    expect(update.newRating).toBe(1220);

    // Upgrade guest -> registered account preserves rating
    const upgraded = registerAccount('Tester_XO', 'secret123', guest.id, db);
    expect(upgraded.user.isGuest).toBe(false);
    expect(upgraded.user.username).toBe('Tester_XO');
    expect(upgraded.user.eloBot).toBe(1220);

    const loggedIn = loginAccount('Tester_XO', 'secret123', db);
    expect(loggedIn.user.id).toBe(guest.id);

    const histRows = db
      .prepare('SELECT * FROM rating_history WHERE user_id = ? AND category = ?')
      .all(guest.id, 'bot');
    expect(histRows.length).toBeGreaterThanOrEqual(2);
    db.close();
  });

  it('seeds >=180 deep multi-move puzzles and validates every FEN, solution sequence, and trap metadata', () => {
    const db = openDatabase(':memory:');
    const snapshot = path.join(process.cwd(), 'data', 'puzzles.seed.json');
    const seededCount = seedPuzzlesFromSnapshot(db, snapshot);
    expect(seededCount).toBeGreaterThanOrEqual(180);

    const rows = db.prepare('SELECT * FROM puzzles').all();
    expect(rows.length).toBeGreaterThanOrEqual(180);

    let multiMoveCount = 0;
    let threeMoveCount = 0;
    let fourPlusMoveCount = 0;
    let trapCount = 0;

    for (const row of rows) {
      const puz = rowToPuzzleRecord(row);
      let state = fenToState(puz.fen);
      expect(puz.solutionMoves.length).toBe(puz.playerMoveCount * 2 - 1);
      expect(puz.stepExplanations.length).toBe(puz.playerMoveCount);

      if (puz.playerMoveCount >= 2) multiMoveCount++;
      if (puz.playerMoveCount === 3) threeMoveCount++;
      if (puz.playerMoveCount >= 4) fourPlusMoveCount++;
      if (puz.isHorizonTrap) trapCount++;

      for (const m of puz.solutionMoves) {
        expect(isLegalMove(state, m)).toBe(true);
        state = applyMove(state, m);
      }
    }

    expect(multiMoveCount / rows.length).toBeGreaterThanOrEqual(0.8);
    expect(threeMoveCount).toBeGreaterThanOrEqual(40);
    expect(fourPlusMoveCount).toBeGreaterThanOrEqual(20);
    expect(trapCount).toBeGreaterThanOrEqual(15);

    db.close();
  });
});
