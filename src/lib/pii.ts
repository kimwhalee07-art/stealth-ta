export interface PiiMapping {
  studentToken: string;
  phoneToken: string;
  studentName: string;
  parentPhone: string;
}

/**
 * 외부 AI API(Gemini) 전송 전 학생 실명·학부모 전화번호를 익명 토큰으로 치환합니다.
 */
export function anonymizePii(
  text: string,
  studentName: string,
  parentPhone: string
): { anonymizedText: string; mapping: PiiMapping } {
  const mapping: PiiMapping = {
    studentToken: '[[STUDENT_NAME]]',
    phoneToken: '[[PARENT_PHONE]]',
    studentName: studentName.trim(),
    parentPhone: parentPhone.trim(),
  };

  let anonymizedText = text;
  if (mapping.studentName) {
    anonymizedText = anonymizedText.split(mapping.studentName).join(mapping.studentToken);
  }
  if (mapping.parentPhone) {
    anonymizedText = anonymizedText.split(mapping.parentPhone).join(mapping.phoneToken);
    const digitsOnly = mapping.parentPhone.replace(/\D/g, '');
    if (digitsOnly.length >= 8) {
      anonymizedText = anonymizedText.split(digitsOnly).join(mapping.phoneToken);
    }
  }
  // 일반 전화번호 패턴 추가 마스킹
  anonymizedText = anonymizedText.replace(/01[016789]-?\d{3,4}-?\d{4}/g, mapping.phoneToken);

  return { anonymizedText, mapping };
}

/**
 * 외부 AI API 응답 수신 후 익명 토큰을 원래 학생 실명·연락처로 복원합니다.
 */
export function restorePii(text: string, mapping: PiiMapping): string {
  let restored = text;
  if (mapping.studentName) {
    restored = restored.split(mapping.studentToken).join(mapping.studentName);
  }
  if (mapping.parentPhone) {
    restored = restored.split(mapping.phoneToken).join(mapping.parentPhone);
  }
  return restored;
}
