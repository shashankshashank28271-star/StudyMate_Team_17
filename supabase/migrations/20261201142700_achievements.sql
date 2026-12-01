create table if not exists public.achievement_reward_rules (
  activity text primary key,
  xp_amount integer not null check (xp_amount > 0),
  active boolean not null default true
);

insert into public.achievement_reward_rules (activity, xp_amount) values
  ('focus_session', 20),
  ('planner_task', 10),
  ('daily_challenge', 10),
  ('weekly_challenge', 30)
on conflict (activity) do update set xp_amount = excluded.xp_amount;

create table if not exists public.achievement_levels (
  level integer primary key check (level between 1 and 10),
  title text not null,
  required_xp integer not null unique check (required_xp >= 0)
);

insert into public.achievement_levels (level, title, required_xp) values
  (1, 'Beginner', 0),
  (2, 'Curious Learner', 100),
  (3, 'Active Learner', 250),
  (4, 'Knowledge Explorer', 450),
  (5, 'Rising Learner', 700),
  (6, 'Focus Champion', 1000),
  (7, 'Knowledge Master', 1400),
  (8, 'Academic Star', 1900),
  (9, 'Study Legend', 2500),
  (10, 'Learning Champion', 3200)
on conflict (level) do update
set title = excluded.title, required_xp = excluded.required_xp;

create table if not exists public.achievement_definitions (
  id text primary key,
  name text not null,
  description text not null,
  category text not null check (category in ('streaks', 'focus', 'practice', 'flashcards', 'mistakes', 'exam', 'consistency')),
  icon text not null,
  requirement_metric text not null,
  requirement_value integer not null check (requirement_value > 0),
  requirement_label text not null,
  reward_xp integer not null check (reward_xp > 0),
  tracking_available boolean not null default false,
  active boolean not null default true
);

insert into public.achievement_definitions
  (id, name, description, category, icon, requirement_metric, requirement_value, requirement_label, reward_xp, tracking_available)
