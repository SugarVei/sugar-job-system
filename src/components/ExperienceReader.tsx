import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen, ChevronLeft, ChevronRight, FileText, RefreshCw, Search, X } from 'lucide-react';
import { IMPORTED_EXPERIENCE_ARTICLES } from '../data/interviewExperienceData';
import { EDITORIAL_GUIDES } from '../data/interviewEditorialGuides';
import { useFeishuResource } from '../hooks/useFeishuResource';
import { EXPERIENCE_DOCUMENT_URL, QUESTIONS_DOCUMENT_URL, interviewTitleFields, type FeishuResource } from '../lib/feishuResources';
import { groupReadings, readingDate, readingUrl, readMatches, type ExperienceArticle, type ExperienceCategory } from '../lib/interviewReading';

const categories = { common: '通用问题', company: '公司岗位面经' } as const;
const editorial = EDITORIAL_GUIDES.map(item => ({ ...item, group: '站内整理建议', source: `Sugar 求职整理 · ${item.source}` }));
const fromSnapshot = { common: IMPORTED_EXPERIENCE_ARTICLES.filter(x => x.category === 'common'), company: IMPORTED_EXPERIENCE_ARTICLES.filter(x => x.category === 'company').map(row => ({ ...row, ...interviewTitleFields(row.title) })) };

function sourceLink(article: ExperienceArticle, resourceUrl?: string) {
  if (readingUrl(article.sourceUrl)) return { href: readingUrl(article.sourceUrl), label: '查看原文' };
  const companyDoc = article.category === 'company' || article.source.includes('《面经分享》');
  const doc = readingUrl(resourceUrl) || (companyDoc ? EXPERIENCE_DOCUMENT_URL : QUESTIONS_DOCUMENT_URL);
  const blockId = article.id.match(/^feishu-([A-Za-z0-9_-]{5,80})$/u)?.[1];
  return { href: blockId ? `${doc.split('#')[0]}#${blockId}` : doc, label: '查看来源文档' };
}

function TextBody({ value }: { value: string }) {
  return <div className="experience-text">{value.trim().split(/\n\s*\n/u).map((paragraph, index) =>
    <p key={index}>{paragraph}</p>)}</div>;
}

function useReadingVersion(id: FeishuResource['resource_id']) {
  const { resource, error } = useFeishuResource(id);
  const [view, setView] = useState(resource);
  if (!view && resource?.data.articles?.length) setView(resource);
  const updateReady = Boolean(view && resource?.data.articles?.length && (resource.data.sourceHash || resource.last_success_at) !== (view.data.sourceHash || view.last_success_at));
  return { resource, error, view, updateReady, accept: () => setView(resource) };
}

