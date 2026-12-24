import {
  ClassRoom,
  Exam,
  ExamSubmission,
  ParentMessage,
  Student,
  TeacherSettings,
  WeekLessonNotes,
  WeeklyMemo,
  WeeklyPrivateMemoRecord,
  WeeklyScoreRecord,
} from './types';

export const DEMO_TEACHER_ID = '00000000-0000-4000-8000-000000000001';
export const DEMO_TEACHER_EMAIL = process.env.DEMO_TEACHER_EMAIL || 'demo-teacher@stealth-ta.local';
export const DEMO_TEACHER_PASSWORD = process.env.DEMO_TEACHER_PASSWORD || 'DemoTeacher!2026Secure';

export interface InternalDemoStoreState {
  teacherId: string;
  settings: TeacherSettings;
  classes: ClassRoom[];
  students: Student[];
  /** 메모2(강사 비공개) — 물리 분리 저장소. 일반 API 응답에 절대 포함되지 않음 */
  privateMemos: Record<string, string>;
  exams: Exam[];
  submissions: ExamSubmission[];
  messages: ParentMessage[];
  weekLessonNotes: WeekLessonNotes[];
  /** 주차별 메모1 (공개·문자 반영용) */
  weeklyMemos: WeeklyMemo[];
  /** 주차별 메모2 (강사 비공개) — 스냅샷에는 포함하지 않음 */
  weeklyPrivateMemos: WeeklyPrivateMemoRecord[];
  scoreHistory: WeeklyScoreRecord[];
}

