/**
 * 명단 공용 유틸
 * - 학생 명단 저장 시 전화번호 형식을 서버와 화면에서 같은 규칙으로 정리합니다.
 */

/** 전화번호에서 숫자만 남긴 비교용 키 */
export function phoneKey(raw: string | null | undefined): string {
  return String(raw || '').replace(/\D/g, '');
}

/**
 * 전화번호 정리
 * - 01X 휴대폰(11자리/10자리)은 010-1234-5678 형식으로 하이픈을 넣습니다.
 * - 그 밖의 번호는 숫자만 남깁니다.
 */
export function normalizePhone(raw: string | null | undefined): string {
  const digits = phoneKey(raw);
  if (!digits) return '';
  if (digits.length === 11 && /^01[016789]/.test(digits)) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10 && /^01[016789]/.test(digits)) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 10 && digits.startsWith('02')) {
    return `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 9 && digits.startsWith('02')) {
    return `${digits.slice(0, 2)}-${digits.slice(2, 5)}-${digits.slice(5)}`;
  }
  return digits;
}
