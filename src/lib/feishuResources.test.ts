import test from 'node:test';
import assert from 'node:assert/strict';
import { parseExperienceBlocks, parseQuestionBlocks, validateSourceExperiences } from './feishuResources';

const blocks = [
  { order: 2, recordId: 'headingA', type: 'heading2', text: '面经分享·美团 产品运营一面\u200b' },
  { order: 3, recordId: 'bodyAAAA', type: 'text', text: '自我介绍\u200b' },
  { order: 4, recordId: 'bodyBBBB', type: 'text', text: '说明项目中的具体职责' },
  { order: 5, recordId: 'headingB', type: 'heading2', text: '网易互娱游戏生态运营hr面' },
  { order: 6, recordId: 'bodyCCCC', type: 'text', text: '为什么选择这个岗位？' },
];
test('extracts source bodies in document order without table-of-contents duplicates', () => {
  const result = parseExperienceBlocks([...blocks].reverse());
  assert.equal(result.length, 2);
  assert.equal(result[0].company, '美团');
  assert.equal(result[0].answer, '自我介绍\n\n说明项目中的具体职责');
  assert.equal(result[1].title, '网易互娱游戏生态运营hr面');
  assert.equal(result[1].company, '网易互娱');
});
test('source record IDs survive text edits and distinguish interviews with identical titles', () => {
  const before = parseExperienceBlocks(blocks);
  const after = parseExperienceBlocks(blocks.map((b) => b.order === 3 ? { ...b, text: '补充了面试问题' } : b));
  assert.equal(after[0].id, before[0].id);
  assert.notEqual(after[0].answer, before[0].answer);
});
test('separates a company name from an unspaced company and role heading', () => {
  const result = parseExperienceBlocks([{ ...blocks[0], text: '面经分享·腾讯IEG消费互联网营销一面二面' }, blocks[1]]);
  assert.equal(result[0].company, '腾讯');
  assert.equal(result[0].role, 'IEG消费互联网营销');
  assert.equal(result[0].stage, '一面二面');
});
test('rejects empty, partial and duplicate-ID snapshots', () => {
  assert.throws(() => parseExperienceBlocks([blocks[0]]), /INVALID_EXPERIENCE_BODY/u);
  assert.throws(() => validateSourceExperiences([]), /INVALID_EXPERIENCE_COUNT/u);
  const article = parseExperienceBlocks(blocks)[0];
  assert.throws(() => validateSourceExperiences([article, article]), /INVALID_EXPERIENCE_BODY/u);
});
test('matching titles from separate blocks keep their IDs and bodies, and unknown companies stay unclassified', () => {
  const [first, second] = parseExperienceBlocks([
    { ...blocks[0], text: '未识别品牌运营一面' }, blocks[1], { ...blocks[3], text: '未识别品牌运营一面' }, blocks[4],
  ]);
  assert.equal(first.title, second.title);
  assert.notEqual(first.id, second.id);
  assert.notEqual(first.answer, second.answer);
  assert.equal(first.company, '');
  assert.equal(first.role, '');
});
test('questions keep source sections, group, reference text and link-only entries', () => {
  const question = { order: 2, recordId: 'commonFirst', type: 'heading3', text: '1. 如何准备面试？' };
  const body = { order: 3, recordId: 'commonBody', type: 'text', text: '面试官考查意图：了解思路\n回答思路要点：说明实例\n参考答案：示例建议' };
  const rows = parseQuestionBlocks([
    { order: 1, recordId: 'commonGroup', type: 'heading2', text: '📚 学习成长类' },
    question, body, { ...question, order: 4, recordId: 'commonSecond', links: ['https://example.com/interview'] },
  ], '校招面试通用常见问题');
  assert.equal(rows[0].group, '学习成长类');
  assert.equal(rows[0].intent, '了解思路');
  assert.deepEqual(rows[0].keyPoints, ['说明实例']);
  assert.equal(rows[0].answer, '示例建议');
  assert.equal(rows[1].sourceUrl, 'https://example.com/interview');
  assert.equal(rows[1].answer, '');
  assert.throws(() => parseQuestionBlocks([question], '问题'), /INVALID_EXPERIENCE_BODY/u);
});
