import { cookies } from 'next/headers';
import { PublicUser, SESSION_COOKIE_NAME, getUserBySessionId } from './auth';

export async function getRequestUser(): Promise<PublicUser | null> {
  try {
    const cookieStore = await cookies();
    const sid = cookieStore.get(SESSION_COOKIE_NAME)?.value;
    return getUserBySessionId(sid);
  } catch {
    return null;
  }
}
