import { NextResponse } from 'next/server';
import {
  joinBattleQueue,
  leaveBattleQueue,
  pollBattleQueue,
  startBattleWithRivalBot,
} from '@/server/battleStore';
import { getRequestUser } from '@/server/requestAuth';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const ticketId = url.searchParams.get('ticketId');
  if (!ticketId) {
    return NextResponse.json({ error: 'ticketId required' }, { status: 400 });
  }
  const result = await pollBattleQueue(ticketId);
  return NextResponse.json(result);
}

export async function POST(req: Request) {
  try {
    const user = await getRequestUser();
    const body = (await req.json()) as {
      action?: 'join' | 'leave' | 'bot_fallback';
      clientId?: string;
      ticketId?: string;
    };

    const clientId = body.clientId || 'client_anon';
    if (body.action === 'leave') {
      await leaveBattleQueue(body.ticketId);
      return NextResponse.json({ ok: true });
    }
    if (body.action === 'bot_fallback') {
      const matched = await startBattleWithRivalBot(user, clientId, body.ticketId);
      return NextResponse.json({ status: 'matched', ...matched });
    }
    const res = await joinBattleQueue(user, clientId);
    return NextResponse.json(res);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Battle queue failed' },
      { status: 400 }
    );
  }
}
