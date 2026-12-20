import { NextResponse } from 'next/server';
import { requireVerifiedTeacher, safeReadJson } from '@/lib/api-guard';
import {
  createOrUpdateExam,
  verifyClassOwnership,
  verifyExamOwnership,
} from '@/lib/store';
import { ExamQuestion } from '@/lib/types';
import { classifyWeekFromDate } from '@/lib/weeks';

export async function POST(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const parsed = await safeReadJson<{
    id?: string;
    classId?: string;
    title?: string;
    examDate?: string;
    nextHomework?: string;
    pdfDiscardedAt?: string | null;
    questions?: ExamQuestion[];
  }>(req);
  if (parsed.errorResponse) return parsed.errorResponse;
  const body = parsed.data;

  if (!body.classId || !body.title?.trim()) {
    return NextResponse.json({ error: '반과 시험명을 입력해 주세요.' }, { status: 400 });
  }

  const classOwned = await verifyClassOwnership(session.teacherId, body.classId);
  if (!classOwned) {
    return NextResponse.json({ error: '반을 찾을 수 없습니다.' }, { status: 404 });
  }

  if (body.id) {
    const examOwned = await verifyExamOwnership(session.teacherId, body.id);
    if (!examOwned) {
      return NextResponse.json({ error: '시험을 찾을 수 없습니다.' }, { status: 404 });
    }
  }

  const examDate = body.examDate || new Date().toISOString().slice(0, 10);
  const week = classifyWeekFromDate(examDate);

  const exam = await createOrUpdateExam(session.teacherId, {
    id: body.id,
    classId: body.classId,
    title: body.title,
    examDate,
    weekKey: week.weekKey,
    weekLabel: week.weekLabel,
    nextHomework: body.nextHomework || '',
    pdfDiscardedAt: body.pdfDiscardedAt ?? null,
    questions: Array.isArray(body.questions) ? body.questions : [],
  });

  return NextResponse.json({ ok: true, exam });
}
