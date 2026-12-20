'use client';

import React, { useState } from 'react';
import { ArrowRight, Eye, KeyRound, Layers, Lock, LogIn, UserPlus } from 'lucide-react';

interface AuthGateProps {
  existingSession: {
    teacherId: string;
    email: string;
    isDemo: boolean;
    inviteVerified: boolean;
  } | null;
  onAuthenticated: () => Promise<void>;
}

export function AuthGate({ existingSession, onAuthenticated }: AuthGateProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const needsInviteOnly = Boolean(existingSession && !existingSession.inviteVerified);

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const endpoint = mode === 'signup' ? '/api/auth/signup' : '/api/auth/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '로그인하지 못했습니다.');
        return;
      }
      await onAuthenticated();
    } catch {
      setError('네트워크 오류가 발생했습니다.');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyInvite(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/auth/verify-invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: inviteCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || '초대 코드가 올바르지 않습니다.');
        return;
      }
      await onAuthenticated();
    } catch {
      setError('초대 코드 확인 중 오류가 발생했습니다.');
    } finally {
      setBusy(false);
    }
  }

  async function handleDemoEnter() {
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/auth/demo', { method: 'POST' });
      if (!res.ok) {
        setError('체험 화면을 열지 못했습니다. 잠시 후 다시 시도해 주세요.');
        return;
      }
      await onAuthenticated();
    } catch {
      setError('네트워크 오류가 발생했습니다.');
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/session', { method: 'DELETE' });
    await onAuthenticated();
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
          <h1 className="auth-title">시험 결과와 학부모 문자를 한 곳에서</h1>
          <p className="auth-sub">시험 등록부터 학부모 문자 초안까지, 강사 혼자 5분이면 끝납니다.</p>
        </div>

        <div className="auth-card">
          {needsInviteOnly ? (
            <form onSubmit={handleVerifyInvite} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="row" style={{ gap: 8 }}>
                <KeyRound size={18} color="var(--blue)" />
                <h2 className="card-title" style={{ fontSize: 16 }}>
                  베타 초대 코드
                </h2>
              </div>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--text-2)', lineHeight: 1.6 }}>
                <strong>{existingSession?.email}</strong> 계정으로 로그인되었습니다. 초대 코드를 입력하면 바로
                시작할 수 있습니다.
              </p>

              <label className="field">
                <span className="field-label">초대 코드</span>
                <input
                  id="beta-invite-code-input"
                  className="input tabular"
                  type="text"
                  placeholder="초대 코드 입력"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  required
                  autoFocus
                />
              </label>

              {error && <div className="error-banner">{error}</div>}

              <div className="row" style={{ gap: 8, flexWrap: 'nowrap' }}>
                <button id="verify-invite-btn" type="submit" className="btn btn-primary btn-lg" style={{ flex: 1 }} disabled={busy}>
                  {busy ? '확인 중…' : '입장하기'}
                  <ArrowRight size={15} />
                </button>
                <button type="button" className="btn btn-secondary btn-lg" onClick={handleLogout} disabled={busy}>
                  로그아웃
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleAuthSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="segmented">
                <button
                  type="button"
                  id="auth-mode-login"
                  className={`segmented-btn ${mode === 'login' ? 'active' : ''}`}
                  onClick={() => {
                    setMode('login');
                    setError('');
                  }}
                >
                  <LogIn size={14} /> 강사 로그인
                </button>
                <button
                  type="button"
                  id="auth-mode-signup"
                  className={`segmented-btn ${mode === 'signup' ? 'active' : ''}`}
                  onClick={() => {
                    setMode('signup');
                    setError('');
                  }}
                >
                  <UserPlus size={14} /> 신규 가입
                </button>
              </div>

              <label className="field">
                <span className="field-label">이메일</span>
                <input
                  id="auth-email-input"
                  className="input"
                  type="email"
                  placeholder="teacher@academy.kr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </label>

              <label className="field">
                <span className="field-label">비밀번호 (6자 이상)</span>
                <input
                  id="auth-password-input"
                  className="input"
                  type="password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={6}
                  required
                />
              </label>

              {mode === 'signup' && (
                <div style={{ display: 'flex', gap: 6, fontSize: 12.5, color: 'var(--text-3)', lineHeight: 1.5 }}>
                  <Lock size={13} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>가입 후 베타 초대 코드를 입력하면 빈 워크스페이스로 시작합니다.</span>
                </div>
              )}

              {error && <div className="error-banner">{error}</div>}

              <button id="auth-submit-btn" type="submit" className="btn btn-primary btn-lg" disabled={busy}>
                {busy ? '처리 중…' : mode === 'signup' ? '가입하기' : '로그인'}
              </button>
            </form>
          )}
        </div>

        <div className="auth-demo">
          <div style={{ flex: 1, minWidth: 180 }}>
            <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--blue)', marginBottom: 3 }}>
              예시 데이터로 둘러보기
            </div>
            <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-2)', lineHeight: 1.5 }}>
              고2 미적분반 · 학생 5명 · 8문항 시험 예시로 바로 체험합니다.
            </p>
          </div>
          <button
            id="demo-preview-btn"
            type="button"
            className="btn btn-secondary"
            onClick={handleDemoEnter}
            disabled={busy}
          >
            <Eye size={14} /> 예시 데이터로 둘러보기
          </button>
        </div>

        <p className="auth-foot">업로드한 자료의 이용 권한은 강사 본인에게 있습니다.</p>
      </div>
    </div>
  );
}
