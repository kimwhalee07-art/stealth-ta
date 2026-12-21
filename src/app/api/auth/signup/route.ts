import { NextResponse } from 'next/server';
import { safeReadJson } from '@/lib/api-guard';
import { setSessionCookie } from '@/lib/auth';
import { registerTeacherAccount } from '@/lib/store';

export async function POST(req: Request) {
  const parsed = await safeReadJson<{ email?: string; password?: string; passwordConfirm?: string }>(req);
  if (parsed.errorResponse) return parsed.errorResponse;
  const body = parsed.data;

  if (body.passwordConfirm !== undefined && body.passwordConfirm !== body.password) {
    return NextResponse.json({ error: '비밀번호가 서로 일치하지 않습니다.' }, { status: 400 });
  }

  try {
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
