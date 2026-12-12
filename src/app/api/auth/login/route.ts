import { NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME, loginAccount } from '@/server/auth';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { username?: string; password?: string };
    const { user, sessionId, expiresAt } = loginAccount(
      body.username ?? '',
      body.password ?? ''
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
      { error: err instanceof Error ? err.message : 'Login failed' },
      { status: 401 }
    );
  }
}
