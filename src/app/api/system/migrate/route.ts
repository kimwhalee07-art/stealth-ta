import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { Client } from 'pg';

const KEY_HASH = 'cb9c5ce3ba40b44668b487c4da928b8e9864597cbda0c31ea96cf2eb140868e2';

/**
 * 일회성 스키마 적용 엔드포인트 (적용 후 코드에서 제거)
 * - 과목 체크 제약 제거(2022 개정 과목 확장 + 직접 입력 대응)
 * - exams 테이블에 수업 전달사항 3개 컬럼 추가
 */
export async function POST(req: Request) {
  const provided = req.headers.get('x-migrate-key') || '';
  const hash = crypto.createHash('sha256').update(provided).digest('hex');
  if (hash !== KEY_HASH) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as { action?: string };
  const candidates = [
    process.env.POSTGRES_URL_NON_POOLING,
    process.env.POSTGRES_URL,
    process.env.POSTGRES_PRISMA_URL,
  ].filter((v): v is string => Boolean(v));

  if (candidates.length === 0) {
    return NextResponse.json({ error: 'no database url' }, { status: 500 });
  }

  const errors: string[] = [];
  for (const conn of candidates) {
    let cleaned = conn;
    try {
      const u = new URL(conn);
      u.searchParams.delete('sslmode');
      cleaned = u.toString();
    } catch {
      // keep original
    }
    const client = new Client({ connectionString: cleaned, ssl: { rejectUnauthorized: false } });
    try {
      await client.connect();

      if (body.action === 'cleanup') {
        const del = await client.query(
          `delete from auth.users where email like 'qa.subj.%' or email like 'qa.v2.%' returning email`
        );
        await client.end();
        return NextResponse.json({ ok: true, action: 'cleanup', deleted: del.rowCount });
      }

      // 1) 과목 체크 제약 제거 (teacher_settings, classes)
      await client.query(`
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
      `);

      // 2) exams 수업 전달사항 컬럼 추가
      await client.query(`
        alter table public.exams add column if not exists lesson_progress text not null default '';
        alter table public.exams add column if not exists lesson_homework text not null default '';
        alter table public.exams add column if not exists lesson_notes text not null default '';
      `);

      // 3) 데모 시험 전달사항 예시 채우기 (비어 있을 때만)
      await client.query(`
        update public.exams
           set lesson_progress = '삼각함수 덧셈정리 ~ 합성함수 미분법',
               lesson_homework = '미적분 워크북 p.64~71 (오답 재풀이 포함)',
               lesson_notes = '다음 주 화요일 단원평가 예정'
         where id = '22222222-2222-4000-8000-000000000001'
           and coalesce(lesson_progress, '') = ''
           and coalesce(lesson_homework, '') = ''
           and coalesce(lesson_notes, '') = '';
      `);

      // 확인 정보
      const cols = await client.query(
        `select table_name, column_name from information_schema.columns
          where table_schema='public' and table_name='exams' and column_name like 'lesson_%' order by column_name`
      );
      const checks = await client.query(
        `select conrelid::regclass::text as tbl, conname from pg_constraint
          where conrelid in ('public.teacher_settings'::regclass, 'public.classes'::regclass) and contype='c'`
      );
      await client.end();
      return NextResponse.json({
        ok: true,
        columns: cols.rows,
        remainingChecks: checks.rows,
      });
    } catch (err) {
      errors.push(err instanceof Error ? err.message : String(err));
      try {
        await client.end();
      } catch {
        // ignore
      }
    }
  }

  return NextResponse.json({ error: 'migration failed', errors }, { status: 500 });
}
