import type { ExperienceArticle } from './interviewReading';
import { readingUrl } from './interviewReading';

export const FEISHU_BASE_URL = 'https://yal2at57cvq.feishu.cn/base/GtSLbyyR3aCENOsJYC6cdlsVnih';
export const QUESTIONS_DOCUMENT_URL = 'https://yal2at57cvq.feishu.cn/docx/Qkg2dwnISo6Jlqx5O16cSt1tnId';
export const EXPERIENCE_DOCUMENT_URL = 'https://yal2at57cvq.feishu.cn/docx/UHNMd1JBWonKQFxONCecVMFfnNG';

export type SourceExperience = ExperienceArticle;
export interface ExperienceBlock { order: number; recordId: string; type: string; text: string; links?: string[] }
export interface FeishuResource {
  resource_id: 'company-catalog' | 'interview-experiences' | 'interview-questions';
  status: 'success' | 'error';
  checked_at: string;
  last_success_at: string | null;
  error_code: string | null;
  source_url: string;
  data: { articles?: SourceExperience[]; sourceModifiedAt?: string; sourceHash?: string };
}

export function cleanSourceText(value: string) {
  return value.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/gu, '').replace(/\r\n?/gu, '\n').trim();
}

const COMPANIES = ['中国邮政储蓄银行', '邮储银行', '农业银行', '普华永道', 'pwc普华永道', '阿里巴巴', '阿里淘宝', '阿里', '字节跳动', '字节', '网易互娱', '网易游戏', '网易', '美团', '滴滴', 'Anker', '米哈游', '叠纸游戏', '360集团', '雀巢', '科大讯飞', 'B站', '同花顺', '唯品会', '三七互娱', '锐捷网络', '华为', '贝壳找房', '快手', '拼多多', '良品铺子', '小米', '搜狐', '安永', '德勤', 'DTT德勤', '立信', '京东', '携程', '小红书', '顺丰', '壳牌', '抖音', '英雄互娱', '腾讯', '卡夫亨氏', '陶氏化学', '阅文集团', '中信', 'EY安永', 'EY', 'oppo', '去哪儿网', '逸仙电商', '丰巢', 'TME', 'IEG'];


const longestNamesFirst = [...COMPANIES].sort((a, b) => b.length - a.length);
const sourceText = (value: unknown, limit = 300) => typeof value === 'string' ? cleanSourceText(value).slice(0, limit) : '';

export function interviewTitleFields(title: string) {
  const known = longestNamesFirst.find(name => title.toLowerCase().startsWith(name.toLowerCase()));
  const company = known ? title.slice(0, known.length) : '';
  const rest = title.slice(company.length).trim();
  const stage = rest.match(/((?:(?:业务终|[一二三四五初终群单]|vi|hr|pic|par|m)面)(?:[+、与]?[一二三四五初终群单]面)*)$/iu)?.[1] || '';
  const subject = stage ? rest.slice(0, -stage.length).trim() : rest;
  const role = company && !/分行|赛道|计划|广州所|北京|上海/u.test(subject) ? subject : '';
  return { company, role, stage };
}

