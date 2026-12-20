import { NextResponse } from 'next/server';
import { getSessionFromCookies, setSessionCookie } from '@/lib/auth';
import { verifyTeacherInviteCode } from '@/lib/store';

export async function POST(req: Request) {
  const session = await getSessionFromCookies();
  if (!session) {
    return NextResponse.json({ error: '먼저 로그인 또는 회원가입을 완료해 주세요.' }, { status: 401 });
  }

  const body = (await req.json()) as { code?: string };
  const ok = await verifyTeacherInviteCode(session.teacherId, body.code || '');

  if (!ok) {
    return NextResponse.json(
      { error: '유효하지 않은 베타 초대 코드입니다. 코드를 다시 확인해 주세요.' },
      { status: 403 }
    );
  }

  const updated = {
    ...session,
    inviteVerified: true,
    iat: Date.now(),
  };
  await setSessionCookie(updated);

  return NextResponse.json({ ok: true, session: updated });
}
