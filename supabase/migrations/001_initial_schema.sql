-- ============================================================================
-- Stealth TA MVP v0.1 — Supabase PostgreSQL Schema & RLS Policies
-- Multi-tenant teacher isolation (teacher_id = auth.uid())
-- Physically separated private memo table (Memo 2)
-- Private Storage bucket (exam-sheets) with 60s Signed URL access
-- ============================================================================

create extension if not exists "pgcrypto";

-- 1. Teacher Settings (말투 복제용 문자 2~3개, 문자 포함 항목 ON/OFF, 과목 프리셋)
create table if not exists public.teacher_settings (
  teacher_id uuid primary key references auth.users(id) on delete cascade,
  subject_preset text not null default 'math' check (subject_preset in ('math', 'english', 'korean')),
  tone_samples jsonb not null default '[]'::jsonb,
  sms_options jsonb not null default '{
    "includeScore": true,
    "includeWrongItems": true,
    "includeNextHomework": true,
    "includeEncouragement": true,
    "includeClassAverage": false
  }'::jsonb,
  default_next_homework text not null default '',
  updated_at timestamptz not null default now()
);

-- 2. Classes (반 목록)
create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  subject text not null default 'math' check (subject in ('math', 'english', 'korean')),
  schedule_note text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists idx_classes_teacher on public.classes(teacher_id);

-- 3. Students (학생 기본 정보 + 메모1 공개·문자 반영용)
-- 주의: 메모2(강사 비공개)는 이 테이블에 절대 저장하지 않고 student_private_memos로 물리 분리함
create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  name text not null,
  parent_phone text not null default '',
  public_memo text not null default '', -- 메모1: 공개·문자 반영용
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_students_teacher_class on public.students(teacher_id, class_id);

-- 4. Student Private Memos (메모2: 강사 비공개 — 물리 분리 테이블)
-- 일반 학생 API 응답에 포함되지 않으며, AI 문자 생성 프롬프트에 절대 포함 금지
create table if not exists public.student_private_memos (
  student_id uuid primary key references public.students(id) on delete cascade,
  teacher_id uuid not null references auth.users(id) on delete cascade,
  private_memo text not null default '',
  updated_at timestamptz not null default now()
);
create index if not exists idx_private_memos_teacher on public.student_private_memos(teacher_id);

-- 5. Exams (시험 메타데이터 — 원본 PDF는 파싱 직후 즉시 파기, 저장 컬럼 없음)
create table if not exists public.exams (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  title text not null,
  exam_date date not null default current_date,
  week_key text not null, -- 예: '2026-12-W4'
  week_label text not null, -- 예: '2026년 12월 4주차'
  next_homework text not null default '',
  pdf_discarded_at timestamptz, -- 원본 PDF 즉시 파기 시각 기록
  created_at timestamptz not null default now()
);
create index if not exists idx_exams_teacher_class_week on public.exams(teacher_id, class_id, week_key);

-- 6. Exam Questions (문항 메타데이터만 저장 — 시중 교재 원문 텍스트/이미지 미보관)
create table if not exists public.exam_questions (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id) on delete cascade,
  exam_id uuid not null references public.exams(id) on delete cascade,
  question_number int not null,
  unit_name text not null,
  difficulty text not null default '중' check (difficulty in ('하', '중', '상', '최상')),
  correct_answer text not null,
  points numeric(5,1) not null default 12.5,
  solution_trap_summary text not null default '', -- AI 재작성 핵심 풀이/함정 요약
  unique (exam_id, question_number)
);
create index if not exists idx_exam_questions_exam on public.exam_questions(exam_id);

-- 7. Exam Submissions (학생별 시험 제출 및 채점/경고 상태)
create table if not exists public.exam_submissions (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id) on delete cascade,
  exam_id uuid not null references public.exams(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  score numeric(5,1),
  total_score numeric(5,1) not null default 100,
  front_name_verified boolean not null default false,
  name_crop_masked boolean not null default false,
  handwriting_warning boolean not null default false,
  handwriting_warning_reason text not null default '',
  warning_resolved boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (exam_id, student_id)
);
create index if not exists idx_submissions_teacher_exam on public.exam_submissions(teacher_id, exam_id);

-- 8. Submission Pages (시험지 촬영/업로드 이미지 — Private Storage 경로, 1년 보관 후 파기)
create table if not exists public.submission_pages (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id) on delete cascade,
  submission_id uuid not null references public.exam_submissions(id) on delete cascade,
  page_number int not null,
  storage_path text not null, -- '<teacher_id>/<submission_id>/page-<n>.jpg'
  width_px int not null default 1600,
  height_px int not null default 2200,
  size_bytes int not null default 0,
  uploaded_at timestamptz not null default now(),
  retention_expires_at timestamptz not null default (now() + interval '1 year')
);
create index if not exists idx_submission_pages_sub on public.submission_pages(submission_id);

