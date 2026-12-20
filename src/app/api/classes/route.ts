import { NextResponse } from 'next/server';
import { requireVerifiedTeacher } from '@/lib/api-guard';
import { createClassRoom } from '@/lib/store';
import { SubjectPreset } from '@/lib/types';

export async function POST(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const body = (await req.json()) as { name?: string; subject?: SubjectPreset; scheduleNote?: string };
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
