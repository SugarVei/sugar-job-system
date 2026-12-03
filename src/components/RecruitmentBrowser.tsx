import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen, Building2, ChevronLeft, ChevronRight, CircleAlert, Filter, GraduationCap, Landmark, MapPin, RefreshCw, Search, X } from 'lucide-react';
import { useAppShell } from '../contexts/AppShellContext';
import { useRecruitmentFeed } from '../hooks/useRecruitmentFeed';
import { archivedRecruitment } from '../lib/recruitmentArchive';
import {
  compactCity, compactCohort, compactEducation, deadlineBadgeText, deadlineDisplay,
  extractRoleSummary, facetValues, filters, inSection, queryRecords, recordDateLabel,
  recordExportDate, safeSourceLink, sourceDateText,
  type Facet, type RecruitmentRecord, type RecruitmentSection, type Selection,
} from '../lib/recruitmentBrowser';
import './RecruitmentBrowser.css';

type RecruitmentPage = RecruitmentSection | 'companies';
const sections = [
  { key:'directory', label:'公司核查', icon:Building2 },
  { key:'companies', label:'同步公司', icon:Building2 },
  { key:'campus', label:'校招公告', icon:BookOpen },
  { key:'internships', label:'实习生', icon:GraduationCap },
  { key:'public-sector', label:'央国企与事业单位', icon:Landmark },
] as const;
const routeFor = (section: RecruitmentPage) => '#/hot-companies' + (section === 'directory' ? '' : '/'+section);
function readRoute() {
  const [hash,query] = window.location.hash.slice(2).split('?');
  const [screen, tab, first, second, third] = hash.split('/');
  const section = screen === 'hot-companies' ? sections.find(s => s.key === tab)?.key ?? 'directory' : 'directory';
  const unitsPath = section === 'public-sector' && (first==='units' || first==='directory');
  const units = unitsPath || (section==='public-sector' && new URLSearchParams(query).get('view')==='units');
  const [detail,id] = unitsPath ? [second,third] : [first,second];
  try { return {section,units,company:detail === 'company' && id ? decodeURIComponent(id) : '',recordId: detail === 'record' && id ? decodeURIComponent(id) : null}; }
  catch { return {section,units,company:'',recordId:null}; }
}
// eslint-disable-next-line react-refresh/only-export-components
export function useRecruitmentRoute() {
  const [route,setRoute] = useState(readRoute);
  useEffect(() => {
    const read = () => setRoute(readRoute());
    window.addEventListener('hashchange',read);
    return () => window.removeEventListener('hashchange',read);
  },[]);
  return route;
}

