import { NextResponse } from 'next/server';
import {
  OnlineTimeControlKey,
  joinOnlineQueue,
  leaveOnlineQueue,
  matchOnlineWithRivalBot,
  pollOnlineQueue,
} from '@/server/onlineStore';
import { getRequestUser } from '@/server/requestAuth';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const ticketId = url.searchParams.get('ticketId');
  if (!ticketId) {
    return NextResponse.json({ error: 'ticketId required' }, { status: 400 });
  }
  const result = await pollOnlineQueue(ticketId);
  return NextResponse.json(result);
}

export async function POST(req: Request) {
  try {
    const user = await getRequestUser();
    const body = (await req.json()) as {
      action?: 'join' | 'leave' | 'bot_fallback';
      timeControl?: OnlineTimeControlKey;
      rated?: boolean;
      clientId?: string;
      ticketId?: string;
    };

    const action = body.action ?? 'join';
    const timeControl: OnlineTimeControlKey = body.timeControl ?? 'blitz_3_0';
    const rated = body.rated !== false;
    const clientId = body.clientId || 'client_anon';

    if (action === 'leave') {
      await leaveOnlineQueue({ ticketId: body.ticketId, timeControl, rated });
      return NextResponse.json({ ok: true });
    }

    if (action === 'bot_fallback') {
      const matched = await matchOnlineWithRivalBot({
        user,
        clientId,
        timeControl,
        rated,
        ticketId: body.ticketId,
      });
      return NextResponse.json({ status: 'matched', ...matched });
    }

    const res = await joinOnlineQueue({ user, clientId, timeControl, rated });
    return NextResponse.json(res);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Queue request failed' },
      { status: 400 }
    );
  }
}
