-- ============================================================================
-- 002: 과목 프리셋 확장(2022 개정 교육과정 기준 + 직접 입력) 및
--      시험별 수업 전달사항(오늘 진도 / 오늘 숙제 / 전달사항) 컬럼 추가
-- ============================================================================

-- 1) 과목 체크 제약 제거 (국어, 수학, 영어, 한국사, 사회, 과학, 논술 + 직접 입력)
do $$
declare r record;
begin
  for r in select conname from pg_constraint
           where conrelid = 'public.teacher_settings'::regclass and contype = 'c'
  loop
    execute format('alter table public.teacher_settings drop constraint %I', r.conname);
  end loop;
  for r in select conname from pg_constraint
           where conrelid = 'public.classes'::regclass and contype = 'c'
  loop
    execute format('alter table public.classes drop constraint %I', r.conname);
  end loop;
end $$;

-- 2) 시험별 수업 전달사항 (학부모 문자 프롬프트에 반영)
alter table public.exams add column if not exists lesson_progress text not null default '';
alter table public.exams add column if not exists lesson_homework text not null default '';
alter table public.exams add column if not exists lesson_notes text not null default '';

-- 3) 데모 시험 예시 전달사항 (비어 있을 때만)
update public.exams
   set lesson_progress = '삼각함수 덧셈정리 ~ 합성함수 미분법',
       lesson_homework = '미적분 워크북 p.64~71 (오답 재풀이 포함)',
       lesson_notes = '다음 주 화요일 단원평가 예정'
 where id = '22222222-2222-4000-8000-000000000001'
   and coalesce(lesson_progress, '') = ''
   and coalesce(lesson_homework, '') = ''
   and coalesce(lesson_notes, '') = '';
