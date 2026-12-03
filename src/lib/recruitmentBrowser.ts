export type RecruitmentKind = 'campus' | 'internship' | 'directory';
export type RecruitmentSection = 'directory' | 'campus' | 'internships' | 'public-sector';
export type RecruitmentFields = Partial<Record<
  'company' | 'title' | 'roles' | 'city' | 'education' | 'cohort' | 'industry' | 'nature' | 'batch' |
  'deadline' | 'updatedDate' | 'sourceUrl' | 'applyUrl' | 'officialUrl' | 'sourceLabel' | 'sourceExportDate' | 'sourceDateLabel' |
  'recordType' | 'salary' | 'daysPerWeek' | 'startDate' | 'conversion' | 'sourceNote' | 'checkedDate' | 'linkState', string
>>;
export interface RecruitmentRecord { id: string; kind: RecruitmentKind; fields: RecruitmentFields }
export interface RecruitmentStatus { kind: RecruitmentKind; status: 'success' | 'error'; last_success_at: string | null; checked_at: string; revision: string | number | null; source_export_date?: string | null }
export const filters = { city: '城市', education: '学历', cohort: '届次', industry: '行业', nature: '企业性质', batch: '批次' } as const;
export type Facet = keyof typeof filters;
export type Selection = Partial<Record<Facet, string>>;
const collator = new Intl.Collator('zh-Hans-CN', { numeric: true });

export function safeSourceLink(raw: string | undefined) {
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return undefined;
    for (const key of url.searchParams.keys()) {
      if (/^(?:access_token|auth_token|secret_key|pass_ticket|sessionid|poc_token|wechat_signature|xsec_token|token)$/i.test(key)) return undefined;
    }
    return url.href;
  } catch { return undefined; }
}

export function facetValues(record: RecruitmentRecord, key: Facet) {
  const value = record.fields[key] || '';
  if (key === 'industry') return value ? [value] : [];
  return [...new Set(value.split(/[、，,；;\n]+/u).map(part => {
    const clean = part.trim();
    return key === 'cohort' && /^20\d{2}届?$/.test(clean) ? clean.substring(0,4) + '届' : clean;
  }).filter(Boolean))];
}

const publicNatures = new Set(['央企','央国企','国企','中央企业','中央国有企业','国有企业','国有独资','国有独资企业','地方国企','地方国有企业','事业单位','中央直属事业单位','国有控股企业','国有控股','国有控股公司']);
export function inSection(record: RecruitmentRecord, section: Exclude<RecruitmentSection,'directory'>, directory: boolean) {
  if (section === 'campus') return record.kind === 'campus';
  if (section === 'internships') return record.kind === 'internship' || (record.kind !== 'directory' || record.fields.recordType === 'announcement') && facetValues(record,'batch').some(batch => batch.includes('实习'));
  if (directory) return record.kind === 'directory' && record.fields.recordType !== 'announcement';
  if (record.kind === 'directory') return record.fields.recordType === 'announcement';
  return facetValues(record,'nature').some(value => publicNatures.has(value));
}

export const beijingDateTime = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23' });
function workbookDate(value?: string | null) {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
}
export function recordExportDate(row: RecruitmentRecord, status?: RecruitmentStatus) {
  const date = workbookDate(row.fields.sourceExportDate);
  if (date) return date;
  // IDs survive later imports. Only the original November workbook lacked date metadata.
  if (row.id.startsWith('archive:20261104:')) return workbookDate(status?.source_export_date) || '2026-11-04';
  if (/^archive:\d{8}:/.test(row.id)) return workbookDate(status?.source_export_date);
}
export function recordDateLabel(row: RecruitmentRecord) {
  const label = row.fields.sourceDateLabel || '';
  if (label.includes('录入')) return '来源录入';
  if (label.includes('更新')) return '来源更新';
  return row.id.startsWith('archive:20261104:internship:') && !row.fields.sourceExportDate ? '来源录入' : '来源更新';
}
const DAY = 86400000;
export function parsedDeadline(raw?: string) {
  const value = raw?.trim();
  if (!value) return null;
  const date = /^(\d{4})[-./年](\d{1,2})[-./月](\d{1,2})日?(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(Z|[+-]\d{2}:?\d{2})?)?$/.exec(value);
  if (!date) return null;
  const [,year,month,day,hour,minute,second,zone] = date;
  const dayKey = [year,month.padStart(2,'0'),day.padStart(2,'0')].join('-');
  const dayMs = Date.parse(dayKey+'T00:00:00Z');
  if (!Number.isFinite(dayMs) || new Date(dayMs).toISOString().slice(0,10) !== dayKey) return null;
  const instant = hour ? Date.parse(dayKey+'T'+hour.padStart(2,'0')+':'+minute+':'+(second || '00')+(zone || '+08:00'))
    : Date.parse(dayKey+'T00:00:00+08:00') + DAY - 1;
  return Number.isFinite(instant) ? { instant, dayKey, timed: Boolean(hour) } : null;
}

export function sourceDateText(raw?: string) {
  const parsed = parsedDeadline(raw);
  if (!parsed) return raw;
  return parsed.timed ? beijingDateTime.format(new Date(parsed.instant))+'（北京时间）' : parsed.dayKey;
}

export function splitCardTokens(raw?: string): string[] {
  if (!raw) return [];
  return [...new Set(raw.split(/[、，,；;\n]+/u).map(part => part.trim()).filter(Boolean))];
}

export interface RoleSummary {
  kind: 'none' | 'chips' | 'text';
  chips: string[];
  overflowCount: number;
  text: string;
  fullText: string;
}

