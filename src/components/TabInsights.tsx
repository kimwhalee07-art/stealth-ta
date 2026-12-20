'use client';

import React, { useMemo, useState } from 'react';
import { BarChart3, Filter, User } from 'lucide-react';
import { ClassRoom, ErrorHabitType, Exam, ExamSubmission, Student } from '@/lib/types';

interface TabInsightsProps {
  activeClass: ClassRoom | null;
  students: Student[];
  exams: Exam[];
  submissions: ExamSubmission[];
  selectedExamId: string;
  onSelectExam: (examId: string) => void;
  onOpenStudent: (studentId: string) => void;
}

const HABIT_FILTERS: Array<'전체' | ErrorHabitType> = ['전체', '계산 실수', '개념 부족', '백지', '판독 보류'];

export function TabInsights({
  activeClass,
  students,
  exams,
  submissions,
  selectedExamId,
  onSelectExam,
  onOpenStudent,
}: TabInsightsProps) {
  const [habitFilter, setHabitFilter] = useState<'전체' | ErrorHabitType>('전체');
  const activeExam = exams.find((e) => e.id === selectedExamId) || exams[0] || null;

  const examSubs = useMemo(
    () => (activeExam ? submissions.filter((s) => s.examId === activeExam.id) : []),
    [activeExam, submissions]
  );

  // 최다 오답 문항 Top 3 (순수 코드 계산 0원)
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

  // 오답 습관별 학생 묶어보기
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
      <div className="card card-pad" style={{ textAlign: 'center', padding: 36 }}>
        <BarChart3 size={24} color="var(--text-muted)" style={{ marginBottom: 8 }} />
        <div style={{ fontWeight: 700, marginBottom: 4 }}>분석할 시험 데이터가 아직 없습니다</div>
        <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>시험·문자 탭에서 시험을 등록하고 분석을 실행하면 오답 Top 3와 습관별 학생이 자동 집계됩니다.</div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{activeClass.name} 모아보기</h1>
          <p style={{ margin: '2px 0 0', fontSize: 12.5, color: 'var(--text-muted)' }}>
            반 전체 최다 오답 문항 Top 3 · 오답 습관별 학생 묶어보기 (순수 코드 집계 0원)
          </p>
        </div>
        <select
          className="select-control"
          value={activeExam.id}
          onChange={(e) => onSelectExam(e.target.value)}
        >
          {exams.map((ex) => (
            <option key={ex.id} value={ex.id}>
              [{ex.weekLabel}] {ex.title}
            </option>
          ))}
        </select>
      </div>

      {/* 최다 오답 문항 Top 3 */}
      <div>
        <h2 className="section-heading">반 전체 최다 오답 문항 Top 3</h2>
        <div className="grid-3">
          {top3Wrong.map((item, idx) => (
            <div key={item.question.questionNumber} className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="badge badge-navy tabular">TOP {idx + 1}</span>
                  <span className="tabular" style={{ fontWeight: 700, fontSize: 15 }}>
                    {item.question.questionNumber}번 문항
                  </span>
                </div>
                <span className="badge">{item.question.difficulty}</span>
              </div>

              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                {item.question.unitName}
              </div>

              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
                  <span style={{ color: 'var(--text-muted)' }}>오답률 ({item.wrongCount}/{Math.max(examSubs.length, 1)}명)</span>
                  <strong className="tabular" style={{ color: item.wrongRate >= 50 ? 'var(--danger)' : 'var(--navy)' }}>
                    {item.wrongRate}%
                  </strong>
                </div>
                <div style={{ height: 6, background: 'var(--bg-subtle)', borderRadius: 2, overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${item.wrongRate}%`,
                      height: '100%',
                      background: item.wrongRate >= 50 ? 'var(--danger)' : 'var(--navy)',
                    }}
                  />
                </div>
              </div>

              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', background: 'var(--bg-subtle)', padding: '8px 10px', borderRadius: 4 }}>
                {item.question.solutionTrapSummary}
              </div>

              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                오답 학생: {item.studentNames.length > 0 ? item.studentNames.join(', ') : '없음'}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 오답 습관 필터별 학생 묶어보기 */}
      <div className="card">
        <div className="card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Filter size={15} color="var(--navy)" />
            <h2 className="card-title">오답 습관별 학생 묶어보기</h2>
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {HABIT_FILTERS.map((f) => (
              <button
                key={f}
                type="button"
                className={`btn btn-sm ${habitFilter === f ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setHabitFilter(f)}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        <div className="card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {groupedByHabit.map(({ habit, matchedStudents }) => (
            <div key={habit} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span
                  className={`badge ${
                    habit === '판독 보류'
                      ? 'badge-danger'
                      : habit === '개념 부족'
                        ? 'badge-navy'
                        : habit === '백지'
                          ? 'badge-warn'
                          : ''
                  }`}
                >
                  {habit}
                </span>
                <span className="tabular" style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                  {matchedStudents.length}명
                </span>
              </div>

              {matchedStudents.length === 0 ? (
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)', paddingLeft: 4 }}>
                  해당 오답 습관에 해당하는 학생이 없습니다.
                </div>
              ) : (
                <div className="grid-2">
                  {matchedStudents.map(({ student, items }) => (
                    <div
                      key={student.id}
                      style={{
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 4,
                        padding: '10px 12px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <span style={{ fontWeight: 700, fontSize: 13.5, display: 'flex', alignItems: 'center', gap: 5 }}>
                          <User size={13} color="var(--navy)" /> {student.name}
                        </span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => onOpenStudent(student.id)}
                        >
                          학생 상세 →
                        </button>
                      </div>
                      {items.map((it) => (
                        <div key={it.questionNumber} style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                          <strong className="tabular">{it.questionNumber}번</strong> · {it.causeSummary}
                        </div>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
