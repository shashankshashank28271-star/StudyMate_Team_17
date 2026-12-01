create table if not exists public.daily_question_assignments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  question_date date not null,
  time_zone text not null check (char_length(time_zone) between 1 and 80),
  subject text not null check (subject in (
    'Mathematics',
    'Physics',
    'Chemistry',
    'Biology',
    'English',
    'Computer Science',
    'General Knowledge'
  )),
  grade text not null default '' check (char_length(grade) <= 40),
  difficulty text not null check (difficulty in ('Easy', 'Medium', 'Hard')),
  topic text not null check (char_length(topic) between 1 and 120),
  question_type text not null check (question_type in ('multiple_choice', 'short_answer', 'numerical', 'true_false')),
  prompt text not null check (char_length(prompt) between 1 and 1200),
  options jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  correct_answer text not null check (char_length(correct_answer) between 1 and 600),
  acceptable_answers text[] not null default '{}',
  numeric_tolerance numeric not null default 0 check (numeric_tolerance >= 0),
  grading_criteria text not null check (char_length(grading_criteria) between 1 and 1000),
  hint text not null check (char_length(hint) between 1 and 500),
  explanation text not null check (char_length(explanation) between 1 and 2000),
  points integer not null check (points in (10, 15, 20)),
  hint_used boolean not null default false,
  created_at timestamptz not null default now(),
  unique (id, user_id),
  unique (user_id, question_date, subject)
);

create table if not exists public.daily_question_attempts (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  submitted_answer text not null check (char_length(submitted_answer) between 1 and 2000),
  is_correct boolean not null,
  points_earned integer not null check (points_earned >= 0),
  feedback text not null check (char_length(feedback) between 1 and 1000),
  hint_used boolean not null default false,
  submitted_at timestamptz not null default now(),
  foreign key (question_id, user_id)
    references public.daily_question_assignments (id, user_id) on delete cascade,
  unique (question_id, user_id)
);

create index if not exists daily_question_assignments_owner_date_idx
  on public.daily_question_assignments (user_id, question_date desc);
create index if not exists daily_question_attempts_owner_submitted_idx
  on public.daily_question_attempts (user_id, submitted_at desc);

alter table public.daily_question_assignments enable row level security;
alter table public.daily_question_attempts enable row level security;

revoke all on public.daily_question_assignments from anon, authenticated;
revoke all on public.daily_question_attempts from anon, authenticated;
grant select, insert, update, delete on public.daily_question_assignments to service_role;
grant select, insert, update, delete on public.daily_question_attempts to service_role;
