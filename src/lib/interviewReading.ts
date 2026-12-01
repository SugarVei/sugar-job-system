export type ExperienceCategory = 'common' | 'company';
export interface ExperienceArticle {
  id: string;
  category: ExperienceCategory;
  group: string;
  title: string;
  company?: string;
  role?: string;
  stage?: string;
  author?: string;
  sourceUrl?: string;
  interviewDate?: string;
  sourceModifiedAt?: string;
  documentModifiedAt?: string;
  summary?: string;
  intent: string;
  keyPoints: string[];
  answer: string;
  source: string;
}

export function readingUrl(value?: string) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
  } catch { /* An entry without a usable URL can still be read. */ }
  return undefined;
}

const beijingTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
});

export function readingDate(value?: string | null) {
  if (!value) return '';
  if (/^\d{4}-\d{2}-\d{2}$/u.test(value)) return value;
  if (!/T\d{2}:\d{2}/u.test(value) || !/(Z|[+-]\d{2}:?\d{2})$/iu.test(value)) return value;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? `${beijingTime.format(date)}（北京）` : '';
}

export function readMatches(row: ExperienceArticle, terms: string[]) {
  const content = [row.title, row.company, row.role, row.stage, row.group, row.author, row.source,
    row.intent, ...row.keyPoints, row.summary, row.answer].filter(Boolean).join(' ').toLocaleLowerCase();
  return terms.every(term => content.includes(term));
}

export function groupReadings(rows: ExperienceArticle[]) {
  const groups = new Map<string, ExperienceArticle[]>();
  for (const row of rows) {
    const group = row.group || (row.category === 'common' ? '通用问题' : '公司岗位面经');
    const members = groups.get(group);
    if (members) members.push(row);
    else groups.set(group, [row]);
  }
  return groups;
}
