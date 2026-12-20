/**
 * Supabase Seed Script (Idempotent)
 * 실행: npx tsx scripts/seed.ts
 * 필요 환경변수: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
 */
import { createClient } from '@supabase/supabase-js';
import { createInitialDemoState, DEMO_TEACHER_EMAIL, DEMO_TEACHER_ID, DEMO_TEACHER_PASSWORD } from '../src/lib/demo-seed';

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    console.error('❌ NEXT_PUBLIC_SUPABASE_URL 및 SUPABASE_SERVICE_ROLE_KEY 환경변수가 필요합니다.');
    process.exit(1);
  }

  const supabase = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // 1. 데모 강사 Auth 계정 확보 (RLS 강사 격리 유지)
  let teacherId = DEMO_TEACHER_ID;
  const { data: existingUsers } = await supabase.auth.admin.listUsers();
  const existing = existingUsers?.users?.find((u) => u.email === DEMO_TEACHER_EMAIL);

  if (existing) {
    teacherId = existing.id;
    console.log(`✓ 기존 데모 강사 계정 확인: ${existing.email} (${teacherId})`);
  } else {
    const { data: created, error } = await supabase.auth.admin.createUser({
      email: DEMO_TEACHER_EMAIL,
      password: DEMO_TEACHER_PASSWORD,
      email_confirm: true,
      user_metadata: { role: 'demo_teacher' },
    });
    if (error || !created.user) {
      throw new Error(`데모 강사 계정 생성 실패: ${error?.message}`);
    }
    teacherId = created.user.id;
    console.log(`✓ 데모 강사 계정 생성 완료: ${DEMO_TEACHER_EMAIL} (${teacherId})`);
  }

  const seed = createInitialDemoState(teacherId);

  // 1.5 teacher_profiles (데모 계정 전용 — 일반 신규 가입 계정은 빈 워크스페이스로 시작)
  await supabase.from('teacher_profiles').upsert({
    teacher_id: teacherId,
    email: DEMO_TEACHER_EMAIL,
    invite_verified: true,
    invite_code_used: 'DEMO',
    is_demo: true,
    verified_at: new Date().toISOString(),
  });

  // 2. teacher_settings
  await supabase.from('teacher_settings').upsert({
    teacher_id: teacherId,
    subject_preset: seed.settings.subjectPreset,
    tone_samples: seed.settings.toneSamples,
    sms_options: seed.settings.smsOptions,
    default_next_homework: seed.settings.defaultNextHomework,
  });

  // 3. classes
  for (const cls of seed.classes) {
    await supabase.from('classes').upsert({
      id: cls.id,
      teacher_id: teacherId,
      name: cls.name,
      subject: cls.subject,
      schedule_note: cls.scheduleNote,
    });
  }

  // 4. students + student_private_memos (물리 분리)
  for (const st of seed.students) {
    await supabase.from('students').upsert({
      id: st.id,
      teacher_id: teacherId,
      class_id: st.classId,
      name: st.name,
      parent_phone: st.parentPhone,
      public_memo: st.publicMemo,
    });
    const priv = seed.privateMemos[st.id] ?? '';
    await supabase.from('student_private_memos').upsert({
      student_id: st.id,
      teacher_id: teacherId,
      private_memo: priv,
    });
  }

  // 5. exams + exam_questions
  for (const exam of seed.exams) {
    await supabase.from('exams').upsert({
      id: exam.id,
      teacher_id: teacherId,
      class_id: exam.classId,
      title: exam.title,
      exam_date: exam.examDate,
      week_key: exam.weekKey,
      week_label: exam.weekLabel,
      next_homework: exam.nextHomework,
      pdf_discarded_at: exam.pdfDiscardedAt,
    });
    for (const q of exam.questions) {
      await supabase.from('exam_questions').upsert({
        teacher_id: teacherId,
        exam_id: exam.id,
        question_number: q.questionNumber,
        unit_name: q.unitName,
        difficulty: q.difficulty,
        correct_answer: q.correctAnswer,
        points: q.points,
        solution_trap_summary: q.solutionTrapSummary,
      }, { onConflict: 'exam_id,question_number' });
    }
  }

  // 6. submissions + question_analyses + parent_messages
  for (const sub of seed.submissions) {
    await supabase.from('exam_submissions').upsert({
      id: sub.id,
      teacher_id: teacherId,
      exam_id: sub.examId,
      student_id: sub.studentId,
      score: sub.score,
      total_score: sub.totalScore,
      front_name_verified: sub.frontNameVerified,
      name_crop_masked: sub.nameCropMasked,
      handwriting_warning: sub.handwritingWarning,
      handwriting_warning_reason: sub.handwritingWarningReason,
      warning_resolved: sub.warningResolved,
    });

    for (const qa of sub.analyses) {
      await supabase.from('question_analyses').upsert({
        teacher_id: teacherId,
        submission_id: sub.id,
        question_number: qa.questionNumber,
        student_answer: qa.studentAnswer,
        is_correct: qa.isCorrect,
        error_type: qa.errorType,
        cause_summary: qa.causeSummary,
        status: qa.status,
      }, { onConflict: 'submission_id,question_number' });
    }

    const msg = seed.messages.find((m) => m.submissionId === sub.id);
    if (msg) {
      await supabase.from('parent_messages').upsert({
        id: msg.id,
        teacher_id: teacherId,
        submission_id: sub.id,
        student_id: sub.studentId,
        exam_id: sub.examId,
        draft_text: msg.draftText,
        sent_confirmed: msg.sentConfirmed,
        sent_confirmed_at: msg.sentConfirmedAt,
      });
    }
  }

  // 7. weekly_score_history
  for (const h of seed.scoreHistory) {
    await supabase.from('weekly_score_history').upsert({
      id: h.id,
      teacher_id: teacherId,
      student_id: h.studentId,
      class_id: h.classId,
      week_key: h.weekKey,
      week_label: h.weekLabel,
      exam_title: h.examTitle,
      score: h.score,
      class_average: h.classAverage,
      recorded_at: h.recordedAt,
    });
  }

  console.log('✅ 시드 데이터 적재 완료 (고2 미적분반 / 12월 4주차 / 학생 5명 / 8문항 시험)');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
