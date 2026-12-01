create table if not exists public.focus_room_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  subject text not null default '' check (char_length(subject) <= 80),
  topic text not null default '' check (char_length(topic) <= 120),
  target_duration_minutes integer not null default 25 check (target_duration_minutes between 1 and 1440),
  target_sessions integer not null default 1 check (target_sessions between 1 and 50),
  completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.focus_room_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  task_id uuid references public.focus_room_tasks (id) on delete set null,
  session_type text not null check (session_type in ('focus', 'short_break', 'long_break')),
  started_at timestamptz not null,
  ended_at timestamptz not null,
  planned_duration_seconds integer not null check (planned_duration_seconds between 1 and 86400),
  actual_duration_seconds integer not null check (actual_duration_seconds between 0 and planned_duration_seconds),
  completion_status text not null check (completion_status in ('completed', 'skipped', 'reset', 'interrupted')),
  subject text not null default '' check (char_length(subject) <= 80),
  topic text not null default '' check (char_length(topic) <= 120),
  created_at timestamptz not null default now()
);

create table if not exists public.focus_room_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  focus_minutes integer not null default 25 check (focus_minutes between 1 and 180),
  short_break_minutes integer not null default 5 check (short_break_minutes between 1 and 60),
  long_break_minutes integer not null default 15 check (long_break_minutes between 1 and 120),
  sessions_before_long_break integer not null default 4 check (sessions_before_long_break between 1 and 12),
  auto_start_breaks boolean not null default false,
  auto_start_focus boolean not null default false,
  timer_sound text not null default 'gentle-bell' check (timer_sound in ('gentle-bell', 'soft-chime', 'digital', 'classic-alarm', 'none')),
  sound_enabled boolean not null default true,
  countdown_sound boolean not null default false,
  completion_sound boolean not null default true,
  notifications_enabled boolean not null default false,
  favorite_ambient text not null default 'rain' check (favorite_ambient in ('rain', 'forest', 'ocean', 'white-noise', 'brown-noise', 'fireplace', 'wind', 'library', 'soft-instrumental', '')),
  ambient_volume integer not null default 30 check (ambient_volume between 0 and 100),
  daily_goal_minutes integer not null default 120 check (daily_goal_minutes between 1 and 1440),
  weekly_goal_hours integer not null default 12 check (weekly_goal_hours between 1 and 168),
  target_sessions integer not null default 4 check (target_sessions between 1 and 50),
  updated_at timestamptz not null default now()
);

create index if not exists focus_room_tasks_owner_updated_idx
  on public.focus_room_tasks (user_id, updated_at desc);
create index if not exists focus_room_sessions_owner_started_idx
  on public.focus_room_sessions (user_id, started_at desc);

alter table public.focus_room_tasks enable row level security;
alter table public.focus_room_sessions enable row level security;
alter table public.focus_room_preferences enable row level security;

grant select, insert, update, delete on public.focus_room_tasks to authenticated;
grant select, insert, update on public.focus_room_sessions to authenticated;
grant select, insert, update on public.focus_room_preferences to authenticated;

create policy "Users manage their own Focus Room tasks"
  on public.focus_room_tasks for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users manage their own Focus Room sessions"
  on public.focus_room_sessions for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users manage their own Focus Room preferences"
  on public.focus_room_preferences for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
