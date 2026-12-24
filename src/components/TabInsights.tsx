'use client';

import React, { useMemo, useState } from 'react';
import { ArrowRight, BarChart3, Filter } from 'lucide-react';
import { ClassRoom, ErrorHabitType, Exam, ExamSubmission, Student } from '@/lib/types';

interface TabInsightsProps {
  activeClass: ClassRoom | null;
  students: Student[];
  exams: Exam[];
  submissions: ExamSubmission[];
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

  const top3Wrong = useMemo(() => {
    if (!activeExam) return [];
    const total = Math.max(examSubs.length, 1);
    return activeExam.questions
      .map((q) => {
        const missed = examSubs.filter((s) =>
          s.analyses.some((a) => a.questionNumber === q.questionNumber && !a.isCorrect)
        );
        return {
          question: q,
          wrongCount: missed.length,
          wrongRate: Math.round((missed.length / total) * 100),
          studentNames: missed
            .map((m) => students.find((st) => st.id === m.studentId)?.name || '')
            .filter(Boolean),
        };
      })
      .sort((a, b) => b.wrongCount - a.wrongCount || a.question.questionNumber - b.question.questionNumber)
      .slice(0, 3);
  }, [activeExam, examSubs, students]);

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
        <p className="empty-desc">
          {selectedWeekLabel} · 시험을 등록하고 분석하면 최다 오답 문항과 오답 원인별 학생이 자동으로 정리됩니다.
        </p>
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
          <p className="page-sub">반 전체 최다 오답 문항과 오답 원인별 학생을 모아 봅니다.</p>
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
                <span className="pill">{item.question.difficulty}</span>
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
                    오답률 ({item.wrongCount}/{Math.max(examSubs.length, 1)}명)
                  </span>
                  <strong
                    className="tabular"
                    style={{ color: item.wrongRate >= 50 ? 'var(--red)' : 'var(--blue)' }}
                  >
                    {item.wrongRate}%
                  </strong>
                </div>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{
                      width: item.wrongRate === 0 ? '0%' : `${Math.max(item.wrongRate, 2)}%`,
                      background: item.wrongRate >= 50 ? 'var(--red)' : 'var(--blue)',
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
