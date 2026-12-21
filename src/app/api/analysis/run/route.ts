import { NextResponse } from 'next/server';
import { requireVerifiedTeacher, safeReadJson } from '@/lib/api-guard';
import { analyzeSolutionCauses } from '@/lib/gemini';
import {
  getPageImagesBase64,
  getWorkspaceSnapshot,
  upsertSubmissionMeta,
} from '@/lib/store';
import { ErrorHabitType, QuestionAnalysis } from '@/lib/types';

const ERROR_TYPES: ErrorHabitType[] = ['계산 실수', '개념 부족', '백지', '판독 보류', '정답'];

/** AI/클라이언트가 보낸 분석 배열을 허용된 형태로 정리 */
function sanitizeAnalyses(raw: unknown): QuestionAnalysis[] {
  if (!Array.isArray(raw)) return [];
  const out: QuestionAnalysis[] = [];
  const seen = new Set<number>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const qn = Math.round(Number(obj.questionNumber));
    if (!Number.isFinite(qn) || qn <= 0 || seen.has(qn)) continue;
    const errorType = (ERROR_TYPES.includes(String(obj.errorType) as ErrorHabitType)
      ? String(obj.errorType)
      : '개념 부족') as ErrorHabitType;
    const isCorrect = obj.isCorrect === true || errorType === '정답';
    const status = errorType === '판독 보류' || obj.status === 'HOLD_ILLEGIBLE' ? 'HOLD_ILLEGIBLE' : 'ANALYZED';
    seen.add(qn);
    out.push({
      questionNumber: qn,
      studentAnswer: String(obj.studentAnswer ?? '').slice(0, 300),
      isCorrect,
      errorType: isCorrect ? '정답' : errorType,
      causeSummary:
        errorType === '판독 보류' && !obj.causeSummary
          ? '판독 보류 — 강사 직접 확인 필요'
          : String(obj.causeSummary ?? '').slice(0, 500),
      status: isCorrect ? 'ANALYZED' : status,
    });
  }
  return out.sort((a, b) => a.questionNumber - b.questionNumber);
}

function computeScoreFromAnalyses(
  examQuestions: Array<{ questionNumber: number; points: number }>,
  analyses: QuestionAnalysis[],
  fallbackScore: number | null
): number | null {
  if (analyses.length === 0) return fallbackScore;
  const totalPoints = examQuestions.reduce((acc, q) => acc + q.points, 0) || 100;
  const wrongNums = new Set(analyses.filter((a) => !a.isCorrect).map((a) => a.questionNumber));
  const deducted = examQuestions
    .filter((q) => wrongNums.has(q.questionNumber))
    .reduce((acc, q) => acc + q.points, 0);
  return Math.max(0, Math.round((totalPoints - deducted) * 10) / 10);
}

/**
 * 풀이 원인 분석 (문자 생성과 분리된 '분석' 전용 API)
 * - 답안지 사진 + 시험 문항 정보 + 기존 채점 기록을 바탕으로 틀린 문항의 원인을 분석해 저장
 * - 판독 불가 문항은 추측하지 않고 '판독 보류'로 남김
 * - 외부 API 전송 시 학생 실명·전화번호 익명 치환 후 복원, 메모2는 조회하지 않음
 */
