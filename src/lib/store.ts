import crypto from 'crypto';
import fs from 'fs';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { isValidUuid } from './api-guard';
import { hashPassword, isValidBetaInviteCode, verifyPassword } from './auth';
import {
  createInitialDemoState,
  DEMO_TEACHER_EMAIL,
  DEMO_TEACHER_ID,
  DEMO_TEACHER_PASSWORD,
  InternalDemoStoreState,
} from './demo-seed';
import { isGeminiConfigured } from './gemini';
import {
  buildR2SheetStoragePath,
  deleteR2Object,
  downloadR2Object,
  getSignedR2Url,
  isR2Configured,
  isR2StoragePath,
  isTeacherR2Path,
  R2_SIGNED_URL_TTL_SECONDS,
  uploadR2Object,
} from './storage';
import { DEFAULT_DIFFICULTY_THRESHOLDS, normalizeThresholds } from './difficulty';
import {
  ClassRoom,
  DifficultyThresholds,
  Exam,
  ExamQuestion,
  ExamSubmission,
  MAX_EXAM_SHEET_PAGES,
  ParentMessage,
  QuestionAnalysis,
  SmsOptions,
  StorageRuntimeStatus,
  Student,
  SubjectPreset,
  SubmissionPage,
  TeacherSettings,
  WeekLessonNotes,
  WeeklyMemo,
  WeeklyPrivateMemoRecord,
  WorkspaceSnapshot,
} from './types';

export interface TeacherAccountRecord {
  teacherId: string;
  email: string;
  passwordHash: string;
  isDemo: boolean;
  inviteVerified: boolean;
  inviteCodeUsed: string | null;
  createdAt: string;
}

interface MultiTenantFallbackDb {
  accounts: Record<string, TeacherAccountRecord>; // keyed by teacherId
  workspaces: Record<string, InternalDemoStoreState>; // keyed by teacherId
}

const FALLBACK_DB_PATH = '/tmp/stealth-ta-mvp-v1.json';

const DEFAULT_SMS_OPTIONS: SmsOptions = {
  includeScore: true,
  includeWrongItems: true,
  includeNextHomework: true,
  includeEncouragement: true,
  includeClassAverage: false,
  includeClassAnalysis: true,
  includePersonalAnalysis: true,
  includePreviousHistory: true,
  includeMemo1: true,
};

/** 문자 기본 정보 문자열 길이 상한 */
const SMS_TEXT_LIMITS = {
  academyName: 40,
  instructorName: 30,
  defaultNotice: 300,
} as const;

function sanitizeInlineText(raw: unknown, max: number): string | undefined {
  if (typeof raw !== 'string') return undefined;
  return raw.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim().slice(0, max);
}

function sanitizeNoticeText(raw: unknown, max: number): string | undefined {
  if (typeof raw !== 'string') return undefined;
  return raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}

/** teacher_settings.sms_options JSONB 안에 함께 저장된 학원명·강사명·고정 전달사항 읽기 */
function readSmsTextFields(raw: unknown): { academyName: string; instructorName: string; defaultNotice: string } {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    academyName: sanitizeInlineText(r.academyName, SMS_TEXT_LIMITS.academyName) ?? '',
    instructorName: sanitizeInlineText(r.instructorName, SMS_TEXT_LIMITS.instructorName) ?? '',
    defaultNotice: sanitizeNoticeText(r.defaultNotice, SMS_TEXT_LIMITS.defaultNotice) ?? '',
  };
}

/** teacher_settings.sms_options JSONB 읽기 — 기존 토글 + 새 포함 항목 토글 + difficultyThresholds 키를 함께 담는다 */
function readSmsOptions(raw: unknown): SmsOptions {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    includeScore: typeof r.includeScore === 'boolean' ? r.includeScore : DEFAULT_SMS_OPTIONS.includeScore,
    includeWrongItems:
      typeof r.includeWrongItems === 'boolean' ? r.includeWrongItems : DEFAULT_SMS_OPTIONS.includeWrongItems,
    includeNextHomework:
      typeof r.includeNextHomework === 'boolean'
        ? r.includeNextHomework
        : DEFAULT_SMS_OPTIONS.includeNextHomework,
    includeEncouragement:
      typeof r.includeEncouragement === 'boolean'
        ? r.includeEncouragement
        : DEFAULT_SMS_OPTIONS.includeEncouragement,
    includeClassAverage:
      typeof r.includeClassAverage === 'boolean'
        ? r.includeClassAverage
        : DEFAULT_SMS_OPTIONS.includeClassAverage,
    includeClassAnalysis:
      typeof r.includeClassAnalysis === 'boolean'
        ? r.includeClassAnalysis
        : DEFAULT_SMS_OPTIONS.includeClassAnalysis,
    includePersonalAnalysis:
      typeof r.includePersonalAnalysis === 'boolean'
        ? r.includePersonalAnalysis
        : DEFAULT_SMS_OPTIONS.includePersonalAnalysis,
    includePreviousHistory:
      typeof r.includePreviousHistory === 'boolean'
        ? r.includePreviousHistory
        : DEFAULT_SMS_OPTIONS.includePreviousHistory,
    includeMemo1:
      typeof r.includeMemo1 === 'boolean' ? r.includeMemo1 : DEFAULT_SMS_OPTIONS.includeMemo1,
  };
}

/** teacher_settings.sms_options JSONB 안에 함께 저장된 반 정답률 임계값 읽기 (없으면 기본 [30,50,70]) */
function readThresholdsFromSmsOptions(raw: unknown): DifficultyThresholds {
  if (!raw || typeof raw !== 'object') return [...DEFAULT_DIFFICULTY_THRESHOLDS];
  const value = (raw as Record<string, unknown>).difficultyThresholds;
  return value === undefined ? [...DEFAULT_DIFFICULTY_THRESHOLDS] : normalizeThresholds(value);
}

function createEmptyWorkspace(teacherId: string): InternalDemoStoreState {
  const nowIso = new Date().toISOString();
  return {
    teacherId,
    settings: {
      subjectPreset: 'math',
      toneSamples: ['', '', ''],
      smsOptions: { ...DEFAULT_SMS_OPTIONS },
      defaultNextHomework: '',
      academyName: '',
      instructorName: '',
      defaultNotice: '',
      difficultyThresholds: [...DEFAULT_DIFFICULTY_THRESHOLDS],
      updatedAt: nowIso,
    },
    classes: [],
    students: [],
    privateMemos: {},
    exams: [],
    submissions: [],
    messages: [],
    weekLessonNotes: [],
    weeklyMemos: [],
    weeklyPrivateMemos: [],
    scoreHistory: [],
  };
}

let memoryDb: MultiTenantFallbackDb | null = null;

function ensureFallbackDb(): MultiTenantFallbackDb {
  if (memoryDb) return memoryDb;

  try {
    if (fs.existsSync(FALLBACK_DB_PATH)) {
      const raw = fs.readFileSync(FALLBACK_DB_PATH, 'utf-8');
      const parsed = JSON.parse(raw) as MultiTenantFallbackDb;
      if (parsed && parsed.accounts && parsed.workspaces) {
        memoryDb = parsed;
        return memoryDb;
      }
    }
  } catch (err) {
    console.warn('[store] Failed to read fallback DB, reinitializing:', err);
  }

  const demoAccount: TeacherAccountRecord = {
    teacherId: DEMO_TEACHER_ID,
    email: DEMO_TEACHER_EMAIL,
    passwordHash: hashPassword(DEMO_TEACHER_PASSWORD),
    isDemo: true,
    inviteVerified: true,
    inviteCodeUsed: 'DEMO',
    createdAt: new Date().toISOString(),
  };

  memoryDb = {
    accounts: {
      [DEMO_TEACHER_ID]: demoAccount,
    },
    workspaces: {
      [DEMO_TEACHER_ID]: createInitialDemoState(DEMO_TEACHER_ID),
    },
  };
  persistFallbackDb();
  return memoryDb;
}

function persistFallbackDb() {
  if (!memoryDb) return;
  try {
    fs.writeFileSync(FALLBACK_DB_PATH, JSON.stringify(memoryDb, null, 2), 'utf-8');
  } catch (err) {
    console.warn('[store] Unable to write fallback DB to /tmp:', err);
  }
}

