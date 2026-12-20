import { NextResponse } from 'next/server';
import { setSessionCookie } from '@/lib/auth';
import { registerTeacherAccount } from '@/lib/store';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { email?: string; password?: string };
    const result = await registerTeacherAccount(body.email || '', body.password || '');

    await setSessionCookie({
      teacherId: result.teacherId,
      email: result.email,
      isDemo: false,
      inviteVerified: false, // 가입 후 베타 초대 코드(070707) 입력 필수
      iat: Date.now(),
    });

    return NextResponse.json({
      ok: true,
      session: result,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '회원가입 중 오류가 발생했습니다.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
