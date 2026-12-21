'use client';

import React, { useEffect, useState } from 'react';
import { ArrowLeft, KeyRound, Layers, Lock } from 'lucide-react';

export function ResetPasswordForm() {
  const [tokenHash, setTokenHash] = useState<string | null>(null);
  const [tokenType, setTokenType] = useState('recovery');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    setTokenHash(params.get('token_hash') || params.get('token') || '');
    setTokenType(params.get('type') || 'recovery');
  }, []);

  const passwordsMismatch = confirmPassword.length > 0 && confirmPassword !== password;
  const linkMissing = tokenHash !== null && tokenHash.length === 0;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (!tokenHash) {
      setError('재설정 링크가 만료되었거나 올바르지 않습니다. 비밀번호 다시 설정을 요청해 주세요.');
      return;
    }
    if (password.length < 6) {
      setError('비밀번호는 6자 이상으로 입력해 주세요.');
      return;
    }
    if (password !== confirmPassword) {
      setError('비밀번호가 서로 일치하지 않습니다.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token_hash: tokenHash,
          type: tokenType,
          password,
          passwordConfirm: confirmPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '비밀번호를 변경하지 못했습니다. 잠시 후 다시 시도해 주세요.');
        return;
      }
      // 서버에서 세션 쿠키를 설정했으므로 바로 워크스페이스로 들어간다.
      window.location.replace('/');
    } catch {
      setError('네트워크 오류가 발생했습니다.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-wrap">
        <div>
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              <Layers size={15} />
            </span>
            <span className="brand-name">강의 운영</span>
          </div>
          <h1 className="auth-title">비밀번호 다시 설정하기</h1>
          <p className="auth-sub">새로 사용할 비밀번호를 입력하면 바로 로그인됩니다.</p>
        </div>

        <div className="auth-card">
          {tokenHash === null ? (
            <div style={{ fontSize: 13.5, color: 'var(--text-3)' }}>불러오는 중…</div>
          ) : linkMissing ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="row" style={{ gap: 8 }}>
                <KeyRound size={18} color="var(--blue)" />
                <h2 className="card-title" style={{ fontSize: 16 }}>
                  재설정 링크 확인
                </h2>
              </div>
              <div className="error-banner" id="reset-link-invalid">
                재설정 링크가 만료되었거나 올바르지 않습니다. 비밀번호 다시 설정을 요청해 주세요.
              </div>
              <a id="reset-request-again-link" href="/?forgot=1" className="btn btn-primary btn-lg">
                비밀번호 다시 설정 요청하기
              </a>
              <a href="/" className="btn btn-ghost">
                <ArrowLeft size={14} /> 로그인으로 돌아가기
              </a>
            </div>
          ) : (
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="row" style={{ gap: 8 }}>
                <KeyRound size={18} color="var(--blue)" />
                <h2 className="card-title" style={{ fontSize: 16 }}>
                  새 비밀번호 입력
                </h2>
              </div>

              <label className="field">
                <span className="field-label">새 비밀번호 (6자 이상)</span>
                <input
                  id="reset-password-input"
                  className="input"
                  type="password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="new-password"
                  minLength={6}
                  required
                  autoFocus
                />
              </label>

              <label className="field">
                <span className="field-label">새 비밀번호 확인</span>
                <input
                  id="reset-password-confirm-input"
                  className="input"
                  type="password"
                  placeholder="••••••••"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  minLength={6}
                  required
                  aria-invalid={passwordsMismatch}
                  aria-describedby={passwordsMismatch ? 'reset-password-mismatch-hint' : undefined}
                />
                {passwordsMismatch && (
                  <span id="reset-password-mismatch-hint" className="field-error">
                    비밀번호가 서로 일치하지 않습니다.
                  </span>
                )}
              </label>

              <div style={{ display: 'flex', gap: 6, fontSize: 12.5, color: 'var(--text-3)', lineHeight: 1.5 }}>
                <Lock size={13} style={{ flexShrink: 0, marginTop: 2 }} />
                <span>영어·숫자·특수문자를 모두 사용할 수 있으며, 6자 이상이어야 합니다.</span>
              </div>

              {error && <div className="error-banner">{error}</div>}

              <button id="reset-submit-btn" type="submit" className="btn btn-primary btn-lg" disabled={busy}>
                {busy ? '변경 중…' : '비밀번호 변경하기'}
              </button>
              <a id="reset-back-link" href="/" className="btn btn-ghost">
                <ArrowLeft size={14} /> 로그인으로 돌아가기
              </a>
            </form>
          )}
        </div>

        <p className="auth-foot">업로드한 자료의 이용 권한은 강사 본인에게 있습니다.</p>
      </div>
    </div>
  );
}
