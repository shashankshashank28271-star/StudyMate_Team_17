alter table public.achievement_activity_events
  add column if not exists metadata jsonb not null default '{}'::jsonb;

alter table public.achievement_definitions
  add column if not exists requirement_min_count integer not null default 0
    check (requirement_min_count >= 0);

alter table public.achievement_challenges
  drop constraint if exists achievement_challenges_activity_check;
alter table public.achievement_challenges
  add constraint achievement_challenges_activity_check
  check (activity in ('focus_25', 'planner_task', 'daily_question', 'flashcard_reviews'));

insert into public.achievement_reward_rules (activity, xp_amount, active) values
  ('flashcard_deck', 15, true),
  ('question_of_the_day', 10, true),
  ('exam_milestone', 30, true),
  ('mock_test', 25, true),
  ('exam_revision', 10, true)
on conflict (activity) do update
set xp_amount = excluded.xp_amount, active = excluded.active;

update public.achievement_definitions
set tracking_available = true,
    requirement_metric = case id
      when 'first-attempt' then 'practice_questions'
      when 'question-explorer' then 'practice_questions'
      when 'accuracy-star' then 'practice_accuracy'
      when 'memory-starter' then 'flashcards_studied'
      when 'memory-builder' then 'flashcards_studied'
      when 'recall-champion' then 'flashcards_known'
      when 'deck-master' then 'flashcard_decks'
      when 'exam-ready' then 'exam_milestones'
      when 'revision-hero' then 'revision_tasks'
      when 'mock-test-starter' then 'mock_tests'
      when 'score-improver' then 'mock_score_improvement'
      when 'goal-getter' then 'daily_goals'
      when 'weekly-winner' then 'weekly_goals'
      else requirement_metric
    end,
    description = case id
      when 'first-attempt' then 'Submit your first saved Question of the Day answer.'
      when 'question-explorer' then 'Submit one hundred saved Question of the Day answers.'
      when 'accuracy-star' then 'Reach 80% accuracy across at least twenty saved Daily Question attempts.'
      when 'exam-ready' then 'Complete your first saved examination chapter milestone.'
      when 'revision-hero' then 'Complete ten saved examination revision sessions.'
      else description
    end
where id in (
  'first-attempt', 'question-explorer', 'accuracy-star',
  'memory-starter', 'memory-builder', 'recall-champion', 'deck-master',
  'exam-ready', 'revision-hero', 'mock-test-starter', 'score-improver',
  'goal-getter', 'weekly-winner'
);

