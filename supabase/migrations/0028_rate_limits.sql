-- Fixed-window rate limiting for API routes (lib/rate-limit.ts). Serverless
-- instances don't share memory, so the counter lives here and is bumped
-- atomically by rate_limit_hit(). Keys are "<route>:<hashed client IP>" — no
-- raw IPs are stored. service_role only (RLS on, no policies).

create table if not exists rate_limits (
  key          text primary key,
  window_start timestamptz not null,
  count        integer not null
);

alter table rate_limits enable row level security;

-- Counts one hit for p_key and returns true while it is within p_max hits per
-- p_window_seconds. Expired windows restart at 1. About 1 call in 100 also
-- clears rows idle for a day, so the table stays small without a cron.
create or replace function rate_limit_hit(p_key text, p_window_seconds integer, p_max integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  c integer;
begin
  insert into rate_limits as r (key, window_start, count)
  values (p_key, now(), 1)
  on conflict (key) do update set
    count = case when r.window_start < now() - make_interval(secs => p_window_seconds) then 1 else r.count + 1 end,
    window_start = case when r.window_start < now() - make_interval(secs => p_window_seconds) then now() else r.window_start end
  returning r.count into c;

  if random() < 0.01 then
    delete from rate_limits where window_start < now() - interval '1 day';
  end if;

  return c <= p_max;
end;
$$;

revoke execute on function rate_limit_hit(text, integer, integer) from public, anon, authenticated;
