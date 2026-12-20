import { NextResponse } from 'next/server';
import { clearSessionCookie, getSessionFromCookies } from '@/lib/auth';

export async function GET() {
  const session = await getSessionFromCookies();
  return NextResponse.json({
    authenticated: Boolean(session),
    session: session
      ? {
          teacherId: session.teacherId,
          email: session.email,
          isDemo: session.isDemo,
          inviteVerified: session.inviteVerified,
        }
      : null,
  });
}

export async function DELETE() {
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