export function isSupabaseConfigured(): boolean {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  return createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function getSupabaseAnon(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;
  return createClient(url, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function getFallbackWorkspace(teacherId: string): InternalDemoStoreState {
  const db = ensureFallbackDb();
  if (!db.workspaces[teacherId]) {
    // 데모 계정만 예시 데이터 시드, 그 외 신규 강사는 항상 빈 워크스페이스
    db.workspaces[teacherId] =
      teacherId === DEMO_TEACHER_ID
        ? createInitialDemoState(DEMO_TEACHER_ID)
        : createEmptyWorkspace(teacherId);
    persistFallbackDb();
  }
  return db.workspaces[teacherId];
}

// ============================================================================
// Auth & Beta Invite Code Gate
// ============================================================================

export async function registerTeacherAccount(emailRaw: string, password: string): Promise<{
  teacherId: string;
  email: string;
  isDemo: boolean;
  inviteVerified: boolean;
}> {
  const email = emailRaw.trim().toLowerCase();
  if (!email || !email.includes('@')) {
    throw new Error('올바른 이메일 주소를 입력해 주세요.');
  }
  if (password.length < 6) {
    throw new Error('비밀번호는 6자 이상으로 입력해 주세요.');
  }
  if (email === DEMO_TEACHER_EMAIL.toLowerCase()) {
    throw new Error('예약된 데모 계정 이메일입니다. 다른 이메일을 사용해 주세요.');
  }

  const sb = getSupabaseAdmin();
  if (sb) {
    const { data, error } = await sb.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (error || !data.user) {
      throw new Error(error?.message || '회원가입에 실패했습니다.');
    }
    const teacherId = data.user.id;
    await sb.from('teacher_profiles').upsert({
      teacher_id: teacherId,
      email,
      invite_verified: false,
      is_demo: false,
    });
    await sb.from('teacher_settings').upsert({
      teacher_id: teacherId,
      subject_preset: 'math',
      tone_samples: ['', '', ''],
    });
    return { teacherId, email, isDemo: false, inviteVerified: false };
  }

  const db = ensureFallbackDb();
  const exists = Object.values(db.accounts).find((a) => a.email.toLowerCase() === email);
  if (exists) {
    throw new Error('이미 가입된 이메일입니다. 로그인해 주세요.');
  }

  const teacherId = crypto.randomUUID();
  db.accounts[teacherId] = {
    teacherId,
    email,
    passwordHash: hashPassword(password),
    isDemo: false,
    inviteVerified: false,
    inviteCodeUsed: null,
    createdAt: new Date().toISOString(),
  };
  // 중요: 실제 강사 신규 가입 시 예시 데이터를 절대 넣지 않고 깨끗한 빈 방으로 시작
  db.workspaces[teacherId] = createEmptyWorkspace(teacherId);
  persistFallbackDb();

  return { teacherId, email, isDemo: false, inviteVerified: false };
}

export async function loginTeacherAccount(emailRaw: string, password: string): Promise<{
  teacherId: string;
  email: string;
  isDemo: boolean;
  inviteVerified: boolean;
}> {
  const email = emailRaw.trim().toLowerCase();
  const sbAnon = getSupabaseAnon();
  const sbAdmin = getSupabaseAdmin();

  if (sbAnon && sbAdmin) {
    const { data, error } = await sbAnon.auth.signInWithPassword({ email, password });
    if (error || !data.user) {
      throw new Error('이메일 또는 비밀번호가 올바르지 않습니다.');
    }
    const { data: profile } = await sbAdmin
      .from('teacher_profiles')
      .select('invite_verified, is_demo')
      .eq('teacher_id', data.user.id)
      .maybeSingle();

    return {
      teacherId: data.user.id,
      email: data.user.email || email,
      isDemo: Boolean(profile?.is_demo),
      inviteVerified: Boolean(profile?.invite_verified),
    };
  }

  const db = ensureFallbackDb();
  const acc = Object.values(db.accounts).find((a) => a.email.toLowerCase() === email);
  if (!acc || !verifyPassword(password, acc.passwordHash)) {
    throw new Error('이메일 또는 비밀번호가 올바르지 않습니다.');
  }

  return {
    teacherId: acc.teacherId,
    email: acc.email,
    isDemo: acc.isDemo,
    inviteVerified: acc.inviteVerified,
  };
}

export async function verifyTeacherInviteCode(teacherId: string, codeRaw: string): Promise<boolean> {
  const code = codeRaw.trim();
  const sb = getSupabaseAdmin();

  let valid = isValidBetaInviteCode(code);
  if (!valid && sb) {
    const { data } = await sb
      .from('beta_invite_codes')
      .select('code')
      .eq('code', code)
      .eq('is_active', true)
      .maybeSingle();
    if (data?.code) valid = true;
  }

  if (!valid) return false;

  if (sb) {
    await sb
      .from('teacher_profiles')
      .update({
        invite_verified: true,
        invite_code_used: code,
        verified_at: new Date().toISOString(),
      })
      .eq('teacher_id', teacherId);
    return true;
  }

  const db = ensureFallbackDb();
  if (db.accounts[teacherId]) {
    db.accounts[teacherId].inviteVerified = true;
    db.accounts[teacherId].inviteCodeUsed = code;
    persistFallbackDb();
  }
  return true;
}

export async function getOrCreateDemoTeacherSession(): Promise<{
  teacherId: string;
  email: string;
  isDemo: boolean;
  inviteVerified: boolean;
}> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data: users } = await sb.auth.admin.listUsers();
    let demoUser = users?.users?.find((u) => u.email === DEMO_TEACHER_EMAIL);
    if (!demoUser) {
      const { data: created } = await sb.auth.admin.createUser({
        email: DEMO_TEACHER_EMAIL,
        password: DEMO_TEACHER_PASSWORD,
        email_confirm: true,
        user_metadata: { role: 'demo_teacher' },
      });
      demoUser = created?.user ?? undefined;
    }
    const teacherId = demoUser?.id || DEMO_TEACHER_ID;
    await sb.from('teacher_profiles').upsert({
      teacher_id: teacherId,
      email: DEMO_TEACHER_EMAIL,
      invite_verified: true,
      invite_code_used: 'DEMO',
      is_demo: true,
    });
    return {
      teacherId,
      email: DEMO_TEACHER_EMAIL,
      isDemo: true,
      inviteVerified: true,
    };
  }

  ensureFallbackDb();
  return {
    teacherId: DEMO_TEACHER_ID,
    email: DEMO_TEACHER_EMAIL,
    isDemo: true,
    inviteVerified: true,
  };
}

// ============================================================================
// Workspace Snapshot (메모2는 절대 포함하지 않음)
// ============================================================================

