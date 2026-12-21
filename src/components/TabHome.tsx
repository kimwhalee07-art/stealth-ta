'use client';

import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, BookOpen, MailWarning, Plus, Users } from 'lucide-react';
import {
  ClassRoom,
  Exam,
  ExamSubmission,
  ParentMessage,
  SUBJECT_PRESETS,
  Student,
  SubjectPreset,
  getSubjectLabel,
} from '@/lib/types';

interface TabHomeProps {
  classes: ClassRoom[];
  students: Student[];
  exams: Exam[];
  submissions: ExamSubmission[];
  messages: ParentMessage[];
  selectedClassId: string;
  selectedWeekKey: string;
  selectedWeekLabel: string;
  onSelectClass: (classId: string) => void;
  onCreateClass: (input: { name: string; subject: SubjectPreset; scheduleNote: string }) => Promise<void>;
  onGoUnsentSms: () => void;
  onGoWarnings: () => void;
  onGoNewExam: () => void;
  onGoExam: () => void;
}

const CUSTOM_SUBJECT = '__custom__';

export function TabHome({
  classes,
  students,
  exams,
  submissions,
  messages,
  selectedClassId,
  selectedWeekKey,
  selectedWeekLabel,
  onSelectClass,
  onCreateClass,
  onGoUnsentSms,
  onGoWarnings,
  onGoNewExam,
  onGoExam,
}: TabHomeProps) {
  const [showNewClass, setShowNewClass] = useState(false);
  const [newClassName, setNewClassName] = useState('');
  const [newClassSubject, setNewClassSubject] = useState<string>('math');
  const [customSubject, setCustomSubject] = useState('');
  const [newClassSchedule, setNewClassSchedule] = useState('');
  const [creating, setCreating] = useState(false);

  const activeClass = classes.find((c) => c.id === selectedClassId) || classes[0] || null;

  const weekStats = useMemo(() => {
    const weekExams = exams.filter((e) => e.weekKey === selectedWeekKey);
    const ids = new Set(weekExams.map((e) => e.id));
    const weekSubs = submissions.filter((s) => ids.has(s.examId));
    const warnings = weekSubs.filter(
      (s) => (!s.frontNameVerified || s.handwritingWarning) && !s.warningResolved
    ).length;
    // 문자 미발송: 시험 유무와 무관하게 이번 주차·선택 반 학생 전체 기준
    const clsStudents = activeClass ? students.filter((s) => s.classId === activeClass.id) : [];
    const unsent = clsStudents.filter((st) => {
      const sub = weekSubs.find((s) => s.studentId === st.id);
      const bySub = sub ? messages.find((m) => m.submissionId === sub.id) : undefined;
      if (bySub) return !bySub.sentConfirmed;
      const general = messages.find(
        (m) =>
          !m.submissionId &&
          m.studentId === st.id &&
          m.classId === activeClass?.id &&
          m.weekKey === selectedWeekKey
      );
      if (general) return !general.sentConfirmed;
      const legacy = messages.find(
        (m) => m.studentId === st.id && weekExams.some((e) => e.id === m.examId)
      );
      return !legacy?.sentConfirmed;
    }).length;
    const scored = weekSubs.filter((s) => typeof s.score === 'number');
    const avg =
      scored.length > 0
        ? Math.round((scored.reduce((a, b) => a + (b.score || 0), 0) / scored.length) * 10) / 10
        : null;
    return { warnings, unsent, avg };
  }, [exams, submissions, messages, selectedWeekKey, students, activeClass]);

  const activeStudentCount = activeClass
    ? students.filter((s) => s.classId === activeClass.id).length
    : 0;

  async function handleCreateClass(e: React.FormEvent) {
    e.preventDefault();
    const subject = newClassSubject === CUSTOM_SUBJECT ? customSubject.trim() : newClassSubject;
    if (!newClassName.trim() || !subject) return;
    setCreating(true);
    try {
      await onCreateClass({
        name: newClassName.trim(),
        subject,
        scheduleNote: newClassSchedule.trim(),
      });
      setNewClassName('');
      setCustomSubject('');
      setNewClassSchedule('');
      setNewClassSubject('math');
      setShowNewClass(false);
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="stack-lg">
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="page-title">{selectedWeekLabel} 운영 현황</h1>
          <p className="page-sub">보내야 할 문자와 확인이 필요한 시험지를 먼저 처리하세요.</p>
        </div>
        <button id="home-new-exam-btn" type="button" className="btn btn-primary" onClick={onGoNewExam}>
          <Plus size={16} /> 새 시험
        </button>
      </div>

      {/* KPI */}
      <div className="grid-4">
        <button
          id="home-unsent-shortcut"
          type="button"
          className="kpi-card clickable"
          onClick={onGoUnsentSms}
        >
          <div className="kpi-label">
            <MailWarning size={14} /> 문자 미발송
          </div>
          <div className="kpi-value tabular">
            {weekStats.unsent}
            <span className="kpi-unit">명</span>
          </div>
          <div className="kpi-foot">
            문자 보내기 <ArrowRight size={13} />
          </div>
        </button>

        <button
          id="home-warning-shortcut"
          type="button"
          className="kpi-card clickable"
          onClick={onGoWarnings}
        >
          <div className="kpi-label">
            <AlertTriangle size={14} /> 확인 필요
          </div>
          <div
            className="kpi-value tabular"
            style={{ color: weekStats.warnings > 0 ? 'var(--amber)' : 'var(--text)' }}
          >
            {weekStats.warnings}
            <span className="kpi-unit">건</span>
          </div>
          <div className="kpi-foot">
            시험지 확인 <ArrowRight size={13} />
          </div>
        </button>

        <div className="kpi-card">
          <div className="kpi-label">이번 주 평균</div>
          <div className="kpi-value tabular">
            {weekStats.avg !== null ? weekStats.avg : '-'}
            {weekStats.avg !== null && <span className="kpi-unit">점</span>}
          </div>
          <div className="kpi-foot" style={{ color: 'var(--text-3)', fontWeight: 500 }}>
            {activeClass ? activeClass.name : '반 없음'}
          </div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">
            <Users size={14} /> 등록 학생
          </div>
          <div className="kpi-value tabular">
            {activeStudentCount}
            <span className="kpi-unit">명</span>
          </div>
          <div className="kpi-foot" style={{ color: 'var(--text-3)', fontWeight: 500 }}>
            {activeClass ? activeClass.name : '반 없음'}
          </div>
        </div>
      </div>

      {/* 내 반 */}
      <div>
        <div className="row-between" style={{ marginBottom: 12 }}>
          <h2 className="section-title" style={{ margin: 0 }}>
            내 반
          </h2>
          <button
            id="toggle-new-class-btn"
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setShowNewClass((v) => !v)}
          >
            <Plus size={14} /> 새 반
          </button>
        </div>

        {showNewClass && (
          <form onSubmit={handleCreateClass} className="card card-pad new-class-form">
            <label className="field">
              <span className="field-label">반 이름</span>
              <input
                id="new-class-name-input"
                className="input"
                placeholder="예: 고1 공통수학1 심화반"
                value={newClassName}
                onChange={(e) => setNewClassName(e.target.value)}
                required
              />
            </label>
            <label className="field">
              <span className="field-label">과목</span>
              <select
                className="select"
                value={newClassSubject}
                onChange={(e) => setNewClassSubject(e.target.value)}
              >
                {SUBJECT_PRESETS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
                <option value={CUSTOM_SUBJECT}>직접 입력</option>
              </select>
            </label>
            {newClassSubject === CUSTOM_SUBJECT && (
              <label className="field">
                <span className="field-label">과목명</span>
                <input
                  className="input"
                  placeholder="예: 물리학Ⅱ"
                  value={customSubject}
                  onChange={(e) => setCustomSubject(e.target.value)}
                  required
                />
              </label>
            )}
            <label className="field">
              <span className="field-label">수업 일정 (선택)</span>
              <input
                className="input"
                placeholder="예: 월·수 18:30~21:00"
                value={newClassSchedule}
                onChange={(e) => setNewClassSchedule(e.target.value)}
              />
            </label>
            <button
              id="create-class-submit-btn"
              type="submit"
              className="btn btn-primary"
              disabled={creating}
            >
              {creating ? '만드는 중…' : '반 추가'}
            </button>
          </form>
        )}

        {classes.length === 0 ? (
          <div className="card empty">
            <span className="empty-icon">
              <BookOpen size={20} />
            </span>
            <div className="empty-title">아직 반이 없습니다</div>
            <p className="empty-desc">첫 반을 만들고 학생 명단을 등록해 보세요.</p>
            <button type="button" className="btn btn-primary" onClick={() => setShowNewClass(true)}>
              <Plus size={15} /> 반 만들기
            </button>
          </div>
        ) : (
          <div className="grid-2">
            {classes.map((cls) => {
              const clsStudents = students.filter((s) => s.classId === cls.id);
              const clsExams = exams.filter((e) => e.classId === cls.id);
              const latestExam =
                clsExams.find((e) => e.weekKey === selectedWeekKey) || clsExams[0];
              const weekExamsForClass = clsExams.filter((e) => e.weekKey === selectedWeekKey);
              const weekExamIds = new Set(weekExamsForClass.map((e) => e.id));
              const latestSubs = latestExam
                ? submissions.filter((s) => s.examId === latestExam.id)
                : [];
              const scored = latestSubs.filter((s) => typeof s.score === 'number');
              const avg =
                scored.length > 0
                  ? (scored.reduce((a, b) => a + (b.score || 0), 0) / scored.length).toFixed(1)
                  : '-';
              const clsUnsent = clsStudents.filter((st) => {
                const sub = submissions.find(
                  (s) => s.studentId === st.id && weekExamIds.has(s.examId)
                );
                const bySub = sub ? messages.find((m) => m.submissionId === sub.id) : undefined;
                if (bySub) return !bySub.sentConfirmed;
                const general = messages.find(
                  (m) =>
                    !m.submissionId &&
                    m.studentId === st.id &&
                    m.classId === cls.id &&
                    m.weekKey === selectedWeekKey
                );
                if (general) return !general.sentConfirmed;
                const legacy = messages.find(
                  (m) => m.studentId === st.id && weekExamIds.has(m.examId || '')
                );
                return !legacy?.sentConfirmed;
              }).length;
              const isSelected = cls.id === (activeClass?.id || '');

              return (
                <div
                  key={cls.id}
                  className="card card-pad"
                  onClick={() => onSelectClass(cls.id)}
                  style={{
                    cursor: 'pointer',
                    borderColor: isSelected ? 'var(--blue)' : 'var(--border)',
                    boxShadow: isSelected ? '0 0 0 1px var(--blue)' : 'var(--shadow-xs)',
                  }}
                >
                  <div className="row-between" style={{ marginBottom: 6 }}>
                    <div className="row" style={{ gap: 6 }}>
                      <span style={{ fontSize: 15, fontWeight: 700, letterSpacing: '-0.02em' }}>
                        {cls.name}
                      </span>
                      {isSelected && <span className="pill pill-blue">선택됨</span>}
                    </div>
                    <span className="pill">{getSubjectLabel(cls.subject)}</span>
                  </div>

                  <div style={{ fontSize: 12.5, color: 'var(--text-3)', marginBottom: 14 }}>
                    {cls.scheduleNote || '수업 일정 미등록'} · 최근 시험{' '}
                    {latestExam ? latestExam.title : '없음'}
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(3, 1fr)',
                      gap: 8,
                      paddingTop: 12,
                      borderTop: '1px solid var(--surface-2)',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 12, color: 'var(--text-3)' }}>학생</div>
                      <div className="tabular" style={{ fontSize: 14.5, fontWeight: 700 }}>
                        {clsStudents.length}명
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 12, color: 'var(--text-3)' }}>최근 평균</div>
                      <div className="tabular" style={{ fontSize: 14.5, fontWeight: 700 }}>
                        {avg}점
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 12, color: 'var(--text-3)' }}>미발송</div>
                      <div
                        className="tabular"
                        style={{
                          fontSize: 14.5,
                          fontWeight: 700,
                          color: clsUnsent > 0 ? 'var(--blue)' : 'var(--green)',
                        }}
                      >
                        {clsUnsent}명
                      </div>
                    </div>
                  </div>

                  <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="link-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectClass(cls.id);
                        onGoExam();
                      }}
                    >
                      시험·분석·문자 열기 <ArrowRight size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
