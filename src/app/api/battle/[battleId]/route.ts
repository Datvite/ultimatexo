import { NextResponse } from 'next/server';
import { getBattleMatch, submitBattlePuzzle } from '@/server/battleStore';

export async function GET(
  _req: Request,
  context: { params: Promise<{ battleId: string }> }
) {
  const { battleId } = await context.params;
  const battle = await getBattleMatch(battleId);
  if (!battle) {
    return NextResponse.json({ error: 'Battle not found' }, { status: 404 });
  }
  return NextResponse.json({ battle });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ battleId: string }> }
) {
  try {
    const { battleId } = await context.params;
    const body = (await req.json()) as {
      clientId: string;
      puzzleIndex: number;
      solved: boolean;
    };
    const battle = await submitBattlePuzzle({
      battleId,
      clientId: body.clientId,
      puzzleIndex: body.puzzleIndex,
      solved: body.solved,
    });
    return NextResponse.json({ battle });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Submit failed' },
      { status: 400 }
    );
  }
}