-- 9. Question Analyses (학생별 틀린 문항 풀이 원인 분석)
create table if not exists public.question_analyses (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id) on delete cascade,
  submission_id uuid not null references public.exam_submissions(id) on delete cascade,
  question_number int not null,
  student_answer text not null default '',
  is_correct boolean not null default false,
  error_type text not null default '개념 부족'
    check (error_type in ('계산 실수', '개념 부족', '백지', '판독 보류', '정답')),
  cause_summary text not null default '',
  status text not null default 'ANALYZED' check (status in ('ANALYZED', 'HOLD_ILLEGIBLE')),
  unique (submission_id, question_number)
);
create index if not exists idx_question_analyses_sub on public.question_analyses(submission_id);

-- 10. Parent Messages (학부모 문자 초안 및 수동 발송 확인 상태)
create table if not exists public.parent_messages (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id) on delete cascade,
  submission_id uuid not null unique references public.exam_submissions(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  exam_id uuid not null references public.exams(id) on delete cascade,
  draft_text text not null default '',
  sent_confirmed boolean not null default false, -- 강사가 [보냄 확인] 1탭 시에만 true
  sent_confirmed_at timestamptz,
  updated_at timestamptz not null default now()
);
create index if not exists idx_parent_messages_teacher_exam on public.parent_messages(teacher_id, exam_id);

-- 11. Weekly Score History (주차별 성적 추이용 요약 — 과거 시험 포함)
create table if not exists public.weekly_score_history (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  week_key text not null,
  week_label text not null,
  exam_title text not null,
  score numeric(5,1) not null,
  class_average numeric(5,1) not null,
  recorded_at date not null default current_date
);
create index if not exists idx_score_history_student on public.weekly_score_history(student_id, recorded_at);

-- ============================================================================
-- Row Level Security (RLS) — 모든 테이블 강사별(teacher_id) 엄격 격리
-- ============================================================================

alter table public.teacher_settings enable row level security;
alter table public.classes enable row level security;
alter table public.students enable row level security;
alter table public.student_private_memos enable row level security;
alter table public.exams enable row level security;
alter table public.exam_questions enable row level security;
alter table public.exam_submissions enable row level security;
alter table public.submission_pages enable row level security;
alter table public.question_analyses enable row level security;
alter table public.parent_messages enable row level security;
alter table public.weekly_score_history enable row level security;

create policy "teacher_settings_isolation" on public.teacher_settings
  for all using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());

create policy "classes_isolation" on public.classes
  for all using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());

create policy "students_isolation" on public.students
  for all using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());

create policy "student_private_memos_isolation" on public.student_private_memos
  for all using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());

create policy "exams_isolation" on public.exams
  for all using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());

create policy "exam_questions_isolation" on public.exam_questions
  for all using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());

create policy "exam_submissions_isolation" on public.exam_submissions
  for all using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());

create policy "submission_pages_isolation" on public.submission_pages
  for all using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());

create policy "question_analyses_isolation" on public.question_analyses
  for all using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());

create policy "parent_messages_isolation" on public.parent_messages
  for all using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());

create policy "weekly_score_history_isolation" on public.weekly_score_history
  for all using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());

-- ============================================================================
-- Private Storage Bucket: exam-sheets (60초 Signed URL 전용, public = false)
-- ============================================================================

insert into storage.buckets (id, name, public)
values ('exam-sheets', 'exam-sheets', false)
on conflict (id) do update set public = false;

create policy "exam_sheets_teacher_select" on storage.objects
  for select using (
    bucket_id = 'exam-sheets'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "exam_sheets_teacher_insert" on storage.objects
  for insert with check (
    bucket_id = 'exam-sheets'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "exam_sheets_teacher_delete" on storage.objects
  for delete using (
    bucket_id = 'exam-sheets'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- 1년 보관 기한 만료 시험지 메타데이터 정리 함수 (Supabase Cron/Edge Function 호출용)
create or replace function public.purge_expired_submission_pages()
returns int
language plpgsql
security definer
as $$
declare
  deleted_count int;
begin
  delete from public.submission_pages
  where retention_expires_at < now();
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$$;

-- ============================================================================
-- Beta Invite Code Gate & Teacher Profiles (초대코드 070707 검증)
-- ============================================================================

create table if not exists public.beta_invite_codes (
  code text primary key,
  is_active boolean not null default true,
  note text not null default '',
  created_at timestamptz not null default now()
);

insert into public.beta_invite_codes (code, is_active, note)
values ('070707', true, 'MVP v0.1 기본 베타 초대 코드')
on conflict (code) do nothing;

create table if not exists public.teacher_profiles (
  teacher_id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  invite_verified boolean not null default false,
  invite_code_used text,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  verified_at timestamptz
);

alter table public.beta_invite_codes enable row level security;
alter table public.teacher_profiles enable row level security;

create policy "teacher_profiles_self_select" on public.teacher_profiles
  for select using (teacher_id = auth.uid());

create policy "teacher_profiles_self_update" on public.teacher_profiles
  for update using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());

