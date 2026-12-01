create table if not exists public.mistake_book_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  source_activity text not null check (source_activity in (
    'practice_zone',
    'question_of_the_day',
    'spin_study',
    'ai_studio',
    'manual'
  )),
  source_session_id text,
  source_question_id text,
  source_details jsonb not null default '{}'::jsonb,
  subject text not null default '' check (char_length(subject) <= 120),
  topic text not null default '' check (char_length(topic) <= 200),
  question text not null check (char_length(btrim(question)) between 1 and 4000),
  question_type text not null default 'short_answer',
  question_data jsonb not null default '{}'::jsonb,
  incorrect_answer text not null check (char_length(btrim(incorrect_answer)) between 1 and 4000),
  correct_answer text not null check (char_length(btrim(correct_answer)) between 1 and 4000),
  explanation text not null default '' check (char_length(explanation) <= 5000),
  difficulty text not null default 'Medium' check (difficulty in ('Easy', 'Medium', 'Hard', 'Mixed')),
  mistake_category text not null default '' check (mistake_category in (
    '',
    'concept',
    'calculation',
    'formula',
    'misread',
    'careless',
    'wrong_method',
    'other'
  )),
  notes text not null default '' check (char_length(notes) <= 3000),
  review_status text not null default 'needs_review' check (review_status in (
    'new',
    'needs_review',
    'practising',
    'improving',
    'mastered'
  )),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  correct_attempt_streak integer not null default 0 check (correct_attempt_streak >= 0),
  first_recorded_at timestamptz not null default now(),
  last_attempted_at timestamptz not null default now(),
  mastered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create table if not exists public.mistake_book_attempts (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  mistake_id uuid not null,
  submitted_answer text not null check (char_length(btrim(submitted_answer)) between 1 and 4000),
  is_correct boolean not null,
  attempt_type text not null check (attempt_type in ('original', 'retry', 'similar')),
  feedback text not null default '' check (char_length(feedback) <= 3000),
  question_snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (mistake_id, user_id)
    references public.mistake_book_items (id, user_id) on delete cascade
);

create unique index if not exists mistake_book_items_source_unique_idx
  on public.mistake_book_items (user_id, source_activity, source_session_id, source_question_id)
  where source_session_id is not null and source_question_id is not null;
create index if not exists mistake_book_items_owner_recent_idx
  on public.mistake_book_items (user_id, last_attempted_at desc);
create index if not exists mistake_book_items_owner_subject_status_idx
  on public.mistake_book_items (user_id, subject, review_status);
create index if not exists mistake_book_attempts_owner_history_idx
  on public.mistake_book_attempts (user_id, mistake_id, created_at desc);

alter table public.mistake_book_items enable row level security;
alter table public.mistake_book_attempts enable row level security;

grant select, insert, update, delete on public.mistake_book_items to authenticated;
grant select, insert, update, delete on public.mistake_book_attempts to authenticated;
grant select, insert, update, delete on public.mistake_book_items to service_role;
grant select, insert, update, delete on public.mistake_book_attempts to service_role;

create policy "Users manage their own mistake book items"
  on public.mistake_book_items for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users manage their own mistake book attempts"
  on public.mistake_book_attempts for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.mistake_book_items item
      where item.id = mistake_id and item.user_id = (select auth.uid())
    )
  );

