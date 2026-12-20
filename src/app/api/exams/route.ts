import { NextResponse } from 'next/server';
import { requireVerifiedTeacher } from '@/lib/api-guard';
import { createOrUpdateExam } from '@/lib/store';
import { ExamQuestion } from '@/lib/types';
import { classifyWeekFromDate } from '@/lib/weeks';

export async function POST(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const body = (await req.json()) as {
    id?: string;
    classId?: string;
    title?: string;
    examDate?: string;
    nextHomework?: string;
    pdfDiscardedAt?: string | null;
    questions?: ExamQuestion[];
  };

  if (!body.classId || !body.title?.trim()) {
    return NextResponse.json({ error: '반과 시험명을 입력해 주세요.' }, { status: 400 });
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