export async function getWorkspaceSnapshot(teacherId: string, teacherEmail: string): Promise<WorkspaceSnapshot> {
  const sb = getSupabaseAdmin();
  const runtime: StorageRuntimeStatus = {
    mode: sb ? 'supabase' : 'local-fallback',
    supabaseConfigured: Boolean(sb),
    geminiConfigured: isGeminiConfigured(),
    r2Configured: isR2Configured(),
    teacherEmail,
  };

  if (sb) {
    const [
      settingsRes,
      classesRes,
      studentsRes,
      examsRes,
      questionsRes,
      submissionsRes,
      pagesRes,
      analysesRes,
      messagesRes,
      weekNotesRes,
      weeklyMemosRes,
      historyRes,
    ] = await Promise.all([
      sb.from('teacher_settings').select('*').eq('teacher_id', teacherId).maybeSingle(),
      sb.from('classes').select('*').eq('teacher_id', teacherId).order('created_at', { ascending: true }),
      sb.from('students').select('id, class_id, name, parent_phone, public_memo, created_at, updated_at').eq('teacher_id', teacherId).order('created_at', { ascending: true }),
      sb.from('exams').select('*').eq('teacher_id', teacherId).order('exam_date', { ascending: false }),
      sb.from('exam_questions').select('*').eq('teacher_id', teacherId).order('question_number', { ascending: true }),
      sb.from('exam_submissions').select('*').eq('teacher_id', teacherId),
      sb.from('submission_pages').select('*').eq('teacher_id', teacherId).order('page_number', { ascending: true }),
      sb.from('question_analyses').select('*').eq('teacher_id', teacherId).order('question_number', { ascending: true }),
      sb.from('parent_messages').select('*').eq('teacher_id', teacherId),
      sb.from('week_lesson_notes').select('*').eq('teacher_id', teacherId),
      sb.from('weekly_memos').select('*').eq('teacher_id', teacherId),
      sb.from('weekly_score_history').select('*').eq('teacher_id', teacherId).order('recorded_at', { ascending: true }),
    ]);

    const settingsRow = settingsRes.data;
    const settings: TeacherSettings = settingsRow
      ? {
          subjectPreset: settingsRow.subject_preset as SubjectPreset,
          toneSamples: Array.isArray(settingsRow.tone_samples) ? settingsRow.tone_samples : ['', '', ''],
          smsOptions: readSmsOptions(settingsRow.sms_options),
          defaultNextHomework: settingsRow.default_next_homework || '',
          ...readSmsTextFields(settingsRow.sms_options),
          difficultyThresholds: readThresholdsFromSmsOptions(settingsRow.sms_options),
          updatedAt: settingsRow.updated_at,
        }
      : createEmptyWorkspace(teacherId).settings;

    const classes: ClassRoom[] = (classesRes.data || []).map((c) => ({
      id: c.id,
      name: c.name,
      subject: c.subject as SubjectPreset,
      scheduleNote: c.schedule_note || '',
      createdAt: c.created_at,
    }));

    const students: Student[] = (studentsRes.data || []).map((s) => ({
      id: s.id,
      classId: s.class_id,
      name: s.name,
      parentPhone: s.parent_phone || '',
      publicMemo: s.public_memo || '',
      createdAt: s.created_at,
      updatedAt: s.updated_at,
    }));
    students.sort((a, b) => a.name.localeCompare(b.name, 'ko'));

    const questionsByExam = new Map<string, ExamQuestion[]>();
    for (const q of questionsRes.data || []) {
      const list = questionsByExam.get(q.exam_id) || [];
      list.push({
        questionNumber: q.question_number,
        unitName: q.unit_name,
        difficulty: q.difficulty,
        correctAnswer: q.correct_answer,
        points: Number(q.points),
        solutionTrapSummary: q.solution_trap_summary || '',
      });
      questionsByExam.set(q.exam_id, list);
    }

    const exams: Exam[] = (examsRes.data || []).map((e) => ({
      id: e.id,
      classId: e.class_id,
      title: e.title,
      examDate: e.exam_date,
      weekKey: e.week_key,
      weekLabel: e.week_label,
      nextHomework: e.next_homework || '',
      lessonProgress: e.lesson_progress || '',
      lessonHomework: e.lesson_homework || '',
      lessonNotes: e.lesson_notes || '',
      pdfDiscardedAt: e.pdf_discarded_at,
      questions: questionsByExam.get(e.id) || [],
      createdAt: e.created_at,
    }));

    const pagesBySub = new Map<string, SubmissionPage[]>();
    for (const p of pagesRes.data || []) {
      const list = pagesBySub.get(p.submission_id) || [];
      list.push({
        id: p.id,
        submissionId: p.submission_id,
        pageNumber: p.page_number,
        storagePath: p.storage_path,
        widthPx: p.width_px,
        heightPx: p.height_px,
        sizeBytes: p.size_bytes,
        uploadedAt: p.uploaded_at,
        retentionExpiresAt: p.retention_expires_at,
      });
      pagesBySub.set(p.submission_id, list);
    }

    const analysesBySub = new Map<string, QuestionAnalysis[]>();
    for (const a of analysesRes.data || []) {
      const list = analysesBySub.get(a.submission_id) || [];
      list.push({
        questionNumber: a.question_number,
        studentAnswer: a.student_answer,
        isCorrect: a.is_correct,
        errorType: a.error_type,
        causeSummary: a.cause_summary,
        status: a.status,
      });
      analysesBySub.set(a.submission_id, list);
    }

    const submissions: ExamSubmission[] = (submissionsRes.data || []).map((sub) => ({
      id: sub.id,
      examId: sub.exam_id,
      studentId: sub.student_id,
      score: sub.score === null ? null : Number(sub.score),
      totalScore: Number(sub.total_score),
      frontNameVerified: sub.front_name_verified,
      nameCropMasked: sub.name_crop_masked,
      handwritingWarning: sub.handwriting_warning,
      handwritingWarningReason: sub.handwriting_warning_reason || '',
      warningResolved: sub.warning_resolved,
      pages: pagesBySub.get(sub.id) || [],
      analyses: analysesBySub.get(sub.id) || [],
      updatedAt: sub.updated_at,
    }));

    const messages: ParentMessage[] = (messagesRes.data || []).map((m) => ({
      id: m.id,
      submissionId: m.submission_id ?? null,
      studentId: m.student_id,
      examId: m.exam_id ?? null,
      classId: m.class_id ?? null,
      weekKey: m.week_key || '',
      draftText: m.draft_text,
      sentConfirmed: m.sent_confirmed,
      sentConfirmedAt: m.sent_confirmed_at,
      updatedAt: m.updated_at,
    }));

    const weeklyMemos: WeeklyMemo[] = (weeklyMemosRes.data || []).map((w) => ({
      id: w.id,
      studentId: w.student_id,
      weekKey: w.week_key,
      weekLabel: w.week_label || '',
      memo1: w.memo1 || '',
      updatedAt: w.updated_at,
    }));
    // 주의: weekly_private_memos(메모2)는 이 스냅샷에 절대 포함하지 않음 (전용 API로만 접근)
    const weekLessonNotes: WeekLessonNotes[] = (weekNotesRes.data || []).map((w) => ({
      id: w.id,
      classId: w.class_id,
      weekKey: w.week_key,
      weekLabel: w.week_label || '',
      lessonProgress: w.lesson_progress || '',
      lessonHomework: w.lesson_homework || '',
      lessonNotes: w.lesson_notes || '',
      updatedAt: w.updated_at,
    }));

    const scoreHistory = (historyRes.data || []).map((h) => ({
      id: h.id,
      studentId: h.student_id,
      classId: h.class_id,
      weekKey: h.week_key,
      weekLabel: h.week_label,
      examTitle: h.exam_title,
      score: Number(h.score),
      classAverage: Number(h.class_average),
      recordedAt: h.recorded_at,
    }));

    return { runtime, settings, classes, students, exams, submissions, messages, weekLessonNotes, weeklyMemos, scoreHistory };
  }

  const ws = getFallbackWorkspace(teacherId);
  const sortedStudents = [...ws.students].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  const normalizedSettings: TeacherSettings = {
    ...ws.settings,
    smsOptions: readSmsOptions(ws.settings.smsOptions),
    academyName: sanitizeInlineText(ws.settings.academyName, SMS_TEXT_LIMITS.academyName) ?? '',
    instructorName: sanitizeInlineText(ws.settings.instructorName, SMS_TEXT_LIMITS.instructorName) ?? '',
    defaultNotice: sanitizeNoticeText(ws.settings.defaultNotice, SMS_TEXT_LIMITS.defaultNotice) ?? '',
    difficultyThresholds: normalizeThresholds(ws.settings.difficultyThresholds),
  };
  return {
    runtime,
    settings: normalizedSettings,
    classes: ws.classes,
    students: sortedStudents, // 메모2(privateMemos) 물리 제외!
    exams: ws.exams,
    submissions: ws.submissions,
    messages: ws.messages,
    weekLessonNotes: ws.weekLessonNotes || [],
    weeklyMemos: ws.weeklyMemos || [],
    scoreHistory: ws.scoreHistory,
  };
}

// ============================================================================
// Settings
// ============================================================================

