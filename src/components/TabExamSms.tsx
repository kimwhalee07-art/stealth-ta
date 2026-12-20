'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  FileText,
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
  ErrorHabitType,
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
  step: ExamSmsStep;
  selectedWeekKey: string;
  selectedWeekLabel: string;
  defaultExamDate: string;
  filterOnlyUnsent: boolean;
  filterOnlyWarnings: boolean;
  onSelectExam: (examId: string) => void;
  onStepChange: (step: ExamSmsStep) => void;
  onSelectWeek: (weekKey: string) => void;
  onClearFilters: () => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

const STEP_ITEMS: Array<{ step: ExamSmsStep; label: string }> = [
  { step: 1, label: '1. 시험 등록' },
  { step: 2, label: '2. 시험지 올리기' },
  { step: 3, label: '3. 분석 · 문자' },
];

function AutoGrowTextarea(props: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(120, el.scrollHeight + 2)}px`;
  }, [props.value]);
  return (
    <textarea
      ref={ref}
      className="textarea"
      rows={4}
      style={{ minHeight: 120, resize: 'none', overflow: 'hidden' }}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
      placeholder={props.placeholder}
    />
  );
}

function habitPillClass(errorType: ErrorHabitType): string {
  switch (errorType) {
    case '개념 부족':
      return 'pill pill-blue';
    case '계산 실수':
      return 'pill pill-amber';
    case '백지':
      return 'pill';
    case '판독 보류':
      return 'pill pill-red';
    default:
      return 'pill pill-green';
  }
}

export function TabExamSms(props: TabExamSmsProps) {
  const {
    activeClass,
    students,
    exams,
    submissions,
    messages,
    settings,
    selectedExamId,
    step,
    selectedWeekKey,
    selectedWeekLabel,
    defaultExamDate,
    filterOnlyUnsent,
    filterOnlyWarnings,
    onSelectExam,
    onStepChange,
    onSelectWeek,
    onClearFilters,
    onRefresh,
    onToast,
  } = props;

  const activeExam = exams.find((e) => e.id === selectedExamId) || exams[0] || null;
  const displayStep: ExamSmsStep = activeExam ? step : 1;

  // Step 1
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [newExamTitle, setNewExamTitle] = useState('');
  const [newExamDate, setNewExamDate] = useState(defaultExamDate);
  const [parsingPdf, setParsingPdf] = useState(false);
  const [editingQuestions, setEditingQuestions] = useState<ExamQuestion[] | null>(null);
  const [savingQuestions, setSavingQuestions] = useState(false);

  // Step 2
  const [uploadStudentId, setUploadStudentId] = useState<string>(students[0]?.id || '');
  const [maskTopName, setMaskTopName] = useState(true);
  const [frontNameChecked, setFrontNameChecked] = useState(true);
  const [uploadStatus, setUploadStatus] = useState('');
  const [uploading, setUploading] = useState(false);

  // Step 3
  const [runningStudentId, setRunningStudentId] = useState<string | null>(null);
  const [draftEdits, setDraftEdits] = useState<Record<string, string>>({});
  const [savingMsgId, setSavingMsgId] = useState<string | null>(null);
  const [lesson, setLesson] = useState({ progress: '', homework: '', notes: '' });
  const [lessonStatus, setLessonStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const lessonRef = useRef(lesson);
  const lessonTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lessonSavingRef = useRef(false);
  const lessonPendingRef = useRef(false);
  const lessonExamIdRef = useRef<string>('');

  useEffect(() => {
    setNewExamDate(defaultExamDate);
  }, [defaultExamDate]);

  // 시험이 바뀌면 입력 상태 초기화
  useEffect(() => {
    const next = {
      progress: activeExam?.lessonProgress || '',
      homework: activeExam?.lessonHomework || '',
      notes: activeExam?.lessonNotes || '',
    };
    lessonRef.current = next;
    lessonExamIdRef.current = activeExam?.id || '';
    lessonPendingRef.current = false;
    setLesson(next);
    setLessonStatus('idle');
    setDraftEdits({});
    setEditingQuestions(null);
    setUploadStatus('');
    if (lessonTimer.current) clearTimeout(lessonTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeExam?.id]);

  useEffect(() => {
    if (activeExam && !students.some((s) => s.id === uploadStudentId)) {
      setUploadStudentId(students[0]?.id || '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [students, activeExam?.id]);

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

  const unsentCount = useMemo(
    () =>
      examSubmissions.filter((sub) => !examMessages.find((m) => m.submissionId === sub.id)?.sentConfirmed)
        .length,
    [examSubmissions, examMessages]
  );

  // 저장 요청은 한 번에 하나씩 순서대로 보내 이전 값이 나중에 덮어쓰지 않도록 함
  const persistLesson = useCallback(async () => {
    const examId = lessonExamIdRef.current;
    if (!examId) return;
    if (lessonSavingRef.current) {
      lessonPendingRef.current = true;
      return;
    }
    lessonSavingRef.current = true;
    try {
      const values = { ...lessonRef.current };
      setLessonStatus('saving');
      const res = await fetch('/api/exams', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: examId,
          lessonProgress: values.progress,
          lessonHomework: values.homework,
          lessonNotes: values.notes,
        }),
      });
      if (res.ok && lessonExamIdRef.current === examId) {
        const latest = lessonRef.current;
        if (
          latest.progress === values.progress &&
          latest.homework === values.homework &&
          latest.notes === values.notes
        ) {
          setLessonStatus('saved');
        }
      }
    } catch {
      // 다음 입력이나 blur 시 다시 시도
    } finally {
      lessonSavingRef.current = false;
      if (lessonPendingRef.current) {
        lessonPendingRef.current = false;
        void persistLesson();
      }
    }
  }, []);

  function updateLesson(patch: Partial<{ progress: string; homework: string; notes: string }>) {
    const next = { ...lessonRef.current, ...patch };
    lessonRef.current = next;
    setLesson(next);
    setLessonStatus('idle');
    if (lessonTimer.current) clearTimeout(lessonTimer.current);
    lessonTimer.current = setTimeout(() => {
      void persistLesson();
    }, 600);
  }

  if (!activeClass) {
    return (
      <div className="card empty">
        <span className="empty-icon">
          <FileText size={20} />
        </span>
        <div className="empty-title">반을 먼저 만들어 주세요</div>
        <p className="empty-desc">홈에서 반을 만들면 시험 등록과 학부모 문자를 시작할 수 있습니다.</p>
      </div>
    );
  }

  // ---------- Step 1 handlers ----------
  async function handlePdfUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!pdfFile || !activeClass) {
      onToast('시험지나 답지 PDF를 선택해 주세요.');
      return;
    }
    setParsingPdf(true);
    try {
      const form = new FormData();
      form.append('file', pdfFile);
      form.append('classId', activeClass.id);
      form.append('title', newExamTitle.trim() || pdfFile.name.replace(/\.pdf$/i, ''));
      form.append('examDate', newExamDate);
      form.append('subject', activeClass.subject);

      const res = await fetch('/api/exams/parse-pdf', { method: 'POST', body: form });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || '시험을 등록하지 못했습니다. 다시 시도해 주세요.');
        return;
      }
      setPdfFile(null);
      setNewExamTitle('');
      setEditingQuestions(null);
      onSelectExam(data.exam.id);
      if (data.exam.weekKey && data.exam.weekKey !== selectedWeekKey) {
        onSelectWeek(data.exam.weekKey);
      }
      await onRefresh();
      onToast('시험을 등록했습니다. 이제 학생 시험지를 올려 주세요.');
      onStepChange(2);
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
              unitName: '',
              difficulty: '중',
              correctAnswer: '',
              points: 100,
              solutionTrapSummary: '',
            },
          ]
    );
  }

  async function handleSaveQuestions() {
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
          title: activeExam?.title || newExamTitle.trim() || `${selectedWeekLabel} 시험`,
          examDate: activeExam?.examDate || newExamDate,
          nextHomework: activeExam?.nextHomework || '',
          pdfDiscardedAt: activeExam?.pdfDiscardedAt ?? null,
          questions: list,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || '문항을 저장하지 못했습니다.');
        return;
      }
      setEditingQuestions(null);
      onSelectExam(data.exam.id);
      await onRefresh();
      onToast('문항을 저장했습니다.');
    } finally {
      setSavingQuestions(false);
    }
  }

  // ---------- Step 2 handler ----------
  async function handleSheetUpload(files: FileList | null) {
    if (!files || files.length === 0 || !activeExam) return;
    const targetStudentId = uploadStudentId || students[0]?.id;
    if (!targetStudentId) {
      onToast('먼저 학생 DB에서 학생을 등록해 주세요.');
      return;
    }

    const picked = Array.from(files).slice(0, 3);
    setUploading(true);
    try {
      const existingSub = examSubmissions.find((s) => s.studentId === targetStudentId);
      const basePageNum = existingSub ? existingSub.pages.length : 0;

      for (let i = 0; i < picked.length; i += 1) {
        const file = picked[i];
        setUploadStatus(`올리는 중 ${i + 1}/${picked.length}…`);
        const compressed = await compressExamSheetImage(file, { maskTopNameRegion: maskTopName });
        const pageNumber = basePageNum + i + 1;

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
            handwritingWarning: !frontNameChecked,
            handwritingWarningReason: !frontNameChecked ? '앞장 이름 확인이 필요합니다.' : '',
          }),
        });
        if (!res.ok) throw new Error('upload failed');
        setUploadStatus(
          `완료 ${i + 1}/${picked.length} · ${compressed.widthPx}×${compressed.heightPx} (${formatBytes(compressed.sizeBytes)})`
        );
      }

      await onRefresh();
      onToast(`${picked.length}장을 올렸습니다.`);
    } catch {
      onToast('시험지 사진을 올리지 못했습니다. 다시 시도해 주세요.');
    } finally {
      setUploading(false);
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
    onToast(sub.warningResolved ? '다시 확인이 필요한 상태로 바꿨습니다.' : '확인 완료로 표시했습니다.');
  }

  // ---------- Step 3 handlers ----------
  async function handleRunAnalysisAndSms(studentId: string) {
    if (!activeExam) return;
    setRunningStudentId(studentId);
    try {
      const res = await fetch('/api/analysis/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          examId: activeExam.id,
          studentId,
          lessonProgress: lessonRef.current.progress,
          lessonHomework: lessonRef.current.homework,
          lessonNotes: lessonRef.current.notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || '분석과 문자 생성에 실패했습니다.');
        return;
      }
      setDraftEdits((prev) => ({ ...prev, [studentId]: data.message.draftText }));
      await onRefresh();
      onToast('분석과 학부모 문자 초안을 만들었습니다.');
    } finally {
      setRunningStudentId(null);
    }
  }

  async function handleSaveDraft(sub: ExamSubmission, studentId: string, text: string) {
    if (!activeExam) return;
    setSavingMsgId(studentId);
    try {
      const res = await fetch('/api/messages', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          submissionId: sub.id,
          studentId,
          examId: activeExam.id,
          draftText: text,
        }),
      });
      if (res.ok) {
        await onRefresh();
        onToast('문자 초안을 저장했습니다.');
      }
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
    onToast(nextSent ? '발송 확인으로 표시했습니다.' : '미발송으로 되돌렸습니다.');
  }

  async function handleCopyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      onToast('문자를 복사했습니다.');
    } catch {
      onToast('복사 권한이 없어 직접 선택해 복사해 주세요.');
    }
  }

  const visibleStudents = students.filter((st) => {
    if (filterOnlyUnsent) {
      const msg = examMessages.find((m) => m.studentId === st.id);
      return !msg?.sentConfirmed;
    }
    if (filterOnlyWarnings) {
      const sub = examSubmissions.find((s) => s.studentId === st.id);
      return Boolean(sub && (!sub.frontNameVerified || sub.handwritingWarning) && !sub.warningResolved);
    }
    return true;
  });

  return (
    <div className="stack-md">
      {/* 시험 선택 + 필터 */}
      {exams.length > 0 && (
        <div className="row-between">
          <div className="row" style={{ flex: 1, minWidth: 0 }}>
            <span
              style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-3)', flexShrink: 0 }}
            >
              시험
            </span>
            <select
              id="exam-selector-control"
              className="select"
              style={{ maxWidth: 460, minWidth: 0, flex: '1 1 200px' }}
              value={activeExam?.id || ''}
              onChange={(e) => {
                setEditingQuestions(null);
                onSelectExam(e.target.value);
              }}
            >
              {exams.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.title}
                </option>
              ))}
            </select>
          </div>
          {(filterOnlyUnsent || filterOnlyWarnings) && (
            <div className="row" style={{ gap: 6 }}>
              <span className="pill pill-amber">
                {filterOnlyUnsent ? '문자 미발송만' : '확인 필요만'}
              </span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={onClearFilters}>
                전체 보기
              </button>
            </div>
          )}
        </div>
      )}

      {/* 3단계 세그먼트 컨트롤 */}
      <div className="segmented" role="tablist" aria-label="시험 등록 단계">
        {STEP_ITEMS.map((item) => (
          <button
            key={item.step}
            id={`step-btn-${item.step}`}
            type="button"
            role="tab"
            aria-selected={displayStep === item.step}
            className={`segmented-btn ${displayStep === item.step ? 'active' : ''}`}
            disabled={!activeExam && item.step !== 1}
            onClick={() => {
              if (!activeExam && item.step !== 1) return;
              onStepChange(item.step);
            }}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* ==================== STEP 1: 시험 등록 ==================== */}
      {displayStep === 1 && (
        <div className="stack-md">
          <form onSubmit={handlePdfUpload} className="card card-pad stack-md">
            <div>
              <h2 className="card-title">시험 등록</h2>
              <p className="card-sub">
                {exams.length === 0
                  ? `${selectedWeekLabel}에 아직 시험이 없습니다. 시험지나 답지 PDF를 올려 첫 시험을 등록하세요.`
                  : `${selectedWeekLabel} · 시험지나 답지 PDF를 올리면 문항과 정답을 정리합니다.`}
              </p>
            </div>

            <div className="grid-2">
              <label className="field">
                <span className="field-label">시험명</span>
                <input
                  id="new-exam-title-input"
                  className="input"
                  placeholder="예: 미적분 12월 4주차 주간 테스트"
                  value={newExamTitle}
                  onChange={(e) => setNewExamTitle(e.target.value)}
                />
              </label>
              <label className="field">
                <span className="field-label">시험 날짜</span>
                <input
                  id="new-exam-date-input"
                  className="input tabular"
                  type="date"
                  value={newExamDate}
                  onChange={(e) => setNewExamDate(e.target.value)}
                />
              </label>
            </div>

            <div className="stack-sm">
              <span className="field-label">시험지 · 답지 PDF</span>
              <div className="row" style={{ gap: 10, flexWrap: 'nowrap' }}>
                <label
                  htmlFor="exam-pdf-file-input"
                  className="btn btn-secondary"
                  style={{ cursor: 'pointer' }}
                >
                  <FileUp size={15} /> PDF 선택
                </label>
                <span
                  className="field-hint"
                  style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                >
                  {pdfFile ? `${pdfFile.name} · ${formatBytes(pdfFile.size)}` : '선택된 파일 없음'}
                </span>
                <input
                  id="exam-pdf-file-input"
                  type="file"
                  accept="application/pdf"
                  onChange={(e) => setPdfFile(e.target.files?.[0] || null)}
                  style={{ display: 'none' }}
                />
              </div>
            </div>

            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button
                id="exam-pdf-submit-btn"
                type="submit"
                className="btn btn-primary"
                disabled={parsingPdf || !pdfFile}
              >
                <FileUp size={15} />
                {parsingPdf ? '등록 중…' : '시험 등록'}
              </button>
            </div>
          </form>

          <div className="card">
            <div className="card-head">
              <div>
                <h3 className="card-title">문항 {questionsToShow.length}개</h3>
                <p className="card-sub">PDF를 올리면 자동으로 채워지고, 직접 고치거나 추가할 수 있습니다.</p>
              </div>
              <div className="row" style={{ gap: 6 }}>
                {editingQuestions === null ? (
                  <button
                    id="edit-questions-btn"
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={startEditQuestions}
                  >
                    문항 편집
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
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
                      <Plus size={13} /> 문항 추가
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
                      onClick={handleSaveQuestions}
                      disabled={savingQuestions}
                    >
                      <Save size={13} /> {savingQuestions ? '저장 중…' : '저장'}
                    </button>
                  </>
                )}
              </div>
            </div>

            {questionsToShow.length === 0 && editingQuestions === null ? (
              <div className="empty" style={{ padding: '28px 16px 30px' }}>
                <span className="empty-icon">
                  <FileText size={20} />
                </span>
                <div className="empty-title">아직 문항이 없습니다</div>
                <p className="empty-desc" style={{ marginBottom: 0 }}>
                  위에서 PDF를 올리면 문항과 정답이 자동으로 정리됩니다.
                </p>
              </div>
            ) : (
            <div className="table-wrap">
              <table className="table table-wide">
                <thead>
                  <tr>
                    <th style={{ width: 56 }}>번호</th>
                    <th style={{ width: 150 }}>단원</th>
                    <th style={{ width: 72 }}>난이도</th>
                    <th style={{ width: 96 }}>정답</th>
                    <th style={{ width: 64 }}>배점</th>
                    <th>핵심 풀이</th>
                    {editingQuestions !== null && <th style={{ width: 44 }} />}
                  </tr>
                </thead>
                <tbody>
                  {questionsToShow.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        style={{ textAlign: 'center', color: 'var(--text-3)', padding: '28px 12px' }}
                      >
                        아직 문항이 없습니다. PDF를 올리거나 &lsquo;문항 편집&rsquo;으로 직접 추가해 보세요.
                      </td>
                    </tr>
                  ) : (
                    questionsToShow.map((q, idx) => (
                      <tr key={idx}>
                        <td className="tabular" style={{ fontWeight: 700 }}>
                          {q.questionNumber}번
                        </td>
                        <td>
                          {editingQuestions ? (
                            <input
                              className="input input-sm"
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
                              className="select input-sm"
                              value={q.difficulty}
                              onChange={(e) => {
                                const next = [...editingQuestions];
                                next[idx] = {
                                  ...next[idx],
                                  difficulty: e.target.value as QuestionDifficulty,
                                };
                                setEditingQuestions(next);
                              }}
                            >
                              <option value="하">하</option>
                              <option value="중">중</option>
                              <option value="상">상</option>
                              <option value="최상">최상</option>
                            </select>
                          ) : (
                            <span
                              className={`pill ${
                                q.difficulty === '상' || q.difficulty === '최상' ? 'pill-blue' : ''
                              }`}
                            >
                              {q.difficulty}
                            </span>
                          )}
                        </td>
                        <td className="tabular" style={{ fontWeight: 600 }}>
                          {editingQuestions ? (
                            <input
                              className="input input-sm"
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
                              className="input input-sm tabular"
                              type="number"
                              step="0.5"
                              value={q.points}
                              onChange={(e) => {
                                const next = [...editingQuestions];
                                next[idx] = { ...next[idx], points: Number(e.target.value) };
                                setEditingQuestions(next);
                              }}
                            />
                          ) : (
                            q.points
                          )}
                        </td>
                        <td>
                          {editingQuestions ? (
                            <input
                              className="input input-sm"
                              value={q.solutionTrapSummary}
                              onChange={(e) => {
                                const next = [...editingQuestions];
                                next[idx] = { ...next[idx], solutionTrapSummary: e.target.value };
                                setEditingQuestions(next);
                              }}
                            />
                          ) : (
                            <span style={{ color: 'var(--text-2)' }}>{q.solutionTrapSummary}</span>
                          )}
                        </td>
                        {editingQuestions !== null && (
                          <td>
                            <button
                              type="button"
                              className="btn btn-ghost btn-icon"
                              aria-label="문항 삭제"
                              onClick={() =>
                                setEditingQuestions(
                                  editingQuestions
                                    .filter((_, i) => i !== idx)
                                    .map((item, n) => ({ ...item, questionNumber: n + 1 }))
                                )
                              }
                            >
                              <Trash2 size={15} />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== STEP 2: 시험지 올리기 ==================== */}
      {displayStep === 2 && activeExam && (
        <div className="stack-md">
          <div className="card card-pad stack-md">
            <div>
              <h2 className="card-title">시험지 올리기</h2>
              <p className="card-sub">학생을 고르고 답안지 사진을 올리세요. 한 번에 최대 3장까지 올릴 수 있습니다.</p>
            </div>

            <div className="grid-2">
              <label className="field">
                <span className="field-label">학생</span>
                <select
                  id="upload-student-select"
                  className="select"
                  value={uploadStudentId || students[0]?.id || ''}
                  onChange={(e) => setUploadStudentId(e.target.value)}
                >
                  {students.length === 0 ? (
                    <option value="">학생 없음</option>
                  ) : (
                    students.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name}
                      </option>
                    ))
                  )}
                </select>
              </label>

              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <button
                  type="button"
                  className="switch-row"
                  role="switch"
                  aria-checked={maskTopName}
                  onClick={() => setMaskTopName((v) => !v)}
                >
                  <span className="switch-copy">
                    <span className="switch-label">상단 이름 가림</span>
                    <span className="switch-desc" style={{ display: 'block' }}>
                      사진 위쪽 이름 부분을 가려서 저장합니다.
                    </span>
                  </span>
                  <span className="toggle" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="switch-row"
                  role="switch"
                  aria-checked={frontNameChecked}
                  onClick={() => setFrontNameChecked((v) => !v)}
                >
                  <span className="switch-copy">
                    <span className="switch-label">앞장 이름 확인</span>
                    <span className="switch-desc" style={{ display: 'block' }}>
                      앞장에 학생 이름이 정확히 적혀 있습니다.
                    </span>
                  </span>
                  <span className="toggle" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="row" style={{ gap: 10 }}>
              <label
                className="btn btn-primary"
                style={{ cursor: uploading || !activeExam ? 'not-allowed' : 'pointer', opacity: uploading ? 0.6 : 1 }}
              >
                <Camera size={15} />
                {uploading ? '올리는 중…' : '시험지 촬영 · 사진 선택'}
                <input
                  id="exam-sheet-file-input"
                  type="file"
                  accept="image/*"
                  capture="environment"
                  multiple
                  disabled={uploading || !activeExam}
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    void handleSheetUpload(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
              {uploadStatus && (
                <span style={{ fontSize: 12.5, color: 'var(--blue)', fontWeight: 600 }}>
                  {uploadStatus}
                </span>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <div>
                <h3 className="card-title">학생별 제출 현황</h3>
                <p className="card-sub">이름과 답안지가 맞는지 확인하고, 확인 필요 표시를 정리하세요.</p>
              </div>
            </div>
            <div className="card-body" style={{ paddingTop: 6, paddingBottom: 10 }}>
              {visibleStudents.length === 0 ? (
                <div className="empty" style={{ padding: '24px 12px' }}>
                  <div className="empty-title" style={{ fontSize: 13.5 }}>
                    {students.length === 0 ? '등록된 학생이 없습니다' : '확인할 학생이 없습니다'}
                  </div>
                  <p className="empty-desc" style={{ marginBottom: 0 }}>
                    {students.length === 0
                      ? '학생 DB에서 학생 명단을 먼저 등록해 주세요.'
                      : '전체 보기를 누르면 모든 학생이 표시됩니다.'}
                  </p>
                </div>
              ) : (
                visibleStudents.map((st) => {
                  const sub = examSubmissions.find((s) => s.studentId === st.id);
                  const hasWarning = Boolean(
                    sub && (!sub.frontNameVerified || sub.handwritingWarning) && !sub.warningResolved
                  );
                  return (
                    <div key={st.id} className="list-row" style={{ alignItems: 'center' }}>
                      <div style={{ flex: '1 1 140px', minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: 13.5 }}>{st.name}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
                          {sub ? (sub.pages.length > 0 ? `${sub.pages.length}장` : '사진 없음') : '미제출'}
                        </div>
                      </div>
                      <div style={{ flex: '2 1 200px', minWidth: 0 }}>
                        {hasWarning ? (
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'flex-start',
                              gap: 6,
                              color: 'var(--amber)',
                              fontWeight: 600,
                              fontSize: 12.5,
                            }}
                          >
                            <AlertTriangle size={14} style={{ marginTop: 2, flexShrink: 0 }} />
                            <span>{sub?.handwritingWarningReason || '이름 확인이 필요합니다.'}</span>
                          </div>
                        ) : sub?.warningResolved ? (
                          <span className="pill pill-green">확인 완료</span>
                        ) : sub ? (
                          <span className="pill pill-green">이상 없음</span>
                        ) : (
                          <span className="pill">미제출</span>
                        )}
                      </div>
                      <div style={{ flexShrink: 0 }}>
                        {sub && (hasWarning || sub.warningResolved) && (
                          <button
                            type="button"
                            className={`btn btn-sm ${hasWarning ? 'btn-primary' : 'btn-secondary'}`}
                            onClick={() => handleToggleWarningResolved(sub)}
                          >
                            {hasWarning ? '확인 완료' : '다시 열기'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== STEP 3: 분석 · 문자 ==================== */}
      {displayStep === 3 && activeExam && (
        <div className="stack-md">
          <div className="row-between" style={{ alignItems: 'center' }}>
            <p className="page-sub" style={{ margin: 0, fontSize: 13.5 }}>
              반 평균 <strong className="tabular" style={{ color: 'var(--text)' }}>{classAverage}점</strong>
              <span style={{ margin: '0 6px', color: 'var(--border-strong)' }}>·</span>
              미발송 <strong className="tabular" style={{ color: 'var(--text)' }}>{unsentCount}명</strong>
            </p>
            <div className="row" style={{ gap: 6 }}>
              {filterOnlyUnsent && <span className="pill pill-amber">문자 미발송만</span>}
              {filterOnlyWarnings && <span className="pill pill-amber">확인 필요만</span>}
              {(filterOnlyUnsent || filterOnlyWarnings) && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={onClearFilters}>
                  전체 보기
                </button>
              )}
            </div>
          </div>

          {/* 수업 전달사항 */}
          <div className="card card-pad stack-md">
            <div className="row-between">
              <div>
                <h3 className="card-title">이번 수업 전달사항</h3>
                <p className="card-sub">학부모 문자에 함께 담깁니다. 입력하면 자동으로 저장됩니다.</p>
              </div>
              {lessonStatus === 'saved' && (
                <span id="lesson-saved-flag" className="saved-flag">
                  <Check size={13} /> 저장됨
                </span>
              )}
              {lessonStatus === 'saving' && (
                <span className="dirty-flag">저장 중…</span>
              )}
            </div>
            <div className="grid-3">
              <label className="field">
                <span className="field-label">오늘 진도</span>
                <input
                  id="lesson-progress-input"
                  className="input"
                  placeholder="함수의 극한 ~ 미분계수"
                  value={lesson.progress}
                  onChange={(e) => updateLesson({ progress: e.target.value })}
                  onBlur={() => {
                    if (lessonTimer.current) clearTimeout(lessonTimer.current);
                    void persistLesson();
                  }}
                />
              </label>
              <label className="field">
                <span className="field-label">오늘 숙제</span>
                <input
                  id="lesson-homework-input"
                  className="input"
                  placeholder="워크북 p.42~48 오답 포함"
                  value={lesson.homework}
                  onChange={(e) => updateLesson({ homework: e.target.value })}
                  onBlur={() => {
                    if (lessonTimer.current) clearTimeout(lessonTimer.current);
                    void persistLesson();
                  }}
                />
              </label>
              <label className="field">
                <span className="field-label">전달사항 (그외)</span>
                <input
                  id="lesson-notes-input"
                  className="input"
                  placeholder="다음 주 화요일 단원평가 예정"
                  value={lesson.notes}
                  onChange={(e) => updateLesson({ notes: e.target.value })}
                  onBlur={() => {
                    if (lessonTimer.current) clearTimeout(lessonTimer.current);
                    void persistLesson();
                  }}
                />
              </label>
            </div>
          </div>

          {students.length === 0 ? (
            <div className="card empty">
              <span className="empty-icon">
                <FileText size={20} />
              </span>
              <div className="empty-title">등록된 학생이 없습니다</div>
              <p className="empty-desc">학생 DB에서 명단을 먼저 등록해 주세요.</p>
            </div>
          ) : visibleStudents.length === 0 ? (
            <div className="card empty">
              <div className="empty-title">조건에 맞는 학생이 없습니다</div>
              <p className="empty-desc">필터를 해제하면 전체 학생을 볼 수 있습니다.</p>
              <button type="button" className="btn btn-secondary" onClick={onClearFilters}>
                전체 보기
              </button>
            </div>
          ) : (
            visibleStudents.map((st) => {
              const sub = examSubmissions.find((s) => s.studentId === st.id);
              const msg = examMessages.find((m) => m.studentId === st.id);
              const draftText = draftEdits[st.id] ?? msg?.draftText ?? '';
              const hasHold = sub?.analyses.some(
                (a) => a.status === 'HOLD_ILLEGIBLE' || a.errorType === '판독 보류'
              );
              const hasWarning = Boolean(
                sub && (!sub.frontNameVerified || sub.handwritingWarning) && !sub.warningResolved
              );
              const isDirty =
                sub && draftEdits[st.id] !== undefined && draftEdits[st.id] !== (msg?.draftText ?? '');

              return (
                <div key={st.id} className="card" data-student-card={st.id}>
                  <div className="card-head" style={{ alignItems: 'center' }}>
                    <div className="row" style={{ gap: 6 }}>
                      <span style={{ fontSize: 15, fontWeight: 700 }}>{st.name}</span>
                      <span
                        className="tabular"
                        style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--blue)' }}
                      >
                        {sub?.score !== null && sub?.score !== undefined ? `${sub.score}점` : '미채점'}
                      </span>
                      <span className="tabular" style={{ fontSize: 12.5, color: 'var(--text-3)' }}>
                        {st.parentPhone || '연락처 없음'}
                      </span>
                      {msg?.sentConfirmed ? (
                        <span className="pill pill-green">
                          <CheckCircle2 size={12} /> 보냄 확인
                        </span>
                      ) : (
                        <span className="pill">미발송</span>
                      )}
                      {hasHold && (
                        <span className="pill pill-red">
                          <ShieldAlert size={12} /> 판독 보류
                        </span>
                      )}
                      {hasWarning && (
                        <span className="pill pill-amber">
                          <AlertTriangle size={12} /> 확인 필요
                        </span>
                      )}
                    </div>

                    {sub ? (
                      <button
                        type="button"
                        className="btn btn-soft btn-sm sms-ai-run-btn"
                        onClick={() => handleRunAnalysisAndSms(st.id)}
                        disabled={runningStudentId === st.id || !activeExam}
                      >
                        {runningStudentId === st.id ? (
                          <>
                            <RefreshCw size={13} className="spin" /> 분석 중…
                          </>
                        ) : (
                          <>
                            <Sparkles size={13} /> 분석 · 문자 생성
                          </>
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm sms-ai-run-btn"
                        onClick={() => {
                          setUploadStudentId(st.id);
                          onStepChange(2);
                        }}
                      >
                        <Camera size={13} /> 시험지 올리기
                      </button>
                    )}
                  </div>

                  <div className="card-body stack-md" style={{ paddingTop: 14 }}>
                    {sub && sub.analyses.length > 0 && (
                      <div>
                        <div
                          style={{
                            fontSize: 12.5,
                            fontWeight: 700,
                            color: 'var(--text-2)',
                            marginBottom: 4,
                          }}
                        >
                          틀린 문항
                        </div>
                        <div>
                          {sub.analyses.map((a) => (
                            <div key={a.questionNumber} className="list-row">
                              <span
                                className="tabular"
                                style={{ fontWeight: 700, minWidth: 30, fontSize: 13 }}
                              >
                                {a.questionNumber}번
                              </span>
                              <span className={habitPillClass(a.errorType)}>{a.errorType}</span>
                              <span style={{ color: 'var(--text-2)', flex: 1, fontSize: 13 }}>
                                {a.causeSummary}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <div>
                      <div className="row-between" style={{ marginBottom: 6 }}>
                        <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-2)' }}>
                          학부모 문자 초안
                        </span>
                        {isDirty && sub && (
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleSaveDraft(sub, st.id, draftText)}
                            disabled={savingMsgId === st.id}
                          >
                            <Save size={12} /> {savingMsgId === st.id ? '저장 중…' : '초안 저장'}
                          </button>
                        )}
                      </div>
                      <AutoGrowTextarea
                        value={draftText}
                        onChange={(v) => setDraftEdits((prev) => ({ ...prev, [st.id]: v }))}
                        placeholder="'분석 · 문자 생성'을 누르면 강사님 말투로 학부모 문자 초안이 만들어집니다."
                      />
                    </div>

                    <div className="sms-action-row">
                      <div className="row" style={{ gap: 8 }}>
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
                            pointerEvents: draftText.trim() ? 'auto' : 'none',
                            opacity: draftText.trim() ? 1 : 0.45,
                          }}
                          onClick={() => {
                            onToast('문자앱을 열었습니다. 발송 후 돌아와서 [보냄 확인]을 눌러 주세요.');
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
                          <Check size={14} /> {msg?.sentConfirmed ? '보냄 확인됨' : '보냄 확인'}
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
