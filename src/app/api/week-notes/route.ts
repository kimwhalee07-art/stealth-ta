import { NextResponse } from 'next/server';
import { requireVerifiedTeacher, safeReadJson } from '@/lib/api-guard';
import { upsertWeekLessonNotes, verifyClassOwnership } from '@/lib/store';

const WEEK_KEY_REGEX = /^\d{4}-\d{2}-W\d{1,2}$/;
const MAX_LEN = 500;

/**
 * 주차별 수업 전달사항 저장 (오늘 진도 · 오늘 숙제 · 전달사항(그외))
 * 시험이 없는 주차에도 저장되며, 시험이 있는 주차면 exams.lesson_* 컬럼에도 함께 반영됩니다.
 */
export async function PUT(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const parsed = await safeReadJson<{
    classId?: string;
    weekKey?: string;
    weekLabel?: string;
    lessonProgress?: string;
    lessonHomework?: string;
    lessonNotes?: string;
  }>(req);
  if (parsed.errorResponse) return parsed.errorResponse;
  const body = parsed.data;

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

  for (const val of [body.lessonProgress, body.lessonHomework, body.lessonNotes]) {
    if (val !== undefined && typeof val === 'string' && val.length > MAX_LEN) {
      return NextResponse.json({ error: `전달사항은 ${MAX_LEN}자 이하로 입력해 주세요.` }, { status: 400 });
    }
  }

  const weekNotes = await upsertWeekLessonNotes(session.teacherId, {
    classId: body.classId,
    weekKey: body.weekKey,
    weekLabel: body.weekLabel,
    lessonProgress: body.lessonProgress,
    lessonHomework: body.lessonHomework,
    lessonNotes: body.lessonNotes,
  });
  if (!weekNotes) {
    return NextResponse.json({ error: '전달사항을 저장하지 못했습니다.' }, { status: 500 });
  }

  return NextResponse.json({ ok: true, weekNotes });
}
