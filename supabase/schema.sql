-- =============================================================================
-- Hawke — Drone Pilot Logbook: Supabase database setup
--
-- Run this whole file once in your Supabase project:
--   Dashboard → SQL Editor → New query → paste → Run
-- It is safe to run again; it only creates what's missing and refreshes
-- functions and policies.
--
-- Access rules (enforced by the database itself, not just the app):
--   * New accounts start as "pending" and can't read or write any logbook data.
--   * Once an admin approves them, pilots can read and write ONLY their own
--     aircraft and flights.
--   * Admins can read everyone's data and approve or disable accounts.
--   * Only admins can change anyone's role or status, including their own.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  username    text not null unique check (username ~ '^[a-z0-9][a-z0-9_.-]{2,29}$'),
  role        text not null default 'pilot'   check (role in ('pilot', 'admin')),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'disabled')),
  pilot       jsonb not null default '{}'::jsonb,   -- name, licence no., expiry dates, preferences
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Aircraft and flights are stored as a JSON document per record, so the app can
-- add fields without database migrations. Deletes are "soft" (deleted = true) so
-- they sync to the pilot's other devices.
create table if not exists public.drones (
  id                 uuid primary key,
  user_id            uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  data               jsonb not null,
  deleted            boolean not null default false,
  client_updated_at  timestamptz not null default now(),  -- when the pilot made the change (may be offline)
  synced_at          timestamptz not null default clock_timestamp()  -- when the server received it
);

create table if not exists public.flights (
  id                 uuid primary key,
  user_id            uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  data               jsonb not null,
  deleted            boolean not null default false,
  client_updated_at  timestamptz not null default now(),
  synced_at          timestamptz not null default clock_timestamp()
);

create index if not exists drones_user_synced_idx  on public.drones  (user_id, synced_at);
create index if not exists flights_user_synced_idx on public.flights (user_id, synced_at);

-- ---------------------------------------------------------------------------
-- Helper functions (security definer so they can read profiles under RLS)
-- ---------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and status = 'approved'
  );
$$;

create or replace function public.is_approved()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and status = 'approved'
  );
$$;

-- ---------------------------------------------------------------------------
-- Create a profile automatically when someone registers
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  uname text := lower(coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1)));
begin
  insert into public.profiles (id, username) values (new.id, uname);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Stop non-admins from changing their own role, status or username
-- ---------------------------------------------------------------------------
create or replace function public.guard_profile_update()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- auth.uid() is null when run from the SQL editor / service role: allow everything.
  if auth.uid() is not null and not public.is_admin() then
    new.role     := old.role;
    new.status   := old.status;
    new.username := old.username;
  end if;
  new.id := old.id;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists guard_profile_update on public.profiles;
create trigger guard_profile_update
  before update on public.profiles
  for each row execute function public.guard_profile_update();

-- ---------------------------------------------------------------------------
-- Sync bookkeeping for drones / flights
--   * stamps synced_at with the server clock (used by devices to pull changes)
--   * never lets a record move to another user
--   * last-write-wins: an older offline edit can't overwrite a newer one
-- ---------------------------------------------------------------------------
create or replace function public.stamp_sync()
returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' then
    if new.client_updated_at < old.client_updated_at then
      return null;  -- stale edit: keep the newer version already on the server
    end if;
    new.user_id := old.user_id;
  end if;
  new.synced_at := clock_timestamp();
  return new;
end;
$$;

drop trigger if exists stamp_sync on public.drones;
create trigger stamp_sync before insert or update on public.drones
  for each row execute function public.stamp_sync();

drop trigger if exists stamp_sync on public.flights;
create trigger stamp_sync before insert or update on public.flights
  for each row execute function public.stamp_sync();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.drones   enable row level security;
alter table public.flights  enable row level security;

drop policy if exists "profiles: read own or admin"   on public.profiles;
drop policy if exists "profiles: update own or admin" on public.profiles;
create policy "profiles: read own or admin" on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_admin());
create policy "profiles: update own or admin" on public.profiles
  for update to authenticated using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