values
  ('first-step', 'First Step', 'Complete your first focused study session.', 'streaks', 'Footprints', 'focus_sessions', 1, 'Complete 1 focus session', 10, true),
  ('three-day-streak', 'Three-Day Streak', 'Study on three consecutive days.', 'streaks', 'Flame', 'longest_streak', 3, 'Study 3 days in a row', 20, true),
  ('week-warrior', 'Week Warrior', 'Keep your learning going for a full week.', 'streaks', 'CalendarCheck', 'longest_streak', 7, 'Study 7 days in a row', 40, true),
  ('two-week-champion', 'Two-Week Champion', 'Build a fourteen-day study streak.', 'streaks', 'Medal', 'longest_streak', 14, 'Study 14 days in a row', 75, true),
  ('monthly-master', 'Monthly Master', 'Show up to study for thirty consecutive days.', 'streaks', 'Crown', 'longest_streak', 30, 'Study 30 days in a row', 150, true),
  ('focus-starter', 'Focus Starter', 'Complete your first verified focus session.', 'focus', 'Timer', 'focus_sessions', 1, 'Complete 1 focus session', 10, true),
  ('deep-focus', 'Deep Focus', 'Complete a focused session of at least 45 minutes.', 'focus', 'Brain', 'focus_45m', 1, 'Complete a 45-minute focus session', 20, true),
  ('focus-champion', 'Focus Champion', 'Complete ten focused study sessions.', 'focus', 'Trophy', 'focus_sessions', 10, 'Complete 10 focus sessions', 40, true),
  ('concentration-pro', 'Concentration Pro', 'Complete fifty focused study sessions.', 'focus', 'Target', 'focus_sessions', 50, 'Complete 50 focus sessions', 100, true),
  ('time-master', 'Time Master', 'Accumulate twenty-five hours of verified focus time.', 'focus', 'Hourglass', 'focus_hours', 25, 'Focus for 25 hours', 100, true),
  ('first-attempt', 'First Attempt', 'Submit your first practice question.', 'practice', 'CircleHelp', 'practice_questions', 1, 'Submit 1 practice question', 10, false),
  ('question-explorer', 'Question Explorer', 'Attempt one hundred practice questions.', 'practice', 'Search', 'practice_questions', 100, 'Attempt 100 questions', 40, false),
  ('accuracy-star', 'Accuracy Star', 'Reach 80% accuracy across at least twenty graded attempts.', 'practice', 'Star', 'practice_accuracy', 80, 'Reach 80% accuracy on 20 attempts', 50, false),
  ('practice-champion', 'Practice Champion', 'Complete twenty-five practice sessions.', 'practice', 'Award', 'practice_sessions', 25, 'Complete 25 practice sessions', 75, false),
  ('perfect-practice', 'Perfect Practice', 'Earn a perfect score in a qualifying practice session.', 'practice', 'Sparkles', 'perfect_practice', 1, 'Get 100% in a practice session', 40, false),
  ('memory-starter', 'Memory Starter', 'Study your first flashcard.', 'flashcards', 'Layers', 'flashcards_studied', 1, 'Study 1 flashcard', 10, false),
  ('memory-builder', 'Memory Builder', 'Study fifty flashcards.', 'flashcards', 'BookOpen', 'flashcards_studied', 50, 'Study 50 flashcards', 30, false),
  ('recall-champion', 'Recall Champion', 'Recall one hundred cards correctly.', 'flashcards', 'BrainCircuit', 'flashcards_known', 100, 'Know 100 flashcards', 50, false),
  ('deck-master', 'Deck Master', 'Complete five flashcard decks.', 'flashcards', 'Library', 'flashcard_decks', 5, 'Complete 5 flashcard decks', 60, false),
  ('learning-from-mistakes', 'Learning from Mistakes', 'Correct your first saved mistake.', 'mistakes', 'RotateCcw', 'mistakes_corrected', 1, 'Correct 1 saved mistake', 15, false),
  ('comeback-star', 'Comeback Star', 'Correct ten saved mistakes.', 'mistakes', 'RefreshCw', 'mistakes_corrected', 10, 'Correct 10 saved mistakes', 40, false),
  ('mastery-seeker', 'Mastery Seeker', 'Master twenty-five previously incorrect questions.', 'mistakes', 'BadgeCheck', 'mistakes_mastered', 25, 'Master 25 questions', 75, false),
  ('exam-ready', 'Exam Ready', 'Complete your first exam-preparation milestone.', 'exam', 'GraduationCap', 'exam_milestones', 1, 'Complete 1 exam milestone', 20, false),
  ('revision-hero', 'Revision Hero', 'Complete ten revision tasks.', 'exam', 'BookCheck', 'revision_tasks', 10, 'Complete 10 revision tasks', 40, false),
  ('mock-test-starter', 'Mock Test Starter', 'Complete your first mock test.', 'exam', 'ClipboardCheck', 'mock_tests', 1, 'Complete 1 mock test', 25, false),
  ('score-improver', 'Score Improver', 'Improve your score on a comparable mock test.', 'exam', 'TrendingUp', 'mock_score_improvement', 1, 'Improve a comparable mock-test score', 40, false),
  ('planner-pro', 'Planner Pro', 'Complete ten tasks from your Study Planner.', 'consistency', 'ListChecks', 'planner_tasks', 10, 'Complete 10 planned tasks', 40, true),
  ('goal-getter', 'Goal Getter', 'Reach your daily study goal five times.', 'consistency', 'Target', 'daily_goals', 5, 'Reach your daily goal 5 times', 40, false),
  ('weekly-winner', 'Weekly Winner', 'Reach your weekly study goal.', 'consistency', 'CalendarDays', 'weekly_goals', 1, 'Reach your weekly study goal', 50, false),
  ('consistency-champion', 'Consistency Champion', 'Record study activity on twenty different days.', 'consistency', 'CalendarCheck', 'active_days', 20, 'Study on 20 different days', 60, true)
