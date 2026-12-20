import { NextResponse } from 'next/server';
import { requireVerifiedTeacher, safeReadJson } from '@/lib/api-guard';
import { updateTeacherSettings } from '@/lib/store';
import { TeacherSettings } from '@/lib/types';

export async function PUT(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const parsed = await safeReadJson<Partial<TeacherSettings>>(req);
  if (parsed.errorResponse) return parsed.errorResponse;

  const updated = await updateTeacherSettings(session.teacherId, parsed.data);
  return NextResponse.json({ ok: true, settings: updated });
}
