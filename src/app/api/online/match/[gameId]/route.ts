import { NextResponse } from 'next/server';
import { Move } from '@/engine/types';
import { getOnlineMatch, performOnlineMatchAction } from '@/server/onlineStore';

export async function GET(
  _req: Request,
  context: { params: Promise<{ gameId: string }> }
) {
  const { gameId } = await context.params;
  const match = await getOnlineMatch(gameId);
  if (!match) {
    return NextResponse.json({ error: 'Match not found' }, { status: 404 });
  }
  return NextResponse.json({ match });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ gameId: string }> }
) {
  try {
    const { gameId } = await context.params;
    const body = (await req.json()) as {
      clientId: string;
      action: 'move' | 'resign' | 'draw_offer' | 'draw_accept' | 'chat';
      move?: Move;
      text?: string;
    };

    const match = await performOnlineMatchAction({
      gameId,
      clientId: body.clientId,
      action: body.action,
      move: body.move,
      text: body.text,
    });
    return NextResponse.json({ match });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Action failed' },
      { status: 400 }
    );
  }
}
