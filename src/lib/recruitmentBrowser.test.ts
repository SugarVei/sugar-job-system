import assert from 'node:assert/strict';
import test from 'node:test';
import { deadlineDisplay, inSection, parsedDeadline, queryRecords, safeSourceLink, sourceDateText, type RecruitmentRecord } from './recruitmentBrowser';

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
