import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME, createGuestUser } from '@/server/auth';
import { getDb } from '@/server/db';

export async function POST() {
  const cookieStore = await cookies();
  const sid = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (sid) {
    getDb().prepare('DELETE FROM sessions WHERE id = ?').run(sid);
  }
  const guest = createGuestUser();
  const res = NextResponse.json({ user: guest.user });
  res.cookies.set(SESSION_COOKIE_NAME, guest.sessionId, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    expires: new Date(guest.expiresAt),
  });
  return res;
}
