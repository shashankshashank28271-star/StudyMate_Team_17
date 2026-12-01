create table if not exists public.spin_study_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  category text not null check (category in (
    'mathematics',
    'science',
    'quick_revision',
    'explain_concept',
    'solve_problem',
    'memory_challenge',
    'flashcard_round',
    'ai_study_challenge'
  )),
  subject text not null default 'General Learning' check (char_length(subject) between 1 and 80),
  grade text not null default '' check (char_length(grade) <= 40),
  difficulty text not null check (difficulty in ('Easy', 'Medium', 'Hard', 'Mixed')),
  question_count integer not null check (question_count between 1 and 5),
  challenge_title text not null default '' check (char_length(challenge_title) <= 120),
  challenge_prompt text not null default '' check (char_length(challenge_prompt) <= 3000),
  questions_attempted integer not null default 0 check (questions_attempted between 0 and question_count),
  correct_answers integer not null default 0 check (correct_answers between 0 and questions_attempted),
  score integer not null default 0 check (score >= 0),
  daily_bonus_points integer not null default 0 check (daily_bonus_points in (0, 25)),
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  status text not null default 'started' check (status in (
    'started',
    'completed',
    'timed_out',
    'abandoned',
    'unavailable',
    'error'
  )),
  daily_date date,
  created_at timestamptz not null default now(),
  completed_at timestamptz,
  check (status = 'completed' or (score = 0 and daily_bonus_points = 0)),
  check (daily_bonus_points = 0 or daily_date is not null)
);

create index if not exists spin_study_sessions_owner_created_idx
  on public.spin_study_sessions (user_id, created_at desc);

create unique index if not exists spin_study_sessions_one_daily_reward_idx
  on public.spin_study_sessions (user_id, daily_date)
  where daily_date is not null;

alter table public.spin_study_sessions enable row level security;

grant select, insert, update on public.spin_study_sessions to authenticated;

create policy "Users read their own Spin and Study sessions"
  on public.spin_study_sessions for select to authenticated
  using (user_id = (select auth.uid()));

create policy "Users create their own Spin and Study sessions"
  on public.spin_study_sessions for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy "Users update their own Spin and Study sessions"
  on public.spin_study_sessions for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
