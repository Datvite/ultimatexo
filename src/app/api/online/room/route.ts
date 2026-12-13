import { NextResponse } from 'next/server';
import {
  OnlineTimeControlKey,
  createFriendRoom,
  joinFriendRoom,
  pollFriendRoom,
} from '@/server/onlineStore';
import { getRequestUser } from '@/server/requestAuth';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  if (!code) {
    return NextResponse.json({ error: 'code required' }, { status: 400 });
  }
  const result = await pollFriendRoom(code);
  return NextResponse.json(result);
}

export async function POST(req: Request) {
  try {
    const user = await getRequestUser();
    const body = (await req.json()) as {
      action?: 'create' | 'join';
      code?: string;
      timeControl?: OnlineTimeControlKey;
      rated?: boolean;
      clientId?: string;
    };

    const clientId = body.clientId || 'client_anon';
    if (body.action === 'join') {
      if (!body.code) {
        return NextResponse.json({ error: 'Room code required' }, { status: 400 });
      }
      const matched = await joinFriendRoom({ code: body.code, user, clientId });
      return NextResponse.json({ status: 'matched', ...matched });
    }

    const created = await createFriendRoom({
      user,
      clientId,
      timeControl: body.timeControl ?? 'blitz_5_0',
      rated: body.rated === true,
    });
    return NextResponse.json({ status: 'waiting', ...created });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Room request failed' },
      { status: 400 }
    );
  }
}
