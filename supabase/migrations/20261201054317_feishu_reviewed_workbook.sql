alter table public.feishu_recruitment_status
  add column source_export_date date,
  add column source_export_sha256 text check (source_export_sha256 ~ '^[0-9a-f]{64}$');

-- The ordinary API publisher records a new last_success_at only after a complete live read.
create function public.feishu_clear_export_on_api_success() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.last_success_at is not null and new.last_success_at is distinct from old.last_success_at then
    new.source_export_date := null;
    new.source_export_sha256 := null;
  end if;
  return new;
end;
$$;
revoke all on function public.feishu_clear_export_on_api_success() from public, anon, authenticated;
create trigger feishu_recruitment_live_source
before update of last_success_at on public.feishu_recruitment_status
for each row execute function public.feishu_clear_export_on_api_success();

-- Switch all three reviewed worksheets in one transaction. Each upload uses the existing
-- private stage and leases. An absent row moves to the archive only if its exact ID is
-- in the reviewed difference. Personal tables and official API records are outside this operation.
create function public.feishu_apply_workbook(exported_on date, workbook_sha text, manifest jsonb) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  k text; spec jsonb; upload_id uuid; desired integer; previous_count integer; staged_count integer;
  previous public.feishu_recruitment_status; run_info public.feishu_recruitment_runs;
  absent text[]; approved_absent text[]; added_count integer; changed_count integer; retired_count integer;
  result jsonb := '{}'::jsonb;
begin
  if exported_on is null or exported_on > (now() at time zone 'Asia/Shanghai')::date
      or workbook_sha is null or workbook_sha !~ '^[0-9a-f]{64}$'
      or jsonb_typeof(manifest) is distinct from 'object'
      or not (manifest ?& array['campus','internship','directory']) then
    raise exception 'INVALID_WORKBOOK_MANIFEST';
  end if;
  foreach k in array array['campus','directory','internship'] loop
    perform pg_advisory_xact_lock(hashtextextended('feishu-recruitment:' || k, 0));
    spec := manifest->k;
    upload_id := (spec->>'run')::uuid;
    desired := (spec->>'expected')::integer;
    if desired is null or desired <= 0 or jsonb_typeof(spec->'missingIds') is distinct from 'array' then
      raise exception 'INVALID_WORKBOOK_KIND';
    end if;
    select * into strict previous from public.feishu_recruitment_status where kind=k for update;
    select * into strict run_info from public.feishu_recruitment_runs where id=upload_id and kind=k for update;
    if not run_info.historical then raise exception 'INVALID_WORKBOOK_RUN'; end if;
    -- An interrupted response can be retried with the same three run IDs.
    if run_info.status='success' and previous.source_export_sha256=workbook_sha
        and previous.source_export_date=exported_on then
      result := result || jsonb_build_object(k,to_jsonb(run_info)); continue;
    end if;
    if run_info.status<>'running' or previous.last_success_at is not null
        or previous.source_export_date > exported_on
        or previous.revision is distinct from (spec->>'beforeRevision')::bigint then raise exception 'WORKBOOK_BASE_CHANGED'; end if;
    if exists(select 1 from public.feishu_recruitment_records c where c.kind=k and not c.archived and c.id not like 'archive:%') then
      raise exception 'OFFICIAL_FEED_PRESENT';
    end if;
    select count(*) into previous_count from public.feishu_recruitment_records c where c.kind=k and not c.archived;
    if previous_count is distinct from (spec->>'beforeCount')::integer then raise exception 'WORKBOOK_BASE_COUNT_CHANGED'; end if;
    select count(*) into staged_count from public.feishu_recruitment_stage s where s.run_id=upload_id;
    if staged_count<>desired or exists(select 1 from public.feishu_recruitment_stage s where s.run_id=upload_id and
        (s.fields->>'sourceExportDate' is distinct from to_char(exported_on,'YYYY-MM-DD')
        or s.id !~ ('^archive:[0-9]{8}:'||k||':[A-Za-z0-9:_-]+$'))) then raise exception 'INCOMPLETE_WORKBOOK_SHEET'; end if;
    if exists(select 1 from public.feishu_recruitment_stage s join public.feishu_recruitment_records c on s.id=c.id
        where s.run_id=upload_id and c.kind<>k) then raise exception 'SOURCE_KIND_CHANGED'; end if;
    select coalesce(array_agg(c.id order by c.id),array[]::text[]) into absent
      from public.feishu_recruitment_records c where c.kind=k and not c.archived
      and not exists(select 1 from public.feishu_recruitment_stage s where s.run_id=upload_id and s.id=c.id);
    select coalesce(array_agg(v order by v),array[]::text[]) into approved_absent from jsonb_array_elements_text(spec->'missingIds') as t(v);
    if absent is distinct from approved_absent then raise exception 'WORKBOOK_ARCHIVE_DIFF_CHANGED'; end if;
    select count(*) filter(where c.id is null), count(*) filter(where c.id is not null and (c.archived or c.fields is distinct from s.fields))
      into added_count, changed_count from public.feishu_recruitment_stage s left join public.feishu_recruitment_records c on c.id=s.id where s.run_id=upload_id;
    insert into public.feishu_recruitment_records as c(id,kind,fields)
      select s.id,k,s.fields from public.feishu_recruitment_stage s where s.run_id=upload_id
      on conflict(id) do update set fields=excluded.fields, archived=false where c.archived or c.fields is distinct from excluded.fields;
    update public.feishu_recruitment_records c set archived=true where c.kind=k and not c.archived and c.id=any(absent);
    get diagnostics retired_count=row_count;
    update public.feishu_recruitment_status set source_export_date=exported_on,source_export_sha256=workbook_sha,
      checked_at=now(),status='success',revision=revision+case when (added_count+changed_count+retired_count)>0
      or previous.source_export_sha256 is distinct from workbook_sha then 1 else 0 end where kind=k;
    update public.feishu_recruitment_runs set finished_at=now(),status='success',added=added_count,modified=changed_count,archived=retired_count
      where id=upload_id returning * into run_info;
    delete from public.feishu_recruitment_stage where feishu_recruitment_stage.run_id=run_info.id;
    result := result || jsonb_build_object(k,to_jsonb(run_info));
  end loop;
  return result;
end;
$$;
revoke all on function public.feishu_apply_workbook(date,text,jsonb) from public, anon, authenticated;
grant execute on function public.feishu_apply_workbook(date,text,jsonb) to service_role;
