create view public.feishu_recruitment_companies with (security_invoker=true) as
select fields->>'company' as company,count(*) as announcement_count,
count(*) filter(where kind='campus') as campus_count,count(*) filter(where kind='internship') as internship_count
from public.feishu_recruitment_records where not archived and kind in ('campus','internship')
group by fields->>'company';
revoke all on public.feishu_recruitment_companies from public, anon, authenticated;
grant select on public.feishu_recruitment_companies to authenticated, service_role;
