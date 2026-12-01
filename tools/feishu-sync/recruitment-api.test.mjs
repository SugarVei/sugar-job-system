import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { allPages, mapRecords } from './recruitment-api.mjs';
import { publishKind } from './recruitment-publish.mjs';

test('reads every page; rejects broken and changing pagination, duplicate IDs and an empty source',async()=>{
  const one={items:[{id:'A'}],total:2,has_more:true,page_token:'next'};
  const two={items:[{id:'B'}],total:2,has_more:false};
  assert.deepEqual(await allPages(async c=>c?two:one,'id'),[{id:'A'},{id:'B'}]);
  await assert.rejects(allPages(async()=>({...one,page_token:''}),'id'),/INCOMPLETE_PAGE/);
  await assert.rejects(allPages(async c=>c?{...two,items:one.items}:one,'id'),/DUPLICATE/);
  await assert.rejects(allPages(async c=>c?{...two,total:3}:one,'id'),/SOURCE_CHANGED/);
  await assert.rejects(allPages(async()=>({items:[],total:0,has_more:false}),'id'),/INCOMPLETE_SOURCE/);
});

test('announcement identity is the table and source record; a directory row can contain two independent units',()=>{
  const columnNames=['公司','岗位','工作地点','学历要求（供参考）','届次','招聘类型','公司行业','企业性质','截止日期','录入日期','公告链接','投递链接'];
  const schema=columnNames.map((field_name,i)=>({field_name,field_id:'fld'+i,type:field_name==='录入日期'?5:1}));
  const fields={'公司':'隔离测试单位','招聘类型':'实习','企业性质':'国有企业','岗位':['岗位甲','岗位乙'],'截止日期':'尽快投递','录入日期':Date.UTC(2026,10,3,16),'公告链接':{link:'https://example.com/news'},'投递链接':'javascript:void(0)'};
  const rows=mapRecords('internship',[{record_id:'recABC1',fields},{record_id:'recABC2',fields:{...fields,'工作地点':'第二个城市'}}],schema);
  assert.equal(rows.length,2); assert.notEqual(rows[0].id,rows[1].id); assert.equal(rows[0].fields.roles,'岗位甲、岗位乙');
  assert.equal(rows[0].fields.updatedDate,'2026-11-04'); assert.equal(rows[0].fields.deadline,'尽快投递');
  assert.equal(rows[0].fields.nature,'国有企业'); assert.equal(rows[0].fields.applyUrl,undefined);
  assert.throws(()=>mapRecords('internship',[],schema.slice(1)),/SCHEMA_CHANGED/);
  const ds=['公司','链接','公司2','链接2'].map((field_name,i)=>({field_name,field_id:'fldDir'+i}));
  const dirs=mapRecords('directory',[{record_id:'recTEST',fields:{'公司':'单位甲','链接':'https://example.com/a','公司2':'单位乙','链接2':'https://example.com/b'}}],ds);
  assert.equal(dirs.length,2); assert.notEqual(dirs[0].id,dirs[1].id);
  assert.ok(dirs.every(row=>row.kind==='directory'&&!row.fields.roles&&!row.fields.deadline&&!row.fields.nature));
  const noUrl=mapRecords('directory',[{record_id:'recBare',fields:{'公司':'隔离测试有限公司','链接':'隔离测试有限公司','链接2':'隔离招聘平台'}}],ds);
  assert.deepEqual(noUrl.map(r=>r.fields.company),['隔离测试有限公司','隔离招聘平台']);
  assert.ok(noUrl.every(r=>!r.fields.officialUrl));
});

test('isolated PostgreSQL snapshots remain consistent across create, edit, overlap, duplicate, failure and verified deletion',async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec('create role anon; create role authenticated; create role service_role;');
  await db.exec(await readFile(new URL('../../supabase/migrations/20261201031242_feishu_recruitment_records.sql',import.meta.url),'utf8'));
  const send=async p=>(await db.query('select public.feishu_recruitment_write($1::jsonb) as data',[JSON.stringify(p)])).rows[0].data;
  const row=(id,role)=>({id:'feishu:tblTEST:rec'+id,kind:'internship',fields:{company:'隔离测试',roles:role,nature:'国有企业'}});
  let entries=[row('AAA','岗位一'),row('BBB','岗位二')];
  const sync=(read=async()=>entries,confirmDeleted=async()=>[])=>publishKind({kind:'internship',read,confirmDeleted,send});
  const visible=async()=>(await db.query('select id,fields from public.feishu_recruitment_records where not archived order by id')).rows;
  let start=performance.now(); let result=await sync(); assert.equal(result.added,2); assert.equal((await visible()).length,2);
  const createMs=performance.now()-start;
  result=await sync(); assert.equal(result.added,0); assert.equal(result.modified,0);
  entries=[row('AAA','修改后的岗位'),row('BBB','岗位二')];
  start=performance.now(); result=await sync(); assert.equal((await visible())[0].fields.roles,'修改后的岗位'); const editMs=performance.now()-start;
  assert.equal(result.modified,1);
  for (const read of [async()=>[],async()=>{throw new Error('FEISHU_PERMISSION');},async()=>allPages(async cursor=>{
    if (cursor) throw new Error('FEISHU_NETWORK'); return {items:[{id:'A'}],has_more:true,page_token:'n'};
  },'id')]) {
    await assert.rejects(sync(read)); assert.equal((await visible()).length,2);
  }
  const state=(await db.query("select status,last_success_at,revision from public.feishu_recruitment_status where kind='internship'")).rows[0];
  assert.equal(state.status,'error'); assert.ok(state.last_success_at); assert.equal(Number(state.revision),2);
  const lease=randomUUID(), stage={run:lease,kind:'internship'};
  await send({...stage,action:'begin'});
  await assert.rejects(send({run:randomUUID(),kind:'internship',action:'begin'}),/ACTIVE_RUN/);
  await send({...stage,action:'stage',rows:[entries[0]]});
  await assert.rejects(send({...stage,action:'finish',expected:2}),/INCOMPLETE_SNAPSHOT/);
  await send({...stage,action:'error',error:'INCOMPLETE_SNAPSHOT'});
  entries=[entries[0]]; result=await sync();assert.equal(result.archived,0); assert.equal((await visible()).length,2);
  result=await sync(undefined,async ids=>ids);assert.equal(result.archived,1);assert.equal((await visible()).length,1);
  assert.equal((await db.query('select count(*)::integer n from public.feishu_recruitment_records')).rows[0].n,2);
  t.diagnostic('Isolated local PostgreSQL: staged insert to visible '+createMs.toFixed(1)+' ms; edit to visible '+editMs.toFixed(1)+' ms.');
});