update public.achievement_definitions
set requirement_min_count = 20
where id = 'accuracy-star';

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
  v_focus_seconds bigint;
  v_focus_hours integer;
  v_planner_count integer;
  v_active_days integer;
  v_current_streak integer;
  v_longest_streak integer;
  v_flashcards_studied integer;
  v_flashcards_known integer;
  v_flashcard_decks integer;
  v_question_count integer;
  v_question_correct integer;
  v_question_accuracy integer;
  v_exam_milestones integer;
  v_revision_tasks integer;
  v_mock_tests integer;
  v_score_improvement integer;
  v_daily_goal_minutes integer;
  v_weekly_goal_hours numeric;
  v_daily_goals integer;
  v_weekly_goals integer;
  v_metric integer;
  v_support_count integer;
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
  v_week_start := v_today - (extract(isodow from v_today)::integer - 1);
  select coalesce((select xp_amount from public.achievement_reward_rules where activity = 'daily_challenge' and active), 10)
    into v_daily_reward;
  select coalesce((select xp_amount from public.achievement_reward_rules where activity = 'weekly_challenge' and active), 30)
    into v_weekly_reward;

  select count(*)::integer,
    count(*) filter (where planned_seconds >= 2700)::integer,
    coalesce(sum(planned_seconds), 0)::bigint,
    floor(coalesce(sum(planned_seconds), 0)::numeric / 3600)::integer
  into v_focus_count, v_focus_45, v_focus_seconds, v_focus_hours
  from public.achievement_focus_sessions
  where user_id = p_user_id and status = 'completed';

  select count(*)::integer into v_planner_count
  from public.achievement_activity_events
  where user_id = p_user_id and event_type = 'activity' and activity = 'planner_task';

  select count(distinct flashcard_id)::integer,
    count(distinct flashcard_id) filter (where response = 'know_it')::integer
  into v_flashcards_studied, v_flashcards_known
  from public.flashcard_reviews
  where user_id = p_user_id;

  select count(*)::integer into v_flashcard_decks
  from public.flashcard_decks deck
  where deck.user_id = p_user_id
    and exists (
      select 1 from public.flashcards card
      where card.deck_id = deck.id and card.user_id = deck.user_id
    )
    and not exists (
      select 1
      from public.flashcards card
      where card.deck_id = deck.id
        and card.user_id = deck.user_id
        and not exists (
          select 1 from public.flashcard_reviews review
          where review.flashcard_id = card.id and review.user_id = deck.user_id
        )
    );

  select count(*)::integer, count(*) filter (where is_correct)::integer
  into v_question_count, v_question_correct
  from public.daily_question_attempts
  where user_id = p_user_id;
  v_question_accuracy := case
    when v_question_count = 0 then 0
    else floor(v_question_correct::numeric * 100 / v_question_count)::integer
  end;

  select count(*)::integer into v_exam_milestones
  from public.exam_chapters
  where user_id = p_user_id and completion_status = 'completed';

  select count(*)::integer into v_revision_tasks
  from public.exam_revisions
  where user_id = p_user_id and status = 'completed';

  select count(*)::integer into v_mock_tests
  from public.exam_mock_tests
  where user_id = p_user_id and status = 'completed' and obtained_marks is not null;

  with comparable_tests as (
    select exam_id, subject_id, id,
      obtained_marks / nullif(total_marks, 0) as score_ratio,
      lag(obtained_marks / nullif(total_marks, 0)) over (
        partition by exam_id, subject_id
        order by coalesce(completed_at, updated_at, created_at), test_date, id
      ) as previous_score_ratio
    from public.exam_mock_tests
    where user_id = p_user_id
      and status = 'completed'
      and obtained_marks is not null
      and total_marks > 0
  )
  select case when exists (
    select 1 from comparable_tests
    where previous_score_ratio is not null and score_ratio > previous_score_ratio
  ) then 1 else 0 end
  into v_score_improvement;

  select coalesce(preferences.daily_goal_minutes, 120),
    coalesce(preferences.weekly_goal_hours, 12)
  into v_daily_goal_minutes, v_weekly_goal_hours
  from (select 1) seed
  left join public.focus_room_preferences preferences on preferences.user_id = p_user_id;

  select count(*)::integer into v_daily_goals
  from (
    select (started_at at time zone v_timezone)::date as activity_date
    from public.achievement_focus_sessions
    where user_id = p_user_id and status = 'completed'
    group by (started_at at time zone v_timezone)::date
    having sum(planned_seconds) >= v_daily_goal_minutes * 60
  ) goals;

  select count(*)::integer into v_weekly_goals
  from (
    select date_trunc('week', started_at at time zone v_timezone)::date as week_start
    from public.achievement_focus_sessions
    where user_id = p_user_id and status = 'completed'
    group by date_trunc('week', started_at at time zone v_timezone)::date
    having sum(planned_seconds) >= v_weekly_goal_hours * 3600
  ) goals;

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
    select id, requirement_metric, requirement_value, requirement_min_count, reward_xp
    from public.achievement_definitions
    where active and tracking_available
  loop
    v_support_count := 0;
    v_metric := case v_definition.requirement_metric
      when 'focus_sessions' then v_focus_count
      when 'focus_45m' then v_focus_45
      when 'focus_hours' then v_focus_hours
      when 'longest_streak' then v_longest_streak
      when 'current_streak' then v_current_streak
      when 'planner_tasks' then v_planner_count
      when 'active_days' then v_active_days
      when 'flashcards_studied' then v_flashcards_studied
      when 'flashcards_known' then v_flashcards_known
      when 'flashcard_decks' then v_flashcard_decks
      when 'practice_questions' then v_question_count
      when 'practice_accuracy' then
        case
          when v_definition.requirement_min_count = 0 then v_question_accuracy
          else floor(v_question_accuracy::numeric * least(v_question_count, v_definition.requirement_min_count)
            / v_definition.requirement_min_count)::integer
        end
      when 'exam_milestones' then v_exam_milestones
      when 'revision_tasks' then v_revision_tasks
      when 'mock_tests' then v_mock_tests
      when 'mock_score_improvement' then v_score_improvement
      when 'daily_goals' then v_daily_goals
      when 'weekly_goals' then v_weekly_goals
      else 0
    end;
    if v_definition.requirement_metric = 'practice_accuracy' then
      v_support_count := v_question_count;
    end if;

    insert into public.student_achievements as existing
      (user_id, achievement_id, progress, unlocked_at)
    values (
      p_user_id,
      v_definition.id,
      least(v_metric, v_definition.requirement_value),
      case
        when v_metric >= v_definition.requirement_value
          and v_support_count >= v_definition.requirement_min_count then now()
        else null
      end
    )
    on conflict (user_id, achievement_id) do update
    set progress = excluded.progress,
        unlocked_at = coalesce(existing.unlocked_at, excluded.unlocked_at);
  end loop;

  insert into public.achievement_challenges
    (user_id, period_type, period_start, activity, title, description, target, reward_xp, activity_path)
  values
    (p_user_id, 'daily', v_today, 'focus_25', 'Focused start', 'Complete one verified 25-minute focus session.', 1, v_daily_reward, '/focus-room'),
    (p_user_id, 'daily', v_today, 'daily_question', 'Question of the day', 'Submit one evaluated Daily Question answer.', 1, v_daily_reward, '/question-of-the-day'),
    (p_user_id, 'daily', v_today, 'flashcard_reviews', 'Memory builder', 'Review fifteen saved flashcards.', 15, v_daily_reward, '/flashcards'),
    (p_user_id, 'weekly', v_week_start, 'focus_25', 'A week of focus', 'Complete five verified focus sessions this week.', 5, v_weekly_reward, '/focus-room'),
    (p_user_id, 'weekly', v_week_start, 'planner_task', 'A week of follow-through', 'Complete five planned tasks this week.', 5, v_weekly_reward, '/study-planner'),
    (p_user_id, 'weekly', v_week_start, 'flashcard_reviews', 'Weekly recall', 'Review forty-five saved flashcards this week.', 45, v_weekly_reward, '/flashcards')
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
    elsif v_challenge.activity = 'planner_task' then
      select count(*)::integer into v_challenge_progress
      from public.achievement_activity_events
      where user_id = p_user_id
        and event_type = 'activity'
        and activity = 'planner_task'
        and (occurred_at at time zone v_timezone)::date >= v_challenge.period_start
        and (occurred_at at time zone v_timezone)::date <
          v_challenge.period_start + case when v_challenge.period_type = 'daily' then 1 else 7 end;
    elsif v_challenge.activity = 'daily_question' then
      select count(*)::integer into v_challenge_progress
      from public.daily_question_attempts
      where user_id = p_user_id
        and (submitted_at at time zone v_timezone)::date >= v_challenge.period_start
        and (submitted_at at time zone v_timezone)::date <
          v_challenge.period_start + case when v_challenge.period_type = 'daily' then 1 else 7 end;
    else
      select count(distinct flashcard_id)::integer into v_challenge_progress
      from public.flashcard_reviews
      where user_id = p_user_id
        and (reviewed_at at time zone v_timezone)::date >= v_challenge.period_start
        and (reviewed_at at time zone v_timezone)::date <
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

