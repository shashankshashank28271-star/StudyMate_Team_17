create table if not exists public.studymate_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  category text not null check (category in ('question', 'bug', 'feature', 'account', 'other')),
  subject text not null check (char_length(btrim(subject)) between 3 and 120),
  message text not null check (char_length(btrim(message)) between 10 and 5000),
  app_version text not null default '' check (char_length(app_version) <= 40),
  created_at timestamptz not null default now()
);

create index if not exists studymate_feedback_owner_created_idx
  on public.studymate_feedback (user_id, created_at desc);

alter table public.studymate_feedback enable row level security;
revoke all on public.studymate_feedback from anon, authenticated;
grant insert on public.studymate_feedback to authenticated;

create policy "Users can submit their own StudyMate feedback"
  on public.studymate_feedback for insert to authenticated
  with check (user_id = (select auth.uid()));
