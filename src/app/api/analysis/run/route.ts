import { NextResponse } from 'next/server';
import { requireVerifiedTeacher, safeReadJson } from '@/lib/api-guard';
import {
  analyzeSolutionCauses,
  computeExamStatistics,
  generateParentSms,
} from '@/lib/gemini';
import {
  getWorkspaceSnapshot,
  updateExamLessonNotes,
  upsertParentMessage,
  upsertSubmissionMeta,
} from '@/lib/store';

/**
 * Step 3: 풀이 원인 분석 + 학부모 문자 생성
 * - 평균·정답률은 순수 코드(0원)로 계산
 * - 외부 API 전송 시 학생 실명·전화번호 익명 치환 후 복원
 * - 메모2(강사 비공개)는 조회조차 하지 않아 프롬프트 포함 원천 차단
 * - 오늘 진도/숙제/그외 전달사항을 문자 초안에 함께 반영
 */
export async function POST(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const parsed = await safeReadJson<{
    examId?: string;
    studentId?: string;
    lessonProgress?: string;
    lessonHomework?: string;
    lessonNotes?: string;
  }>(req);
  if (parsed.errorResponse) return parsed.errorResponse;
  const body = parsed.data;

  if (!body.examId || !body.studentId) {
    return NextResponse.json({ error: 'examId와 studentId가 필요합니다.' }, { status: 400 });
  }

  const snapshot = await getWorkspaceSnapshot(session.teacherId, session.email);
  const exam = snapshot.exams.find((e) => e.id === body.examId);
  const student = snapshot.students.find((s) => s.id === body.studentId);

  if (!exam || !student) {
    return NextResponse.json({ error: '시험 또는 학생 정보를 찾을 수 없습니다.' }, { status: 404 });
  }

  const lessonProgress = body.lessonProgress ?? exam.lessonProgress;
  const lessonHomework = body.lessonHomework ?? exam.lessonHomework;
  const lessonNotes = body.lessonNotes ?? exam.lessonNotes;

  if (
    (body.lessonProgress !== undefined && body.lessonProgress !== exam.lessonProgress) ||
    (body.lessonHomework !== undefined && body.lessonHomework !== exam.lessonHomework) ||
    (body.lessonNotes !== undefined && body.lessonNotes !== exam.lessonNotes)
  ) {
    await updateExamLessonNotes(session.teacherId, exam.id, {
      lessonProgress,
      lessonHomework,
      lessonNotes,
    });
  }

  const examSubs = snapshot.submissions.filter((s) => s.examId === exam.id);
  const stats = computeExamStatistics(exam, examSubs);

  let submission = examSubs.find((s) => s.studentId === student.id);
  if (!submission) {
    submission = await upsertSubmissionMeta(session.teacherId, {
      examId: exam.id,
      studentId: student.id,
      score: 100,
      analyses: [],
    });
  }

  const examClass = snapshot.classes.find((c) => c.id === exam.classId);
  const subject = examClass?.subject || snapshot.settings.subjectPreset;

  const analysisRes = await analyzeSolutionCauses({
    exam,
    student,
    existingAnalyses: submission.analyses,
    pageImagesBase64: submission.pages.map((p) => p.fallbackDataUrl || '').filter(Boolean),
    subject,
  });

  // 오답 배점 기반 점수 자동 재계산 (순수 코드 0원)
  const wrongNums = new Set(analysisRes.analyses.filter((a) => !a.isCorrect).map((a) => a.questionNumber));
  const totalPoints = exam.questions.reduce((acc, q) => acc + q.points, 0) || 100;
  const deducted = exam.questions
    .filter((q) => wrongNums.has(q.questionNumber))
    .reduce((acc, q) => acc + q.points, 0);
  const computedScore = submission.score ?? Math.max(0, Math.round((totalPoints - deducted) * 10) / 10);

  const updatedSub = await upsertSubmissionMeta(session.teacherId, {
    examId: exam.id,
    studentId: student.id,
    score: computedScore,
    analyses: analysisRes.analyses,
  });

  const smsRes = await generateParentSms({
    exam,
    student,
    submission: updatedSub,
    analyses: analysisRes.analyses,
    classAverage: stats.classAverage,
    settings: snapshot.settings,
    subject,
    lessonProgress,
    lessonHomework,
    lessonNotes,
  });

  const savedMessage = await upsertParentMessage(session.teacherId, {
    submissionId: updatedSub.id,
    studentId: student.id,
    examId: exam.id,
    draftText: smsRes.draftText,
  });

  return NextResponse.json({
    ok: true,
    submission: updatedSub,
    message: savedMessage,
    meta: {
      analysisModel: analysisRes.modelUsed,
      smsModel: smsRes.modelUsed,
      piiAnonymized: true,
      privateMemoExcluded: true,
      classAverage: stats.classAverage,
    },
  });
}
