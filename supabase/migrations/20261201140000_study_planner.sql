create table if not exists public.study_planner_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  plan_type text not null check (plan_type in ('daily', 'weekly', 'exam', 'revision', 'custom')),
  start_date date not null,
  end_date date not null,
  exam_date date,
  generation_source text not null default 'manual' check (generation_source in ('manual', 'ai')),
  approval_status text not null default 'approved' check (approval_status = 'approved'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date >= start_date)
);

create table if not exists public.study_planner_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  plan_id uuid references public.study_planner_plans (id) on delete set null,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  subject text not null default '' check (char_length(subject) <= 80),
  topic text not null default '' check (char_length(topic) <= 160),
  description text not null default '' check (char_length(description) <= 2000),
  category text not null default 'other' check (category in ('learn', 'revision', 'homework', 'practice', 'mock_test', 'assignment', 'exam_prep', 'other')),
  scheduled_date date not null,
  start_time time not null,
  duration_minutes integer not null check (duration_minutes between 1 and 720),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  status text not null default 'pending' check (status in ('pending', 'completed')),
  deadline date,
  reminder_minutes integer check (reminder_minutes in (0, 5, 15, 30, 60)),
  notification_type text not null default 'in_app' check (notification_type in ('in_app', 'browser')),
  notes text not null default '' check (char_length(notes) <= 2000),
  generation_source text not null default 'manual' check (generation_source in ('manual', 'ai')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.study_planner_preferences (
  user_id uuid primary key references auth.users (id) on delete cascade,
  available_days text[] not null default array['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']::text[],
  daily_available_hours numeric(4, 2) not null default 2 check (daily_available_hours between 0.25 and 16),
  preferred_start_time time not null default '16:00',
  preferred_end_time time not null default '20:00',
  school_hours text not null default '' check (char_length(school_hours) <= 300),
  commitments text not null default '' check (char_length(commitments) <= 1000),
  weak_subjects text[] not null default '{}'::text[],
  strong_subjects text[] not null default '{}'::text[],
  session_duration_minutes integer not null default 45 check (session_duration_minutes between 10 and 180),
  break_duration_minutes integer not null default 10 check (break_duration_minutes between 0 and 60),
  daily_goal_minutes integer not null default 120 check (daily_goal_minutes between 15 and 960),
  weekly_goal_hours numeric(4, 1) not null default 10 check (weekly_goal_hours between 1 and 80),
  default_priority text not null default 'medium' check (default_priority in ('low', 'medium', 'high', 'urgent')),
  default_reminder_minutes integer check (default_reminder_minutes in (0, 5, 15, 30, 60)),
  browser_notifications_enabled boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.study_planner_reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  task_id uuid not null unique references public.study_planner_tasks (id) on delete cascade,
  reminder_at timestamptz not null,
  minutes_before integer not null check (minutes_before in (0, 5, 15, 30, 60)),
  notification_type text not null check (notification_type in ('in_app', 'browser')),
  status text not null default 'pending' check (status in ('pending', 'delivered', 'completed', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists study_planner_tasks_owner_schedule_idx
  on public.study_planner_tasks (user_id, scheduled_date, start_time);
create index if not exists study_planner_tasks_owner_deadline_idx
  on public.study_planner_tasks (user_id, deadline)
  where deadline is not null;
create index if not exists study_planner_plans_owner_dates_idx
  on public.study_planner_plans (user_id, start_date, end_date);
create index if not exists study_planner_reminders_due_idx
  on public.study_planner_reminders (user_id, reminder_at)
  where status = 'pending';

alter table public.study_planner_plans enable row level security;
alter table public.study_planner_tasks enable row level security;
alter table public.study_planner_preferences enable row level security;
alter table public.study_planner_reminders enable row level security;

grant select, insert, update, delete on public.study_planner_plans to authenticated;
grant select, insert, update, delete on public.study_planner_tasks to authenticated;
grant select, insert, update, delete on public.study_planner_preferences to authenticated;
grant select, insert, update, delete on public.study_planner_reminders to authenticated;

create policy "Users manage their own study plans"
  on public.study_planner_plans for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users manage their own study planner tasks"
  on public.study_planner_tasks for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and (plan_id is null or exists (
      select 1 from public.study_planner_plans plan
      where plan.id = plan_id and plan.user_id = (select auth.uid())
    ))
  );

create policy "Users manage their own study planner preferences"
  on public.study_planner_preferences for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users manage their own study planner reminders"
  on public.study_planner_reminders for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.study_planner_tasks task
      where task.id = task_id and task.user_id = (select auth.uid())
    )
  );

do $$
begin
  if to_regclass('public.focus_room_sessions') is not null then
    execute 'alter table public.focus_room_sessions add column if not exists planner_task_id uuid references public.study_planner_tasks (id) on delete set null';
    execute 'create index if not exists focus_room_sessions_planner_task_idx on public.focus_room_sessions (user_id, planner_task_id, started_at desc)';
  end if;
end
$$;