export async function POST(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const parsed = await safeReadJson<{ examId?: string; studentId?: string }>(req);
  if (parsed.errorResponse) return parsed.errorResponse;
  const body = parsed.data;

  if (!body.examId || !body.studentId) {
    return NextResponse.json({ error: 'examId와 studentId가 필요합니다.' }, { status: 400 });
  }

  const snapshot = await getWorkspaceSnapshot(session.teacherId, session.email);
  const exam = snapshot.exams.find((e) => e.id === body.examId);
  const student = snapshot.students.find((s) => s.id === body.studentId);

  if (!exam || !student || student.classId !== exam.classId) {
    return NextResponse.json({ error: '시험 또는 학생 정보를 찾을 수 없습니다.' }, { status: 404 });
  }

  const submission = snapshot.submissions.find(
    (s) => s.examId === exam.id && s.studentId === student.id
  );
  if (!submission || submission.pages.length === 0) {
    return NextResponse.json(
      { error: '먼저 시험지 사진을 올려 주세요.' },
      { status: 400 }
    );
  }

  const examClass = snapshot.classes.find((c) => c.id === exam.classId);
  const subject = examClass?.subject || snapshot.settings.subjectPreset;
  const pageImagesBase64 = await getPageImagesBase64(session.teacherId, submission.pages);

  const analysisRes = await analyzeSolutionCauses({
    exam,
    student,
    existingAnalyses: submission.analyses,
    pageImagesBase64,
    subject,
  });

  const cleaned = sanitizeAnalyses(analysisRes.analyses);

  // 모델 호출이 실패했고 기존 분석도 없으면 잘못된 결과로 덮어쓰지 않고 재시도를 안내
  if (!analysisRes.usedGemini) {
    if (submission.analyses.length > 0) {
      return NextResponse.json({
        ok: true,
        submission,
        meta: {
          analysisModel: 'fallback',
          usedGemini: false,
          classAverage: 0,
        },
      });
    }
    return NextResponse.json(
      { error: '지금은 풀이 분석을 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.' },
      { status: 503 }
    );
  }

  // 모든 문항을 맞힌 경우처럼 빈 분석이 오면 기존 점수를 유지(새 점수를 지어내지 않음)
  const nextScore =
    cleaned.length > 0
      ? computeScoreFromAnalyses(exam.questions, cleaned, submission.score)
      : submission.score;

  if (cleaned.length === 0 && nextScore === null) {
    return NextResponse.json(
      { error: '풀이 분석 결과를 확인하지 못했습니다. 다시 시도해 주세요.' },
      { status: 503 }
    );
  }

  const updatedSub = await upsertSubmissionMeta(session.teacherId, {
    examId: exam.id,
    studentId: student.id,
    score: nextScore,
    analyses: cleaned,
  });

  return NextResponse.json({
    ok: true,
    submission: updatedSub,
    meta: {
      analysisModel: analysisRes.modelUsed,
      usedGemini: true,
      pagesAnalyzed: pageImagesBase64.length,
      privateMemoExcluded: true,
    },
  });
}

/**
 * 분석 결과 확인·수정 저장 (강사가 오답 유형·원인 메모를 직접 고쳐 저장)
 * - 저장 시 틀린 문항 배점 기준으로 점수를 다시 계산
 */
export async function PATCH(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const parsed = await safeReadJson<{
    examId?: string;
    studentId?: string;
    analyses?: unknown;
  }>(req);
  if (parsed.errorResponse) return parsed.errorResponse;
  const body = parsed.data;

  if (!body.examId || !body.studentId) {
    return NextResponse.json({ error: 'examId와 studentId가 필요합니다.' }, { status: 400 });
  }

  const snapshot = await getWorkspaceSnapshot(session.teacherId, session.email);
  const exam = snapshot.exams.find((e) => e.id === body.examId);
  const student = snapshot.students.find((s) => s.id === body.studentId);
  const submission = snapshot.submissions.find(
    (s) => s.examId === body.examId && s.studentId === body.studentId
  );
  if (!exam || !student || !submission || student.classId !== exam.classId) {
    return NextResponse.json({ error: '분석 정보를 찾을 수 없습니다.' }, { status: 404 });
  }

  const cleaned = sanitizeAnalyses(body.analyses);
  if (cleaned.length === 0) {
    return NextResponse.json({ error: '수정할 분석 문항이 없습니다.' }, { status: 400 });
  }

  const nextScore = computeScoreFromAnalyses(exam.questions, cleaned, submission.score);
  const updatedSub = await upsertSubmissionMeta(session.teacherId, {
    examId: exam.id,
    studentId: student.id,
    score: nextScore,
    analyses: cleaned,
  });

  return NextResponse.json({ ok: true, submission: updatedSub });
}
