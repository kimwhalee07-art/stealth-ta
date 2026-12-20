import { NextResponse } from 'next/server';
import { requireVerifiedTeacher, safeReadJson } from '@/lib/api-guard';
import {
  upsertParentMessage,
  verifyExamOwnership,
  verifyStudentOwnership,
  verifySubmissionOwnership,
} from '@/lib/store';

export async function PATCH(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const parsed = await safeReadJson<{
    submissionId?: string;
    studentId?: string;
    examId?: string;
    draftText?: string;
    sentConfirmed?: boolean;
  }>(req);
  if (parsed.errorResponse) return parsed.errorResponse;
  const body = parsed.data;

  if (!body.submissionId || !body.studentId || !body.examId) {
    return NextResponse.json({ error: 'submissionId, studentId, examId가 필요합니다.' }, { status: 400 });
  }

  const [subOwned, studentOwned, examOwned] = await Promise.all([
    verifySubmissionOwnership(session.teacherId, body.submissionId, {
      studentId: body.studentId,
      examId: body.examId,
    }),
    verifyStudentOwnership(session.teacherId, body.studentId),
    verifyExamOwnership(session.teacherId, body.examId),
  ]);

  if (!subOwned || !studentOwned || !examOwned) {
    return NextResponse.json({ error: '해당 제출 또는 시험 정보를 찾을 수 없습니다.' }, { status: 404 });
  }

  const message = await upsertParentMessage(session.teacherId, {
    submissionId: body.submissionId,
    studentId: body.studentId,
    examId: body.examId,
    draftText: body.draftText,
    sentConfirmed: body.sentConfirmed,
  });

  return NextResponse.json({ ok: true, message });
}
