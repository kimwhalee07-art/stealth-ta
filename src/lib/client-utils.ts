export interface CompressedImageResult {
  dataUrl: string;
  widthPx: number;
  heightPx: number;
  sizeBytes: number;
  originalSizeBytes: number;
}

/**
 * 브라우저 Canvas에서 시험지 사진을 긴 변 1,600px 이상 가독성 기준으로 압축합니다.
 * - 원본이 2,000px 초과 시 긴 변 1,800px(>= 1,600px 보장)으로 리사이즈
 * - 원본이 1,600px 미만 시 가독성 기준(긴 변 1,600px)으로 보정
 * - maxLongEdge·quality를 주면 여러 장 업로드 시 용량을 더 줄일 수 있음
 * - maskTopNameRegion 옵션 시 상단 이름 영역(13%)을 자동 마스킹 처리
 */
export async function compressExamSheetImage(
  file: File,
  options: { maskTopNameRegion: boolean; maxLongEdge?: number; quality?: number }
): Promise<CompressedImageResult> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('이미지를 불러올 수 없습니다.'));
      el.src = bitmapUrl;
    });

    const origW = img.naturalWidth || 1600;
    const origH = img.naturalHeight || 2133;
    const longEdge = Math.max(origW, origH);

    // 긴 변 최소 1,600px, 기본 최대 2,000px 유지 (maxLongEdge 지정 시 그 값으로 제한)
    const quality = options.quality ?? 0.84;
    let targetLong = longEdge;
    if (options.maxLongEdge && longEdge > options.maxLongEdge) {
      targetLong = options.maxLongEdge;
    } else if (!options.maxLongEdge && longEdge > 2000) {
      targetLong = 1800;
    } else if (longEdge < 1600) {
      targetLong = 1600;
    }

    const scale = targetLong / longEdge;
    const widthPx = Math.round(origW * scale);
    const heightPx = Math.round(origH * scale);

    const canvas = document.createElement('canvas');
    canvas.width = widthPx;
    canvas.height = heightPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 컨텍스트 초기화에 실패했습니다.');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, widthPx, heightPx);
    ctx.drawImage(img, 0, 0, widthPx, heightPx);

    if (options.maskTopNameRegion) {
      const maskH = Math.round(heightPx * 0.13);
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0, 0, widthPx, maskH);
      ctx.fillStyle = '#E2E8F0';
      ctx.font = `600 ${Math.max(22, Math.round(widthPx * 0.018))}px sans-serif`;
      ctx.fillText('상단 이름 영역 자동 마스킹 완료', 28, Math.round(maskH * 0.58));
    }

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const base64Length = dataUrl.length - 'data:image/jpeg;base64,'.length;
    const sizeBytes = Math.round((base64Length * 3) / 4);

    return {
      dataUrl,
      widthPx,
      heightPx,
      sizeBytes,
      originalSizeBytes: file.size,
    };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

/**
 * 명단 사진을 읽기 좋은 크기(긴 변 1,600~1,800px)의 JPEG로 압축합니다.
 * 휴대폰 원본 사진(수천 px)을 그대로 올리지 않아 전송을 가볍게 유지합니다.
 */
export interface CompressedRosterImage {
  blob: Blob;
  widthPx: number;
  heightPx: number;
  sizeBytes: number;
}

export async function compressRosterImage(file: File): Promise<CompressedRosterImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error('사진 파일만 올릴 수 있어요.');
  }
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('사진을 불러오지 못했어요. 다른 사진으로 다시 시도해 주세요.'));
      el.src = bitmapUrl;
    });

    const origW = img.naturalWidth || 1600;
    const origH = img.naturalHeight || 1200;
    const longEdge = Math.max(origW, origH);
    const targetLong = longEdge > 1800 ? 1800 : longEdge < 1600 ? 1600 : longEdge;
    const scale = targetLong / longEdge;
    const widthPx = Math.max(1, Math.round(origW * scale));
    const heightPx = Math.max(1, Math.round(origH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = widthPx;
    canvas.height = heightPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('사진을 처리하지 못했어요. 다시 시도해 주세요.');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, widthPx, heightPx);
    ctx.drawImage(img, 0, 0, widthPx, heightPx);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error('사진을 처리하지 못했어요. 다시 시도해 주세요.'))),
        'image/jpeg',
        0.86
      );
    });

    return { blob, widthPx, heightPx, sizeBytes: blob.size };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

/**
 * iOS / Android OS 분기 sms: URI 생성
 * - iOS: sms:<phone>&body=<encoded>
 * - Android/기타: sms:<phone>?body=<encoded>
 */
export function buildSmsHref(phone: string, body: string): string {
  const cleanPhone = phone.replace(/[^\d+]/g, '');
  const encoded = encodeURIComponent(body);
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  // iPadOS Safari는 데스크톱용 UA(Macintosh)를 보내므로 터치 지원 여부로 iPad를 함께 판별
  const isIOS =
    /iPhone|iPad|iPod/i.test(ua) ||
    (/Macintosh/i.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1);
  const sep = isIOS ? '&' : '?';
  return `sms:${cleanPhone}${sep}body=${encoded}`;
}

export interface ParsedStudentRow {
  name: string;
  parentPhone: string;
  publicMemo: string;
}

/**
 * 카톡/엑셀 줄 복붙 명단 파싱
 * 지원 형식:
 * - "김민준 010-1234-5678 메모내용"
 * - "김민준\t010-1234-5678\t메모내용"
 * - "김민준, 01012345678, 메모내용"
 */
export function parseBulkStudentLines(raw: string): ParsedStudentRow[] {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const results: ParsedStudentRow[] = [];
  for (const line of lines) {
    // 헤더 줄 건너뛰기
    if (/^(이름|학생명|성명)[\t,\s]/.test(line)) continue;

    const phoneMatch = line.match(/01[016789]-?\d{3,4}-?\d{4}/);
    const rawPhone = phoneMatch ? phoneMatch[0] : '';
    const formattedPhone = rawPhone
      ? rawPhone.replace(/^(\d{3})-?(\d{3,4})-?(\d{4})$/, '$1-$2-$3')
      : '';

    const parts = line
      .split(/[\t,]+/)
      .map((p) => p.trim())
      .filter(Boolean);

    if (parts.length >= 2) {
      const name = parts[0].replace(rawPhone, '').trim();
      const rest = parts
        .slice(1)
        .filter((p) => p !== rawPhone && p !== formattedPhone)
        .join(' ');
      if (name) {
        results.push({ name, parentPhone: formattedPhone, publicMemo: rest });
      }
    } else {
      const withoutPhone = rawPhone ? line.replace(rawPhone, ' ').trim() : line;
      const tokens = withoutPhone.split(/\s+/).filter(Boolean);
      const name = tokens[0] || '';
      const memo = tokens.slice(1).join(' ');
      if (name) {
        results.push({ name, parentPhone: formattedPhone, publicMemo: memo });
      }
    }
  }
  return results;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
