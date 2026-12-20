import { NextResponse } from 'next/server';
import { requireVerifiedTeacher } from '@/lib/api-guard';
import { parseExamPdfMetadata } from '@/lib/gemini';
import {
  createOrUpdateExam,
  getWorkspaceSnapshot,
  verifyClassOwnership,
} from '@/lib/store';
import { SubjectPreset } from '@/lib/types';
import { classifyWeekFromDate } from '@/lib/weeks';

/**
 * Step 1: 시험지·답지 PDF 업로드 → 1회 파싱해 문항 메타데이터만 DB 저장
 * 원본 PDF 버퍼는 파싱 직후 즉시 파기(메모리 해제, Storage/DB 보관 금지)
 */
export async function POST(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  try {
    const formData = await req.formData();
    const file = formData.get('file');
    const classId = String(formData.get('classId') || '');
    const title = String(formData.get('title') || '').trim();
    const examDate = String(formData.get('examDate') || new Date().toISOString().slice(0, 10));
    const nextHomework = String(formData.get('nextHomework') || '');
    const subject = (String(formData.get('subject') || 'math') as SubjectPreset);

    if (!classId) {
      return NextResponse.json({ error: '반을 먼저 선택해 주세요.' }, { status: 400 });
    }
    const classOwned = await verifyClassOwnership(session.teacherId, classId);
    if (!classOwned) {
      return NextResponse.json({ error: '반을 찾을 수 없습니다.' }, { status: 404 });
    }
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: '시험지 또는 답지 PDF 파일을 첨부해 주세요.' }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    let pdfBuffer: Buffer | null = Buffer.from(arrayBuffer);

    const parsed = await parseExamPdfMetadata({
      pdfBuffer,
      fileName: file.name,
      subject,
    });

    // 원본 PDF 즉시 파기 (보관 금지)
    pdfBuffer.fill(0);
    pdfBuffer = null;
    const pdfDiscardedAt = new Date().toISOString();

    const week = classifyWeekFromDate(examDate);
    const snapshot = await getWorkspaceSnapshot(session.teacherId, session.email);
    const examTitle = title || file.name.replace(/\.pdf$/i, '') || `${week.weekLabel} 주간 테스트`;

    const exam = await createOrUpdateExam(session.teacherId, {
      classId,
      title: examTitle,
      examDate,
      weekKey: week.weekKey,
      weekLabel: week.weekLabel,
      nextHomework: nextHomework || snapshot.settings.defaultNextHomework,
      pdfDiscardedAt,
      questions: parsed.questions,
    });

    return NextResponse.json({
      ok: true,
      exam,
      usedGemini: parsed.usedGemini,
      pdfDiscarded: true,
      pdfDiscardedAt,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '시험을 등록하는 중 오류가 발생했습니다.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
