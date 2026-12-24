import { GoogleGenAI } from '@google/genai';
import { anonymizePii, restorePii } from './pii';
import {
  DifficultyThresholds,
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
import {
  DEFAULT_DIFFICULTY_THRESHOLDS,
  QuestionClassStat,
  classifyCorrectRate,
  computeQuestionClassStats,
  normalizeThresholds,
} from './difficulty';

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

// ============================================================================
// 학부모 문자 후처리 — 과한 부사·이모지·상투적 회신 유도 문장 제거
// ============================================================================

/** 이모지·장식용 특수 기호 (모델이 혹시 출력해도 문자에 남지 않도록 안전 제거) */
const EMOJI_ORNAMENT_REGEX =
  /[\u{1F000}-\u{1FAFF}\u{1F1E6}-\u{1F1FF}\u{2190}-\u{21FF}\u{2300}-\u{23FF}\u{2460}-\u{24FF}\u{25A0}-\u{25CA}\u{25CC}-\u{25FF}\u{2600}-\u{27BF}\u{2900}-\u{297F}\u{2B00}-\u{2BFF}\u{3030}\u{303D}\u{3297}\u{3299}\u{FE0F}\u{200D}]/gu;

/** 과한 부사·과장 표현 — 단어 뒤 공백/문장부호가 올 때만 제거 */
export const EXCESSIVE_ADVERBS = [
  '매우',
  '정말',
  '굉장히',
  '아주',
  '무척',
  '상당히',
  '훌륭하게',
  '탁월하게',
  '놀랍게도',
  '대단히',
  '완벽하게',
  '엄청',
  '너무',
  '진짜',
] as const;

const EXCESSIVE_ADVERB_REGEX = new RegExp(
  `(^|[\\s"'(\\[])(?:${EXCESSIVE_ADVERBS.join('|')})(?=[\\s,.]|$)`,
  'g'
);

/** 상투적인 회신 유도 문장: '궁금한 점은 편하게 회신 주세요.' / '언제든 편하게 연락 주시면 됩니다.' 등 */
const REPLY_REQUEST_SENTENCE_REGEX =
  /(?:^|\s)[^.!?\n]*(?:궁금(?:한|하신)?\s*(?:점|사항|것|부분)[^.!?\n]*(?:회신|연락|문의|답장)|편하게\s*(?:회신|연락|문의|답장)|언제든(?:지)?\s*(?:편하게\s*)?(?:회신|연락|문의|답장))[^.!?\n]*[.!?]?/g;

/** 상투적인 인사·감사 마무리: '안녕하세요', '감사합니다' 등 */
const GREETING_CLOSING_REGEX =
  /(?:^|\s)[^.!?\n]*(?:안녕하세요|안녕하십니까|감사합니다|감사드립니다|고맙습니다)[^.!?\n]*[.!?]?/g;

export function sanitizeParentSmsText(raw: string): string {
  let text = (raw || '').replace(EMOJI_ORNAMENT_REGEX, '');
  text = text.replace(REPLY_REQUEST_SENTENCE_REGEX, ' ');
  text = text.replace(GREETING_CLOSING_REGEX, ' ');
  text = text.replace(EXCESSIVE_ADVERB_REGEX, '$1');
  // 문항 번호(예: '4번')는 분석 탭에서만 확인 — 학부모 문자 본문에는 쓰지 않음
  text = text.replace(/\d+\s*번\s*/g, '');
  // 대괄호 표식은 쓰지 않고 내용만 남김
  text = text.replace(/\[([^\]\n]{1,40})\]/g, '$1');
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').replace(/\s+([.,!?])/g, '$1').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** 받침 유무에 따른 조사 선택 (예: pickParticle('미분', '을', '를') → '를') */
export function pickParticle(word: string, withBatchim: string, withoutBatchim: string): string {
  const trimmed = (word || '').trim();
  if (!trimmed) return withoutBatchim;
  const last = trimmed.charCodeAt(trimmed.length - 1);
  if (last >= 0xac00 && last <= 0xd7a3) {
    return (last - 0xac00) % 28 > 0 ? withBatchim : withoutBatchim;
  }
  return withoutBatchim;
}

function ensureSentenceEnd(text: string): string {
  const trimmed = (text || '').trim();
  if (!trimmed) return '';
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/**
 * 이전 주차 이력 — 실제 저장된 점수 기록·이전 제출에서만 만든 요약.
 * 데이터가 없으면 라우트에서 빈 배열을 넘기고, 프롬프트는 '이력 없음'으로 처리한다(지어내기 방지).
 */
export interface SmsPreviousHistoryItem {
  weekKey: string;
  weekLabel: string;
  examTitle: string;
  score: number | null;
  classAverage: number | null;
  wrongErrorTypes?: string[];
  wrongUnits?: string[];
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
  /** 반명 (첫 줄 '[반명] [이름] [주차] 수업 안내입니다.'에 사용) */
  className?: string;
  settings: TeacherSettings;
  subject?: SubjectPreset;
  weekLabel: string;
  /** 그 주차에 저장된 메모1 (공개·문자 반영용). 다른 주차 메모는 쓰지 않음 */
  memo1?: string;
  lessonProgress?: string;
  lessonHomework?: string;
  lessonNotes?: string;
  /** 반 정답률 4구간 임계값 (없으면 settings.difficultyThresholds → 기본 30/50/70) */
  difficultyThresholds?: DifficultyThresholds;
  /** 문항별 반 정답률·난이도 라벨 (라우트에서 계산해 전달) */
  questionStats?: QuestionClassStat[];
  /** 이전 주차 시험 점수·오답 원인 이력 (실제 기록만, 최신순). 없으면 지어내지 않는다 */
  previousHistory?: SmsPreviousHistoryItem[];
}): Promise<{ draftText: string; usedGemini: boolean; modelUsed: string }> {
  const client = getGeminiClient();
  const { smsOptions, defaultNextHomework } = params.settings;
  const academyName = (params.settings.academyName || '').trim();
  const instructorName = (params.settings.instructorName || '').trim();
  const defaultNotice = (params.settings.defaultNotice || '').trim();
  // 포함 항목 토글 — false인 항목은 프롬프트와 폴백 둘 다에서 깔끔하게 제외한다
  const includeScore = smsOptions.includeScore !== false;
  const includeClassAverage = smsOptions.includeClassAverage === true;
  const includeClassAnalysis = smsOptions.includeClassAnalysis !== false;
  const includePersonalAnalysis = smsOptions.includePersonalAnalysis !== false;
  const includePreviousHistory = smsOptions.includePreviousHistory !== false;
  const includeMemo1 = smsOptions.includeMemo1 !== false;
  const includeWrongItems = smsOptions.includeWrongItems !== false;
  const includeNextHomework = smsOptions.includeNextHomework !== false;
  const exam = params.exam || null;
  const submission = params.submission || null;
  const analyses = params.analyses || [];
  const examLinked = Boolean(exam && submission);
  const classAverage = params.classAverage ?? 0;
  const weekLabel = params.weekLabel || exam?.weekLabel || '';
  const memo1 = (params.memo1 ?? '').trim();
  const thresholds = normalizeThresholds(
    params.difficultyThresholds ?? params.settings.difficultyThresholds ?? DEFAULT_DIFFICULTY_THRESHOLDS
  );
  const [t1, t2, t3] = thresholds;

  const homework =
    (params.lessonHomework ?? exam?.lessonHomework ?? '') ||
    defaultNextHomework ||
    exam?.nextHomework;
  const progress = params.lessonProgress ?? exam?.lessonProgress ?? '';
  const notes = params.lessonNotes ?? exam?.lessonNotes ?? '';

  const subjectName = getSubjectLabel(params.subject || params.settings.subjectPreset);
  const subjectHint = getSubjectHint(params.subject || params.settings.subjectPreset);
  const className = (params.className || '').trim() || `${subjectName}반`;
  const modelUsed = GEMINI_MODELS.sms[0];
  // 첫 줄 — 학원명·강사명이 비어 있으면 기존 "[반명] [이름] [주차] 수업 안내입니다." 그대로
  const headerLine = `${academyName ? `${academyName} ` : ''}${className} ${params.student.name} ${weekLabel} 수업 안내입니다.${instructorName ? ` (${instructorName})` : ''}`;
  const headerTemplate = `${academyName ? `${academyName} ` : ''}${className} [[STUDENT_NAME]] ${weekLabel} 수업 안내입니다.${instructorName ? ` (${instructorName})` : ''}`;

  const wrongItemsBase = examLinked ? analyses.filter((a) => !a.isCorrect) : [];
  const statByNumber = new Map<number, QuestionClassStat>();
  for (const st of params.questionStats || []) statByNumber.set(st.questionNumber, st);

  // 틀린 문항마다 실제 반 정답률(맞은 수/채점 수)과 임계값 기반 난이도 라벨을 붙임
  const wrongItems = wrongItemsBase.map((w) => {
    const stat = statByNumber.get(w.questionNumber);
    const unitName =
      stat?.unitName ||
      exam?.questions.find((q) => q.questionNumber === w.questionNumber)?.unitName ||
      '';
    const classCorrectRate = stat?.correctRate ?? null;
    return {
      ...w,
      unitName,
      classCorrectRate,
      classCorrectCount: stat?.correctCount ?? null,
      classGradedCount: stat?.gradedCount ?? null,
      classDifficulty: stat?.difficultyLabel ?? classifyCorrectRate(classCorrectRate, thresholds),
    };
  });

  if (client) {
    const classStatsLines = (params.questionStats || [])
      .map((st) => {
        const ratePart =
          st.correctRate === null
            ? '채점 전'
            : `반 정답률 ${st.correctRate}% (맞은 수 ${st.correctCount}/채점 수 ${st.gradedCount})`;
        const labelPart = st.difficultyLabel ? `난이도 '${st.difficultyLabel}'` : '난이도 미분류';
        const pendingPart = st.pendingCount > 0 ? ` · 판독 보류 ${st.pendingCount}명 제외` : '';
        return `- ${st.questionNumber}번 (${st.unitName}): ${ratePart} → ${labelPart}${pendingPart}`;
      })
      .join('\n');

    const wrongLines = wrongItems
      .map((w) => {
        const unitLabel = w.unitName || '단원 미분류';
        if (w.status === 'HOLD_ILLEGIBLE' || w.errorType === '판독 보류') {
          return `- [단원/유형: ${unitLabel}] 판독 보류(HOLD_ILLEGIBLE) — 원인·난이도 추측 금지, "${unitLabel} 영역은 답안 판독이 불확실한 문항으로, 다음 수업에서 직접 확인 후 개별 피드백이 진행될 예정입니다." 흐름으로만 쓰세요.`;
        }
        const ratePart =
          w.classCorrectRate === null
            ? '반 정답률 채점 전'
            : `반 정답률 ${w.classCorrectRate}% (맞은 수 ${w.classCorrectCount}/채점 수 ${w.classGradedCount})`;
        const labelPart = w.classDifficulty ? `난이도 '${w.classDifficulty}'` : '난이도 미분류';
        return `- [단원/유형: ${unitLabel}] ${ratePart} → ${labelPart} · 오답 유형: ${w.errorType} · 풀이 분석: ${w.causeSummary || '입력 없음'}`;
      })
      .join('\n');

    const examCoreLines: string[] = [];
    if (examLinked && exam && submission) {
      examCoreLines.push(`- 시험명: ${exam.title} (${exam.weekLabel})`);
      if (includeScore) {
        examCoreLines.push(`- 점수: ${submission.score ?? '미채점'}점 / ${submission.totalScore}점`);
      }
      if (includeClassAverage) {
        examCoreLines.push(`- 반 평균: ${classAverage}점`);
      }
      if (includeClassAnalysis || includePersonalAnalysis) {
        examCoreLines.push(`- 문항별 반 정답률 (채점된 제출 기준, 맞은 수/채점 수):\n${classStatsLines || '- 없음'}`);
      }
      if (includePersonalAnalysis && includeWrongItems) {
        examCoreLines.push(`- [틀린 문항과 반 정답률]:\n${wrongLines || '- 없음 (틀린 문항 없음)'}`);
      }
    }
    const examInfoBlock =
      examLinked && exam && submission && examCoreLines.length > 0
        ? examCoreLines.join('\n')
        : '- 이번 주차에는 시험 결과가 연결되어 있지 않습니다. 점수·문항 번호·오답 원인·등수 같은 시험 관련 내용을 절대 지어내지 마세요.';

    const optionsBlock = `- 점수 포함: ${includeScore ? 'ON' : 'OFF'}
- 반 평균 포함: ${includeClassAverage ? 'ON' : 'OFF'}
- 반 전체 분석 포함: ${includeClassAnalysis ? 'ON' : 'OFF'}
- 개인화된 분석 포함: ${includePersonalAnalysis ? 'ON' : 'OFF'}
- 이전 주차 흐름 포함: ${includePreviousHistory ? 'ON' : 'OFF'}
- 개별 메모(메모1) 포함: ${includeMemo1 ? 'ON' : 'OFF'}
- 숙제 포함: ${includeNextHomework ? 'ON' : 'OFF'}
- 틀린 문항/원인 포함: ${includeWrongItems && includePersonalAnalysis ? 'ON' : 'OFF'}`;

    const previousHistoryItems = params.previousHistory || [];
    const previousHistoryBlock = includePreviousHistory
      ? previousHistoryItems.length > 0
        ? `- 이전 주차 이력 (실제 저장된 기록만. 여기 없는 내용은 절대 지어내지 마세요):\n${previousHistoryItems
            .map((h) => {
              const scorePart = h.score === null ? '미채점' : `${h.score}점`;
              const avgPart = h.classAverage === null ? '' : ` (반 평균 ${h.classAverage}점)`;
              const errPart = h.wrongErrorTypes?.length ? ` · 오답 원인: ${h.wrongErrorTypes.join(', ')}` : '';
              const unitPart = h.wrongUnits?.length ? ` · 오답 단원: ${h.wrongUnits.join(', ')}` : '';
              return `  · ${h.weekLabel} ${h.examTitle}: ${scorePart}${avgPart}${errPart}${unitPart}`;
            })
            .join('\n')}`
        : '- 이전 주차 이력: 없음 (지난 시험·이전 제출에 대한 내용을 절대 지어내지 마세요)'
      : '- 이전 주차 이력: 이번 문자에는 포함하지 않습니다. 지난 시험·지난주 오답·이전 주차 점수를 절대 언급하지 마세요.';

    const classAnalysisGuide = `[반 전체 분석 — 딱 1~2줄, 별도 문단]
- 반 정답률이 낮은(최상·상) 단원/유형에 대한 내용만 묶어 정확히 1~2문장으로 압축하세요. 단원/유형 이름만 쓰고 난이도 라벨이나 퍼센트 수치는 쓰지 마세요.
  - 예: "이번 시험은 [단원/유형] 영역의 반 정답률이 낮아 전체 해설이 진행될 예정입니다."
  - 반 정답률이 낮은 문항이 없으면 반 전체 난이도에 대한 1문장만 쓰거나 이 문단을 생략하세요.
- 이 문단에는 개인의 오답 원인·풀이 과정·보완 방향을 쓰지 마세요. 문항 번호(예: '4번')도 쓰지 마세요.`;

    const personalHistoryRule = includePreviousHistory
      ? `  4) 이전 주차 이력이 있으면 가장 최근 1~2개만 짧게 언급해 흐름을 짚기. 이때 주차 표기·시험명·점수는 적힌 그대로 인용하고 임의로 바꾸거나 줄여 쓰지 마세요. 이력이 '없음'이면 이번 시험 풀이 근거만 쓰고 지난 시험·지난주 오답을 절대 지어내지 마세요.
  5) 필요한 다음 개별 보완 방향 (다음 수업에서 무엇을 확인·보완할지, 무엇을 풀어 오면 되는지)`
      : `  4) 필요한 다음 개별 보완 방향 (다음 수업에서 무엇을 확인·보완할지, 무엇을 풀어 오면 되는지)
- 이전 주차·지난 시험·지난주 오답·이전 점수는 언급하지 마세요.`;

    const personalAnalysisGuide = `[개인화된 분석 — 본문의 메인, 별도 문단으로 가장 길고 구체적으로]
- [틀린 문항과 반 정답률] 데이터만 근거로 이 학생만의 풀이를 분석하세요.
  1) 어느 단원/유형에서 막혔는지
  2) 각 오답의 구체적 원인(풀이 분석: 계산 실수·조건 누락·개념 혼동·식 세우기 오류 등)
  3) 틀린 문항들에서 반복되는 오답 원인 패턴 (예: 계산 실수가 여러 문항에서 반복되는지, 개념 부족이 겹치는지)
${personalHistoryRule}
- 반 전체가 어려워한 영역에서 막힌 경우에도 반 전체 난이도 설명은 길게 늘어놓지 말고, 막힌 지점에만 집중하세요.
- 난이도 구간 라벨('최상', '상', '중', '하')과 반 정답률 퍼센트 수치는 학부모 문자 본문에 쓰지 마세요. 필요하면 '반 전체가 어려워한 영역' 정도로만 짧게 표현하세요.
- 판독 보류 문항은 "[단원/유형] 영역은 답안 판독이 불확실한 문항으로, 다음 수업에서 직접 확인 후 개별 피드백이 진행될 예정입니다." 흐름으로만 쓰고 원인·난이도는 추측하지 마세요.
- 대괄호 [ ]는 출력에 쓰지 말고 단원/유형 이름과 오답 원인만 조사가 자연스럽게 이어지도록 다듬어 쓰세요.
- 틀린 문항이 없으면 "오답 문항은 없습니다. 현재 풀이 상태를 유지하고 있습니다." 한 문장으로 쓰세요.`;

    const analysisGuideSections: string[] = [];
    if (includeClassAnalysis) analysisGuideSections.push(classAnalysisGuide);
    if (includePersonalAnalysis && includeWrongItems) analysisGuideSections.push(personalAnalysisGuide);
    const examAnalysisBlock =
      examLinked && analysisGuideSections.length > 0
        ? `- 반 정답률 4구간 기준(반 정답률 %): 0~${t1}% = 최상(고난도), ${t1 + 1}~${t2}% = 상(정답률이 낮은 문항), ${t2 + 1}~${t3}% = 중(오답이 나뉜 유형), ${t3 + 1}~100% = 하(기본 문항)\n\n${analysisGuideSections.join('\n\n')}`
        : '';

    const skeletonLines: string[] = [];
    skeletonLines.push(`- 첫 줄: "${headerTemplate}"`);
    if (includeNextHomework) {
      skeletonLines.push(
        '- 진도/숙제: "오늘 진도는 [오늘 진도]였습니다. 숙제는 [오늘 숙제]입니다." (입력이 없는 항목은 그 문장만 생략. [오늘 진도]가 받침으로 끝나면 "이었습니다"로 쓰세요. 대괄호 [ ]는 출력에 쓰지 마세요.)'
      );
    } else {
      skeletonLines.push(
        '- 진도: "오늘 진도는 [오늘 진도]였습니다." (입력이 없으면 이 문장을 생략. [오늘 진도]가 받침으로 끝나면 "이었습니다"로 쓰세요. 숙제 문장은 넣지 마세요. 대괄호 [ ]는 출력에 쓰지 마세요.)'
      );
    }
    if (includeScore && includeClassAverage) {
      skeletonLines.push(
        '- 시험 결과(시험 연동 시에만): "이번 시험 점수는 [점수]점이며, 반 평균은 [평균]점입니다."'
      );
    } else if (includeScore) {
      skeletonLines.push('- 시험 결과(시험 연동 시에만): "이번 시험 점수는 [점수]점입니다."');
    } else if (includeClassAverage) {
      skeletonLines.push('- 시험 결과(시험 연동 시에만): "이번 시험의 반 평균은 [평균]점입니다."');
    }
    if (includeClassAnalysis) {
      skeletonLines.push('- 반 전체 분석(시험 연동 시에만, 별도 문단): 아래 [반 전체 분석] 규칙대로 딱 1~2줄.');
    }
    if (includePersonalAnalysis && includeWrongItems) {
      skeletonLines.push(
        '- 개인화된 분석(시험 연동 시에만, 별도 문단, 본문의 메인): 아래 [개인화된 분석] 규칙대로 개인 분석을 가장 구체적이고 길게.'
      );
    }
    if (includeMemo1) {
      skeletonLines.push(
        '- 메모1·전달사항은 입력이 있을 때만 맨 뒤에 사실 위주 1~2문장으로 덧붙이세요. 없으면 넣지 마세요.'
      );
    } else {
      skeletonLines.push(
        '- 전달사항(그외)은 입력이 있을 때만 맨 뒤에 사실 위주 1~2문장으로 덧붙이세요. 개별 메모(메모1)는 문자에 넣지 마세요.'
      );
    }
    if (defaultNotice) {
      skeletonLines.push(
        '- 고정 전달사항: 아래 "고정 전달사항" 내용을 사실 그대로 맨 마지막 문단으로 덧붙이세요. 이미 전달사항(그외)에 같은 내용이 있으면 반복하지 마세요.'
      );
    }
    skeletonLines.push('- 위 골격 외의 문장(인사, 격려, 당부, 회신 요청)은 덧붙이지 마세요.');

    const rawPrompt = `당신은 한국 중소학원 강사의 학부모 안내 문자를 작성하는 비서입니다.
과목 지침: ${subjectHint}

[문체 — 무미건조한 실무체(하십시오체)]
1. 인사말·감정·칭찬·격려·평가성 수식어를 절대 넣지 마세요. '안녕하세요', '감사합니다', '수고하셨습니다', '격려 부탁드립니다' 같은 상투적 인사·맺음말과 '완벽한', '뛰어난', '훌륭한' 같은 칭찬성 표현을 쓰지 마세요.
2. 과한 부사와 과장 표현을 쓰지 마세요. (매우, 정말, 굉장히, 아주, 무척, 상당히, 훌륭하게, 탁월하게, 놀랍게도, 대단히, 완벽하게, 엄청, 너무, 진짜 등 금지)
3. 이모지와 장식용 특수 기호를 절대 넣지 마세요.
4. 조사(은/는, 이/가, 을/를, 에서, 으로, 이며)를 살린 완결된 한국어 문장으로만 쓰세요. '오늘 진도: ...' 같은 개조식 나열을 쓰지 마세요.
5. '궁금한 점은 편하게 회신 주세요' 같은 회신 유도 문장을 넣지 마세요.
6. 분량 제한은 없습니다. 다만 반 전체에 대한 분석은 딱 1~2줄로 압축하고, 개인에 대한 분석을 본문의 메인으로 충분히 구체적이고 길게 쓰세요. 반 전체 분석·개인화 분석이 OFF이면 해당 문단은 쓰지 마세요.
7. 종결 어미는 담백하고 자연스러운 하십시오체로 쓰세요. 딱딱한 '~진행합니다.', '~확인합니다.', '~점검합니다.', '~실시합니다.' 대신 '~진행이 필요할 것 같습니다.', '~됩니다.', '~풀어 오면 됩니다.', '~진행될 예정입니다.', '~확인하면 될 것 같습니다.' 같은 표현을 쓰세요.
8. 문항 번호(예: '4번', '6번')는 학부모 문자 본문에 절대 쓰지 마세요.
9. 어떤 AI 서비스명, 앱 이름, 워터마크, 광고 문구도 절대 넣지 마세요. 강사가 직접 쓴 실무 문자처럼 작성하세요.
10. '학생'이라는 단어는 첫 줄 외에는 쓰지 마세요. 본문에서 '[[STUDENT_NAME]] 학생은', '이 학생은'처럼 '학생'을 붙이지 말고, 주어 없이 단원·풀이 내용으로 바로 서술하세요. (예: "삼각함수의 덧셈정리 영역에서는 ...", "이번 시험에서 계산 실수가 반복되어 ...") '학생'이 꼭 필요하더라도 본문 전체에서 1회를 넘기지 마세요.
11. 첫 줄에 학원명·반명·이름·주차·강사명을 이미 적었으므로 본문에서 학원명·반명·주차·강사명을 다시 반복하지 마세요. 이번 시험은 시험명을 길게 다시 쓰지 말고 '이번 시험'으로 지칭하세요. 같은 문장 끝('~입니다')이나 '다음 수업에서'를 문단마다 기계적으로 반복하지 마세요.

[문장 골격 — 이 순서와 문단 구성을 그대로 사용. 문단은 빈 줄로 구분]
${skeletonLines.join('\n')}

[포함 항목 ON/OFF — OFF인 항목은 관련 문장·문단·정보를 절대 넣지 마세요]
${optionsBlock}

[학생 및 수업 정보]
- 반명: ${className}
- 과목: ${subjectName}
- 학생명: [[STUDENT_NAME]]
- 주차: ${weekLabel}
- 학원명: ${academyName || '(입력 없음)'}
- 강사명: ${instructorName || '(입력 없음)'}
- 오늘 진도: ${progress || '(입력 없음)'}
- 오늘 숙제: ${homework || '(입력 없음)'}
- 전달사항(그외): ${notes || '(입력 없음)'}
- 고정 전달사항: ${defaultNotice || '(입력 없음)'}
- 공개 참고 메모(메모1): ${includeMemo1 ? (memo1 || '없음') : '(이번 문자에는 포함하지 않음)'}
${previousHistoryBlock}
${examInfoBlock}
${examAnalysisBlock}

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
      const cleaned = sanitizeParentSmsText(restored);
      if (cleaned.length > 20) {
        return { draftText: cleaned, usedGemini: true, modelUsed: result.modelUsed };
      }
    }
  }

  // 결정적(Deterministic) 폴백 — 무미건조 실무체(하십시오체), 인사·감정·칭찬·부사·이모지·회신 유도 0
  const paragraphs: string[] = [];

  // 첫 줄 — 학원명·강사명이 비어 있으면 기존 형식 그대로
  paragraphs.push(headerLine);

  // 진도/숙제
  const lessonParts: string[] = [];
  if (progress.trim()) {
    const p = progress.trim();
    lessonParts.push(`오늘 진도는 ${p}${pickParticle(p, '이었습니다', '였습니다')}.`);
  }
  if (includeNextHomework && homework) lessonParts.push(`숙제는 ${homework}입니다.`);
  if (lessonParts.length > 0) paragraphs.push(lessonParts.join(' '));

  // 시험 결과 + 반 전체 분석(1~2줄) + 개인화된 분석(메인 문단)
  if (examLinked && exam && submission) {
    const hasScore = includeScore && submission.score !== null;
    if (hasScore && includeClassAverage) {
      paragraphs.push(`이번 시험 점수는 ${submission.score}점이며, 반 평균은 ${classAverage}점입니다.`);
    } else if (hasScore) {
      paragraphs.push(`이번 시험 점수는 ${submission.score}점입니다.`);
    } else if (includeClassAverage) {
      paragraphs.push(`이번 시험의 반 평균은 ${classAverage}점입니다.`);
    }

    if (includeClassAnalysis) {
      // 1) 반 전체 분석 — 딱 1~2줄로 압축 (반 정답률 낮은 단원/유형만)
      const hardUnits: string[] = [];
      for (const st of params.questionStats || []) {
        if (
          (st.difficultyLabel === '최상' || st.difficultyLabel === '상') &&
          st.unitName &&
          !hardUnits.includes(st.unitName)
        ) {
          hardUnits.push(st.unitName);
        }
      }
      if (hardUnits.length > 0) {
        paragraphs.push(
          `이번 시험은 ${hardUnits.slice(0, 2).join(', ')} 영역의 반 정답률이 낮아 전체 해설이 진행될 예정입니다.`
        );
      } else if ((params.questionStats || []).length > 0) {
        paragraphs.push('이번 시험은 반 정답률이 전반적으로 높은 편이었습니다.');
      }
    }

    if (includePersonalAnalysis && includeWrongItems) {
      if (wrongItems.length === 0) {
        paragraphs.push('오답 문항은 없습니다. 현재 풀이 상태를 유지하고 있습니다.');
      } else {
        // 2) 개인화된 분석 — 별도 문단의 메인 (이 학생의 데이터만 근거로)
        const personalLines: string[] = [];
        const prevWithScore = includePreviousHistory
          ? (params.previousHistory || []).find((h) => h.score !== null)
          : undefined;
        if (prevWithScore && submission.score !== null) {
          personalLines.push(
            `지난 ${prevWithScore.weekLabel} ${prevWithScore.examTitle}에서는 ${prevWithScore.score}점이었습니다.`
          );
        }
        const errorCounts = new Map<string, number>();
        for (const w of wrongItems) {
          const unitLabel = w.unitName ? `${w.unitName} 영역` : '오답 문항';
          if (w.status === 'HOLD_ILLEGIBLE' || w.errorType === '판독 보류') {
            personalLines.push(
              `${unitLabel}은 답안 판독이 불확실한 문항으로, 다음 수업에서 직접 확인 후 개별 피드백이 진행될 예정입니다.`
            );
            continue;
          }
          const errorLabel = (w.errorType || '오답').trim();
          errorCounts.set(errorLabel, (errorCounts.get(errorLabel) || 0) + 1);
          const cause = (w.causeSummary || '').trim();
          const causePart = cause ? ` ${ensureSentenceEnd(cause)}` : '';
          personalLines.push(
            `${unitLabel}은 ${errorLabel}${pickParticle(errorLabel, '이', '가')} 원인으로 확인됩니다.${causePart}`
          );
        }
        if (errorCounts.size > 0) {
          personalLines.push('다음 수업에서 이 부분의 개별 보완이 진행될 예정입니다.');
        }
        let dominantError = '';
        for (const [label, count] of errorCounts) {
          if (count >= 2 && (!dominantError || count > (errorCounts.get(dominantError) || 0))) {
            dominantError = label;
          }
        }
        if (dominantError) {
          personalLines.push(
            `틀린 문항에서 ${dominantError}${pickParticle(dominantError, '이', '가')} 반복되어 이번 기간의 주요 보완 지점으로 확인됩니다.`
          );
        }
        if (dominantError === '계산 실수') {
          personalLines.push('풀이 과정을 단계별로 적으며 검산하는 습관이 필요할 것 같습니다.');
        } else if (dominantError === '개념 부족') {
          personalLines.push('해당 개념을 다시 정리하고 유사 문항을 풀어 오면 됩니다.');
        } else if (errorCounts.size === 0) {
          personalLines.push('오답 문항은 다음 수업 전까지 다시 풀어 오면 됩니다.');
        }
        paragraphs.push(personalLines.join(' '));
      }
    }
  }

  // 전달사항·메모1·고정 전달사항은 있을 때만 사실 위주로 덧붙임
  if (notes.trim()) {
    paragraphs.push(`전달사항은 다음과 같습니다. ${ensureSentenceEnd(notes)}`);
  }
  if (includeMemo1 && memo1) {
    paragraphs.push(`참고로 ${ensureSentenceEnd(memo1)}`);
  }
  if (defaultNotice && !notes.includes(defaultNotice)) {
    paragraphs.push(ensureSentenceEnd(defaultNotice));
  }

  return {
    draftText: sanitizeParentSmsText(paragraphs.join('\n\n')),
    usedGemini: false,
    modelUsed: 'fallback',
  };
}

/**
 * 평균·반 정답률·최다 오답 문항 Top 3 계산 (순수 코드 0원 — LLM 호출 없음)
 * - 문항별 반 정답률은 맞은 수/채점 수 기준 (판독 보류는 분모에서 제외, 채점 전이면 null)
 * - 임계값(기본 30/50/70)에 따라 난이도 라벨 최상/상/중/하를 붙인다
 */
export function computeExamStatistics(
  exam: Exam,
  submissions: ExamSubmission[],
  thresholds?: DifficultyThresholds
) {
  const scored = submissions.filter((s) => typeof s.score === 'number');
  const classAverage =
    scored.length > 0
      ? Math.round((scored.reduce((acc, s) => acc + (s.score || 0), 0) / scored.length) * 10) / 10
      : 0;

  const questionStats = computeQuestionClassStats(exam, submissions, thresholds);
  const wrongRates = questionStats.map((st) => ({
    question: st.question,
    questionNumber: st.questionNumber,
    wrongCount: st.wrongCount,
    wrongRate: st.wrongRate,
    correctCount: st.correctCount,
    gradedCount: st.gradedCount,
    pendingCount: st.pendingCount,
    correctRate: st.correctRate,
    difficultyLabel: st.difficultyLabel,
    studentIds: st.wrongStudentIds,
  }));

  const top3Wrong = [...wrongRates]
    .sort((a, b) => b.wrongCount - a.wrongCount || a.question.questionNumber - b.question.questionNumber)
    .slice(0, 3);

  return {
    classAverage,
    scoredCount: scored.length,
    wrongRates,
    top3Wrong,
    questionStats,
  };
}
