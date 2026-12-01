import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { kinds, publisher, publishKind } from './recruitment-publish.mjs';

const base = 'GtSLbyyR3aCENOsJYC6cdlsVnih';
const basePage = 'https://yal2at57cvq.feishu.cn/base/' + base;
const api = 'https://open.feishu.cn/open-apis';
export const tables = {
  campus: {id:'tblH4au5rnBcqHgJ', label:'26、27校招汇总表'},
  internship: {id:'tbl507pxNhre0z2l', label:'实习汇总表'},
  directory: {id:'tbllTNyaMiYmRlv4', label:'央国企&事业单位名录'},
};
const columnNames = {
  campus: {company:'公司名称',roles:'招聘岗位',city:'工作地点',education:'学历要求',cohort:'届次',batch:'批次',industry:'行业分类',nature:'企业性质',deadline:'截止时间',updatedDate:'更新时间',officialUrl:'公告链接',applyUrl:'投递链接',announcementSource:'公告来源'},
  internship: {company:'公司',roles:'岗位',city:'工作地点',education:'学历要求（供参考）',cohort:'届次',batch:'招聘类型',industry:'公司行业',nature:'企业性质',deadline:'截止日期',updatedDate:'录入日期',officialUrl:'公告链接',applyUrl:'投递链接'},
};
const delay = ms => new Promise(ready => setTimeout(ready, ms));
async function request(path, options = {}) {
  for (let attempt=0; attempt<3; attempt++) {
    let response;
    try { response = await fetch(api + path, {...options,signal:AbortSignal.timeout(30_000)}); }
    catch { if (attempt === 2) throw new Error('FEISHU_NETWORK'); }
    if (response && response.status !== 429 && response.status < 500) {
      let result;
      try { result=await response.json(); } catch { throw new Error('FEISHU_INVALID_RESPONSE'); }
      if (result.code !== 0 && result.code !== undefined) {
        const err = new Error('FEISHU_' + (Number.isInteger(result.code) ? result.code : 'REJECTED'));
        err.feishuCode = result.code; throw err;
      }
      if (!response.ok) throw new Error('FEISHU_HTTP_' + response.status);
      return result;
    }
    if (attempt < 2) await delay(Math.max(1000 * 2 ** attempt, Math.min(20_000, Number(response?.headers.get('retry-after') || 0) * 1000)));
  }
  throw new Error('FEISHU_RETRY_EXHAUSTED');
}
async function accessToken() {
  const {FEISHU_APP_ID:app_id,FEISHU_APP_SECRET:app_secret}=process.env;
  if (!app_id || !app_secret) throw new Error('FEISHU_APP_NOT_CONFIGURED');
  const result=await request('/auth/v3/tenant_access_token/internal',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({app_id,app_secret})});
  if (!result.tenant_access_token) throw new Error('FEISHU_AUTH_FAILED');
  return result.tenant_access_token;
}
export async function allPages(getPage, primaryKey) {
  const rows=[], ids=new Set(), cursors=new Set();
  let cursor='', total;
  for (;;) {
    const page=await getPage(cursor);
    if (!Array.isArray(page?.items) || typeof page.has_more !== 'boolean') throw new Error('INCOMPLETE_PAGE');
    if (Number.isInteger(page.total)) {
      if (total !== undefined && total !== page.total) throw new Error('SOURCE_CHANGED_DURING_READ');
      total=page.total;
    }
    for (const row of page.items) {
      const key=row[primaryKey];
      if (!key || ids.has(key)) throw new Error('DUPLICATE_OR_MISSING_SOURCE_ID');
      ids.add(key); rows.push(row);
    }
    if (!page.has_more) break;
    if (!page.items.length || !page.page_token || cursors.has(page.page_token) || rows.length>200_000) throw new Error('INCOMPLETE_PAGE');
    cursors.add(page.page_token); cursor=page.page_token;
  }
  if (!rows.length || (total !== undefined && total !== rows.length)) throw new Error('INCOMPLETE_SOURCE');
  return rows;
}
const privateText = /[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)(?:\+86[- ]?)?1[3-9]\d{9}(?!\d)/giu;
function safeText(value) {
  if (Array.isArray(value)) return value.map(safeText).filter(Boolean).join('、');
  const text = typeof value === 'object' && value ? (value.text ?? value.name) : value;
  return typeof text === 'string' || typeof text === 'number' ? String(text).trim().replace(privateText,'〔联系方式见公告〕') : '';
}
function urlValue(value) {
  const raw = typeof value === 'object' && value ? (value.link || value.url || value.text) : value;
  if (typeof raw !== 'string' || /\s/u.test(raw.trim())) return '';
  try {
    const u=new URL(raw.trim().replace(/^www\./iu,'https://www.'));
    if (!['https:','http:'].includes(u.protocol) || u.username || u.password ||
       [...u.searchParams.keys()].some(key=>/token|signature|ticket|secret|password|cookie|session|credential|^(?:key|auth)$/iu.test(key))) return '';
    return u.href;
  } catch { return ''; }
}
function dateValue(value, schema) {
  if (typeof value !== 'number' || ![5,1001,1002].includes(schema?.type)) return safeText(value);
  const date=new Date(value);
  if (!Number.isFinite(date.valueOf())) throw new Error('INVALID_DATE');
  if (/HH|hh|mm/u.test(schema.property?.date_formatter || '')) return date.toISOString();
  return new Date(value + 8*3600_000).toISOString().slice(0,10);
}
const sections = new Set(['国家公开招聘平台','央企名录','地方社保局（事业编公告）','行业招聘平台']);
const province=/^(?:北京|天津|河北|山西|内蒙古|辽宁|吉林|黑龙江|上海|江苏|浙江|安徽|福建|江西|山东|河南|湖北|湖南|广东|广西|海南|重庆|四川|贵州|云南|西藏|陕西|甘肃|青海|宁夏|新疆)(?:市|省|自治区)?$/u;
function directoryName(value) {
  return [...new Set(safeText(value).split(/\n+/u).map(line=>line.trim()).filter(Boolean))].join(' / ');
}
const platformName=/招聘(?:服务)?(?:平台|网)|人才服务网|人力资源|社会保障/u;
function directoryFields(f) {
  const cols=[['公司','链接'],['公司2','链接2'],...Array.from({length:8},(_,i)=>['字段 '+(2*i+1),'字段 '+(2*i+2)])];
  const result=[];
  for (const [field,linkField] of cols) {
    const company=directoryName(f[field]); const officialUrl=urlValue(f[linkField]);
    if (!company || sections.has(company) || /^[\s—–/-]+$/u.test(company) || urlValue(company)) continue;
    const inCompanyColumn = field==='公司' || field==='公司2';
    if (!officialUrl && !province.test(company) && !platformName.test(company) && !(inCompanyColumn && /公司$/u.test(company))) continue;
    result.push({slot:field,company,officialUrl});
  }
  // The industry-platform section has three non-adjacent name/link pairs. Recognize URLs on their own, never infer a unit from a URL.
  const other=[['链接2','字段 1'],['字段 4','字段 5']];
  for (const [field,link] of other) {
    const company=directoryName(f[field]), officialUrl=urlValue(f[link]);
    if (company && !urlValue(company) && (officialUrl || platformName.test(company)) && !result.some(r=>r.company===company)) result.push({slot:field,company,officialUrl});
  }
  return result;
}
export function mapRecords(kind, records, fieldDefs) {
  const source=tables[kind], schema=new Map(fieldDefs.map(f=>[f.field_name,f]));
  const required=kind==='directory' ? ['公司','链接','公司2','链接2'] : Object.values(columnNames[kind]);
  if (required.some(name=>!schema.has(name))) throw new Error('SOURCE_SCHEMA_CHANGED');
  return records.flatMap(({record_id,fields:f})=>{
    if (!/^rec[A-Za-z0-9]+$/u.test(record_id) || !f || typeof f!=='object') throw new Error('INVALID_SOURCE_RECORD');
    const id='feishu:'+source.id+':'+record_id;
    const sourceUrl=basePage+'?table='+source.id+'&record='+record_id;
    const common={sourceUrl,sourceLabel:'飞书 · '+source.label};
    if (kind==='directory') return directoryFields(f).map(({slot,...fields})=>{
      const fieldId=schema.get(slot)?.field_id;
      if (!fieldId || !/^fld[A-Za-z0-9]+$/u.test(fieldId)) throw new Error('INVALID_DIRECTORY_COLUMN');
      return {kind,id:id+':'+fieldId,fields:{...common,...fields}};
    });
    const fields={...common};
    for (const [key,col] of Object.entries(columnNames[kind])) {
      const value=key.endsWith('Url') ? urlValue(f[col]) : (key==='deadline'||key==='updatedDate') ? dateValue(f[col],schema.get(col)) : safeText(f[col]);
      if (value) fields[key]=value;
    }
    if (/^[（(]?必看[)）]?表格使用说明|筛选前必看使用说明/u.test(fields.company||'')) return [];
    if (!fields.company) {
      if (Object.keys(f).length===0) return [];
      throw new Error('COMPANY_FIELD_EMPTY');
    }
    return [{kind,id,fields}];
  });
}
export async function synchronize(kind, token, send) {
  const path='/bitable/v1/apps/'+base+'/tables/'+tables[kind].id;
  const get=async suffix=>(await request(path+suffix,{headers:{authorization:'Bearer '+(await token())}})).data;
  const readPages=(suffix,key)=>allPages(cursor=>get(suffix+'?page_size=100'+(cursor?'&page_token='+encodeURIComponent(cursor):'')),key);
  return publishKind({kind,send,read:async()=>{
    const schema=await readPages('/fields','field_id');
    const records=await readPages('/records','record_id'); // No view or filter: all pages of this table under the granted identity.
    return mapRecords(kind,records,schema);
  }, confirmDeleted: async missing=>{
    if (missing.length>200) throw new Error('REVIEW_LARGE_DISAPPEARANCE');
    const confirmed=[],checked=new Map();
    for (const id of missing) {
      const parts=id.split(':');
      if (parts[1]!==tables[kind].id) continue;
      if (!checked.has(parts[2])) {
        try { const body=await get('/records/'+encodeURIComponent(parts[2])); if (body?.record?.record_id!==parts[2]) throw new Error('UNEXPECTED_RECORD_RESPONSE'); checked.set(parts[2],false); }
        catch (error) { if (error.feishuCode!==1254043) throw error; checked.set(parts[2],true); }
      }
      if (checked.get(parts[2])) confirmed.push(id);
    }
    return confirmed;
  }});
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const send=await publisher();
  let pending;
  const token=()=>pending ||= accessToken();
  for (const kind of kinds) {
    try { console.log(JSON.stringify(await synchronize(kind,token,send))); }
    catch (error) { console.error(kind, /^[A-Z_0-9]{1,80}$/u.test(error.message)?error.message:'SYNC_FAILED'); process.exitCode=1; }
  }
}
