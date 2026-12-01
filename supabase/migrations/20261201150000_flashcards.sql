create table if not exists public.flashcard_decks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  subject text not null default '' check (char_length(subject) <= 120),
  topic text not null default '' check (char_length(topic) <= 200),
  difficulty text not null default 'Mixed' check (difficulty in ('Easy', 'Medium', 'Hard', 'Mixed')),
  card_style text not null default 'question_answer' check (card_style in (
    'question_answer',
    'definition',
    'formula_application',
    'concept_example',
    'mixed'
  )),
  source_document_ids uuid[] not null default '{}',
  last_studied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create table if not exists public.flashcards (
  id uuid primary key default gen_random_uuid(),
  deck_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  front text not null check (char_length(btrim(front)) between 1 and 2000),
  back text not null check (char_length(btrim(back)) between 1 and 4000),
  source_reference text not null default '' check (char_length(source_reference) <= 80),
  position integer not null default 0 check (position >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id),
  foreign key (deck_id, user_id)
    references public.flashcard_decks (id, user_id) on delete cascade
);

create table if not exists public.flashcard_reviews (
  id uuid primary key default gen_random_uuid(),
  flashcard_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  response text not null check (response in ('know_it', 'need_practice', 'review_again')),
  reviewed_at timestamptz not null default now(),
  next_review_at timestamptz not null,
  foreign key (flashcard_id, user_id)
    references public.flashcards (id, user_id) on delete cascade
);

create index if not exists flashcard_decks_owner_updated_idx
  on public.flashcard_decks (user_id, updated_at desc);
create index if not exists flashcards_owner_deck_position_idx
  on public.flashcards (user_id, deck_id, position);
create index if not exists flashcard_reviews_owner_card_recent_idx
  on public.flashcard_reviews (user_id, flashcard_id, reviewed_at desc);
create index if not exists flashcard_reviews_owner_next_review_idx
  on public.flashcard_reviews (user_id, next_review_at);

alter table public.flashcard_decks enable row level security;
alter table public.flashcards enable row level security;
alter table public.flashcard_reviews enable row level security;

grant select, insert, update, delete on public.flashcard_decks to authenticated;
grant select, insert, update, delete on public.flashcards to authenticated;
grant select, insert on public.flashcard_reviews to authenticated;

drop policy if exists "Users manage their own flashcard decks" on public.flashcard_decks;
create policy "Users manage their own flashcard decks"
  on public.flashcard_decks for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "Users manage cards in their own decks" on public.flashcards;
create policy "Users manage cards in their own decks"
  on public.flashcards for all to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.flashcard_decks deck
      where deck.id = flashcards.deck_id and deck.user_id = (select auth.uid())
    )
  )
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.flashcard_decks deck
      where deck.id = flashcards.deck_id and deck.user_id = (select auth.uid())
    )
  );

drop policy if exists "Users read their own flashcard reviews" on public.flashcard_reviews;
create policy "Users read their own flashcard reviews"
  on public.flashcard_reviews for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Users record reviews for their own flashcards" on public.flashcard_reviews;
create policy "Users record reviews for their own flashcards"
  on public.flashcard_reviews for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.flashcards card
      where card.id = flashcard_reviews.flashcard_id and card.user_id = (select auth.uid())
    )
  );

create or replace function public.save_flashcard_deck(
  p_deck_id uuid,
  p_title text,
  p_subject text,
  p_topic text,
  p_difficulty text,
  p_card_style text,
  p_source_document_ids uuid[],
  p_cards jsonb
)
returns public.flashcard_decks
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_deck public.flashcard_decks%rowtype;
  v_card record;
  v_card_id uuid;
  v_keep_ids uuid[] := '{}';
  v_owned_documents integer;
