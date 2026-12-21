import { NextResponse } from 'next/server';
import { requireVerifiedTeacher, safeReadJson } from '@/lib/api-guard';
import {
  addSubmissionPage,
  PageLimitExceededError,
  upsertSubmissionMeta,
  verifyExamOwnership,
  verifyStudentOwnership,
} from '@/lib/store';
import { QuestionAnalysis } from '@/lib/types';

export async function POST(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const parsed = await safeReadJson<{
    action?: 'upload-page' | 'update-meta';
    examId?: string;
    studentId?: string;
    pageNumber?: number;
    dataUrl?: string;
    widthPx?: number;
    heightPx?: number;
    sizeBytes?: number;
    score?: number | null;
    frontNameVerified?: boolean;
    nameCropMasked?: boolean;
    handwritingWarning?: boolean;
    handwritingWarningReason?: string;
    warningResolved?: boolean;
    analyses?: QuestionAnalysis[];
  }>(req);
  if (parsed.errorResponse) return parsed.errorResponse;
  const body = parsed.data;

  if (!body.examId || !body.studentId) {
    return NextResponse.json({ error: 'examId와 studentId가 필요합니다.' }, { status: 400 });
  }

  const [examOwned, studentOwned] = await Promise.all([
    verifyExamOwnership(session.teacherId, body.examId),
    verifyStudentOwnership(session.teacherId, body.studentId),
  ]);

  if (!examOwned || !studentOwned) {
    return NextResponse.json({ error: '시험 또는 학생을 찾을 수 없습니다.' }, { status: 404 });
  }

  if (body.action === 'upload-page') {
    if (!body.dataUrl) {
      return NextResponse.json({ error: '이미지 데이터가 비어 있습니다.' }, { status: 400 });
    }
    try {
      const result = await addSubmissionPage(session.teacherId, {
        examId: body.examId,
        studentId: body.studentId,
        pageNumber: body.pageNumber || 1,
        dataUrl: body.dataUrl,
        widthPx: body.widthPx || 1600,
        heightPx: body.heightPx || 2133,
        sizeBytes: body.sizeBytes || 0,
        frontNameVerified: body.frontNameVerified ?? true,
        nameCropMasked: body.nameCropMasked ?? true,
        handwritingWarning: body.handwritingWarning ?? false,
        handwritingWarningReason: body.handwritingWarningReason ?? '',
      });
      return NextResponse.json({ ok: true, ...result });
    } catch (err) {
      if (err instanceof PageLimitExceededError) {
        return NextResponse.json({ error: err.message }, { status: 400 });
      }
      throw err;
    }
  }

  const submission = await upsertSubmissionMeta(session.teacherId, {
    examId: body.examId,
    studentId: body.studentId,
    score: body.score,
    frontNameVerified: body.frontNameVerified,
    nameCropMasked: body.nameCropMasked,
    handwritingWarning: body.handwritingWarning,
    handwritingWarningReason: body.handwritingWarningReason,
    warningResolved: body.warningResolved,
    analyses: body.analyses,
  });

  return NextResponse.json({ ok: true, submission });
}
