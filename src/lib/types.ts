/** 시험지 사진 업로드·분석 최대 장수 (학생 1명·시험 1개 기준) */
export const MAX_EXAM_SHEET_PAGES = 15;

export type SubjectPreset = string;

export const SUBJECT_PRESETS: Array<{ id: string; label: string }> = [
  { id: 'korean', label: '국어' },
  { id: 'math', label: '수학' },
  { id: 'english', label: '영어' },
  { id: 'history', label: '한국사' },
  { id: 'social', label: '사회' },
  { id: 'science', label: '과학' },
  { id: 'essay', label: '논술' },
];

export function getSubjectLabel(subject: string | null | undefined): string {
  if (!subject) return '과목';
  const preset = SUBJECT_PRESETS.find((p) => p.id === subject);
  return preset ? preset.label : subject;
}

export type QuestionDifficulty = '하' | '중' | '상' | '최상';

/** 반 정답률 4구간 임계값 [t1, t2, t3] (0~100 정수, t1 < t2 < t3, 최소 5% 간격) — 기본 [30, 50, 70] */
export type DifficultyThresholds = [number, number, number];

export type ErrorHabitType = '계산 실수' | '개념 부족' | '백지' | '판독 보류' | '정답';

export type AnalysisStatus = 'ANALYZED' | 'HOLD_ILLEGIBLE';

export interface SmsOptions {
  includeScore: boolean;
  includeWrongItems: boolean;
  includeNextHomework: boolean;
  /** @deprecated 실무체 고정 — 기존 데이터 호환용으로만 유지 */
  includeEncouragement: boolean;
  includeClassAverage: boolean;
  /** 반 전체 분석 문단 포함 (기본 true) */
  includeClassAnalysis: boolean;
  /** 개인화 분석 문단 포함 (기본 true) */
  includePersonalAnalysis: boolean;
  /** 이전 주차 흐름 포함 (기본 true) */
  includePreviousHistory: boolean;
  /** 개별 메모(메모1) 포함 (기본 true) */
  includeMemo1: boolean;
}

export interface TeacherSettings {
  subjectPreset: SubjectPreset;
  /** @deprecated 실무체 고정 — 기존 데이터 호환용으로만 유지 */
  toneSamples: string[];
  smsOptions: SmsOptions;
  /** 기본 숙제 문구 — 설정 '고정 숙제'와 같은 필드 */
  defaultNextHomework: string;
  /** 문자 첫 줄에 표기할 학원명 (비우면 생략) */
  academyName: string;
  /** 문자 첫 줄 끝에 표기할 강사명 (비우면 생략) */
  instructorName: string;
  /** 매주 문자 끝에 붙일 고정 전달사항 (비우면 생략) */
  defaultNotice: string;
  /** 반 정답률 4구간 임계값 (기존 sms_options JSON 안에 함께 저장 — DB 스키마 변경 없음) */
  difficultyThresholds: DifficultyThresholds;
  updatedAt: string;
}

export interface ClassRoom {
  id: string;
  name: string;
  subject: SubjectPreset;
  scheduleNote: string;
  createdAt: string;
}

/**
 * 일반 학생 정보 (메모1 공개·문자 반영용만 포함)
 * 메모2(강사 비공개)는 이 타입과 일반 학생 API 응답에 절대 포함하지 않습니다.
 */
export interface Student {
  id: string;
  classId: string;
  name: string;
  parentPhone: string;
  publicMemo: string; // 메모1: 공개·문자 반영용
  createdAt: string;
  updatedAt: string;
}

export interface ExamQuestion {
  questionNumber: number;
  unitName: string;
  difficulty: QuestionDifficulty;
  correctAnswer: string;
  points: number;
  solutionTrapSummary: string; // AI 재작성 핵심 풀이/함정 요약
}

export interface Exam {
  id: string;
  classId: string;
  title: string;
  examDate: string; // YYYY-MM-DD
  weekKey: string; // YYYY-MM-W#
  weekLabel: string; // 예: 2026년 12월 4주차
  nextHomework: string;
  /** 오늘 진도 (학부모 문자 반영) */
  lessonProgress: string;
  /** 오늘 숙제 (학부모 문자 반영) */
  lessonHomework: string;
  /** 그외 전달사항 (학부모 문자 반영) */
  lessonNotes: string;
  pdfDiscardedAt: string | null;
  questions: ExamQuestion[];
  createdAt: string;
}