create or replace function public.record_mistake_book_event(
  p_user_id uuid,
  p_mistake jsonb,
  p_attempt jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item public.mistake_book_items%rowtype;
  v_attempt public.mistake_book_attempts%rowtype;
  v_item_id uuid;
  v_source_activity text;
  v_source_session_id text;
  v_source_question_id text;
  v_attempt_id uuid;
  v_attempt_type text;
  v_is_correct boolean;
  v_rows integer;
begin
  if p_user_id is null
    or (auth.uid() is distinct from p_user_id and coalesce(auth.role(), '') <> 'service_role') then
    raise exception 'Not authorized to record this mistake.' using errcode = '42501';
  end if;
  if p_mistake is null or p_attempt is null then
    raise exception 'Mistake and attempt details are required.' using errcode = '22023';
  end if;

  v_item_id := nullif(p_mistake->>'id', '')::uuid;
  v_source_activity := coalesce(p_mistake->>'sourceActivity', 'manual');
  v_source_session_id := nullif(left(p_mistake->>'sourceSessionId', 200), '');
  v_source_question_id := nullif(left(p_mistake->>'sourceQuestionId', 200), '');
  v_attempt_id := coalesce(nullif(p_attempt->>'id', '')::uuid, gen_random_uuid());
  v_attempt_type := coalesce(p_attempt->>'attemptType', 'original');
  v_is_correct := coalesce((p_attempt->>'isCorrect')::boolean, false);

  if v_attempt_type not in ('original', 'retry', 'similar') then
    raise exception 'Invalid mistake attempt type.' using errcode = '22023';
  end if;

  if v_item_id is not null then
    select * into v_item
    from public.mistake_book_items
    where id = v_item_id and user_id = p_user_id
    for update;
  end if;

  if v_item.id is null and v_source_session_id is not null and v_source_question_id is not null then
    select * into v_item
    from public.mistake_book_items
    where user_id = p_user_id
      and source_activity = v_source_activity
      and source_session_id = v_source_session_id
      and source_question_id = v_source_question_id
    for update;
  end if;

  if v_item.id is null then
    insert into public.mistake_book_items (
      id, user_id, source_activity, source_session_id, source_question_id,
      source_details, subject, topic, question, question_type, question_data,
      incorrect_answer, correct_answer, explanation, difficulty,
      mistake_category, notes, review_status, first_recorded_at,
      last_attempted_at, created_at, updated_at
    ) values (
      coalesce(v_item_id, gen_random_uuid()),
      p_user_id,
      v_source_activity,
      v_source_session_id,
      v_source_question_id,
      coalesce(p_mistake->'sourceDetails', '{}'::jsonb),
      left(coalesce(p_mistake->>'subject', ''), 120),
      left(coalesce(p_mistake->>'topic', ''), 200),
      left(coalesce(p_mistake->>'question', ''), 4000),
      left(coalesce(p_mistake->>'questionType', 'short_answer'), 40),
      coalesce(p_mistake->'questionData', '{}'::jsonb),
      left(coalesce(p_mistake->>'incorrectAnswer', ''), 4000),
      left(coalesce(p_mistake->>'correctAnswer', ''), 4000),
      left(coalesce(p_mistake->>'explanation', ''), 5000),
      coalesce(p_mistake->>'difficulty', 'Medium'),
      coalesce(p_mistake->>'mistakeCategory', ''),
      left(coalesce(p_mistake->>'notes', ''), 3000),
      'needs_review',
      coalesce(nullif(p_mistake->>'firstRecordedAt', '')::timestamptz, now()),
      now(),
      coalesce(nullif(p_mistake->>'createdAt', '')::timestamptz, now()),
      now()
    )
    on conflict (user_id, source_activity, source_session_id, source_question_id)
      where source_session_id is not null and source_question_id is not null
    do update set updated_at = now()
    returning * into v_item;
  end if;

  insert into public.mistake_book_attempts (
    id, user_id, mistake_id, submitted_answer, is_correct,
    attempt_type, feedback, question_snapshot, created_at
  ) values (
    v_attempt_id,
    p_user_id,
    v_item.id,
    left(coalesce(p_attempt->>'submittedAnswer', ''), 4000),
    v_is_correct,
    v_attempt_type,
    left(coalesce(p_attempt->>'feedback', ''), 3000),
    coalesce(p_attempt->'questionSnapshot', '{}'::jsonb),
    coalesce(nullif(p_attempt->>'createdAt', '')::timestamptz, now())
  )
  on conflict (id) do nothing
  returning * into v_attempt;

  get diagnostics v_rows = row_count;
  if v_rows > 0 then
    update public.mistake_book_items
    set attempt_count = attempt_count + 1,
        correct_attempt_streak = case
          when v_attempt_type = 'retry' and v_is_correct then correct_attempt_streak + 1
          when v_attempt_type = 'retry' then 0
          else correct_attempt_streak
        end,
        review_status = case
          when review_status = 'mastered' and v_is_correct then 'mastered'
          when review_status = 'mastered' then 'practising'
          when v_attempt_type = 'original' and attempt_count = 0 then 'needs_review'
          when v_is_correct and v_attempt_type = 'retry' then 'improving'
          when v_is_correct then review_status
          else 'practising'
        end,
        mastered_at = case when v_is_correct then mastered_at else null end,
        last_attempted_at = coalesce(nullif(p_attempt->>'createdAt', '')::timestamptz, now()),
        updated_at = now()
    where id = v_item.id and user_id = p_user_id
    returning * into v_item;
  else
    select * into v_attempt
    from public.mistake_book_attempts
    where id = v_attempt_id and user_id = p_user_id;
  end if;

  return jsonb_build_object('item', to_jsonb(v_item), 'attempt', to_jsonb(v_attempt));
end;
$$;

create or replace function public.mark_mistake_book_mastered(p_user_id uuid, p_mistake_id uuid)
returns public.mistake_book_items
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item public.mistake_book_items%rowtype;
begin
  if p_user_id is null
    or (auth.uid() is distinct from p_user_id and coalesce(auth.role(), '') <> 'service_role') then
    raise exception 'Not authorized to update this mistake.' using errcode = '42501';
  end if;
  select * into v_item
  from public.mistake_book_items
  where id = p_mistake_id and user_id = p_user_id
  for update;
  if v_item.id is null then
    raise exception 'This mistake is not available in your account.' using errcode = 'P0002';
  end if;
  if v_item.correct_attempt_streak < 2 then
    raise exception 'Answer the original question correctly twice in a row before marking it mastered.' using errcode = '22023';
  end if;
  update public.mistake_book_items
  set review_status = 'mastered', mastered_at = now(), updated_at = now()
  where id = p_mistake_id and user_id = p_user_id
  returning * into v_item;
  return v_item;
end;
$$;

revoke all on function public.record_mistake_book_event(uuid, jsonb, jsonb) from public, anon;
revoke all on function public.mark_mistake_book_mastered(uuid, uuid) from public, anon;
grant execute on function public.record_mistake_book_event(uuid, jsonb, jsonb) to authenticated, service_role;
grant execute on function public.mark_mistake_book_mastered(uuid, uuid) to authenticated;
