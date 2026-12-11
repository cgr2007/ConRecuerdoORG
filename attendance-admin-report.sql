create or replace function public.get_all_attendance_days()
returns table (
  user_id uuid,
  display_name text,
  email text,
  work_date date,
  events jsonb
)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is distinct from '897430de-a3bb-44b5-bc77-7d5e607d6722'::uuid then
    raise exception 'Administrator access required' using errcode = '42501';
  end if;

  return query
    select
      attendance.user_id,
      coalesce(
        users.raw_user_meta_data ->> 'display_name',
        users.raw_user_meta_data ->> 'full_name',
        users.raw_user_meta_data ->> 'name',
        users.email,
        'Empleado'
      ),
      users.email::text,
      attendance.work_date,
      attendance.events
    from public.attendance_days as attendance
    left join auth.users as users on users.id = attendance.user_id
    order by attendance.work_date desc, attendance.user_id;
end;
$$;

revoke all on function public.get_all_attendance_days()
  from public, anon, authenticated;
grant execute on function public.get_all_attendance_days() to authenticated;