export interface SubmissionPage {
  id: string;
  submissionId: string;
  pageNumber: number;
  storagePath: string;
  widthPx: number;
  heightPx: number;
  sizeBytes: number;
  uploadedAt: string;
  retentionExpiresAt: string; // 기본 1년 보관
  /** 로컬 폴백 전용 데이터 URL (Supabase 모드에서는 비어 있고 서명 URL 사용) */
  fallbackDataUrl?: string;
}

export interface QuestionAnalysis {
  questionNumber: number;
  studentAnswer: string;
  isCorrect: boolean;
  errorType: ErrorHabitType;
  causeSummary: string;
  status: AnalysisStatus;
}

export interface ExamSubmission {
  id: string;
  examId: string;
  studentId: string;
  score: number | null;
  totalScore: number;
  frontNameVerified: boolean;
  nameCropMasked: boolean;
  handwritingWarning: boolean;
  handwritingWarningReason: string;
  warningResolved: boolean;
  pages: SubmissionPage[];
  analyses: QuestionAnalysis[];
  updatedAt: string;
}

export interface ParentMessage {
  id: string;
  /** 시험 제출과 연결된 문자면 제출 id, 시험 없이 주차 기준으로 만든 문자면 null */
  submissionId: string | null;
  studentId: string;
  /** 시험 제출과 연결된 문자면 시험 id, 시험 없이 주차 기준으로 만든 문자면 null */
  examId: string | null;
  /** 주차 기준 문자에 항상 기록되는 반 id (기존 시험 문자에도 백필됨) */
  classId: string | null;
  /** 주차 키 (예: 2026-12-W5) */
  weekKey: string;
  draftText: string;
  sentConfirmed: boolean;
  sentConfirmedAt: string | null;
  updatedAt: string;
}

/** 시험이 없는 주차에도 주차별로 저장하는 수업 전달사항 (오늘 진도 · 오늘 숙제 · 전달사항) */
export interface WeekLessonNotes {
  id: string;
  classId: string;
  weekKey: string;
  weekLabel: string;
  lessonProgress: string;
  lessonHomework: string;
  lessonNotes: string;
  updatedAt: string;
}

/** 주차별 메모1 (공개·문자 반영용) — 학생 DB·문자 생성 공용 */
export interface WeeklyMemo {
  id: string;
  studentId: string;
  weekKey: string;
  weekLabel: string;
  memo1: string;
  updatedAt: string;
}

/** 주차별 메모2 (강사 비공개) — 물리 분리 저장소, 전용 API/서버 내부에서만 사용 */
export interface WeeklyPrivateMemoRecord {
  studentId: string;
  weekKey: string;
  weekLabel: string;
  memo2: string;
  updatedAt: string;
}

export interface WeeklyScoreRecord {
  id: string;
  studentId: string;
  classId: string;
  weekKey: string;
  weekLabel: string;
  examTitle: string;
  score: number;
  classAverage: number;
  recordedAt: string;
}

export interface StorageRuntimeStatus {
  mode: 'supabase' | 'local-fallback';
  supabaseConfigured: boolean;
  geminiConfigured: boolean;
  /** 답안지 사진 저장소로 Cloudflare R2 비공개 버킷이 설정돼 있는지 */
  r2Configured: boolean;
  teacherEmail: string;
}

export interface WorkspaceSnapshot {
  runtime: StorageRuntimeStatus;
  settings: TeacherSettings;
  classes: ClassRoom[];
  students: Student[];
  exams: Exam[];
  submissions: ExamSubmission[];
  messages: ParentMessage[];
  weekLessonNotes: WeekLessonNotes[];
  /** 주차별 메모1만 포함 (메모2는 스냅샷에 절대 포함하지 않음) */
  weeklyMemos: WeeklyMemo[];
  scoreHistory: WeeklyScoreRecord[];
}
