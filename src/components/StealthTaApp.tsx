'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  FileSpreadsheet,
  Home,
  LogOut,
  Settings,
  Users,
} from 'lucide-react';
import { AuthGate } from './AuthGate';
import { SettingsModal } from './SettingsModal';
import { ExamSmsStep, TabExamSms } from './TabExamSms';
import { TabHome } from './TabHome';
import { TabInsights } from './TabInsights';
import { TabStudents } from './TabStudents';
import { TermsModal } from './TermsModal';
import { SubjectPreset, TeacherSettings, WorkspaceSnapshot } from '@/lib/types';
import { getRecentWeekOptions } from '@/lib/weeks';

type TabKey = 'home' | 'exam' | 'students' | 'insights';

interface SessionInfo {
  teacherId: string;
  email: string;
  isDemo: boolean;
  inviteVerified: boolean;
}

export function StealthTaApp() {
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot | null>(null);

  const [activeTab, setActiveTab] = useState<TabKey>('home');
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [selectedWeekKey, setSelectedWeekKey] = useState<string>('2026-12-W4');
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [examStep, setExamStep] = useState<ExamSmsStep>(1);
  const [filterUnsent, setFilterUnsent] = useState(false);
  const [filterWarnings, setFilterWarnings] = useState(false);
  const [focusedStudentId, setFocusedStudentId] = useState<string | undefined>(undefined);

  const [showSettings, setShowSettings] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const loadWorkspace = useCallback(async () => {
    const res = await fetch('/api/workspace', { cache: 'no-store' });
    if (!res.ok) {
      setWorkspace(null);
      return;
    }
    const data = (await res.json()) as WorkspaceSnapshot & { session: SessionInfo };
    setSession(data.session);
    setWorkspace(data);

    setSelectedClassId((prev) => {
      if (prev && data.classes.some((c) => c.id === prev)) return prev;
      return data.classes[0]?.id || '';
    });
    setSelectedExamId((prev) => {
      if (prev && data.exams.some((e) => e.id === prev)) return prev;
      return data.exams[0]?.id || '';
    });
  }, []);

  const checkSession = useCallback(async () => {
    setLoadingAuth(true);
    try {
      const res = await fetch('/api/auth/session', { cache: 'no-store' });
      const data = (await res.json()) as { authenticated: boolean; session: SessionInfo | null };
      setSession(data.session);
      if (data.authenticated && data.session?.inviteVerified) {
        await loadWorkspace();
      } else {
        setWorkspace(null);
      }
    } finally {
      setLoadingAuth(false);
    }
  }, [loadWorkspace]);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  const weekOptions = useMemo(() => {
    const defaults = getRecentWeekOptions('2026-12-20');
    const map = new Map(defaults.map((w) => [w.weekKey, w]));
    for (const ex of workspace?.exams || []) {
      if (!map.has(ex.weekKey)) {
        map.set(ex.weekKey, { weekKey: ex.weekKey, weekLabel: ex.weekLabel });
      }
    }
    return Array.from(map.values()).sort((a, b) => (a.weekKey < b.weekKey ? 1 : -1));
  }, [workspace?.exams]);

  const selectedWeekLabel =
    weekOptions.find((w) => w.weekKey === selectedWeekKey)?.weekLabel || '2026년 12월 4주차';

  async function handleSaveSettings(next: Partial<TeacherSettings>) {
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    });
    if (res.ok) {
      await loadWorkspace();
      showToast('강사 맞춤 설정이 저장되었습니다.');
    }
  }

  async function handleCreateClass(input: { name: string; subject: SubjectPreset; scheduleNote: string }) {
    const res = await fetch('/api/classes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (res.ok && data.classRoom) {
      setSelectedClassId(data.classRoom.id);
      await loadWorkspace();
      showToast(`'${data.classRoom.name}' 반이 생성되었습니다.`);
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/session', { method: 'DELETE' });
    setSession(null);
    setWorkspace(null);
    setActiveTab('home');
    setSelectedClassId('');
    setSelectedExamId('');
  }

  if (loadingAuth) {
    return (
      <div className="auth-page">
        <div style={{ fontSize: 13.5, color: 'var(--text-muted)' }}>워크스페이스 세션 확인 중...</div>
      </div>
    );
  }

  // 베타 초대 코드 미인증 또는 미로그인 시 4탭 내부 접근 완전 차단
  if (!session || !session.inviteVerified || !workspace) {
    return <AuthGate existingSession={session} onAuthenticated={checkSession} />;
  }

  const activeClass = workspace.classes.find((c) => c.id === selectedClassId) || workspace.classes[0] || null;
  const classStudents = activeClass ? workspace.students.filter((s) => s.classId === activeClass.id) : [];
  const classExams = activeClass ? workspace.exams.filter((e) => e.classId === activeClass.id) : [];

  return (
    <div className="app-shell">
      {/* 상단 공통 바: 모바일 2행 컴팩트(1행 워크스페이스명+우측, 2행 반+주차 나란히) */}
      <header className="topbar">
        <div className="topbar-inner">
          <div className="topbar-row-1">
            <span className="workspace-mark">강의 운영</span>
            <div className="topbar-right">
              <span className="badge" title="현재 저장소 연결 상태">
                {workspace.runtime.mode === 'supabase' ? 'Supabase' : '폴백 DB'}
              </span>
              <button
                id="topbar-settings-btn"
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setShowSettings(true)}
              >
                <Settings size={14} /> 설정
              </button>
              <button
                id="topbar-logout-btn"
                type="button"
                className="btn btn-ghost btn-icon"
                onClick={handleLogout}
                title="로그아웃 / 계정 전환"
                aria-label="로그아웃"
              >
                <LogOut size={16} />
              </button>
            </div>
          </div>

          <div className="topbar-row-2">
            <select
              id="topbar-class-select"
              aria-label="반 선택"
              className="select-control"
              value={activeClass?.id || ''}
              onChange={(e) => {
                setSelectedClassId(e.target.value);
                const firstEx = workspace.exams.find((ex) => ex.classId === e.target.value);
                setSelectedExamId(firstEx?.id || '');
              }}
            >
              {workspace.classes.length === 0 ? (
                <option value="">반 없음 (홈에서 생성)</option>
              ) : (
                workspace.classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))
              )}
            </select>

            <select
              id="topbar-week-select"
              aria-label="주차 선택"
              className="select-control tabular"
              value={selectedWeekKey}
              onChange={(e) => setSelectedWeekKey(e.target.value)}
            >
              {weekOptions.map((w) => (
                <option key={w.weekKey} value={w.weekKey}>
                  {w.weekLabel}
                </option>
              ))}
            </select>

            {session.isDemo ? (
              <span className="badge badge-navy topbar-desktop-badge">예시 체험 모드</span>
            ) : (
              <span className="badge topbar-desktop-badge">{session.email}</span>
            )}
          </div>
        </div>
      </header>

      {/* 데스크톱 4탭 네비게이션 */}
      <nav className="desktop-tabs" aria-label="주요 탭">
        <div className="desktop-tabs-inner">
          <button
            id="nav-tab-home"
            type="button"
            className={`tab-btn ${activeTab === 'home' ? 'active' : ''}`}
            onClick={() => setActiveTab('home')}
          >
            <Home size={15} /> 홈
          </button>
          <button
            id="nav-tab-exam"
            type="button"
            className={`tab-btn ${activeTab === 'exam' ? 'active' : ''}`}
            onClick={() => setActiveTab('exam')}
          >
            <FileSpreadsheet size={15} /> 시험·문자
          </button>
          <button
            id="nav-tab-students"
            type="button"
            className={`tab-btn ${activeTab === 'students' ? 'active' : ''}`}
            onClick={() => setActiveTab('students')}
          >
            <Users size={15} /> 학생 DB
          </button>
          <button
            id="nav-tab-insights"
            type="button"
            className={`tab-btn ${activeTab === 'insights' ? 'active' : ''}`}
            onClick={() => setActiveTab('insights')}
          >
            <BarChart3 size={15} /> 모아보기
          </button>
        </div>
      </nav>

      {/* 메인 콘텐츠 영역 */}
      <main className="main-container">
        {activeTab === 'home' && (
          <TabHome
            classes={workspace.classes}
            students={workspace.students}
            exams={workspace.exams}
            submissions={workspace.submissions}
            messages={workspace.messages}
            selectedClassId={activeClass?.id || ''}
            selectedWeekKey={selectedWeekKey}
            selectedWeekLabel={selectedWeekLabel}
            isDemo={session.isDemo}
            teacherEmail={session.email}
            onSelectClass={(id) => {
              setSelectedClassId(id);
              const firstEx = workspace.exams.find((e) => e.classId === id);
              setSelectedExamId(firstEx?.id || '');
            }}
            onCreateClass={handleCreateClass}
            onGoUnsentSms={() => {
              setFilterUnsent(true);
              setFilterWarnings(false);
              setExamStep(3);
              setActiveTab('exam');
            }}
            onGoWarnings={() => {
              setFilterWarnings(true);
              setFilterUnsent(false);
              setExamStep(2);
              setActiveTab('exam');
            }}
            onGoNewExam={() => {
              setFilterUnsent(false);
              setFilterWarnings(false);
              setExamStep(1);
              setActiveTab('exam');
            }}
          />
        )}

        {activeTab === 'exam' && (
          <TabExamSms
            activeClass={activeClass}
            students={classStudents}
            exams={classExams}
            submissions={workspace.submissions}
            messages={workspace.messages}
            settings={workspace.settings}
            selectedExamId={selectedExamId}
            initialStep={examStep}
            filterOnlyUnsent={filterUnsent}
            filterOnlyWarnings={filterWarnings}
            onSelectExam={setSelectedExamId}
            onStepChange={setExamStep}
            onClearFilters={() => {
              setFilterUnsent(false);
              setFilterWarnings(false);
            }}
            onRefresh={loadWorkspace}
            onToast={showToast}
          />
        )}

        {activeTab === 'students' && (
          <TabStudents
            activeClass={activeClass}
            students={classStudents}
            exams={classExams}
            submissions={workspace.submissions}
            messages={workspace.messages}
            scoreHistory={workspace.scoreHistory}
            initialStudentId={focusedStudentId}
            onRefresh={loadWorkspace}
            onToast={showToast}
          />
        )}

        {activeTab === 'insights' && (
          <TabInsights
            activeClass={activeClass}
            students={classStudents}
            exams={classExams}
            submissions={workspace.submissions}
            selectedExamId={selectedExamId}
            onSelectExam={setSelectedExamId}
            onOpenStudent={(stId) => {
              setFocusedStudentId(stId);
              setActiveTab('students');
            }}
          />
        )}
      </main>

      {/* 법적 고지 푸터 + 약관 모달 버튼 */}
      <footer className="legal-footer">
        <div className="legal-footer-inner">
          <span>
            업로드 자료의 적법 이용 권한은 강사에게 있음 · 원본 PDF 즉시 파기 · 시험지 사진 1년 보관 후 자동 파기 · AI 학습 보조용
          </span>
          <button
            id="open-terms-btn"
            type="button"
            className="btn btn-ghost btn-sm terms-trigger-btn"
            style={{ fontSize: 12, padding: '2px 6px' }}
            onClick={() => setShowTerms(true)}
          >
            약관 및 처리 원칙 보기
          </button>
        </div>
      </footer>

      {/* 모바일/태블릿 하단 4탭 네비게이션 */}
      <nav className="mobile-bottom-nav" aria-label="모바일 하단 탭">
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'home' ? 'active' : ''}`}
          onClick={() => setActiveTab('home')}
        >
          <Home size={18} />
          <span>홈</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'exam' ? 'active' : ''}`}
          onClick={() => setActiveTab('exam')}
        >
          <FileSpreadsheet size={18} />
          <span>시험·문자</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'students' ? 'active' : ''}`}
          onClick={() => setActiveTab('students')}
        >
          <Users size={18} />
          <span>학생 DB</span>
        </button>
        <button
          type="button"
          className={`mobile-nav-btn ${activeTab === 'insights' ? 'active' : ''}`}
          onClick={() => setActiveTab('insights')}
        >
          <BarChart3 size={18} />
          <span>모아보기</span>
        </button>
      </nav>

      {showSettings && (
        <SettingsModal
          settings={workspace.settings}
          onClose={() => setShowSettings(false)}
          onSave={handleSaveSettings}
        />
      )}

      {showTerms && <TermsModal onClose={() => setShowTerms(false)} />}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