export async function updateTeacherSettings(teacherId: string, next: Partial<TeacherSettings>): Promise<TeacherSettings> {
  const nowIso = new Date().toISOString();
  const sb = getSupabaseAdmin();

  if (sb) {
    const { data: current } = await sb.from('teacher_settings').select('*').eq('teacher_id', teacherId).maybeSingle();
    const currentSmsOptions = readSmsOptions(current?.sms_options);
    const currentThresholds = readThresholdsFromSmsOptions(current?.sms_options);
    const currentText = readSmsTextFields(current?.sms_options);
    const booleanSmsPatch = Object.fromEntries(
      Object.entries(next.smsOptions || {}).filter(([, value]) => typeof value === 'boolean')
    );
    const mergedSmsOptions: SmsOptions = readSmsOptions({
      ...currentSmsOptions,
      ...booleanSmsPatch,
    });
    const mergedThresholds: DifficultyThresholds =
      next.difficultyThresholds !== undefined
        ? normalizeThresholds(next.difficultyThresholds)
        : currentThresholds;
    const mergedAcademyName =
      next.academyName !== undefined
        ? (sanitizeInlineText(next.academyName, SMS_TEXT_LIMITS.academyName) ?? '')
        : currentText.academyName;
    const mergedInstructorName =
      next.instructorName !== undefined
        ? (sanitizeInlineText(next.instructorName, SMS_TEXT_LIMITS.instructorName) ?? '')
        : currentText.instructorName;
    const mergedDefaultNotice =
      next.defaultNotice !== undefined
        ? (sanitizeNoticeText(next.defaultNotice, SMS_TEXT_LIMITS.defaultNotice) ?? '')
        : currentText.defaultNotice;
    const merged: TeacherSettings = {
      subjectPreset: (next.subjectPreset || current?.subject_preset || 'math') as SubjectPreset,
      toneSamples: next.toneSamples ?? current?.tone_samples ?? ['', '', ''],
      smsOptions: mergedSmsOptions,
      defaultNextHomework: next.defaultNextHomework ?? current?.default_next_homework ?? '',
      academyName: mergedAcademyName,
      instructorName: mergedInstructorName,
      defaultNotice: mergedDefaultNotice,
      difficultyThresholds: mergedThresholds,
      updatedAt: nowIso,
    };
    await sb.from('teacher_settings').upsert({
      teacher_id: teacherId,
      subject_preset: merged.subjectPreset,
      tone_samples: merged.toneSamples,
      // 스키마 변경 없이 기존 sms_options JSONB 안에 difficultyThresholds·문자 기본 정보 키를 함께 저장
      sms_options: {
        ...mergedSmsOptions,
        difficultyThresholds: mergedThresholds,
        academyName: mergedAcademyName,
        instructorName: mergedInstructorName,
        defaultNotice: mergedDefaultNotice,
      },
      default_next_homework: merged.defaultNextHomework,
      updated_at: nowIso,
    });
    return merged;
  }

  const ws = getFallbackWorkspace(teacherId);
  const booleanSmsPatch = next.smsOptions
    ? Object.fromEntries(
        Object.entries(next.smsOptions).filter(([, value]) => typeof value === 'boolean')
      )
    : null;
  const nextSmsOptions: SmsOptions = booleanSmsPatch
    ? readSmsOptions({ ...readSmsOptions(ws.settings.smsOptions), ...booleanSmsPatch })
    : readSmsOptions(ws.settings.smsOptions);
  ws.settings = {
    ...ws.settings,
    ...next,
    smsOptions: nextSmsOptions,
    academyName:
      next.academyName !== undefined
        ? (sanitizeInlineText(next.academyName, SMS_TEXT_LIMITS.academyName) ?? '')
        : sanitizeInlineText(ws.settings.academyName, SMS_TEXT_LIMITS.academyName) ?? '',
    instructorName:
      next.instructorName !== undefined
        ? (sanitizeInlineText(next.instructorName, SMS_TEXT_LIMITS.instructorName) ?? '')
        : sanitizeInlineText(ws.settings.instructorName, SMS_TEXT_LIMITS.instructorName) ?? '',
    defaultNotice:
      next.defaultNotice !== undefined
        ? (sanitizeNoticeText(next.defaultNotice, SMS_TEXT_LIMITS.defaultNotice) ?? '')
        : sanitizeNoticeText(ws.settings.defaultNotice, SMS_TEXT_LIMITS.defaultNotice) ?? '',
    difficultyThresholds:
      next.difficultyThresholds !== undefined
        ? normalizeThresholds(next.difficultyThresholds)
        : normalizeThresholds(ws.settings.difficultyThresholds),
    updatedAt: nowIso,
  };
  persistFallbackDb();
  return ws.settings;
}

// ============================================================================
// Multi-tenant Ownership Verification (service_role RLS 우회 방어)
// ============================================================================

export async function verifyClassOwnership(teacherId: string, classId: string): Promise<boolean> {
  if (!isValidUuid(classId)) return false;
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data } = await sb
      .from('classes')
      .select('id')
      .eq('id', classId)
      .eq('teacher_id', teacherId)
      .maybeSingle();
    return Boolean(data?.id);
  }
  const ws = getFallbackWorkspace(teacherId);
  return ws.classes.some((c) => c.id === classId);
}

export async function verifyStudentOwnership(teacherId: string, studentId: string): Promise<boolean> {
  if (!isValidUuid(studentId)) return false;
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data } = await sb
      .from('students')
      .select('id')
      .eq('id', studentId)
      .eq('teacher_id', teacherId)
      .maybeSingle();
    return Boolean(data?.id);
  }
  const ws = getFallbackWorkspace(teacherId);
  return ws.students.some((s) => s.id === studentId);
}

export async function verifyExamOwnership(teacherId: string, examId: string): Promise<boolean> {
  if (!isValidUuid(examId)) return false;
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data } = await sb
      .from('exams')
      .select('id')
      .eq('id', examId)
      .eq('teacher_id', teacherId)
      .maybeSingle();
    return Boolean(data?.id);
  }
  const ws = getFallbackWorkspace(teacherId);
  return ws.exams.some((e) => e.id === examId);
}

export async function verifySubmissionOwnership(
  teacherId: string,
  submissionId: string,
  expected?: { studentId?: string; examId?: string }
): Promise<boolean> {
  if (!isValidUuid(submissionId)) return false;
  if (expected?.studentId && !isValidUuid(expected.studentId)) return false;
  if (expected?.examId && !isValidUuid(expected.examId)) return false;

  const sb = getSupabaseAdmin();
  if (sb) {
    let query = sb
      .from('exam_submissions')
      .select('id')
      .eq('id', submissionId)
      .eq('teacher_id', teacherId);
    if (expected?.studentId) query = query.eq('student_id', expected.studentId);
    if (expected?.examId) query = query.eq('exam_id', expected.examId);
    const { data } = await query.maybeSingle();
    return Boolean(data?.id);
  }

  const ws = getFallbackWorkspace(teacherId);
  return ws.submissions.some(
    (s) =>
      s.id === submissionId &&
      (!expected?.studentId || s.studentId === expected.studentId) &&
      (!expected?.examId || s.examId === expected.examId)
  );
}

// ============================================================================
// Classes
// ============================================================================

export async function createClassRoom(
  teacherId: string,
  input: { name: string; subject: SubjectPreset; scheduleNote?: string }
): Promise<ClassRoom> {
  const nowIso = new Date().toISOString();
  const cls: ClassRoom = {
    id: crypto.randomUUID(),
    name: input.name.trim(),
    subject: input.subject,
    scheduleNote: (input.scheduleNote || '').trim(),
    createdAt: nowIso,
  };
  const sb = getSupabaseAdmin();
  if (sb) {
    await sb.from('classes').insert({
      id: cls.id,
      teacher_id: teacherId,
      name: cls.name,
      subject: cls.subject,
      schedule_note: cls.scheduleNote,
    });
    return cls;
  }

  const ws = getFallbackWorkspace(teacherId);
  ws.classes.push(cls);
  persistFallbackDb();
  return cls;
}

// ============================================================================
// Students & Physically Separated Private Memo (메모2)
// ============================================================================

export async function bulkCreateStudents(
  teacherId: string,
  classId: string,
  rows: Array<{ name: string; parentPhone: string; publicMemo?: string }>
): Promise<Student[]> {
  const nowIso = new Date().toISOString();
  const created: Student[] = rows
    .filter((r) => r.name.trim().length > 0)
    .map((r) => ({
      id: crypto.randomUUID(),
      classId,
      name: r.name.trim(),
      parentPhone: (r.parentPhone || '').trim(),
      publicMemo: (r.publicMemo || '').trim(),
      createdAt: nowIso,
      updatedAt: nowIso,
    }));

  if (created.length === 0) return [];

  const sb = getSupabaseAdmin();
  if (sb) {
    await sb.from('students').insert(
      created.map((s) => ({
        id: s.id,
        teacher_id: teacherId,
        class_id: s.classId,
        name: s.name,
        parent_phone: s.parentPhone,
        public_memo: s.publicMemo,
      }))
    );
    return created;
  }

  const ws = getFallbackWorkspace(teacherId);
  ws.students.push(...created);
  persistFallbackDb();
  return created;
}

export async function updateStudentPublicFields(
  teacherId: string,
  studentId: string,
  patch: Partial<Pick<Student, 'name' | 'parentPhone' | 'publicMemo'>>
): Promise<Student | null> {
  const nowIso = new Date().toISOString();
  const sb = getSupabaseAdmin();

  if (sb) {
    const updateData: Record<string, string> = { updated_at: nowIso };
    if (patch.name !== undefined) updateData.name = patch.name.trim();
    if (patch.parentPhone !== undefined) updateData.parent_phone = patch.parentPhone.trim();
    if (patch.publicMemo !== undefined) updateData.public_memo = patch.publicMemo;

    const { data } = await sb
      .from('students')
      .update(updateData)
      .eq('id', studentId)
      .eq('teacher_id', teacherId)
      .select('id, class_id, name, parent_phone, public_memo, created_at, updated_at')
      .maybeSingle();

    if (!data) return null;
    return {
      id: data.id,
      classId: data.class_id,
      name: data.name,
      parentPhone: data.parent_phone || '',
      publicMemo: data.public_memo || '',
      createdAt: data.created_at,
      updatedAt: data.updated_at,
    };
  }

  const ws = getFallbackWorkspace(teacherId);
  const target = ws.students.find((s) => s.id === studentId);
  if (!target) return null;
  if (patch.name !== undefined) target.name = patch.name.trim();
  if (patch.parentPhone !== undefined) target.parentPhone = patch.parentPhone.trim();
  if (patch.publicMemo !== undefined) target.publicMemo = patch.publicMemo;
  target.updatedAt = nowIso;
  persistFallbackDb();
  return target;
}

