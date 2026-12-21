/**
 * 명단 사진 등록 공용 유틸
 * - 서버(추출/일괄 저장)와 클라이언트(미리보기/중복 확인)가 같은 규칙을 사용합니다.
 */

export interface RosterExtractedRow {
  name: string;
  parentPhone: string;
}

export interface RosterRowLike {
  name: string;
  parentPhone: string;
}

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

/**
 * 같은 학생으로 볼지 판단
 * - 전화번호(숫자)가 같으면 중복
 * - 이름과 전화번호가 모두 같으면 중복 (전화번호 없는 줄 포함)
 */
export function isDuplicateStudent(a: RosterRowLike, b: RosterRowLike): boolean {
  const aName = (a.name || '').trim();
  const bName = (b.name || '').trim();
  const aPhone = phoneKey(a.parentPhone);
  const bPhone = phoneKey(b.parentPhone);
  if (aPhone && bPhone && aPhone === bPhone) return true;
  if (aName && bName && aName === bName && aPhone === bPhone) return true;
  return false;
}
