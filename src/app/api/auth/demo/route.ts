import { NextResponse } from 'next/server';
import { setSessionCookie } from '@/lib/auth';
import { getOrCreateDemoTeacherSession } from '@/lib/store';

/**
 * 초대 코드 가입 흐름과 분리된 '예시 데이터로 둘러보기' 전용 데모 진입 라우트
 */
export async function POST() {
  const demo = await getOrCreateDemoTeacherSession();
  await setSessionCookie({
    teacherId: demo.teacherId,
    email: demo.email,
    isDemo: true,
    inviteVerified: true,
    iat: Date.now(),
  });
  return NextResponse.json({ ok: true, session: demo });
}
