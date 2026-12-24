import { NextResponse } from 'next/server';
import { requireVerifiedTeacher } from '@/lib/api-guard';
import { deleteSubmissionPage, getSignedPageUrl } from '@/lib/store';

/**
 * 시험지 사진 임시 서명 URL 발급 및 시험지 사진 즉시 삭제
 * - R2 경로(r2: 접두): R2 비공개 버킷 10분 서명 URL
 * - 기존 Supabase 경로: exam-sheets 60초 서명 URL(하위 호환)
 */
export async function GET(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(req.url);
  const pageId = searchParams.get('pageId');
  if (!pageId) {
    return NextResponse.json({ error: 'pageId가 필요합니다.' }, { status: 400 });
  }

  const signed = await getSignedPageUrl(session.teacherId, pageId);
  if (!signed) {
    return NextResponse.json({ error: '시험지 이미지를 찾을 수 없습니다.' }, { status: 404 });
  }

  return NextResponse.json({ ok: true, ...signed });
}

export async function DELETE(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const { searchParams } = new URL(req.url);
  const pageId = searchParams.get('pageId');
  if (!pageId) {
    return NextResponse.json({ error: 'pageId가 필요합니다.' }, { status: 400 });
  }

  const deleted = await deleteSubmissionPage(session.teacherId, pageId);
  if (!deleted) {
    return NextResponse.json({ error: '삭제할 시험지 이미지를 찾을 수 없습니다.' }, { status: 404 });
  }

  return NextResponse.json({ ok: true, deleted: true });
}
