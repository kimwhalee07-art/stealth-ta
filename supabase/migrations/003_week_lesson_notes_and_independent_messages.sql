-- ============================================================================
-- 003: 시험 유무와 무관한 독립 문자 + 주차별 수업 전달사항
--  - week_lesson_notes: 시험이 없는 주차에도 오늘 진도/숙제/그외를 주차별로 저장
--    (시험이 있는 주차는 같은 값이 exams.lesson_* 컬럼에도 함께 반영됨)
--  - parent_messages: 시험/제출과 연결되지 않는 문자(주차+반+학생 기준) 허용
-- ============================================================================

-- 1) 주차별 수업 전달사항
create table if not exists public.week_lesson_notes (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  week_key text not null,
  week_label text not null default '',
  lesson_progress text not null default '',
  lesson_homework text not null default '',
  lesson_notes text not null default '',
  updated_at timestamptz not null default now(),
  unique (class_id, week_key)
);
create index if not exists idx_week_lesson_notes_teacher
  on public.week_lesson_notes(teacher_id, class_id, week_key);

alter table public.week_lesson_notes enable row level security;
drop policy if exists "week_lesson_notes_isolation" on public.week_lesson_notes;
create policy "week_lesson_notes_isolation" on public.week_lesson_notes
  for all using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());

-- 2) parent_messages: 시험·제출 없이 주차+반+학생 기준 문자 저장 허용
alter table public.parent_messages alter column submission_id drop not null;
alter table public.parent_messages alter column exam_id drop not null;
alter table public.parent_messages add column if not exists class_id uuid references public.classes(id) on delete cascade;
alter table public.parent_messages add column if not exists week_key text not null default '';

update public.parent_messages pm
   set class_id = e.class_id,
       week_key = e.week_key
  from public.exams e
 where pm.exam_id = e.id
   and (pm.class_id is null or pm.week_key = '');

create unique index if not exists idx_parent_messages_week_student
  on public.parent_messages(teacher_id, class_id, week_key, student_id)
  where submission_id is null;

create index if not exists idx_parent_messages_teacher_week
  on public.parent_messages(teacher_id, class_id, week_key);