export function RecruitmentNav({ section }: {section: RecruitmentPage}) {
  const shortcutActive = section === 'internships' || section === 'public-sector';
  return <nav className="jobs-nav" aria-label="热门公司栏目">
    <div className="jobs-nav-links">{sections.map(({key,label,icon:Icon}) =>
      <a href={routeFor(key)} key={key} aria-current={section === key ? 'page' : undefined}>
        <Icon size={15} aria-hidden="true"/>{label}
      </a>)}</div>
    <div className="jobs-nav-mobile">
      <label><span className="sr-only">招聘栏目</span>
        <select aria-label="招聘栏目" value={shortcutActive ? '' : section} onChange={event=>{window.location.hash=routeFor(event.target.value as RecruitmentPage);}}>
          <option value="" disabled hidden>公司与校招</option>
          {sections.filter(({key}) => key !== 'internships' && key !== 'public-sector').map(({key,label}) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <a href={routeFor('internships')} aria-current={section==='internships'?'page':undefined}>实习生</a>
      <a href={routeFor('public-sector')} aria-current={section==='public-sector'?'page':undefined}>央国企与事业单位</a>
    </div>
  </nav>;
}

type Section = Exclude<RecruitmentSection,'directory'>;
type BrowserProps = {section:Section; units:boolean; initialCompany:string; recordId:string|null};
export function RecruitmentBrowser(props: BrowserProps) {
  const feed = useRecruitmentFeed(props.section);
  const { setHeaderChrome } = useAppShell();
  useEffect(() => {
    setHeaderChrome({searchPlaceholder:null,showAdd:false,contentScroll:false});
    return () => setHeaderChrome(null);
  },[setHeaderChrome]);
  return <SourceList key={props.section} {...props} feed={feed} />;
}

const PAGE = 24;
const sortLabels = {latest:'最新更新',deadline:'截止日期从早到晚',name:'单位名称'} as const;
function SourceList({section,units,initialCompany,recordId,feed}: BrowserProps & {feed:ReturnType<typeof useRecruitmentFeed>}) {
  const [query,setQuery] = useState('');
  const [grouped,setGrouped] = useState(false);
  const [company,setCompany] = useState(initialCompany);
  const [selection,setSelection] = useState<Selection>({});
  const [sort,setSort] = useState<string>('latest');
  const [page,setPage] = useState(0);
  const [filtersOpen,setFiltersOpen] = useState(() => window.matchMedia('(min-width: 768px)').matches);
  const [now,setNow] = useState(Date.now);
  const scroll = useRef<HTMLDivElement>(null), openedHere = useRef(false);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  },[]);
  const relevant = (kind: string) => section === 'campus' ? kind === 'campus' : units ? kind === 'directory' : true;
  const hasData = feed.snapshot.statuses.some(status => Number(status.revision)>0 && relevant(status.kind));
  const loading = feed.loading && !hasData;
  const rows = hasData ? feed.snapshot.rows : archivedRecruitment;
  const records = useMemo(() => rows.filter(row => inSection(row,section,units)),[rows,section,units]);
  const directoryCount = useMemo(() => section === 'public-sector' ? rows.filter(r=>inSection(r,section,true)).length : 0,[section,rows]);
  const options = useMemo(() => {
    return (Object.keys(filters) as Facet[]).map(key => {
      const items = new Set(records.flatMap(record => facetValues(record,key)));
      return {key,values:[...items].sort((a,b) => a.localeCompare(b,'zh-CN'))};
    }).filter(facet => facet.values.length);
  },[records]);
  const activeSort = units && sort === 'deadline' ? 'name' : sort;
  const matches = useMemo(() => queryRecords(company ? records.filter(r => r.fields.company === company) : records,query,selection,activeSort),[records,query,selection,activeSort,company]);
  const groups = useMemo(() => {
    const byCompany = new Map<string,number>();
    for (const record of matches) if (record.fields.company) byCompany.set(record.fields.company,(byCompany.get(record.fields.company) || 0)+1);
    return [...byCompany];
  },[matches]);
  const showingCompanies = !units && grouped;
  const total = showingCompanies ? groups.length : matches.length;
  const pages = Math.ceil(total/PAGE), index = Math.max(0,Math.min(page,pages-1));
  const pageRows = matches.slice(index*PAGE,(index+1)*PAGE);
  const selected = Object.entries(selection).filter(([,value]) => value);
  const hasFilters = Boolean(query || selected.length || company);
  const removeCompany = () => { setCompany(''); if(window.location.hash.includes('/company/')) window.history.replaceState(window.history.state,'',routeFor(section)); };
  const reset = () => { setQuery(''); setSelection({}); removeCompany(); setPage(0); };
  const switchView = (next:'jobs'|'units') => { reset(); window.location.hash=routeFor(section)+(next==='units'?'/units':''); };
  const active = recordId ? rows.find(row => row.id === recordId) : undefined;
  const close = useCallback(() => {
    if (openedHere.current) { openedHere.current=false; window.history.back(); }
    else window.location.replace(routeFor(section)+(units?'/units':''));
  },[section,units]);
  const displayedStatuses = feed.pending ? feed.snapshot.statuses : feed.health;
  const changePage = (next:number) => { setPage(next); scroll.current?.scrollTo({top:0}); };
  return <div className="jobs-scroll scrolly" ref={scroll}>
    {section === 'public-sector' && <div className="jobs-subnav" aria-label="资料类型">
      <button type="button" aria-pressed={!units} onClick={()=>switchView('jobs')}>招聘信息</button>
      <button type="button" aria-pressed={units} onClick={()=>switchView('units')}>单位名录{!loading && <span>{directoryCount.toLocaleString()}</span>}</button>
    </div>}
    <section className="jobs-toolbar" aria-label="检索与筛选">
      <div className="jobs-searchline">
        <label className="jobs-search"><Search size={18} aria-hidden="true"/><input type="search" aria-label={units?'搜索单位或地区':'搜索公司或岗位'} placeholder={units?'搜索单位或地区':'搜索公司或岗位'} value={query} onChange={e=>{setQuery(e.target.value);setPage(0);}} /></label>
        <button type="button" className="jobs-filter-toggle" aria-expanded={filtersOpen} aria-controls="jobs-facets" onClick={()=>setFiltersOpen(!filtersOpen)}><Filter size={16}/>筛选{selected.length>0 && ' ('+selected.length+')'}</button>
      </div>
      {filtersOpen && options.length>0 && <div className="jobs-facets" id="jobs-facets">{options.map(({key,values})=><label key={key}><span className="sr-only">{filters[key]}</span>
        <select aria-label={filters[key]} value={selection[key] || ''} onChange={e=>{setSelection({...selection,[key]:e.target.value});setPage(0);}}>
          <option value="">{filters[key]} · 全部</option>{values.map(v=><option key={v}>{v}</option>)}
        </select></label>)}</div>}
      {hasFilters && <div className="jobs-chips">{company && <button type="button" onClick={()=>{removeCompany();setPage(0);}}>{company}<X size={13}/></button>}{selected.map(([k,v])=><button key={k} type="button" aria-label={'移除'+filters[k as Facet]+'筛选 '+v} onClick={()=>{setSelection({...selection,[k]:''});setPage(0);}}>{v}<X size={13}/></button>)}<button type="button" onClick={reset}>清空条件</button></div>}
    </section>
    {feed.pending ? <div className="jobs-health" role="status"><button type="button" onClick={()=>void feed.refresh()}>更新结果</button></div> :
      !loading && feed.error && <div className="jobs-health" role="status"><CircleAlert size={15} aria-hidden="true" />招聘资料加载失败<button type="button" onClick={()=>void feed.refresh()}><RefreshCw size={13} aria-hidden="true" />重试</button></div>}
    <div className="jobs-results-head"><div className="jobs-counts"><h3>{units ? '单位与平台' : showingCompanies ? '公司' : '招聘记录'} <span>{loading?'…':total.toLocaleString()}</span></h3>{!units && !loading && <button type="button" aria-pressed={showingCompanies} onClick={()=>{setGrouped(!grouped);setPage(0);}}>{showingCompanies ? '查看招聘记录' : '按公司浏览 · '+groups.length.toLocaleString()+' 家'}</button>}</div>
      <label className="jobs-sort"><span className="sr-only">结果排序</span><select aria-label="结果排序" value={activeSort} onChange={e=>{setSort(e.target.value);setPage(0);}}>
        {Object.entries(sortLabels).filter(([key])=>!units||key!=='deadline').map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></label></div>
    {loading ? <div className="jobs-empty" aria-busy="true">正在载入招聘资料…</div> : !total ? <div className="jobs-empty"><Search size={24} aria-hidden="true"/><h3>{hasFilters?'没有找到匹配的结果':'暂无可核实的资料'}</h3>{hasFilters && <button type="button" onClick={reset}>清空搜索和筛选</button>}</div> :
      showingCompanies ? <div className="jobs-results jobs-cards">
        {groups.slice(index*PAGE,(index+1)*PAGE).map(([name,count])=>
          <button className="jobs-card jobs-company-group" type="button" key={name} onClick={()=>{setCompany(name);setGrouped(false);setPage(0);}}>
            <span className="jobs-card-name" title={name}><strong>{name}</strong></span>
            <span className="jobs-group-count">{count} 条招聘记录<ChevronRight size={15} strokeWidth={1.6} aria-hidden="true"/></span>
          </button>)}
      </div> : <div className="jobs-results jobs-cards">{pageRows.map(row=>
        <ResultRow key={row.id} row={row} section={section} now={now} onOpen={()=>{openedHere.current=true;}}/>)}</div>}
    {!loading && pages>1 && <nav className="jobs-pages" aria-label="招聘记录分页">
      <button type="button" aria-label="上一页" disabled={index===0} onClick={()=>changePage(index-1)}><ChevronLeft size={17}/>上一页</button>
      <label><select aria-label="选择结果页" value={index} onChange={e=>changePage(Number(e.target.value))}>{Array.from({length:pages},(_,i)=><option key={i} value={i}>第 {i+1} / {pages} 页</option>)}</select></label>
      <button type="button" aria-label="下一页" disabled={index===pages-1} onClick={()=>changePage(index+1)}>下一页<ChevronRight size={17}/></button>
    </nav>}
    {recordId && !loading && <RecordDialog row={active} exportDate={active && recordExportDate(active,displayedStatuses.find(s=>s.kind===active.kind))} now={now} onClose={close}/>}
  </div>;
}

function ExternalLink({value,children,className='jobs-external'}: {value?:string;children:string;className?:string}) {
  const href=safeSourceLink(value);
  return href ? <a className={className} href={href} target="_blank" rel="noopener noreferrer"><span>{children}</span><ArrowUpRight size={13} strokeWidth={1.6} aria-hidden="true"/></a> : null;
}

function ResultRow({row,section,now,onOpen}: {row:RecruitmentRecord;section:Section;now:number;onOpen:()=>void}) {
  const f=row.fields, unit=row.kind==='directory' && f.recordType!=='announcement';
  const status=deadlineDisplay(row,now);
  const badgeLabel=deadlineBadgeText(row,status);
  const heading=f.company || f.title || '单位资料';
  const role=f.roles || (f.title !== heading ? f.title : '');
  const roleSummary=extractRoleSummary(role);
  const href=routeFor(section)+(section==='public-sector' && unit?'/units':'')+'/record/'+encodeURIComponent(row.id);
  const industry=[f.nature,f.industry].filter(Boolean).join(' · ');
  const cityText=compactCity(f.city);
  const internshipBrief=section==='internships' ? [f.salary,f.daysPerWeek].find(Boolean) : undefined;
  const requirementParts=[compactEducation(f.education),compactCohort(f.cohort),f.batch,internshipBrief].filter(Boolean);
  const requirementText=requirementParts.join(' · ');
  const requirementTitle=[f.education,f.cohort,f.batch,f.salary,f.daysPerWeek].filter(Boolean).join(' · ');
  const date=sourceDateText(f.updatedDate || f.checkedDate);
  const dateText=date ? `${f.updatedDate?recordDateLabel(row):'资料核查'} ${date}` : '';
  const application=safeSourceLink(f.applyUrl);
  const external=unit || !application ? f.officialUrl : application;
  const primaryClass=`jobs-btn-primary${status.state==='expired'?' is-expired':''}`;
  const showBadgeDot=status.state!=='neutral';
  return <article className={'jobs-row jobs-card '+(unit?'jobs-unit':'jobs-announcement')} data-record-id={row.id} data-deadline-state={status.state}>
    <header className="jobs-card-head">
      <div className="jobs-card-head-main">
        <a className="jobs-card-name jobs-detail-link" href={href} onClick={onOpen} title={heading}>
          <h4>{heading}</h4>
        </a>
        {industry && <p className="jobs-card-sub" title={industry}>{industry}</p>}
      </div>
      <span className={`jobs-status-badge is-${status.state}`} title={status.text}>
        {showBadgeDot && <span className="jobs-status-dot" aria-hidden="true" />}
        <span>{badgeLabel}</span>
      </span>
    </header>
    {!unit && (roleSummary.kind!=='none' || cityText || requirementText) && <div className="jobs-card-body">
      {roleSummary.kind==='chips' && <div className="jobs-role-chips" title={roleSummary.fullText}>
        {roleSummary.chips.map(chip=><span className="jobs-role-chip" key={chip} title={chip}>{chip}</span>)}
        {roleSummary.overflowCount>0 && <a className="jobs-role-chip jobs-role-overflow" href={href} onClick={onOpen} title={`全部 ${roleSummary.chips.length+roleSummary.overflowCount} 个岗位：${roleSummary.fullText}`}>+{roleSummary.overflowCount}</a>}
      </div>}
      {roleSummary.kind==='text' && <p className="jobs-role-excerpt" title={roleSummary.fullText}>{roleSummary.text}</p>}
      {(cityText || requirementText) && <div className="jobs-meta-lines">
        {cityText && <p className="jobs-meta-line" title={f.city}><MapPin size={13} strokeWidth={1.6} aria-hidden="true"/><span>{cityText}</span></p>}
        {requirementText && <p className="jobs-meta-line" title={requirementTitle || requirementText}><GraduationCap size={13} strokeWidth={1.6} aria-hidden="true"/><span>{requirementText}</span></p>}
      </div>}
    </div>}
    {unit && role && <div className="jobs-card-body"><p className="jobs-role-excerpt" title={role}>{role}</p></div>}
    <footer className="jobs-row-end">
      <small className="jobs-card-date" title={dateText || undefined}>{unit ? (dateText || '官方名录') : dateText}</small>
      <div className="jobs-card-actions">
        <a className="jobs-btn-secondary" href={href} onClick={onOpen} aria-label={'查看'+heading+'详情'}>详情</a>
        <ExternalLink value={external} className={primaryClass}>{unit?'单位链接':application?'投递入口':'公告入口'}</ExternalLink>
      </div>
    </footer>
  </article>;
}

function RecordDialog({row,exportDate,now,onClose}: {row?:RecruitmentRecord;exportDate?:string;now:number;onClose:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=dialog.current; el?.showModal(); return ()=>el?.close();},[]);
  const f=row?.fields || {};
  const unit=row?.kind==='directory' && f.recordType!=='announcement';
  const details = [
    ['企业性质',f.nature],['行业',f.industry],['工作地点',f.city],['学历',f.education],['届次',f.cohort],['批次',f.batch],
    ['截止信息',!unit && row ? deadlineDisplay(row,now).text : ''],['薪资',f.salary],['到岗时间',f.startDate],['每周天数',f.daysPerWeek],['转正机会',f.conversion],
    [row ? recordDateLabel(row) : '来源更新',sourceDateText(f.updatedDate)],['资料核查',sourceDateText(f.checkedDate)],['资料来源',f.sourceLabel],
    ['工作簿导出日期',exportDate],
  ].filter(([,value])=>value);
  return <dialog className="jobs-dialog" ref={dialog} aria-labelledby="jobs-detail-title" onCancel={e=>{e.preventDefault();onClose();}} onClick={e=>{if(e.target===e.currentTarget) onClose();}}>
    <div className="jobs-dialog-inner"><header><h2 id="jobs-detail-title">{f.company || f.title || '未找到这条记录'}</h2><button type="button" aria-label="关闭详情并返回列表" onClick={onClose} autoFocus><X size={19}/></button></header>
    {row ? <><div className="jobs-dialog-body">
      {f.title && f.title!==f.company && <h3>{f.title}</h3>}{f.roles && <section><h3>招聘岗位</h3><p>{f.roles}</p></section>}
      {unit && <p className="jobs-detail-note">暂无可核实的招聘公告</p>}
      {f.sourceNote && <p>{f.sourceNote}</p>}
      <dl>{details.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {f.linkState && <p className="jobs-detail-note">{f.linkState}</p>}
      {!unit && !safeSourceLink(f.applyUrl) && <p className="jobs-detail-note">投递方式请查阅原公告。</p>}
      {unit && !safeSourceLink(f.officialUrl) && <p className="jobs-detail-note">暂无单位网站</p>}
    </div><footer><ExternalLink value={f.applyUrl}>投递入口</ExternalLink><ExternalLink value={f.officialUrl}>{unit?'单位网站':'公告或招聘入口'}</ExternalLink><ExternalLink value={f.sourceUrl}>资料来源</ExternalLink></footer></> : <p>资料已归档或无权查看。</p>}
    </div></dialog>;
}
