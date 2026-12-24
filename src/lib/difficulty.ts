import { DifficultyThresholds, Exam, ExamQuestion, ExamSubmission, QuestionDifficulty } from './types';

/**
 * 반 정답률(%) 기준 4구간 난이도 분류 — 순수 함수 모음 (클라이언트·서버 공용, LLM 호출 없음)
 *
 *   최상(고난도) : 0% ~ t1%          → 반 전체가 많이 틀린 어려운 문항 (학생 탓 X, 다음 수업 전체 해설)
 *   상           : (t1+1)% ~ t2%     → 정답률이 낮은 편인 문항 (풀이 과정 다시 확인)
 *   중           : (t2+1)% ~ t3%     → 헷갈리기 쉬운 유형 (유사 문항 보강)
 *   하(기본)     : (t3+1)% ~ 100%    → 반 대부분이 맞힌 기본 문항인데 오답 → 개별 보강 포인트
 */

export const MIN_THRESHOLD_GAP = 5;

export const DEFAULT_DIFFICULTY_THRESHOLDS: DifficultyThresholds = [30, 50, 70];

export const DIFFICULTY_BUCKETS: QuestionDifficulty[] = ['최상', '상', '중', '하'];

export const DIFFICULTY_SHORT_DESC: Record<QuestionDifficulty, string> = {
  최상: '반 전체가 많이 틀린 어려운 문항',
  상: '정답률이 낮은 편인 문항',
  중: '헷갈리기 쉬운 유형',
  하: '반 대부분이 맞힌 기본 문항',
};

