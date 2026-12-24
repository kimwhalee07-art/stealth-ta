'use client';

import React, { useMemo, useState } from 'react';
import { ArrowRight, BarChart3, Filter } from 'lucide-react';
import { ClassRoom, ErrorHabitType, Exam, ExamSubmission, Student, TeacherSettings } from '@/lib/types';
import {
  computeQuestionClassStats,
  difficultyPillClass,
  normalizeThresholds,
} from '@/lib/difficulty';

interface TabInsightsProps {
  activeClass: ClassRoom | null;
  students: Student[];
  exams: Exam[];
  submissions: ExamSubmission[];
  settings: TeacherSettings;
  selectedExamId: string;
  selectedWeekLabel: string;
  onSelectExam: (examId: string) => void;
  onOpenStudent: (studentId: string) => void;
  onGoNewExam: () => void;
}

const HABIT_FILTERS: Array<'전체' | ErrorHabitType> = ['전체', '계산 실수', '개념 부족', '백지', '판독 보류'];

function habitPillClass(habit: ErrorHabitType): string {
  switch (habit) {
    case '판독 보류':
      return 'pill pill-red';
    case '개념 부족':
      return 'pill pill-blue';
    case '계산 실수':
      return 'pill pill-amber';
    default:
      return 'pill';
  }
}

