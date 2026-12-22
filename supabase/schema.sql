-- Royal Polygon Rescue: Mode-based Hall of Fame (Top 10 Leaderboard)
-- Run this SQL in your Supabase Dashboard -> SQL Editor

create table if not exists public.hall_of_fame (
  id uuid primary key default gen_random_uuid(),
  mode text not null check (mode in ('mine', 'acid', 'monster', 'quiz', 'ice', 'pattern', 'battle')),
  nickname text not null check (char_length(trim(nickname)) between 1 and 16),
  score integer not null check (score >= 0),
  mistakes integer not null default 0 check (mistakes >= 0),
  cleared boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_hall_of_fame_mode_ranking
  on public.hall_of_fame (mode, score desc, mistakes asc, created_at asc);

alter table public.hall_of_fame enable row level security;

drop policy if exists "hall_of_fame_select_public" on public.hall_of_fame;
create policy "hall_of_fame_select_public"
  on public.hall_of_fame
  for select
  using (true);

drop policy if exists "hall_of_fame_insert_public" on public.hall_of_fame;
create policy "hall_of_fame_insert_public"
  on public.hall_of_fame
  for insert
  with check (
    char_length(trim(nickname)) between 1 and 16
    and score >= 0
    and mistakes >= 0
  );
