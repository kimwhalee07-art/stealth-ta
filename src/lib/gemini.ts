import { GoogleGenAI } from '@google/genai';
import { anonymizePii, restorePii } from './pii';
import {
  Exam,
  ExamQuestion,
  ExamSubmission,
  QuestionAnalysis,
  Student,
  SubjectPreset,
  TeacherSettings,
} from './types';

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({ apiKey });
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY);
}

/**
 * Step 1: 시험지·답지 PDF 1회 파싱 → 문항 메타데이터만 추출
 * 원본 PDF 버퍼는 이 함수 종료 즉시 메모리에서 참조 해제(보관 금지).
 */
export async function parseExamPdfMetadata(params: {
  pdfBuffer: Buffer;
  fileName: string;
  subject: SubjectPreset;
}): Promise<{ questions: ExamQuestion[]; usedGemini: boolean }> {
  const client = getGeminiClient();

  if (client) {
    try {
      const base64 = params.pdfBuffer.toString('base64');
      const prompt = `당신은 한국 중·고등 학원 시험지 메타데이터 추출기입니다.
첨부된 시험지/답지 PDF를 1회 분석해 시중 교재 원문 문장이나 이미지를 그대로 복제하지 말고, 아래 JSON 배열 스키마로 문항 메타데이터만 추출하세요.
- questionNumber (정수, 1부터 시작)
- unitName (단원명, 짧게)
- difficulty ('하' | '중' | '상' | '최상')
- correctAnswer (정답 문자열)
- points (배점 숫자, 합계 100 기준 추정)
- solutionTrapSummary (AI가 새로 작성한 핵심 풀이/함정 요약 1~2문장, 원문 복제 금지)

반드시 순수 JSON 배열만 출력하세요.`;

      const response = await client.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: [
          {
            role: 'user',
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType: 'application/pdf',
                  data: base64,
                },
              },
            ],
          },
        ],
      });

      const raw = (response.text || '').trim().replace(/^```json\s*/i, '').replace(/```$/, '').trim();
      const parsed = JSON.parse(raw) as ExamQuestion[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return {
          usedGemini: true,
          questions: parsed.map((q, idx) => ({
            questionNumber: Number(q.questionNumber) || idx + 1,
            unitName: String(q.unitName || '핵심 단원'),
            difficulty: (['하', '중', '상', '최상'].includes(q.difficulty) ? q.difficulty : '중') as ExamQuestion['difficulty'],
            correctAnswer: String(q.correctAnswer || ''),
            points: Number(q.points) || Math.round((100 / parsed.length) * 10) / 10,
            solutionTrapSummary: String(q.solutionTrapSummary || ''),
          })),
        };
      }
    } catch (err) {
      console.error('[parseExamPdfMetadata] Gemini fallback:', err);
    }
  }

  // GEMINI_API_KEY 미설정 또는 파싱 폴백 시 과목별 구조화 메타데이터 반환
  const templates: Record<SubjectPreset, ExamQuestion[]> = {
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
  };

  return {
    usedGemini: false,
    questions: templates[params.subject] || templates.math,
  };
}

/**
 * Step 3-A: 풀이 원인 분석 (Pro/Thinking급 모델 사용, 판독 불가 시 '판독 보류' — 추측 금지)
 */
export async function analyzeSolutionCauses(params: {
  exam: Exam;
  student: Student;
  existingAnalyses: QuestionAnalysis[];
  pageImagesBase64?: string[];
}): Promise<{ analyses: QuestionAnalysis[]; usedGemini: boolean; modelUsed: string }> {
  const client = getGeminiClient();
  const modelUsed = 'gemini-3.8-flash';

  if (client) {
    try {
      const rawPrompt = `당신은 중소학원 강사를 보조하는 채점·오답 원인 분석기입니다.
학생 [[STUDENT_NAME]]의 시험(${params.exam.title}) 문항 메타데이터와 답안 기록을 바탕으로 틀린 문항의 원인을 분석하세요.

절대 규칙:
1. 글씨가 흐리거나 지우개 자국 등으로 판독이 불확실하면 절대 추측하지 말고 errorType="판독 보류", status="HOLD_ILLEGIBLE", causeSummary="판독 보류 — 강사 직접 확인 필요"로 출력하세요.
2. errorType은 반드시 '계산 실수' | '개념 부족' | '백지' | '판독 보류' 중 하나만 사용하세요.
3. 문항 메타데이터: ${JSON.stringify(params.exam.questions)}
4. 현재 채점/오답 입력: ${JSON.stringify(params.existingAnalyses)}

순수 JSON 배열만 출력하세요:
[{"questionNumber":1,"studentAnswer":"","isCorrect":false,"errorType":"개념 부족","causeSummary":"","status":"ANALYZED"}]`;

      const { anonymizedText, mapping } = anonymizePii(rawPrompt, params.student.name, params.student.parentPhone);

      const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [
        { text: anonymizedText },
      ];
      for (const img of (params.pageImagesBase64 || []).slice(0, 3)) {
        const cleaned = img.replace(/^data:image\/\w+;base64,/, '');
        if (cleaned) {
          parts.push({ inlineData: { mimeType: 'image/jpeg', data: cleaned } });
        }
      }

      const response = await client.models.generateContent({
        model: modelUsed,
        contents: [{ role: 'user', parts }],
      });

      const restored = restorePii((response.text || '').trim(), mapping)
        .replace(/^```json\s*/i, '')
        .replace(/```$/, '')
        .trim();
      const parsed = JSON.parse(restored) as QuestionAnalysis[];
      if (Array.isArray(parsed)) {
        return { usedGemini: true, modelUsed, analyses: parsed };
      }
    } catch (err) {
      console.error('[analyzeSolutionCauses] Gemini fallback:', err);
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
        causeSummary: item.causeSummary || '답안 표기 판독 불가 — 추측 금지 원칙에 따라 판독 보류 처리(강사 직접 확인 필요).',
      };
    }
    return item;
  });

  return { usedGemini: false, modelUsed: `${modelUsed} (fallback)`, analyses: refined };
}

