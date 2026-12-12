import { NextResponse } from 'next/server';
import {
  SESSION_COOKIE_NAME,
  registerAccount,
} from '@/server/auth';
import { getRequestUser } from '@/server/requestAuth';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { username?: string; password?: string };
    const current = await getRequestUser();
    const upgradeGuestId = current?.isGuest ? current.id : undefined;

    const { user, sessionId, expiresAt } = registerAccount(
      body.username ?? '',
      body.password ?? '',
      upgradeGuestId
    );

    const res = NextResponse.json({ user });
    res.cookies.set(SESSION_COOKIE_NAME, sessionId, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      expires: new Date(expiresAt),
    });
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Registration failed' },
      { status: 400 }
    );
  }
}
