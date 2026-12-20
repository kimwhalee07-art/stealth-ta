-- ============================================================================
-- Stealth TA MVP v0.1 — Demo Seed SQL (Idempotent)
-- 실행 전 Supabase Auth에 데모 강사 계정(UUID: 00000000-0000-4000-8000-000000000001)을
-- 생성하거나 scripts/seed.ts를 실행하면 자동으로 auth.users 생성 후 시드됩니다.
-- ============================================================================

do $$
declare
  v_teacher uuid := '00000000-0000-4000-8000-000000000001';
  v_class uuid := '11111111-1111-4000-8000-000000000001';
  v_exam uuid := '22222222-2222-4000-8000-000000000001';
  v_st1 uuid := '33333333-3333-4000-8000-000000000001';
  v_st2 uuid := '33333333-3333-4000-8000-000000000002';
  v_st3 uuid := '33333333-3333-4000-8000-000000000003';
  v_st4 uuid := '33333333-3333-4000-8000-000000000004';
  v_st5 uuid := '33333333-3333-4000-8000-000000000005';
  v_sub1 uuid := '44444444-4444-4000-8000-000000000001';
  v_sub2 uuid := '44444444-4444-4000-8000-000000000002';
  v_sub3 uuid := '44444444-4444-4000-8000-000000000003';
  v_sub4 uuid := '44444444-4444-4000-8000-000000000004';
  v_sub5 uuid := '44444444-4444-4000-8000-000000000005';
