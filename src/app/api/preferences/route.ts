import { NextResponse } from 'next/server';
import { getDb } from '@/server/db';
import { getRequestUser } from '@/server/requestAuth';

const VALID_THEMES = new Set(['classic', 'tournament', 'obsidian', 'walnut']);

export async function PATCH(req: Request) {
  const user = await getRequestUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const body = (await req.json()) as { boardTheme?: string };
  if (body.boardTheme && VALID_THEMES.has(body.boardTheme)) {
    getDb()
      .prepare('UPDATE users SET board_theme = ? WHERE id = ?')
      .run(body.boardTheme, user.id);
    return NextResponse.json({ boardTheme: body.boardTheme });
  }
  return NextResponse.json({ error: 'Invalid theme' }, { status: 400 });
}
