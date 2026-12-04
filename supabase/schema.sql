-- LeFioul — Supabase schema. Run once in the SQL editor of your Supabase project.

create table if not exists public.preferences (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  fuel       text    not null default 'gazole',
  radius_km  integer not null default 10 check (radius_km between 1 and 50),
  theme      text    not null default 'system' check (theme in ('system', 'light', 'dark')),
  onboarded  boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.favorites (
  user_id    uuid not null references auth.users (id) on delete cascade,
  station_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, station_id)
);

create table if not exists public.price_alerts (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  station_id    text,
  station_label text not null,
  fuel          text not null,
  threshold     numeric(5, 3) not null check (threshold > 0),
  radius_km     integer,
  enabled       boolean not null default true,
  created_at    timestamptz not null default now()
);
create index if not exists price_alerts_user_idx on public.price_alerts (user_id);

-- Table privileges for the Data API. Recent Supabase projects no longer grant them by default
-- to tables created in SQL: without these, every request fails with 403 "permission denied for table".
-- Only signed-in users get access; RLS below still restricts them to their own rows.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.preferences  to authenticated;
grant select, insert, update, delete on public.favorites    to authenticated;
grant select, insert, update, delete on public.price_alerts to authenticated;
revoke all on public.preferences, public.favorites, public.price_alerts from anon;

-- Row Level Security: each user only sees their own rows.
alter table public.preferences  enable row level security;
alter table public.favorites    enable row level security;
alter table public.price_alerts enable row level security;

drop policy if exists "own preferences" on public.preferences;
create policy "own preferences" on public.preferences
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own favorites" on public.favorites;
create policy "own favorites" on public.favorites
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own alerts" on public.price_alerts;
create policy "own alerts" on public.price_alerts
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- "Supprimer mon compte": lets a signed-in user delete their own auth user (cascades to the tables above).
create or replace function public.delete_user()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from auth.users where id = auth.uid();
$$;
revoke all on function public.delete_user() from public, anon;
grant execute on function public.delete_user() to authenticated;
