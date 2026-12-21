import { createClient, SupabaseClient } from '@supabase/supabase-js';

/**
 * 비밀번호 재설정 (가입 이메일로 재설정 링크 발송 → 새 비밀번호 설정)
 *
 * - Supabase Admin API `generateLink({ type: 'recovery' })` 로 1회용 토큰(hashed_token)을 발급하고
 * - Resend(mail.bossmargin.kr)로 한국어 메일을 발송한다.
 * - 가입되지 않은 이메일이어도 응답은 동일하게 돌려주어 계정 존재 여부를 노출하지 않는다.
 */

const RESEND_ENDPOINT = 'https://api.resend.com/emails';
const DEFAULT_MAIL_FROM = '스텔스 AI 조교 <no-reply@mail.bossmargin.kr>';
const RESET_EMAIL_SUBJECT = '[스텔스 AI 조교] 비밀번호 다시 설정하기';

// 같은 이메일로 짧은 간격에 반복 요청이 오면 발송을 건너뛴다 (스팸·메일 폭탄 방지)
const RECENT_REQUEST_WINDOW_MS = 45 * 1000;
const recentRequests = new Map<string, number>();

function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export function isPasswordResetMailConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY &&
      process.env.RESEND_API_KEY
  );
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildResetEmailHtml(resetUrl: string): string {
  const safeUrl = escapeHtml(resetUrl);
  return `<!doctype html>
<html lang="ko">
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /></head>
<body style="margin:0;padding:0;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Malgun Gothic',Arial,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:460px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;">
          <tr>
            <td style="padding:32px;">
              <div style="font-size:13px;font-weight:700;color:#2563eb;letter-spacing:-0.01em;">강의 운영</div>
              <h1 style="margin:12px 0 0;font-size:21px;line-height:1.35;color:#0f172a;letter-spacing:-0.02em;">비밀번호 다시 설정하기</h1>
              <p style="margin:14px 0 0;font-size:14px;line-height:1.65;color:#475569;">안녕하세요.<br />아래 버튼을 눌러 새 비밀번호를 설정해 주세요.</p>
              <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:24px;">
                <tr>
                  <td style="border-radius:8px;background:#2563eb;">
                    <a href="${safeUrl}" style="display:inline-block;padding:13px 22px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:8px;">비밀번호 다시 설정하기</a>
                  </td>
                </tr>
              </table>
              <p style="margin:24px 0 0;font-size:12.5px;line-height:1.6;color:#64748b;">버튼이 눌리지 않으면 아래 주소를 브라우저 주소창에 붙여넣어 주세요.<br /><a href="${safeUrl}" style="color:#2563eb;word-break:break-all;">${safeUrl}</a></p>
              <p style="margin:20px 0 0;padding-top:16px;border-top:1px solid #e2e8f0;font-size:12px;line-height:1.6;color:#94a3b8;">이 링크는 한 번만 사용할 수 있으며, 일정 시간이 지나면 만료됩니다.<br />본인이 요청하지 않으셨다면 이 메일을 무시하셔도 됩니다. 비밀번호는 변경되지 않습니다.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function buildResetEmailText(resetUrl: string): string {
  return [
    '안녕하세요.',
    '아래 링크를 눌러 스텔스 AI 조교 비밀번호를 다시 설정해 주세요.',
    '',
    resetUrl,
    '',
    '이 링크는 한 번만 사용할 수 있으며, 일정 시간이 지나면 만료됩니다.',
    '본인이 요청하지 않으셨다면 이 메일을 무시하셔도 됩니다. 비밀번호는 변경되지 않습니다.',
  ].join('\n');
}

async function sendResetEmailViaResend(to: string, resetUrl: string): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error('메일 발송 설정이 완료되지 않았습니다.');
  }
  const from = process.env.MAIL_FROM || DEFAULT_MAIL_FROM;
  const response = await fetch(RESEND_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [to],
      subject: RESET_EMAIL_SUBJECT,
      html: buildResetEmailHtml(resetUrl),
      text: buildResetEmailText(resetUrl),
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    console.error('[password-reset] Resend send failed:', response.status, detail.slice(0, 300));
    throw new Error('메일 발송에 실패했습니다.');
  }
}

/**
 * 비밀번호 재설정 메일 요청.
 * 계정 존재 여부와 무관하게 예외를 던지지 않는다(발송 실패·미가입 이메일 모두 동일 응답).
 */
export async function requestPasswordReset(emailRaw: string, appOrigin: string): Promise<void> {
  const email = emailRaw.trim().toLowerCase();
  const sb = getSupabaseAdmin();
  if (!sb) {
    console.error('[password-reset] Supabase admin client is not configured.');
    return;
  }

  const lastRequestedAt = recentRequests.get(email) || 0;
  if (Date.now() - lastRequestedAt < RECENT_REQUEST_WINDOW_MS) {
    return;
  }
  recentRequests.set(email, Date.now());

  const { data, error } = await sb.auth.admin.generateLink({
    type: 'recovery',
    email,
  });

  const tokenHash = data?.properties?.hashed_token;
  if (error || !data?.user || !tokenHash) {
    // 가입되지 않은 이메일이거나 링크 생성 실패 — 외부에는 성공과 동일하게 응답한다.
    return;
  }

  const origin = appOrigin.replace(/\/+$/, '');
  const resetUrl = `${origin}/reset-password?token_hash=${encodeURIComponent(tokenHash)}&type=recovery`;

  try {
    await sendResetEmailViaResend(email, resetUrl);
  } catch (err) {
    console.error(
      '[password-reset] failed to send reset email:',
      err instanceof Error ? err.message : 'unknown error'
    );
  }
}

export interface PasswordResetSession {
  teacherId: string;
  email: string;
  isDemo: boolean;
  inviteVerified: boolean;
}

/**
 * 재설정 링크의 1회용 토큰을 확인하고 새 비밀번호로 변경한다.
 */
export async function resetPasswordWithToken(
  tokenHash: string,
  newPassword: string
): Promise<PasswordResetSession> {
  const sb = getSupabaseAdmin();
  if (!sb) {
    throw new Error('비밀번호 재설정을 처리할 수 없습니다. 잠시 후 다시 시도해 주세요.');
  }

  const token = tokenHash.trim();
  if (!token) {
    throw new Error('재설정 링크가 올바르지 않습니다. 비밀번호 다시 설정을 요청해 주세요.');
  }

  const { data, error } = await sb.auth.verifyOtp({ token_hash: token, type: 'recovery' });
  if (error || !data?.user) {
    throw new Error('재설정 링크가 만료되었거나 올바르지 않습니다. 비밀번호 다시 설정을 요청해 주세요.');
  }

  const user = data.user;
  const email = (user.email || '').toLowerCase();

  const { error: updateError } = await sb.auth.admin.updateUserById(user.id, {
    password: newPassword,
  });
  if (updateError) {
    console.error('[password-reset] updateUserById failed:', updateError.message);
    throw new Error('비밀번호를 변경하지 못했습니다. 잠시 후 다시 시도해 주세요.');
  }

  const { data: profile } = await sb
    .from('teacher_profiles')
    .select('invite_verified, is_demo')
    .eq('teacher_id', user.id)
    .maybeSingle();

  return {
    teacherId: user.id,
    email,
    isDemo: Boolean(profile?.is_demo),
    inviteVerified: Boolean(profile?.invite_verified),
  };
}
