'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  FileText,
  FileUp,
  HelpCircle,
  Info,
  Link2,
  Pencil,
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
  computeQuestionClassStats,
  difficultyPillClass,
  normalizeThresholds,
} from '@/lib/difficulty';
import { DifficultyThresholdSlider } from './DifficultyThresholdSlider';
import {
  ClassRoom,
  DifficultyThresholds,
  ErrorHabitType,
  Exam,
  ExamQuestion,
  ExamSubmission,
  MAX_EXAM_SHEET_PAGES,
  ParentMessage,
  QuestionAnalysis,
  QuestionDifficulty,
  Student,
  TeacherSettings,
  WeekLessonNotes,
  WeeklyMemo,
} from '@/lib/types';

export type ExamSmsSection = 'exam' | 'analysis' | 'sms';

interface TabExamSmsProps {
  activeClass: ClassRoom | null;
  students: Student[];
  exams: Exam[];
  submissions: ExamSubmission[];
  messages: ParentMessage[];
  weekNotes: WeekLessonNotes | null;
  weeklyMemos: WeeklyMemo[];
  settings: TeacherSettings;
  selectedExamId: string;
  section: ExamSmsSection;
  selectedWeekKey: string;
  selectedWeekLabel: string;
  defaultExamDate: string;
  filterOnlyUnsent: boolean;
  filterOnlyWarnings: boolean;
  onSelectExam: (examId: string) => void;
  onSectionChange: (section: ExamSmsSection) => void;
  onSelectWeek: (weekKey: string) => void;
  onClearFilters: () => void;
  onOpenSettings?: () => void;
  onRefresh: () => Promise<void>;
  onToast: (msg: string) => void;
}

const SECTION_ITEMS: Array<{ section: ExamSmsSection; label: string }> = [
  { section: 'exam', label: '시험' },
  { section: 'analysis', label: '분석' },
  { section: 'sms', label: '문자' },
];

const ERROR_TYPE_OPTIONS: ErrorHabitType[] = ['계산 실수', '개념 부족', '백지', '판독 보류', '정답'];

