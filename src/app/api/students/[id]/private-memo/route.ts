import { NextResponse } from 'next/server';
import { requireVerifiedTeacher, safeReadJson } from '@/lib/api-guard';
import {
  getAllWeeklyPrivateMemos,
  getStudentPrivateMemo,
  getWeeklyPrivateMemo,
  saveStudentPrivateMemo,
  saveWeeklyPrivateMemo,
  verifyStudentOwnership,
} from '@/lib/store';

const WEEK_KEY_REGEX = /^\d{4}-\d{2}-W\d{1,2}$/;

/**
 * 메모2(강사 비공개) 전용 물리 분리 API
 * - 기본(주차별): GET/PUT ?weekKey= 로 해당 주차 메모2를 읽고 씁니다. all에 전체 주차 메모2가 함께 내려옵니다(통합 보기용).
 * - weekKey가 없으면 기존 단일 메모(student_private_memos)와 호환 동작합니다.
 * 일반 학생 API 응답·워크스페이스 스냅샷·AI 문자 프롬프트에는 절대 포함되지 않습니다.
 */
export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const { id } = await context.params;
  const owned = await verifyStudentOwnership(session.teacherId, id);
  if (!owned) {
    return NextResponse.json({ error: '학생을 찾을 수 없습니다.' }, { status: 404 });
  }

  const weekKey = new URL(req.url).searchParams.get('weekKey') || '';
  const all = await getAllWeeklyPrivateMemos(session.teacherId, id);

  if (weekKey) {
    if (!WEEK_KEY_REGEX.test(weekKey)) {
      return NextResponse.json({ error: '주차 형식이 올바르지 않습니다.' }, { status: 400 });
    }
    const cur = await getWeeklyPrivateMemo(session.teacherId, id, weekKey);
    return NextResponse.json({
      studentId: id,
      weekKey,
      privateMemo: cur.memo2,
      updatedAt: cur.updatedAt,
      all,
    });
  }

  const privateMemo = await getStudentPrivateMemo(session.teacherId, id);
  return NextResponse.json({ studentId: id, privateMemo, all });
}

export async function PUT(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const parsed = await safeReadJson<{ privateMemo?: string; weekKey?: string; weekLabel?: string }>(req);
  if (parsed.errorResponse) return parsed.errorResponse;

  const { id } = await context.params;
  const owned = await verifyStudentOwnership(session.teacherId, id);
  if (!owned) {
    return NextResponse.json({ error: '학생을 찾을 수 없습니다.' }, { status: 404 });
  }

  const privateMemo = parsed.data.privateMemo ?? '';
  const weekKey = parsed.data.weekKey || '';

  if (weekKey) {
    if (!WEEK_KEY_REGEX.test(weekKey)) {
      return NextResponse.json({ error: '주차 형식이 올바르지 않습니다.' }, { status: 400 });
    }
    const saved = await saveWeeklyPrivateMemo(session.teacherId, {
      studentId: id,
      weekKey,
      weekLabel: parsed.data.weekLabel,
      memo2: privateMemo,
    });
    return NextResponse.json({
      ok: true,
      studentId: id,
      weekKey,
      privateMemo: saved.memo2,
      updatedAt: saved.updatedAt,
    });
  }

  const saved = await saveStudentPrivateMemo(session.teacherId, id, privateMemo);
  return NextResponse.json({ ok: true, studentId: id, privateMemo: saved });
}