/** 메모2(강사 비공개) 전용 읽기 — 일반 학생 API와 완전 물리 분리 */
export async function getStudentPrivateMemo(teacherId: string, studentId: string): Promise<string> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data } = await sb
      .from('student_private_memos')
      .select('private_memo')
      .eq('student_id', studentId)
      .eq('teacher_id', teacherId)
      .maybeSingle();
    return data?.private_memo || '';
  }

  const ws = getFallbackWorkspace(teacherId);
  return ws.privateMemos[studentId] || '';
}

/** 메모2(강사 비공개) 전용 저장 — 일반 학생 API와 완전 물리 분리 (teacher_id 고정) */
export async function saveStudentPrivateMemo(
  teacherId: string,
  studentId: string,
  privateMemo: string
): Promise<string> {
  const nowIso = new Date().toISOString();
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data: existing } = await sb
      .from('student_private_memos')
      .select('student_id')
      .eq('student_id', studentId)
      .eq('teacher_id', teacherId)
      .maybeSingle();

    if (existing) {
      await sb
        .from('student_private_memos')
        .update({ private_memo: privateMemo, updated_at: nowIso })
        .eq('student_id', studentId)
        .eq('teacher_id', teacherId);
    } else {
      await sb.from('student_private_memos').insert({
        student_id: studentId,
        teacher_id: teacherId,
        private_memo: privateMemo,
        updated_at: nowIso,
      });
    }
    return privateMemo;
  }

  const ws = getFallbackWorkspace(teacherId);
  ws.privateMemos[studentId] = privateMemo;
  persistFallbackDb();
  return privateMemo;
}

// ============================================================================
// 주차별 학생 메모 (메모1 공개·문자 반영 / 메모2 강사 비공개 물리 분리)
// ============================================================================

export async function upsertWeeklyMemo(
  teacherId: string,
  input: { studentId: string; weekKey: string; weekLabel?: string; memo1: string }
): Promise<WeeklyMemo | null> {
  const nowIso = new Date().toISOString();
  const sb = getSupabaseAdmin();

  if (sb) {
    const { data: existing } = await sb
      .from('weekly_memos')
      .select('*')
      .eq('teacher_id', teacherId)
      .eq('student_id', input.studentId)
      .eq('week_key', input.weekKey)
      .maybeSingle();

    const record = {
      id: existing?.id || crypto.randomUUID(),
      teacher_id: teacherId,
      student_id: input.studentId,
      week_key: input.weekKey,
      week_label: input.weekLabel ?? existing?.week_label ?? '',
      memo1: input.memo1,
      updated_at: nowIso,
    };

    if (existing) {
      const { error } = await sb
        .from('weekly_memos')
        .update({ week_label: record.week_label, memo1: record.memo1, updated_at: nowIso })
        .eq('id', existing.id)
        .eq('teacher_id', teacherId);
      if (error) {
        console.error('[store] weekly memo update failed:', error.message);
        return null;
      }
    } else {
      const { error } = await sb.from('weekly_memos').insert(record);
      if (error) {
        console.error('[store] weekly memo insert failed:', error.message);
        return null;
      }
    }

    return {
      id: record.id,
      studentId: record.student_id,
      weekKey: record.week_key,
      weekLabel: record.week_label,
      memo1: record.memo1,
      updatedAt: record.updated_at,
    };
  }

  const ws = getFallbackWorkspace(teacherId);
  if (!ws.weeklyMemos) ws.weeklyMemos = [];
  let target = ws.weeklyMemos.find((m) => m.studentId === input.studentId && m.weekKey === input.weekKey);
  if (!target) {
    target = {
      id: crypto.randomUUID(),
      studentId: input.studentId,
      weekKey: input.weekKey,
      weekLabel: input.weekLabel || '',
      memo1: '',
      updatedAt: nowIso,
    };
    ws.weeklyMemos.push(target);
  }
  if (input.weekLabel !== undefined) target.weekLabel = input.weekLabel;
  target.memo1 = input.memo1;
  target.updatedAt = nowIso;
  persistFallbackDb();
  return target;
}

/** 주차별 메모2(비공개) 단건 조회 */
export async function getWeeklyPrivateMemo(
  teacherId: string,
  studentId: string,
  weekKey: string
): Promise<{ memo2: string; updatedAt: string | null }> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data } = await sb
      .from('weekly_private_memos')
      .select('memo2, updated_at')
      .eq('teacher_id', teacherId)
      .eq('student_id', studentId)
      .eq('week_key', weekKey)
      .maybeSingle();
    return { memo2: data?.memo2 || '', updatedAt: data?.updated_at ?? null };
  }
  const ws = getFallbackWorkspace(teacherId);
  const found = (ws.weeklyPrivateMemos || []).find(
    (m) => m.studentId === studentId && m.weekKey === weekKey
  );
  return { memo2: found?.memo2 || '', updatedAt: found?.updatedAt ?? null };
}

/** 주차별 메모2(비공개) 전체 주차 목록 (통합 메모 보기 전용) */
export async function getAllWeeklyPrivateMemos(
  teacherId: string,
  studentId: string
): Promise<WeeklyPrivateMemoRecord[]> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data } = await sb
      .from('weekly_private_memos')
      .select('student_id, week_key, week_label, memo2, updated_at')
      .eq('teacher_id', teacherId)
      .eq('student_id', studentId);
    return (data || []).map((m) => ({
      studentId: m.student_id,
      weekKey: m.week_key,
      weekLabel: m.week_label || '',
      memo2: m.memo2 || '',
      updatedAt: m.updated_at,
    }));
  }
  const ws = getFallbackWorkspace(teacherId);
  return (ws.weeklyPrivateMemos || []).filter((m) => m.studentId === studentId);
}

/** 주차별 메모2(비공개) 저장 — 전용 API에서만 호출 */
export async function saveWeeklyPrivateMemo(
  teacherId: string,
  input: { studentId: string; weekKey: string; weekLabel?: string; memo2: string }
): Promise<{ memo2: string; updatedAt: string }> {
  const nowIso = new Date().toISOString();
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data: existing } = await sb
      .from('weekly_private_memos')
      .select('id, week_label')
      .eq('teacher_id', teacherId)
      .eq('student_id', input.studentId)
      .eq('week_key', input.weekKey)
      .maybeSingle();

    if (existing) {
      await sb
        .from('weekly_private_memos')
        .update({
          week_label: input.weekLabel ?? existing.week_label ?? '',
          memo2: input.memo2,
          updated_at: nowIso,
        })
        .eq('id', existing.id)
        .eq('teacher_id', teacherId);
    } else {
      await sb.from('weekly_private_memos').insert({
        id: crypto.randomUUID(),
        teacher_id: teacherId,
        student_id: input.studentId,
        week_key: input.weekKey,
        week_label: input.weekLabel ?? '',
        memo2: input.memo2,
        updated_at: nowIso,
      });
    }
    return { memo2: input.memo2, updatedAt: nowIso };
  }

  const ws = getFallbackWorkspace(teacherId);
  if (!ws.weeklyPrivateMemos) ws.weeklyPrivateMemos = [];
  let target = ws.weeklyPrivateMemos.find(
    (m) => m.studentId === input.studentId && m.weekKey === input.weekKey
  );
  if (!target) {
    target = {
      studentId: input.studentId,
      weekKey: input.weekKey,
      weekLabel: input.weekLabel || '',
      memo2: '',
      updatedAt: nowIso,
    };
    ws.weeklyPrivateMemos.push(target);
  }
  if (input.weekLabel !== undefined) target.weekLabel = input.weekLabel;
  target.memo2 = input.memo2;
  target.updatedAt = nowIso;
  persistFallbackDb();
  return { memo2: input.memo2, updatedAt: nowIso };
}

// ============================================================================
// Exams & Questions (원본 PDF 보관 금지, 메타데이터만 저장)
// ============================================================================

