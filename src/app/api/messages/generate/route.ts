import { NextResponse } from 'next/server';
import { requireVerifiedTeacher, safeReadJson } from '@/lib/api-guard';
import { computeExamStatistics, generateParentSms, SmsPreviousHistoryItem } from '@/lib/gemini';
import type { Exam, ExamSubmission } from '@/lib/types';
import { computeQuestionClassStats, normalizeThresholds } from '@/lib/difficulty';
import {
  getWorkspaceSnapshot,
  upsertParentMessage,
  upsertWeekLessonNotes,
  verifyClassOwnership,
  verifyStudentOwnership,
} from '@/lib/store';

const WEEK_KEY_REGEX = /^\d{4}-\d{2}-W\d{1,2}$/;

/**
 * 학부모 문자 생성 — 시험 유무와 무관하게 동작
 * - 입력: { classId, weekKey, weekLabel?, studentId, lessonProgress?, lessonHomework?, lessonNotes? }
 * - 같은 주차에 시험이 있고 그 학생의 제출·분석 결과가 있으면 자동으로 시험 결과(점수·오답 원인)를 합쳐 생성
 * - 시험이 없거나 시험지·분석이 없는 학생은 수업 내용(진도·숙제·그외) + 그 주차 메모1만으로 생성
 * - 메모2(강사 비공개)는 스냅샷에서 제외된 물리 분리 저장소라 프롬프트에 포함될 수 없음
 */
