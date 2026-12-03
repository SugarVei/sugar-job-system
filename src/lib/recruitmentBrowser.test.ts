import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compactCity, compactCohort, compactEducation, deadlineBadgeText, deadlineDisplay,
  extractRoleSummary, inSection, parsedDeadline, queryRecords, recordDateLabel,
  recordExportDate, safeSourceLink, sourceDateText, splitCardTokens,
  type RecruitmentRecord, type RecruitmentStatus,
} from './recruitmentBrowser';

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
test('reimported rows retain their original identity but use the new workbook date and column label',() => {
  const legacy: RecruitmentRecord = {...posting,id:'archive:20261104:internship:7'};
  const updated = {...legacy,fields:{...legacy.fields,sourceExportDate:'2026-12-01',sourceDateLabel:'更新时间'}};
  assert.equal(recordExportDate(legacy),'2026-11-04');
  assert.equal(recordDateLabel(legacy),'来源录入');
  assert.equal(recordExportDate(updated),'2026-12-01');
  assert.equal(recordDateLabel(updated),'来源更新');
  assert.equal(recordDateLabel({...updated,fields:{...updated.fields,sourceDateLabel:'录入日期'}}),'来源录入');
  assert.equal(recordExportDate(legacy, manual), '2026-12-01');
  assert.equal(recordExportDate(updated, {...manual, source_export_date: '2026-12-02'}), '2026-12-01');
});

test('extractRoleSummary splits by list separators, preserves slashes, and caps chips cleanly', () => {
  assert.deepEqual(splitCardTokens('机器视觉/AI算法类、Java开发、产品经理、Java开发'), [
    '机器视觉/AI算法类',
    'Java开发',
    '产品经理',
  ]);
  const singleShort = extractRoleSummary('机器视觉/AI算法类');
  assert.equal(singleShort.kind, 'chips');
  assert.deepEqual(singleShort.chips, ['机器视觉/AI算法类']);
  assert.equal(singleShort.overflowCount, 0);

  const singleLong = extractRoleSummary('光明食品集团2027届全球管培生及总部职能校招专场公告');
  assert.equal(singleLong.kind, 'text');
  assert.equal(singleLong.chips.length, 0);
  assert.equal(singleLong.overflowCount, 0);

  const threeShort = extractRoleSummary('财务管理、市场营销、人力资源、法务合规、供应链');
  assert.equal(threeShort.kind, 'chips');
  assert.deepEqual(threeShort.chips, ['财务管理', '市场营销', '人力资源']);
  assert.equal(threeShort.overflowCount, 2);

  const longFirstTwo = extractRoleSummary('财务管理与资金分析管培生岗位、市场营销策划、供应链管理、法务合规');
  assert.equal(longFirstTwo.kind, 'chips');
  assert.deepEqual(longFirstTwo.chips, ['财务管理与资金分析管培生岗位', '市场营销策划']);
  assert.equal(longFirstTwo.overflowCount, 2);
});

test('compactCity, compactEducation, and compactCohort compress dense metadata', () => {
  assert.equal(compactCity('上海、北京、上海'), '上海、北京');
  assert.equal(compactCity('上海、北京、广州、深圳、杭州'), '上海、北京 等 5 城');
  assert.equal(compactEducation('本科、硕士、博士'), '本科及以上');
  assert.equal(compactEducation('大专、本科、硕士'), '大专及以上');
  assert.equal(compactEducation('硕士、博士'), '硕博');
  assert.equal(compactEducation('本科/硕士/博士'), '本科及以上');
  assert.equal(compactEducation('本科'), '本科');
  assert.equal(compactCohort('2026、2027届'), '2026届、2027届');
  assert.equal(compactCohort('2025、2026、2027'), '2025届、2026届 等');
});

test('deadlineDisplay exposes semantic states while keeping legacy text and tone', () => {
  const dated = { ...posting, fields: { ...posting.fields, deadline: '2026-11-30' } };
  const urgent = deadlineDisplay(dated, Date.parse('2026-11-28T00:00:00Z'));
  assert.equal(urgent.state, 'urgent');
  assert.equal(urgent.tone, 'attention');
  assert.equal(deadlineBadgeText(dated, urgent), '即将截止 · 11-30');

  const open = deadlineDisplay(dated, Date.parse('2026-11-15T00:00:00Z'));
  assert.equal(open.state, 'open');
  assert.equal(open.tone, 'neutral');
  assert.equal(deadlineBadgeText(dated, open), '截止 11-30');

  const expired = deadlineDisplay(dated, Date.parse('2026-12-01T00:00:00Z'));
  assert.equal(expired.state, 'expired');
  assert.equal(expired.tone, 'neutral');
  assert.equal(deadlineBadgeText(dated, expired), '已截止 · 11-30');

  const openText = deadlineDisplay(posting, Date.now());
  assert.equal(openText.state, 'open');
  assert.equal(deadlineBadgeText(posting, openText), '尽快投递');

  const unknown = deadlineDisplay({ ...posting, fields: {} }, Date.now());
  assert.equal(unknown.state, 'neutral');
  assert.equal(unknown.text, '未注明截止时间');
  assert.equal(deadlineBadgeText({ ...posting, fields: {} }, unknown), '未注明');
});