export async function createOrUpdateExam(
  teacherId: string,
  input: {
    id?: string;
    classId: string;
    title: string;
    examDate: string;
    weekKey: string;
    weekLabel: string;
    nextHomework: string;
    lessonProgress?: string;
    lessonHomework?: string;
    lessonNotes?: string;
    pdfDiscardedAt?: string | null;
    questions: ExamQuestion[];
  }
): Promise<Exam> {
  const nowIso = new Date().toISOString();
  const isUpdate = Boolean(input.id);
  const examId = input.id || crypto.randomUUID();
  const exam: Exam = {
    id: examId,
    classId: input.classId,
    title: input.title.trim(),
    examDate: input.examDate,
    weekKey: input.weekKey,
    weekLabel: input.weekLabel,
    nextHomework: input.nextHomework,
    lessonProgress: (input.lessonProgress || '').trim(),
    lessonHomework: (input.lessonHomework || '').trim(),
    lessonNotes: (input.lessonNotes || '').trim(),
    pdfDiscardedAt: input.pdfDiscardedAt ?? null,
    questions: input.questions,
    createdAt: nowIso,
  };

  const sb = getSupabaseAdmin();
  if (sb) {
    if (isUpdate) {
      const updatePayload: Record<string, unknown> = {
        class_id: exam.classId,
        title: exam.title,
        exam_date: exam.examDate,
        week_key: exam.weekKey,
        week_label: exam.weekLabel,
        next_homework: exam.nextHomework,
        pdf_discarded_at: exam.pdfDiscardedAt,
      };
      if (input.lessonProgress !== undefined) updatePayload.lesson_progress = exam.lessonProgress;
      if (input.lessonHomework !== undefined) updatePayload.lesson_homework = exam.lessonHomework;
      if (input.lessonNotes !== undefined) updatePayload.lesson_notes = exam.lessonNotes;
      const { error: updateError } = await sb
        .from('exams')
        .update(updatePayload)
        .eq('id', exam.id)
        .eq('teacher_id', teacherId);
      if (updateError) console.error('[store] exam update failed:', updateError.message);
    } else {
      const { error: insertError } = await sb.from('exams').insert({
        id: exam.id,
        teacher_id: teacherId,
        class_id: exam.classId,
        title: exam.title,
        exam_date: exam.examDate,
        week_key: exam.weekKey,
        week_label: exam.weekLabel,
        next_homework: exam.nextHomework,
        lesson_progress: exam.lessonProgress,
        lesson_homework: exam.lessonHomework,
        lesson_notes: exam.lessonNotes,
        pdf_discarded_at: exam.pdfDiscardedAt,
      });
      if (insertError) console.error('[store] exam insert failed:', insertError.message);
    }

    await sb.from('exam_questions').delete().eq('exam_id', exam.id).eq('teacher_id', teacherId);
    if (exam.questions.length > 0) {
      await sb.from('exam_questions').insert(
        exam.questions.map((q) => ({
          teacher_id: teacherId,
          exam_id: exam.id,
          question_number: q.questionNumber,
          unit_name: q.unitName,
          difficulty: q.difficulty,
          correct_answer: q.correctAnswer,
          points: q.points,
          solution_trap_summary: q.solutionTrapSummary,
        }))
      );
    }
    return exam;
  }

  const ws = getFallbackWorkspace(teacherId);
  const idx = ws.exams.findIndex((e) => e.id === exam.id);
  if (idx >= 0) {
    const prev = ws.exams[idx];
    ws.exams[idx] = {
      ...prev,
      ...exam,
      lessonProgress: input.lessonProgress !== undefined ? exam.lessonProgress : prev.lessonProgress || '',
      lessonHomework: input.lessonHomework !== undefined ? exam.lessonHomework : prev.lessonHomework || '',
      lessonNotes: input.lessonNotes !== undefined ? exam.lessonNotes : prev.lessonNotes || '',
    };
  } else {
    ws.exams.unshift(exam);
  }
  persistFallbackDb();
  return exam;
}

export async function updateExamLessonNotes(
  teacherId: string,
  examId: string,
  notes: { lessonProgress?: string; lessonHomework?: string; lessonNotes?: string }
): Promise<Exam | null> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const patch: Record<string, string> = {};
    if (notes.lessonProgress !== undefined) patch.lesson_progress = notes.lessonProgress.trim();
    if (notes.lessonHomework !== undefined) patch.lesson_homework = notes.lessonHomework.trim();
    if (notes.lessonNotes !== undefined) patch.lesson_notes = notes.lessonNotes.trim();
    if (Object.keys(patch).length > 0) {
      const { error } = await sb
        .from('exams')
        .update(patch)
        .eq('id', examId)
        .eq('teacher_id', teacherId);
      if (error) {
        console.error('[store] lesson notes update failed:', error.message);
        return null;
      }
    }
    const snap = await getWorkspaceSnapshot(teacherId, '');
    return snap.exams.find((e) => e.id === examId) || null;
  }

  const ws = getFallbackWorkspace(teacherId);
  const target = ws.exams.find((e) => e.id === examId);
  if (!target) return null;
  if (notes.lessonProgress !== undefined) target.lessonProgress = notes.lessonProgress.trim();
  if (notes.lessonHomework !== undefined) target.lessonHomework = notes.lessonHomework.trim();
  if (notes.lessonNotes !== undefined) target.lessonNotes = notes.lessonNotes.trim();
  persistFallbackDb();
  return target;
}

/**
 * 주차별 수업 전달사항 저장 (시험이 없는 주차에서도 문자 생성에 사용)
 * - 같은 주차에 시험이 있으면 exams.lesson_* 컬럼에도 함께 반영해 기존 데이터·화면과 어긋나지 않게 유지
 */
export async function upsertWeekLessonNotes(
  teacherId: string,
  input: {
    classId: string;
    weekKey: string;
    weekLabel?: string;
    lessonProgress?: string;
    lessonHomework?: string;
    lessonNotes?: string;
  }
): Promise<WeekLessonNotes | null> {
  const nowIso = new Date().toISOString();
  const sb = getSupabaseAdmin();

  if (sb) {
    const { data: existing } = await sb
      .from('week_lesson_notes')
      .select('*')
      .eq('teacher_id', teacherId)
      .eq('class_id', input.classId)
      .eq('week_key', input.weekKey)
      .maybeSingle();

    const record = {
      id: existing?.id || crypto.randomUUID(),
      teacher_id: teacherId,
      class_id: input.classId,
      week_key: input.weekKey,
      week_label: input.weekLabel ?? existing?.week_label ?? '',
      lesson_progress:
        input.lessonProgress !== undefined ? input.lessonProgress.trim() : (existing?.lesson_progress ?? ''),
      lesson_homework:
        input.lessonHomework !== undefined ? input.lessonHomework.trim() : (existing?.lesson_homework ?? ''),
      lesson_notes: input.lessonNotes !== undefined ? input.lessonNotes.trim() : (existing?.lesson_notes ?? ''),
      updated_at: nowIso,
    };

    if (existing) {
      const { error } = await sb
        .from('week_lesson_notes')
        .update({
          week_label: record.week_label,
          lesson_progress: record.lesson_progress,
          lesson_homework: record.lesson_homework,
          lesson_notes: record.lesson_notes,
          updated_at: nowIso,
        })
        .eq('id', existing.id)
        .eq('teacher_id', teacherId);
      if (error) {
        console.error('[store] week lesson notes update failed:', error.message);
        return null;
      }
    } else {
      const { error } = await sb.from('week_lesson_notes').insert(record);
      if (error) {
        console.error('[store] week lesson notes insert failed:', error.message);
        return null;
      }
    }

    await sb
      .from('exams')
      .update({
        lesson_progress: record.lesson_progress,
        lesson_homework: record.lesson_homework,
        lesson_notes: record.lesson_notes,
      })
      .eq('teacher_id', teacherId)
      .eq('class_id', input.classId)
      .eq('week_key', input.weekKey);

    return {
      id: record.id,
      classId: record.class_id,
      weekKey: record.week_key,
      weekLabel: record.week_label,
      lessonProgress: record.lesson_progress,
      lessonHomework: record.lesson_homework,
      lessonNotes: record.lesson_notes,
      updatedAt: record.updated_at,
    };
  }

  const ws = getFallbackWorkspace(teacherId);
  if (!ws.weekLessonNotes) ws.weekLessonNotes = [];
  let target = ws.weekLessonNotes.find(
    (w) => w.classId === input.classId && w.weekKey === input.weekKey
  );
  if (!target) {
    target = {
      id: crypto.randomUUID(),
      classId: input.classId,
      weekKey: input.weekKey,
      weekLabel: input.weekLabel || '',
      lessonProgress: '',
      lessonHomework: '',
      lessonNotes: '',
      updatedAt: nowIso,
    };
    ws.weekLessonNotes.push(target);
  }
  if (input.weekLabel !== undefined) target.weekLabel = input.weekLabel;
  if (input.lessonProgress !== undefined) target.lessonProgress = input.lessonProgress.trim();
  if (input.lessonHomework !== undefined) target.lessonHomework = input.lessonHomework.trim();
  if (input.lessonNotes !== undefined) target.lessonNotes = input.lessonNotes.trim();
  target.updatedAt = nowIso;

  for (const exam of ws.exams) {
    if (exam.classId === input.classId && exam.weekKey === input.weekKey) {
      exam.lessonProgress = target.lessonProgress;
      exam.lessonHomework = target.lessonHomework;
      exam.lessonNotes = target.lessonNotes;
    }
  }
  persistFallbackDb();
  return target;
}

// ============================================================================
// Submissions, Pages (Private Storage + 서명 URL), Analyses & Messages
// ============================================================================