export async function POST(req: Request) {
  const { session, errorResponse } = await requireVerifiedTeacher();
  if (errorResponse) return errorResponse;

  const parsed = await safeReadJson<{
    classId?: string;
    weekKey?: string;
    weekLabel?: string;
    studentId?: string;
    lessonProgress?: string;
    lessonHomework?: string;
    lessonNotes?: string;
    /** 화면에서 방금 바꾼 반 정답률 임계값 (없으면 저장된 설정값 사용) */
    difficultyThresholds?: number[];
  }>(req);
  if (parsed.errorResponse) return parsed.errorResponse;
  const body = parsed.data;

  if (!body.studentId || !body.classId || !body.weekKey) {
    return NextResponse.json({ error: '학생, 반, 주차 정보가 필요합니다.' }, { status: 400 });
  }
  if (!WEEK_KEY_REGEX.test(body.weekKey)) {
    return NextResponse.json({ error: '주차 형식이 올바르지 않습니다.' }, { status: 400 });
  }

  const [classOwned, studentOwned] = await Promise.all([
    verifyClassOwnership(session.teacherId, body.classId),
    verifyStudentOwnership(session.teacherId, body.studentId),
  ]);
  if (!classOwned || !studentOwned) {
    return NextResponse.json({ error: '학생 또는 반 정보를 찾을 수 없습니다.' }, { status: 404 });
  }

  const snapshot = await getWorkspaceSnapshot(session.teacherId, session.email);
  const student = snapshot.students.find((s) => s.id === body.studentId);
  const classRoom = snapshot.classes.find((c) => c.id === body.classId);
  if (!student || !classRoom || student.classId !== classRoom.id) {
    return NextResponse.json({ error: '학생 또는 반 정보를 찾을 수 없습니다.' }, { status: 404 });
  }

  // 같은 주차 시험 중 이 학생의 제출이 있는 시험을 우선 연결 (없으면 주차의 첫 시험)
  const weekExams = snapshot.exams.filter(
    (e) => e.classId === classRoom.id && e.weekKey === body.weekKey
  );
  const examWithSub = weekExams.find((e) =>
    snapshot.submissions.some((s) => s.examId === e.id && s.studentId === student.id)
  );
  const exam = examWithSub || weekExams[0] || null;
  const submission = exam
    ? snapshot.submissions.find((s) => s.examId === exam.id && s.studentId === student.id) || null
    : null;
  const examLinked = Boolean(
    exam && submission && (submission.analyses.length > 0 || submission.score !== null)
  );

  const existingWeekNote = snapshot.weekLessonNotes.find(
    (w) => w.classId === classRoom.id && w.weekKey === body.weekKey
  );
  const resolvedProgress =
    body.lessonProgress ?? existingWeekNote?.lessonProgress ?? exam?.lessonProgress ?? '';
  const resolvedHomework =
    body.lessonHomework ?? existingWeekNote?.lessonHomework ?? exam?.lessonHomework ?? '';
  const resolvedNotes = body.lessonNotes ?? existingWeekNote?.lessonNotes ?? exam?.lessonNotes ?? '';
  const weekLabel = body.weekLabel || existingWeekNote?.weekLabel || exam?.weekLabel || body.weekKey;

  // 화면에서 입력 중인 전달사항이 아직 저장 전이더라도 이번 문자에 바로 반영하고 주차별로 저장
  const lessonProvided =
    body.lessonProgress !== undefined ||
    body.lessonHomework !== undefined ||
    body.lessonNotes !== undefined;
  if (
    lessonProvided ||
    !existingWeekNote ||
    existingWeekNote.lessonProgress !== resolvedProgress ||
    existingWeekNote.lessonHomework !== resolvedHomework ||
    existingWeekNote.lessonNotes !== resolvedNotes
  ) {
    await upsertWeekLessonNotes(session.teacherId, {
      classId: classRoom.id,
      weekKey: body.weekKey,
      weekLabel,
      lessonProgress: resolvedProgress,
      lessonHomework: resolvedHomework,
      lessonNotes: resolvedNotes,
    });
  }

  // 그 주차의 메모1만 사용 (다른 주차 메모·레거시 통합 메모는 쓰지 않음)
  const memo1 =
    snapshot.weeklyMemos.find(
      (m) => m.studentId === student.id && m.weekKey === body.weekKey
    )?.memo1 ?? '';

  // 이전 주차 이력 — 실제 저장된 점수 기록과 이전 제출의 오답 원인만 요약 (기록이 없으면 빈 배열: 지어내기 방지)
  const weekKey = body.weekKey;
  const weekKeyOrder = (key: string) => {
    const m = /^(\d{4})-(\d{2})-W(\d{1,2})$/.exec(key);
    return m ? Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]) : 0;
  };
  const currentWeekOrder = weekKeyOrder(weekKey);
  const summarizePriorWrongs = (priorExam: Exam | undefined, priorSub: ExamSubmission | undefined) => {
    const wrong = (priorSub?.analyses || []).filter(
      (a) => !a.isCorrect && a.errorType !== '판독 보류'
    );
    const wrongErrorTypes = Array.from(new Set(wrong.map((a) => a.errorType)));
    const wrongUnits = Array.from(
      new Set(
        wrong
          .map((a) => priorExam?.questions.find((q) => q.questionNumber === a.questionNumber)?.unitName)
          .filter((u): u is string => Boolean(u))
      )
    );
    return { wrongErrorTypes, wrongUnits };
  };
  const previousHistory: SmsPreviousHistoryItem[] = [];
  const priorScoreRecords = snapshot.scoreHistory
    .filter((h) => h.studentId === student.id && h.classId === classRoom.id && weekKeyOrder(h.weekKey) < currentWeekOrder)
    .sort((a, b) => (a.recordedAt < b.recordedAt ? 1 : a.recordedAt > b.recordedAt ? -1 : 0));
  for (const h of priorScoreRecords) {
    if (previousHistory.some((it) => it.weekKey === h.weekKey)) continue;
    const priorExam =
      snapshot.exams.find(
        (e) => e.classId === classRoom.id && e.weekKey === h.weekKey && e.title === h.examTitle
      ) || snapshot.exams.find((e) => e.classId === classRoom.id && e.weekKey === h.weekKey);
    const priorSub = priorExam
      ? snapshot.submissions.find((s) => s.examId === priorExam.id && s.studentId === student.id)
      : undefined;
    previousHistory.push({
      weekKey: h.weekKey,
      weekLabel: h.weekLabel,
      examTitle: h.examTitle,
      score: h.score,
      classAverage: h.classAverage,
      ...summarizePriorWrongs(priorExam, priorSub),
    });
    if (previousHistory.length >= 2) break;
  }
  if (previousHistory.length === 0) {
    // 점수 기록이 없어도 이전 주차 시험 제출이 있으면 그 점수·오답 원인만 이력으로 넘김
    const priorExams = snapshot.exams
      .filter((e) => e.classId === classRoom.id && weekKeyOrder(e.weekKey) < currentWeekOrder)
      .sort((a, b) => (a.examDate < b.examDate ? 1 : -1))
      .slice(0, 2);
    for (const e of priorExams) {
      const sub = snapshot.submissions.find((s) => s.examId === e.id && s.studentId === student.id);
      if (!sub || (sub.score === null && sub.analyses.length === 0)) continue;
      previousHistory.push({
        weekKey: e.weekKey,
        weekLabel: e.weekLabel,
        examTitle: e.title,
        score: sub.score,
        classAverage: null,
        ...summarizePriorWrongs(e, sub),
      });
    }
  }

  const examSubs = exam ? snapshot.submissions.filter((s) => s.examId === exam.id) : [];
  const thresholds = normalizeThresholds(
    body.difficultyThresholds ?? snapshot.settings.difficultyThresholds
  );
  const questionStats = exam ? computeQuestionClassStats(exam, examSubs, thresholds) : [];
  const stats = exam
    ? computeExamStatistics(exam, examSubs, thresholds)
    : { classAverage: 0 };
  const subject = classRoom.subject || snapshot.settings.subjectPreset;

  const smsRes = await generateParentSms({
    exam: examLinked ? exam : null,
    student,
    submission: examLinked ? submission : null,
    analyses: examLinked && submission ? submission.analyses : [],
    classAverage: stats.classAverage,
    className: classRoom.name,
    settings: snapshot.settings,
    subject,
    weekLabel,
    memo1,
    lessonProgress: resolvedProgress,
    lessonHomework: resolvedHomework,
    lessonNotes: resolvedNotes,
    difficultyThresholds: thresholds,
    questionStats,
    previousHistory,
  });

  const savedMessage = await upsertParentMessage(
    session.teacherId,
    examLinked && exam && submission
      ? {
          submissionId: submission.id,
          examId: exam.id,
          classId: classRoom.id,
          weekKey: body.weekKey,
          studentId: student.id,
          draftText: smsRes.draftText,
        }
      : {
          submissionId: null,
          examId: null,
          classId: classRoom.id,
          weekKey: body.weekKey,
          studentId: student.id,
          draftText: smsRes.draftText,
        }
  );

  return NextResponse.json({
    ok: true,
    message: savedMessage,
    examLinked,
    meta: {
      smsModel: smsRes.modelUsed,
      usedGemini: smsRes.usedGemini,
      examTitle: examLinked && exam ? exam.title : null,
      difficultyThresholds: thresholds,
      gradedCount: examSubs.length,
      piiAnonymized: true,
      privateMemoExcluded: true,
    },
  });
}