begin
  if not exists (select 1 from auth.users where id = v_teacher) then
    raise notice 'Demo auth user % does not exist yet. Run scripts/seed.ts or create user in Supabase Auth.', v_teacher;
    return;
  end if;

  insert into public.teacher_settings (teacher_id, subject_preset, tone_samples, sms_options, default_next_homework)
  values (
    v_teacher,
    'math',
    jsonb_build_array(
      '어머니 안녕하세요. 오늘 미적분 주간 테스트 결과 안내드립니다. 풀이 과정은 차분히 잘 정리했는데, 마지막 부호 계산에서 아쉽게 한 문제 놓쳤습니다. 다음 시간까지 오답 노트 2회독만 부탁드립니다.',
      '안녕하세요 어머니, 이번 주 테스트 수고 많았습니다. 삼각함수 덧셈정리 개념이 조금 흔들려서 수업 후 개별 보충 진행했습니다. 집에서도 공식 유도 한 번씩 점검할 수 있게 챙겨주세요.'
    ),
    '{"includeScore":true,"includeWrongItems":true,"includeNextHomework":true,"includeEncouragement":true,"includeClassAverage":false}'::jsonb,
    '미적분 워크북 p.64~71 (오답 문항 재풀이 포함)'
  )
  on conflict (teacher_id) do nothing;

  insert into public.classes (id, teacher_id, name, subject, schedule_note)
  values (v_class, v_teacher, '고2 미적분반', 'math', '화·목 19:00~21:30')
  on conflict (id) do nothing;

  insert into public.students (id, teacher_id, class_id, name, parent_phone, public_memo) values
    (v_st1, v_teacher, v_class, '김서연', '010-0000-0101', '서술형 풀이 정리가 꼼꼼함. 시간 배분만 조금 더 연습 필요'),
    (v_st2, v_teacher, v_class, '이도윤', '010-0000-0102', '개념 이해 속도가 빠르나 암산 실수가 잦은 편'),
    (v_st3, v_teacher, v_class, '박지후', '010-0000-0103', '삼각함수·합성함수 단원 집중 보강 진행 중'),
    (v_st4, v_teacher, v_class, '최하은', '010-0000-0104', '숙제 성실도 최상. 고난도 킬러 문항 도전 단계'),
    (v_st5, v_teacher, v_class, '정우진', '010-0000-0105', '최근 결석 이후 진도 보충 완료, 자신감 회복 중')
  on conflict (id) do nothing;

  -- 메모2(강사 비공개): 물리 분리 테이블에만 저장
  insert into public.student_private_memos (student_id, teacher_id, private_memo) values
    (v_st1, v_teacher, '어머니가 점수 민감하신 편. 등급 언급보다는 구체적 보완 포인트 위주로 안내할 것.'),
    (v_st2, v_teacher, '수업 중 졸음 잦음(전날 늦게 자는 듯). 학부모 통화 시 부드럽게 수면 패턴 확인 요청 예정.'),
    (v_st3, v_teacher, '내신 3등급 → 2등급 목표. 겨울방학 특강 전환 상담 대상.'),
    (v_st4, v_teacher, '모의고사 대비 심화반 승급 후보. 1월 초 학부모 개별 면담 잡기.'),
    (v_st5, v_teacher, '타 학원 시간표 겹침 이슈 있음. 목요일 보강 일정 유연하게 배려 필요.')
  on conflict (student_id) do nothing;

  insert into public.exams (id, teacher_id, class_id, title, exam_date, week_key, week_label, next_homework, pdf_discarded_at)
  values (
    v_exam, v_teacher, v_class,
    '미적분 12월 4주차 주간 테스트 (8문항)',
    '2026-12-20', '2026-12-W4', '2026년 12월 4주차',
    '미적분 워크북 p.64~71 (오답 문항 재풀이 포함)',
    now()
  )
  on conflict (id) do nothing;

  insert into public.exam_questions (teacher_id, exam_id, question_number, unit_name, difficulty, correct_answer, points, solution_trap_summary) values
    (v_teacher, v_exam, 1, '수열의 극한', '하', '3', 10, '최고차항 계수 비교. 분모 근호 밖으로 꺼낼 때 n>0 부호 확인.'),
    (v_teacher, v_exam, 2, '등비급수의 수렴', '하', '5/2', 10, '초항과 공비 분리 추출. |r|<1 수렴 조건 누락 주의.'),
    (v_teacher, v_exam, 3, '지수·로그함수의 극한', '중', '2ln3', 12.5, 'x->0 치환 후 기본 극한꼴 (a^x-1)/x = ln a 변형. 계수 2 누락 함정.'),
    (v_teacher, v_exam, 4, '삼각함수의 덧셈정리', '중', '7/25', 12.5, '사분면 부호 판정 후 cos(α-β) 전개. 제2사분면 cos 음수 부호 함정.'),
    (v_teacher, v_exam, 5, '몫의 미분법', '중', '-4/9', 12.5, '분자 미분 시 (f''g - fg'') 순서 혼동 및 분모 제곱 누락 주의.'),
    (v_teacher, v_exam, 6, '합성함수의 미분법', '상', '12', 12.5, '속미분 g''(x) 곱셈 누락이 최다 오답 포인트. x=1 대입 전 도함수 정리.'),
    (v_teacher, v_exam, 7, '매개변수 미분법', '상', '-3/2', 15, 'dy/dx = (dy/dt)/(dx/dt)에서 분자·분모 뒤바뀜 주의. t=π/3 대입.'),
    (v_teacher, v_exam, 8, '이계도함수와 변곡점', '최상', 'e^2', 15, 'f''''(x)=0 해가 변곡점이 되려면 좌우 부호 변화 필수 확인. 정의역 x>0 체크.')
  on conflict (exam_id, question_number) do nothing;

  insert into public.exam_submissions (id, teacher_id, exam_id, student_id, score, total_score, front_name_verified, name_crop_masked, handwriting_warning, handwriting_warning_reason, warning_resolved) values
    (v_sub1, v_teacher, v_exam, v_st1, 87.5, 100, true, true, false, '', false),
    (v_sub2, v_teacher, v_exam, v_st2, 75.0, 100, true, true, false, '', false),
    (v_sub3, v_teacher, v_exam, v_st3, 60.0, 100, true, false, true, '뒷장(2p) 필체 기울기 및 7~8번 번호 표기 방식이 앞장과 상이함', false),
    (v_sub4, v_teacher, v_exam, v_st4, 100.0, 100, true, true, false, '', false),
    (v_sub5, v_teacher, v_exam, v_st5, 57.5, 100, false, false, true, '앞장 상단 이름 영역 흐림 — 본인 답안지 최종 확인 필요', false)
  on conflict (id) do nothing;

  insert into public.question_analyses (teacher_id, submission_id, question_number, student_answer, is_correct, error_type, cause_summary, status) values
    (v_teacher, v_sub1, 6, '6', false, '계산 실수', '합성함수 겉미분은 정확했으나 속미분 상수 2를 곱하는 단계에서 누락함.', 'ANALYZED'),
    (v_teacher, v_sub2, 4, '-7/25', false, '계산 실수', '제2사분면 cos 부호를 양수로 잘못 대입해 최종 부호가 반대로 나옴.', 'ANALYZED'),
    (v_teacher, v_sub2, 6, '6', false, '계산 실수', '속미분 계수 2 누락으로 정답의 절반 값 도출.', 'ANALYZED'),
    (v_teacher, v_sub3, 4, '1/5', false, '개념 부족', 'cos(α-β) 공식의 가운데 부호를 (-)로 적용함.', 'ANALYZED'),
    (v_teacher, v_sub3, 6, '미기재', false, '백지', '합성함수 미분 전개 시작 못 하고 풀이 공란.', 'ANALYZED'),
    (v_teacher, v_sub3, 8, '판독 불가', false, '판독 보류', '지우개 자국과 겹쳐 8번 식의 지수 부분이 판독 불가 — 강사 직접 확인 필요.', 'HOLD_ILLEGIBLE'),
    (v_teacher, v_sub5, 4, '-1/25', false, '개념 부족', '삼각함수 덧셈정리 공식 적용 시 sin/cos 항 교차 오류.', 'ANALYZED'),
    (v_teacher, v_sub5, 7, '-2/3', false, '개념 부족', '매개변수 미분에서 dx/dt와 dy/dt의 분자·분모가 뒤바뀜.', 'ANALYZED'),
    (v_teacher, v_sub5, 8, '미기재', false, '백지', '시간 부족으로 8번 이계도함수 문항 미풀이.', 'ANALYZED')
  on conflict (submission_id, question_number) do nothing;

  insert into public.parent_messages (teacher_id, submission_id, student_id, exam_id, draft_text, sent_confirmed, sent_confirmed_at) values
    (v_teacher, v_sub1, v_st1, v_exam,
      E'어머니 안녕하세요. 김서연 학생 12월 4주차 미적분 테스트 결과 안내드립니다.\n\n이번 시험 87.5점(8문항 중 7문항 정답)으로 전반적인 풀이 정리가 매우 안정적이었습니다. 6번 합성함수 미분에서 겉미분은 정확히 풀었으나 마지막 속미분 계수 2를 아쉽게 놓쳤습니다.\n\n다음 수업까지 미적분 워크북 p.64~71(오답 재풀이 포함) 점검 부탁드립니다. 차분하게 잘 따라오고 있어 다음 주에도 좋은 흐름 기대됩니다.',
      true, now() - interval '2 hours'),
    (v_teacher, v_sub2, v_st2, v_exam,
      E'어머니 안녕하세요. 이도윤 학생 12월 4주차 미적분 테스트 결과 전달드립니다.\n\n이번 시험 75점입니다. 개념 이해는 탄탄한데 4번 삼각함수 부호 판정과 6번 속미분 곱셈에서 암산 실수가 겹쳐 아쉽게 감점되었습니다. 풀이 과정을 한 줄씩 적는 습관만 잡으면 바로 90점대 진입 가능합니다.\n\n다음 수업 과제는 미적분 워크북 p.64~71입니다. 집에서도 검산 습관 한 번씩 격려 부탁드립니다.',
      false, null),
    (v_teacher, v_sub3, v_st3, v_exam,
      E'어머니 안녕하세요. 박지후 학생 12월 4주차 미적분 테스트 결과 안내드립니다.\n\n이번 시험 60점입니다. 4번 삼각함수 덧셈정리 부호 혼동과 6번 합성함수 미분 전개에서 어려움이 있었고, 8번은 답안 표기 확인 후 개별 피드백 예정입니다. 수업 후 4·6번 유형은 다시 짚고 넘어갔습니다.\n\n다음 수업까지 미적분 워크북 p.64~71 중 기본 유형 위주로 복습할 수 있게 챙겨주세요. 끝까지 포기하지 않고 집중하는 태도가 좋아지고 있습니다.',
      false, null),
    (v_teacher, v_sub4, v_st4, v_exam,
      E'어머니 안녕하세요. 최하은 학생 12월 4주차 미적분 테스트 결과 안내드립니다.\n\n이번 시험 100점(8문항 전원 정답)으로 최고난도 8번 변곡점 판정까지 깔끔하게 해결했습니다. 평소 숙제를 성실히 해온 효과가 그대로 나타나고 있습니다.\n\n다음 수업 과제는 미적분 워크북 p.64~71입니다. 지금의 좋은 리듬 잘 유지할 수 있도록 많은 칭찬 부탁드립니다.',
      true, now() - interval '1 hour'),
    (v_teacher, v_sub5, v_st5, v_exam,
      E'어머니 안녕하세요. 정우진 학생 12월 4주차 미적분 테스트 결과 안내드립니다.\n\n이번 시험 57.5점입니다. 보충 직후 첫 시험이라 4번 덧셈정리와 7번 매개변수 미분 공식 적용에서 약간의 혼동이 있었고, 8번은 시간이 부족해 비워두었습니다. 기본 문항(1~3, 5번)은 정확히 맞춰내며 감을 회복하고 있습니다.\n\n다음 수업까지 미적분 워크북 p.64~71 오답 문항 중심으로 복습 부탁드립니다. 자신감이 붙고 있으니 따뜻하게 응원해 주세요.',
      false, null)
  on conflict (submission_id) do nothing;
end $$;
