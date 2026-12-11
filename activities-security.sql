create table if not exists public.activities (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 100),
  activity_date date not null,
  activity_time time not null,
  description text not null default '' check (length(description) <= 500),
  repeat_weekly boolean not null default false,
  repeat_mode text not null default 'every' check (repeat_mode in ('every', 'odd', 'even', 'selected')),
  repeat_until date,
  selected_week_starts date[] not null default '{}'::date[],
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.activities
  add column if not exists repeat_mode text not null default 'every'
    check (repeat_mode in ('every', 'odd', 'even', 'selected')),
  add column if not exists repeat_until date,
  add column if not exists selected_week_starts date[] not null default '{}'::date[];

alter table public.activities enable row level security;

revoke all on public.activities from public, anon, authenticated;
grant select on public.activities to anon, authenticated;
grant insert, update, delete on public.activities to authenticated;

do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'activities'
  loop
    execute format('drop policy %I on public.activities', existing_policy.policyname);
  end loop;
end;
$$;

create policy "Anyone can read activities"
  on public.activities
  for select
  to anon, authenticated
  using (true);

create policy "Only the configured admin can add activities"
  on public.activities
  for insert
  to authenticated
  with check (
    auth.uid() = '897430de-a3bb-44b5-bc77-7d5e607d6722'::uuid
    and created_by = auth.uid()
  );

create policy "Only the configured admin can update activities"
  on public.activities
  for update
  to authenticated
  using (auth.uid() = '897430de-a3bb-44b5-bc77-7d5e607d6722'::uuid)
  with check (
    auth.uid() = '897430de-a3bb-44b5-bc77-7d5e607d6722'::uuid
    and created_by = auth.uid()
  );

create policy "Only the configured admin can delete activities"
  on public.activities
  for delete
  to authenticated
  using (auth.uid() = '897430de-a3bb-44b5-bc77-7d5e607d6722'::uuid);
