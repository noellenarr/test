-- Dues Tracker database setup
-- Each officer only sees their own chapter's data (row level security).

create table if not exists public.dues_members (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null,
  email       text,
  phone       text,
  amount_owed numeric(10,2) not null check (amount_owed >= 0),
  plan_parts  int not null default 1 check (plan_parts between 1 and 12),
  created_at  timestamptz not null default now()
);

create table if not exists public.dues_payments (
  id         uuid primary key default gen_random_uuid(),
  owner      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  member_id  uuid not null references public.dues_members(id) on delete cascade,
  amount     numeric(10,2) not null check (amount > 0),
  paid_at    timestamptz not null default now()
);

create index if not exists dues_members_owner_idx  on public.dues_members(owner);
create index if not exists dues_payments_owner_idx on public.dues_payments(owner);
create index if not exists dues_payments_member_idx on public.dues_payments(member_id);

alter table public.dues_members  enable row level security;
alter table public.dues_payments enable row level security;

drop policy if exists "own members" on public.dues_members;
create policy "own members" on public.dues_members
  for all to authenticated
  using ((select auth.uid()) = owner)
  with check ((select auth.uid()) = owner);

drop policy if exists "own payments" on public.dues_payments;
create policy "own payments" on public.dues_payments
  for all to authenticated
  using ((select auth.uid()) = owner)
  with check ((select auth.uid()) = owner);

-- Member types (active / PNM) and per-chapter dues amounts
alter table public.dues_members
  add column if not exists member_type text not null default 'active'
  check (member_type in ('active','pnm'));

create table if not exists public.dues_settings (
  owner         uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  active_amount numeric(10,2) not null default 350 check (active_amount >= 0),
  pnm_amount    numeric(10,2) not null default 350 check (pnm_amount >= 0),
  updated_at    timestamptz not null default now()
);
alter table public.dues_settings enable row level security;
drop policy if exists "own settings" on public.dues_settings;
create policy "own settings" on public.dues_settings for all to authenticated
  using ((select auth.uid()) = owner) with check ((select auth.uid()) = owner);
