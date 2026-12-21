import { NextResponse } from 'next/server';
import { requireVerifiedTeacher } from '@/lib/api-guard';
import { extractRosterFromImage } from '@/lib/gemini';

const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const SUPPORTED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * 명단 사진 → 이름·전화번호 추출
 * - 업로드한 사진은 추출 직후 메모리에서 즉시 폐기합니다(스토리지·DB 보관 없음).
 */
export async function POST(req: Request) {
  const { errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  try {
    const formData = await req.formData();
    const file = formData.get('file');

    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: '명단 사진을 올려 주세요.' }, { status: 400 });
    }
    if (!file.type.startsWith('image/')) {
      return NextResponse.json({ error: '사진 파일만 올릴 수 있습니다.' }, { status: 400 });
    }
    if (file.size > MAX_IMAGE_BYTES) {
      return NextResponse.json({ error: '사진 용량이 너무 큽니다. 다시 찍어서 올려 주세요.' }, { status: 413 });
    }

    let imageBuffer: Buffer | null = Buffer.from(await file.arrayBuffer());
    const mimeType = SUPPORTED_MIME_TYPES.includes(file.type) ? file.type : 'image/jpeg';

    try {
      const extracted = await extractRosterFromImage({ imageBuffer, mimeType });
      if (!extracted) {
        return NextResponse.json(
          { error: '명단을 읽지 못했어요. 잠시 후 다시 시도해 주세요.' },
          { status: 502 }
        );
      }
      return NextResponse.json({
        ok: true,
        rows: extracted.rows,
        usedGemini: true,
        modelUsed: extracted.modelUsed,
      });
    } finally {
      // 원본 사진 즉시 폐기 (보관 금지)
      imageBuffer.fill(0);
      imageBuffer = null;
    }
  } catch (err) {
    console.error('[extract-roster] failed:', err);
    return NextResponse.json(
      { error: '명단을 읽지 못했어요. 잠시 후 다시 시도해 주세요.' },
      { status: 500 }
    );
  }
}
