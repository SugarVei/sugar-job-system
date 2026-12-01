create or replace view public.feishu_recruitment_companies with (security_invoker=true) as
select fields->>'company' as company,count(*) as announcement_count,
count(*) filter(where kind='campus') as campus_count,
count(*) filter(where kind='internship' or fields->>'batch' like '%实习%') as internship_count
from public.feishu_recruitment_records where not archived and kind in ('campus','internship')
group by fields->>'company';
