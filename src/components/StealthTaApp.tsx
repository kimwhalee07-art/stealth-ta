'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  FileText,
  Home,
  Layers,
  LogOut,
  Settings,
  Users,
} from 'lucide-react';
import { AuthGate } from './AuthGate';
import { SettingsModal, SettingsTab } from './SettingsModal';
import { ExamSmsSection, TabExamSms } from './TabExamSms';
import { TabHome } from './TabHome';
import { TabInsights } from './TabInsights';
import { TabStudents } from './TabStudents';
import { TermsModal } from './TermsModal';
import { SubjectPreset, TeacherSettings, WorkspaceSnapshot } from '@/lib/types';
import { classifyWeekFromDate, getDateInWeek, getRecentWeekOptions } from '@/lib/weeks';

type TabKey = 'home' | 'exam' | 'students' | 'insights';

interface SessionInfo {
  teacherId: string;
  email: string;
  isDemo: boolean;
  inviteVerified: boolean;
}

const CURRENT_WEEK_KEY = classifyWeekFromDate(new Date()).weekKey;

export function StealthTaApp() {
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceSnapshot | null>(null);

  const [activeTab, setActiveTab] = useState<TabKey>('home');
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [selectedWeekKey, setSelectedWeekKey] = useState<string>(CURRENT_WEEK_KEY);
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [examSection, setExamSection] = useState<ExamSmsSection>('sms');
  const [filterUnsent, setFilterUnsent] = useState(false);
  const [filterWarnings, setFilterWarnings] = useState(false);
  const [focusedStudentId, setFocusedStudentId] = useState<string | undefined>(undefined);

  const [showSettings, setShowSettings] = useState(false);
  const [settingsInitialTab, setSettingsInitialTab] = useState<SettingsTab>('list');
  const [showTerms, setShowTerms] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const classRef = useRef(selectedClassId);
  const weekRef = useRef(selectedWeekKey);
  const examRef = useRef(selectedExamId);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const applySelection = useCallback(
    (data: WorkspaceSnapshot, nextClassId?: string, nextWeekKey?: string, preferredExamId?: string) => {
      const clsId =
        nextClassId && data.classes.some((c) => c.id === nextClassId)
          ? nextClassId
          : data.classes.some((c) => c.id === classRef.current)
            ? classRef.current
            : data.classes[0]?.id || '';
      const weekKey = nextWeekKey || weekRef.current;
      const weekExams = data.exams.filter((e) => e.classId === clsId && e.weekKey === weekKey);
      const wanted = preferredExamId !== undefined ? preferredExamId : examRef.current;
      const examId = weekExams.some((e) => e.id === wanted) ? wanted : weekExams[0]?.id || '';

      classRef.current = clsId;
      weekRef.current = weekKey;
      examRef.current = examId;
      setSelectedClassId(clsId);
      setSelectedWeekKey(weekKey);
      setSelectedExamId(examId);
      return { clsId, weekKey, examId, weekExams };
    },
    []
  );

  const loadWorkspace = useCallback(
    async (opts?: { classId?: string; weekKey?: string; examId?: string }) => {
      const res = await fetch('/api/workspace', { cache: 'no-store' });
      if (!res.ok) {
        setWorkspace(null);
        return;
      }
      const data = (await res.json()) as WorkspaceSnapshot & { session: SessionInfo };
      setSession(data.session);
      setWorkspace(data);
      applySelection(data, opts?.classId, opts?.weekKey, opts?.examId);
    },
    [applySelection]
  );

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
    if (!map.has(CURRENT_WEEK_KEY)) {
      map.set(CURRENT_WEEK_KEY, classifyWeekFromDate(new Date()));
    }
    return Array.from(map.values()).sort((a, b) => (a.weekKey < b.weekKey ? 1 : -1));
  }, [workspace?.exams]);

  const selectedWeekLabel =
    weekOptions.find((w) => w.weekKey === selectedWeekKey)?.weekLabel || '이번 주차';

  const activeClass =
    workspace?.classes.find((c) => c.id === selectedClassId) || workspace?.classes[0] || null;
  const classStudents = activeClass
    ? workspace!.students.filter((s) => s.classId === activeClass.id)
    : [];
  const classExams = activeClass
    ? workspace!.exams.filter((e) => e.classId === activeClass.id)
    : [];
  const weekExams = classExams.filter((e) => e.weekKey === selectedWeekKey);
  const activeExam = weekExams.find((e) => e.id === selectedExamId) || weekExams[0] || null;
  const activeWeekNotes = activeClass
    ? (workspace?.weekLessonNotes || []).find(
        (w) => w.classId === activeClass.id && w.weekKey === selectedWeekKey
      ) || null
    : null;

  function handleSelectWeek(nextWeekKey: string) {
    if (!workspace) return;
    applySelection(workspace, classRef.current, nextWeekKey, undefined);
  }

  function handleSelectClass(nextClassId: string) {
    if (!workspace) return;
    applySelection(workspace, nextClassId, weekRef.current, undefined);
  }

  function openTab(tab: TabKey) {
    setActiveTab(tab);
    if (tab === 'exam') {
      setFilterUnsent(false);
      setFilterWarnings(false);
    }
  }

  function openSettings(tab: SettingsTab = 'list') {
    setSettingsInitialTab(tab);
    setShowSettings(true);
  }

  async function handleSaveSettings(next: Partial<TeacherSettings>) {
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(next),
    });
    if (res.ok) {
      await loadWorkspace();
      showToast('설정이 저장되었습니다.');
    } else {
      showToast('설정 저장에 실패했습니다. 잠시 후 다시 시도해 주세요.');
    }
  }

  async function handleCreateClass(input: {
    name: string;
    subject: SubjectPreset;
    scheduleNote: string;
  }) {
    const res = await fetch('/api/classes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (res.ok && data.classRoom) {
      await loadWorkspace({ classId: data.classRoom.id });
      showToast(`'${data.classRoom.name}' 반을 만들었습니다.`);
    } else {
      showToast(data.error || '반 생성에 실패했습니다.');
    }
  }

  async function handleLogout() {
    await fetch('/api/auth/session', { method: 'DELETE' });
    setSession(null);
    setWorkspace(null);
    setActiveTab('home');
    classRef.current = '';
    examRef.current = '';
    setSelectedClassId('');
    setSelectedExamId('');
  }

  if (loadingAuth) {
    return (
      <div className="auth-page">
        <div style={{ fontSize: 13.5, color: 'var(--text-3)' }}>불러오는 중…</div>
      </div>
    );
  }

  if (!session || !session.inviteVerified || !workspace) {
    return <AuthGate existingSession={session} onAuthenticated={checkSession} />;
  }

  const tabs: Array<{ key: TabKey; label: string; icon: React.ReactNode }> = [
    { key: 'home', label: '홈', icon: <Home size={15} /> },
    { key: 'exam', label: '시험·문자', icon: <FileText size={15} /> },
    { key: 'students', label: '학생 DB', icon: <Users size={15} /> },
    { key: 'insights', label: '모아보기', icon: <BarChart3 size={15} /> },
  ];

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true">
              <Layers size={15} />
            </span>
            <span className="brand-name">강의 운영</span>
          </div>

          <div className="topbar-controls">
            <select
              id="topbar-class-select"
              aria-label="반 선택"
              className="select topbar-select"
              value={activeClass?.id || ''}
              onChange={(e) => handleSelectClass(e.target.value)}
            >
              {workspace.classes.length === 0 ? (
                <option value="">반 없음</option>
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
              className="select topbar-select tabular"
              value={selectedWeekKey}
              onChange={(e) => handleSelectWeek(e.target.value)}
            >
              {weekOptions.map((w) => (
                <option key={w.weekKey} value={w.weekKey}>
                  {w.weekLabel}
                </option>
              ))}
            </select>
          </div>

          <div className="topbar-actions">
            {session.isDemo && <span className="pill pill-blue topbar-badge">예시 모드</span>}
            <button
              id="topbar-settings-btn"
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => openSettings('list')}
            >
              <Settings size={14} /> 설정
            </button>
            <button
              id="topbar-logout-btn"
              type="button"
              className="btn btn-ghost btn-icon topbar-logout-btn"
              onClick={handleLogout}
              title="로그아웃"
              aria-label="로그아웃"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </header>

      <nav className="desktop-tabs" aria-label="주요 메뉴">
        <div className="desktop-tabs-inner">
          {tabs.map((t) => (
            <button
              key={t.key}
              id={`nav-tab-${t.key}`}
              type="button"
              className={`tab-btn ${activeTab === t.key ? 'active' : ''}`}
              onClick={() => openTab(t.key)}
            >
              {t.icon} {t.label}
            </button>
          ))}
        </div>
      </nav>

      <main className="main">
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
            onSelectClass={handleSelectClass}
            onCreateClass={handleCreateClass}
            onGoUnsentSms={() => {
              setFilterUnsent(true);
              setFilterWarnings(false);
              setExamSection('sms');
              setActiveTab('exam');
            }}
            onGoWarnings={() => {
              setFilterWarnings(true);
              setFilterUnsent(false);
              setExamSection('analysis');
              setActiveTab('exam');
            }}
            onGoNewExam={() => {
              setFilterUnsent(false);
              setFilterWarnings(false);
              setExamSection('exam');
              setActiveTab('exam');
            }}
            onGoExam={() => openTab('exam')}
          />
        )}

        {activeTab === 'exam' && (
          <TabExamSms
            activeClass={activeClass}
            students={classStudents}
            exams={weekExams}
            submissions={workspace.submissions}
            messages={workspace.messages}
            weekNotes={activeWeekNotes}
            weeklyMemos={workspace.weeklyMemos || []}
            settings={workspace.settings}
            selectedExamId={activeExam?.id || ''}
            section={examSection}
            selectedWeekKey={selectedWeekKey}
            selectedWeekLabel={selectedWeekLabel}
            defaultExamDate={getDateInWeek(selectedWeekKey)}
            filterOnlyUnsent={filterUnsent}
            filterOnlyWarnings={filterWarnings}
            onSelectExam={(id) => {
              examRef.current = id;
              setSelectedExamId(id);
            }}
            onSectionChange={(next) => {
              setExamSection(next);
            }}
            onSelectWeek={handleSelectWeek}
            onClearFilters={() => {
              setFilterUnsent(false);
              setFilterWarnings(false);
            }}
            onOpenSettings={() => openSettings('sms')}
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
            selectedWeekKey={selectedWeekKey}
            selectedWeekLabel={selectedWeekLabel}
            weeklyMemos={workspace.weeklyMemos || []}
            initialStudentId={focusedStudentId}
            onSelectWeek={handleSelectWeek}
            onRefresh={loadWorkspace}
            onToast={showToast}
          />
        )}

        {activeTab === 'insights' && (
          <TabInsights
            activeClass={activeClass}
            students={classStudents}
            exams={weekExams}
            submissions={workspace.submissions}
            settings={workspace.settings}
            selectedExamId={activeExam?.id || ''}
            selectedWeekLabel={selectedWeekLabel}
            onSelectExam={(id) => {
              examRef.current = id;
              setSelectedExamId(id);
            }}
            onOpenStudent={(stId) => {
              setFocusedStudentId(stId);
              setActiveTab('students');
            }}
            onGoNewExam={() => {
              setExamSection('exam');
              setActiveTab('exam');
            }}
          />
        )}
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <span>© 2026 강의 운영</span>
          <button id="open-terms-btn" type="button" className="footer-link" onClick={() => setShowTerms(true)}>
            이용 약관 · 처리 원칙
          </button>
        </div>
      </footer>

      <nav className="mobile-nav" aria-label="하단 메뉴">
        {tabs.map((t) => (
          <button
            key={t.key}
            id={`mobile-nav-${t.key}`}
            type="button"
            className={`mobile-nav-btn ${activeTab === t.key ? 'active' : ''}`}
            onClick={() => openTab(t.key)}
          >
            {t.key === 'home' ? <Home size={19} /> : t.key === 'exam' ? <FileText size={19} /> : t.key === 'students' ? <Users size={19} /> : <BarChart3 size={19} />}
            <span>{t.label}</span>
          </button>
        ))}
      </nav>

      {showSettings && (
        <SettingsModal
          settings={workspace.settings}
          initialTab={settingsInitialTab}
          teacherEmail={session.email}
          onClose={() => setShowSettings(false)}
          onSave={handleSaveSettings}
          onLogout={handleLogout}
        />
      )}

      {showTerms && <TermsModal onClose={() => setShowTerms(false)} />}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
