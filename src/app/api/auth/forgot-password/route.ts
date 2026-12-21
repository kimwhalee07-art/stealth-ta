import { NextResponse } from 'next/server';
import { safeReadJson } from '@/lib/api-guard';
import { isPasswordResetMailConfigured, requestPasswordReset } from '@/lib/password-reset';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function resolveAppOrigin(req: Request): string {
  const envUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (envUrl) return envUrl.replace(/\/+$/, '');

  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  if (host) {
    const proto =
      req.headers.get('x-forwarded-proto') || (host.startsWith('localhost') ? 'http' : 'https');
    return `${proto}://${host}`;
  }
  return 'https://stealth-ta.vercel.app';
}

export async function POST(req: Request) {
  const parsed = await safeReadJson<{ email?: string }>(req);
  if (parsed.errorResponse) return parsed.errorResponse;

  const email = (parsed.data.email || '').trim();
  if (!EMAIL_REGEX.test(email)) {
    return NextResponse.json({ error: '올바른 이메일 주소를 입력해 주세요.' }, { status: 400 });
  }

  if (!isPasswordResetMailConfigured()) {
    return NextResponse.json(
      { error: '메일 발송 설정이 완료되지 않았습니다. 잠시 후 다시 시도해 주세요.' },
      { status: 503 }
    );
  }

  try {
    await requestPasswordReset(email, resolveAppOrigin(req));
  } catch (err) {
    // 계정 존재 여부를 노출하지 않기 위해 발송 실패도 동일한 응답을 돌려준다.
    console.error(
      '[forgot-password] unexpected error:',
      err instanceof Error ? err.message : 'unknown error'
    );
  }

  return NextResponse.json({
    ok: true,
    message:
      '가입된 이메일이라면 비밀번호 다시 설정 링크를 보내드렸습니다. 받은편지함과 스팸함을 확인해 주세요.',
  });
}
