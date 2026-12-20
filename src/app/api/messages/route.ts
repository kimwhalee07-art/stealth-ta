import { NextResponse } from 'next/server';
import { requireVerifiedTeacher } from '@/lib/api-guard';
import { upsertParentMessage } from '@/lib/store';

export async function PATCH(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const body = (await req.json()) as {
    submissionId?: string;
    studentId?: string;
    examId?: string;
    draftText?: string;
    sentConfirmed?: boolean;
  };

  if (!body.submissionId || !body.studentId || !body.examId) {
    return NextResponse.json({ error: 'submissionId, studentId, examId가 필요합니다.' }, { status: 400 });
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
