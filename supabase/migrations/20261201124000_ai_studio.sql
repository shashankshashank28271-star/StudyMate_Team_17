create table if not exists public.ai_conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null default 'New chat' check (char_length(title) between 1 and 100),
  subject text not null default 'General Learning' check (char_length(subject) <= 80),
  grade text not null default '' check (char_length(grade) <= 40),
  board text not null default '' check (char_length(board) <= 60),
  topic text not null default '' check (char_length(topic) <= 100),
  explanation_style text not null default 'Clear and simple' check (char_length(explanation_style) <= 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, user_id)
);

create table if not exists public.ai_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(content) between 1 and 12000),
  created_at timestamptz not null default now(),
  foreign key (conversation_id, user_id)
    references public.ai_conversations (id, user_id) on delete cascade
);

create table if not exists public.ai_conversation_documents (
  conversation_id uuid not null,
  document_id uuid not null references public.documents (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (conversation_id, document_id),
  foreign key (conversation_id, user_id)
    references public.ai_conversations (id, user_id) on delete cascade
);

create table if not exists public.ai_document_contexts (
  document_id uuid primary key references public.documents (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  source_updated_at timestamptz not null,
  extracted_text text not null default '',
  status text not null check (status in ('ready', 'error')),
  error_message text,
  updated_at timestamptz not null default now(),
  check (char_length(extracted_text) <= 160000),
  check (error_message is null or char_length(error_message) <= 500)
);

create index if not exists ai_conversations_owner_updated_idx
  on public.ai_conversations (user_id, updated_at desc);
create index if not exists ai_messages_conversation_created_idx
  on public.ai_messages (conversation_id, created_at);
create index if not exists ai_conversation_documents_owner_idx
  on public.ai_conversation_documents (user_id, conversation_id);
create index if not exists ai_conversation_documents_document_idx
  on public.ai_conversation_documents (document_id);

alter table public.ai_conversations enable row level security;
alter table public.ai_messages enable row level security;
alter table public.ai_conversation_documents enable row level security;
alter table public.ai_document_contexts enable row level security;

grant select, insert, update, delete on public.ai_conversations to authenticated;
grant select, insert, update, delete on public.ai_messages to authenticated;
grant select, insert, delete on public.ai_conversation_documents to authenticated;
grant select, insert, update, delete on public.ai_document_contexts to authenticated;

create policy "Users manage their own AI conversations"
  on public.ai_conversations for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Users manage messages in their own conversations"
  on public.ai_messages for all to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.ai_conversations c
      where c.id = ai_messages.conversation_id and c.user_id = (select auth.uid())
    )
  )
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.ai_conversations c
      where c.id = ai_messages.conversation_id and c.user_id = (select auth.uid())
    )
  );

create policy "Users manage their own AI conversation documents"
  on public.ai_conversation_documents for all to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.ai_conversations c
      where c.id = ai_conversation_documents.conversation_id and c.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.documents d
      where d.id = ai_conversation_documents.document_id and d.user_id = (select auth.uid())
    )
  )
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.ai_conversations c
      where c.id = ai_conversation_documents.conversation_id and c.user_id = (select auth.uid())
    )
    and exists (
      select 1 from public.documents d
      where d.id = ai_conversation_documents.document_id and d.user_id = (select auth.uid())
    )
  );

create policy "Users manage their own cached AI document context"
  on public.ai_document_contexts for all to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.documents d
      where d.id = ai_document_contexts.document_id and d.user_id = (select auth.uid())
    )
  )
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.documents d
      where d.id = ai_document_contexts.document_id and d.user_id = (select auth.uid())
    )
  );