begin
  if v_user_id is null then
    raise exception 'Sign in to save flashcards.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_title, ''))) not between 1 and 120 then
    raise exception 'Deck title must contain between 1 and 120 characters.' using errcode = '22023';
  end if;
  if coalesce(p_difficulty, '') not in ('Easy', 'Medium', 'Hard', 'Mixed') then
    raise exception 'Choose a valid deck difficulty.' using errcode = '22023';
  end if;
  if coalesce(p_card_style, '') not in (
    'question_answer', 'definition', 'formula_application', 'concept_example', 'mixed'
  ) then
    raise exception 'Choose a valid flashcard style.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_cards) is distinct from 'array'
    or jsonb_array_length(p_cards) not between 1 and 200 then
    raise exception 'A deck must contain between 1 and 200 cards.' using errcode = '22023';
  end if;

  if coalesce(cardinality(p_source_document_ids), 0) > 3 then
    raise exception 'Select no more than three source documents.' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_source_document_ids), 0) > 0 then
    select count(distinct id) into v_owned_documents
    from public.documents
    where user_id = v_user_id and id = any(p_source_document_ids);
    if v_owned_documents <> cardinality(p_source_document_ids) then
      raise exception 'A selected study document is not available in your account.' using errcode = '42501';
    end if;
  end if;

  if p_deck_id is null then
    insert into public.flashcard_decks (
      user_id, title, subject, topic, difficulty, card_style, source_document_ids
    ) values (
      v_user_id, btrim(p_title), left(btrim(coalesce(p_subject, '')), 120),
      left(btrim(coalesce(p_topic, '')), 200), p_difficulty, p_card_style,
      coalesce(p_source_document_ids, '{}')
    )
    returning * into v_deck;
  else
    select * into v_deck
    from public.flashcard_decks
    where id = p_deck_id and user_id = v_user_id
    for update;
    if v_deck.id is null then
      raise exception 'This deck is not available in your account.' using errcode = 'P0002';
    end if;
    update public.flashcard_decks
    set title = btrim(p_title),
      subject = left(btrim(coalesce(p_subject, '')), 120),
      topic = left(btrim(coalesce(p_topic, '')), 200),
      difficulty = p_difficulty,
      card_style = p_card_style,
      source_document_ids = coalesce(p_source_document_ids, '{}'),
      updated_at = now()
    where id = p_deck_id and user_id = v_user_id
    returning * into v_deck;
  end if;

  for v_card in
    select value, ordinality
    from jsonb_array_elements(p_cards) with ordinality
  loop
    if jsonb_typeof(v_card.value) is distinct from 'object'
      or char_length(btrim(coalesce(v_card.value->>'front', ''))) not between 1 and 2000
      or char_length(btrim(coalesce(v_card.value->>'back', ''))) not between 1 and 4000 then
      raise exception 'Each flashcard needs a front and back within the supported length.' using errcode = '22023';
    end if;

    v_card_id := nullif(v_card.value->>'id', '')::uuid;
    if v_card_id is not null then
      update public.flashcards
      set front = btrim(v_card.value->>'front'),
        back = btrim(v_card.value->>'back'),
        source_reference = left(btrim(coalesce(v_card.value->>'sourceReference', '')), 80),
        position = v_card.ordinality - 1,
        updated_at = now()
      where id = v_card_id and deck_id = v_deck.id and user_id = v_user_id;
      if not found then
        raise exception 'A flashcard is not available in this deck.' using errcode = '42501';
      end if;
    else
      insert into public.flashcards (deck_id, user_id, front, back, source_reference, position)
      values (
        v_deck.id, v_user_id, btrim(v_card.value->>'front'),
        btrim(v_card.value->>'back'),
        left(btrim(coalesce(v_card.value->>'sourceReference', '')), 80),
        v_card.ordinality - 1
      )
      returning id into v_card_id;
    end if;
    v_keep_ids := array_append(v_keep_ids, v_card_id);
  end loop;

  delete from public.flashcards
  where deck_id = v_deck.id and user_id = v_user_id and not (id = any(v_keep_ids));

  return v_deck;
end;
$$;

create or replace function public.record_flashcard_review(
  p_flashcard_id uuid,
  p_response text
)
returns public.flashcard_reviews
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_review public.flashcard_reviews%rowtype;
  v_interval interval;
  v_card_id uuid;
begin
  if v_user_id is null then
    raise exception 'Sign in to record a flashcard review.' using errcode = '42501';
  end if;

  if p_response not in ('know_it', 'need_practice', 'review_again') then
    raise exception 'Choose a valid flashcard response.' using errcode = '22023';
  end if;

  select card.id into v_card_id
  from public.flashcards card
  join public.flashcard_decks deck
    on deck.id = card.deck_id and deck.user_id = card.user_id
  where card.id = p_flashcard_id and card.user_id = v_user_id
  for update of card, deck;
  if v_card_id is null then
    raise exception 'This flashcard is not available in your account.' using errcode = 'P0002';
  end if;

  v_interval := case p_response
    when 'know_it' then interval '7 days'
    when 'need_practice' then interval '1 day'
    else interval '1 hour'
  end;

  insert into public.flashcard_reviews (flashcard_id, user_id, response, reviewed_at, next_review_at)
  values (p_flashcard_id, v_user_id, p_response, now(), now() + v_interval)
  returning * into v_review;

  update public.flashcard_decks deck
  set last_studied_at = now(), updated_at = now()
  from public.flashcards card
  where card.id = p_flashcard_id
    and deck.id = card.deck_id
    and deck.user_id = v_user_id;

  return v_review;
end;
$$;

revoke all on function public.record_flashcard_review(uuid, text) from public, anon;
revoke all on function public.save_flashcard_deck(uuid, text, text, text, text, text, uuid[], jsonb) from public, anon;
grant execute on function public.record_flashcard_review(uuid, text) to authenticated;
grant execute on function public.save_flashcard_deck(uuid, text, text, text, text, text, uuid[], jsonb) to authenticated;
