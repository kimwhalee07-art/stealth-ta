'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  FileUp,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { buildSmsHref, compressExamSheetImage, formatBytes } from '@/lib/client-utils';
import {
  ClassRoom,
  Exam,
  ExamQuestion,
  ExamSubmission,
  ParentMessage,
  QuestionDifficulty,
  Student,
  TeacherSettings,
} from '@/lib/types';

export type ExamSmsStep = 1 | 2 | 3;

interface TabExamSmsProps {
  activeClass: ClassRoom | null;
  students: Student[];
  exams: Exam[];
  submissions: ExamSubmission[];
  messages: ParentMessage[];
  settings: TeacherSettings;
  selectedExamId: string;
  initialStep: ExamSmsStep;
  filterOnlyUnsent: boolean;
  filterOnlyWarnings: boolean;
  onSelectExam: (examId: string) => void;
  onStepChange: (step: ExamSmsStep) => void;
  onClearFilters: () => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

export function TabExamSms({
  activeClass,
  students,
  exams,
  submissions,
  messages,
  settings,
  selectedExamId,
  initialStep,
  filterOnlyUnsent,
  filterOnlyWarnings,
  onSelectExam,
  onStepChange,
  onClearFilters,
  onRefresh,
  onToast,
}: TabExamSmsProps) {
  const activeExam = exams.find((e) => e.id === selectedExamId) || exams[0] || null;

  // Step 1 state
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [newExamTitle, setNewExamTitle] = useState('');
  const [newExamDate, setNewExamDate] = useState('2026-12-20');
  const [newExamHomework, setNewExamHomework] = useState(settings.defaultNextHomework || '');
  const [parsingPdf, setParsingPdf] = useState(false);

  const [editingQuestions, setEditingQuestions] = useState<ExamQuestion[] | null>(null);
  const [savingQuestions, setSavingQuestions] = useState(false);

  // Step 2 state
  const [uploadStudentId, setUploadStudentId] = useState<string>(students[0]?.id || '');
  const [maskTopName, setMaskTopName] = useState(true);
  const [frontNameChecked, setFrontNameChecked] = useState(true);
  const [simulateBackWarning, setSimulateBackWarning] = useState(false);
  const [queueStatus, setQueueStatus] = useState<string>('');
  const [uploadingQueue, setUploadingQueue] = useState(false);

  // Step 3 state
  const [runningStudentId, setRunningStudentId] = useState<string | null>(null);
  const [draftEdits, setDraftEdits] = useState<Record<string, string>>({});
  const [savingMsgId, setSavingMsgId] = useState<string | null>(null);

  const questionsToShow = editingQuestions ?? activeExam?.questions ?? [];

  const examSubmissions = useMemo(
    () => (activeExam ? submissions.filter((s) => s.examId === activeExam.id) : []),
    [activeExam, submissions]
  );

  const examMessages = useMemo(
    () => (activeExam ? messages.filter((m) => m.examId === activeExam.id) : []),
    [activeExam, messages]
  );

  const classAverage = useMemo(() => {
    const scored = examSubmissions.filter((s) => typeof s.score === 'number');
    if (scored.length === 0) return 0;
    return Math.round((scored.reduce((a, b) => a + (b.score || 0), 0) / scored.length) * 10) / 10;
  }, [examSubmissions]);

  if (!activeClass) {
    return (
      <div className="card card-pad" style={{ textAlign: 'center', padding: 36 }}>
        <div style={{ fontWeight: 700, marginBottom: 6 }}>먼저 홈 탭에서 반을 생성해 주세요.</div>
        <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>반을 선택하면 시험 업로드, 학생 답안지 촬영, 학부모 문자 생성을 진행할 수 있습니다.</div>
      </div>
    );
  }

  // ---- Step 1: PDF 1회 파싱 (원본 즉시 파기) ----
  async function handlePdfUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!pdfFile || !activeClass) {
      onToast('시험지 또는 답지 PDF 파일을 선택해 주세요.');
      return;
    }
    setParsingPdf(true);
    try {
      const form = new FormData();
      form.append('file', pdfFile);
      form.append('classId', activeClass.id);
      form.append('title', newExamTitle.trim() || pdfFile.name.replace(/\.pdf$/i, ''));
      form.append('examDate', newExamDate);
      form.append('nextHomework', newExamHomework);
      form.append('subject', activeClass.subject);

      const res = await fetch('/api/exams/parse-pdf', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || 'PDF 파싱에 실패했습니다.');
        return;
      }
      setPdfFile(null);
      setNewExamTitle('');
      setEditingQuestions(null);
      onSelectExam(data.exam.id);
      await onRefresh();
      onToast('문항 메타데이터 추출 완료 · 원본 PDF는 서버에서 즉시 파기되었습니다.');
    } finally {
      setParsingPdf(false);
    }
  }

  function startEditQuestions() {
    setEditingQuestions(
      activeExam
        ? activeExam.questions.map((q) => ({ ...q }))
        : [
            {
              questionNumber: 1,
              unitName: '핵심 단원',
              difficulty: '중',
              correctAnswer: '',
              points: 20,
              solutionTrapSummary: '',
            },
          ]
    );
  }

  async function handleSaveManualQuestions() {
    if (!activeClass) return;
    const list = editingQuestions ?? [];
    setSavingQuestions(true);
    try {
      const res = await fetch('/api/exams', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: activeExam?.id,
          classId: activeClass.id,
          title: activeExam?.title || newExamTitle.trim() || `${activeClass.name} 수동 등록 시험`,
          examDate: activeExam?.examDate || newExamDate,
          nextHomework: activeExam?.nextHomework || newExamHomework,
          pdfDiscardedAt: activeExam?.pdfDiscardedAt ?? null,
          questions: list,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || '문항 저장 실패');
        return;
      }
      setEditingQuestions(null);
      onSelectExam(data.exam.id);
      await onRefresh();
      onToast('문항 메타데이터가 DB에 저장되었습니다.');
    } finally {
      setSavingQuestions(false);
    }
  }

  // ---- Step 2: 학생 시험지 묶음 촬영/업로드 (긴 변 1,600px 이상 압축 + 1~3장 순차 큐) ----
  async function handleBatchSheetUpload(files: FileList | null) {
    if (!files || files.length === 0 || !activeExam) return;
    const targetStudentId = uploadStudentId || students[0]?.id;
    if (!targetStudentId) {
      onToast('먼저 학생 DB 탭에서 학생을 등록해 주세요.');
      return;
    }

    const picked = Array.from(files).slice(0, 3); // 1~3장 순차 큐 처리
    setUploadingQueue(true);
    try {
      const existingSub = examSubmissions.find((s) => s.studentId === targetStudentId);
      const basePageNum = existingSub ? existingSub.pages.length : 0;

      for (let i = 0; i < picked.length; i += 1) {
        const file = picked[i];
        setQueueStatus(`순차 처리 중 (${i + 1}/${picked.length}): ${file.name} 압축(≥1,600px) 및 업로드...`);
        const compressed = await compressExamSheetImage(file, { maskTopNameRegion: maskTopName });
        const pageNumber = basePageNum + i + 1;
        const isBackPageWarning = simulateBackWarning && pageNumber >= 2;

        const res = await fetch('/api/submissions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'upload-page',
            examId: activeExam.id,
            studentId: targetStudentId,
            pageNumber,
            dataUrl: compressed.dataUrl,
            widthPx: compressed.widthPx,
            heightPx: compressed.heightPx,
            sizeBytes: compressed.sizeBytes,
            frontNameVerified: frontNameChecked,
            nameCropMasked: maskTopName,
            handwritingWarning: isBackPageWarning || !frontNameChecked,
            handwritingWarningReason: isBackPageWarning
              ? `뒷장(${pageNumber}p) 필체·문항 순서가 앞장과 상이함 — 확인 필요`
              : !frontNameChecked
                ? '앞장 이름 영역 미확인'
                : '',
          }),
        });
        if (!res.ok) throw new Error('업로드 실패');
        setQueueStatus(
          `완료 (${i + 1}/${picked.length}): ${compressed.widthPx}×${compressed.heightPx}px (${formatBytes(compressed.sizeBytes)})`
        );
      }

      await onRefresh();
      onToast(`${picked.length}장 시험지 순차 큐 업로드 완료 (보관기한 1년 설정)`);
    } catch {
      onToast('시험지 이미지 업로드 중 오류가 발생했습니다.');
    } finally {
      setUploadingQueue(false);
    }
  }

  async function handleToggleWarningResolved(sub: ExamSubmission) {
    await fetch('/api/submissions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        action: 'update-meta',
        examId: sub.examId,
        studentId: sub.studentId,
        frontNameVerified: true,
        warningResolved: !sub.warningResolved,
      }),
    });
    await onRefresh();
    onToast(sub.warningResolved ? '경고 상태를 다시 열었습니다.' : '이름/필체 경고 확인 완료 처리되었습니다.');
  }

  // ---- Step 3: 풀이 원인 분석 + 학부모 문자 생성 ----
  async function handleRunAnalysisAndSms(studentId: string) {
    if (!activeExam) return;
    setRunningStudentId(studentId);
    try {
      const res = await fetch('/api/analysis/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ examId: activeExam.id, studentId }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || '분석 및 문자 생성 실패');
        return;
      }
      setDraftEdits((prev) => ({ ...prev, [studentId]: data.message.draftText }));
      await onRefresh();
      onToast('풀이 원인 분석 및 강사 말투 문자 초안 생성 완료 (실명 익명 치환 · 메모2 미포함)');
    } finally {
      setRunningStudentId(null);
    }
  }

  async function handleSaveDraft(sub: ExamSubmission, studentId: string, text: string) {
    if (!activeExam) return;
    setSavingMsgId(studentId);
    try {
      await fetch('/api/messages', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          submissionId: sub.id,
          studentId,
          examId: activeExam.id,
          draftText: text,
        }),
      });
      await onRefresh();
      onToast('문자 초안이 DB에 저장되었습니다.');
    } finally {
      setSavingMsgId(null);
    }
  }

  async function handleConfirmSent(sub: ExamSubmission, studentId: string, nextSent: boolean) {
    if (!activeExam) return;
    await fetch('/api/messages', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        submissionId: sub.id,
        studentId,
        examId: activeExam.id,
        sentConfirmed: nextSent,
      }),
    });
    await onRefresh();
    onToast(nextSent ? '발송 확인 완료로 기록되었습니다.' : '미발송 상태로 되돌렸습니다.');
  }

  async function handleCopyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      onToast('학부모 문자 내용이 복사되었습니다.');
    } catch {
      onToast('복사 권한이 없어 직접 선택해 복사해 주세요.');
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* 시험 선택 바 */}
      <div className="card card-pad" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-secondary)' }}>현재 시험</span>
          {exams.length > 0 ? (
            <select
              className="select-control"
              value={activeExam?.id || ''}
              onChange={(e) => {
                setEditingQuestions(null);
                onSelectExam(e.target.value);
              }}
            >
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  [{ex.weekLabel}] {ex.title}
                </option>
              ))}
            </select>
          ) : (
            <span className="badge">등록된 시험 없음 — Step 1에서 올리세요</span>
          )}
          {activeExam?.pdfDiscardedAt && (
            <span className="badge badge-success">원본 PDF 즉시 파기 완료 · 메타데이터만 보관</span>
          )}
        </div>
        {(filterOnlyUnsent || filterOnlyWarnings) && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="badge badge-warn">
              필터 적용 중: {filterOnlyUnsent ? '문자 미발송' : '이름/필체 경고'}
            </span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClearFilters}>
              필터 해제
            </button>
          </div>
        )}
      </div>

      {/* 3단계 스테퍼 */}
      <div className="stepper">
        <button
          id="step-btn-1"
          type="button"
          className={`step-item ${initialStep === 1 ? 'active' : ''}`}
          onClick={() => onStepChange(1)}
        >
          <span className="step-num">1</span>
          <div>
            <div style={{ fontWeight: 700, fontSize: 13.5 }}>시험지·답지 파싱</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>PDF 1회 파싱 · 즉시 파기 · 수동 편집</div>
          </div>
        </button>

        <button
          id="step-btn-2"
          type="button"
          className={`step-item ${initialStep === 2 ? 'active' : ''}`}
          onClick={() => onStepChange(2)}
        >
          <span className="step-num">2</span>
          <div>
            <div style={{ fontWeight: 700, fontSize: 13.5 }}>학생 시험지 업로드</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>이름 마스킹 · 필체 경고 · 1~3장 큐</div>
          </div>
        </button>

        <button
          id="step-btn-3"
          type="button"
          className={`step-item ${initialStep === 3 ? 'active' : ''}`}
          onClick={() => onStepChange(3)}
        >
          <span className="step-num">3</span>
          <div>
            <div style={{ fontWeight: 700, fontSize: 13.5 }}>풀이 분석 · 학부모 문자</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>익명 치환 · 복사/문자앱 · 보냄 확인</div>
          </div>
        </button>
      </div>

      {/* ==================== STEP 1 ==================== */}
      {initialStep === 1 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <form onSubmit={handlePdfUpload} className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
              <div>
                <h2 className="card-title">Step 1. 시험지·답지 PDF 1회 파싱</h2>
                <p className="card-subtitle">
                  서버에서 문항번호·단원명·난이도·정답·AI 재작성 핵심 풀이/함정 요약만 추출한 뒤 원본 PDF는 즉시 파기합니다.
                </p>
              </div>
              <span className="badge badge-navy">원본 PDF 미보관</span>
            </div>

            <div className="grid-3">
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>시험명</span>
                <input
                  className="input-control"
                  placeholder="예: 미적분 12월 4주차 주간 테스트"
                  value={newExamTitle}
                  onChange={(e) => setNewExamTitle(e.target.value)}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>시험 날짜 (주차 자동 분류)</span>
                <input
                  className="input-control tabular"
                  type="date"
                  value={newExamDate}
                  onChange={(e) => setNewExamDate(e.target.value)}
                />
              </label>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>다음 수업·숙제</span>
                <input
                  className="input-control"
                  placeholder="예: 워크북 p.64~71"
                  value={newExamHomework}
                  onChange={(e) => setNewExamHomework(e.target.value)}
                />
              </label>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <input
                type="file"
                accept="application/pdf"
                onChange={(e) => setPdfFile(e.target.files?.[0] || null)}
                style={{ fontSize: 13 }}
              />
              <button type="submit" className="btn btn-primary" disabled={parsingPdf || !pdfFile}>
                <FileUp size={14} /> {parsingPdf ? '파싱 및 원본 파기 중...' : 'PDF 1회 파싱 후 저장'}
              </button>
            </div>
          </form>

          {/* 수동 문항/정답 입력·수정 폴백 테이블 */}
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">문항 메타데이터 ({questionsToShow.length}문항) — 수동 입력·수정 폴백</h3>
                <p className="card-subtitle">PDF 없이 직접 문항을 입력하거나, 파싱 결과를 즉시 수정해 DB에 저장할 수 있습니다.</p>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {editingQuestions === null ? (
                  <button id="edit-questions-btn" type="button" className="btn btn-secondary btn-sm" onClick={startEditQuestions}>
                    문항 수동 편집 / 추가
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() =>
                        setEditingQuestions([
                          ...editingQuestions,
                          {
                            questionNumber: editingQuestions.length + 1,
                            unitName: '',
                            difficulty: '중',
                            correctAnswer: '',
                            points: 10,
                            solutionTrapSummary: '',
                          },
                        ])
                      }
                    >
                      <Plus size={13} /> 문항 행 추가
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setEditingQuestions(null)}
                    >
                      취소
                    </button>
                    <button
                      id="save-questions-btn"
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={handleSaveManualQuestions}
                      disabled={savingQuestions}
                    >
                      <Save size={13} /> {savingQuestions ? '저장 중...' : 'DB 저장'}
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: 64 }}>번호</th>
                    <th style={{ width: 160 }}>단원명</th>
                    <th style={{ width: 80 }}>난이도</th>
                    <th style={{ width: 110 }}>정답</th>
                    <th style={{ width: 70 }}>배점</th>
                    <th>AI 재작성 핵심 풀이 / 함정 요약</th>
                    {editingQuestions !== null && <th style={{ width: 50 }} />}
                  </tr>
                </thead>
                <tbody>
                  {questionsToShow.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 24 }}>
                        문항이 없습니다. PDF를 올리거나 &apos;문항 수동 편집 / 추가&apos;를 눌러 입력해 주세요.
                      </td>
                    </tr>
                  ) : (
                    questionsToShow.map((q, idx) => (
                      <tr key={idx}>
                        <td className="tabular" style={{ fontWeight: 700 }}>{q.questionNumber}번</td>
                        <td>
                          {editingQuestions ? (
                            <input
                              className="input-control"
                              style={{ width: '100%', padding: '5px 8px' }}
                              value={q.unitName}
                              onChange={(e) => {
                                const next = [...editingQuestions];
                                next[idx] = { ...next[idx], unitName: e.target.value };
                                setEditingQuestions(next);
                              }}
                            />
                          ) : (
                            q.unitName
                          )}
                        </td>
                        <td>
                          {editingQuestions ? (
                            <select
                              className="select-control"
                              style={{ padding: '5px 6px' }}
                              value={q.difficulty}
                              onChange={(e) => {
                                const next = [...editingQuestions];
                                next[idx] = { ...next[idx], difficulty: e.target.value as QuestionDifficulty };
                                setEditingQuestions(next);
                              }}
                            >
                              <option value="하">하</option>
                              <option value="중">중</option>
                              <option value="상">상</option>
                              <option value="최상">최상</option>
                            </select>
                          ) : (
                            <span className={`badge ${q.difficulty === '최상' || q.difficulty === '상' ? 'badge-navy' : ''}`}>
                              {q.difficulty}
                            </span>
                          )}
                        </td>
                        <td className="tabular" style={{ fontWeight: 600 }}>
                          {editingQuestions ? (
                            <input
                              className="input-control"
                              style={{ width: '100%', padding: '5px 8px' }}
                              value={q.correctAnswer}
                              onChange={(e) => {
                                const next = [...editingQuestions];
                                next[idx] = { ...next[idx], correctAnswer: e.target.value };
                                setEditingQuestions(next);
                              }}
                            />
                          ) : (
                            q.correctAnswer
                          )}
                        </td>
                        <td className="tabular">
                          {editingQuestions ? (
                            <input
                              className="input-control tabular"
                              type="number"
                              step="0.5"
                              style={{ width: 64, padding: '5px 6px' }}
                              value={q.points}
                              onChange={(e) => {
                                const next = [...editingQuestions];
                                next[idx] = { ...next[idx], points: Number(e.target.value) };
                                setEditingQuestions(next);
                              }}
                            />
                          ) : (
                            `${q.points}`
                          )}
                        </td>
                        <td>
                          {editingQuestions ? (
                            <input
                              className="input-control"
                              style={{ width: '100%', padding: '5px 8px' }}
                              value={q.solutionTrapSummary}
                              onChange={(e) => {
                                const next = [...editingQuestions];
                                next[idx] = { ...next[idx], solutionTrapSummary: e.target.value };
                                setEditingQuestions(next);
                              }}
                            />
                          ) : (
                            <span style={{ color: 'var(--text-secondary)' }}>{q.solutionTrapSummary}</span>
                          )}
                        </td>
                        {editingQuestions !== null && (
                          <td>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              onClick={() =>
                                setEditingQuestions(
                                  editingQuestions
                                    .filter((_, i) => i !== idx)
                                    .map((item, n) => ({ ...item, questionNumber: n + 1 }))
                                )
                              }
                            >
                              <Trash2 size={14} />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== STEP 2 ==================== */}
      {initialStep === 2 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <h2 className="card-title">Step 2. 학생 시험지 묶음 촬영 · 업로드</h2>
              <p className="card-subtitle">
                브라우저에서 긴 변 1,600px 이상 가독성 기준으로 압축 후 1~3장 순차 큐 처리합니다. Private Storage에 1년간 보관됩니다.
              </p>
            </div>

            <div className="grid-2">
              <label style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-secondary)' }}>1) 학생 먼저 선택</span>
                <select
                  className="select-control"
                  value={uploadStudentId || students[0]?.id || ''}
                  onChange={(e) => setUploadStudentId(e.target.value)}
                >
                  {students.length === 0 ? (
                    <option value="">학생 없음 (학생 DB 탭에서 등록)</option>
                  ) : (
                    students.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name} ({st.parentPhone || '연락처 미등록'})
                      </option>
                    ))
                  )}
                </select>
              </label>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, justifyContent: 'center' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                  <input type="checkbox" checked={maskTopName} onChange={(e) => setMaskTopName(e.target.checked)} />
                  <span>상단 이름 영역 자동 마스킹 / 크롭 적용</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                  <input type="checkbox" checked={frontNameChecked} onChange={(e) => setFrontNameChecked(e.target.checked)} />
                  <span>앞장 이름 확인 완료</span>
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, color: 'var(--text-muted)' }}>
                  <input
                    type="checkbox"
                    checked={simulateBackWarning}
                    onChange={(e) => setSimulateBackWarning(e.target.checked)}
                  />
                  <span>뒷장(2p~) 1:1 필체·문항순서 상이 시 경고 배지 표시</span>
                </label>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <label className="btn btn-primary" style={{ cursor: uploadingQueue ? 'not-allowed' : 'pointer' }}>
                <Camera size={15} />
                {uploadingQueue ? '순차 큐 처리 중...' : '시험지 촬영 / 이미지 선택 (최대 3장)'}
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  multiple
                  disabled={uploadingQueue || !activeExam}
                  style={{ display: 'none' }}
                  onChange={(e) => handleBatchSheetUpload(e.target.files)}
                />
              </label>
              {queueStatus && <span style={{ fontSize: 12.5, color: 'var(--navy)', fontWeight: 600 }}>{queueStatus}</span>}
            </div>
          </div>

          {/* 학생별 제출·경고 현황 리스트 */}
          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">학생별 답안지 확인 및 이름·필체 경고</h3>
                <p className="card-subtitle">앞장 이름 확인 및 뒷장 1:1 필체·문항순서 비교 경고를 검토하세요.</p>
              </div>
            </div>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>학생</th>
                    <th>보관 페이지</th>
                    <th>앞장 이름</th>
                    <th>뒷장 1:1 필체·문항순서 비교</th>
                    <th style={{ width: 130 }}>조치</th>
                  </tr>
                </thead>
                <tbody>
                  {students
                    .filter((st) => {
                      if (!filterOnlyWarnings) return true;
                      const sub = examSubmissions.find((s) => s.studentId === st.id);
                      return Boolean(sub && (!sub.frontNameVerified || sub.handwritingWarning) && !sub.warningResolved);
                    })
                    .map((st) => {
                      const sub = examSubmissions.find((s) => s.studentId === st.id);
                      const hasWarning = Boolean(sub && (!sub.frontNameVerified || sub.handwritingWarning) && !sub.warningResolved);
                      return (
                        <tr key={st.id}>
                          <td style={{ fontWeight: 700 }}>{st.name}</td>
                          <td className="tabular">{sub ? `${sub.pages.length}장` : '0장'}</td>
                          <td>
                            {sub?.frontNameVerified ? (
                              <span className="badge badge-success">확인됨</span>
                            ) : (
                              <span className="badge badge-warn">미확인</span>
                            )}
                            {sub?.nameCropMasked && (
                              <span className="badge" style={{ marginLeft: 4 }}>마스킹</span>
                            )}
                          </td>
                          <td>
                            {hasWarning ? (
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--warn)', fontWeight: 600, fontSize: 12.5 }}>
                                <AlertTriangle size={14} />
                                <span>{sub?.handwritingWarningReason || '앞장 이름 또는 뒷장 필체 확인 필요'}</span>
                              </div>
                            ) : sub?.warningResolved ? (
                              <span className="badge badge-success">강사 확인 완료</span>
                            ) : (
                              <span style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>이상 없음</span>
                            )}
                          </td>
                          <td>
                            {sub && (hasWarning || sub.warningResolved) && (
                              <button
                                type="button"
                                className={`btn btn-sm ${hasWarning ? 'btn-primary' : 'btn-secondary'}`}
                                onClick={() => handleToggleWarningResolved(sub)}
                              >
                                {hasWarning ? '확인 완료' : '경고 재열기'}
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== STEP 3 ==================== */}
      {initialStep === 3 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="card card-pad" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 }}>
            <div>
              <h2 className="card-title">Step 3. 풀이 원인 분석 & 학부모 문자 발송</h2>
              <p className="card-subtitle">
                반 평균 <strong className="tabular">{classAverage}점</strong> (순수 코드 계산 0원) · 외부 AI 전송 시 실명/연락처 익명 치환 · 메모2(비공개) 절대 미포함 · 워터마크 0
              </p>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <span className="badge badge-navy">원인 분석: Pro급</span>
              <span className="badge">문자 생성: Flash-Lite급</span>
            </div>
          </div>

          {students.length === 0 ? (
            <div className="card card-pad" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 28 }}>
              등록된 학생이 없습니다. 학생 DB 탭에서 명단을 먼저 등록해 주세요.
            </div>
          ) : (
            students
              .filter((st) => {
                if (filterOnlyUnsent) {
                  const msg = examMessages.find((m) => m.studentId === st.id);
                  return !msg?.sentConfirmed;
                }
                if (filterOnlyWarnings) {
                  const sub = examSubmissions.find((s) => s.studentId === st.id);
                  return Boolean(sub && (!sub.frontNameVerified || sub.handwritingWarning) && !sub.warningResolved);
                }
                return true;
              })
              .map((st) => {
                const sub = examSubmissions.find((s) => s.studentId === st.id);
                const msg = examMessages.find((m) => m.studentId === st.id);
                const draftText = draftEdits[st.id] ?? msg?.draftText ?? '';
                const hasHold = sub?.analyses.some((a) => a.status === 'HOLD_ILLEGIBLE' || a.errorType === '판독 보류');
                const hasWarning = Boolean(sub && (!sub.frontNameVerified || sub.handwritingWarning) && !sub.warningResolved);

                return (
                  <div key={st.id} className="card">
                    <div className="card-header">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span style={{ fontSize: 15, fontWeight: 700 }}>{st.name}</span>
                        <span className="tabular" style={{ fontSize: 13, fontWeight: 700, color: 'var(--navy)' }}>
                          {sub?.score !== null && sub?.score !== undefined ? `${sub.score}점` : '미채점'}
                        </span>
                        <span className="tabular" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          {st.parentPhone || '연락처 미등록'}
                        </span>
                        {msg?.sentConfirmed ? (
                          <span className="badge badge-success">
                            <CheckCircle2 size={12} /> 보냄 확인됨
                          </span>
                        ) : (
                          <span className="badge">미발송</span>
                        )}
                        {hasHold && (
                          <span className="badge badge-danger">
                            <ShieldAlert size={12} /> 판독 보류 문항 있음 (추측 금지)
                          </span>
                        )}
                        {hasWarning && (
                          <span className="badge badge-warn">
                            <AlertTriangle size={12} /> 이름/필체 경고
                          </span>
                        )}
                      </div>

                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleRunAnalysisAndSms(st.id)}
                        disabled={runningStudentId === st.id || !activeExam}
                      >
                        {runningStudentId === st.id ? (
                          <>
                            <RefreshCw size={13} /> 분석·생성 중...
                          </>
                        ) : (
                          <>
                            <Sparkles size={13} /> AI 분석 · 문자 생성
                          </>
                        )}
                      </button>
                    </div>

                    <div className="card-pad" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                      {/* 오답 원인 태그 목록 */}
                      {sub && sub.analyses.length > 0 && (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
                            틀린 문항 및 풀이 원인
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                            {sub.analyses.map((a) => (
                              <div
                                key={a.questionNumber}
                                style={{
                                  display: 'flex',
                                  alignItems: 'flex-start',
                                  gap: 8,
                                  padding: '7px 10px',
                                  borderRadius: 4,
                                  background: a.status === 'HOLD_ILLEGIBLE' ? 'var(--danger-bg)' : 'var(--bg-subtle)',
                                  border: `1px solid ${a.status === 'HOLD_ILLEGIBLE' ? 'var(--danger-border)' : 'var(--border-subtle)'}`,
                                  fontSize: 12.5,
                                }}
                              >
                                <span className="tabular" style={{ fontWeight: 700, minWidth: 34 }}>{a.questionNumber}번</span>
                                <span
                                  className={`badge ${
                                    a.errorType === '판독 보류'
                                      ? 'badge-danger'
                                      : a.errorType === '개념 부족'
                                        ? 'badge-navy'
                                        : a.errorType === '백지'
                                          ? 'badge-warn'
                                          : ''
                                  }`}
                                >
                                  {a.errorType}
                                </span>
                                <span style={{ color: 'var(--text-secondary)', flex: 1 }}>{a.causeSummary}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* 학부모 문자 초안 편집기 */}
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-secondary)' }}>
                            학부모 문자 초안 (브랜드·워터마크 0 · 직접 수정 가능)
                          </span>
                          {sub && draftEdits[st.id] !== undefined && draftEdits[st.id] !== (msg?.draftText ?? '') && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => handleSaveDraft(sub, st.id, draftText)}
                              disabled={savingMsgId === st.id}
                            >
                              <Save size={12} /> {savingMsgId === st.id ? '저장 중...' : '초안 저장'}
                            </button>
                          )}
                        </div>
                        <textarea
                          className="textarea-control"
                          rows={4}
                          value={draftText}
                          onChange={(e) => setDraftEdits((prev) => ({ ...prev, [st.id]: e.target.value }))}
                          placeholder="'AI 분석 · 문자 생성' 버튼을 누르면 강사님 말투로 학부모 문자 초안이 생성됩니다."
                        />
                      </div>

                      {/* 액션 버튼 3종: [복사] / [문자앱 열기] / [보냄 확인] 1탭 (자동 발송완료 금지) */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleCopyText(draftText)}
                            disabled={!draftText.trim()}
                          >
                            <Copy size={13} /> 복사
                          </button>

                          <a
                            href={draftText.trim() ? buildSmsHref(st.parentPhone, draftText) : undefined}
                            className="btn btn-secondary btn-sm"
                            style={{
                              textDecoration: 'none',
                              pointerEvents: draftText.trim() ? 'auto' : 'none',
                              opacity: draftText.trim() ? 1 : 0.5,
                            }}
                            onClick={() => {
                              // 중요: 문자앱을 열어도 자동 발송완료 처리 금지! 돌아와서 [보냄 확인] 1탭으로 확정
                              onToast('문자앱을 엽니다. 발송 후 돌아와서 [보냄 확인]을 눌러주세요.');
                            }}
                          >
                            <Send size={13} /> 문자앱 열기
                          </a>
                        </div>

                        {sub && (
                          <button
                            type="button"
                            className={`btn btn-sm ${msg?.sentConfirmed ? 'btn-success' : 'btn-primary'}`}
                            onClick={() => handleConfirmSent(sub, st.id, !msg?.sentConfirmed)}
                          >
                            <Check size={14} /> {msg?.sentConfirmed ? '보냄 확인 완료' : '보냄 확인'}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
          )}
        </div>
      )}
    </div>
  );
}