on conflict (id) do update set
  name = excluded.name,
  description = excluded.description,
  category = excluded.category,
  icon = excluded.icon,
  requirement_metric = excluded.requirement_metric,
  requirement_value = excluded.requirement_value,
  requirement_label = excluded.requirement_label,
  reward_xp = excluded.reward_xp,
  tracking_available = excluded.tracking_available,
  active = excluded.active;

create table if not exists public.achievement_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  total_xp integer not null default 0 check (total_xp >= 0),
  current_level integer not null default 1 references public.achievement_levels (level),
  time_zone text not null default 'UTC',
  last_seen_level integer not null default 1 references public.achievement_levels (level),
  updated_at timestamptz not null default now()
);

create table if not exists public.achievement_xp_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  amount integer not null check (amount > 0),
  activity text not null,
  source_key text not null,
  reason text not null,
  created_at timestamptz not null default now(),
  unique (user_id, source_key)
);

create table if not exists public.student_achievements (
  user_id uuid not null references auth.users (id) on delete cascade,
  achievement_id text not null references public.achievement_definitions (id) on delete cascade,
  progress integer not null default 0 check (progress >= 0),
  unlocked_at timestamptz,
  seen_at timestamptz,
  primary key (user_id, achievement_id)
);

create table if not exists public.achievement_activity_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  event_type text not null check (event_type in ('activity', 'badge', 'challenge')),
  activity text not null,
  source_key text not null,
  title text not null,
  xp_earned integer not null default 0 check (xp_earned >= 0),
  occurred_at timestamptz not null default now(),
  unique (user_id, source_key)
);

create table if not exists public.achievement_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  period_type text not null check (period_type in ('daily', 'weekly')),
  period_start date not null,
  activity text not null check (activity in ('focus_25', 'planner_task')),
  title text not null,
  description text not null,
  target integer not null check (target > 0),
  progress integer not null default 0 check (progress >= 0),
  reward_xp integer not null check (reward_xp > 0),
  activity_path text not null,
  completed_at timestamptz,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, period_type, period_start, activity)
);

create table if not exists public.achievement_focus_sessions (
  id text primary key check (char_length(id) between 1 and 120),
  user_id uuid not null references auth.users (id) on delete cascade,
  planned_seconds integer not null check (planned_seconds between 900 and 10800),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  status text not null default 'running' check (status in ('running', 'completed', 'abandoned')),
  check ((status = 'completed') = (ended_at is not null))
);

create index if not exists achievement_xp_owner_created_idx
  on public.achievement_xp_transactions (user_id, created_at desc);
create index if not exists achievement_events_owner_occurred_idx
  on public.achievement_activity_events (user_id, occurred_at desc);
create index if not exists achievement_challenges_owner_period_idx
  on public.achievement_challenges (user_id, period_type, period_start desc);
create index if not exists achievement_focus_owner_started_idx
  on public.achievement_focus_sessions (user_id, started_at desc)
  where status = 'completed';

alter table public.achievement_profiles enable row level security;
alter table public.achievement_xp_transactions enable row level security;
alter table public.student_achievements enable row level security;
alter table public.achievement_activity_events enable row level security;
alter table public.achievement_challenges enable row level security;
alter table public.achievement_focus_sessions enable row level security;
alter table public.achievement_definitions enable row level security;
alter table public.achievement_reward_rules enable row level security;
alter table public.achievement_levels enable row level security;

revoke all on public.achievement_profiles from anon, authenticated;
revoke all on public.achievement_xp_transactions from anon, authenticated;
revoke all on public.student_achievements from anon, authenticated;
revoke all on public.achievement_activity_events from anon, authenticated;
revoke all on public.achievement_challenges from anon, authenticated;
revoke all on public.achievement_focus_sessions from anon, authenticated;
revoke all on public.achievement_definitions from anon, authenticated;
revoke all on public.achievement_reward_rules from anon, authenticated;
revoke all on public.achievement_levels from anon, authenticated;