export function extractRoleSummary(raw?: string): RoleSummary {
  const tokens = splitCardTokens(raw);
  if (!tokens.length) return { kind: 'none', chips: [], overflowCount: 0, text: '', fullText: '' };
  if (tokens.length === 1 && Array.from(tokens[0]).length > 16) {
    return { kind: 'text', chips: [], overflowCount: 0, text: tokens[0], fullText: tokens[0] };
  }
  const maxChips = tokens.slice(0, 2).some(token => Array.from(token).length > 12) ? 2 : 3;
  const chips = tokens.slice(0, maxChips);
  return {
    kind: 'chips',
    chips,
    overflowCount: Math.max(0, tokens.length - chips.length),
    text: '',
    fullText: tokens.join('、'),
  };
}

export function compactCity(raw?: string): string {
  const cities = splitCardTokens(raw);
  if (!cities.length) return '';
  if (cities.length <= 2) return cities.join('、');
  return `${cities[0]}、${cities[1]} 等 ${cities.length} 城`;
}

const eduKeyword = /^(?:大专|专科|本科|硕士|研究生|博士|不限|中专|高中)$/u;
export function compactEducation(raw?: string): string {
  let tokens = splitCardTokens(raw);
  if (!tokens.length) return '';
  if (tokens.length === 1 && tokens[0].includes('/')) {
    const slashParts = tokens[0].split('/').map(p => p.trim()).filter(Boolean);
    if (slashParts.length > 1 && slashParts.every(part => eduKeyword.test(part))) {
      tokens = [...new Set(slashParts)];
    }
  }
  const hasCollege = tokens.some(t => /^(?:大专|专科)$/u.test(t));
  const hasBachelor = tokens.some(t => /^本科$/u.test(t));
  const hasMaster = tokens.some(t => /^(?:硕士|研究生)$/u.test(t));
  const hasDoctor = tokens.some(t => /^博士$/u.test(t));
  if (hasCollege && hasBachelor) return '大专及以上';
  if (!hasCollege && hasBachelor && (hasMaster || hasDoctor)) return '本科及以上';
  if (!hasCollege && !hasBachelor && hasMaster && hasDoctor) return '硕博';
  return tokens.slice(0, 2).join('/');
}

export function compactCohort(raw?: string): string {
  const tokens = splitCardTokens(raw).map(part => (/^20\d{2}届?$/u.test(part) ? part.substring(0, 4) + '届' : part));
  const unique = [...new Set(tokens)];
  if (!unique.length) return '';
  if (unique.length <= 2) return unique.join('、');
  return `${unique[0]}、${unique[1]} 等`;
}

export type DeadlineState = 'open' | 'urgent' | 'expired' | 'neutral';
export interface DeadlinePresentation {
  text: string;
  tone: 'neutral' | 'attention';
  state: DeadlineState;
}

export function deadlineDisplay(record: RecruitmentRecord, now: number): DeadlinePresentation {
  if (record.kind === 'directory' && record.fields.recordType !== 'announcement') return { text:'单位资料', tone:'neutral', state:'neutral' };
  if (record.fields.recordType === 'historical-lead') return { text:'历史核查 · 当前状态待确认', tone:'neutral', state:'neutral' };
  const raw = record.fields.deadline;
  const parsed = parsedDeadline(raw);
  if (!parsed) {
    const clean = raw?.trim();
    const isOpen = Boolean(clean && /(?:尽快|长期|常年|招满|滚动|持续|随时|热招|正常|开放|进行中)/u.test(clean));
    return { text: clean || '未注明截止时间', tone: 'neutral', state: isOpen ? 'open' : 'neutral' };
  }
  if (parsed.instant < now) return { text:'已截止 · '+sourceDateText(raw), tone:'neutral', state:'expired' };
  if (parsed.instant - now < 7*DAY) return { text:'即将截止 · '+sourceDateText(raw), tone:'attention', state:'urgent' };
  return { text:'截止 '+sourceDateText(raw), tone:'neutral', state:'open' };
}

export function deadlineBadgeText(record: RecruitmentRecord, status: DeadlinePresentation): string {
  if (record.kind === 'directory' && record.fields.recordType !== 'announcement') return '单位资料';
  if (record.fields.recordType === 'historical-lead') return '状态待确认';
  const parsed = parsedDeadline(record.fields.deadline);
  if (parsed) {
    const shortDate = parsed.dayKey.slice(5);
    if (status.state === 'expired') return `已截止 · ${shortDate}`;
    if (status.state === 'urgent') return `即将截止 · ${shortDate}`;
    return `截止 ${shortDate}`;
  }
  if (status.text === '未注明截止时间') return '未注明';
  return status.text;
}

export function queryRecords(rows: RecruitmentRecord[], query: string, selected: Selection, sort: string) {
  const q = query.trim().toLocaleLowerCase('zh-CN');
  const matches = rows.filter(r => (!q || [r.fields.company,r.fields.roles,r.fields.title,r.fields.city,r.fields.nature,r.fields.sourceNote].some(field=>field?.toLocaleLowerCase('zh-CN').includes(q))) &&
    Object.entries(selected).every(([key,value]) => !value || facetValues(r,key as Facet).includes(value)));
  const ranks = new Map(matches.map(row => [row.id, parsedDeadline(sort === 'deadline' ? row.fields.deadline : row.fields.updatedDate || row.fields.checkedDate)?.instant]));
  return matches.sort((a,b) => {
    if (sort !== 'name') {
      const left = ranks.get(a.id), right = ranks.get(b.id);
      if (left !== undefined && right !== undefined && left !== right) return sort === 'deadline' ? left-right : right-left;
      if (left === undefined && right !== undefined) return 1;
      if (right === undefined && left !== undefined) return -1;
    }
    return collator.compare(a.fields.company || a.fields.title || '',b.fields.company || b.fields.title || '') || collator.compare(a.id,b.id);
  });
}
