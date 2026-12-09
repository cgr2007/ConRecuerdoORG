create table public.attendance_days (
  user_id uuid not null references auth.users(id) on delete cascade,
  work_date date not null,
  events jsonb not null default '[]'::jsonb
    check (jsonb_typeof(events) = 'array'),
  updated_at timestamptz not null default now(),
  primary key (user_id, work_date)
);

alter table public.attendance_days enable row level security;

revoke all on public.attendance_days from anon, authenticated;
grant select on public.attendance_days to authenticated;

create policy "Employees can read their own attendance days"
  on public.attendance_days
  for select
  to authenticated
  using (auth.uid() = user_id);

create or replace function public.record_attendance_event(p_event_type text)
returns setof public.attendance_days
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_work_date date := (now() at time zone 'Europe/Madrid')::date;
  v_events jsonb;
  v_last_type text;
  v_event public.attendance_days%rowtype;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_event_type is null
    or p_event_type not in ('entrada', 'pausa', 'fin-pausa', 'salida') then
    raise exception 'Invalid attendance event' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user_id::text, 0)
  );

  select events
    into v_events
    from public.attendance_days
    where user_id = v_user_id
      and work_date = v_work_date
    for update;

  if not found then
    v_events := '[]'::jsonb;
  elsif jsonb_array_length(v_events) > 0 then
    v_last_type := v_events -> (jsonb_array_length(v_events) - 1) ->> 'type';
  end if;

  if v_last_type is null or v_last_type = 'salida' then
    if p_event_type <> 'entrada' then
      raise exception 'A workday must start with an entry' using errcode = '22023';
    end if;
  elsif v_last_type = 'entrada' then
    if p_event_type not in ('pausa', 'salida') then
      raise exception 'The next event must be a break or an exit' using errcode = '22023';
    end if;
  elsif v_last_type = 'pausa' then
    if p_event_type not in ('fin-pausa', 'salida') then
      raise exception 'The break must be ended or the workday must end' using errcode = '22023';
    end if;
  elsif v_last_type = 'fin-pausa' then
    if p_event_type not in ('pausa', 'salida') then
      raise exception 'The next event must be a break or an exit' using errcode = '22023';
    end if;
  end if;

  v_events := v_events || jsonb_build_array(
    jsonb_build_object(
      'type', p_event_type,
      'at', (extract(epoch from now()) * 1000)::bigint
    )
  );

  insert into public.attendance_days (user_id, work_date, events, updated_at)
  values (v_user_id, v_work_date, v_events, now())
  on conflict (user_id, work_date)
  do update set events = excluded.events, updated_at = excluded.updated_at
  returning * into v_event;

  return next v_event;
end;
$$;

revoke all on function public.record_attendance_event(text)
  from public, anon, authenticated;
grant execute on function public.record_attendance_event(text) to authenticated;
