-- Demo teacher auth user for supabase/seed.sql (fixed UUID 00000000-0000-4000-8000-000000000001)
-- Run this once in the Supabase SQL Editor BEFORE running supabase/seed.sql.
-- Password (bcrypt): DemoTeacher!2026Secure  (demo account only — not for real teachers)

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, email_change, email_change_token_new, recovery_token
)
values (
  '00000000-0000-0000-0000-000000000000',
  '00000000-0000-4000-8000-000000000001',
  'authenticated',
  'authenticated',
  'demo-teacher@stealth-ta.local',
  crypt('DemoTeacher!2026Secure', gen_salt('bf')),
  now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  '{"role":"demo_teacher"}'::jsonb,
  now(), now(),
  '', '', '', ''
)
on conflict (id) do nothing;

insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
values (
  '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000001',
  '{"sub":"00000000-0000-4000-8000-000000000001","email":"demo-teacher@stealth-ta.local","email_verified":true,"phone_verified":false}'::jsonb,
  'email',
  now(), now(), now()
)
on conflict do nothing;