create or replace function public.achievement_refresh_from_activity_event()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.event_type = 'activity' then
    perform public.refresh_achievement_progress(
      new.user_id,
      coalesce((select time_zone from public.achievement_profiles where user_id = new.user_id), 'UTC')
    );
  end if;
  return new;
end
$$;

create or replace function public.achievement_flashcard_review_recorded()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_deck_id uuid;
  v_card_count integer;
  v_reviewed_count integer;
  v_reward integer;
begin
  select deck_id into v_deck_id
  from public.flashcards
  where id = new.flashcard_id and user_id = new.user_id;
  if v_deck_id is null then
    return new;
  end if;

  insert into public.achievement_activity_events
    (user_id, event_type, activity, source_key, title, metadata)
  values (
    new.user_id,
    'activity',
    'flashcard_review',
    'flashcard-review:' || new.id::text,
    case when new.response = 'know_it' then 'Flashcard recalled' else 'Flashcard reviewed' end,
    jsonb_build_object(
      'response', new.response,
      'deck_id', v_deck_id,
      'flashcard_id', new.flashcard_id
    )
  )
  on conflict (user_id, source_key) do nothing;

  select count(*)::integer into v_card_count
  from public.flashcards
  where deck_id = v_deck_id and user_id = new.user_id;

  select count(distinct flashcard_id)::integer into v_reviewed_count
  from public.flashcard_reviews reviews
  join public.flashcards cards
    on cards.id = reviews.flashcard_id and cards.user_id = reviews.user_id
  where cards.deck_id = v_deck_id and reviews.user_id = new.user_id;

  if v_card_count > 0 and v_reviewed_count >= v_card_count then
    select xp_amount into v_reward
    from public.achievement_reward_rules
    where activity = 'flashcard_deck' and active;
    if v_reward is not null then
      perform public.grant_achievement_xp(
        new.user_id,
        'flashcard_deck',
        'flashcard-deck:' || v_deck_id::text,
        v_reward,
        'Flashcard deck completed'
      );
    end if;
  end if;
  return new;
