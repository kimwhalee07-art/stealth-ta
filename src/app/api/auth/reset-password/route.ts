import { NextResponse } from 'next/server';
import { safeReadJson } from '@/lib/api-guard';
import { setSessionCookie } from '@/lib/auth';
import { resetPasswordWithToken } from '@/lib/password-reset';

export async function POST(req: Request) {
  const parsed = await safeReadJson<{
    token_hash?: string;
    token?: string;
    password?: string;
    passwordConfirm?: string;
  }>(req);
  if (parsed.errorResponse) return parsed.errorResponse;

  const body = parsed.data;
  const tokenHash = (body.token_hash || body.token || '').trim();
  const password = body.password || '';

  if (!tokenHash) {
    return NextResponse.json(
      { error: '재설정 링크가 올바르지 않습니다. 비밀번호 다시 설정을 요청해 주세요.' },
      { status: 400 }
    );
  }
  if (password.length < 6) {
    return NextResponse.json({ error: '비밀번호는 6자 이상으로 입력해 주세요.' }, { status: 400 });
  }
  if (body.passwordConfirm !== undefined && body.passwordConfirm !== password) {
    return NextResponse.json({ error: '비밀번호가 서로 일치하지 않습니다.' }, { status: 400 });
  }

  try {
    const session = await resetPasswordWithToken(tokenHash, password);

    await setSessionCookie({
      teacherId: session.teacherId,
      email: session.email,
      isDemo: session.isDemo,
      inviteVerified: session.inviteVerified,
      iat: Date.now(),
    });

    return NextResponse.json({ ok: true, session });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : '비밀번호를 변경하지 못했습니다. 잠시 후 다시 시도해 주세요.';
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
