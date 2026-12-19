import test from 'node:test';
import assert from 'node:assert/strict';
import { baseline } from './cloud-workbook.mjs';

const page = offset => ({
  total:501, revision:1, status:'error', sourceExportDate:'2026-12-01', workbookSha256:'c'.repeat(64),
  rows:Array.from({length:offset ? 1 : 500}, (_,i) => ({
    id:'archive:20261201:campus:' + (offset+i),kind:'campus',fields:{company:'示例公司'},
  })),
});

test('reads archived Excel snapshots after a failing API attempt without skipping the last page', async () => {
  const offsets = [];
  const result = await baseline(async request => {
    assert.equal(request.action,'workbook_baseline');
    offsets.push(request.offset);
    return page(request.offset);
  },'campus');
  assert.deepEqual(offsets,[0,500]);
  assert.equal(result.rows.length,501);
  assert.equal(result.rows[500].id,'archive:20261201:campus:500');
});

test('rejects page gaps, mixed revisions and duplicates before staging', async () => {
  for (const change of [{revision:2},{total:502},{rows:[]},{workbookSha256:'x'},{rows:[page(0).rows[0]]}]) {
    await assert.rejects(baseline(async ({offset}) => offset ? {...page(offset),...change} : page(0),'campus'), /BASELINE/);
  }
});
