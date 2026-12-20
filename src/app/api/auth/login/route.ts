import { NextResponse } from 'next/server';
import { setSessionCookie } from '@/lib/auth';
import { loginTeacherAccount } from '@/lib/store';

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { email?: string; password?: string };
    const result = await loginTeacherAccount(body.email || '', body.password || '');

    await setSessionCookie({
      teacherId: result.teacherId,
      email: result.email,
      isDemo: result.isDemo,
      inviteVerified: result.inviteVerified,
      iat: Date.now(),
    });

    return NextResponse.json({
      ok: true,
      session: result,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '로그인에 실패했습니다.';
    return NextResponse.json({ error: message }, { status: 401 });
  }
}