export function parseExperienceBlocks(blocks: ExperienceBlock[]): SourceExperience[] {
  const articles: SourceExperience[] = [];
  let current: SourceExperience | undefined;
  for (const block of [...blocks].sort((a, b) => a.order - b.order)) {
    const text = cleanSourceText(block.text);
    if (!text) continue;
    if (block.type === 'heading2') {
      const title = text.replace(/^面经分享[\s·•:：]+/u, '').trim();
      current = { id: `feishu-${block.recordId}`, category: 'company', group: '公司岗位面经', title,
        ...interviewTitleFields(title), intent: '', keyPoints: [], answer: '', source: '《面经分享》' };
      if (block.links?.length === 1) current.sourceUrl = readingUrl(block.links[0]);
      articles.push(current);
    } else if (current) {
      current.answer += `${current.answer ? '\n\n' : ''}${text}`;
      if (!current.sourceUrl && block.links?.length === 1 && !current.answer.includes('\n') && /原文|链接|查看|^https?:\/\//u.test(text)) current.sourceUrl = readingUrl(block.links[0]);
    }
  }
  return validateSourceExperiences(articles);
}

export function parseQuestionBlocks(blocks: ExperienceBlock[], documentTitle: string): SourceExperience[] {
  const articles: SourceExperience[] = [];
  let group = '通用常见问题';
  let current: SourceExperience | undefined;
  let section: 'intro' | 'intent' | 'keyPoints' | 'answer' = 'intro';
  let tips = false;
  function append(text: string) {
    if (!current || !text) return;
    if (section === 'keyPoints') current.keyPoints.push(text);
    else if (section === 'intent') current.intent += `${current.intent ? '\n' : ''}${text}`;
    else current.answer += `${current.answer ? '\n' : ''}${text}`;
  }
  for (const block of [...blocks].sort((a, b) => a.order - b.order)) {
    const text = cleanSourceText(block.text);
    if (!text || text === documentTitle) continue;
    const heading = /^heading[1-6]$/u.test(block.type);
    const groupLabel = text.match(/^(?:[^\p{L}\p{N}]*\s*)?([\p{L}]{2,14}(?:类|常见问题))$/u)?.[1];
    if (groupLabel) { group = groupLabel; current = undefined; tips = false; continue; }
    const isTips = /^面试准备建议$/u.test(text.replace(/^[^\p{L}]+/u, ''));
    const numbered = text.match(/^\d{1,3}[.．、)）]\s*(.+)$/u)?.[1];
    const questionHeading = !tips && (numbered || (heading && /[？?]$|介绍一下自己|描述一次|分享一次|请谈谈/u.test(text)));
    if (isTips || questionHeading) {
      tips = isTips;
      current = { id: `feishu-${block.recordId}`, category: 'common', group: tips ? '面试准备建议' : group,
        title: numbered || text, intent: '', keyPoints: [], answer: '', source: `《${documentTitle}》` };
      if (block.links?.length === 1) current.sourceUrl = readingUrl(block.links[0]);
      articles.push(current); section = 'intro'; continue;
    }
    if (!current) continue;
    for (const line of text.split('\n').map(value => value.trim()).filter(Boolean)) {
      if (/^[•●▪◦]$/u.test(line)) continue;
      const marker = line.match(/^(面试官考[查察]意图|考[查察]意图|回答思路(?:要点)?|参考(?:答案|回答))[：:]?\s*(.*)$/u);
      if (marker) {
        section = marker[1].includes('意图') ? 'intent' : marker[1].includes('思路') ? 'keyPoints' : 'answer';
        append(marker[2]);
      } else append(line);
    }
  }
  return validateSourceExperiences(articles, 'common');
}

export function validateSourceExperiences(value: unknown, category: SourceExperience['category'] = 'company'): SourceExperience[] {
  if (!Array.isArray(value) || !value.length || value.length > 1000) throw new Error('INVALID_EXPERIENCE_COUNT');
  const ids = new Set<string>();
  return value.map((item: Record<string, unknown>) => {
    const url = readingUrl(sourceText(item?.sourceUrl, 2048));
    if (!item || typeof item !== 'object' || typeof item.id !== 'string' || !/^feishu-[A-Za-z0-9_-]{5,80}$/u.test(item.id)
      || ids.has(item.id) || typeof item.title !== 'string' || !item.title.trim() || item.title.length > 300
      || typeof item.answer !== 'string' || item.answer.length > 100_000 || (!item.answer.trim() && !url)) throw new Error('INVALID_EXPERIENCE_BODY');
    ids.add(item.id);
    const details = category === 'company' ? interviewTitleFields(item.title) : {};
    return { id: item.id, category, group: sourceText(item.group) || (category === 'company' ? '公司岗位面经' : '通用常见问题'),
      title: cleanSourceText(item.title), ...details, intent: sourceText(item.intent, 8000),
      keyPoints: Array.isArray(item.keyPoints) ? item.keyPoints.map(point => sourceText(point, 4000)).filter(Boolean) : [],
      answer: cleanSourceText(item.answer), source: sourceText(item.source) || (category === 'company' ? '《面经分享》' : '飞书通用问题资料'),
      ...(url ? { sourceUrl: url } : {}), ...(item.author ? { author: sourceText(item.author) } : {}), ...(item.summary ? { summary: sourceText(item.summary, 6000) } : {}),
      ...(item.interviewDate ? { interviewDate: sourceText(item.interviewDate, 64) } : {}), ...(item.sourceModifiedAt ? { sourceModifiedAt: sourceText(item.sourceModifiedAt, 64) } : {}) };
  });
}