grant select on public.achievement_profiles to authenticated;
grant select on public.achievement_xp_transactions to authenticated;
grant select on public.student_achievements to authenticated;
grant select on public.achievement_activity_events to authenticated;
grant select on public.achievement_challenges to authenticated;
grant select on public.achievement_focus_sessions to authenticated;
grant select on public.achievement_definitions to authenticated;
grant select on public.achievement_reward_rules to authenticated;
grant select on public.achievement_levels to authenticated;

create policy "Users read their own achievement profile"
  on public.achievement_profiles for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Users read their own XP transactions"
  on public.achievement_xp_transactions for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Users read their own achievements"
  on public.student_achievements for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Users read their own achievement events"
  on public.achievement_activity_events for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Users read their own achievement challenges"
  on public.achievement_challenges for select to authenticated
  using (user_id = (select auth.uid()));
create policy "Users read their own achievement definitions"
  on public.achievement_definitions for select to authenticated
  using (active);
create policy "Users read achievement reward rules"
  on public.achievement_reward_rules for select to authenticated
  using (active);
create policy "Users read achievement levels"
  on public.achievement_levels for select to authenticated
  using (true);
create policy "Users read their own verified focus activity"
  on public.achievement_focus_sessions for select to authenticated
  using (user_id = (select auth.uid()));