export async function upsertSubmissionMeta(
  teacherId: string,
  input: {
    examId: string;
    studentId: string;
    score?: number | null;
    frontNameVerified?: boolean;
    nameCropMasked?: boolean;
    handwritingWarning?: boolean;
    handwritingWarningReason?: string;
    warningResolved?: boolean;
    analyses?: QuestionAnalysis[];
  }
): Promise<ExamSubmission> {
  const nowIso = new Date().toISOString();
  const sb = getSupabaseAdmin();

  if (sb) {
    const { data: existing } = await sb
      .from('exam_submissions')
      .select('*')
      .eq('teacher_id', teacherId)
      .eq('exam_id', input.examId)
      .eq('student_id', input.studentId)
      .maybeSingle();

    const subId = existing?.id || crypto.randomUUID();
    const record = {
      id: subId,
      teacher_id: teacherId,
      exam_id: input.examId,
      student_id: input.studentId,
      score: input.score !== undefined ? input.score : (existing?.score ?? null),
      total_score: existing?.total_score ?? 100,
      front_name_verified: input.frontNameVerified ?? existing?.front_name_verified ?? false,
      name_crop_masked: input.nameCropMasked ?? existing?.name_crop_masked ?? false,
      handwriting_warning: input.handwritingWarning ?? existing?.handwriting_warning ?? false,
      handwriting_warning_reason: input.handwritingWarningReason ?? existing?.handwriting_warning_reason ?? '',
      warning_resolved: input.warningResolved ?? existing?.warning_resolved ?? false,
      updated_at: nowIso,
    };

    await sb.from('exam_submissions').upsert(record);

    if (input.analyses) {
      await sb.from('question_analyses').delete().eq('submission_id', subId).eq('teacher_id', teacherId);
      if (input.analyses.length > 0) {
        await sb.from('question_analyses').insert(
          input.analyses.map((a) => ({
            teacher_id: teacherId,
            submission_id: subId,
            question_number: a.questionNumber,
            student_answer: a.studentAnswer,
            is_correct: a.isCorrect,
            error_type: a.errorType,
            cause_summary: a.causeSummary,
            status: a.status,
          }))
        );
      }
    }

    const snap = await getWorkspaceSnapshot(teacherId, '');
    const found = snap.submissions.find((s) => s.id === subId);
    if (found) return found;
  }

  const ws = getFallbackWorkspace(teacherId);
  let sub = ws.submissions.find((s) => s.examId === input.examId && s.studentId === input.studentId);
  if (!sub) {
    sub = {
      id: crypto.randomUUID(),
      examId: input.examId,
      studentId: input.studentId,
      score: input.score ?? null,
      totalScore: 100,
      frontNameVerified: input.frontNameVerified ?? false,
      nameCropMasked: input.nameCropMasked ?? false,
      handwritingWarning: input.handwritingWarning ?? false,
      handwritingWarningReason: input.handwritingWarningReason ?? '',
      warningResolved: input.warningResolved ?? false,
      pages: [],
      analyses: input.analyses ?? [],
      updatedAt: nowIso,
    };
    ws.submissions.push(sub);
  } else {
    if (input.score !== undefined) sub.score = input.score;
    if (input.frontNameVerified !== undefined) sub.frontNameVerified = input.frontNameVerified;
    if (input.nameCropMasked !== undefined) sub.nameCropMasked = input.nameCropMasked;
    if (input.handwritingWarning !== undefined) sub.handwritingWarning = input.handwritingWarning;
    if (input.handwritingWarningReason !== undefined) sub.handwritingWarningReason = input.handwritingWarningReason;
    if (input.warningResolved !== undefined) sub.warningResolved = input.warningResolved;
    if (input.analyses !== undefined) sub.analyses = input.analyses;
    sub.updatedAt = nowIso;
  }

  persistFallbackDb();
  return sub;
}

export class PageLimitExceededError extends Error {
  constructor() {
    super(`시험지 사진은 최대 ${MAX_EXAM_SHEET_PAGES}장까지 올릴 수 있습니다.`);
    this.name = 'PageLimitExceededError';
  }
}

export async function addSubmissionPage(
  teacherId: string,
  params: {
    examId: string;
    studentId: string;
    pageNumber: number;
    dataUrl: string;
    widthPx: number;
    heightPx: number;
    sizeBytes: number;
    frontNameVerified: boolean;
    nameCropMasked: boolean;
    handwritingWarning: boolean;
    handwritingWarningReason: string;
  }
): Promise<{ submission: ExamSubmission; page: SubmissionPage }> {
  const sub = await upsertSubmissionMeta(teacherId, {
    examId: params.examId,
    studentId: params.studentId,
    frontNameVerified: params.frontNameVerified,
    nameCropMasked: params.nameCropMasked,
    handwritingWarning: params.handwritingWarning,
    handwritingWarningReason: params.handwritingWarningReason,
  });
  if (sub.pages.length >= MAX_EXAM_SHEET_PAGES) {
    throw new PageLimitExceededError();
  }

  const pageId = crypto.randomUUID();
  const uploadedAt = new Date().toISOString();
  const expires = new Date();
  expires.setFullYear(expires.getFullYear() + 1);
  const retentionExpiresAt = expires.toISOString();

  const sb = getSupabaseAdmin();
  if (sb) {
    const base64 = params.dataUrl.replace(/^data:image\/\w+;base64,/, '');
    const buffer = Buffer.from(base64, 'base64');
    // R2가 설정돼 있으면 신규 업로드는 R2 비공개 버킷(r2: 접두 경로)으로,
    // 아니면 기존 Supabase Private Storage(exam-sheets)로 저장한다.
    const useR2 = isR2Configured();
    const storagePath = useR2
      ? buildR2SheetStoragePath(teacherId, sub.id, params.pageNumber, pageId.slice(0, 6))
      : `${teacherId}/${sub.id}/page-${params.pageNumber}-${pageId.slice(0, 6)}.jpg`;
    if (useR2) {
      await uploadR2Object(storagePath, buffer, 'image/jpeg');
    } else {
      await sb.storage.from('exam-sheets').upload(storagePath, buffer, {
        contentType: 'image/jpeg',
        upsert: true,
      });
    }
    await sb.from('submission_pages').insert({
      id: pageId,
      teacher_id: teacherId,
      submission_id: sub.id,
      page_number: params.pageNumber,
      storage_path: storagePath,
      width_px: params.widthPx,
      height_px: params.heightPx,
      size_bytes: params.sizeBytes,
      uploaded_at: uploadedAt,
      retention_expires_at: retentionExpiresAt,
    });
    const page: SubmissionPage = {
      id: pageId,
      submissionId: sub.id,
      pageNumber: params.pageNumber,
      storagePath,
      widthPx: params.widthPx,
      heightPx: params.heightPx,
      sizeBytes: params.sizeBytes,
      uploadedAt,
      retentionExpiresAt,
    };
    return { submission: sub, page };
  }

  const ws = getFallbackWorkspace(teacherId);
  const targetSub = ws.submissions.find((s) => s.id === sub.id)!;
  const storagePath = `${teacherId}/${sub.id}/page-${params.pageNumber}-${pageId.slice(0, 6)}.jpg`;
  const page: SubmissionPage = {
    id: pageId,
    submissionId: sub.id,
    pageNumber: params.pageNumber,
    storagePath,
    widthPx: params.widthPx,
    heightPx: params.heightPx,
    sizeBytes: params.sizeBytes,
    uploadedAt,
    retentionExpiresAt,
    fallbackDataUrl: params.dataUrl,
  };
  targetSub.pages.push(page);
  persistFallbackDb();
  return { submission: targetSub, page };
}

export async function getSignedPageUrl(
  teacherId: string,
  pageId: string
): Promise<{ url: string; expiresInSeconds: number } | null> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data: page } = await sb
      .from('submission_pages')
      .select('storage_path')
      .eq('id', pageId)
      .eq('teacher_id', teacherId)
      .maybeSingle();

    if (!page?.storage_path) return null;
    if (isR2StoragePath(page.storage_path)) {
      // R2 비공개 버킷: 10분 임시 서명 URL
      if (!isTeacherR2Path(page.storage_path, teacherId)) return null;
      const url = await getSignedR2Url(page.storage_path, R2_SIGNED_URL_TTL_SECONDS);
      if (!url) return null;
      return { url, expiresInSeconds: R2_SIGNED_URL_TTL_SECONDS };
    }
    // 기존 Supabase Private Storage 경로(하위 호환)
    const { data: signed, error } = await sb.storage
      .from('exam-sheets')
      .createSignedUrl(page.storage_path, 60); // 60초 Signed URL
    if (error || !signed?.signedUrl) return null;
    return { url: signed.signedUrl, expiresInSeconds: 60 };
  }

  const ws = getFallbackWorkspace(teacherId);
  for (const sub of ws.submissions) {
    const found = sub.pages.find((p) => p.id === pageId);
    if (found?.fallbackDataUrl) {
      return { url: found.fallbackDataUrl, expiresInSeconds: 60 };
    }
  }
  return null;
}

