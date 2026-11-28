create schema if not exists private;

revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

create table if not exists private.dv_ai_assistant_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  usage_day date not null,
  request_count integer not null default 0 check (request_count >= 0 and request_count <= 100),
  updated_at timestamptz not null default now(),
  primary key (user_id, usage_day)
);

alter table private.dv_ai_assistant_usage enable row level security;
revoke all on table private.dv_ai_assistant_usage from public, anon, authenticated;
grant all on table private.dv_ai_assistant_usage to service_role;

create or replace function private.consume_dv_ai_assistant_quota(
  p_user_id uuid,
  p_daily_limit integer default 15
)
returns table (allowed boolean, used integer, resets_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_usage_day date := (now() at time zone 'UTC')::date;
  v_used integer;
begin
  if p_user_id is null or p_daily_limit is null or p_daily_limit < 1 or p_daily_limit > 100 then
    raise exception 'Invalid AI assistant quota arguments';
  end if;

  insert into private.dv_ai_assistant_usage (user_id, usage_day, request_count, updated_at)
  values (p_user_id, v_usage_day, 1, now())
  on conflict (user_id, usage_day)
  do update
    set request_count = private.dv_ai_assistant_usage.request_count + 1,
        updated_at = now()
    where private.dv_ai_assistant_usage.request_count < p_daily_limit
  returning request_count into v_used;

  if v_used is null then
    select usage.request_count into v_used
      from private.dv_ai_assistant_usage as usage
      where usage.user_id = p_user_id and usage.usage_day = v_usage_day;
    return query select false, coalesce(v_used, 0), ((v_usage_day + 1)::timestamp at time zone 'UTC');
  else
    return query select true, v_used, ((v_usage_day + 1)::timestamp at time zone 'UTC');
  end if;
end;
$function$;

revoke all on function private.consume_dv_ai_assistant_quota(uuid, integer) from public, anon, authenticated;
grant execute on function private.consume_dv_ai_assistant_quota(uuid, integer) to service_role;

-- Public PostgREST entry point is invoker-only and executable by service_role alone.
create or replace function public.consume_dv_ai_assistant_quota(
  p_user_id uuid,
  p_daily_limit integer default 15
)
returns table (allowed boolean, used integer, resets_at timestamptz)
language sql
security invoker
set search_path = ''
as $function$
  select * from private.consume_dv_ai_assistant_quota(p_user_id, p_daily_limit);
$function$;

revoke all on function public.consume_dv_ai_assistant_quota(uuid, integer) from public, anon, authenticated;
grant execute on function public.consume_dv_ai_assistant_quota(uuid, integer) to service_role;
