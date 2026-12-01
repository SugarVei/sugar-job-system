import assert from 'node:assert/strict';
import test from 'node:test';
import { deadlineDisplay, inSection, parsedDeadline, queryRecords, recordDateLabel, recordExportDate, recruitmentFailureLabel, recruitmentSourceSummary, safeSourceLink, sourceDateText, type RecruitmentRecord, type RecruitmentStatus } from './recruitmentBrowser';

const posting: RecruitmentRecord = {
  id: 'feishu:tbl-test:rec-a',
  kind: 'internship',
  fields: { company:'测试单位', roles:'运营实习', nature:'央国企', city:'北京、成都', education:'本科、硕士', batch:'日常实习', deadline:'尽快投递' },
};
test('a state-owned internship is the same record across both views',() => {
  assert.equal(inSection(posting,'internships',false),true);
  assert.equal(inSection(posting,'public-sector',false),true);
  assert.equal(inSection(posting,'public-sector',true),false);
  assert.equal(inSection({...posting,fields:{company:'某国有资产研究机构',nature:'民企'}},'public-sector',false),false);
});
test('directory entries are never silently promoted to announcements',() => {
  const unit:RecruitmentRecord={id:'unit',kind:'directory',fields:{company:'区域事业单位招聘平台',nature:'事业单位'}};
  assert.equal(inSection(unit,'public-sector',false),false);
  assert.equal(inSection(unit,'public-sector',true),true);
  assert.equal(deadlineDisplay(unit,0).text,'单位资料');
});
test('search and independent filters preserve similarly named announcements',() => {
  const second={...posting,id:'other',fields:{...posting.fields,city:'广州'}};
  assert.equal(queryRecords([posting,second],'运营',{},'latest').length,2);
  assert.deepEqual(queryRecords([posting,second],'测试',{city:'成都',education:'本科'},'latest').map(r=>r.id),[posting.id]);
});
test('only definite source deadlines expire, on their Beijing date or exact time',() => {
  const date={...posting,fields:{...posting.fields,deadline:'2026-11-30'}};
  assert.match(deadlineDisplay(date,Date.parse('2026-11-30T15:59:59Z')).text,/即将截止/);
  assert.match(deadlineDisplay(date,Date.parse('2026-11-30T16:00:00Z')).text,/已截止/);
  assert.equal(sourceDateText(date.fields.deadline),'2026-11-30');
  assert.equal(parsedDeadline('2026-02-30'),null);
  assert.equal(parsedDeadline('2026-11-30 12:10')?.instant,Date.parse('2026-11-30T04:10Z'));
  assert.equal(deadlineDisplay(posting,Date.now()).text,'尽快投递');
  assert.equal(deadlineDisplay({...posting,fields:{}},Date.now()).text,'未注明截止时间');
  assert.equal(deadlineDisplay({...posting,fields:{deadline:'长期招聘'}},Date.now()).text,'长期招聘');
});
test('unknown deadlines sort after concrete dates and unsafe source links stay plain text',() => {
  const dated={...posting,id:'dated',fields:{...posting.fields,deadline:'2026-06-01'}};
  assert.deepEqual(queryRecords([posting,dated],'',{},'deadline').map(r=>r.id),['dated',posting.id]);
  for(const candidate of ['javascript:alert(1)','https://user:pass@example.org/','https://example.org/?auth_token=private']) assert.equal(safeSourceLink(candidate),undefined);
  assert.equal(safeSourceLink('https://example.org/jobs'),'https://example.org/jobs');
});

const manual: RecruitmentStatus = {kind:'internship',status:'error',revision:3,last_success_at:'2026-10-01T00:00:00Z',checked_at:'2026-12-02T00:00:00Z',source_export_date:'2026-12-01'};
const api: RecruitmentStatus = {...manual,kind:'campus',status:'success',source_export_date:null,last_success_at:'2026-12-02T01:00:00Z'};
test('source summaries distinguish manual snapshots from official updates, including mixed and failed checks',() => {
  const summary = recruitmentSourceSummary([manual,api]);
  assert.match(summary,/实习：飞书工作簿 · 手动导入 · 导出于 2026-12-01/);
  assert.match(summary,/校招：飞书 API · 最近同步 2026\/12\/02 09:00/);
  assert.doesNotMatch(summary,/10.01/);
  assert.equal(recruitmentFailureLabel([manual,api]),'实习更新暂不可用');
  assert.equal(recruitmentSourceSummary([manual,{...manual,kind:'campus'}]),'飞书工作簿 · 手动导入 · 导出于 2026-12-01');
  assert.match(recruitmentSourceSummary([{...manual,source_export_date:undefined,last_success_at:null}]),/导出日期未记录/);
});
test('reimported rows retain their original identity but use the new workbook date and column label',() => {
  const legacy: RecruitmentRecord = {...posting,id:'archive:20261104:internship:7'};
  const updated = {...legacy,fields:{...legacy.fields,sourceExportDate:'2026-12-01',sourceDateLabel:'更新时间'}};
  assert.equal(recordExportDate(legacy),'2026-11-04');
  assert.equal(recordDateLabel(legacy),'来源录入');
  assert.equal(recordExportDate(updated),'2026-12-01');
  assert.equal(recordDateLabel(updated),'来源更新');
  assert.equal(recordDateLabel({...updated,fields:{...updated.fields,sourceDateLabel:'录入日期'}}),'来源录入');
  assert.match(recruitmentSourceSummary([manual,api],[updated,{...posting,kind:'campus'}]),/实习：飞书工作簿.*2026-12-01.*校招：飞书 API/);
  assert.match(recruitmentSourceSummary([],[{...legacy,id:'archive:internship-audit-202608:旧资料'}]),/站内 2026 年 8 月存档/);
});
