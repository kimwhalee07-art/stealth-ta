import { NextResponse } from 'next/server';
import { requireVerifiedTeacher } from '@/lib/api-guard';
import { updateTeacherSettings } from '@/lib/store';
import { TeacherSettings } from '@/lib/types';

export async function PUT(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const body = (await req.json()) as Partial<TeacherSettings>;
  const updated = await updateTeacherSettings(session.teacherId, body);
  return NextResponse.json({ ok: true, settings: updated });
}