/**
 * 서버 내부용: 보관 중인 시험지 페이지 이미지를 base64 data URL로 읽어옵니다 (최대 15장).
 * 풀이 원인 분석 시 강사가 올린 답안지 사진을 AI에 전달하기 위해 사용합니다.
 */
export async function getPageImagesBase64(
  teacherId: string,
  pages: SubmissionPage[]
): Promise<string[]> {
  const out: string[] = [];
  const ordered = [...pages].sort((a, b) => a.pageNumber - b.pageNumber);
  const targets = ordered.slice(0, MAX_EXAM_SHEET_PAGES);
  if (targets.length === 0) return out;
  const sb = getSupabaseAdmin();
  if (sb) {
    for (const page of targets) {
      if (!page.storagePath) continue;
      if (isR2StoragePath(page.storagePath)) {
        // R2 비공개 버킷에서 서버가 직접 읽어옴
        if (!isTeacherR2Path(page.storagePath, teacherId)) continue;
        const buf = await downloadR2Object(page.storagePath);
        if (!buf || buf.length === 0) continue;
        out.push(`data:image/jpeg;base64,${buf.toString('base64')}`);
        continue;
      }
      // 기존 Supabase Private Storage 경로(하위 호환)
      if (!page.storagePath.startsWith(`${teacherId}/`)) continue;
      try {
        const { data, error } = await sb.storage.from('exam-sheets').download(page.storagePath);
        if (error || !data) continue;
        const buf = Buffer.from(await data.arrayBuffer());
        if (buf.length === 0) continue;
        out.push(`data:image/jpeg;base64,${buf.toString('base64')}`);
      } catch {
        // 다음 페이지 시도
      }
    }
    return out;
  }
  for (const page of targets) {
    if (page.fallbackDataUrl && /^data:image\/(jpeg|jpg|png|webp);base64,/i.test(page.fallbackDataUrl)) {
      out.push(page.fallbackDataUrl);
    }
  }
  return out;
}

export async function deleteSubmissionPage(teacherId: string, pageId: string): Promise<boolean> {
  const sb = getSupabaseAdmin();
  if (sb) {
    const { data: page } = await sb
      .from('submission_pages')
      .select('storage_path')
      .eq('id', pageId)
      .eq('teacher_id', teacherId)
      .maybeSingle();
    if (!page) return false;
    if (isR2StoragePath(page.storage_path)) {
      if (isTeacherR2Path(page.storage_path, teacherId)) {
        await deleteR2Object(page.storage_path);
      }
    } else {
      await sb.storage.from('exam-sheets').remove([page.storage_path]);
    }
    await sb.from('submission_pages').delete().eq('id', pageId).eq('teacher_id', teacherId);
    return true;
  }

  const ws = getFallbackWorkspace(teacherId);
  let removed = false;
  for (const sub of ws.submissions) {
    const before = sub.pages.length;
    sub.pages = sub.pages.filter((p) => p.id !== pageId);
    if (sub.pages.length < before) removed = true;
  }
  if (removed) persistFallbackDb();
  return removed;
}

export async function upsertParentMessage(
  teacherId: string,
  input: {
    submissionId?: string | null;
    studentId: string;
    examId?: string | null;
    classId?: string | null;
    weekKey?: string;
    draftText?: string;
    sentConfirmed?: boolean;
  }
): Promise<ParentMessage> {
  const nowIso = new Date().toISOString();
  const submissionId = input.submissionId || null;
  const examId = input.examId || null;
  let classId = input.classId || null;
  let weekKey = input.weekKey || '';
  const sb = getSupabaseAdmin();

  if (sb) {
    // 시험 문자면 시험에서 반·주차를 보강 (호출부가 classId/weekKey를 생략해도 안전)
    if ((!classId || !weekKey) && examId) {
      const { data: examRow } = await sb
        .from('exams')
        .select('class_id, week_key')
        .eq('id', examId)
        .eq('teacher_id', teacherId)
        .maybeSingle();
      if (examRow) {
        classId = classId || examRow.class_id;
        weekKey = weekKey || examRow.week_key;
      }
    }

    let existing: Record<string, unknown> | null = null;
    if (submissionId) {
      const { data } = await sb
        .from('parent_messages')
        .select('*')
        .eq('teacher_id', teacherId)
        .eq('submission_id', submissionId)
        .maybeSingle();
      existing = data;
    } else {
      let query = sb
        .from('parent_messages')
        .select('*')
        .eq('teacher_id', teacherId)
        .eq('student_id', input.studentId)
        .is('submission_id', null);
      if (classId) query = query.eq('class_id', classId);
      if (weekKey) query = query.eq('week_key', weekKey);
      const { data } = await query.maybeSingle();
      existing = data;
    }

    const id = (existing?.id as string) || crypto.randomUUID();
    const sentConfirmed =
      input.sentConfirmed !== undefined ? input.sentConfirmed : Boolean(existing?.sent_confirmed ?? false);
    const sentConfirmedAt =
      input.sentConfirmed === true
        ? nowIso
        : input.sentConfirmed === false
          ? null
          : ((existing?.sent_confirmed_at as string | null) ?? null);

    const record = {
      id,
      teacher_id: teacherId,
      submission_id: submissionId,
      student_id: input.studentId,
      exam_id: examId,
      class_id: classId,
      week_key: weekKey,
      draft_text: input.draftText !== undefined ? input.draftText : ((existing?.draft_text as string) ?? ''),
      sent_confirmed: sentConfirmed,
      sent_confirmed_at: sentConfirmedAt,
      updated_at: nowIso,
    };

    if (existing) {
      const patch: Record<string, unknown> = {
        draft_text: record.draft_text,
        sent_confirmed: record.sent_confirmed,
        sent_confirmed_at: record.sent_confirmed_at,
        updated_at: record.updated_at,
      };
      if (classId) patch.class_id = classId;
      if (weekKey) patch.week_key = weekKey;
      if (examId) patch.exam_id = examId;
      await sb.from('parent_messages').update(patch).eq('id', existing.id).eq('teacher_id', teacherId);
    } else {
      const { error } = await sb.from('parent_messages').insert(record);
      if (error) console.error('[store] parent message insert failed:', error.message);
    }

    // 시험 결과와 연결된 문자가 생기면 같은 주차의 '시험 없는 문자' 중복 행은 정리
    if (submissionId && classId && weekKey) {
      await sb
        .from('parent_messages')
        .delete()
        .eq('teacher_id', teacherId)
        .eq('student_id', input.studentId)
        .eq('class_id', classId)
        .eq('week_key', weekKey)
        .is('submission_id', null);
    }

    return {
      id: record.id,
      submissionId: record.submission_id,
      studentId: record.student_id,
      examId: record.exam_id,
      classId: record.class_id,
      weekKey: record.week_key,
      draftText: record.draft_text,
      sentConfirmed: record.sent_confirmed,
      sentConfirmedAt: record.sent_confirmed_at,
      updatedAt: record.updated_at,
    };
  }

  const ws = getFallbackWorkspace(teacherId);
  let msg = submissionId
    ? ws.messages.find((m) => m.submissionId === submissionId)
    : ws.messages.find(
        (m) =>
          !m.submissionId &&
          m.studentId === input.studentId &&
          (!classId || m.classId === classId) &&
          (!weekKey || m.weekKey === weekKey)
      );
  if (submissionId && classId && weekKey) {
    ws.messages = ws.messages.filter(
      (m) =>
        !(
          !m.submissionId &&
          m.studentId === input.studentId &&
          m.classId === classId &&
          m.weekKey === weekKey
        )
    );
  }
  if (!msg) {
    msg = {
      id: crypto.randomUUID(),
      submissionId,
      studentId: input.studentId,
      examId,
      classId,
      weekKey,
      draftText: input.draftText ?? '',
      sentConfirmed: input.sentConfirmed ?? false,
      sentConfirmedAt: input.sentConfirmed ? nowIso : null,
      updatedAt: nowIso,
    };
    ws.messages.push(msg);
  } else {
    if (input.draftText !== undefined) msg.draftText = input.draftText;
    if (input.sentConfirmed !== undefined) {
      msg.sentConfirmed = input.sentConfirmed;
      msg.sentConfirmedAt = input.sentConfirmed ? nowIso : null;
    }
    if (classId) msg.classId = classId;
    if (weekKey) msg.weekKey = weekKey;
    if (examId) msg.examId = examId;
    msg.updatedAt = nowIso;
  }
  persistFallbackDb();
  return msg;
}
