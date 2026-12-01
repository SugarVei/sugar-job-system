create table public.feishu_recruitment_records (
  id text primary key, kind text not null check (kind in ('campus','internship','directory')),
  fields jsonb not null, archived boolean not null default false
);
create index feishu_recruitment_active on public.feishu_recruitment_records(kind, id) where not archived;
create table public.feishu_recruitment_status (
  kind text primary key, status text not null, last_success_at timestamptz, checked_at timestamptz not null,
  revision bigint not null default 0
);
create table public.feishu_recruitment_runs (
  id uuid primary key, kind text not null, historical boolean not null, started_at timestamptz not null default now(),
  finished_at timestamptz, status text not null default 'running', added integer default 0, modified integer default 0,
  archived integer default 0, error_code text
);
create table public.feishu_recruitment_stage (
  run_id uuid references public.feishu_recruitment_runs(id), id text not null, fields jsonb not null,
  primary key (run_id,id)
);
alter table public.feishu_recruitment_records enable row level security;
alter table public.feishu_recruitment_status enable row level security;
alter table public.feishu_recruitment_runs enable row level security;
alter table public.feishu_recruitment_stage enable row level security;
revoke all on public.feishu_recruitment_records, public.feishu_recruitment_status,
  public.feishu_recruitment_runs, public.feishu_recruitment_stage from public, anon, authenticated;
grant select on public.feishu_recruitment_records, public.feishu_recruitment_status to authenticated;
grant all on public.feishu_recruitment_records, public.feishu_recruitment_status,
  public.feishu_recruitment_runs, public.feishu_recruitment_stage to service_role;
create policy authenticated_read_shared_recruitment on public.feishu_recruitment_records for select to authenticated using (not archived);
create policy authenticated_read_shared_status on public.feishu_recruitment_status for select to authenticated using (true);

