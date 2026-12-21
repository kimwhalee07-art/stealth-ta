import { GoogleGenAI } from '@google/genai';
import { anonymizePii, restorePii } from './pii';
import { normalizePhone, RosterExtractedRow } from './roster';
import {
  Exam,
  ExamQuestion,
  ExamSubmission,
  MAX_EXAM_SHEET_PAGES,
  QuestionAnalysis,
  Student,
  SubjectPreset,
  TeacherSettings,
  getSubjectLabel,
} from './types';

/**
 * 무료 티어 키에서 실제 호출 가능한 모델 (2026-12-21 실측)
 * - gemini-4-helium  : 응답 확인(추론 thinking 토큰 포함), PDF 파싱·풀이 분석에 사용
 * - gemini-3.8-flash : 응답 확인(무료 티어 간헐 지연/503 있음), 예비 모델
 * - gemini-3.5-flash-lite : 응답 확인(빠름), 학부모 문자 생성에 사용
 * 무료 티어에서 gemini-4-carbon / neon / gemini-pro-latest / gemini-3.1-pro-preview 는
 * limit: 0 (RESOURCE_EXHAUSTED)으로 호출 불가.
 */
export const GEMINI_MODELS = {
  parse: ['gemini-4-helium', 'gemini-3.8-flash'],
  roster: ['gemini-4-helium', 'gemini-3.8-flash'],
  analysis: ['gemini-4-helium', 'gemini-3.8-flash'],
  sms: ['gemini-3.5-flash-lite'],
} as const;

const SUBJECT_HINTS: Record<string, string> = {
  korean:
    '국어: 지문 근거·선지 대조, 화자/표현상 특징, 문법·매체 개념, 오독 지점 중심으로 설명하세요.',
  math: '수학: 단원 개념, 계산 실수 지점, 조건 해석, 풀이 단계 누락 중심으로 설명하세요.',
  english:
    '영어: 어휘·어법·빈칸·순서·삽입 등 유형별 근거 문장과 오답 함정 중심으로 설명하세요.',
  history:
    '한국사: 시대 순서, 사건·인물·정책의 인과 관계, 사료 해석의 핵심 근거 중심으로 설명하세요.',
  social:
    '사회(통합사회·사회탐구): 개념 정의, 자료 해석, 제도·이론 비교와 사례 적용 중심으로 설명하세요.',
  science:
    '과학(통합과학·물리·화학·생명·지구과학): 개념 원리, 단위·부호, 실험·그래프 해석 중심으로 설명하세요.',
  essay:
    '논술: 논제 파악, 주장·근거의 타당성, 논리 전개와 반론 처리 중심으로 설명하세요.',
};