/**
 * Step 3-B: 학부모 문자 생성 (Flash-Lite급 모델 사용)
 * - 메모2(강사 비공개)는 파라미터 자체를 받지 않음 (물리 차단)
 * - 외부 API 전송 시 학생 실명·전화번호 익명 치환 후 복원
 * - 학부모/학생 노출 브랜드·워터마크 0
 */
export async function generateParentSms(params: {
  exam: Exam;
  student: Student; // Student 타입에는 publicMemo(메모1)만 존재
  submission: ExamSubmission;
  analyses: QuestionAnalysis[];
  classAverage: number;
  settings: TeacherSettings;
}): Promise<{ draftText: string; usedGemini: boolean; modelUsed: string }> {
  const client = getGeminiClient();
  const modelUsed = 'gemini-3.5-flash-lite';
  const { smsOptions, toneSamples, subjectPreset, defaultNextHomework } = params.settings;
  const homework = params.exam.nextHomework || defaultNextHomework;

  const wrongItems = params.analyses.filter((a) => !a.isCorrect);
  const subjectName = subjectPreset === 'math' ? '수학' : subjectPreset === 'english' ? '영어' : '국어';

  if (client) {
    try {
      const sampleText = toneSamples.filter((s) => s.trim()).join('\n---\n');
      const rawPrompt = `당신은 한국 중소학원 강사의 말투를 그대로 복제해 학부모 안내 문자를 작성하는 비서입니다.

[필수 준수 규칙]
1. 어떤 AI 서비스명, 앱 이름, 워터마크, 광고 문구도 절대 넣지 마세요. 강사가 직접 쓴 자연스러운 문자처럼 작성하세요.
2. 판독 보류(HOLD_ILLEGIBLE) 문항은 원인을 추측하지 말고 "직접 확인 후 개별 피드백 예정"으로만 언급하세요.
3. 강사의 기존 학부모 문자 말투 예시를 참고해 어조·인사말·맺음말을 자연스럽게 맞추세요:
${sampleText || '(기본 정중하고 따뜻한 학원 강사 말투)'}

[포함 항목 ON/OFF]
- 점수 포함: ${smsOptions.includeScore ? 'ON' : 'OFF'}
- 반 평균 비교 포함: ${smsOptions.includeClassAverage ? 'ON' : 'OFF'}
- 틀린 문항/원인 포함: ${smsOptions.includeWrongItems ? 'ON' : 'OFF'}
- 다음 수업·숙제 포함: ${smsOptions.includeNextHomework ? 'ON' : 'OFF'}
- 격려 멘트 포함: ${smsOptions.includeEncouragement ? 'ON' : 'OFF'}

[학생 및 시험 정보]
- 과목: ${subjectName}
- 학생명: [[STUDENT_NAME]]
- 시험명: ${params.exam.title} (${params.exam.weekLabel})
- 점수: ${params.submission.score ?? '미채점'}점 / ${params.submission.totalScore}점 (반 평균: ${params.classAverage}점)
- 공개 참고 메모(메모1): ${params.student.publicMemo || '없음'}
- 오답 분석: ${JSON.stringify(wrongItems)}
- 다음 수업·숙제: ${homework || '추후 안내'}

한국어 문자 본문만 출력하세요.`;

      const { anonymizedText, mapping } = anonymizePii(rawPrompt, params.student.name, params.student.parentPhone);
      const response = await client.models.generateContent({
        model: modelUsed,
        contents: [{ role: 'user', parts: [{ text: anonymizedText }] }],
      });

      const restored = restorePii((response.text || '').trim(), mapping);
      if (restored.length > 20) {
        return { draftText: restored, usedGemini: true, modelUsed };
      }
    } catch (err) {
      console.error('[generateParentSms] Gemini fallback:', err);
    }
  }

  // 결정적(Deterministic) 고품질 한국어 폴백 문자 생성 (브랜드/워터마크 0)
  const greeting =
    toneSamples[0]?.includes('어머니 안녕하세요')
      ? `어머니 안녕하세요. ${params.student.name} 학생 ${params.exam.weekLabel} 테스트 결과 안내드립니다.`
      : `안녕하세요 어머니, ${params.student.name} 학생 ${params.exam.weekLabel} 수업 테스트 결과 전달드립니다.`;

  const paragraphs: string[] = [greeting];

  if (smsOptions.includeScore && params.submission.score !== null) {
    const avgPart = smsOptions.includeClassAverage ? ` (반 평균 ${params.classAverage}점)` : '';
    paragraphs.push(`이번 시험 점수는 ${params.submission.score}점/${params.submission.totalScore}점입니다.${avgPart}`);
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

  if (smsOptions.includeNextHomework && homework) {
    paragraphs.push(`다음 수업까지 과제는 ${homework}입니다. 오답 문항 위주로 한 번 더 점검할 수 있게 챙겨주세요.`);
  }

  if (smsOptions.includeEncouragement) {
    const extra = params.student.publicMemo ? ` (${params.student.publicMemo})` : '';
    paragraphs.push(`꾸준히 집중력을 끌어올리고 있으니 집에서도 따뜻한 격려 부탁드립니다.${extra}`);
  }

  return {
    draftText: paragraphs.join('\n\n'),
    usedGemini: false,
    modelUsed: `${modelUsed} (fallback)`,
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