create function public.feishu_recruitment_write(p jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  k text := p->>'kind'; a text := p->>'action'; r uuid := (p->>'run')::uuid;
  oldrun public.feishu_recruitment_runs; historical boolean := coalesce((p->>'historical')::boolean,false);
  n integer; adds integer; mods integer; archives integer; expected integer; current_active integer;
  error_summary text; candidates jsonb;
begin
  if k is null or k not in ('campus','internship','directory') or r is null then raise exception 'INVALID_RUN'; end if;
  perform pg_advisory_xact_lock(hashtextextended('feishu-recruitment:' || k, 0));
  if a = 'begin' then
    -- An abandoned upload is private; after one hour release its lease and remove partial content.
    update public.feishu_recruitment_runs set status='error',error_code='INTERRUPTED',finished_at=now()
      where kind=k and status='running' and started_at < now()-interval '1 hour';
    delete from public.feishu_recruitment_stage s using public.feishu_recruitment_runs h where s.run_id=h.id and h.kind=k and h.status='error';
    if exists(select 1 from public.feishu_recruitment_runs where kind=k and id<>r and status='running') then raise exception 'ACTIVE_RUN'; end if;
    if historical and exists(select 1 from public.feishu_recruitment_status where kind=k and last_success_at is not null) then raise exception 'HISTORICAL_AFTER_LIVE'; end if;
    insert into public.feishu_recruitment_runs(id,kind,historical) values(r,k,historical) on conflict do nothing;
    return jsonb_build_object('ok',true);
  end if;
  select * into oldrun from public.feishu_recruitment_runs where id=r and kind=k;
  if not found then raise exception 'UNKNOWN_RUN'; end if;
  if a in ('finish','error') and oldrun.status in ('success','error') then return to_jsonb(oldrun); end if;
  if oldrun.status<>'running' then raise exception 'RUN_CLOSED'; end if;
  if a='error' then
    error_summary:=substring(p->>'error' from '^[A-Z0-9_]{1,80}$');
    update public.feishu_recruitment_runs set status='error',finished_at=now(),error_code=coalesce(error_summary,'SYNC_FAILED') where id=r;
    delete from public.feishu_recruitment_stage where run_id=r;
    insert into public.feishu_recruitment_status(kind,status,checked_at) values(k,'error',now())
    on conflict(kind) do update set status='error',checked_at=excluded.checked_at;
    return jsonb_build_object('ok',true);
  end if;
  if a='stage' then
    if jsonb_typeof(p->'rows') is distinct from 'array' or jsonb_array_length(p->'rows') not between 1 and 400 then raise exception 'INVALID_PAGE'; end if;
    if exists(select 1 from jsonb_array_elements(p->'rows') e where
        jsonb_typeof(e->'fields') is distinct from 'object' or nullif(trim(e->'fields'->>'company'),'') is null
        or (e->>'id') is null or not (case when oldrun.historical then (e->>'id') ~ ('^archive:[0-9]{8}:'||k||':[A-Za-z0-9:_-]+$')
        else (e->>'id') ~ '^feishu:tbl[A-Za-z0-9]+:rec[A-Za-z0-9]+(:[A-Za-z0-9_-]+)?$' end)) then raise exception 'INVALID_RECORD'; end if;
    insert into public.feishu_recruitment_stage(run_id,id,fields)
    select r,e->>'id',e->'fields' from jsonb_array_elements(p->'rows') e
    on conflict(run_id,id) do update set fields=excluded.fields;
    return jsonb_build_object('ok',true);
  end if;
  if a='missing' then
    select coalesce(jsonb_agg(c.id),'[]'::jsonb) into candidates from public.feishu_recruitment_records c
      where c.kind=k and not c.archived and c.id like 'feishu:%' and not exists(select 1 from public.feishu_recruitment_stage s where s.run_id=r and s.id=c.id);
    return jsonb_build_object('ids',candidates);
  end if;
  if a<>'finish' then raise exception 'UNKNOWN_ACTION'; end if;
  expected:=(p->>'expected')::integer;
  select count(*) into n from public.feishu_recruitment_stage where run_id=r;
  if n=0 or expected is null or n<>expected then raise exception 'INCOMPLETE_SNAPSHOT'; end if;
  select count(*) into current_active from public.feishu_recruitment_records where kind=k and not archived;
  if current_active>25 and n<0.7*current_active then raise exception 'SUSPICIOUS_ROW_DROP'; end if;
  if exists(select 1 from public.feishu_recruitment_stage s join public.feishu_recruitment_records c on c.id=s.id where s.run_id=r and c.kind<>k) then raise exception 'SOURCE_KIND_CHANGED'; end if;
  select count(*) filter(where c.id is null),count(*) filter(where c.id is not null and (c.archived or c.fields is distinct from s.fields))
  into adds,mods from public.feishu_recruitment_stage s left join public.feishu_recruitment_records c on c.id=s.id where s.run_id=r;
  insert into public.feishu_recruitment_records(id,kind,fields)
    select id,k,fields from public.feishu_recruitment_stage where run_id=r
    on conflict(id) do update set fields=excluded.fields,archived=false
      where public.feishu_recruitment_records.archived or public.feishu_recruitment_records.fields is distinct from excluded.fields;
  update public.feishu_recruitment_records c set archived=true where c.kind=k and not c.archived
    and not oldrun.historical and not exists(select 1 from public.feishu_recruitment_stage s where s.run_id=r and s.id=c.id)
    and (c.id like 'archive:%' or c.id in (select jsonb_array_elements_text(coalesce(p->'confirmedDeleted','[]'::jsonb))));
  get diagnostics archives=row_count;
  update public.feishu_recruitment_runs set status='success',finished_at=now(),added=adds,modified=mods,archived=archives where id=r returning * into oldrun;
  insert into public.feishu_recruitment_status(kind,status,checked_at,last_success_at,revision)
  values(k,'success',now(),case when not oldrun.historical then now() end,1)
  on conflict(kind) do update set status=excluded.status,checked_at=excluded.checked_at,last_success_at=coalesce(excluded.last_success_at,public.feishu_recruitment_status.last_success_at),
  revision=public.feishu_recruitment_status.revision + case when adds+mods+archives>0 then 1 else 0 end;
  delete from public.feishu_recruitment_stage where run_id=r;
  return to_jsonb(oldrun);
end;
$$;
revoke all on function public.feishu_recruitment_write(jsonb) from public, anon, authenticated;
grant execute on function public.feishu_recruitment_write(jsonb) to service_role;
