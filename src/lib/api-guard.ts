import { NextResponse } from 'next/server';
import { getSessionFromCookies, SessionPayload } from './auth';

export async function requireVerifiedTeacher(): Promise<
  { session: SessionPayload; errorResponse?: never } | { session?: never; errorResponse: NextResponse }
> {
  const session = await getSessionFromCookies();
  if (!session) {
    return {
      errorResponse: NextResponse.json(
        { error: '로그인이 필요합니다.' },
        { status: 401 }
      ),
    };
  }
  if (!session.inviteVerified) {
    return {
      errorResponse: NextResponse.json(
        { error: '베타 초대 코드 인증이 필요합니다.' },
        { status: 403 }
      ),
    };
  }
  return { session };
}
