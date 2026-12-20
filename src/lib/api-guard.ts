import { NextResponse } from 'next/server';
import { getSessionFromCookies, SessionPayload } from './auth';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string | undefined | null): boolean {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

export async function safeReadJson<T extends Record<string, unknown>>(
  req: Request
): Promise<{ data: T; errorResponse?: never } | { data?: never; errorResponse: NextResponse }> {
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {
        errorResponse: NextResponse.json(
          { error: '요청 본문 형식이 올바르지 않습니다.' },
          { status: 400 }
        ),
      };
    }
    return { data: parsed as T };
  } catch {
    return {
      errorResponse: NextResponse.json(
        { error: '요청 본문 형식이 올바르지 않습니다.' },
        { status: 400 }
      ),
    };
  }
}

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
