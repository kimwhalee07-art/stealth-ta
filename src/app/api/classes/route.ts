import { NextResponse } from 'next/server';
import { requireVerifiedTeacher, safeReadJson } from '@/lib/api-guard';
import { createClassRoom } from '@/lib/store';
import { SubjectPreset } from '@/lib/types';

export async function POST(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const parsed = await safeReadJson<{ name?: string; subject?: SubjectPreset; scheduleNote?: string }>(req);
  if (parsed.errorResponse) return parsed.errorResponse;
  const body = parsed.data;

  if (!body.name?.trim()) {
    return NextResponse.json({ error: '반 이름을 입력해 주세요.' }, { status: 400 });
  }

  const created = await createClassRoom(session.teacherId, {
    name: body.name,
    subject: body.subject || 'math',
    scheduleNote: body.scheduleNote || '',
  });
  return NextResponse.json({ ok: true, classRoom: created });
}
