create extension if not exists vector;

create table if not exists public.deck_versions (
  id uuid primary key default gen_random_uuid(),
  version text not null unique,
  source_sha256 text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.slides (
  id uuid primary key default gen_random_uuid(),
  deck_version_id uuid not null references public.deck_versions(id) on delete cascade,
  slide_number integer not null,
  asset_path text not null,
  ocr_text text not null default '',
  visual_description text not null default '',
  searchable_text text not null default '',
  embedding vector(1536),
  created_at timestamptz not null default now(),
  unique (deck_version_id, slide_number)
);

create table if not exists public.content_chunks (
  id uuid primary key default gen_random_uuid(),
  chunk_id text not null unique,
  deck_version text not null,
  source_sha256 text not null,
  slide_number integer not null,
  chunk_index integer not null,
  source_path text not null,
  content text not null,
  embedding_model text not null default 'text-embedding-3-small',
  embedding vector(1536) not null,
  created_at timestamptz not null default now()
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Deck questions',
  summary text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  citations jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.deck_versions enable row level security;
alter table public.slides enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.content_chunks enable row level security;

create policy "Slides are readable" on public.slides for select using (true);
create policy "Chunks are server only" on public.content_chunks for all using (false) with check (false);
create policy "Users own conversations" on public.conversations for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users own messages" on public.messages for all using (exists (select 1 from public.conversations c where c.id = conversation_id and c.user_id = auth.uid())) with check (exists (select 1 from public.conversations c where c.id = conversation_id and c.user_id = auth.uid()));

create or replace function public.match_slides(query_embedding vector(1536), match_count int default 5)
returns table (slide_number int, asset_path text, ocr_text text, visual_description text, searchable_text text, similarity float)
language sql stable as $$
  select s.slide_number, s.asset_path, s.ocr_text, s.visual_description, s.searchable_text,
    1 - (s.embedding <=> query_embedding) as similarity
  from public.slides s
  where s.embedding is not null
  order by s.embedding <=> query_embedding
  limit match_count;
$$;

create or replace function public.match_content_chunks(query_embedding vector(1536), match_count int default 8)
returns table (chunk_id text, slide_number int, content text, source_path text, similarity float)
language sql stable as $$
  select c.chunk_id, c.slide_number, c.content, c.source_path,
    1 - (c.embedding <=> query_embedding) as similarity
  from public.content_chunks c
  order by c.embedding <=> query_embedding
  limit match_count;
$$;
