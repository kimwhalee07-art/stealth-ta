import { NextResponse } from 'next/server';
import { requireVerifiedTeacher, safeReadJson } from '@/lib/api-guard';
import {
  upsertParentMessage,
  verifyClassOwnership,
  verifyExamOwnership,
  verifyStudentOwnership,
  verifySubmissionOwnership,
} from '@/lib/store';

const WEEK_KEY_REGEX = /^\d{4}-\d{2}-W\d{1,2}$/;

/**
 * 문자 초안 저장 / [보냄 확인]
 * - 시험 결과와 연결된 문자: submissionId + examId (+ classId, weekKey)
 * - 시험 없이 주차 기준으로 만든 문자: classId + weekKey + studentId (submissionId/examId 없음)
 */
export async function PATCH(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const parsed = await safeReadJson<{
    submissionId?: string | null;
    studentId?: string;
    examId?: string | null;
    classId?: string | null;
    weekKey?: string;
    draftText?: string;
    sentConfirmed?: boolean;
  }>(req);
  if (parsed.errorResponse) return parsed.errorResponse;
  const body = parsed.data;

  if (!body.studentId) {
    return NextResponse.json({ error: 'studentId가 필요합니다.' }, { status: 400 });
  }
  if (body.submissionId && !body.examId) {
    return NextResponse.json({ error: '시험 문자는 submissionId와 examId가 함께 필요합니다.' }, { status: 400 });
  }

  const studentOwned = await verifyStudentOwnership(session.teacherId, body.studentId);
  if (!studentOwned) {
    return NextResponse.json({ error: '학생 정보를 찾을 수 없습니다.' }, { status: 404 });
  }

  const examLinked = Boolean(body.submissionId && body.examId);

  if (examLinked) {
    const [subOwned, examOwned] = await Promise.all([
      verifySubmissionOwnership(session.teacherId, body.submissionId!, {
        studentId: body.studentId,
        examId: body.examId!,
      }),
      verifyExamOwnership(session.teacherId, body.examId!),
    ]);
    if (!subOwned || !examOwned) {
      return NextResponse.json({ error: '해당 제출 또는 시험 정보를 찾을 수 없습니다.' }, { status: 404 });
    }
  } else {
    if (!body.classId || !body.weekKey) {
      return NextResponse.json({ error: '반과 주차 정보가 필요합니다.' }, { status: 400 });
    }
    if (!WEEK_KEY_REGEX.test(body.weekKey)) {
      return NextResponse.json({ error: '주차 형식이 올바르지 않습니다.' }, { status: 400 });
    }
    const classOwned = await verifyClassOwnership(session.teacherId, body.classId);
    if (!classOwned) {
      return NextResponse.json({ error: '반을 찾을 수 없습니다.' }, { status: 404 });
    }
  }

  const message = await upsertParentMessage(session.teacherId, {
    submissionId: examLinked ? body.submissionId : null,
    studentId: body.studentId,
    examId: examLinked ? body.examId : null,
    classId: body.classId || null,
    weekKey: body.weekKey || '',
    draftText: body.draftText,
    sentConfirmed: body.sentConfirmed,
  });

  return NextResponse.json({ ok: true, message });
}
