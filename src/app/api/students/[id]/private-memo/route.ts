import { NextResponse } from 'next/server';
import { requireVerifiedTeacher } from '@/lib/api-guard';
import { getStudentPrivateMemo, saveStudentPrivateMemo } from '@/lib/store';

/**
 * 메모2(강사 비공개) 전용 물리 분리 API
 * 일반 학생 API 응답에 절대 포함되지 않으며, AI 문자 생성 프롬프트에서도 참조하지 않습니다.
 */
export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const privateMemo = await getStudentPrivateMemo(session.teacherId, id);
  return NextResponse.json({ studentId: id, privateMemo });
}

export async function PUT(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const body = (await req.json()) as { privateMemo?: string };
  const saved = await saveStudentPrivateMemo(session.teacherId, id, body.privateMemo ?? '');
  return NextResponse.json({ ok: true, studentId: id, privateMemo: saved });
}
