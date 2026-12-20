'use client';

import React, { useState } from 'react';
import { Eye, KeyRound, Lock, LogIn, ShieldCheck, UserPlus } from 'lucide-react';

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
        setError(data.error || '인증에 실패했습니다.');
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
        setError(data.error || '베타 초대 코드가 올바르지 않습니다.');
        return;
      }
      await onAuthenticated();
    } catch {
      setError('초대 코드 검증 중 오류가 발생했습니다.');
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
        setError('데모 세션 진입에 실패했습니다.');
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
      <div className="auth-container">
        <div style={{ textAlign: 'left', marginBottom: 4 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <span className="badge badge-navy">강사 전용 베타 v0.1</span>
            <span className="badge">학부모 노출 브랜드 0</span>
          </div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, letterSpacing: '-0.025em', color: 'var(--text-primary)' }}>
            강의 운영 워크스페이스
          </h1>
          <p style={{ margin: '6px 0 0', color: 'var(--text-muted)', fontSize: 13 }}>
            시험 문항 분석 · 오답 습관 정리 · 강사 말투 학부모 문자 초안
          </p>
        </div>

        {/* 메인 카드: 강사 로그인/가입 + 베타 초대 코드 게이트 */}
        <div className="card card-pad">
          {needsInviteOnly ? (
            <form onSubmit={handleVerifyInvite} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <KeyRound size={18} color="var(--navy)" />
                <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>베타 초대 코드 입력</h2>
              </div>
              <p style={{ margin: 0, fontSize: 13, color: 'var(--text-secondary)' }}>
                <strong>{existingSession?.email}</strong> 계정으로 로그인되었습니다.
                <br />
                강사 베타 초대 코드를 입력해야 워크스페이스에 입장할 수 있습니다. (신규 강사 계정은 예시 데이터 없이 깨끗한 빈 방으로 시작됩니다.)
              </p>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>초대 코드</span>
                <input
                  id="beta-invite-code-input"
                  className="input-control tabular"
                  type="text"
                  placeholder="초대 코드 6자리 입력"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  required
                  autoFocus
                />
              </label>

              {error && (
                <div style={{ padding: '8px 10px', borderRadius: 4, background: 'var(--danger-bg)', border: '1px solid var(--danger-border)', color: 'var(--danger)', fontSize: 12.5 }}>
                  {error}
                </div>
              )}

              <div style={{ display: 'flex', gap: 8 }}>
                <button id="verify-invite-btn" type="submit" className="btn btn-primary" style={{ flex: 1 }} disabled={busy}>
                  <ShieldCheck size={15} />
                  {busy ? '검증 중...' : '초대 코드 확인 후 입장'}
                </button>
                <button type="button" className="btn btn-secondary" onClick={handleLogout} disabled={busy}>
                  로그아웃
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleAuthSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6, background: 'var(--bg-subtle)', padding: 4, borderRadius: 4 }}>
                <button
                  type="button"
                  id="auth-mode-login"
                  className={`btn btn-sm ${mode === 'login' ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => { setMode('login'); setError(''); }}
                >
                  <LogIn size={14} /> 강사 로그인
                </button>
                <button
                  type="button"
                  id="auth-mode-signup"
                  className={`btn btn-sm ${mode === 'signup' ? 'btn-primary' : 'btn-ghost'}`}
                  onClick={() => { setMode('signup'); setError(''); }}
                >
                  <UserPlus size={14} /> 신규 강사 가입
                </button>
              </div>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>이메일</span>
                <input
                  id="auth-email-input"
                  className="input-control"
                  type="email"
                  placeholder="teacher@academy.kr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </label>

              <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>비밀번호 (6자 이상)</span>
                <input
                  id="auth-password-input"
                  className="input-control"
                  type="password"
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  minLength={6}
                  required
                />
              </label>

              {mode === 'signup' && (
                <div style={{ fontSize: 12, color: 'var(--text-muted)', background: 'var(--bg-subtle)', padding: '8px 10px', borderRadius: 4 }}>
                  <Lock size={12} style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }} />
                  가입 직후 <strong>베타 초대 코드</strong> 인증이 필요하며, 인증 완료 시 예시 데이터 없이 깨끗한 빈 워크스페이스로 시작합니다.
                </div>
              )}

              {error && (
                <div style={{ padding: '8px 10px', borderRadius: 4, background: 'var(--danger-bg)', border: '1px solid var(--danger-border)', color: 'var(--danger)', fontSize: 12.5 }}>
                  {error}
                </div>
              )}

              <button id="auth-submit-btn" type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? '처리 중...' : mode === 'signup' ? '가입하고 초대 코드 입력하기' : '로그인'}
              </button>
            </form>
          )}
        </div>

        {/* 분리된 데모 체험 경로 */}
        <div className="card card-pad" style={{ background: 'var(--navy-soft)', borderColor: 'var(--navy-border)' }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 200 }}>
              <div style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--navy)', marginBottom: 4 }}>
                예시 데이터로 바로 둘러보기
              </div>
              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-secondary)' }}>
                초대 코드 가입과 분리된 체험 전용 계정입니다. <strong>고2 미적분반 · 12월 4주차 · 학생 5명 · 8문항 시험</strong>으로 4탭을 즉시 체험할 수 있습니다.
              </p>
            </div>
            <button
              id="demo-preview-btn"
              type="button"
              className="btn btn-secondary"
              style={{ borderColor: 'var(--navy)', color: 'var(--navy)' }}
              onClick={handleDemoEnter}
              disabled={busy}
            >
              <Eye size={14} /> 예시 데이터로 둘러보기
            </button>
          </div>
        </div>

        <p style={{ margin: 0, fontSize: 11.5, color: 'var(--text-muted)', textAlign: 'center' }}>
          업로드 자료의 적법 이용 권한은 강사에게 있음 · 원본 PDF 즉시 파기 · 시험지 사진 1년 보관 후 자동 파기 · AI 학습 보조용
        </p>
      </div>
    </div>
  );
}