create or replace function public.grant_achievement_xp(
  p_user_id uuid,
  p_activity text,
  p_source_key text,
  p_amount integer,
  p_reason text,
  p_event_type text default 'activity'
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_amount <= 0 or p_source_key is null or p_source_key = '' then
    raise exception 'An XP award requires a positive amount and unique source.';
  end if;

  insert into public.achievement_xp_transactions (user_id, amount, activity, source_key, reason)
  values (p_user_id, p_amount, p_activity, p_source_key, p_reason)
  on conflict (user_id, source_key) do nothing;

  if found then
    insert into public.achievement_activity_events
      (user_id, event_type, activity, source_key, title, xp_earned)
    values
      (p_user_id, p_event_type, p_activity, p_source_key, p_reason, p_amount)
    on conflict (user_id, source_key) do nothing;
  end if;
end
$$;

revoke all on function public.grant_achievement_xp(uuid, text, text, integer, text, text) from public, anon, authenticated;

create or replace function public.refresh_achievement_progress(p_user_id uuid, p_time_zone text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_timezone text;
  v_today date;
  v_week_start date;
  v_focus_count integer;
  v_focus_45 integer;
  v_focus_hours integer;
  v_planner_count integer;
  v_active_days integer;
  v_current_streak integer;
  v_longest_streak integer;
  v_metric integer;
  v_definition record;
  v_challenge record;
  v_challenge_progress integer;
  v_daily_reward integer;
  v_weekly_reward integer;
begin
  select name into v_timezone
  from pg_timezone_names
  where name = p_time_zone;
  if v_timezone is null then
    v_timezone := 'UTC';
  end if;

  insert into public.achievement_profiles (user_id, time_zone)
  values (p_user_id, v_timezone)
  on conflict (user_id) do update
  set time_zone = excluded.time_zone, updated_at = now();

  v_today := (now() at time zone v_timezone)::date;
  v_week_start := v_today - ((extract(isodow from v_today)::integer) - 1);
  select xp_amount into v_daily_reward
  from public.achievement_reward_rules
  where activity = 'daily_challenge' and active;
  select xp_amount into v_weekly_reward
  from public.achievement_reward_rules
  where activity = 'weekly_challenge' and active;

  select
    count(*)::integer,
    count(*) filter (where planned_seconds >= 2700)::integer,
    floor(coalesce(sum(planned_seconds), 0)::numeric / 3600)::integer
  into v_focus_count, v_focus_45, v_focus_hours
  from public.achievement_focus_sessions
  where user_id = p_user_id and status = 'completed';

  select count(*)::integer into v_planner_count
  from public.achievement_activity_events
  where user_id = p_user_id and event_type = 'activity' and activity = 'planner_task';

  with activity_days as (
    select distinct (occurred_at at time zone v_timezone)::date as activity_date
    from public.achievement_activity_events
    where user_id = p_user_id and event_type = 'activity'
  ),
  numbered_days as (
    select activity_date,
      activity_date - row_number() over (order by activity_date)::integer as streak_group
    from activity_days
  ),
  streak_groups as (
    select streak_group, count(*)::integer as streak_length, max(activity_date) as last_day
    from numbered_days
    group by streak_group
  )
  select
    (select count(*)::integer from activity_days),
    coalesce((select max(streak_length) from streak_groups), 0),
    coalesce((
      select streak_length from streak_groups
      where last_day >= v_today - 1
      order by last_day desc limit 1
    ), 0)
  into v_active_days, v_longest_streak, v_current_streak;

  for v_definition in
    select id, requirement_metric, requirement_value, reward_xp
    from public.achievement_definitions
    where active and tracking_available
  loop
    v_metric := case v_definition.requirement_metric
      when 'focus_sessions' then v_focus_count
      when 'focus_45m' then v_focus_45
      when 'focus_hours' then v_focus_hours
      when 'longest_streak' then v_longest_streak
      when 'current_streak' then v_current_streak
      when 'planner_tasks' then v_planner_count
      when 'active_days' then v_active_days
      else 0
    end;

    insert into public.student_achievements as existing
      (user_id, achievement_id, progress, unlocked_at)
    values (
      p_user_id,
      v_definition.id,
      least(v_metric, v_definition.requirement_value),
      case when v_metric >= v_definition.requirement_value then now() else null end
    )
    on conflict (user_id, achievement_id) do update
    set progress = excluded.progress,
        unlocked_at = coalesce(existing.unlocked_at, excluded.unlocked_at);
  end loop;

  insert into public.achievement_challenges
    (user_id, period_type, period_start, activity, title, description, target, reward_xp, activity_path)
  values
    (p_user_id, 'daily', v_today, 'focus_25', 'Focused start', 'Complete one verified 25-minute focus session.', 1, v_daily_reward, '/focus-room'),
    (p_user_id, 'daily', v_today, 'planner_task', 'Plan into progress', 'Complete one task in your Study Planner.', 1, v_daily_reward, '/study-planner'),
    (p_user_id, 'weekly', v_week_start, 'focus_25', 'A week of focus', 'Complete five verified focus sessions this week.', 5, v_weekly_reward, '/focus-room'),
    (p_user_id, 'weekly', v_week_start, 'planner_task', 'A week of follow-through', 'Complete five planned tasks this week.', 5, v_weekly_reward, '/study-planner')
  on conflict (user_id, period_type, period_start, activity) do nothing;

  for v_challenge in
    select * from public.achievement_challenges
    where user_id = p_user_id
      and ((period_type = 'daily' and period_start = v_today)
        or (period_type = 'weekly' and period_start = v_week_start))
  loop
    if v_challenge.activity = 'focus_25' then
      select count(*)::integer into v_challenge_progress
      from public.achievement_focus_sessions
      where user_id = p_user_id
        and status = 'completed'
        and planned_seconds >= 1500
        and (started_at at time zone v_timezone)::date >= v_challenge.period_start
        and (started_at at time zone v_timezone)::date <
          v_challenge.period_start + case when v_challenge.period_type = 'daily' then 1 else 7 end;
    else
      select count(*)::integer into v_challenge_progress
      from public.achievement_activity_events
      where user_id = p_user_id
        and event_type = 'activity'
        and activity = 'planner_task'
        and (occurred_at at time zone v_timezone)::date >= v_challenge.period_start
        and (occurred_at at time zone v_timezone)::date <
          v_challenge.period_start + case when v_challenge.period_type = 'daily' then 1 else 7 end;
    end if;

    update public.achievement_challenges
    set progress = v_challenge_progress,
        completed_at = case
          when v_challenge_progress >= target then coalesce(completed_at, now())
          else completed_at
        end
    where id = v_challenge.id;

    if v_challenge_progress >= v_challenge.target then
      update public.achievement_challenges
      set claimed_at = coalesce(claimed_at, now())
      where id = v_challenge.id;
      perform public.grant_achievement_xp(
        p_user_id,
        case when v_challenge.period_type = 'daily' then 'daily_challenge' else 'weekly_challenge' end,
        'challenge:' || v_challenge.id::text,
        v_challenge.reward_xp,
        v_challenge.title || ' challenge completed',
        'challenge'
      );
    end if;
  end loop;
end
$$;

revoke all on function public.refresh_achievement_progress(uuid, text) from public, anon, authenticated;

create or replace function public.achievement_xp_transaction_changed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_level integer;
begin
  insert into public.achievement_profiles as existing_profile (user_id, total_xp, current_level)
  values (new.user_id, new.amount, 1)
  on conflict (user_id) do update
  set total_xp = existing_profile.total_xp + excluded.total_xp,
      updated_at = now();

  select level into v_level
  from public.achievement_levels
  join public.achievement_profiles current_profile on current_profile.user_id = new.user_id
  where required_xp <= current_profile.total_xp
  order by required_xp desc
  limit 1;

  update public.achievement_profiles
  set current_level = coalesce(v_level, 1), updated_at = now()
  where user_id = new.user_id;

  return new;
end
$$;

create trigger achievement_xp_transaction_profile
  after insert on public.achievement_xp_transactions
  for each row execute function public.achievement_xp_transaction_changed();

create or replace function public.achievement_badge_unlocked()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reward integer;
  v_name text;
begin
  if new.unlocked_at is null or (tg_op = 'UPDATE' and old.unlocked_at is not null) then
    return new;
  end if;

  select reward_xp, name into v_reward, v_name
  from public.achievement_definitions
  where id = new.achievement_id and active;

  if v_reward is not null then
    perform public.grant_achievement_xp(
      new.user_id,
      'badge',
      'badge:' || new.achievement_id,
      v_reward,
      v_name || ' badge unlocked',
      'badge'
    );
  end if;
  return new;
end
$$;

create trigger student_achievement_unlocked
  after insert or update of unlocked_at on public.student_achievements
  for each row execute function public.achievement_badge_unlocked();

create or replace function public.achievement_focus_completed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reward integer;
begin
  if new.status = 'completed' and old.status = 'running' then
    select xp_amount into v_reward
    from public.achievement_reward_rules
    where activity = 'focus_session' and active;

    if v_reward is not null then
      perform public.grant_achievement_xp(
        new.user_id,
        'focus_session',
        'focus:' || new.id,
        v_reward,
        'Verified focus session completed'
      );
    end if;
    perform public.refresh_achievement_progress(
      new.user_id,
      coalesce((select time_zone from public.achievement_profiles where user_id = new.user_id), 'UTC')
    );
  end if;
  return new;
end
$$;

create trigger achievement_focus_session_completed
  after update of status on public.achievement_focus_sessions
  for each row execute function public.achievement_focus_completed();

alter table public.study_planner_tasks
  add column if not exists completed_at timestamptz;

create or replace function public.achievement_planner_task_completed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reward integer;
begin
  if new.status = 'completed' and old.status is distinct from new.status then
    select xp_amount into v_reward
    from public.achievement_reward_rules
    where activity = 'planner_task' and active;

    if v_reward is not null then
      perform public.grant_achievement_xp(
        new.user_id,
        'planner_task',
        'planner:' || new.id,
        v_reward,
        'Study Planner task completed'
      );
    end if;
    perform public.refresh_achievement_progress(
      new.user_id,
      coalesce((select time_zone from public.achievement_profiles where user_id = new.user_id), 'UTC')
    );
  end if;
  return new;
end
$$;

create trigger achievement_planner_task_completed
  after update of status on public.study_planner_tasks
  for each row execute function public.achievement_planner_task_completed();

revoke insert, update on public.study_planner_tasks from authenticated;
grant insert (
  id, user_id, plan_id, title, subject, topic, description, category,
  scheduled_date, start_time, duration_minutes, priority, deadline,
  reminder_minutes, notification_type, notes, generation_source, created_at, updated_at
) on public.study_planner_tasks to authenticated;
grant update (
  plan_id, title, subject, topic, description, category, scheduled_date,
  start_time, duration_minutes, priority, deadline, reminder_minutes,
  notification_type, notes, generation_source, updated_at
) on public.study_planner_tasks to authenticated;

create or replace function public.set_study_planner_task_completion(p_task_id uuid, p_completed boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in before completing a study task.';
  end if;

  update public.study_planner_tasks
  set status = case when p_completed then 'completed' else 'pending' end,
      completed_at = case when p_completed then coalesce(completed_at, now()) else null end,
      updated_at = now()
  where id = p_task_id and user_id = auth.uid();

  if not found then
    raise exception 'Study task was not found for this account.';
  end if;
end
$$;

create or replace function public.start_achievement_focus_session(p_session_id text, p_planned_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing public.achievement_focus_sessions%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sign in before starting a focus session.';
  end if;
  if p_planned_seconds < 900 then
    return false;
  end if;
  if p_planned_seconds > 10800 or p_session_id is null or char_length(p_session_id) not between 1 and 120 then
    raise exception 'Focus session details are invalid.';
  end if;

  insert into public.achievement_focus_sessions (id, user_id, planned_seconds)
  values (p_session_id, auth.uid(), p_planned_seconds)
  on conflict (id) do nothing;

  select * into v_existing
  from public.achievement_focus_sessions
  where id = p_session_id and user_id = auth.uid();
  return found
    and v_existing.planned_seconds = p_planned_seconds
    and v_existing.status = 'running';
end
$$;

create or replace function public.close_achievement_focus_session(p_session_id text, p_completed boolean)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_session public.achievement_focus_sessions%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sign in before updating a focus session.';
  end if;

  select * into v_session
  from public.achievement_focus_sessions
  where id = p_session_id and user_id = auth.uid()
  for update;
  if not found then
    return false;
  end if;
  if v_session.status = 'completed' then
    return p_completed;
  end if;
  if v_session.status != 'running' then
    return false;
  end if;

  if p_completed then
    if now() < v_session.started_at + v_session.planned_seconds * interval '1 second' then
      return false;
    end if;
    update public.achievement_focus_sessions
    set status = 'completed', ended_at = now()
    where id = p_session_id and user_id = auth.uid();
    return true;
  end if;

  update public.achievement_focus_sessions
  set status = 'abandoned'
  where id = p_session_id and user_id = auth.uid();
  return true;
end
$$;

create or replace function public.refresh_my_achievement_progress(p_time_zone text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to load achievements.';
  end if;
  perform public.refresh_achievement_progress(auth.uid(), p_time_zone);
end
$$;

create or replace function public.acknowledge_achievement_notice(p_achievement_id text default null, p_level integer default null)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to update achievement notices.';
  end if;
  if p_achievement_id is not null then
    update public.student_achievements
    set seen_at = coalesce(seen_at, now())
    where user_id = auth.uid() and achievement_id = p_achievement_id and unlocked_at is not null;
    if not found then
      raise exception 'Unlocked achievement was not found.';
    end if;
  elsif p_level is not null then
    update public.achievement_profiles
    set last_seen_level = greatest(last_seen_level, least(p_level, current_level)),
        updated_at = now()
    where user_id = auth.uid();
  else
    raise exception 'Specify an achievement or level notice.';
  end if;
end
$$;

revoke all on function public.set_study_planner_task_completion(uuid, boolean) from public, anon;
revoke all on function public.start_achievement_focus_session(text, integer) from public, anon;
revoke all on function public.close_achievement_focus_session(text, boolean) from public, anon;
revoke all on function public.refresh_my_achievement_progress(text) from public, anon;
revoke all on function public.acknowledge_achievement_notice(text, integer) from public, anon;

grant execute on function public.set_study_planner_task_completion(uuid, boolean) to authenticated;
grant execute on function public.start_achievement_focus_session(text, integer) to authenticated;
grant execute on function public.close_achievement_focus_session(text, boolean) to authenticated;
grant execute on function public.refresh_my_achievement_progress(text) to authenticated;
grant execute on function public.acknowledge_achievement_notice(text, integer) to authenticated;
