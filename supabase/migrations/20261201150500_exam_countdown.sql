create table if not exists public.examinations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  exam_type text not null check (char_length(btrim(exam_type)) between 1 and 80),
  board_or_university text not null default '' check (char_length(board_or_university) <= 120),
  course text not null default '' check (char_length(course) <= 120),
  exam_date date not null,
  start_time time,
  end_time time,
  time_zone text not null default 'UTC' check (char_length(time_zone) between 1 and 80),
  description text not null default '' check (char_length(description) <= 2000),
  target_score numeric(7, 2) check (target_score is null or target_score between 0 and 1000000),
  score_total numeric(8, 2) check (score_total is null or score_total > 0),
  score_obtained numeric(8, 2) check (score_obtained is null or score_obtained >= 0),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  status text not null default 'upcoming' check (status in ('upcoming', 'completed', 'archived')),
  is_primary boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (start_time is null or end_time is null or end_time > start_time),
  check (score_total is null or score_obtained is null or score_obtained <= score_total),
  unique (id, user_id)
);

create unique index if not exists examinations_owner_name_date_uniq
  on public.examinations (user_id, lower(btrim(name)), exam_date);
create unique index if not exists examinations_one_primary_per_user_uniq
  on public.examinations (user_id)
  where is_primary and status = 'upcoming';
create index if not exists examinations_owner_date_idx
  on public.examinations (user_id, exam_date, status);

create table if not exists public.exam_subjects (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  name_key text generated always as (lower(btrim(name))) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (exam_id, user_id, name_key),
  unique (id, user_id),
  unique (id, exam_id, user_id),
  foreign key (exam_id, user_id)
    references public.examinations (id, user_id) on delete cascade
);

create table if not exists public.exam_chapters (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null,
  subject_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  estimated_minutes integer not null default 60 check (estimated_minutes between 1 and 1440),
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high', 'urgent')),
  difficulty text not null default 'medium' check (difficulty in ('easy', 'medium', 'hard')),
  completion_status text not null default 'not_started' check (completion_status in ('not_started', 'in_progress', 'completed')),
  revision_status text not null default 'not_scheduled' check (revision_status in ('not_scheduled', 'needs_revision', 'scheduled', 'completed')),
  notes text not null default '' check (char_length(notes) <= 2000),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, exam_id, user_id),
  foreign key (subject_id, exam_id, user_id)
    references public.exam_subjects (id, exam_id, user_id) on delete cascade
);

create index if not exists exam_chapters_owner_exam_subject_idx
  on public.exam_chapters (user_id, exam_id, subject_id, completion_status);

create table if not exists public.exam_mock_tests (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null,
  subject_id uuid not null,
  planner_task_id uuid,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null default 'Mock test' check (char_length(btrim(title)) between 1 and 120),
  test_date date not null,
  start_time time,
  duration_minutes integer check (duration_minutes is null or duration_minutes between 1 and 720),
  total_marks numeric(8, 2) check (total_marks is null or total_marks > 0),
  target_marks numeric(8, 2) check (target_marks is null or target_marks >= 0),
  obtained_marks numeric(8, 2) check (obtained_marks is null or obtained_marks >= 0),
  status text not null default 'scheduled' check (status in ('scheduled', 'completed')),
  notes text not null default '' check (char_length(notes) <= 2000),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (total_marks is null or obtained_marks is null or obtained_marks <= total_marks),
  check (total_marks is null or target_marks is null or target_marks <= total_marks),
  unique (id, user_id),
  foreign key (subject_id, exam_id, user_id)
    references public.exam_subjects (id, exam_id, user_id) on delete cascade,
  foreign key (exam_id, user_id)
    references public.examinations (id, user_id) on delete cascade
);

create index if not exists exam_mock_tests_owner_date_idx
  on public.exam_mock_tests (user_id, exam_id, test_date);
create unique index if not exists exam_mock_tests_planner_task_uniq
  on public.exam_mock_tests (planner_task_id)
  where planner_task_id is not null;

create table if not exists public.exam_revisions (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null,
  chapter_id uuid,
  planner_task_id uuid,
  user_id uuid not null references auth.users (id) on delete cascade,
  revision_number integer not null check (revision_number between 1 and 10),
  revision_type text not null default 'custom' check (revision_type in ('first', 'second', 'final', 'custom')),
  scheduled_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'completed', 'cancelled')),
  notes text not null default '' check (char_length(notes) <= 1000),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (exam_id, user_id)
    references public.examinations (id, user_id) on delete cascade,
  foreign key (chapter_id, exam_id, user_id)
    references public.exam_chapters (id, exam_id, user_id) on delete cascade
);

