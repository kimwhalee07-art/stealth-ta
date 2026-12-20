import { NextResponse } from 'next/server';
import { requireVerifiedTeacher, safeReadJson } from '@/lib/api-guard';
import {
  getStudentPrivateMemo,
  saveStudentPrivateMemo,
  verifyStudentOwnership,
} from '@/lib/store';

/**
 * 메모2(강사 비공개) 전용 물리 분리 API
 * 일반 학생 API 응답에 절대 포함되지 않으며, AI 문자 생성 프롬프트에서도 참조하지 않습니다.
 * 모든 읽기/쓰기 전 students(id + teacher_id) 소유권을 검증합니다.
 */
export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const owned = await verifyStudentOwnership(session.teacherId, id);
  if (!owned) {
    return NextResponse.json({ error: '학생을 찾을 수 없습니다.' }, { status: 404 });
  }

  const privateMemo = await getStudentPrivateMemo(session.teacherId, id);
  return NextResponse.json({ studentId: id, privateMemo });
}

export async function PUT(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const parsed = await safeReadJson<{ privateMemo?: string }>(req);
  if (parsed.errorResponse) return parsed.errorResponse;

  const { id } = await context.params;
  const owned = await verifyStudentOwnership(session.teacherId, id);
  if (!owned) {
    return NextResponse.json({ error: '학생을 찾을 수 없습니다.' }, { status: 404 });
  }

  const saved = await saveStudentPrivateMemo(session.teacherId, id, parsed.data.privateMemo ?? '');
  return NextResponse.json({ ok: true, studentId: id, privateMemo: saved });
}