export function getSubjectHint(subject: SubjectPreset | undefined | null): string {
  if (subject && SUBJECT_HINTS[subject]) return SUBJECT_HINTS[subject];
  const label = getSubjectLabel(subject);
  return `${label} 과목의 특성에 맞게 핵심 개념, 조건 해석, 오답 원인 중심으로 설명하세요.`;
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({ apiKey });
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

type GenParts = Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>;

/**
 * 모델 폴백 체인: 앞 모델이 실패(부하/한도/지연)하면 다음 모델로 재시도합니다.
 */
async function generateTextWithFallback(
  client: GoogleGenAI,
  models: readonly string[],
  parts: GenParts,
  options?: { maxOutputTokens?: number }
): Promise<{ text: string; modelUsed: string } | null> {
  for (const model of models) {
    try {
      const response = await client.models.generateContent({
        model,
        contents: [{ role: 'user', parts }],
        ...(options?.maxOutputTokens
          ? { config: { maxOutputTokens: options.maxOutputTokens } }
          : {}),
      });
      const text = (response.text || '').trim();
      if (text) return { text, modelUsed: model };
    } catch (err) {
      console.error(`[gemini] ${model} 호출 실패, 다음 모델 시도:`, err);
    }
  }
  return null;
}

/** 텍스트에서 JSON 배열만 추출 (코드펜스/설명 문장이 섞여도 동작) */
function extractJsonArray(raw: string): unknown[] | null {
  const cleaned = raw.replace(/```(?:json)?/gi, '').trim();
  try {
    const direct = JSON.parse(cleaned);
    if (Array.isArray(direct)) return direct;
  } catch {
    // 아래에서 괄호 범위 추출 시도
  }
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(cleaned.slice(start, end + 1));
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // ignore
    }
  }
  return null;
}

function normalizeQuestions(rawList: unknown[]): ExamQuestion[] {
  const list = rawList.filter((q): q is Record<string, unknown> => Boolean(q && typeof q === 'object'));
  if (list.length === 0) return [];
  return list.map((q, idx) => ({
    questionNumber: Number(q.questionNumber) || idx + 1,
    unitName: String(q.unitName || '핵심 단원'),
    difficulty: (['하', '중', '상', '최상'].includes(String(q.difficulty))
      ? String(q.difficulty)
      : '중') as ExamQuestion['difficulty'],
    correctAnswer: String(q.correctAnswer ?? ''),
    points: Number(q.points) || Math.round((100 / list.length) * 10) / 10,
    solutionTrapSummary: String(q.solutionTrapSummary || ''),
  }));
}

/**
 * Step 1: 시험지·답지 PDF 1회 분석 → 문항 정보만 추출
 * 원본 PDF 버퍼는 이 함수 종료 즉시 메모리에서 참조 해제(보관 금지).
 */
export async function parseExamPdfMetadata(params: {
  pdfBuffer: Buffer;
  fileName: string;
  subject: SubjectPreset;
}): Promise<{ questions: ExamQuestion[]; usedGemini: boolean; modelUsed?: string }> {
  const client = getGeminiClient();

  if (client) {
    const base64 = params.pdfBuffer.toString('base64');
    const subjectLabel = getSubjectLabel(params.subject);
    const prompt = `당신은 한국 중·고등 학원 시험지 문항 정리 도구입니다.
첨부된 시험지/답지 PDF를 분석해 시중 교재 원문 문장이나 이미지를 그대로 복제하지 말고, 아래 JSON 배열 형식으로 문항 정보만 추출하세요.
과목: ${subjectLabel} (${getSubjectHint(params.subject)})
각 항목:
- questionNumber (정수, 1부터 시작)
- unitName (단원명, 짧게)
- difficulty ('하' | '중' | '상' | '최상')
- correctAnswer (정답 문자열)
- points (배점 숫자, 합계 100 기준 추정)
- solutionTrapSummary (핵심 풀이/함정 요약 1~2문장, 원문 복제 금지)

반드시 순수 JSON 배열만 출력하세요.`;

    const result = await generateTextWithFallback(client, GEMINI_MODELS.parse, [
      { text: prompt },
      { inlineData: { mimeType: 'application/pdf', data: base64 } },
    ]);

    if (result) {
      const parsed = extractJsonArray(result.text);
      if (parsed) {
        const questions = normalizeQuestions(parsed);
        if (questions.length > 0) {
          return { usedGemini: true, modelUsed: result.modelUsed, questions };
        }
      }
    }
  }

  // GEMINI_API_KEY 미설정 또는 폴백 시 과목별 구조화 문항 반환
  const templates: Record<string, ExamQuestion[]> = {
    math: [
      { questionNumber: 1, unitName: '함수의 극한', difficulty: '하', correctAnswer: '4', points: 15, solutionTrapSummary: '0/0 부정형 인수분해 약분 후 대입. 부호 실수 주의.' },
      { questionNumber: 2, unitName: '미분계수와 도함수', difficulty: '중', correctAnswer: '-2', points: 15, solutionTrapSummary: '미분계수 정의식 h 계수 맞춤 필수.' },
      { questionNumber: 3, unitName: '접선의 방정식', difficulty: '중', correctAnswer: 'y=3x-1', points: 20, solutionTrapSummary: '곡선 밖 점에서의 접선은 접점 (t, f(t)) 설정이 핵심.' },
      { questionNumber: 4, unitName: '극대와 극소', difficulty: '상', correctAnswer: '12', points: 25, solutionTrapSummary: "f'(x)=0 근 중 부호 변화가 없는 중근 제외 확인." },
      { questionNumber: 5, unitName: '정적분의 활용', difficulty: '최상', correctAnswer: '27/4', points: 25, solutionTrapSummary: '교점 구간 분리 및 넓이 양수 보정 필수.' },
    ],
    english: [
      { questionNumber: 1, unitName: '주제·요지 추론', difficulty: '하', correctAnswer: '3', points: 20, solutionTrapSummary: '역접 연결어(However) 이후 필자 주장 문장 집중.' },
      { questionNumber: 2, unitName: '어법성 판단', difficulty: '중', correctAnswer: '4', points: 20, solutionTrapSummary: '관계대명사 what vs 접속사 that 선행사 유무 판별.' },
      { questionNumber: 3, unitName: '빈칸 추론', difficulty: '상', correctAnswer: '2', points: 30, solutionTrapSummary: '핵심 키워드 재진술(paraphrasing) 구조 파악.' },
      { questionNumber: 4, unitName: '문장 삽입', difficulty: '상', correctAnswer: '5', points: 30, solutionTrapSummary: '지시사(this/such)와 대명사 지시 대상 연결 확인.' },
    ],
    korean: [
      { questionNumber: 1, unitName: '독서(사실적 이해)', difficulty: '하', correctAnswer: '2', points: 20, solutionTrapSummary: '지문 내 조건절과 선지 서술어 1:1 대조.' },
      { questionNumber: 2, unitName: '독서(추론적 이해)', difficulty: '상', correctAnswer: '5', points: 30, solutionTrapSummary: '비례/반비례 인과 방향 뒤바뀜 함정 주의.' },
      { questionNumber: 3, unitName: '현대시 표현상 특징', difficulty: '중', correctAnswer: '1', points: 25, solutionTrapSummary: '화자의 정서 변화 지점과 시상 전개 방식 확인.' },
      { questionNumber: 4, unitName: '고전소설 서술 특징', difficulty: '중', correctAnswer: '3', points: 25, solutionTrapSummary: '인물 호칭 변화에 따른 발화 주체 구분 필수.' },
    ],
    history: [
      { questionNumber: 1, unitName: '고대 국가의 성장', difficulty: '하', correctAnswer: '2', points: 25, solutionTrapSummary: '시대 순서와 주요 왕·정책 대응 관계 확인.' },
      { questionNumber: 2, unitName: '삼국 통일과 남북국', difficulty: '중', correctAnswer: '4', points: 25, solutionTrapSummary: '사료의 화자·시점을 먼저 판별.' },
      { questionNumber: 3, unitName: '고려의 통치 체제', difficulty: '중', correctAnswer: '1', points: 25, solutionTrapSummary: '중앙·지방 제도의 목적과 시행 시기 구분.' },
      { questionNumber: 4, unitName: '조선 후기 사회 변동', difficulty: '상', correctAnswer: '5', points: 25, solutionTrapSummary: '경제·신분 변화가 정치·사상에 미친 영향 연결.' },
    ],
    social: [
      { questionNumber: 1, unitName: '자연과 인간', difficulty: '하', correctAnswer: '3', points: 25, solutionTrapSummary: '자연관 변화와 기술 발달의 관계 파악.' },
      { questionNumber: 2, unitName: '시장과 경제 활동', difficulty: '중', correctAnswer: '2', points: 25, solutionTrapSummary: '수요·공급 변동 요인과 균형 가격 변화 추론.' },
      { questionNumber: 3, unitName: '정의와 법', difficulty: '중', correctAnswer: '4', points: 25, solutionTrapSummary: '정의론 구분과 사례 적용.' },
      { questionNumber: 4, unitName: '문화와 다양성', difficulty: '상', correctAnswer: '1', points: 25, solutionTrapSummary: '문화 상대주의와 보편 윤리의 한계 비교.' },
    ],
    science: [
      { questionNumber: 1, unitName: '물질의 규칙성', difficulty: '하', correctAnswer: '2', points: 25, solutionTrapSummary: '원소 주기율표와 화학 결합의 관계 확인.' },
      { questionNumber: 2, unitName: '역학과 에너지', difficulty: '중', correctAnswer: '4', points: 25, solutionTrapSummary: '힘의 합성·에너지 보존 식의 단위·부호 주의.' },
      { questionNumber: 3, unitName: '세포와 물질대사', difficulty: '중', correctAnswer: '3', points: 25, solutionTrapSummary: '효소 작용 조건과 ATP 사용 과정 구분.' },
      { questionNumber: 4, unitName: '지구 시스템과 변화', difficulty: '상', correctAnswer: '5', points: 25, solutionTrapSummary: '판 경계 유형과 지각 변동 양상 대응.' },
    ],
    essay: [
      { questionNumber: 1, unitName: '논제 분석', difficulty: '중', correctAnswer: '예시', points: 40, solutionTrapSummary: '논제의 핵심 개념어와 논증 방향 정리 필요.' },
      { questionNumber: 2, unitName: '근거 제시와 반론', difficulty: '상', correctAnswer: '예시', points: 60, solutionTrapSummary: '주장에 대한 반론과 재반박 구조 필요.' },
    ],
  };

  return {
    usedGemini: false,
    questions: templates[params.subject] || templates.math,
  };
}

/** 명단 사진에서 뽑은 이름·전화번호만 정리 (헤더 줄/빈 줄 제거) */
function normalizeRosterRows(rawList: unknown[]): RosterExtractedRow[] {
  const rows: RosterExtractedRow[] = [];
  const headerWords = new Set([
    '이름',
    '성명',
    '학생명',
    '연락처',
    '전화번호',
    '휴대폰',
    '휴대폰번호',
    '번호',
    'name',
    'phone',
    'tel',
  ]);

  for (const item of rawList) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const name = String(obj.name ?? obj.studentName ?? obj['이름'] ?? '')
      .replace(/\s+/g, ' ')
      .trim();
    const rawPhone = obj.parentPhone ?? obj.phone ?? obj.phoneNumber ?? obj['전화번호'] ?? obj['연락처'] ?? '';
    const parentPhone = normalizePhone(String(rawPhone ?? ''));
    if (!name && !parentPhone) continue;
    if (!parentPhone && (headerWords.has(name) || headerWords.has(name.toLowerCase()))) continue;
    rows.push({ name, parentPhone });
    if (rows.length >= 120) break;
  }
  return rows;
}

/**
 * 명단 사진(종이 명단·출석부·엑셀 화면 등)에서 이름과 전화번호만 추출
 * - 원본 이미지 버퍼는 이 함수가 끝나면 호출부에서 즉시 폐기합니다(보관 금지).
 */
export async function extractRosterFromImage(params: {
  imageBuffer: Buffer;
  mimeType: string;
}): Promise<{ rows: RosterExtractedRow[]; modelUsed: string } | null> {
  const client = getGeminiClient();
  if (!client) return null;

  const base64 = params.imageBuffer.toString('base64');
  const prompt = `당신은 한국 학원 강사의 학생 명단 사진을 정리하는 도구입니다.
첨부된 사진(인쇄물, 손글씨, 엑셀·표 화면, 출석부 등 어떤 형태든)에서 학생의 "이름"과 "전화번호"만 빠짐없이 추출하세요.

규칙:
1. 학생 한 명을 {"name":"이름","parentPhone":"전화번호"} 객체 하나로 만들고, 사진에 나온 순서대로 JSON 배열에 담으세요.
2. 이름과 전화번호 외의 정보(학교, 학년, 성별, 메모, 주소, 번호표 등)는 절대 추출하지 말고 다른 필드도 만들지 마세요.
3. "이름", "성명", "연락처", "전화번호", "번호" 같은 표 머리글 줄은 학생으로 넣지 마세요.
4. 전화번호가 없는 줄은 parentPhone을 빈 문자열("")로 두세요.
5. 숫자 오인식에 주의하세요. 0/O, 1/l/I, 8/B, 5/S, 6/G를 구분하고 보이는 숫자를 정확히 옮기세요. 전화번호는 010-1234-5678 형태로 정리하세요.
6. 사진이 기울어져 있거나 글씨가 조금 흐려도 읽을 수 있는 만큼 정확히 읽으세요. 확실히 읽을 수 없는 값은 추측하지 말고 빈 문자열로 두세요.
7. 반드시 순수 JSON 배열만 출력하세요. 설명 문장이나 코드 펜스를 붙이지 마세요.

예: [{"name":"김민준","parentPhone":"010-1234-5678"},{"name":"이서아","parentPhone":""}]`;

  const result = await generateTextWithFallback(client, GEMINI_MODELS.roster, [
    { text: prompt },
    { inlineData: { mimeType: params.mimeType, data: base64 } },
  ]);
  if (!result) return null;

  const parsed = extractJsonArray(result.text);
  if (!parsed) return null;

  return { rows: normalizeRosterRows(parsed), modelUsed: result.modelUsed };
}

/**
 * Step 3-A: 풀이 원인 분석 (추론 모델 사용, 판독 불가 시 '판독 보류' — 추측 금지)
 */
export async function analyzeSolutionCauses(params: {
  exam: Exam;
  student: Student;
  existingAnalyses: QuestionAnalysis[];
  pageImagesBase64?: string[];
  subject?: SubjectPreset;
}): Promise<{ analyses: QuestionAnalysis[]; usedGemini: boolean; modelUsed: string }> {
  const client = getGeminiClient();
  const subjectHint = getSubjectHint(params.subject);

  if (client) {
    // base64 JPEG/PNG/WebP 이미지만 첨부 (형식이 맞지 않는 항목은 건너뜀)
    const attachedPages = (params.pageImagesBase64 || [])
      .slice(0, MAX_EXAM_SHEET_PAGES)
      .map((img) => {
        const m = /^data:image\/(jpeg|jpg|png|webp);base64,(.+)$/i.exec(img.trim());
        if (!m) return null;
        const ext = m[1].toLowerCase();
        return { mimeType: ext === 'jpg' ? 'image/jpeg' : `image/${ext}`, data: m[2] };
      })
      .filter((x): x is { mimeType: string; data: string } => Boolean(x));
    const rawPrompt = `당신은 중소학원 강사를 보조하는 채점·오답 원인 분석기입니다.
학생 [[STUDENT_NAME]]의 시험(${params.exam.title}) 문항 정보와 답안 기록을 바탕으로 틀린 문항의 원인을 분석하세요.
과목 지침: ${subjectHint}

절대 규칙:
1. 글씨가 흐리거나 지우개 자국 등으로 판독이 불확실하면 절대 추측하지 말고 errorType="판독 보류", status="HOLD_ILLEGIBLE", causeSummary="판독 보류 — 강사 직접 확인 필요"로 출력하세요.
2. errorType은 반드시 '계산 실수' | '개념 부족' | '백지' | '판독 보류' 중 하나만 사용하세요.
3. 이미 정답으로 표시된 문항은 errorType="정답", isCorrect=true 로 유지하세요.
4. 문항 정보: ${JSON.stringify(params.exam.questions)}
5. 현재 채점/오답 입력: ${JSON.stringify(params.existingAnalyses)}
6. 첨부된 사진은 이 학생의 답안지 1쪽부터 순서대로 총 ${attachedPages.length}장입니다. 앞쪽 몇 장만 보지 말고 첨부된 모든 쪽을 끝까지 확인해 전체 문항을 분석하세요. 문항이 여러 쪽에 걸쳐 있거나 뒷쪽에 이어지는 경우에도 빠뜨리지 마세요.

순수 JSON 배열만 출력하세요:
[{"questionNumber":1,"studentAnswer":"","isCorrect":false,"errorType":"개념 부족","causeSummary":"","status":"ANALYZED"}]`;

    const { anonymizedText, mapping } = anonymizePii(
      rawPrompt,
      params.student.name,
      params.student.parentPhone
    );

    const parts: GenParts = [{ text: anonymizedText }];
    for (const img of attachedPages) {
      parts.push({ inlineData: img });
    }

    const result = await generateTextWithFallback(client, GEMINI_MODELS.analysis, parts);
    if (result) {
      const restored = restorePii(result.text, mapping);
      const parsed = extractJsonArray(restored) as QuestionAnalysis[] | null;
      if (parsed && parsed.length > 0) {
        return { usedGemini: true, modelUsed: result.modelUsed, analyses: parsed };
      }
    }
  }

  // Fallback: 기존 분석 유지하되 판독 불가 키워드가 있으면 강제로 '판독 보류' 적용 (추측 금지)
  const refined: QuestionAnalysis[] = params.existingAnalyses.map((item) => {
    const isIllegible =
      item.status === 'HOLD_ILLEGIBLE' ||
      item.errorType === '판독 보류' ||
      /불가|흐림|\?{2,}/.test(item.studentAnswer);

    if (isIllegible) {
      return {
        ...item,
        isCorrect: false,
        errorType: '판독 보류',
        status: 'HOLD_ILLEGIBLE',
        causeSummary:
          item.causeSummary || '답안 표기 판독 불가 — 추측 금지 원칙에 따라 판독 보류 처리(강사 직접 확인 필요).',
      };
    }
    return item;
  });

  return { usedGemini: false, modelUsed: 'fallback', analyses: refined };
}

/**
 * Step 3-B: 학부모 문자 생성 (Flash-Lite급 모델 사용)
 * - 메모2(강사 비공개)는 파라미터 자체를 받지 않음 (물리 차단)
 * - 외부 API 전송 시 학생 실명·전화번호 익명 치환 후 복원
 * - 시험 결과가 연결되면(exam + submission) 점수·오답 분석 + 메모1 + 오늘 진도/숙제/그외를 통합
 * - 시험이 없거나 시험지·분석이 없는 학생이면 시험 내용을 지어내지 않고
 *   오늘 진도/숙제/그외 + 그 주차 메모1만으로 수업 안내 문자를 만듦
 */
export async function generateParentSms(params: {
  exam?: Exam | null;
  student: Student; // Student 타입에는 publicMemo(메모1)만 존재
  submission?: ExamSubmission | null;
  analyses?: QuestionAnalysis[];
  classAverage?: number;
  settings: TeacherSettings;
  subject?: SubjectPreset;
  weekLabel: string;
  /** 그 주차에 저장된 메모1 (공개·문자 반영용). 다른 주차 메모는 쓰지 않음 */
  memo1?: string;
  lessonProgress?: string;
  lessonHomework?: string;
  lessonNotes?: string;
}): Promise<{ draftText: string; usedGemini: boolean; modelUsed: string }> {
  const client = getGeminiClient();
  const { smsOptions, toneSamples, defaultNextHomework } = params.settings;
  const exam = params.exam || null;
  const submission = params.submission || null;
  const analyses = params.analyses || [];
  const examLinked = Boolean(exam && submission);
  const classAverage = params.classAverage ?? 0;
  const weekLabel = params.weekLabel || exam?.weekLabel || '';
  const memo1 = (params.memo1 ?? '').trim();

  const homework =
    (params.lessonHomework ?? exam?.lessonHomework ?? '') ||
    defaultNextHomework ||
    exam?.nextHomework;
  const progress = params.lessonProgress ?? exam?.lessonProgress ?? '';
  const notes = params.lessonNotes ?? exam?.lessonNotes ?? '';

  const wrongItems = examLinked ? analyses.filter((a) => !a.isCorrect) : [];
  const subjectName = getSubjectLabel(params.subject || params.settings.subjectPreset);
  const subjectHint = getSubjectHint(params.subject || params.settings.subjectPreset);
  const modelUsed = GEMINI_MODELS.sms[0];

  if (client) {
    const sampleText = toneSamples.filter((s) => s.trim()).join('\n---\n');
    const examInfoBlock = examLinked && exam && submission
      ? `- 시험명: ${exam.title} (${exam.weekLabel})
- 점수: ${submission.score ?? '미채점'}점 / ${submission.totalScore}점 (반 평균: ${classAverage}점)
- 공개 참고 메모(메모1): ${memo1 || '없음'}
- 오답 분석: ${JSON.stringify(wrongItems)}`
      : `- 공개 참고 메모(메모1): ${memo1 || '없음'}`;

    const examRule = examLinked
      ? `4. [오늘 진도]·[오늘 숙제]·[전달사항]이 입력되어 있으면 세 항목을 하나도 빠뜨리지 말고 학생의 시험 결과·틀린 문항·메모1과 함께 한 편의 자연스러운 문자에 녹여 쓰세요. 특히 [오늘 진도]는 어떤 내용을 배웠는지 한 문장 안에 반드시 포함하세요. 입력이 비어 있는 항목만 언급하지 마세요.`
      : `4. 이번 주차에는 이 학생의 시험 결과(점수·오답)가 연결되어 있지 않습니다. 점수, 문항 번호, 오답 원인, 등수 같은 시험 관련 내용은 절대 지어내거나 언급하지 마세요.
5. [오늘 진도]·[오늘 숙제]·[전달사항]이 입력되어 있으면 세 항목을 하나도 빠뜨리지 말고 학생의 공개 참고 메모(메모1)와 함께 한 편의 자연스러운 수업 안내 문자로 녹여 쓰세요. 특히 [오늘 진도]는 어떤 내용을 배웠는지 한 문장 안에 반드시 포함하세요. 입력이 비어 있는 항목만 언급하지 마세요.`;

    const rawPrompt = `당신은 한국 중소학원 강사의 말투를 그대로 복제해 학부모 안내 문자를 작성하는 비서입니다.
과목 지침: ${subjectHint}

[필수 준수 규칙]
1. 어떤 AI 서비스명, 앱 이름, 워터마크, 광고 문구도 절대 넣지 마세요. 강사가 직접 쓴 자연스러운 문자처럼 작성하세요.
2. 판독 보류(HOLD_ILLEGIBLE) 문항은 원인을 추측하지 말고 "직접 확인 후 개별 피드백 예정"으로만 언급하세요.
3. 강사의 기존 학부모 문자 말투 예시를 참고해 어조·인사말·맺음말을 자연스럽게 맞추세요:
${sampleText || '(기본 정중하고 따뜻한 학원 강사 말투)'}
${examRule}
${examLinked ? '5' : '6'}. 문자는 학부모님이 빠르게 읽을 수 있도록 4~7문장으로 간결하게 쓰세요.

[포함 항목 ON/OFF]
- 격려 멘트 포함: ${smsOptions.includeEncouragement ? 'ON' : 'OFF'}
${examLinked ? `- 점수 포함: ${smsOptions.includeScore ? 'ON' : 'OFF'}
- 반 평균 비교 포함: ${smsOptions.includeClassAverage ? 'ON' : 'OFF'}
- 틀린 문항/원인 포함: ${smsOptions.includeWrongItems ? 'ON' : 'OFF'}
` : ''}- 다음 수업·숙제 포함: ${smsOptions.includeNextHomework ? 'ON' : 'OFF'}

[학생 및 수업 정보]
- 과목: ${subjectName}
- 학생명: [[STUDENT_NAME]]
- 주차: ${weekLabel}
${examInfoBlock}

[이번 수업 전달사항]
- 오늘 진도: ${progress || '(입력 없음)'}
- 오늘 숙제: ${homework || '(입력 없음)'}
- 전달사항(그외): ${notes || '(입력 없음)'}

한국어 문자 본문만 출력하세요.`;

    const { anonymizedText, mapping } = anonymizePii(
      rawPrompt,
      params.student.name,
      params.student.parentPhone
    );
    const result = await generateTextWithFallback(client, GEMINI_MODELS.sms, [
      { text: anonymizedText },
    ]);
    if (result) {
      const restored = restorePii(result.text, mapping);
      if (restored.length > 20) {
        return { draftText: restored, usedGemini: true, modelUsed: result.modelUsed };
      }
    }
  }

  // 결정적(Deterministic) 한국어 폴백 문자 생성 (브랜드/워터마크 0)
  const casualGreeting = toneSamples[0]?.includes('어머니 안녕하세요');
  const greeting = examLinked
    ? casualGreeting
      ? `어머니 안녕하세요. ${params.student.name} 학생 ${weekLabel} 테스트 결과 안내드립니다.`
      : `안녕하세요 어머니, ${params.student.name} 학생 ${weekLabel} 수업 테스트 결과 전달드립니다.`
    : casualGreeting
      ? `어머니 안녕하세요. ${params.student.name} 학생 ${weekLabel} 수업 안내드립니다.`
      : `안녕하세요 어머니, ${params.student.name} 학생 ${weekLabel} 수업 안내 전달드립니다.`;

  const paragraphs: string[] = [greeting];

  if (examLinked && exam && submission) {
    if (smsOptions.includeScore && submission.score !== null) {
      const avgPart = smsOptions.includeClassAverage ? ` (반 평균 ${classAverage}점)` : '';
      paragraphs.push(`이번 시험 점수는 ${submission.score}점/${submission.totalScore}점입니다.${avgPart}`);
    }

    if (smsOptions.includeWrongItems) {
      if (wrongItems.length === 0) {
        paragraphs.push('전 문항을 실수 없이 정확하게 해결했습니다. 풀이 완성도가 매우 뛰어났습니다.');
      } else {
        const summaries = wrongItems.map((w) => {
          if (w.status === 'HOLD_ILLEGIBLE' || w.errorType === '판독 보류') {
            return `${w.questionNumber}번은 답안 표기 확인 후 개별 피드백 예정`;
          }
          return `${w.questionNumber}번(${w.errorType}: ${w.causeSummary})`;
        });
        paragraphs.push(`주요 오답 포인트는 ${summaries.join(', ')}입니다. 수업 중 해당 유형을 다시 점검했습니다.`);
      }
    }
  }

  if (progress) {
    paragraphs.push(`오늘 수업에서는 ${progress} 내용을 다루었습니다.`);
  }

  if (smsOptions.includeNextHomework && homework) {
    paragraphs.push(
      examLinked
        ? `다음 수업까지 과제는 ${homework}입니다. 오답 문항 위주로 한 번 더 점검할 수 있게 챙겨주세요.`
        : `다음 수업까지 과제는 ${homework}입니다. 집에서도 한 번 더 점검할 수 있게 챙겨주세요.`
    );
  }

  if (notes) {
    paragraphs.push(`전달사항: ${notes}`);
  }

  if (smsOptions.includeEncouragement) {
    const extra = memo1 ? ` (${memo1})` : '';
    paragraphs.push(
      examLinked
        ? `꾸준히 집중력을 끌어올리고 있으니 집에서도 따뜻한 격려 부탁드립니다.${extra}`
        : `수업에 성실하게 참여하고 있습니다. 집에서도 따뜻한 격려 부탁드립니다.${extra}`
    );
  } else if (memo1) {
    paragraphs.push(`참고로 ${memo1}`);
  }

  return {
    draftText: paragraphs.join('\n\n'),
    usedGemini: false,
    modelUsed: 'fallback',
  };
}

/**
 * 평균·정답률·최다 오답 문항 Top 3 계산 (순수 코드 0원 — LLM 호출 없음)
 */
export function computeExamStatistics(exam: Exam, submissions: ExamSubmission[]) {
  const scored = submissions.filter((s) => typeof s.score === 'number');
  const classAverage =
    scored.length > 0
      ? Math.round((scored.reduce((acc, s) => acc + (s.score || 0), 0) / scored.length) * 10) / 10
      : 0;

  const totalCount = Math.max(submissions.length, 1);

  const wrongRates = exam.questions.map((q) => {
    const missedSubmissions = submissions.filter((sub) =>
      sub.analyses.some((a) => a.questionNumber === q.questionNumber && !a.isCorrect)
    );
    const wrongCount = missedSubmissions.length;
    const wrongRate = Math.round((wrongCount / totalCount) * 100);
    return {
      question: q,
      wrongCount,
      wrongRate,
      studentIds: missedSubmissions.map((s) => s.studentId),
    };
  });

  const top3Wrong = [...wrongRates]
    .sort((a, b) => b.wrongCount - a.wrongCount || a.question.questionNumber - b.question.questionNumber)
    .slice(0, 3);

  return {
    classAverage,
    scoredCount: scored.length,
    wrongRates,
    top3Wrong,
  };
}