create index if not exists exam_revisions_owner_schedule_idx
  on public.exam_revisions (user_id, exam_id, scheduled_at, status);
create unique index if not exists exam_revisions_planner_task_uniq
  on public.exam_revisions (planner_task_id)
  where planner_task_id is not null;

create table if not exists public.exam_reminders (
  id uuid primary key default gen_random_uuid(),
  exam_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  reminder_type text not null check (reminder_type in (
    'exam_approaching',
    'syllabus_deadline',
    'revision',
    'mock_test',
    'preparation_task'
  )),
  reminder_at timestamptz not null,
  message text not null default '' check (char_length(message) <= 240),
  channel text not null default 'in_app' check (channel in ('in_app', 'browser')),
  status text not null default 'pending' check (status in ('pending', 'delivered', 'disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (exam_id, user_id)
    references public.examinations (id, user_id) on delete cascade,
  unique (user_id, exam_id, reminder_type, reminder_at)
);

create index if not exists exam_reminders_owner_due_idx
  on public.exam_reminders (user_id, reminder_at)
  where status = 'pending';

alter table public.examinations enable row level security;
alter table public.exam_subjects enable row level security;
alter table public.exam_chapters enable row level security;
alter table public.exam_mock_tests enable row level security;
alter table public.exam_revisions enable row level security;
alter table public.exam_reminders enable row level security;

grant select, insert, update, delete on public.examinations to authenticated;
grant select, insert, update, delete on public.exam_subjects to authenticated;
grant select, insert, update, delete on public.exam_chapters to authenticated;
grant select, insert, update, delete on public.exam_mock_tests to authenticated;
grant select, insert, update, delete on public.exam_revisions to authenticated;
grant select, insert, update, delete on public.exam_reminders to authenticated;

drop policy if exists "Users manage their own examinations" on public.examinations;
create policy "Users manage their own examinations"
  on public.examinations for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "Users manage their own exam subjects" on public.exam_subjects;
create policy "Users manage their own exam subjects"
  on public.exam_subjects for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "Users manage their own exam chapters" on public.exam_chapters;
create policy "Users manage their own exam chapters"
  on public.exam_chapters for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "Users manage their own exam mock tests" on public.exam_mock_tests;
create policy "Users manage their own exam mock tests"
  on public.exam_mock_tests for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "Users manage their own exam revisions" on public.exam_revisions;
create policy "Users manage their own exam revisions"
  on public.exam_revisions for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "Users manage their own exam reminders" on public.exam_reminders;
create policy "Users manage their own exam reminders"
  on public.exam_reminders for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create or replace function public.create_exam_with_subjects(
  p_name text,
  p_exam_type text,
  p_board_or_university text,
  p_course text,
  p_exam_date date,
  p_start_time time,
  p_end_time time,
  p_time_zone text,
  p_description text,
  p_target_score numeric,
  p_priority text,
  p_is_primary boolean,
  p_subject_names text[]
)
returns public.examinations
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_exam public.examinations%rowtype;
  v_subject text;
  v_is_primary boolean;
begin
  if v_user_id is null then
    raise exception 'Sign in to create an examination.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 1 and 120
    or char_length(btrim(coalesce(p_exam_type, ''))) not between 1 and 80
    or p_exam_date is null then
    raise exception 'Enter an examination name, type, and valid date.' using errcode = '22023';
  end if;
  if coalesce(p_priority, '') not in ('low', 'medium', 'high', 'urgent') then
    raise exception 'Choose a valid preparation priority.' using errcode = '22023';
  end if;
  if p_start_time is not null and p_end_time is not null and p_end_time <= p_start_time then
    raise exception 'Examination end time must be after its start time.' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_subject_names), 0) > 30 then
    raise exception 'Add no more than 30 subjects at a time.' using errcode = '22023';
  end if;

  v_is_primary := coalesce(p_is_primary, false) or not exists (
    select 1 from public.examinations
    where user_id = v_user_id and is_primary and status = 'upcoming'
  );
  if v_is_primary then
    update public.examinations
    set is_primary = false, updated_at = now()
    where user_id = v_user_id and is_primary;
  end if;

  insert into public.examinations (
    user_id, name, exam_type, board_or_university, course, exam_date,
    start_time, end_time, time_zone, description, target_score,
    priority, is_primary
  ) values (
    v_user_id, btrim(p_name), btrim(p_exam_type),
    left(btrim(coalesce(p_board_or_university, '')), 120),
    left(btrim(coalesce(p_course, '')), 120), p_exam_date,
    p_start_time, p_end_time, coalesce(nullif(btrim(p_time_zone), ''), 'UTC'),
    left(btrim(coalesce(p_description, '')), 2000), p_target_score,
    p_priority, v_is_primary
  )
  returning * into v_exam;

  foreach v_subject in array coalesce(p_subject_names, '{}') loop
    if char_length(btrim(coalesce(v_subject, ''))) > 0 then
      insert into public.exam_subjects (exam_id, user_id, name)
      values (v_exam.id, v_user_id, left(btrim(v_subject), 100))
      on conflict (exam_id, user_id, name_key) do nothing;
    end if;
  end loop;

  return v_exam;
