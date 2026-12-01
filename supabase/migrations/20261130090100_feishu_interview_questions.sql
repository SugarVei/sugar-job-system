-- Keep existing signed resources and their last successful contents intact.
alter table public.feishu_sync_resources
  drop constraint if exists feishu_sync_resources_resource_id_check,
  add constraint feishu_sync_resources_resource_id_check
    check (resource_id in ('company-catalog', 'interview-experiences', 'interview-questions'));