export function TabInsights({
  activeClass,
  students,
  exams,
  submissions,
  settings,
  selectedExamId,
  selectedWeekLabel,
  onSelectExam,
  onOpenStudent,
  onGoNewExam,
}: TabInsightsProps) {
  const [habitFilter, setHabitFilter] = useState<'전체' | ErrorHabitType>('전체');
  const activeExam = exams.find((e) => e.id === selectedExamId) || exams[0] || null;

  const examSubs = useMemo(
    () => (activeExam ? submissions.filter((s) => s.examId === activeExam.id) : []),
    [activeExam, submissions]
  );

  const t1 = settings.difficultyThresholds?.[0];
  const t2 = settings.difficultyThresholds?.[1];
  const t3 = settings.difficultyThresholds?.[2];
  const thresholds = useMemo(() => normalizeThresholds([t1, t2, t3]), [t1, t2, t3]);

  /** 문항별 반 정답률(맞은 수/채점 수)과 임계값 기반 난이도 라벨 — 분석 탭과 동일한 기준 */
  const questionStats = useMemo(
    () => computeQuestionClassStats(activeExam, examSubs, thresholds),
    [activeExam, examSubs, thresholds]
  );
  const gradedStudentCount = useMemo(
    () => questionStats.reduce((max, st) => Math.max(max, st.gradedCount), 0),
    [questionStats]
  );

  const top3Wrong = useMemo(
    () =>
      [...questionStats]
        .sort((a, b) => b.wrongCount - a.wrongCount || a.questionNumber - b.questionNumber)
        .slice(0, 3)
        .map((st) => ({
          ...st,
          studentNames: st.wrongStudentIds
            .map((id) => students.find((s) => s.id === id)?.name || '')
            .filter(Boolean),
        })),
    [questionStats, students]
  );

  const groupedByHabit = useMemo(() => {
    const targets: ErrorHabitType[] =
      habitFilter === '전체' ? ['계산 실수', '개념 부족', '백지', '판독 보류'] : [habitFilter];

    return targets.map((habit) => {
      const matchedStudents = students
        .map((st) => {
          const sub = examSubs.find((s) => s.studentId === st.id);
          const items = (sub?.analyses || []).filter((a) => !a.isCorrect && a.errorType === habit);
          if (items.length === 0) return null;
          return { student: st, items };
        })
        .filter((x): x is { student: Student; items: ExamSubmission['analyses'] } => x !== null);

      return { habit, matchedStudents };
    });
  }, [habitFilter, students, examSubs]);

  if (!activeClass || !activeExam) {
    return (
      <div className="card empty">
        <span className="empty-icon">
          <BarChart3 size={20} />
        </span>
        <div className="empty-title">이 주차에 등록된 시험이 없습니다</div>
        <button type="button" className="btn btn-primary" onClick={onGoNewExam}>
          시험 등록
        </button>
      </div>
    );
  }

  return (
    <div className="stack-lg">
      <div className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <h1 className="page-title">{activeClass.name} 모아보기</h1>
        </div>
        <select
          id="insights-exam-select"
          className="select"
          style={{ maxWidth: 320, minWidth: 0, flex: '0 1 320px' }}
          value={activeExam.id}
          onChange={(e) => onSelectExam(e.target.value)}
        >
          {exams.map((ex) => (
            <option key={ex.id} value={ex.id}>
              {ex.title}
            </option>
          ))}
        </select>
      </div>

      {/* 최다 오답 문항 Top 3 */}
      <div>
        <h2 className="section-title">최다 오답 문항 Top 3</h2>
        <div className="grid-3">
          {top3Wrong.map((item, idx) => (
            <div key={item.question.questionNumber} className="card card-pad stack-sm">
              <div className="row-between">
                <div className="row" style={{ gap: 6 }}>
                  <span className="pill pill-blue tabular">TOP {idx + 1}</span>
                  <span className="tabular" style={{ fontWeight: 700, fontSize: 15 }}>
                    {item.question.questionNumber}번 문항
                  </span>
                </div>
                <span className={difficultyPillClass(item.difficultyLabel)}>
                  {item.difficultyLabel ?? '채점 전'}
                </span>
              </div>

              <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text)' }}>
                {item.question.unitName}
              </div>

              <div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 12,
                    marginBottom: 6,
                  }}
                >
                  <span style={{ color: 'var(--text-3)' }}>
                    반 정답률 ({item.correctCount}/{item.gradedCount}명)
                  </span>
                  <strong className="tabular" style={{ color: 'var(--text)' }}>
                    {item.correctRate === null ? '—' : `${item.correctRate}%`}
                  </strong>
                </div>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{
                      width: `${item.correctRate ?? 0}%`,
                      background: 'var(--text-strong)',
                    }}
                  />
                </div>
              </div>

              <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-2)', lineHeight: 1.55 }}>
                {item.question.solutionTrapSummary}
              </p>

              <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
                오답 학생: {item.studentNames.length > 0 ? item.studentNames.join(', ') : '없음'}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 문항별 반 정답률 */}
      <div className="list-card" id="insights-question-rate-card">
        <div className="card-head">
          <h2 className="card-title">문항별 반 정답률</h2>
          <span className="tabular" style={{ fontSize: 12, color: 'var(--text-3)' }}>
            채점 {gradedStudentCount}명 · {thresholds.join(' / ')}%
          </span>
        </div>
        <div className="qrate-list">
          {questionStats.map((st) => (
            <div
              key={st.questionNumber}
              className="qrate-row"
              data-question-rate={st.questionNumber}
              data-difficulty={st.difficultyLabel || ''}
            >
              <div className="qrate-main">
                <span className="qrate-num tabular">{st.questionNumber}번</span>
                <span className="qrate-unit">{st.unitName}</span>
                <span className={difficultyPillClass(st.difficultyLabel)}>
                  {st.difficultyLabel ?? '채점 전'}
                </span>
              </div>
              <div className="qrate-meter">
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${st.correctRate ?? 0}%` }} />
                </div>
              </div>
              <div className="qrate-nums tabular">
                <strong>{st.correctRate === null ? '—' : `${st.correctRate}%`}</strong>
                <span>
                  {st.gradedCount > 0 ? `${st.correctCount}/${st.gradedCount}명` : '채점 전'}
                  {st.pendingCount > 0 ? ` · 판독 보류 ${st.pendingCount}` : ''}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 오답 원인별 학생 */}
      <div className="card">
        <div className="card-head">
          <div className="row" style={{ gap: 8 }}>
            <Filter size={15} color="var(--text-3)" />
            <h2 className="card-title">오답 원인별 학생</h2>
          </div>
          <div className="habit-chip-row" role="group" aria-label="오답 원인 필터">
            {HABIT_FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                className={`habit-chip ${habitFilter === f ? 'active' : ''}`}
                onClick={() => setHabitFilter(f)}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        <div className="card-body stack-md">
          {groupedByHabit.map(({ habit, matchedStudents }, groupIdx) => (
            <React.Fragment key={habit}>
              {groupIdx > 0 && <hr className="divider" />}
              <div>
                <div className="row" style={{ gap: 8, marginBottom: 4 }}>
                  <span className={habitPillClass(habit)}>{habit}</span>
                  <span className="tabular" style={{ fontSize: 12.5, color: 'var(--text-3)' }}>
                    {matchedStudents.length}명
                  </span>
                </div>

                {matchedStudents.length === 0 ? (
                  <div style={{ fontSize: 13, color: 'var(--text-3)', padding: '6px 0' }}>
                    해당하는 학생이 없습니다.
                  </div>
                ) : (
                  matchedStudents.map(({ student, items }) => (
                    <div key={student.id} className="list-row" style={{ alignItems: 'center' }}>
                      <div style={{ flex: '0 0 96px', fontWeight: 700, fontSize: 13.5 }}>
                        {student.name}
                      </div>
                      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
                        {items.map((it) => (
                          <div key={it.questionNumber} style={{ fontSize: 12.5, color: 'var(--text-2)' }}>
                            <strong className="tabular">{it.questionNumber}번</strong> · {it.causeSummary}
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => onOpenStudent(student.id)}
                      >
                        상세 <ArrowRight size={12} />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}
