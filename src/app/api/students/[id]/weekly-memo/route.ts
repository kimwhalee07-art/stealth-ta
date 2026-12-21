import { NextResponse } from 'next/server';
import { requireVerifiedTeacher, safeReadJson } from '@/lib/api-guard';
import { upsertWeeklyMemo, verifyStudentOwnership } from '@/lib/store';

const WEEK_KEY_REGEX = /^\d{4}-\d{2}-W\d{1,2}$/;

/**
 * 주차별 메모1 저장 (공개·학부모 문자 반영용)
 * 저장하면 해당 (학생, 주차) 레코드로 확정되고, 다시 저장하면 언제든 수정됩니다.
 * 다른 주차의 메모에는 영향을 주지 않습니다.
 */
export async function PUT(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const parsed = await safeReadJson<{ weekKey?: string; weekLabel?: string; memo1?: string }>(req);
  if (parsed.errorResponse) return parsed.errorResponse;

  const { id } = await context.params;
  const owned = await verifyStudentOwnership(session.teacherId, id);
  if (!owned) {
    return NextResponse.json({ error: '학생을 찾을 수 없습니다.' }, { status: 404 });
  }

  const weekKey = parsed.data.weekKey || '';
  if (!WEEK_KEY_REGEX.test(weekKey)) {
    return NextResponse.json({ error: '주차 형식이 올바르지 않습니다.' }, { status: 400 });
  }
  if (parsed.data.memo1 === undefined || typeof parsed.data.memo1 !== 'string') {
    return NextResponse.json({ error: '메모 내용이 필요합니다.' }, { status: 400 });
  }
  if (parsed.data.memo1.length > 2000) {
    return NextResponse.json({ error: '메모는 2000자 이하로 입력해 주세요.' }, { status: 400 });
  }

  const memo = await upsertWeeklyMemo(session.teacherId, {
    studentId: id,
    weekKey,
    weekLabel: parsed.data.weekLabel,
    memo1: parsed.data.memo1,
  });
  if (!memo) {
    return NextResponse.json({ error: '메모를 저장하지 못했습니다.' }, { status: 500 });
  }
  return NextResponse.json({ ok: true, memo });
}
