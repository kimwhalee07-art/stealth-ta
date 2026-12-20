import { NextResponse } from 'next/server';
import { requireVerifiedTeacher } from '@/lib/api-guard';
import { bulkCreateStudents, updateStudentPublicFields } from '@/lib/store';

export async function POST(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const body = (await req.json()) as {
    classId?: string;
    rows?: Array<{ name: string; parentPhone: string; publicMemo?: string }>;
  };

  if (!body.classId || !Array.isArray(body.rows) || body.rows.length === 0) {
    return NextResponse.json({ error: '반 선택과 최소 1명 이상의 학생 명단이 필요합니다.' }, { status: 400 });
  }

  const students = await bulkCreateStudents(session.teacherId, body.classId, body.rows);
  return NextResponse.json({ ok: true, students });
}

export async function PATCH(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const body = (await req.json()) as {
    studentId?: string;
    name?: string;
    parentPhone?: string;
    publicMemo?: string;
  };

  if (!body.studentId) {
    return NextResponse.json({ error: 'studentId가 필요합니다.' }, { status: 400 });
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
