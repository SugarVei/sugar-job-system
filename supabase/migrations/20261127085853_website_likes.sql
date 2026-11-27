create table public.website_likes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  liked_at timestamptz not null default now()
);

alter table public.website_likes enable row level security;
revoke all on public.website_likes from public, anon, authenticated;
grant select on public.website_likes to authenticated;
create policy read_own_website_like on public.website_likes
  for select to authenticated using (user_id = (select auth.uid()));

-- Only the aggregate and the caller's own status are exposed through the RPC.
create schema sugar_appreciation;
revoke all on schema sugar_appreciation from public, anon, authenticated;
grant usage on schema sugar_appreciation to authenticated;

create function sugar_appreciation.like_state(add_like boolean)
returns table (total bigint, liked boolean, added boolean)
language plpgsql volatile security definer set search_path = ''
as $$
declare
  viewer uuid := auth.uid();
  inserted integer := 0;
begin
  if viewer is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Sign in to like this website' using errcode = '42501';
  end if;
  if add_like then
    insert into public.website_likes (user_id) values (viewer)
      on conflict (user_id) do nothing;
    get diagnostics inserted = row_count;
  end if;
  return query
    select count(*), coalesce(bool_or(l.user_id = viewer), false), inserted > 0
    from public.website_likes as l;
end;
$$;
revoke all on function sugar_appreciation.like_state(boolean) from public, anon, authenticated;
grant execute on function sugar_appreciation.like_state(boolean) to authenticated;

create function public.website_like_state(add_like boolean default false)
returns table (total bigint, liked boolean, added boolean)
language sql volatile security invoker set search_path = ''
as $$
  select * from sugar_appreciation.like_state(add_like);
$$;
revoke all on function public.website_like_state(boolean) from public, anon, authenticated;
grant execute on function public.website_like_state(boolean) to authenticated;
