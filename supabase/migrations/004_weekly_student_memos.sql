-- ============================================================================
-- 004: 주차별 학생 메모
--  - weekly_memos: 주차별 메모1 (학부모 문자 반영용, 공개)
--  - weekly_private_memos: 주차별 메모2 (강사 비공개 — 물리 분리 테이블, 문자 프롬프트·일반 응답 제외)
--  - 기존 단일 메모(students.public_memo / student_private_memos.private_memo)는
--    각 학생 반의 최근 시험 주차로 1회 백필 (기존 컬럼·테이블은 호환용으로 유지)
-- ============================================================================

create table if not exists public.weekly_memos (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  week_key text not null,
  week_label text not null default '',
  memo1 text not null default '',
  updated_at timestamptz not null default now(),
  unique (student_id, week_key)
);
create index if not exists idx_weekly_memos_teacher
  on public.weekly_memos(teacher_id, student_id, week_key);
alter table public.weekly_memos enable row level security;
drop policy if exists "weekly_memos_isolation" on public.weekly_memos;
create policy "weekly_memos_isolation" on public.weekly_memos
  for all using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());

create table if not exists public.weekly_private_memos (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  week_key text not null,
  week_label text not null default '',
  memo2 text not null default '',
  updated_at timestamptz not null default now(),
  unique (student_id, week_key)
);
create index if not exists idx_weekly_private_memos_teacher
  on public.weekly_private_memos(teacher_id, student_id, week_key);
alter table public.weekly_private_memos enable row level security;
drop policy if exists "weekly_private_memos_isolation" on public.weekly_private_memos;
create policy "weekly_private_memos_isolation" on public.weekly_private_memos
  for all using (teacher_id = auth.uid()) with check (teacher_id = auth.uid());

-- 기존 단일 메모 백필 (각 학생 반의 최근 시험 주차)
insert into public.weekly_memos (teacher_id, student_id, week_key, week_label, memo1, updated_at)
select s.teacher_id, s.id, coalesce(w.week_key, ''), coalesce(w.week_label, ''), s.public_memo, coalesce(s.updated_at, now())
from public.students s
left join lateral (
  select e.week_key, e.week_label from public.exams e
  where e.class_id = s.class_id order by e.exam_date desc limit 1
) w on true
where coalesce(s.public_memo, '') <> ''
on conflict (student_id, week_key) do nothing;

insert into public.weekly_private_memos (teacher_id, student_id, week_key, week_label, memo2, updated_at)
select m.teacher_id, m.student_id, coalesce(w.week_key, ''), coalesce(w.week_label, ''), m.private_memo, coalesce(m.updated_at, now())
from public.student_private_memos m
join public.students s on s.id = m.student_id
left join lateral (
  select e.week_key, e.week_label from public.exams e
  where e.class_id = s.class_id order by e.exam_date desc limit 1
) w on true
where coalesce(m.private_memo, '') <> ''
on conflict (student_id, week_key) do nothing;
