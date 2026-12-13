import { describe, expect, it } from 'vitest';
import {
  createBattleFriendRoom,
  getBattleMatch,
  joinBattleFriendRoom,
  joinBattleQueue,
  pollBattleFriendRoom,
  pollBattleQueue,
  submitBattlePuzzle,
} from '../battleStore';
import {
  createFriendRoom,
  getOnlineMatch,
  joinFriendRoom,
  joinOnlineQueue,
  matchOnlineWithRivalBot,
  performOnlineMatchAction,
  pollFriendRoom,
  pollOnlineQueue,
} from '../onlineStore';
import { kvGet } from '../sharedStore';

describe('Serverless Online Matchmaking & Puzzle Battle Stores', () => {
  it('pairs two players in online queue, executes moves, and caches finished game for review', async () => {
    const qA = await joinOnlineQueue({
      user: null,
      clientId: 'tab_alpha_1',
      timeControl: 'blitz_3_0',
      rated: false,
    });
    expect(qA.status).toBe('queued');
    if (qA.status !== 'queued') return;

    const qB = await joinOnlineQueue({
      user: null,
      clientId: 'tab_beta_2',
      timeControl: 'blitz_3_0',
      rated: false,
    });
    expect(qB.status).toBe('matched');
    if (qB.status !== 'matched') return;

    const pollA = await pollOnlineQueue(qA.ticketId);
    expect(pollA.status).toBe('matched');
    if (pollA.status !== 'matched') return;
    expect(pollA.gameId).toBe(qB.gameId);
    expect(pollA.yourSide).not.toBe(qB.yourSide);

    const xClient = pollA.yourSide === 'X' ? 'tab_alpha_1' : 'tab_beta_2';
    const oClient = pollA.yourSide === 'O' ? 'tab_alpha_1' : 'tab_beta_2';

    const afterX = await performOnlineMatchAction({
      gameId: qB.gameId,
      clientId: xClient,
      action: 'move',
      move: { board: 4, cell: 4 },
    });
    expect(afterX.moves).toHaveLength(1);
    expect(afterX.moves[0].notation).toBe('B2·b2');

    const afterResign = await performOnlineMatchAction({
      gameId: qB.gameId,
      clientId: oClient,
      action: 'resign',
    });
    expect(afterResign.status).toBe('finished');
    expect(afterResign.result).toBe('X');

    const cachedGame = await kvGet(`game:record:${qB.gameId}`);
    expect(cachedGame).not.toBeNull();
  });

  it('creates and joins private Friend Challenge room (GAME-XXXX)', async () => {
    const { code } = await createFriendRoom({
      user: null,
      clientId: 'host_tab_1',
      timeControl: 'rapid_10_0',
      rated: false,
    });
    expect(code).toMatch(/^GAME-[0-9A-F]{4}$/);

    const waiting = await pollFriendRoom(code);
    expect(waiting.status).toBe('waiting');

    const joined = await joinFriendRoom({
      code,
      user: null,
      clientId: 'guest_tab_2',
    });
    expect(joined.match.id).toBeTruthy();

    const hostPoll = await pollFriendRoom(code);
    expect(hostPoll.status).toBe('matched');
  });

  it('matches solo player with timed Online Rival Bot fallback', async () => {
    const res = await matchOnlineWithRivalBot({
      user: null,
      clientId: 'solo_tab_1',
      timeControl: 'blitz_3_0',
      rated: false,
    });
    expect(res.match.status).toBe('playing');
    const opp = res.yourSide === 'X' ? res.match.playerO : res.match.playerX;
    expect(opp.isBot).toBe(true);

    const fetched = await getOnlineMatch(res.gameId);
    expect(fetched).not.toBeNull();
  });

  it('pairs two players in 1v1 Puzzle Battle queue & friend room and syncs scores', async () => {
    const q1 = await joinBattleQueue(null, 'btl_p1');
    expect(q1.status).toBe('queued');
    if (q1.status !== 'queued') return;

    const q2 = await joinBattleQueue(null, 'btl_p2');
    expect(q2.status).toBe('matched');
    if (q2.status !== 'matched') return;

    const p1Poll = await pollBattleQueue(q1.ticketId);
    expect(p1Poll.status).toBe('matched');

    const afterSubmit = await submitBattlePuzzle({
      battleId: q2.battleId,
      clientId: 'btl_p1',
      puzzleIndex: 0,
      solved: true,
    });
    expect(afterSubmit.playerA.score).toBe(1);

    const room = await createBattleFriendRoom(null, 'btl_host');
    expect(room.code).toMatch(/^BATTLE-[0-9A-F]{4}$/);
    const joined = await joinBattleFriendRoom(room.code, null, 'btl_guest');
    expect(joined.battle.puzzles.length).toBeGreaterThanOrEqual(20);
    const hostPoll = await pollBattleFriendRoom(room.code);
    expect(hostPoll.status).toBe('matched');
    const fetched = await getBattleMatch(joined.battleId);
    expect(fetched).not.toBeNull();
  });
});
