import { NextResponse } from 'next/server';
import {
  createBattleFriendRoom,
  joinBattleFriendRoom,
  pollBattleFriendRoom,
} from '@/server/battleStore';
import { getRequestUser } from '@/server/requestAuth';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get('code');
  if (!code) {
    return NextResponse.json({ error: 'code required' }, { status: 400 });
  }
  const result = await pollBattleFriendRoom(code);
  return NextResponse.json(result);
}

export async function POST(req: Request) {
  try {
    const user = await getRequestUser();
    const body = (await req.json()) as {
      action?: 'create' | 'join';
      code?: string;
      clientId?: string;
    };
    const clientId = body.clientId || 'client_anon';

    if (body.action === 'join') {
      if (!body.code) {
        return NextResponse.json({ error: 'Battle code required' }, { status: 400 });
      }
      const matched = await joinBattleFriendRoom(body.code, user, clientId);
      return NextResponse.json({ status: 'matched', ...matched });
    }

    const created = await createBattleFriendRoom(user, clientId);
    return NextResponse.json({ status: 'waiting', ...created });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Battle room failed' },
      { status: 400 }
    );
  }
}
