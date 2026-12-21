import { NextResponse } from 'next/server';
import { requireVerifiedTeacher, safeReadJson } from '@/lib/api-guard';
import { normalizePhone } from '@/lib/roster';
import {
  bulkCreateStudents,
  updateStudentPublicFields,
  verifyClassOwnership,
  verifyStudentOwnership,
} from '@/lib/store';

export async function POST(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const parsed = await safeReadJson<{
    classId?: string;
    rows?: Array<{ name: string; parentPhone: string; publicMemo?: string }>;
  }>(req);
  if (parsed.errorResponse) return parsed.errorResponse;
  const body = parsed.data;

  if (!body.classId || !Array.isArray(body.rows) || body.rows.length === 0) {
    return NextResponse.json({ error: '반 선택과 최소 1명 이상의 학생 명단이 필요합니다.' }, { status: 400 });
  }

  const classOwned = await verifyClassOwnership(session.teacherId, body.classId);
  if (!classOwned) {
    return NextResponse.json({ error: '반을 찾을 수 없습니다.' }, { status: 404 });
  }

  const rows = body.rows
    .filter((r): r is { name: string; parentPhone: string; publicMemo?: string } => Boolean(r && typeof r === 'object'))
    .map((r) => ({
      name: String(r.name ?? '').trim(),
      parentPhone: normalizePhone(String(r.parentPhone ?? '')),
      publicMemo: String(r.publicMemo ?? '').trim(),
    }))
    .filter((r) => r.name.length > 0)
    .slice(0, 200);

  if (rows.length === 0) {
    return NextResponse.json({ error: '이름이 있는 학생이 최소 1명 필요합니다.' }, { status: 400 });
  }

  const students = await bulkCreateStudents(session.teacherId, body.classId, rows);
  return NextResponse.json({ ok: true, students });
}

export async function PATCH(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const parsed = await safeReadJson<{
    studentId?: string;
    name?: string;
    parentPhone?: string;
    publicMemo?: string;
  }>(req);
  if (parsed.errorResponse) return parsed.errorResponse;
  const body = parsed.data;

  if (!body.studentId) {
    return NextResponse.json({ error: 'studentId가 필요합니다.' }, { status: 400 });
  }

  const studentOwned = await verifyStudentOwnership(session.teacherId, body.studentId);
  if (!studentOwned) {
    return NextResponse.json({ error: '학생을 찾을 수 없습니다.' }, { status: 404 });
  }

  const updated = await updateStudentPublicFields(session.teacherId, body.studentId, {
    name: body.name,
    parentPhone: body.parentPhone,
    publicMemo: body.publicMemo,
  });

  if (!updated) {
    return NextResponse.json({ error: '학생을 찾을 수 없습니다.' }, { status: 404 });
  }

  return NextResponse.json({ ok: true, student: updated });
}