function clampInt(value: number, min: number, max: number): number {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

/** 어떤 입력이든 항상 t1 < t2 < t3 (최소 5% 간격), 0~100 정수 3개로 정규화 */
export function normalizeThresholds(raw: unknown): DifficultyThresholds {
  if (!Array.isArray(raw) || raw.length < 3) return [...DEFAULT_DIFFICULTY_THRESHOLDS];
  const a0 = clampInt(Number(raw[0]), 0, 100);
  const b0 = clampInt(Number(raw[1]), 0, 100);
  const c0 = clampInt(Number(raw[2]), 0, 100);

  let a = a0;
  let b = Math.max(b0, a + MIN_THRESHOLD_GAP);
  let c = Math.max(c0, b + MIN_THRESHOLD_GAP);

  if (c > 100) {
    c = 100;
    b = Math.min(b, c - MIN_THRESHOLD_GAP);
    a = Math.min(a, b - MIN_THRESHOLD_GAP);
  }
  if (a < 0) {
    a = 0;
    b = Math.max(b, a + MIN_THRESHOLD_GAP);
    c = Math.max(c, b + MIN_THRESHOLD_GAP);
  }
  return [a, b, c];
}

export function isDefaultThresholds(raw: unknown): boolean {
  const t = normalizeThresholds(raw);
  return t.every((v, i) => v === DEFAULT_DIFFICULTY_THRESHOLDS[i]);
}

/** idx(0=t1, 1=t2, 2=t3) 핸들을 옮길 때 이웃과 최소 5% 간격을 지키도록 값을 자름 */
export function clampThresholdAt(
  current: DifficultyThresholds,
  idx: 0 | 1 | 2,
  value: number
): DifficultyThresholds {
  const t = normalizeThresholds(current);
  const next: DifficultyThresholds = [...t] as DifficultyThresholds;
  const min = idx === 0 ? 0 : t[idx - 1] + MIN_THRESHOLD_GAP;
  const max = idx === 2 ? 100 : t[idx + 1] - MIN_THRESHOLD_GAP;
  next[idx] = clampInt(value, min, Math.max(min, max));
  return next;
}

/** 슬라이더 하나의 허용 범위(min/max) — 이웃 임계값 기준 */
export function getThresholdBounds(
  current: DifficultyThresholds,
  idx: 0 | 1 | 2
): { min: number; max: number } {
  const t = normalizeThresholds(current);
  const min = idx === 0 ? 0 : t[idx - 1] + MIN_THRESHOLD_GAP;
  const max = idx === 2 ? 100 : t[idx + 1] - MIN_THRESHOLD_GAP;
  return { min, max: Math.max(min, max) };
}

/** 4구간 각각의 백분율 폭과 정답률 범위(표시용) */
export function getDifficultySegments(
  raw: DifficultyThresholds
): Array<{ label: QuestionDifficulty; widthPct: number; minRate: number; maxRate: number }> {
  const [t1, t2, t3] = normalizeThresholds(raw);
  const segments: Array<{ label: QuestionDifficulty; minRate: number; maxRate: number }> = [
    { label: '최상', minRate: 0, maxRate: t1 },
    { label: '상', minRate: t1 + 1, maxRate: t2 },
    { label: '중', minRate: t2 + 1, maxRate: t3 },
    { label: '하', minRate: t3 + 1, maxRate: 100 },
  ];
  return segments.map((s) => ({
    ...s,
    widthPct: Math.max(0, s.maxRate - s.minRate + 1),
  }));
}

/** 반 정답률(0~100 정수) → 난이도 라벨. 채점 전(null)이면 null */
export function classifyCorrectRate(
  rate: number | null | undefined,
  raw: DifficultyThresholds
): QuestionDifficulty | null {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return null;
  const [t1, t2, t3] = normalizeThresholds(raw);
  const r = Math.min(100, Math.max(0, Math.round(rate)));
  if (r <= t1) return '최상';
  if (r <= t2) return '상';
  if (r <= t3) return '중';
  return '하';
}

/** 문항별로 반 전체 채점이 끝난 제출인지 (분석 결과가 있거나 만점 채점된 제출) */
export function isSubmissionGraded(sub: ExamSubmission | undefined | null): boolean {
  if (!sub) return false;
  if (sub.analyses.length > 0) return true;
  return sub.score !== null && sub.score >= sub.totalScore && sub.pages.length > 0;
}

export interface QuestionClassStat {
  question: ExamQuestion;
  questionNumber: number;
  unitName: string;
  /** 채점된 제출 중 오답 수 (판독 보류 제외) */
  wrongCount: number;
  /** 채점된 제출 중 정답 수 */
  correctCount: number;
  /** 채점된 제출 수 = 맞은 수 + 틀린 수 (판독 보류 제외) */
  gradedCount: number;
  /** 판독 보류로 채점에서 제외된 제출 수 */
  pendingCount: number;
  /** 반 정답률(%) = round(맞은 수 / 채점 수 * 100). 채점된 제출이 없으면 null */
  correctRate: number | null;
  /** 오답률(%) = round(틀린 수 / 채점 수 * 100). 채점 전이면 0 */
  wrongRate: number;
  difficultyLabel: QuestionDifficulty | null;
  wrongStudentIds: string[];
}

/**
 * 시험 1개 + 그 시험의 제출 목록으로 문항별 반 정답률·난이도 라벨 계산.
 * - 분석에서 빠진 문항은 정답으로 간주(분석 결과에는 틀린 문항이 기록됨)
 * - 판독 보류는 맞음/틀림 어느 쪽으로도 왜곡하지 않고 분모에서 제외하고 pendingCount로 따로 집계
 * - 채점된 제출이 없는 문항은 0%로 왜곡하지 않고 correctRate=null
 */
export function computeQuestionClassStats(
  exam: Exam | null | undefined,
  submissions: ExamSubmission[],
  rawThresholds?: DifficultyThresholds
): QuestionClassStat[] {
  if (!exam) return [];
  const thresholds = normalizeThresholds(rawThresholds);
  const gradedSubs = submissions.filter((s) => isSubmissionGraded(s));

  return exam.questions.map((q) => {
    let correct = 0;
    let graded = 0;
    let pending = 0;
    const wrongStudentIds: string[] = [];

    for (const sub of gradedSubs) {
      const entry = sub.analyses.find((a) => a.questionNumber === q.questionNumber);
      if (entry) {
        if (entry.status === 'HOLD_ILLEGIBLE' || entry.errorType === '판독 보류') {
          pending += 1;
          continue;
        }
        graded += 1;
        if (entry.isCorrect) {
          correct += 1;
        } else {
          wrongStudentIds.push(sub.studentId);
        }
      } else {
        // 채점이 끝난 제출인데 이 문항이 오답 목록에 없으면 정답
        graded += 1;
        correct += 1;
      }
    }

    const wrongCount = graded - correct;
    const correctRate = graded > 0 ? Math.round((correct / graded) * 100) : null;
    const wrongRate = graded > 0 ? Math.round((wrongCount / graded) * 100) : 0;

    return {
      question: q,
      questionNumber: q.questionNumber,
      unitName: q.unitName,
      wrongCount,
      correctCount: correct,
      gradedCount: graded,
      pendingCount: pending,
      correctRate,
      wrongRate,
      difficultyLabel: classifyCorrectRate(correctRate, thresholds),
      wrongStudentIds,
    };
  });
}

/** 난이도 라벨 pill 클래스 (모노크롬 도트 — 최상은 진한 도트) */
export function difficultyPillClass(label: QuestionDifficulty | null | undefined): string {
  switch (label) {
    case '최상':
      return 'pill pill-blue';
    case '상':
      return 'pill';
    case '중':
      return 'pill';
    case '하':
      return 'pill pill-green';
    default:
      return 'pill';
  }
}
