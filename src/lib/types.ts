export type SubjectPreset = 'math' | 'english' | 'korean';

export type QuestionDifficulty = '하' | '중' | '상' | '최상';

export type ErrorHabitType = '계산 실수' | '개념 부족' | '백지' | '판독 보류' | '정답';

export type AnalysisStatus = 'ANALYZED' | 'HOLD_ILLEGIBLE';

export interface SmsOptions {
  includeScore: boolean;
  includeWrongItems: boolean;
  includeNextHomework: boolean;
  includeEncouragement: boolean;
  includeClassAverage: boolean;
}

export interface TeacherSettings {
  subjectPreset: SubjectPreset;
  toneSamples: string[];
  smsOptions: SmsOptions;
  defaultNextHomework: string;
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
  /** 로컬 폴백 전용 데이터 URL (Supabase 모드에서는 비어 있고 60초 Signed URL 사용) */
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
  submissionId: string;
  studentId: string;
  examId: string;
  draftText: string;
  sentConfirmed: boolean;
  sentConfirmedAt: string | null;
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
  scoreHistory: WeeklyScoreRecord[];
}