end;
$$;

create or replace function public.set_primary_exam(p_exam_id uuid)
returns public.examinations
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_exam public.examinations%rowtype;
begin
  if v_user_id is null then
    raise exception 'Sign in to set your primary examination.' using errcode = '42501';
  end if;
  perform 1 from public.examinations
  where id = p_exam_id and user_id = v_user_id and status = 'upcoming'
  for update;
  if not found then
    raise exception 'This upcoming examination is not available in your account.' using errcode = 'P0002';
  end if;

  update public.examinations
  set is_primary = false, updated_at = now()
  where user_id = v_user_id and is_primary and id <> p_exam_id;
  update public.examinations
  set is_primary = true, updated_at = now()
  where id = p_exam_id and user_id = v_user_id
  returning * into v_exam;
  return v_exam;
end;
$$;

revoke all on function public.create_exam_with_subjects(text, text, text, text, date, time, time, text, text, numeric, text, boolean, text[]) from public, anon;
revoke all on function public.set_primary_exam(uuid) from public, anon;
grant execute on function public.create_exam_with_subjects(text, text, text, text, date, time, time, text, text, numeric, text, boolean, text[]) to authenticated;
grant execute on function public.set_primary_exam(uuid) to authenticated;

do $$
begin
  if to_regclass('public.study_planner_plans') is not null then
    alter table public.study_planner_plans add column if not exists examination_id uuid;
    if not exists (
      select 1 from pg_constraint
      where conname = 'study_planner_plans_examination_owner_fk'
        and conrelid = 'public.study_planner_plans'::regclass
    ) then
      alter table public.study_planner_plans
        add constraint study_planner_plans_examination_owner_fk
        foreign key (examination_id, user_id)
        references public.examinations (id, user_id)
        on delete set null (examination_id);
    end if;
    create index if not exists study_planner_plans_examination_idx
      on public.study_planner_plans (user_id, examination_id);
    grant insert (examination_id), update (examination_id)
      on public.study_planner_plans to authenticated;
  end if;

  if to_regclass('public.study_planner_tasks') is not null then
    alter table public.study_planner_tasks add column if not exists examination_id uuid;
    if not exists (
      select 1 from pg_constraint
      where conname = 'study_planner_tasks_id_user_unique'
        and conrelid = 'public.study_planner_tasks'::regclass
    ) then
      alter table public.study_planner_tasks
        add constraint study_planner_tasks_id_user_unique unique (id, user_id);
    end if;
    if not exists (
      select 1 from pg_constraint
      where conname = 'study_planner_tasks_examination_owner_fk'
        and conrelid = 'public.study_planner_tasks'::regclass
    ) then
      alter table public.study_planner_tasks
        add constraint study_planner_tasks_examination_owner_fk
        foreign key (examination_id, user_id)
        references public.examinations (id, user_id)
        on delete set null (examination_id);
    end if;
    create index if not exists study_planner_tasks_examination_idx
      on public.study_planner_tasks (user_id, examination_id, scheduled_date);
    grant insert (examination_id), update (examination_id)
      on public.study_planner_tasks to authenticated;

    if not exists (
      select 1 from pg_constraint
      where conname = 'exam_revisions_planner_task_owner_fk'
        and conrelid = 'public.exam_revisions'::regclass
    ) then
      alter table public.exam_revisions
        add constraint exam_revisions_planner_task_owner_fk
        foreign key (planner_task_id, user_id)
        references public.study_planner_tasks (id, user_id)
        on delete set null (planner_task_id);
    end if;
    if not exists (
      select 1 from pg_constraint
      where conname = 'exam_mock_tests_planner_task_owner_fk'
        and conrelid = 'public.exam_mock_tests'::regclass
    ) then
      alter table public.exam_mock_tests
        add constraint exam_mock_tests_planner_task_owner_fk
        foreign key (planner_task_id, user_id)
        references public.study_planner_tasks (id, user_id)
        on delete set null (planner_task_id);
    end if;
  end if;
end;
$$;