export default function ExperienceReader() {
  const [category, setCategory] = useState<ExperienceCategory>('common');
  const common = useReadingVersion('interview-questions');
  const companies = useReadingVersion('interview-experiences');
  const { view, resource, error, updateReady, accept } = category === 'common' ? common : companies;
  const [search, setSearch] = useState('');
  const [selectedGroup, setSelectedGroup] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const paperRef = useRef<HTMLElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const filterInput = useRef<HTMLInputElement>(null);
  const liveArticles: ExperienceArticle[] = useMemo(() => view?.data.articles || [], [view]);
  const currentSource = useMemo(() => liveArticles.filter(row => row.category === category).map(row => category === 'company' ? { ...row, ...interviewTitleFields(row.title) } : row), [liveArticles, category]);
  const rows = useMemo(() => {
    const originals = currentSource.length ? currentSource : fromSnapshot[category];
    return category === 'common' ? [...originals, ...editorial] : originals;
  }, [category, currentSource]);
  const dimension = (row: ExperienceArticle) => category === 'common' ? row.group : row.company;
  const options = Array.from(new Set(rows.map(dimension).filter((value): value is string => Boolean(value)))).sort((a, b) => a.localeCompare(b, 'zh-CN'));
  const terms = search.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean);
  const visible = rows.filter(row => (!selectedGroup || dimension(row) === selectedGroup) && (!terms.length || readMatches(row, terms)));
  const groups = groupReadings(visible);
  const selected = visible.find(row => row.id === selectedId) || visible[0];
  const selectedIndex = visible.indexOf(selected);
  useLayoutEffect(() => {
    paperRef.current?.scrollTo({ top: 0 });
  }, [selected?.id]);
  const versionLabels = useMemo(() => {
    const byTitle = new Map<string, ExperienceArticle[]>();
    const labels = new Map<string, string>();
    for (const row of rows) {
      const key = JSON.stringify([row.source, row.title]);
      const sameTitle = byTitle.get(key);
      if (sameTitle) sameTitle.push(row);
      else byTitle.set(key, [row]);
    }
    for (const entries of byTitle.values()) {
      if (entries.length === 1) continue;
      const contents = entries.map(row => [row.intent, ...row.keyPoints, row.summary, row.answer, row.author, row.interviewDate, row.sourceUrl].filter(Boolean).join(' ').replace(/\s+/gu, ' ').trim());
      const kind = new Set(contents).size === 1 ? '同文条目' : '不同记录';
      entries.forEach((row, index) => labels.set(row.id, ` · ${kind} ${index + 1}/${entries.length}`));
    }
    return labels;
  }, [rows]);
  const version = (row: ExperienceArticle) => versionLabels.get(row.id) || '';
  const select = (id: string) => {
    setSelectedId(id);
    requestAnimationFrame(() => {
      const title = titleRef.current;
      title?.focus({ preventScroll: true });
      if (window.matchMedia('(max-width: 1023px)').matches) title?.scrollIntoView({ block: 'nearest' });
    });
  };
  const reset = () => { setSearch(''); setSelectedGroup(''); };
  const changeCategory = (next: ExperienceCategory) => { setCategory(next); reset(); setSelectedId(''); };
  const isEditorial = !!selected && EDITORIAL_GUIDES.some(row => row.id === selected.id);
  const articleType = isEditorial ? '站内整理 · 参考建议' : category === 'common' ? '通用问题 · 参考建议' : categories.company;
  const hasCurrentSource = currentSource.length > 0 && !isEditorial;
  const resourceUrl = isEditorial
    ? (selected.source.includes('《面经分享》') ? companies.view?.source_url : common.view?.source_url)
    : view?.source_url;
  const source = selected ? sourceLink(selected, resourceUrl) : null;
  const sourceFailed = error || resource?.status === 'error';
  const lastSuccess = resource?.last_success_at ? readingDate(resource.last_success_at) : null;
  const changedAt = selected?.documentModifiedAt || (hasCurrentSource ? view?.data.sourceModifiedAt : undefined);
  return <div className="experience-reader">
    <div className="experience-grid">
      <nav className="experience-directory" aria-label="文章目录">
        <div className="experience-dir-heading">
          <div><span className="experience-dir-label">资料目录</span><small aria-live="polite">{visible.length} 篇</small></div>
          <h2>{category === 'common' ? '通用问题导航' : '公司岗位导航'}</h2>
          {lastSuccess && <small className="experience-sync-time">最近同步 {lastSuccess}</small>}
        </div>
        <div className="experience-controls">
          <div className="experience-categories" role="group" aria-label="资料类型">
            {(Object.entries(categories) as [ExperienceCategory, string][]).map(([key, name]) =>
              <button key={key} type="button" aria-pressed={category === key} onClick={() => changeCategory(key)}>
                {key === 'common' ? <BookOpen size={17} /> : <FileText size={17} />}{name}
              </button>)}
          </div>
          <div className="experience-search-controls">
            <div className="experience-search">
              <Search size={17} aria-hidden="true" /><input ref={filterInput} type="search" aria-label="搜索面试资料" placeholder={category === 'common' ? '搜索问题或正文' : '搜索公司、岗位或正文'} value={search} onChange={e => setSearch(e.target.value)} />
              {search && <button aria-label="清除关键词" onClick={() => { setSearch(''); filterInput.current?.focus(); }}><X size={15} /></button>}
            </div>
            {options.length > 0 && <select aria-label={category === 'common' ? '按分类筛选' : '按公司筛选'} value={selectedGroup} onChange={e => setSelectedGroup(e.target.value)}>
              <option value="">{category === 'common' ? '全部分类' : '全部公司'}</option>
              {options.map(option => <option key={option} value={option}>{option}</option>)}
            </select>}
          </div>
        </div>
        {sourceFailed && <p className="experience-health" role="status">更新暂不可用，正在展示上次资料{resource?.last_success_at ? ` · 最近同步 ${readingDate(resource.last_success_at)}` : ''}</p>}
        {updateReady && <div className="experience-update" role="status">资料有更新<button onClick={accept}><RefreshCw size={15} />载入新内容</button></div>}
        <div className="experience-directory-list">
          {Array.from(groups).map(([group, articles]) => <div key={group}>
            <p>{group}</p>
            {articles.map((row, index) => <button type="button" key={row.id} aria-current={selected?.id === row.id ? 'true' : undefined} onClick={() => select(row.id)}>
              <span className="experience-dir-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
              <span>{row.title}{version(row)}</span>
            </button>)}
          </div>)}
        </div>
        {!!visible.length && <select className="experience-mobile-index" aria-label="选择要阅读的文章" value={selected.id} onChange={e => select(e.target.value)}>
          {Array.from(groups).map(([group, articles]) => <optgroup key={group} label={group}>
            {articles.map(row => <option value={row.id} key={row.id}>{row.title}{version(row)}</option>)}
          </optgroup>)}
        </select>}
      </nav>
      {selected ? <article ref={paperRef} className="experience-article" aria-labelledby="experience-reading-title">
        <div className="experience-paper">
          <header>
            <div className="experience-section-identity">
              {selected.group && selected.group !== articleType && <span className="experience-group">{selected.group}</span>}
              <p className={selected.group === articleType ? 'experience-group' : 'experience-kicker'}>{articleType}{version(selected)}</p>
            </div>
            <h2 id="experience-reading-title" tabIndex={-1} ref={titleRef}>{selected.title}</h2>
            <div className="experience-byline">{[selected.company, selected.role && selected.role !== selected.company ? selected.role : '', selected.stage].filter(Boolean).map((value, idx) => <span key={idx}>{value}</span>)}{selected.author && <span>作者 {selected.author}</span>}</div>
          </header>
          {selected.intent && <section><h3><span className="experience-section-number" aria-hidden="true"/>面试官考察意图</h3><TextBody value={selected.intent} /></section>}
          {!!selected.keyPoints.length && <section><h3><span className="experience-section-number" aria-hidden="true"/>回答思路要点</h3><ul>{selected.keyPoints.map((point, idx) => <li key={idx}>{point}</li>)}</ul></section>}
          {selected.summary && <section><h3><span className="experience-section-number" aria-hidden="true"/>原文摘要</h3><TextBody value={selected.summary} /></section>}
          {selected.answer && <section className={category === 'common' ? 'experience-example' : undefined}><h3><span className="experience-section-number" aria-hidden="true"/>{category === 'company' ? '面试记录' : selected.intent ? '参考回答' : '参考建议'}</h3>
            <TextBody value={selected.answer} />
          </section>}
          {!selected.answer && source && <p className="experience-link-only">完整内容请在来源页面阅读。</p>}
          <footer>
            <div>
              <div className="experience-source">
                <span>来源 · {selected.source}</span>
                {source && <a href={source.href} target="_blank" rel="noopener noreferrer">{source.label}<ArrowUpRight size={15} aria-hidden="true" /></a>}
              </div>
              {(selected.interviewDate || selected.sourceModifiedAt || changedAt) && <div className="experience-metadata">
                {selected.interviewDate && <span>面试日期 {readingDate(selected.interviewDate)}</span>}
                {selected.sourceModifiedAt && <span>内容更新 {readingDate(selected.sourceModifiedAt)}</span>}
                {changedAt && <span>文档更新 {readingDate(changedAt)}</span>}
              </div>}
            </div>
            <small>{hasCurrentSource ? '飞书同步资料' : isEditorial ? '站内整理版本' : '站内已保存的来源版本'}{hasCurrentSource && lastSuccess && ` · 最近同步 ${lastSuccess}`}</small>
            <div className="experience-page-controls">
              <button type="button" disabled={selectedIndex === 0} onClick={() => select(visible[selectedIndex - 1].id)}><ChevronLeft size={16}/>上一篇</button>
              <button type="button" disabled={selectedIndex === visible.length - 1} onClick={() => select(visible[selectedIndex + 1].id)}>下一篇<ChevronRight size={16}/></button>
            </div>
          </footer>
        </div>
      </article> : <div className="experience-empty"><Search size={24}/><h2>没有找到匹配的资料</h2><p>试试其他关键词，或清除当前筛选。</p><button type="button" onClick={reset}>清除筛选</button></div>}
    </div>
  </div>;
}