do $$
declare t text;
begin
  foreach t in array array['drones', 'flights'] loop
    execute format('drop policy if exists "%1$s: read own or admin" on public.%1$I', t);
    execute format('drop policy if exists "%1$s: insert own" on public.%1$I', t);
    execute format('drop policy if exists "%1$s: update own" on public.%1$I', t);
    execute format($p$create policy "%1$s: read own or admin" on public.%1$I
      for select to authenticated
      using ((user_id = auth.uid() and public.is_approved()) or public.is_admin())$p$, t);
    execute format($p$create policy "%1$s: insert own" on public.%1$I
      for insert to authenticated
      with check (user_id = auth.uid() and public.is_approved())$p$, t);
    execute format($p$create policy "%1$s: update own" on public.%1$I
      for update to authenticated
      using (user_id = auth.uid() and public.is_approved())
      with check (user_id = auth.uid() and public.is_approved())$p$, t);
  end loop;
end $$;

-- Signed-in users may use the tables (the policies above still limit which rows).
-- Some Supabase projects don't grant this automatically, so do it explicitly.
grant usage on schema public to authenticated;
grant select, update on public.profiles to authenticated;
grant select, insert, update on public.drones, public.flights to authenticated;
grant execute on function public.is_admin(), public.is_approved() to authenticated;

-- Nobody who isn't signed in gets anything.
revoke all on public.profiles, public.drones, public.flights from anon;

-- Create profiles for anyone who registered before this script was run.
insert into public.profiles (id, username)
select id, lower(coalesce(raw_user_meta_data ->> 'username', split_part(email, '@', 1)))
from auth.users
where lower(coalesce(raw_user_meta_data ->> 'username', split_part(email, '@', 1))) ~ '^[a-z0-9][a-z0-9_.-]{2,29}$'
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Admin: one row per user with logbook totals
-- ---------------------------------------------------------------------------
create or replace function public.admin_user_stats()
returns table (
  id uuid, username text, role text, status text, pilot jsonb, created_at timestamptz,
  flights bigint, minutes numeric, last_flight text, drones bigint
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can do this' using errcode = '42501';
  end if;
  return query
    select p.id, p.username, p.role, p.status, p.pilot, p.created_at,
           coalesce(f.n, 0), coalesce(f.mins, 0), f.last, coalesce(d.n, 0)
    from public.profiles p
    left join (
      select user_id, count(*) as n,
             sum(case when (data ->> 'duration') ~ '^[0-9]+(\.[0-9]+)?$' then (data ->> 'duration')::numeric else 0 end) as mins,
             max(data ->> 'date') as last
      from public.flights where not deleted group by user_id
    ) f on f.user_id = p.id
    left join (
      select user_id, count(*) as n from public.drones where not deleted group by user_id
    ) d on d.user_id = p.id
    order by (p.status = 'pending') desc, p.username;
end;
$$;

revoke execute on function public.admin_user_stats() from anon, public;
grant execute on function public.admin_user_stats() to authenticated;

-- ---------------------------------------------------------------------------
-- Admin: set a new password for a pilot who forgot theirs.
-- Also signs that pilot out of their other devices.
-- ---------------------------------------------------------------------------
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

create or replace function public.admin_set_password(target uuid, new_password text)
returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can do this' using errcode = '42501';
  end if;
  if new_password is null or length(new_password) < 8 then
    raise exception 'Password must be at least 8 characters' using errcode = '22023';
  end if;
  update auth.users
     set encrypted_password = extensions.crypt(new_password, extensions.gen_salt('bf')),
         updated_at = now()
   where id = target;
  if not found then
    raise exception 'User not found' using errcode = 'P0002';
  end if;
  delete from auth.sessions where user_id = target and target <> auth.uid();
end;
$$;

revoke execute on function public.admin_set_password(uuid, text) from anon, public;
grant execute on function public.admin_set_password(uuid, text) to authenticated;

-- =============================================================================
-- AFTER you register your own account in the app, make yourself admin by
-- running this (replace the username):
--
--   update public.profiles set role = 'admin', status = 'approved'
--   where username = 'your-username';
-- =============================================================================

-- Tell the Supabase API to pick up the new tables and functions straight away.
notify pgrst, 'reload schema';
