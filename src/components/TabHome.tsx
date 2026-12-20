'use client';

import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  FilePlus2,
  MailWarning,
  Plus,
  Users,
} from 'lucide-react';
import { ClassRoom, Exam, ExamSubmission, ParentMessage, Student, SubjectPreset } from '@/lib/types';

interface TabHomeProps {
  classes: ClassRoom[];
  students: Student[];
  exams: Exam[];
  submissions: ExamSubmission[];
  messages: ParentMessage[];
  selectedClassId: string;
  selectedWeekKey: string;
  selectedWeekLabel: string;
  isDemo?: boolean;
  teacherEmail?: string;
  onSelectClass: (classId: string) => void;
  onCreateClass: (input: { name: string; subject: SubjectPreset; scheduleNote: string }) => Promise<void>;
  onGoUnsentSms: () => void;
  onGoWarnings: () => void;
  onGoNewExam: () => void;
}

export function TabHome({
  classes,
  students,
  exams,
  submissions,
  messages,
  selectedClassId,
  selectedWeekKey,
  selectedWeekLabel,
  isDemo,
  teacherEmail,
  onSelectClass,
  onCreateClass,
  onGoUnsentSms,
  onGoWarnings,
  onGoNewExam,
}: TabHomeProps) {
  const [showNewClass, setShowNewClass] = useState(false);
  const [newClassName, setNewClassName] = useState('');
  const [newClassSubject, setNewClassSubject] = useState<SubjectPreset>('math');
  const [newClassSchedule, setNewClassSchedule] = useState('');
  const [creating, setCreating] = useState(false);

  // 이번 주차 전체 반 또는 선택 반 기준 집계
  const weekExams = exams.filter((e) => e.weekKey === selectedWeekKey);
  const weekExamIds = new Set(weekExams.map((e) => e.id));

  const weekSubmissions = submissions.filter((s) => weekExamIds.has(s.examId));
  const warningCount = weekSubmissions.filter(
    (s) => (!s.frontNameVerified || s.handwritingWarning) && !s.warningResolved
  ).length;

  const weekMessages = messages.filter((m) => weekExamIds.has(m.examId));
  const unsentCount = weekMessages.filter((m) => !m.sentConfirmed).length;

  async function handleCreateClass(e: React.FormEvent) {
    e.preventDefault();
    if (!newClassName.trim()) return;
    setCreating(true);
    try {
      await onCreateClass({
        name: newClassName.trim(),
        subject: newClassSubject,
        scheduleNote: newClassSchedule.trim(),
      });
      setNewClassName('');
      setNewClassSchedule('');
      setShowNewClass(false);
    } finally {
      setCreating(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* 상단 액션 헤더 */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <h1 style={{ margin: 0, fontSize: 18, fontWeight: 700, letterSpacing: '-0.02em' }}>
              {selectedWeekLabel} 운영 현황
            </h1>
            {isDemo ? (
              <span className="badge badge-navy mobile-only-inline">예시 체험 모드</span>
            ) : teacherEmail ? (
              <span className="badge mobile-only-inline">{teacherEmail}</span>
            ) : null}
          </div>
          <p style={{ margin: '2px 0 0', fontSize: 12.5, color: 'var(--text-muted)' }}>
            미발송 문자와 답안지 확인 경고를 한눈에 처리하세요.
          </p>
        </div>
        <button id="home-new-exam-btn" type="button" className="btn btn-primary" onClick={onGoNewExam}>
          <FilePlus2 size={15} /> + 새 시험 올리기
        </button>
      </div>

      {/* 바로가기 2종: 문자 미발송 N명 / 이름·필체 경고 N건 */}
      <div className="grid-2">
        <button id="home-unsent-shortcut" type="button" className="kpi-card" onClick={onGoUnsentSms}>
          <div>
            <div className="kpi-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <MailWarning size={14} color="var(--navy)" /> 이번 주차 문자 미발송
            </div>
            <div className="kpi-value tabular">
              {unsentCount}
              <span style={{ fontSize: 14, fontWeight: 500, color: 'var(--text-muted)', marginLeft: 3 }}>명</span>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12.5, fontWeight: 600, color: 'var(--navy)' }}>
            문자 탭 이동 <ArrowRight size={14} />
          </div>
        </button>

        <button id="home-warning-shortcut" type="button" className="kpi-card" onClick={onGoWarnings}>
          <div>
            <div className="kpi-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <AlertTriangle size={14} color={warningCount > 0 ? 'var(--warn)' : 'var(--text-muted)'} /> 이번 주차 이름/필체 경고
            </div>
            <div className="kpi-value tabular" style={{ color: warningCount > 0 ? 'var(--warn)' : 'var(--text-primary)' }}>
              {warningCount}
              <span style={{ fontSize: 14, fontWeight: 500, color: 'var(--text-muted)', marginLeft: 3 }}>건</span>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12.5, fontWeight: 600, color: 'var(--navy)' }}>
            경고 확인 <ArrowRight size={14} />
          </div>
        </button>
      </div>

      {/* 내 반 카드 목록 */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <h2 className="section-heading" style={{ margin: 0 }}>내 반 목록</h2>
          <button
            id="toggle-new-class-btn"
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setShowNewClass((v) => !v)}
          >
            <Plus size={14} /> 새 반 만들기
          </button>
        </div>

        {showNewClass && (
          <form
            onSubmit={handleCreateClass}
            className="card card-pad new-class-form"
            style={{ marginBottom: 14 }}
          >
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>반 이름</span>
              <input
                id="new-class-name-input"
                className="input-control"
                placeholder="예: 고1 공통수학1 심화반"
                value={newClassName}
                onChange={(e) => setNewClassName(e.target.value)}
                required
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>과목</span>
              <select
                className="select-control"
                value={newClassSubject}
                onChange={(e) => setNewClassSubject(e.target.value as SubjectPreset)}
              >
                <option value="math">수학</option>
                <option value="english">영어</option>
                <option value="korean">국어</option>
              </select>
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>수업 일정 (선택)</span>
              <input
                className="input-control"
                placeholder="예: 월·수 18:30~21:00"
                value={newClassSchedule}
                onChange={(e) => setNewClassSchedule(e.target.value)}
              />
            </label>
            <button id="create-class-submit-btn" type="submit" className="btn btn-primary" disabled={creating}>
              {creating ? '생성 중...' : '반 추가'}
            </button>
          </form>
        )}

        {classes.length === 0 ? (
          <div className="card card-pad" style={{ textAlign: 'center', padding: '36px 20px' }}>
            <BookOpen size={24} color="var(--text-muted)" style={{ marginBottom: 8 }} />
            <div style={{ fontSize: 14.5, fontWeight: 700, marginBottom: 4 }}>아직 개설된 반이 없습니다</div>
            <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--text-muted)' }}>
              신규 강사 계정은 예시 데이터 없이 깨끗한 상태로 시작됩니다. 위 &apos;새 반 만들기&apos; 버튼으로 첫 반을 생성해 주세요.
            </p>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowNewClass(true)}>
              <Plus size={14} /> 첫 반 만들기
            </button>
          </div>
        ) : (
          <div className="grid-2">
            {classes.map((cls) => {
              const clsStudents = students.filter((s) => s.classId === cls.id);
              const clsExams = exams.filter((e) => e.classId === cls.id);
              const latestExam = clsExams.find((e) => e.weekKey === selectedWeekKey) || clsExams[0];
              const latestSubs = latestExam ? submissions.filter((s) => s.examId === latestExam.id) : [];
              const scored = latestSubs.filter((s) => typeof s.score === 'number');
              const avg =
                scored.length > 0
                  ? (scored.reduce((a, b) => a + (b.score || 0), 0) / scored.length).toFixed(1)
                  : '-';
              const clsUnsent = latestExam
                ? messages.filter((m) => m.examId === latestExam.id && !m.sentConfirmed).length
                : 0;
              const isSelected = cls.id === selectedClassId;

              return (
                <div
                  key={cls.id}
                  className="card card-pad"
                  style={{
                    borderColor: isSelected ? 'var(--navy)' : 'var(--border-subtle)',
                    background: isSelected ? 'var(--bg-surface)' : 'var(--bg-surface)',
                    cursor: 'pointer',
                  }}
                  onClick={() => onSelectClass(cls.id)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontSize: 15, fontWeight: 700 }}>{cls.name}</span>
                      {isSelected && <span className="badge badge-navy">선택됨</span>}
                    </div>
                    <span className="badge">
                      {cls.subject === 'math' ? '수학' : cls.subject === 'english' ? '영어' : '국어'}
                    </span>
                  </div>

                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginBottom: 12 }}>
                    {cls.scheduleNote || '수업 일정 미등록'} · 최근 시험: {latestExam ? latestExam.title : '없음'}
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8, paddingTop: 10, borderTop: '1px solid var(--border-subtle)' }}>
                    <div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>학생 수</div>
                      <div className="tabular" style={{ fontSize: 14, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Users size={13} color="var(--text-muted)" /> {clsStudents.length}명
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>최근 평균</div>
                      <div className="tabular" style={{ fontSize: 14, fontWeight: 700 }}>{avg}점</div>
                    </div>
                    <div>
                      <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>미발송 문자</div>
                      <div className="tabular" style={{ fontSize: 14, fontWeight: 700, color: clsUnsent > 0 ? 'var(--navy)' : 'var(--success)' }}>
                        {clsUnsent}명
                      </div>
                    </div>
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