end
$$;

create trigger achievement_flashcard_review
  after insert on public.flashcard_reviews
  for each row execute function public.achievement_flashcard_review_recorded();

create or replace function public.achievement_daily_question_answered()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reward integer;
  v_source_key text := 'question-of-day:' || new.id::text;
begin
  select xp_amount into v_reward
  from public.achievement_reward_rules
  where activity = 'question_of_the_day' and active;

  if v_reward is not null then
    perform public.grant_achievement_xp(
      new.user_id,
      'question_of_the_day',
      v_source_key,
      v_reward,
      case when new.is_correct then 'Daily Question answered correctly' else 'Daily Question answered' end
    );
    update public.achievement_activity_events
    set metadata = jsonb_build_object(
      'is_correct', new.is_correct,
      'points_earned', new.points_earned,
      'submitted_at', new.submitted_at
    )
    where user_id = new.user_id and source_key = v_source_key;
  end if;
  return new;
end
$$;

create trigger achievement_daily_question_answer
  after insert on public.daily_question_attempts
  for each row execute function public.achievement_daily_question_answered();

create or replace function public.achievement_exam_chapter_completed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reward integer;
begin
  if new.completion_status = 'completed'
    and (tg_op = 'INSERT' or old.completion_status is distinct from new.completion_status) then
    select xp_amount into v_reward from public.achievement_reward_rules
    where activity = 'exam_milestone' and active;
    if v_reward is not null then
      perform public.grant_achievement_xp(
        new.user_id, 'exam_milestone', 'exam-chapter:' || new.id::text,
        v_reward, 'Examination chapter completed'
      );
    end if;
  end if;
  return new;
end
$$;

create trigger achievement_exam_chapter_completion
  after insert or update of completion_status on public.exam_chapters
  for each row execute function public.achievement_exam_chapter_completed();

create or replace function public.achievement_exam_revision_completed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reward integer;
begin
  if new.status = 'completed'
    and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    select xp_amount into v_reward from public.achievement_reward_rules
    where activity = 'exam_revision' and active;
    if v_reward is not null then
      perform public.grant_achievement_xp(
        new.user_id, 'exam_revision', 'exam-revision:' || new.id::text,
        v_reward, 'Examination revision completed'
      );
    end if;
  end if;
  return new;
end
$$;

create trigger achievement_exam_revision_completion
  after insert or update of status on public.exam_revisions
  for each row execute function public.achievement_exam_revision_completed();