function buildSampleSheetSvg(studentLabel: string, pageNum: number, note: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200" viewBox="0 0 900 1200">
    <rect width="900" height="1200" fill="#ffffff"/>
    <rect x="36" y="36" width="828" height="1128" fill="none" stroke="#cbd5e1" stroke-width="2"/>
    <rect x="60" y="64" width="780" height="84" fill="#f8fafc" stroke="#94a3b8" stroke-width="1.5"/>
    <text x="84" y="102" font-family="sans-serif" font-size="22" font-weight="700" fill="#0f172a">고2 미적분반 — 12월 4주차 주간 테스트 (${pageNum}p)</text>
    <text x="84" y="132" font-family="sans-serif" font-size="16" fill="#334155">이름 영역: ${studentLabel}  |  보관 시험지 사본</text>
    <line x1="60" y1="184" x2="840" y2="184" stroke="#e2e8f0" stroke-width="1.5"/>
    <text x="72" y="236" font-family="sans-serif" font-size="19" font-weight="600" fill="#1e293b">풀이 기록 (예시 이미지)</text>
    <text x="72" y="280" font-family="sans-serif" font-size="17" fill="#334155">4. cos(α - β) = cosα cosβ + sinα sinβ</text>
    <text x="92" y="316" font-family="sans-serif" font-size="16" fill="#475569">   제2사분면 각도 판정 및 부호 정리 과정</text>
    <text x="72" y="400" font-family="sans-serif" font-size="17" fill="#334155">6. f(g(x))' = f'(g(x)) · g'(x)</text>
    <text x="92" y="436" font-family="sans-serif" font-size="16" fill="#475569">   속미분 항 확인 포인트</text>
    <rect x="72" y="520" width="756" height="120" fill="#f1f5f9" stroke="#cbd5e1"/>
    <text x="96" y="566" font-family="sans-serif" font-size="16" font-weight="600" fill="#1b365d">검토 메모</text>
    <text x="96" y="604" font-family="sans-serif" font-size="15" fill="#334155">${note}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function createInitialDemoState(teacherId = DEMO_TEACHER_ID): InternalDemoStoreState {
  const nowIso = '2026-12-20T09:00:00.000Z';
  const oneYearLater = '2027-12-20T09:00:00.000Z';

  const classId = '11111111-1111-4000-8000-000000000001';
  const examId = '22222222-2222-4000-8000-000000000001';

  const st1 = '33333333-3333-4000-8000-000000000001';
  const st2 = '33333333-3333-4000-8000-000000000002';
  const st3 = '33333333-3333-4000-8000-000000000003';
  const st4 = '33333333-3333-4000-8000-000000000004';
  const st5 = '33333333-3333-4000-8000-000000000005';

  const sub1 = '44444444-4444-4000-8000-000000000001';
  const sub2 = '44444444-4444-4000-8000-000000000002';
  const sub3 = '44444444-4444-4000-8000-000000000003';
  const sub4 = '44444444-4444-4000-8000-000000000004';
  const sub5 = '44444444-4444-4000-8000-000000000005';

  return {
    teacherId,
    settings: {
      subjectPreset: 'math',
      toneSamples: [
        '어머니 안녕하세요. 오늘 미적분 주간 테스트 결과 안내드립니다. 풀이 과정은 차분히 잘 정리했는데, 마지막 부호 계산에서 아쉽게 한 문제 놓쳤습니다. 다음 시간까지 오답 노트 2회독만 부탁드립니다.',
        '안녕하세요 어머니, 이번 주 테스트 수고 많았습니다. 삼각함수 덧셈정리 개념이 조금 흔들려서 수업 후 개별 보충 진행했습니다. 집에서도 공식 유도 한 번씩 점검할 수 있게 챙겨주세요.',
        '',
      ],
      smsOptions: {
        includeScore: true,
        includeWrongItems: true,
        includeNextHomework: true,
        includeEncouragement: true,
        includeClassAverage: false,
        includeClassAnalysis: true,
        includePersonalAnalysis: true,
        includePreviousHistory: true,
        includeMemo1: true,
      },
      defaultNextHomework: '미적분 워크북 p.64~71 (오답 문항 재풀이 포함)',
      academyName: '',
      instructorName: '',
      defaultNotice: '',
      difficultyThresholds: [30, 50, 70],
      updatedAt: nowIso,
    },
    classes: [
      {
        id: classId,
        name: '고2 미적분반',
        subject: 'math',
        scheduleNote: '화·목 19:00~21:30',
        createdAt: nowIso,
      },
    ],
    students: [
      {
        id: st1,
        classId,
        name: '김서연',
        parentPhone: '010-0000-0101',
        publicMemo: '서술형 풀이 정리가 꼼꼼함. 시간 배분만 조금 더 연습 필요',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: st2,
        classId,
        name: '이도윤',
        parentPhone: '010-0000-0102',
        publicMemo: '개념 이해 속도가 빠르나 암산 실수가 잦은 편',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: st3,
        classId,
        name: '박지후',
        parentPhone: '010-0000-0103',
        publicMemo: '삼각함수·합성함수 단원 집중 보강 진행 중',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: st4,
        classId,
        name: '최하은',
        parentPhone: '010-0000-0104',
        publicMemo: '숙제 성실도 최상. 고난도 킬러 문항 도전 단계',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: st5,
        classId,
        name: '정우진',
        parentPhone: '010-0000-0105',
        publicMemo: '최근 결석 이후 진도 보충 완료, 자신감 회복 중',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    privateMemos: {
      [st1]: '어머니가 점수 민감하신 편. 등급 언급보다는 구체적 보완 포인트 위주로 안내할 것.',
      [st2]: '수업 중 졸음 잦음(전날 늦게 자는 듯). 학부모 통화 시 부드럽게 수면 패턴 확인 요청 예정.',
      [st3]: '내신 3등급 → 2등급 목표. 겨울방학 특강 전환 상담 대상.',
      [st4]: '모의고사 대비 심화반 승급 후보. 1월 초 학부모 개별 면담 잡기.',
      [st5]: '타 학원 시간표 겹침 이슈 있음. 목요일 보강 일정 유연하게 배려 필요.',
    },
    exams: [
      {
        id: examId,
        classId,
        title: '미적분 12월 4주차 주간 테스트 (8문항)',
        examDate: '2026-12-20',
        weekKey: '2026-12-W4',
        weekLabel: '2026년 12월 4주차',
        nextHomework: '미적분 워크북 p.64~71 (오답 문항 재풀이 포함)',
        lessonProgress: '삼각함수 덧셈정리 ~ 합성함수 미분법',
        lessonHomework: '미적분 워크북 p.64~71 (오답 재풀이 포함)',
        lessonNotes: '다음 주 화요일 단원평가 예정',
        pdfDiscardedAt: nowIso,
        createdAt: nowIso,
        questions: [
          {
            questionNumber: 1,
            unitName: '수열의 극한',
            difficulty: '하',
            correctAnswer: '3',
            points: 10,
            solutionTrapSummary: '최고차항 계수 비교. 분모 근호 밖으로 꺼낼 때 n>0 부호 확인.',
          },
          {
            questionNumber: 2,
            unitName: '등비급수의 수렴',
            difficulty: '하',
            correctAnswer: '5/2',
            points: 10,
            solutionTrapSummary: '초항과 공비 분리 추출. |r|<1 수렴 조건 누락 주의.',
          },
          {
            questionNumber: 3,
            unitName: '지수·로그함수의 극한',
            difficulty: '중',
            correctAnswer: '2ln3',
            points: 12.5,
            solutionTrapSummary: 'x→0 치환 후 기본 극한꼴 (a^x-1)/x = ln a 변형. 계수 2 누락 함정.',
          },
          {
            questionNumber: 4,
            unitName: '삼각함수의 덧셈정리',
            difficulty: '중',
            correctAnswer: '7/25',
            points: 12.5,
            solutionTrapSummary: '사분면 부호 판정 후 cos(α-β) 전개. 제2사분면 cos 음수 부호 함정.',
          },
          {
            questionNumber: 5,
            unitName: '몫의 미분법',
            difficulty: '중',
            correctAnswer: '-4/9',
            points: 12.5,
            solutionTrapSummary: "분자 미분 시 (f'g - fg') 순서 혼동 및 분모 제곱 누락 주의.",
          },
          {
            questionNumber: 6,
            unitName: '합성함수의 미분법',
            difficulty: '상',
            correctAnswer: '12',
            points: 12.5,
            solutionTrapSummary: "속미분 g'(x) 곱셈 누락이 최다 오답 포인트. x=1 대입 전 도함수 정리.",
          },
          {
            questionNumber: 7,
            unitName: '매개변수 미분법',
            difficulty: '상',
            correctAnswer: '-3/2',
            points: 15,
            solutionTrapSummary: 'dy/dx = (dy/dt)/(dx/dt)에서 분자·분모 뒤바뀜 주의. t=π/3 대입.',
          },
          {
            questionNumber: 8,
            unitName: '이계도함수와 변곡점',
            difficulty: '최상',
            correctAnswer: 'e^2',
            points: 15,
            solutionTrapSummary: "f''(x)=0 해가 변곡점이 되려면 좌우 부호 변화 필수 확인. 정의역 x>0 체크.",
          },
        ],
      },
    ],
    submissions: [
      {
        id: sub1,
        examId,
        studentId: st1,
        score: 87.5,
        totalScore: 100,
        frontNameVerified: true,
        nameCropMasked: true,
        handwritingWarning: false,
        handwritingWarningReason: '',
        warningResolved: false,
        updatedAt: nowIso,
        pages: [
          {
            id: '55555555-5555-4000-8000-000000000001',
            submissionId: sub1,
            pageNumber: 1,
            storagePath: `${teacherId}/${sub1}/page-1.jpg`,
            widthPx: 1600,
            heightPx: 2133,
            sizeBytes: 342100,
            uploadedAt: nowIso,
            retentionExpiresAt: oneYearLater,
            fallbackDataUrl: buildSampleSheetSvg('김서연 (마스킹 완료)', 1, '6번 속미분 계수 2 누락 외 전 문항 안정적 풀이'),
          },
        ],
        analyses: [
          {
            questionNumber: 6,
            studentAnswer: '6',
            isCorrect: false,
            errorType: '계산 실수',
            causeSummary: '합성함수 겉미분은 정확했으나 속미분 상수 2를 곱하는 단계에서 누락함.',
            status: 'ANALYZED',
          },
        ],
      },
      {
        id: sub2,
        examId,
        studentId: st2,
        score: 75.0,
        totalScore: 100,
        frontNameVerified: true,
        nameCropMasked: true,
        handwritingWarning: false,
        handwritingWarningReason: '',
        warningResolved: false,
        updatedAt: nowIso,
        pages: [
          {
            id: '55555555-5555-4000-8000-000000000002',
            submissionId: sub2,
            pageNumber: 1,
            storagePath: `${teacherId}/${sub2}/page-1.jpg`,
            widthPx: 1600,
            heightPx: 2133,
            sizeBytes: 318400,
            uploadedAt: nowIso,
            retentionExpiresAt: oneYearLater,
            fallbackDataUrl: buildSampleSheetSvg('이도윤 (마스킹 완료)', 1, '4번 사분면 부호 착오 및 6번 속미분 암산 누락'),
          },
        ],
        analyses: [
          {
            questionNumber: 4,
            studentAnswer: '-7/25',
            isCorrect: false,
            errorType: '계산 실수',
            causeSummary: '제2사분면 cos 부호를 양수로 잘못 대입해 최종 부호가 반대로 나옴.',
            status: 'ANALYZED',
          },
          {
            questionNumber: 6,
            studentAnswer: '6',
            isCorrect: false,
            errorType: '계산 실수',
            causeSummary: '속미분 계수 2 누락으로 정답의 절반 값 도출.',
            status: 'ANALYZED',
          },
        ],
      },
      {
        id: sub3,
        examId,
        studentId: st3,
        score: 60.0,
        totalScore: 100,
        frontNameVerified: true,
        nameCropMasked: false,
        handwritingWarning: true,
        handwritingWarningReason: '뒷장(2p) 필체 기울기 및 7~8번 번호 표기 방식이 앞장과 상이함',
        warningResolved: false,
        updatedAt: nowIso,
        pages: [
          {
            id: '55555555-5555-4000-8000-000000000003',
            submissionId: sub3,
            pageNumber: 1,
            storagePath: `${teacherId}/${sub3}/page-1.jpg`,
            widthPx: 1600,
            heightPx: 2133,
            sizeBytes: 365000,
            uploadedAt: nowIso,
            retentionExpiresAt: oneYearLater,
            fallbackDataUrl: buildSampleSheetSvg('박지후 (앞장 확인)', 1, '4번 공식 부호 혼동, 6번 백지'),
          },
          {
            id: '55555555-5555-4000-8000-000000000004',
            submissionId: sub3,
            pageNumber: 2,
            storagePath: `${teacherId}/${sub3}/page-2.jpg`,
            widthPx: 1600,
            heightPx: 2133,
            sizeBytes: 351200,
            uploadedAt: nowIso,
            retentionExpiresAt: oneYearLater,
            fallbackDataUrl: buildSampleSheetSvg('박지후 (뒷장 2p — 필체 비교 경고)', 2, '8번 지우개 자국으로 판독 보류 + 뒷장 필체 상이 경고'),
          },
        ],
        analyses: [
          {
            questionNumber: 4,
            studentAnswer: '1/5',
            isCorrect: false,
            errorType: '개념 부족',
            causeSummary: 'cos(α-β) 공식의 가운데 부호를 (-)로 적용함.',
            status: 'ANALYZED',
          },
          {
            questionNumber: 6,
            studentAnswer: '미기재',
            isCorrect: false,
            errorType: '백지',
            causeSummary: '합성함수 미분 전개 시작 못 하고 풀이 공란.',
            status: 'ANALYZED',
          },
          {
            questionNumber: 8,
            studentAnswer: '판독 불가',
            isCorrect: false,
            errorType: '판독 보류',
            causeSummary: '지우개 자국과 겹쳐 8번 식의 지수 부분이 판독 불가 — 강사 직접 확인 필요.',
            status: 'HOLD_ILLEGIBLE',
          },
        ],
      },
      {
        id: sub4,
        examId,
        studentId: st4,
        score: 100.0,
        totalScore: 100,
        frontNameVerified: true,
        nameCropMasked: true,
        handwritingWarning: false,
        handwritingWarningReason: '',
        warningResolved: false,
        updatedAt: nowIso,
        pages: [
          {
            id: '55555555-5555-4000-8000-000000000005',
            submissionId: sub4,
            pageNumber: 1,
            storagePath: `${teacherId}/${sub4}/page-1.jpg`,
            widthPx: 1600,
            heightPx: 2133,
            sizeBytes: 329000,
            uploadedAt: nowIso,
            retentionExpiresAt: oneYearLater,
            fallbackDataUrl: buildSampleSheetSvg('최하은 (마스킹 완료)', 1, '전 문항 정확 풀이 (100점)'),
          },
        ],
        analyses: [],
      },
      {
        id: sub5,
        examId,
        studentId: st5,
        score: 57.5,
        totalScore: 100,
        frontNameVerified: false,
        nameCropMasked: false,
        handwritingWarning: true,
        handwritingWarningReason: '앞장 상단 이름 영역 흐림 — 본인 답안지 최종 확인 필요',
        warningResolved: false,
        updatedAt: nowIso,
        pages: [
          {
            id: '55555555-5555-4000-8000-000000000006',
            submissionId: sub5,
            pageNumber: 1,
            storagePath: `${teacherId}/${sub5}/page-1.jpg`,
            widthPx: 1600,
            heightPx: 2133,
            sizeBytes: 374500,
            uploadedAt: nowIso,
            retentionExpiresAt: oneYearLater,
            fallbackDataUrl: buildSampleSheetSvg('정우진 (이름 영역 흐림 경고)', 1, '4번·7번 공식 적용 오류, 8번 시간 부족 백지'),
          },
        ],
        analyses: [
          {
            questionNumber: 4,
            studentAnswer: '-1/25',
            isCorrect: false,
            errorType: '개념 부족',
            causeSummary: '삼각함수 덧셈정리 공식 적용 시 sin/cos 항 교차 오류.',
            status: 'ANALYZED',
          },
          {
            questionNumber: 7,
            studentAnswer: '-2/3',
            isCorrect: false,
            errorType: '개념 부족',
            causeSummary: '매개변수 미분에서 dx/dt와 dy/dt의 분자·분모가 뒤바뀜.',
            status: 'ANALYZED',
          },
          {
            questionNumber: 8,
            studentAnswer: '미기재',
            isCorrect: false,
            errorType: '백지',
            causeSummary: '시간 부족으로 8번 이계도함수 문항 미풀이.',
            status: 'ANALYZED',
          },
        ],
      },
    ],
    messages: [
      {
        id: '66666666-6666-4000-8000-000000000001',
        submissionId: sub1,
        studentId: st1,
        examId,
        classId,
        weekKey: '2026-12-W4',
        draftText:
          '어머니 안녕하세요. 김서연 12월 4주차 미적분 테스트 결과 안내드립니다.\n\n이번 시험 87.5점(8문항 중 7문항 정답)으로 전반적인 풀이 정리가 매우 안정적이었습니다. 6번 합성함수 미분에서 겉미분은 정확히 풀었으나 마지막 속미분 계수 2를 아쉽게 놓쳤습니다.\n\n다음 수업까지 미적분 워크북 p.64~71(오답 재풀이 포함) 점검 부탁드립니다. 차분하게 잘 따라오고 있어 다음 주에도 좋은 흐름 기대됩니다.',
        sentConfirmed: true,
        sentConfirmedAt: '2026-12-20T07:20:00.000Z',
        updatedAt: nowIso,
      },
      {
        id: '66666666-6666-4000-8000-000000000002',
        submissionId: sub2,
        studentId: st2,
        examId,
        classId,
        weekKey: '2026-12-W4',
        draftText:
          '어머니 안녕하세요. 이도윤 12월 4주차 미적분 테스트 결과 전달드립니다.\n\n이번 시험 75점입니다. 개념 이해는 탄탄한데 4번 삼각함수 부호 판정과 6번 속미분 곱셈에서 암산 실수가 겹쳐 아쉽게 감점되었습니다. 풀이 과정을 한 줄씩 적는 습관만 잡으면 바로 90점대 진입 가능합니다.\n\n다음 수업 과제는 미적분 워크북 p.64~71입니다. 집에서도 검산 습관 한 번씩 격려 부탁드립니다.',
        sentConfirmed: false,
        sentConfirmedAt: null,
        updatedAt: nowIso,
      },
      {
        id: '66666666-6666-4000-8000-000000000003',
        submissionId: sub3,
        studentId: st3,
        examId,
        classId,
        weekKey: '2026-12-W4',
        draftText:
          '어머니 안녕하세요. 박지후 12월 4주차 미적분 테스트 결과 안내드립니다.\n\n이번 시험 60점입니다. 4번 삼각함수 덧셈정리 부호 혼동과 6번 합성함수 미분 전개에서 어려움이 있었고, 8번은 답안 표기 확인 후 개별 피드백 예정입니다. 수업 후 4·6번 유형은 다시 짚고 넘어갔습니다.\n\n다음 수업까지 미적분 워크북 p.64~71 중 기본 유형 위주로 복습할 수 있게 챙겨주세요. 끝까지 포기하지 않고 집중하는 태도가 좋아지고 있습니다.',
        sentConfirmed: false,
        sentConfirmedAt: null,
        updatedAt: nowIso,
      },
      {
        id: '66666666-6666-4000-8000-000000000004',
        submissionId: sub4,
        studentId: st4,
        examId,
        classId,
        weekKey: '2026-12-W4',
        draftText:
          '어머니 안녕하세요. 최하은 12월 4주차 미적분 테스트 결과 안내드립니다.\n\n이번 시험 100점(8문항 전원 정답)으로 최고난도 8번 변곡점 판정까지 깔끔하게 해결했습니다. 평소 숙제를 성실히 해온 효과가 그대로 나타나고 있습니다.\n\n다음 수업 과제는 미적분 워크북 p.64~71입니다. 지금의 좋은 리듬 잘 유지할 수 있도록 많은 칭찬 부탁드립니다.',
        sentConfirmed: true,
        sentConfirmedAt: '2026-12-20T08:05:00.000Z',
        updatedAt: nowIso,
      },
      {
        id: '66666666-6666-4000-8000-000000000005',
        submissionId: sub5,
        studentId: st5,
        examId,
        classId,
        weekKey: '2026-12-W4',
        draftText:
          '어머니 안녕하세요. 정우진 12월 4주차 미적분 테스트 결과 안내드립니다.\n\n이번 시험 57.5점입니다. 보충 직후 첫 시험이라 4번 덧셈정리와 7번 매개변수 미분 공식 적용에서 약간의 혼동이 있었고, 8번은 시간이 부족해 비워두었습니다. 기본 문항(1~3, 5번)은 정확히 맞춰내며 감을 회복하고 있습니다.\n\n다음 수업까지 미적분 워크북 p.64~71 오답 문항 중심으로 복습 부탁드립니다. 자신감이 붙고 있으니 따뜻하게 응원해 주세요.',
        sentConfirmed: false,
        sentConfirmedAt: null,
        updatedAt: nowIso,
      },
    ],
    weekLessonNotes: [],
    weeklyMemos: [
      { id: '88888888-0001-4000-8000-000000000004', studentId: st1, weekKey: '2026-12-W4', weekLabel: '2026년 12월 4주차', memo1: '서술형 풀이 정리가 꼼꼼함. 시간 배분만 조금 더 연습 필요', updatedAt: nowIso },
      { id: '88888888-0002-4000-8000-000000000004', studentId: st2, weekKey: '2026-12-W4', weekLabel: '2026년 12월 4주차', memo1: '개념 이해 속도가 빠르나 암산 실수가 잦은 편', updatedAt: nowIso },
      { id: '88888888-0003-4000-8000-000000000004', studentId: st3, weekKey: '2026-12-W4', weekLabel: '2026년 12월 4주차', memo1: '삼각함수·합성함수 단원 집중 보강 진행 중', updatedAt: nowIso },
      { id: '88888888-0004-4000-8000-000000000004', studentId: st4, weekKey: '2026-12-W4', weekLabel: '2026년 12월 4주차', memo1: '숙제 성실도 최상. 고난도 킬러 문항 도전 단계', updatedAt: nowIso },
      { id: '88888888-0005-4000-8000-000000000004', studentId: st5, weekKey: '2026-12-W4', weekLabel: '2026년 12월 4주차', memo1: '최근 결석 이후 진도 보충 완료, 자신감 회복 중', updatedAt: nowIso },
    ],
    weeklyPrivateMemos: [
      { studentId: st1, weekKey: '2026-12-W4', weekLabel: '2026년 12월 4주차', memo2: '어머니가 점수 민감하신 편. 등급 언급보다는 구체적 보완 포인트 위주로 안내할 것.', updatedAt: nowIso },
      { studentId: st2, weekKey: '2026-12-W4', weekLabel: '2026년 12월 4주차', memo2: '수업 중 졸음 잦음(전날 늦게 자는 듯). 학부모 통화 시 부드럽게 수면 패턴 확인 요청 예정.', updatedAt: nowIso },
      { studentId: st3, weekKey: '2026-12-W4', weekLabel: '2026년 12월 4주차', memo2: '내신 3등급 → 2등급 목표. 겨울방학 특강 전환 상담 대상.', updatedAt: nowIso },
      { studentId: st4, weekKey: '2026-12-W4', weekLabel: '2026년 12월 4주차', memo2: '모의고사 대비 심화반 승급 후보. 1월 초 학부모 개인 면담 잡기.', updatedAt: nowIso },
      { studentId: st5, weekKey: '2026-12-W4', weekLabel: '2026년 12월 4주차', memo2: '타 학원 시간표 겹침 이슈 있음. 목요일 보강 일정 유연하게 배려 필요.', updatedAt: nowIso },
    ],
    scoreHistory: [
      // 12월 1주차
      { id: '77777777-0001-4000-8000-000000000001', studentId: st1, classId, weekKey: '2026-12-W1', weekLabel: '2026년 12월 1주차', examTitle: '수열의 극한 테스트', score: 80, classAverage: 71, recordedAt: '2026-12-03' },
      { id: '77777777-0002-4000-8000-000000000001', studentId: st2, classId, weekKey: '2026-12-W1', weekLabel: '2026년 12월 1주차', examTitle: '수열의 극한 테스트', score: 70, classAverage: 71, recordedAt: '2026-12-03' },
      { id: '77777777-0003-4000-8000-000000000001', studentId: st3, classId, weekKey: '2026-12-W1', weekLabel: '2026년 12월 1주차', examTitle: '수열의 극한 테스트', score: 55, classAverage: 71, recordedAt: '2026-12-03' },
      { id: '77777777-0004-4000-8000-000000000001', studentId: st4, classId, weekKey: '2026-12-W1', weekLabel: '2026년 12월 1주차', examTitle: '수열의 극한 테스트', score: 95, classAverage: 71, recordedAt: '2026-12-03' },
      { id: '77777777-0005-4000-8000-000000000001', studentId: st5, classId, weekKey: '2026-12-W1', weekLabel: '2026년 12월 1주차', examTitle: '수열의 극한 테스트', score: 55, classAverage: 71, recordedAt: '2026-12-03' },
      // 12월 2주차
      { id: '77777777-0001-4000-8000-000000000002', studentId: st1, classId, weekKey: '2026-12-W2', weekLabel: '2026년 12월 2주차', examTitle: '급수와 지수로그 극한', score: 85, classAverage: 73, recordedAt: '2026-12-10' },
      { id: '77777777-0002-4000-8000-000000000002', studentId: st2, classId, weekKey: '2026-12-W2', weekLabel: '2026년 12월 2주차', examTitle: '급수와 지수로그 극한', score: 78, classAverage: 73, recordedAt: '2026-12-10' },
      { id: '77777777-0003-4000-8000-000000000002', studentId: st3, classId, weekKey: '2026-12-W2', weekLabel: '2026년 12월 2주차', examTitle: '급수와 지수로그 극한', score: 58, classAverage: 73, recordedAt: '2026-12-10' },
      { id: '77777777-0004-4000-8000-000000000002', studentId: st4, classId, weekKey: '2026-12-W2', weekLabel: '2026년 12월 2주차', examTitle: '급수와 지수로그 극한', score: 92, classAverage: 73, recordedAt: '2026-12-10' },
      { id: '77777777-0005-4000-8000-000000000002', studentId: st5, classId, weekKey: '2026-12-W2', weekLabel: '2026년 12월 2주차', examTitle: '급수와 지수로그 극한', score: 52, classAverage: 73, recordedAt: '2026-12-10' },
      // 12월 3주차
      { id: '77777777-0001-4000-8000-000000000003', studentId: st1, classId, weekKey: '2026-12-W3', weekLabel: '2026년 12월 3주차', examTitle: '삼각함수 극한·미분', score: 82.5, classAverage: 74, recordedAt: '2026-12-15' },
      { id: '77777777-0002-4000-8000-000000000003', studentId: st2, classId, weekKey: '2026-12-W3', weekLabel: '2026년 12월 3주차', examTitle: '삼각함수 극한·미분', score: 72.5, classAverage: 74, recordedAt: '2026-12-15' },
      { id: '77777777-0003-4000-8000-000000000003', studentId: st3, classId, weekKey: '2026-12-W3', weekLabel: '2026년 12월 3주차', examTitle: '삼각함수 극한·미분', score: 62.5, classAverage: 74, recordedAt: '2026-12-15' },
      { id: '77777777-0004-4000-8000-000000000003', studentId: st4, classId, weekKey: '2026-12-W3', weekLabel: '2026년 12월 3주차', examTitle: '삼각함수 극한·미분', score: 97.5, classAverage: 74, recordedAt: '2026-12-15' },
      { id: '77777777-0005-4000-8000-000000000003', studentId: st5, classId, weekKey: '2026-12-W3', weekLabel: '2026년 12월 3주차', examTitle: '삼각함수 극한·미분', score: 55, classAverage: 74, recordedAt: '2026-12-15' },
      // 12월 4주차 (현재 시험)
      { id: '77777777-0001-4000-8000-000000000004', studentId: st1, classId, weekKey: '2026-12-W4', weekLabel: '2026년 12월 4주차', examTitle: '미적분 12월 4주차 주간 테스트 (8문항)', score: 87.5, classAverage: 76, recordedAt: '2026-12-20' },
      { id: '77777777-0002-4000-8000-000000000004', studentId: st2, classId, weekKey: '2026-12-W4', weekLabel: '2026년 12월 4주차', examTitle: '미적분 12월 4주차 주간 테스트 (8문항)', score: 75.0, classAverage: 76, recordedAt: '2026-12-20' },
      { id: '77777777-0003-4000-8000-000000000004', studentId: st3, classId, weekKey: '2026-12-W4', weekLabel: '2026년 12월 4주차', examTitle: '미적분 12월 4주차 주간 테스트 (8문항)', score: 60.0, classAverage: 76, recordedAt: '2026-12-20' },
      { id: '77777777-0004-4000-8000-000000000004', studentId: st4, classId, weekKey: '2026-12-W4', weekLabel: '2026년 12월 4주차', examTitle: '미적분 12월 4주차 주간 테스트 (8문항)', score: 100.0, classAverage: 76, recordedAt: '2026-12-20' },
      { id: '77777777-0005-4000-8000-000000000004', studentId: st5, classId, weekKey: '2026-12-W4', weekLabel: '2026년 12월 4주차', examTitle: '미적분 12월 4주차 주간 테스트 (8문항)', score: 57.5, classAverage: 76, recordedAt: '2026-12-20' },
    ],
  };
}