function AutoGrowTextarea(props: {
  id?: string;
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
      id={props.id}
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

/** 오답 문항의 단원명을 모아 취약 단원(문항 수 많은 순)을 계산 */
function getWeakUnits(
  exam: Exam | null,
  analyses: QuestionAnalysis[]
): Array<{ unitName: string; count: number }> {
  if (!exam) return [];
  const map = new Map<string, number>();
  for (const a of analyses) {
    if (a.isCorrect || a.errorType === '정답') continue;
    const q = exam.questions.find((qq) => qq.questionNumber === a.questionNumber);
    const unit = q?.unitName || '기타';
    map.set(unit, (map.get(unit) || 0) + 1);
  }
  return Array.from(map.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([unitName, count]) => ({ unitName, count }));
}

function isAnalyzedSubmission(sub: ExamSubmission | undefined): boolean {
  if (!sub) return false;
  if (sub.analyses.length > 0) return true;
  return sub.score !== null && sub.score >= sub.totalScore && sub.pages.length > 0;
}

function sameThresholds(a: DifficultyThresholds, b: DifficultyThresholds): boolean {
  return a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

export function TabExamSms(props: TabExamSmsProps) {
  const {
    activeClass,
    students,
    exams,
    submissions,
    messages,
    weekNotes,
    weeklyMemos,
    settings,
    selectedExamId,
    section,
    selectedWeekKey,
    selectedWeekLabel,
    defaultExamDate,
    filterOnlyUnsent,
    filterOnlyWarnings,
    onSelectExam,
    onSectionChange,
    onSelectWeek,
    onClearFilters,
    onOpenSettings,
    onRefresh,
    onToast,
  } = props;

  const activeExam = exams.find((e) => e.id === selectedExamId) || exams[0] || null;

  // ---------- ① 시험 ----------
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [newExamTitle, setNewExamTitle] = useState('');
  const [newExamDate, setNewExamDate] = useState(defaultExamDate);
  const [parsingPdf, setParsingPdf] = useState(false);
  const [editingQuestions, setEditingQuestions] = useState<ExamQuestion[] | null>(null);
  const [savingQuestions, setSavingQuestions] = useState(false);
  // 시험 등록 카드 접기/펼치기 — 이미 시험이 있는 주차에서는 기본 접힘
  const [examFormOpen, setExamFormOpen] = useState(false);
  // 주간 테스트 문항 표 접기/펼치기 — 기본 펼침
  const [questionsCollapsed, setQuestionsCollapsed] = useState(false);
  const examFormExpanded = !activeExam || examFormOpen;

  // ---------- ② 분석 ----------
  const [uploadStudentId, setUploadStudentId] = useState<string>(students[0]?.id || '');
  const [maskTopName, setMaskTopName] = useState(true);
  const [frontNameChecked, setFrontNameChecked] = useState(true);
  const [uploadStatus, setUploadStatus] = useState('');
  const [uploading, setUploading] = useState(false);
  const [runningAnalysisId, setRunningAnalysisId] = useState<string | null>(null);
  const [editingAnalyses, setEditingAnalyses] = useState<Record<string, QuestionAnalysis[]>>({});
  const [savingAnalysisId, setSavingAnalysisId] = useState<string | null>(null);
  const sheetInputRef = useRef<HTMLInputElement | null>(null);
  const pendingUploadStudentRef = useRef<string | null>(null);

  // ---------- ③ 문자 ----------
  const [runningStudentId, setRunningStudentId] = useState<string | null>(null);
  const [draftEdits, setDraftEdits] = useState<Record<string, string>>({});
  // 일괄 문자 만들기 — 미생성 학생만 / 전체 다시 만들기(확인 후) 순차 생성
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<{ current: number; total: number; name: string } | null>(
    null
  );
  const [bulkResult, setBulkResult] = useState<{
    total: number;
    succeeded: number;
    failedNames: string[];
  } | null>(null);
  const [confirmBulkAll, setConfirmBulkAll] = useState(false);
  const [savingMsgId, setSavingMsgId] = useState<string | null>(null);
  const [lesson, setLesson] = useState({ progress: '', homework: '', notes: '' });
  const [lessonStatus, setLessonStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const lessonRef = useRef(lesson);
  const lessonTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lessonSavingRef = useRef(false);
  const lessonPendingRef = useRef(false);
  const lessonScopeRef = useRef('');
  const classIdRef = useRef(activeClass?.id || '');
  const weekKeyRef = useRef(selectedWeekKey);
  const weekLabelRef = useRef(selectedWeekLabel);

  // ---------- 기본 숙제 문구 (문자 탭에서 바로 설정·저장) ----------
  const [defaultHomework, setDefaultHomework] = useState(settings.defaultNextHomework || '');
  const [defaultHomeworkStatus, setDefaultHomeworkStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const defaultHomeworkRef = useRef(settings.defaultNextHomework || '');
  const defaultHomeworkTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const defaultHomeworkSavingRef = useRef(false);
  const defaultHomeworkPendingRef = useRef(false);
  const savedDefaultHomeworkRef = useRef(settings.defaultNextHomework || '');

  // ---------- 반 정답률 구간 임계값 (기본 30 / 50 / 70 — 설정 sms_options JSON에 저장) ----------
  const [thresholds, setThresholds] = useState<DifficultyThresholds>(() =>
    normalizeThresholds(settings.difficultyThresholds)
  );
  const [thresholdStatus, setThresholdStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const thresholdsRef = useRef<DifficultyThresholds>(normalizeThresholds(settings.difficultyThresholds));
  const savedThresholdsRef = useRef<DifficultyThresholds>(
    normalizeThresholds(settings.difficultyThresholds)
  );
  const thresholdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const thresholdSavingRef = useRef(false);
  const thresholdPendingRef = useRef(false);

  const lessonScopeKey = activeClass ? `${activeClass.id}|${selectedWeekKey}` : '';

  useEffect(() => {
    setNewExamDate(defaultExamDate);
  }, [defaultExamDate]);

  useEffect(() => {
    classIdRef.current = activeClass?.id || '';
    weekKeyRef.current = selectedWeekKey;
    weekLabelRef.current = selectedWeekLabel;
  }, [activeClass?.id, selectedWeekKey, selectedWeekLabel]);

  useEffect(() => {
    if (activeExam && !students.some((s) => s.id === uploadStudentId)) {
      setUploadStudentId(students[0]?.id || '');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [students, activeExam?.id]);

  // 반/주차가 바뀌면 화면 임시 입력을 초기화 (주차별 연동 데이터는 새 값으로 다시 불러옴)
  useEffect(() => {
    setDraftEdits({});
    setEditingAnalyses({});
    setUploadStatus('');
    setEditingQuestions(null);
    setExamFormOpen(false);
    setQuestionsCollapsed(false);
    setBulkResult(null);
    setConfirmBulkAll(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonScopeKey, activeExam?.id]);

  // 주차별 전달사항 초기화 — 같은 반·주차가 유지되는 리프레시에서는 편집 중인 입력을 건드리지 않음
  useEffect(() => {
    if (!activeClass) return;
    if (lessonScopeRef.current === lessonScopeKey) return;
    const next = {
      progress: weekNotes?.lessonProgress ?? activeExam?.lessonProgress ?? '',
      homework: weekNotes?.lessonHomework ?? activeExam?.lessonHomework ?? '',
      notes: weekNotes?.lessonNotes ?? activeExam?.lessonNotes ?? '',
    };
    lessonScopeRef.current = lessonScopeKey;
    lessonRef.current = next;
    lessonPendingRef.current = false;
    setLesson(next);
    setLessonStatus('idle');
    if (lessonTimer.current) clearTimeout(lessonTimer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonScopeKey, activeClass]);

  // 서버의 기본 숙제 문구가 바뀌면(저장 후 새로고침 등) 편집 중이 아닐 때만 입력값을 맞춤
  useEffect(() => {
    const incoming = settings.defaultNextHomework || '';
    if (defaultHomeworkRef.current === savedDefaultHomeworkRef.current) {
      defaultHomeworkRef.current = incoming;
      setDefaultHomework(incoming);
    }
    savedDefaultHomeworkRef.current = incoming;
  }, [settings.defaultNextHomework]);

  // 서버의 반 정답률 임계값이 바뀌면(저장 후 새로고침·다른 기기 변경) 편집 중이 아닐 때만 입력값을 맞춤
  useEffect(() => {
    const incoming = normalizeThresholds(settings.difficultyThresholds);
    if (sameThresholds(thresholdsRef.current, savedThresholdsRef.current)) {
      thresholdsRef.current = incoming;
      setThresholds(incoming);
    }
    savedThresholdsRef.current = incoming;
  }, [settings.difficultyThresholds]);

  useEffect(() => {
    return () => {
      if (defaultHomeworkTimer.current) clearTimeout(defaultHomeworkTimer.current);
      if (thresholdTimer.current) clearTimeout(thresholdTimer.current);
    };
  }, []);

  const questionsToShow = editingQuestions ?? activeExam?.questions ?? [];

  const examSubmissions = useMemo(
    () => (activeExam ? submissions.filter((s) => s.examId === activeExam.id) : []),
    [activeExam, submissions]
  );

  const classAverage = useMemo(() => {
    const scored = examSubmissions.filter((s) => typeof s.score === 'number');
    if (scored.length === 0) return 0;
    return Math.round((scored.reduce((a, b) => a + (b.score || 0), 0) / scored.length) * 10) / 10;
  }, [examSubmissions]);

  /** 문항별 반 정답률·난이도 라벨 — 임계값(thresholds)이 바뀌면 즉시 재분류 */
  const questionStats = useMemo(
    () => computeQuestionClassStats(activeExam, examSubmissions, thresholds),
    [activeExam, examSubmissions, thresholds]
  );
  const questionStatByNumber = useMemo(
    () => new Map(questionStats.map((st) => [st.questionNumber, st])),
    [questionStats]
  );
  const gradedStudentCount = useMemo(
    () => questionStats.reduce((max, st) => Math.max(max, st.gradedCount), 0),
    [questionStats]
  );

  /** 이 학생의 이번 주차 문자 찾기 (시험 제출 연결 → 주차 기준 → 기존 시험 기준 순) */
  const findWeekMessage = useCallback(
    (studentId: string, sub?: ExamSubmission): ParentMessage | null => {
      if (sub) {
        const bySub = messages.find((m) => m.submissionId === sub.id);
        if (bySub) return bySub;
      }
      if (activeClass) {
        const general = messages.find(
          (m) =>
            !m.submissionId &&
            m.studentId === studentId &&
            m.classId === activeClass.id &&
            m.weekKey === selectedWeekKey
        );
        if (general) return general;
      }
      if (activeExam) {
        const legacy = messages.find(
          (m) => m.studentId === studentId && m.examId === activeExam.id
        );
        if (legacy) return legacy;
      }
      return null;
    },
    [messages, activeClass, activeExam, selectedWeekKey]
  );

  const weekMessageStats = useMemo(() => {
    let sent = 0;
    let draft = 0;
    let none = 0;
    for (const st of students) {
      const sub = examSubmissions.find((s) => s.studentId === st.id);
      const msg = findWeekMessage(st.id, sub);
      if (!msg) none += 1;
      else if (msg.sentConfirmed) sent += 1;
      else draft += 1;
    }
    return { sent, draft, none, unsent: draft + none };
  }, [students, examSubmissions, findWeekMessage]);

  // ---------- 전달사항 저장 (주차별) ----------
  const persistLesson = useCallback(async () => {
    const clsId = classIdRef.current;
    const wk = weekKeyRef.current;
    if (!clsId || !wk) return;
    if (lessonSavingRef.current) {
      lessonPendingRef.current = true;
      return;
    }
    lessonSavingRef.current = true;
    try {
      const values = { ...lessonRef.current };
      setLessonStatus('saving');
      const res = await fetch('/api/week-notes', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          classId: clsId,
          weekKey: wk,
          weekLabel: weekLabelRef.current,
          lessonProgress: values.progress,
          lessonHomework: values.homework,
          lessonNotes: values.notes,
        }),
      });
      if (res.ok && classIdRef.current === clsId && weekKeyRef.current === wk) {
        const latest = lessonRef.current;
        if (
          latest.progress === values.progress &&
          latest.homework === values.homework &&
          latest.notes === values.notes
        ) {
          setLessonStatus('saved');
        }
        await onRefresh();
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
  }, [onRefresh]);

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

  // ---------- 기본 숙제 문구 저장 (/api/settings defaultNextHomework) ----------
  async function persistDefaultHomework() {
    const value = defaultHomeworkRef.current;
    if (value === savedDefaultHomeworkRef.current) {
      if (defaultHomeworkRef.current === value) setDefaultHomeworkStatus('saved');
      return;
    }
    if (defaultHomeworkSavingRef.current) {
      defaultHomeworkPendingRef.current = true;
      return;
    }
    defaultHomeworkSavingRef.current = true;
    try {
      setDefaultHomeworkStatus('saving');
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ defaultNextHomework: value }),
      });
      if (res.ok) {
        savedDefaultHomeworkRef.current = value;
        if (defaultHomeworkRef.current === value) setDefaultHomeworkStatus('saved');
        await onRefresh();
      } else {
        setDefaultHomeworkStatus('idle');
        onToast('기본 숙제 문구를 저장하지 못했습니다. 다시 시도해 주세요.');
      }
    } catch {
      setDefaultHomeworkStatus('idle');
    } finally {
      defaultHomeworkSavingRef.current = false;
      if (defaultHomeworkPendingRef.current) {
        defaultHomeworkPendingRef.current = false;
        void persistDefaultHomework();
      }
    }
  }

  function updateDefaultHomework(value: string) {
    defaultHomeworkRef.current = value;
    setDefaultHomework(value);
    setDefaultHomeworkStatus('idle');
    if (defaultHomeworkTimer.current) clearTimeout(defaultHomeworkTimer.current);
    defaultHomeworkTimer.current = setTimeout(() => {
      void persistDefaultHomework();
    }, 600);
  }

  // ---------- 반 정답률 구간 저장 (/api/settings difficultyThresholds) ----------
  async function persistThresholds() {
    const value = thresholdsRef.current;
    if (sameThresholds(value, savedThresholdsRef.current)) {
      if (sameThresholds(thresholdsRef.current, value)) setThresholdStatus('saved');
      return;
    }
    if (thresholdSavingRef.current) {
      thresholdPendingRef.current = true;
      return;
    }
    thresholdSavingRef.current = true;
    try {
      setThresholdStatus('saving');
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ difficultyThresholds: value }),
      });
      if (res.ok) {
        savedThresholdsRef.current = value;
        if (sameThresholds(thresholdsRef.current, value)) setThresholdStatus('saved');
        await onRefresh();
      } else {
        setThresholdStatus('idle');
        onToast('반 정답률 구간을 저장하지 못했습니다. 다시 시도해 주세요.');
      }
    } catch {
      setThresholdStatus('idle');
    } finally {
      thresholdSavingRef.current = false;
      if (thresholdPendingRef.current) {
        thresholdPendingRef.current = false;
        void persistThresholds();
      }
    }
  }

  function handleThresholdsChange(next: DifficultyThresholds) {
    const normalized = normalizeThresholds(next);
    thresholdsRef.current = normalized;
    setThresholds(normalized);
    setThresholdStatus('idle');
    if (thresholdTimer.current) clearTimeout(thresholdTimer.current);
    thresholdTimer.current = setTimeout(() => {
      void persistThresholds();
    }, 450);
  }

  if (!activeClass) {
    return (
      <div className="card empty">
        <span className="empty-icon">
          <FileText size={20} />
        </span>
        <div className="empty-title">반을 먼저 만들어 주세요</div>
      </div>
    );
  }

  // ---------- ① 시험 handlers ----------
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
      setExamFormOpen(false);
      setQuestionsCollapsed(false);
      onSelectExam(data.exam.id);
      if (data.exam.weekKey && data.exam.weekKey !== selectedWeekKey) {
        onSelectWeek(data.exam.weekKey);
      }
      await onRefresh();
      onToast('시험을 등록했습니다. [분석]에서 시험지를 올려 풀이 분석을 시작하세요.');
    } finally {
      setParsingPdf(false);
    }
  }

  function startEditQuestions() {
    setQuestionsCollapsed(false);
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

  // ---------- ② 분석 handlers ----------
  function startUploadForStudent(studentId: string) {
    setUploadStudentId(studentId);
    pendingUploadStudentRef.current = studentId;
    sheetInputRef.current?.click();
  }

  async function handleSheetUpload(files: FileList | null, explicitStudentId?: string) {
    if (!files || files.length === 0 || !activeExam) return;
    const targetStudentId = explicitStudentId || uploadStudentId || students[0]?.id;
    if (!targetStudentId) {
      onToast('먼저 학생 DB에서 명단을 등록해 주세요.');
      return;
    }

    const existingSub = examSubmissions.find((s) => s.studentId === targetStudentId);
    const basePageNum = existingSub ? existingSub.pages.length : 0;
    const remaining = MAX_EXAM_SHEET_PAGES - basePageNum;
    if (remaining <= 0) {
      onToast(`시험지 사진은 최대 ${MAX_EXAM_SHEET_PAGES}장까지 올릴 수 있습니다.`);
      return;
    }
    const allFiles = Array.from(files);
    const picked = allFiles.slice(0, remaining);
    if (allFiles.length > remaining) {
      onToast(
        `최대 ${MAX_EXAM_SHEET_PAGES}장까지 올릴 수 있어 ${picked.length}장만 추가로 올립니다.`
      );
    }
    // 여러 장(6장 이상)을 한 번에 올릴 때는 전송·분석 부담을 줄이기 위해 1,600px·0.80 품질로 압축
    const compressOptions =
      basePageNum + picked.length > 5
        ? { maskTopNameRegion: maskTopName, maxLongEdge: 1600, quality: 0.8 }
        : { maskTopNameRegion: maskTopName };

    setUploading(true);
    try {
      for (let i = 0; i < picked.length; i += 1) {
        const file = picked[i];
        setUploadStatus(`올리는 중 ${i + 1}/${picked.length}…`);
        const compressed = await compressExamSheetImage(file, compressOptions);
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
        if (!res.ok) {
          const data = await res.json().catch(() => null);
          throw new Error(data?.error || 'upload failed');
        }
        setUploadStatus(
          `완료 ${i + 1}/${picked.length} · ${compressed.widthPx}×${compressed.heightPx} (${formatBytes(compressed.sizeBytes)})`
        );
      }

      await onRefresh();
      onToast(`${picked.length}장을 올렸습니다(총 ${basePageNum + picked.length}장). 이제 [풀이 분석]을 눌러 주세요.`);
    } catch (err) {
      onToast(
        err instanceof Error && err.message !== 'upload failed'
          ? err.message
          : '시험지 사진을 올리지 못했습니다. 다시 시도해 주세요.'
      );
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

  async function handleRunAnalysis(studentId: string) {
    if (!activeExam) return;
    setRunningAnalysisId(studentId);
    try {
      const res = await fetch('/api/analysis/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ examId: activeExam.id, studentId }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || '풀이 분석을 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.');
        return;
      }
      setEditingAnalyses((prev) => {
        const next = { ...prev };
        delete next[studentId];
        return next;
      });
      await onRefresh();
      onToast('풀이 원인 분석을 마쳤습니다.');
    } catch {
      onToast('풀이 분석을 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setRunningAnalysisId(null);
    }
  }

  function startEditAnalysis(studentId: string, analyses: QuestionAnalysis[]) {
    setEditingAnalyses((prev) => ({
      ...prev,
      [studentId]: analyses.map((a) => ({ ...a })),
    }));
  }

  function updateAnalysisRow(
    studentId: string,
    idx: number,
    patch: Partial<QuestionAnalysis>
  ) {
    setEditingAnalyses((prev) => {
      const list = prev[studentId];
      if (!list) return prev;
      const next = [...list];
      const merged = { ...next[idx], ...patch };
      if (patch.errorType !== undefined) {
        merged.isCorrect = patch.errorType === '정답';
        merged.status = patch.errorType === '판독 보류' ? 'HOLD_ILLEGIBLE' : 'ANALYZED';
      }
      next[idx] = merged;
      return { ...prev, [studentId]: next };
    });
  }

  function removeAnalysisRow(studentId: string, idx: number) {
    setEditingAnalyses((prev) => {
      const list = prev[studentId];
      if (!list) return prev;
      return { ...prev, [studentId]: list.filter((_, i) => i !== idx) };
    });
  }

  async function handleSaveAnalysis(studentId: string) {
    const list = editingAnalyses[studentId];
    if (!list || !activeExam) return;
    if (list.length === 0) {
      onToast('저장할 분석 문항이 없습니다.');
      return;
    }
    setSavingAnalysisId(studentId);
    try {
      const res = await fetch('/api/analysis/run', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ examId: activeExam.id, studentId, analyses: list }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || '분석 수정을 저장하지 못했습니다.');
        return;
      }
      setEditingAnalyses((prev) => {
        const next = { ...prev };
        delete next[studentId];
        return next;
      });
      await onRefresh();
      onToast('분석 내용을 저장했습니다.');
    } finally {
      setSavingAnalysisId(null);
    }
  }

  // ---------- ③ 문자 handlers ----------
  async function handleGenerateSms(studentId: string) {
    if (!activeClass) return;
    setRunningStudentId(studentId);
    try {
      const res = await fetch('/api/messages/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          classId: activeClass.id,
          weekKey: selectedWeekKey,
          weekLabel: selectedWeekLabel,
          studentId,
          lessonProgress: lessonRef.current.progress,
          lessonHomework: lessonRef.current.homework,
          lessonNotes: lessonRef.current.notes,
          difficultyThresholds: thresholdsRef.current,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || '학부모 문자를 만들지 못했습니다. 잠시 후 다시 시도해 주세요.');
        return;
      }
      setDraftEdits((prev) => ({ ...prev, [studentId]: data.message.draftText }));
      setLessonStatus('saved');
      await onRefresh();
      onToast(
        data.examLinked
          ? '시험 결과를 합쳐 문자 초안을 만들었습니다.'
          : '문자 초안을 만들었습니다.'
      );
    } catch {
      onToast('학부모 문자를 만들지 못했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setRunningStudentId(null);
    }
  }

  /**
   * 일괄 문자 만들기 — 현재 반·주차의 대상 학생들에게 POST /api/messages/generate를 순차 호출
   * - 'missing': 아직 초안이 없는 학생만
   * - 'all': 대상 학생 전원 다시 만들기(기존 초안 덮어씀, 호출 전 확인 단계를 거침)
   * - 한 명이 실패해도 나머지는 계속 진행하고, 끝나면 결과를 토스트·상태줄로 안내
   */
  async function handleBulkGenerateSms(mode: 'missing' | 'all') {
    if (!activeClass || bulkRunning) return;
    const cls = activeClass;
    const wk = selectedWeekKey;
    const wkLabel = selectedWeekLabel;
    const lessonSnapshot = { ...lessonRef.current };
    const scopeAtStart = `${cls.id}|${wk}`;
    const targets = mode === 'missing' ? bulkMissingStudents : smsStudents;
    if (targets.length === 0) {
      onToast('일괄 생성할 대상이 없습니다.');
      return;
    }

    setConfirmBulkAll(false);
    setBulkResult(null);
    setBulkRunning(true);
    const failedNames: string[] = [];
    let succeeded = 0;

    try {
      for (let i = 0; i < targets.length; i += 1) {
        const st = targets[i];
        setBulkProgress({ current: i + 1, total: targets.length, name: st.name });
        try {
          const res = await fetch('/api/messages/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              classId: cls.id,
              weekKey: wk,
              weekLabel: wkLabel,
              studentId: st.id,
              lessonProgress: lessonSnapshot.progress,
              lessonHomework: lessonSnapshot.homework,
              lessonNotes: lessonSnapshot.notes,
              difficultyThresholds: thresholdsRef.current,
            }),
          });
          const data = await res.json().catch(() => null);
          if (!res.ok || !data?.message) {
            failedNames.push(st.name);
            continue;
          }
          succeeded += 1;
          setDraftEdits((prev) => ({ ...prev, [st.id]: data.message.draftText }));
        } catch {
          failedNames.push(st.name);
        }
      }

      await onRefresh();
      const sameScope = scopeAtStart === `${classIdRef.current}|${weekKeyRef.current}`;
      if (sameScope) {
        setLessonStatus('saved');
        setBulkResult({ total: targets.length, succeeded, failedNames });
      }

      const failed = failedNames.length;
      if (failed === 0) {
        onToast(`${targets.length}명 중 ${succeeded}명 생성 완료`);
      } else if (succeeded === 0) {
        onToast(`${targets.length}명 중 생성 실패 (${failed}명). 잠시 후 다시 시도해 주세요.`);
      } else {
        onToast(`${targets.length}명 중 ${succeeded}명 생성 완료 · ${failed}명 실패`);
      }
    } finally {
      setBulkRunning(false);
      setBulkProgress(null);
    }
  }

  function buildMessagePayload(
    studentId: string,
    sub: ExamSubmission | undefined,
    extra: { draftText?: string; sentConfirmed?: boolean }
  ) {
    const examLinked = Boolean(sub && (sub.analyses.length > 0 || sub.score !== null));
    const base: Record<string, unknown> = {
      studentId,
      classId: activeClass?.id,
      weekKey: selectedWeekKey,
      ...extra,
    };
    if (examLinked && sub && activeExam) {
      base.submissionId = sub.id;
      base.examId = activeExam.id;
    }
    return base;
  }

  async function handleSaveDraft(studentId: string, sub: ExamSubmission | undefined, text: string) {
    if (!activeClass) return;
    setSavingMsgId(studentId);
    try {
      const res = await fetch('/api/messages', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildMessagePayload(studentId, sub, { draftText: text })),
      });
      if (res.ok) {
        setDraftEdits((prev) => {
          const next = { ...prev };
          delete next[studentId];
          return next;
        });
        await onRefresh();
        onToast('문자 초안을 저장했습니다.');
      } else {
        const data = await res.json().catch(() => null);
        onToast(data?.error || '문자 초안을 저장하지 못했습니다.');
      }
    } finally {
      setSavingMsgId(null);
    }
  }

  async function handleConfirmSent(studentId: string, sub: ExamSubmission | undefined, nextSent: boolean) {
    if (!activeClass) return;
    const res = await fetch('/api/messages', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildMessagePayload(studentId, sub, { sentConfirmed: nextSent })),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      onToast(data?.error || '발송 상태를 바꾸지 못했습니다.');
      return;
    }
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

  // ---------- 목록 필터 ----------
  const analysisStudents = students.filter((st) => {
    if (!filterOnlyWarnings) return true;
    const sub = examSubmissions.find((s) => s.studentId === st.id);
    return Boolean(sub && (!sub.frontNameVerified || sub.handwritingWarning) && !sub.warningResolved);
  });

  const smsStudents = students.filter((st) => {
    if (!filterOnlyUnsent) return true;
    const sub = examSubmissions.find((s) => s.studentId === st.id);
    return !findWeekMessage(st.id, sub)?.sentConfirmed;
  });

  // 일괄 문자 만들기 대상 — 현재 목록(필터 적용 시 미발송 학생) 기준
  const bulkMissingStudents = smsStudents.filter((st) => {
    const sub = examSubmissions.find((s) => s.studentId === st.id);
    return !(findWeekMessage(st.id, sub)?.draftText || '').trim();
  });
  const bulkGeneratedCount = smsStudents.length - bulkMissingStudents.length;
  const singleGenerateRunning = runningStudentId !== null;

  const submittedCount = examSubmissions.filter((s) => s.pages.length > 0).length;
  const analyzedCount = examSubmissions.filter((s) => isAnalyzedSubmission(s)).length;
  const examReady = Boolean(activeExam && activeExam.questions.length > 0);
  const stepCounts: Record<ExamSmsSection, { done: number; total: number }> = {
    exam: { done: examReady ? 1 : 0, total: 1 },
    analysis: { done: analyzedCount, total: submittedCount },
    sms: { done: weekMessageStats.sent, total: students.length },
  };

  const showExamSelector = section !== 'sms' && exams.length > 0;

  const uploadTargetStudentId = uploadStudentId || students[0]?.id || '';
  const uploadTargetSub = examSubmissions.find((s) => s.studentId === uploadTargetStudentId);
  const uploadPageCount = uploadTargetSub?.pages.length || 0;
  const uploadLimitReached = uploadPageCount >= MAX_EXAM_SHEET_PAGES;

  return (
    <div className="stack-md" data-section={section}>
      {/* ============ 1줄 단계 진행 바: 1 시험 → 2 분석 → 3 문자 ============ */}
      <nav className="step-bar" role="tablist" aria-label="시험·분석·문자 진행 단계">
        {SECTION_ITEMS.map((item, idx) => {
          const { done, total } = stepCounts[item.section];
          const complete = total > 0 && done >= total;
          return (
            <button
              key={item.section}
              id={`exam-subnav-${item.section}`}
              type="button"
              role="tab"
              aria-selected={section === item.section}
              className={`step-item${section === item.section ? ' active' : ''}${complete ? ' done' : ''}`}
              onClick={() => onSectionChange(item.section)}
            >
              <span className="step-index tabular" aria-hidden="true">
                {idx + 1}
              </span>
              <span className="step-label">{item.label}</span>
              <span className="step-count tabular">
                {done}/{total}
              </span>
            </button>
          );
        })}
      </nav>

      {/* 시험 선택 (시험·분석 영역) */}
      {showExamSelector && (
        <div className="row" style={{ flex: 1, minWidth: 0 }}>
          <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-3)', flexShrink: 0 }}>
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
      )}

      {/* ==================== ① 시험 ==================== */}
      {section === 'exam' && (
        <div className="stack-md">
          <form onSubmit={handlePdfUpload} className="card card-pad stack-md" id="exam-register-card">
            <div className="row-between" style={{ alignItems: 'center' }}>
              <h2 className="card-title">시험 등록</h2>
              {activeExam && (
                <button
                  id="exam-form-toggle-btn"
                  type="button"
                  className="btn btn-ghost btn-sm collapse-toggle"
                  aria-expanded={examFormExpanded}
                  aria-controls="exam-form-fields"
                  onClick={() => setExamFormOpen((v) => !v)}
                >
                  {examFormExpanded ? '접기' : '펼치기'}
                  <ChevronDown size={15} className="collapse-chevron" aria-hidden="true" />
                </button>
              )}
            </div>

            {examFormExpanded && (
              <div id="exam-form-fields" className="stack-md">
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
              </div>
            )}
          </form>

          <div className="card" id="exam-questions-card">
            <div className={`card-head${activeExam && questionsCollapsed ? ' is-collapsed' : ''}`}>
              <div style={{ minWidth: 0 }}>
                <h3 className="card-title">
                  {activeExam ? activeExam.title : '등록된 시험'}
                </h3>
              </div>
              {activeExam && (
                <div className="row" style={{ gap: 6, marginLeft: 'auto' }}>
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
                  <button
                    id="questions-toggle-btn"
                    type="button"
                    className="btn btn-ghost btn-sm collapse-toggle"
                    aria-expanded={!questionsCollapsed}
                    aria-controls="exam-questions-panel"
                    onClick={() => setQuestionsCollapsed((v) => !v)}
                  >
                    {questionsCollapsed ? '펼치기' : '접기'}
                    <ChevronDown size={15} className="collapse-chevron" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>

            {!questionsCollapsed && (
              <div id="exam-questions-panel">
                {!activeExam ? (
                  <div className="empty" style={{ padding: '28px 16px 30px' }}>
                    <span className="empty-icon">
                      <FileText size={20} />
                    </span>
                    <div className="empty-title">시험 없음</div>
                  </div>
                ) : questionsToShow.length === 0 && editingQuestions === null ? (
                  <div className="empty" style={{ padding: '28px 16px 30px' }}>
                    <span className="empty-icon">
                      <FileText size={20} />
                    </span>
                    <div className="empty-title">아직 문항이 없습니다</div>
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
                              아직 문항이 없습니다.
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
            )}
          </div>
        </div>
      )}

      {/* ==================== ② 분석 ==================== */}
      {section === 'analysis' &&
        (!activeExam ? (
          <div className="card empty" id="analysis-no-exam-guide">
            <span className="empty-icon">
              <Sparkles size={20} />
            </span>
            <div className="empty-title">시험 없음</div>
            <div className="empty-actions" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                id="analysis-go-exam-btn"
                type="button"
                className="btn btn-primary"
                onClick={() => onSectionChange('exam')}
              >
                시험 등록하러 가기
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => onSectionChange('sms')}
              >
                문자로 이동
              </button>
            </div>
          </div>
        ) : (
          <div className="stack-md">
            <div className="row-between" style={{ alignItems: 'center' }}>
              <p className="page-sub" style={{ margin: 0, fontSize: 13.5 }}>
                반 평균{' '}
                <strong className="tabular" style={{ color: 'var(--text)' }}>
                  {classAverage}점
                </strong>
                <span style={{ margin: '0 6px', color: 'var(--border-strong)' }}>·</span>
                시험지 제출{' '}
                <strong className="tabular" style={{ color: 'var(--text)' }}>
                  {submittedCount}명
                </strong>
                <span style={{ margin: '0 6px', color: 'var(--border-strong)' }}>·</span>
                분석 완료{' '}
                <strong className="tabular" style={{ color: 'var(--text)' }}>
                  {analyzedCount}명
                </strong>
              </p>
              <div className="row" style={{ gap: 6 }}>
                {filterOnlyWarnings && <span className="pill pill-amber">확인 필요만</span>}
                {filterOnlyWarnings && (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={onClearFilters}>
                    전체 보기
                  </button>
                )}
              </div>
            </div>

            {/* 반 정답률 구간 믹서 — 드래그하면 문항별 난이도 라벨이 즉시 바뀜 */}
            <DifficultyThresholdSlider
              value={thresholds}
              onChange={handleThresholdsChange}
              idPrefix="analysis"
              statusSlot={
                thresholdStatus === 'saved' ? (
                  <span className="saved-flag" style={{ fontSize: 11.5 }}>
                    <Check size={12} /> 저장됨
                  </span>
                ) : thresholdStatus === 'saving' ? (
                  <span className="dirty-flag" style={{ fontSize: 11.5 }}>
                    저장 중…
                  </span>
                ) : null
              }
            />

            {/* 문항별 반 정답률 — 임계값 따른 난이도 라벨(최상/상/중/하) */}
            {questionStats.length > 0 && (
              <div className="list-card" id="analysis-question-rate-card">
                <div className="card-head">
                  <h3 className="card-title">문항별 반 정답률</h3>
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
                          <div
                            className="progress-fill"
                            style={{ width: `${st.correctRate ?? 0}%` }}
                          />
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
            )}

            {/* 시험지 올리기 */}
            <div className="card card-pad stack-md" id="analysis-upload-card">
              <div>
                <h2 className="card-title">시험지 올리기</h2>
              </div>

              <div className="grid-2">
                <label className="field">
                  <span className="field-label">이름</span>
                  <select
                    id="upload-student-select"
                    className="select"
                    value={uploadStudentId || students[0]?.id || ''}
                    onChange={(e) => setUploadStudentId(e.target.value)}
                  >
                    {students.length === 0 ? (
                      <option value="">명단 없음</option>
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
                        앞장에 이름이 정확히 적혀 있습니다.
                      </span>
                    </span>
                    <span className="toggle" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                <label
                  className="btn btn-primary"
                  style={{
                    cursor:
                      uploading || !activeExam || uploadLimitReached ? 'not-allowed' : 'pointer',
                    opacity: uploading || !activeExam || uploadLimitReached ? 0.6 : 1,
                  }}
                >
                  <Camera size={15} />
                  {uploading
                    ? '올리는 중…'
                    : uploadLimitReached
                      ? '최대 장수 도달'
                      : '시험지 촬영 · 사진 선택'}
                  <input
                    ref={sheetInputRef}
                    id="exam-sheet-file-input"
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={uploading || !activeExam || uploadLimitReached}
                    style={{ display: 'none' }}
                    onChange={(e) => {
                      const target = pendingUploadStudentRef.current || undefined;
                      pendingUploadStudentRef.current = null;
                      void handleSheetUpload(e.target.files, target);
                      e.target.value = '';
                    }}
                  />
                </label>
                <span
                  id="exam-sheet-page-count"
                  className="tabular"
                  style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text-3)' }}
                >
                  현재 {uploadPageCount}장 / 최대 {MAX_EXAM_SHEET_PAGES}장
                </span>
                {uploadStatus && (
                  <span style={{ fontSize: 12.5, color: 'var(--blue)', fontWeight: 600 }}>
                    {uploadStatus}
                  </span>
                )}
              </div>
            </div>

            {/* 제출 · 풀이 분석 — 풀위드 리스트 */}
            <div className="list-card">
              <div className="card-head">
                <div>
                  <h3 className="card-title">제출 · 풀이 분석</h3>
                </div>
              </div>
              {students.length === 0 ? (
                  <div className="empty" style={{ padding: '24px 12px' }}>
                    <div className="empty-title" style={{ fontSize: 13.5 }}>
                      등록된 명단이 없습니다
                    </div>
                    <p className="empty-desc" style={{ marginBottom: 0 }}>
                      학생 DB에서 명단을 먼저 등록해 주세요.
                    </p>
                  </div>
                ) : analysisStudents.length === 0 ? (
                  <div className="empty" style={{ padding: '24px 12px' }}>
                    <div className="empty-title" style={{ fontSize: 13.5 }}>
                      확인이 필요한 제출이 없습니다
                    </div>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={onClearFilters}>
                      전체 보기
                    </button>
                  </div>
                ) : (
                  analysisStudents.map((st) => {
                    const sub = examSubmissions.find((s) => s.studentId === st.id);
                    const hasWarning = Boolean(
                      sub && (!sub.frontNameVerified || sub.handwritingWarning) && !sub.warningResolved
                    );
                    const editing = editingAnalyses[st.id];
                    const analyses = sub?.analyses ?? [];
                    const weakUnits = getWeakUnits(activeExam, analyses);
                    const analyzed = isAnalyzedSubmission(sub);

                    return (
                      <div key={st.id} className="list-item stack-sm" data-analysis-card={st.id}>
                        <div className="row-between" style={{ alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                            <span style={{ fontSize: 15, fontWeight: 700 }}>{st.name}</span>
                            {sub ? (
                              <span className="pill">
                                {sub.pages.length > 0 ? `${sub.pages.length}장` : '사진 없음'}
                              </span>
                            ) : (
                              <span className="pill">미제출</span>
                            )}
                            {sub?.score !== null && sub?.score !== undefined && (
                              <span className="pill pill-blue tabular">{sub.score}점</span>
                            )}
                            {hasWarning ? (
                              <span className="pill pill-amber">
                                <AlertTriangle size={12} /> 확인 필요
                              </span>
                            ) : sub?.warningResolved ? (
                              <span className="pill pill-green">
                                <Check size={12} /> 확인 완료
                              </span>
                            ) : sub ? (
                              <span className="pill pill-green">이상 없음</span>
                            ) : null}
                            {sub?.analyses.some(
                              (a) => a.status === 'HOLD_ILLEGIBLE' || a.errorType === '판독 보류'
                            ) && (
                              <span className="pill pill-red">
                                <ShieldAlert size={12} /> 판독 보류
                              </span>
                            )}
                          </div>

                          <div className="row" style={{ gap: 6 }}>
                            {sub && (hasWarning || sub.warningResolved) && (
                              <button
                                type="button"
                                className={`btn btn-sm ${hasWarning ? 'btn-primary' : 'btn-secondary'}`}
                                onClick={() => handleToggleWarningResolved(sub)}
                              >
                                {hasWarning ? '확인 완료' : '다시 열기'}
                              </button>
                            )}
                            {!sub || sub.pages.length === 0 ? (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => startUploadForStudent(st.id)}
                              >
                                <Camera size={13} /> 시험지 올리기
                              </button>
                            ) : (
                              <button
                                id={`run-analysis-${st.id}`}
                                type="button"
                                className={`btn btn-sm sms-ai-run-btn ${analyzed ? 'btn-secondary' : 'btn-primary'}`}
                                onClick={() => handleRunAnalysis(st.id)}
                                disabled={runningAnalysisId === st.id}
                              >
                                {runningAnalysisId === st.id ? (
                                  <>
                                    <RefreshCw size={13} className="spin" /> 분석 중…
                                  </>
                                ) : (
                                  <>
                                    <Sparkles size={13} /> {analyzed ? '다시 분석' : '풀이 분석'}
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        </div>

                        {sub && hasWarning && (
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
                            <span>{sub.handwritingWarningReason || '이름 확인이 필요합니다.'}</span>
                          </div>
                        )}

                        {sub && sub.pages.length > 0 && editing && (
                          <div className="stack-sm analysis-edit-box">
                            {editing.map((a, idx) => {
                              const q = activeExam.questions.find(
                                (qq) => qq.questionNumber === a.questionNumber
                              );
                              return (
                                <div key={a.questionNumber} className="analysis-edit-row">
                                  <div className="row" style={{ gap: 6, alignItems: 'center' }}>
                                    <span className="tabular" style={{ fontWeight: 700, minWidth: 34 }}>
                                      {a.questionNumber}번
                                    </span>
                                    <span style={{ fontSize: 12.5, color: 'var(--text-3)', flex: 1, minWidth: 0 }}>
                                      {q?.unitName || '단원 정보 없음'}
                                    </span>
                                    <select
                                      className="select input-sm"
                                      style={{ width: 110 }}
                                      aria-label={`${a.questionNumber}번 오답 유형`}
                                      value={a.errorType}
                                      onChange={(e) =>
                                        updateAnalysisRow(st.id, idx, {
                                          errorType: e.target.value as ErrorHabitType,
                                        })
                                      }
                                    >
                                      {ERROR_TYPE_OPTIONS.map((opt) => (
                                        <option key={opt} value={opt}>
                                          {opt}
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      className="btn btn-ghost btn-icon"
                                      aria-label={`${a.questionNumber}번 분석 삭제`}
                                      onClick={() => removeAnalysisRow(st.id, idx)}
                                    >
                                      <Trash2 size={14} />
                                    </button>
                                  </div>
                                  <input
                                    className="input input-sm"
                                    aria-label={`${a.questionNumber}번 원인 설명`}
                                    placeholder="원인·보완 포인트"
                                    value={a.causeSummary}
                                    onChange={(e) =>
                                      updateAnalysisRow(st.id, idx, { causeSummary: e.target.value })
                                    }
                                  />
                                </div>
                              );
                            })}
                            <div className="row" style={{ justifyContent: 'flex-end', gap: 6 }}>
                              <button
                                id={`cancel-analysis-${st.id}`}
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() =>
                                  setEditingAnalyses((prev) => {
                                    const next = { ...prev };
                                    delete next[st.id];
                                    return next;
                                  })
                                }
                              >
                                취소
                              </button>
                              <button
                                id={`save-analysis-${st.id}`}
                                type="button"
                                className="btn btn-primary btn-sm"
                                onClick={() => handleSaveAnalysis(st.id)}
                                disabled={savingAnalysisId === st.id || editing.length === 0}
                              >
                                <Save size={13} />{' '}
                                {savingAnalysisId === st.id ? '저장 중…' : '분석 저장'}
                              </button>
                            </div>
                          </div>
                        )}

                        {sub && sub.pages.length > 0 && !editing && analyzed && (
                          <div className="stack-sm">
                            {analyses.length > 0 ? (
                              <div>
                                <div
                                  style={{
                                    fontSize: 12.5,
                                    fontWeight: 700,
                                    color: 'var(--text-2)',
                                    marginBottom: 4,
                                  }}
                                >
                                  틀린 문항 {analyses.filter((a) => !a.isCorrect).length}개
                                </div>
                                {analyses.map((a) => {
                                  const qstat = questionStatByNumber.get(a.questionNumber);
                                  return (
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
                                        {a.studentAnswer ? (
                                          <span style={{ color: 'var(--text-3)' }}>
                                            {' '}
                                            · 답 {a.studentAnswer}
                                          </span>
                                        ) : null}
                                      </span>
                                      {!a.isCorrect && qstat && (
                                        <span
                                          className="row"
                                          style={{ gap: 5, flexShrink: 0, alignItems: 'center' }}
                                        >
                                          {qstat.difficultyLabel && (
                                            <span className={difficultyPillClass(qstat.difficultyLabel)}>
                                              {qstat.difficultyLabel}
                                            </span>
                                          )}
                                          <span className="qrate-inline tabular">
                                            반 정답률{' '}
                                            {qstat.correctRate === null
                                              ? '채점 전'
                                              : `${qstat.correctRate}% (${qstat.correctCount}/${qstat.gradedCount})`}
                                          </span>
                                        </span>
                                      )}
                                    </div>
                                  );
                                })}
                                {weakUnits.length > 0 && (
                                  <div className="weak-unit-row">
                                    <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-3)' }}>
                                      취약 단원
                                    </span>
                                    {weakUnits.map((w) => (
                                      <span key={w.unitName} className="pill pill-blue">
                                        {w.unitName} · {w.count}문항
                                      </span>
                                    ))}
                                  </div>
                                )}
                                <div className="row" style={{ justifyContent: 'flex-end', marginTop: 6 }}>
                                  <button
                                    id={`edit-analysis-${st.id}`}
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    onClick={() => startEditAnalysis(st.id, analyses)}
                                  >
                                    <Pencil size={12} /> 분석 수정
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div style={{ fontSize: 13, color: 'var(--green)', fontWeight: 600 }}>
                                틀린 문항이 없습니다 · 전 문항 정답
                              </div>
                            )}
                          </div>
                        )}

                        {sub && sub.pages.length > 0 && !editing && !analyzed && (
                          <div style={{ fontSize: 12.5, color: 'var(--text-3)' }}>
                            아직 풀이 분석을 하지 않았습니다.
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
            </div>
          </div>
        ))}

      {/* ==================== ③ 문자 (시험 유무와 무관하게 독립 동작) ==================== */}
      {section === 'sms' && (
        <div className="stack-md">
          {onOpenSettings && (
            <div className="sms-settings-row">
              <button
                id="open-sms-settings-btn"
                type="button"
                className="sms-settings-link"
                onClick={onOpenSettings}
              >
                문자 설정 →
              </button>
            </div>
          )}
          {/* 주차별 수업 전달사항 */}
          <div className="card card-pad stack-md">
            <div className="row-between">
              <div>
                <h3 className="card-title">이번 수업 전달사항</h3>
                <p className="card-sub">{selectedWeekLabel}</p>
              </div>
              {lessonStatus === 'saved' && (
                <span id="lesson-saved-flag" className="saved-flag">
                  <Check size={13} /> 저장됨
                </span>
              )}
              {lessonStatus === 'saving' && <span className="dirty-flag">저장 중…</span>}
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
                  placeholder={
                    defaultHomework.trim()
                      ? `비워 두면 기본 문구: ${defaultHomework.trim()}`
                      : '워크북 p.42~48 오답 포함'
                  }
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

            {/* 기본 숙제 문구 — 접어 둔 보조 입력 */}
            <details className="fold" id="default-homework-box">
              <summary>
                <span className="fold-summary-main">
                  기본 숙제 문구
                  {defaultHomework.trim() ? (
                    <span className="fold-hint">· {defaultHomework.trim()}</span>
                  ) : null}
                </span>
                <ChevronDown size={15} className="fold-chevron" />
              </summary>
              <div className="fold-body">
                <div
                  className="row"
                  style={{ alignItems: 'flex-end', gap: 10, flexWrap: 'wrap' }}
                >
                  <label className="field" style={{ flex: '1 1 240px' }}>
                    <span className="field-label">기본 숙제 문구</span>
                    <input
                      id="default-homework-input"
                      className="input"
                      placeholder="예: 미적분 워크북 p.64~71 (오답 재풀이 포함)"
                      value={defaultHomework}
                      onChange={(e) => updateDefaultHomework(e.target.value)}
                      onBlur={() => {
                        if (defaultHomeworkTimer.current) clearTimeout(defaultHomeworkTimer.current);
                        void persistDefaultHomework();
                      }}
                    />
                  </label>
                  <div className="default-homework-status">
                    {defaultHomeworkStatus === 'saved' && (
                      <span id="default-homework-saved-flag" className="saved-flag">
                        <Check size={13} /> 저장됨
                      </span>
                    )}
                    {defaultHomeworkStatus === 'saving' && <span className="dirty-flag">저장 중…</span>}
                    <button
                      id="default-homework-save-btn"
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        if (defaultHomeworkTimer.current) clearTimeout(defaultHomeworkTimer.current);
                        void persistDefaultHomework();
                      }}
                      disabled={defaultHomeworkStatus === 'saving'}
                    >
                      <Save size={13} /> 기본 문구 저장
                    </button>
                  </div>
                </div>
              </div>
            </details>
          </div>

          {/* 보조 안내 — 접이식 (기본 접힘) */}
          <div className="fold-stack">
            <details className="fold" id="sms-exam-link-banner">
              <summary>
                <span className="fold-summary-main">
                  <Info size={14} />
                  {activeExam
                    ? `시험 연동 안내 · ${activeExam.title} 연결됨`
                    : '시험 연동 안내 · 이번 주차 시험 없음'}
                </span>
                <ChevronDown size={15} className="fold-chevron" />
              </summary>
              <div className="fold-body">
                {activeExam ? (
                  <span>
                    이번 주차 시험 <strong>{activeExam.title}</strong>이(가) 등록되어 있습니다. 시험지를 올려 풀이 분석까지
                    마치면 점수·오답 분석이 문자에 자동으로 합쳐집니다.
                  </span>
                ) : (
                  <span>
                    이번 주차에는 등록된 시험이 없습니다. 오늘 진도·숙제·전달사항과 개별 메모만으로 수업 안내
                    문자를 만들 수 있습니다.
                  </span>
                )}
              </div>
            </details>

            <details className="fold" id="sms-iphone-help">
              <summary id="sms-iphone-help-toggle">
                <span className="fold-summary-main">
                  <HelpCircle size={14} />
                  아이폰 문자 발송 도움말
                </span>
                <ChevronDown size={15} className="fold-chevron" />
              </summary>
              <div className="fold-body" id="sms-iphone-help-panel">
                <div>
                  <strong>&lsquo;전송 안 됨&rsquo;(RCS)이 뜰 때</strong> — 설정 &gt; 앱 &gt; 메시지 &gt;{' '}
                  <b>RCS 메시지 끄기</b>
                </div>
                <div>
                  <strong>보내는 주소가 이메일로 뜰 때</strong> — 설정 &gt; 앱 &gt; 메시지 &gt; 발신 및 수신 &gt;{' '}
                  &lsquo;새로운 대화 시작&rsquo;에서 <b>본인 전화번호 선택</b>
                </div>
              </div>
            </details>
          </div>

          {/* 전체 문자 일괄 만들기 */}
          {smsStudents.length > 0 && (
            <div className="card card-pad stack-sm bulk-sms-card" id="bulk-sms-card">
              <div className="row-between bulk-sms-head">
                <div style={{ minWidth: 0 }}>
                  <h3 className="card-title">문자 일괄 만들기</h3>
                  <p className="card-sub" style={{ marginBottom: 0 }}>
                    {selectedWeekLabel} · 대상 <strong className="tabular" style={{ color: 'var(--text-2)' }}>{smsStudents.length}명</strong>
                    {' '}· 생성 {bulkGeneratedCount}명 · 미생성 {bulkMissingStudents.length}명
                  </p>
                </div>

                {!bulkRunning && !confirmBulkAll && (
                  <div className="row bulk-sms-actions" style={{ gap: 6, flexShrink: 0 }}>
                    {bulkMissingStudents.length > 0 ? (
                      <>
                        <button
                          id="bulk-sms-generate-btn"
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => handleBulkGenerateSms('missing')}
                          disabled={singleGenerateRunning}
                        >
                          <Sparkles size={13} /> 미생성 일괄 만들기 ({bulkMissingStudents.length}명)
                        </button>
                        {bulkGeneratedCount > 0 && (
                          <button
                            id="bulk-sms-regenerate-all-btn"
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => setConfirmBulkAll(true)}
                            disabled={singleGenerateRunning}
                          >
                            <RefreshCw size={13} /> 전체 다시 만들기 ({smsStudents.length}명)
                          </button>
                        )}
                      </>
                    ) : (
                      <button
                        id="bulk-sms-generate-btn"
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => setConfirmBulkAll(true)}
                        disabled={singleGenerateRunning}
                      >
                        <RefreshCw size={13} /> 전체 다시 만들기 ({smsStudents.length}명)
                      </button>
                    )}
                  </div>
                )}
              </div>

              {bulkRunning && bulkProgress && (
                <div className="bulk-sms-status" id="bulk-sms-progress" aria-live="polite">
                  <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <RefreshCw size={13} className="spin" style={{ color: 'var(--blue)' }} />
                    <span id="bulk-sms-progress-text" className="tabular" style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
                      일괄 생성 중 {bulkProgress.current}/{bulkProgress.total}명…
                    </span>
                    <span style={{ fontSize: 12.5, color: 'var(--text-3)' }}>{bulkProgress.name}</span>
                  </div>
                  <div
                    className="bulk-progress-track"
                    role="progressbar"
                    aria-label="일괄 문자 생성 진행률"
                    aria-valuemin={0}
                    aria-valuemax={bulkProgress.total}
                    aria-valuenow={bulkProgress.current}
                  >
                    <div
                      className="bulk-progress-fill"
                      style={{
                        width: `${Math.round((bulkProgress.current / bulkProgress.total) * 100)}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {!bulkRunning && confirmBulkAll && (
                <div className="bulk-sms-status bulk-sms-confirm" id="bulk-sms-confirm">
                  <span style={{ fontSize: 12.5, color: 'var(--text-2)', lineHeight: 1.5 }}>
                    대상 {smsStudents.length}명의 문자를 새로 다시 만듭니다. 이미 만들어 직접 고친 초안도
                    덮어써집니다.
                  </span>
                  <div className="row" style={{ gap: 6, flexShrink: 0 }}>
                    <button
                      id="bulk-sms-confirm-cancel-btn"
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => setConfirmBulkAll(false)}
                    >
                      취소
                    </button>
                    <button
                      id="bulk-sms-confirm-btn"
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => handleBulkGenerateSms('all')}
                    >
                      <RefreshCw size={13} /> 전체 다시 만들기
                    </button>
                  </div>
                </div>
              )}

              {!bulkRunning && bulkResult && (
                <div className="bulk-sms-status" id="bulk-sms-result" aria-live="polite">
                  {bulkResult.failedNames.length === 0 ? (
                    <span className="saved-flag" style={{ fontSize: 12.5 }}>
                      <CheckCircle2 size={13} /> 생성 완료 {bulkResult.succeeded}/{bulkResult.total}명
                    </span>
                  ) : (
                    <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--amber)', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <AlertTriangle size={13} /> 생성 완료 {bulkResult.succeeded}/{bulkResult.total}명 ·{' '}
                      {bulkResult.failedNames.length}명 실패 ({bulkResult.failedNames.join(', ')})
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="row-between" style={{ alignItems: 'center' }}>
            <p className="page-sub" style={{ margin: 0, fontSize: 13.5 }}>
              {activeExam && (
                <>
                  반 평균{' '}
                  <strong className="tabular" style={{ color: 'var(--text)' }}>
                    {classAverage}점
                  </strong>
                  <span style={{ margin: '0 6px', color: 'var(--border-strong)' }}>·</span>
                </>
              )}
              문자 미발송{' '}
              <strong className="tabular" style={{ color: 'var(--text)' }}>
                {weekMessageStats.unsent}명
              </strong>
              <span style={{ color: 'var(--text-3)' }}>
                {' '}· 보냄 확인 {weekMessageStats.sent}명
              </span>
            </p>
            <div className="row" style={{ gap: 6 }}>
              {filterOnlyUnsent && <span className="pill pill-amber">문자 미발송만</span>}
              {filterOnlyUnsent && (
                <button type="button" className="btn btn-secondary btn-sm" onClick={onClearFilters}>
                  전체 보기
                </button>
              )}
            </div>
          </div>

          {students.length === 0 ? (
            <div className="card empty">
              <span className="empty-icon">
                <FileText size={20} />
              </span>
              <div className="empty-title">등록된 명단이 없습니다</div>
              <p className="empty-desc">학생 DB에서 명단을 먼저 등록해 주세요.</p>
            </div>
          ) : smsStudents.length === 0 ? (
            <div className="card empty">
              <div className="empty-title">조건에 맞는 대상이 없습니다</div>
              <button type="button" className="btn btn-secondary" onClick={onClearFilters}>
                전체 보기
              </button>
            </div>
          ) : (
            <div className="list-card" id="sms-student-list">
              {smsStudents.map((st) => {
              const sub = examSubmissions.find((s) => s.studentId === st.id);
              const msg = findWeekMessage(st.id, sub);
              const draftText = draftEdits[st.id] ?? msg?.draftText ?? '';
              const examLinked = Boolean(sub && (sub.analyses.length > 0 || sub.score !== null));
              const hasSheets = Boolean(sub && sub.pages.length > 0);
              const analyzedSub = hasSheets && isAnalyzedSubmission(sub);
              const hasHold = sub?.analyses.some(
                (a) => a.status === 'HOLD_ILLEGIBLE' || a.errorType === '판독 보류'
              );
              const isDirty =
                draftEdits[st.id] !== undefined && draftEdits[st.id] !== (msg?.draftText ?? '');
              const memo1 =
                weeklyMemos.find((m) => m.studentId === st.id && m.weekKey === selectedWeekKey)?.memo1 ||
                '';
              const weakUnits = examLinked ? getWeakUnits(activeExam, sub?.analyses ?? []) : [];

              return (
                <div key={st.id} className="list-item stack-md" data-student-card={st.id}>
                  <div className="list-item-head">
                    <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 15, fontWeight: 700 }}>{st.name}</span>
                      {sub?.score !== null && sub?.score !== undefined && (
                        <span
                          className="tabular"
                          style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text-strong)' }}
                        >
                          {sub.score}점
                        </span>
                      )}
                      <span className="tabular" style={{ fontSize: 12.5, color: 'var(--text-3)' }}>
                        {st.parentPhone || '연락처 없음'}
                      </span>
                      {hasSheets && <span className="pill tabular">{sub!.pages.length}장</span>}
                      {msg?.sentConfirmed ? (
                        <span className="pill pill-green">
                          <CheckCircle2 size={12} /> 보냄 확인
                        </span>
                      ) : (
                        <span className="pill">미발송</span>
                      )}
                      {examLinked ? (
                        <span className="pill pill-blue">
                          <Link2 size={12} /> 시험 결과 연동
                        </span>
                      ) : activeExam && hasSheets ? (
                        <span className="pill">분석 전</span>
                      ) : activeExam ? (
                        <span className="pill">시험지 미제출</span>
                      ) : null}
                      {hasHold && (
                        <span className="pill pill-red">
                          <ShieldAlert size={12} /> 판독 보류
                        </span>
                      )}
                    </div>

                    <div className="row sms-row-actions" style={{ gap: 6 }}>
                      {hasSheets && (
                        <button
                          id={`sms-run-analysis-${st.id}`}
                          type="button"
                          data-run-analysis={st.id}
                          className={`btn btn-sm ${analyzedSub ? 'btn-secondary' : 'btn-primary'}`}
                          onClick={() => handleRunAnalysis(st.id)}
                          disabled={runningAnalysisId === st.id || bulkRunning}
                        >
                          {runningAnalysisId === st.id ? (
                            <>
                              <RefreshCw size={13} className="spin" /> 분석 중…
                            </>
                          ) : (
                            <>
                              <Sparkles size={13} /> {analyzedSub ? '다시 분석' : '풀이 분석'}
                            </>
                          )}
                        </button>
                      )}
                      {!hasSheets && activeExam && (
                        <button
                          id={`sms-upload-sheet-${st.id}`}
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => startUploadForStudent(st.id)}
                          disabled={bulkRunning}
                        >
                          <Camera size={13} /> 시험지 올리기
                        </button>
                      )}
                      <button
                        id={`generate-sms-${st.id}`}
                        type="button"
                        className={`btn btn-sm sms-ai-run-btn ${
                          hasSheets && !analyzedSub ? 'btn-secondary' : 'btn-primary'
                        }`}
                        onClick={() => handleGenerateSms(st.id)}
                        disabled={bulkRunning || runningStudentId === st.id}
                      >
                        {runningStudentId === st.id ? (
                          <>
                            <RefreshCw size={13} className="spin" /> 생성 중…
                          </>
                        ) : (
                          <>
                            <Sparkles size={13} /> {msg ? '다시 만들기' : '문자 만들기'}
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  <div className="stack-md">
                    {examLinked && sub && (
                      <div className="linked-box">
                        <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-2)' }}>
                          시험 결과 자동 연결 · {activeExam?.title}
                        </div>
                        <div style={{ fontSize: 13, color: 'var(--text-2)' }}>
                          {sub.score !== null ? `${sub.score}점` : '점수 미계산'}
                          {sub.analyses.filter((a) => !a.isCorrect).length > 0
                            ? ` · 틀린 문항 ${sub.analyses.filter((a) => !a.isCorrect).length}개`
                            : sub.score !== null && sub.score >= sub.totalScore
                              ? ' · 전 문항 정답'
                              : ''}
                        </div>
                        {sub.analyses.filter((a) => !a.isCorrect).length > 0 && (
                          <div style={{ fontSize: 12.5, color: 'var(--text-2)' }}>
                            {sub.analyses
                              .filter((a) => !a.isCorrect)
                              .slice(0, 3)
                              .map((a) => `${a.questionNumber}번 ${a.errorType}`)
                              .join(' · ')}
                            {sub.analyses.filter((a) => !a.isCorrect).length > 3
                              ? ` 외 ${sub.analyses.filter((a) => !a.isCorrect).length - 3}개`
                              : ''}
                          </div>
                        )}
                        {weakUnits.length > 0 && (
                          <div className="weak-unit-row" style={{ marginTop: 2 }}>
                            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-3)' }}>
                              취약 단원
                            </span>
                            {weakUnits.map((w) => (
                              <span key={w.unitName} className="pill pill-blue">
                                {w.unitName} · {w.count}문항
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="memo-ref-line">
                      메모1:{' '}
                      {memo1 ? (
                        <span style={{ color: 'var(--text-2)' }}>{memo1}</span>
                      ) : (
                        <span style={{ color: 'var(--text-4)' }}>
                          이번 주차 메모1 없음
                        </span>
                      )}
                    </div>

                    <div>
                      <div className="row-between" style={{ marginBottom: 6 }}>
                        <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-2)' }}>
                          문자 초안
                        </span>
                        {isDirty && (
                          <button
                            id={`save-draft-${st.id}`}
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleSaveDraft(st.id, sub, draftText)}
                            disabled={savingMsgId === st.id}
                          >
                            <Save size={12} /> {savingMsgId === st.id ? '저장 중…' : '초안 저장'}
                          </button>
                        )}
                      </div>
                      <AutoGrowTextarea
                        id={`draft-textarea-${st.id}`}
                        value={draftText}
                        onChange={(v) => setDraftEdits((prev) => ({ ...prev, [st.id]: v }))}
                        placeholder="'문자 생성'을 누르면 강사님 말투로 문자 초안이 만들어집니다."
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

                      <button
                        id={`confirm-sent-${st.id}`}
                        type="button"
                        className={`btn btn-sm ${msg?.sentConfirmed ? 'btn-success' : 'btn-primary'}`}
                        onClick={() => handleConfirmSent(st.id, sub, !msg?.sentConfirmed)}
                        disabled={!msg && !draftText.trim()}
                      >
                        <Check size={14} /> {msg?.sentConfirmed ? '보냄 확인됨' : '보냄 확인'}
                      </button>
                    </div>
                  </div>
                </div>
              );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
