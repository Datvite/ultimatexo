import { NextResponse } from 'next/server';
import {
  SESSION_COOKIE_NAME,
  createGuestUser,
} from '@/server/auth';
import { getRequestUser } from '@/server/requestAuth';

export async function GET() {
  let user = await getRequestUser();
  if (!user) {
    const guest = createGuestUser();
    user = guest.user;
    const res = NextResponse.json({ user });
    res.cookies.set(SESSION_COOKIE_NAME, guest.sessionId, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      expires: new Date(guest.expiresAt),
    });
    return res;
  }
  return NextResponse.json({ user });
}
