create table public.diary_platform_session_limits (
  platform_user_id uuid primary key,
  window_start timestamptz not null,
  attempts integer not null
);
alter table public.diary_platform_session_limits enable row level security;
revoke all on public.diary_platform_session_limits from anon, authenticated;
grant all on public.diary_platform_session_limits to service_role;
create function public.claim_diary_platform_session(platform_user_id uuid)
returns boolean language sql volatile security invoker set search_path = '' as $$
  insert into public.diary_platform_session_limits as limits values ($1, now(), 1)
  on conflict (platform_user_id) do update set
    window_start = case when limits.window_start < now() - interval '1 minute' then now() else limits.window_start end,
    attempts = case when limits.window_start < now() - interval '1 minute' then 1 else limits.attempts + 1 end
  returning attempts <= 5;
$$;
revoke all on function public.claim_diary_platform_session(uuid) from public, anon, authenticated;
grant execute on function public.claim_diary_platform_session(uuid) to service_role;