create or replace function public.achievement_mock_test_completed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_reward integer;
begin
  if new.status = 'completed'
    and new.obtained_marks is not null
    and new.total_marks is not null
    and (
      tg_op = 'INSERT'
      or old.status is distinct from new.status
      or old.obtained_marks is distinct from new.obtained_marks
      or old.total_marks is distinct from new.total_marks
    ) then
    select xp_amount into v_reward from public.achievement_reward_rules
    where activity = 'mock_test' and active;
    if v_reward is not null then
      perform public.grant_achievement_xp(
        new.user_id, 'mock_test', 'mock-test:' || new.id::text,
        v_reward, 'Mock test completed'
      );
    end if;
  end if;
  return new;
end
$$;

create trigger achievement_mock_test_completion
  after insert or update of status, obtained_marks, total_marks on public.exam_mock_tests
  for each row execute function public.achievement_mock_test_completed();

create or replace function public.get_my_daily_question_achievement_metrics()
returns table (attempt_count bigint, correct_count bigint, most_in_one_day integer)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with daily_counts as (
    select (attempt.submitted_at at time zone coalesce(profile.time_zone, 'UTC'))::date as activity_date,
      count(*)::integer as daily_total
    from public.daily_question_attempts attempt
    left join public.achievement_profiles profile on profile.user_id = attempt.user_id
    where attempt.user_id = auth.uid()
    group by (attempt.submitted_at at time zone coalesce(profile.time_zone, 'UTC'))::date
  )
  select
    (select count(*) from public.daily_question_attempts where user_id = auth.uid()),
    (select count(*) from public.daily_question_attempts where user_id = auth.uid() and is_correct),
    coalesce((select max(daily_total) from daily_counts), 0)
$$;

insert into public.achievement_activity_events
  (user_id, event_type, activity, source_key, title, occurred_at, metadata)
select
  attempt.user_id,
  'activity',
  'question_of_the_day',
  'question-of-day:' || attempt.id::text,
  case when attempt.is_correct then 'Daily Question answered correctly' else 'Daily Question answered' end,
  attempt.submitted_at,
  jsonb_build_object(
    'is_correct', attempt.is_correct,
    'points_earned', attempt.points_earned,
    'submitted_at', attempt.submitted_at
  )
from public.daily_question_attempts attempt
on conflict (user_id, source_key) do nothing;

insert into public.achievement_activity_events
  (user_id, event_type, activity, source_key, title, occurred_at, metadata)
select
  review.user_id,
  'activity',
  'flashcard_review',
  'flashcard-review:' || review.id::text,
  case when review.response = 'know_it' then 'Flashcard recalled' else 'Flashcard reviewed' end,
  review.reviewed_at,
  jsonb_build_object(
    'response', review.response,
    'deck_id', card.deck_id,
    'flashcard_id', review.flashcard_id
  )
from public.flashcard_reviews review
join public.flashcards card
  on card.id = review.flashcard_id and card.user_id = review.user_id
on conflict (user_id, source_key) do nothing;

create trigger achievement_activity_event_refresh
  after insert on public.achievement_activity_events
  for each row execute function public.achievement_refresh_from_activity_event();

do $$
declare
  v_user_id uuid;
begin
  for v_user_id in
    select user_id from public.daily_question_attempts
    union
    select user_id from public.flashcard_reviews
  loop
    perform public.refresh_achievement_progress(
      v_user_id,
      coalesce((select time_zone from public.achievement_profiles where user_id = v_user_id), 'UTC')
    );
  end loop;
end
$$;

revoke all on function public.achievement_refresh_from_activity_event() from public, anon, authenticated;
revoke all on function public.achievement_flashcard_review_recorded() from public, anon, authenticated;
revoke all on function public.achievement_daily_question_answered() from public, anon, authenticated;
revoke all on function public.achievement_exam_chapter_completed() from public, anon, authenticated;
revoke all on function public.achievement_exam_revision_completed() from public, anon, authenticated;
revoke all on function public.achievement_mock_test_completed() from public, anon, authenticated;
revoke all on function public.get_my_daily_question_achievement_metrics() from public, anon;
grant execute on function public.get_my_daily_question_achievement_metrics() to authenticated;
