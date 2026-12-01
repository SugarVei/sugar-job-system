import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { useAppShell } from '../contexts/AppShellContext';
import CompanyMonogram from './CompanyMonogram';
import { beijingDateTime } from '../lib/recruitmentBrowser';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

interface Group { company:string; announcement_count:number; campus_count:number; internship_count:number }
const PER_PAGE=24;
export default function CompanyDirectoryIndex({children}: {children:ReactNode}) {
  const [legacy,setLegacy]=useState(false);
  return <div className="hc-directory-index">
    <div className="jobs-subnav hc-directory-switch" aria-label="公司目录来源">
      <button type="button" aria-pressed={!legacy} onClick={()=>setLegacy(false)}>招聘公司</button>
      <button type="button" aria-pressed={legacy} onClick={()=>setLegacy(true)}>原公司库与个人记录</button>
    </div>
    {legacy ? children : <PublishedCompanyList onLegacy={()=>setLegacy(true)}/>}
  </div>;
}

function PublishedCompanyList({onLegacy}: {onLegacy:()=>void}) {
  const {setHeaderChrome}=useAppShell();
  const [saved]=useState(() => window.history.state?.recruitmentDirectory || {});
  const scroll=useRef<HTMLDivElement>(null), restore=useRef(Number(saved.top) || 0);
  const lastResult=useRef('');
  const [search,setSearch]=useState<string>(saved.search || '');
  const [page,setPage]=useState<number>(saved.page || 0),[count,setCount]=useState(0);
  const [query,setQuery]=useState<string>(saved.search || ''),[records,setRecords]=useState<Group[]>([]);
  const [loading,setLoading]=useState(true),[error,setError]=useState(false);
  const [load,setLoad]=useState(0),[newResults,setNewResults]=useState(false);
  const [health,setHealth]=useState('');
  useEffect(()=>{
    setHeaderChrome({searchPlaceholder:null,showAdd:false,contentScroll:false});
    return ()=>setHeaderChrome(null);
  },[setHeaderChrome]);
  useEffect(()=>{
    if(search.trim()===query) return;
    const timer=window.setTimeout(()=>{setQuery(search.trim());setPage(0);},200);
    return ()=>clearTimeout(timer);
  },[search,query]);
  useEffect(()=>{
    if(!isSupabaseConfigured) { setLoading(false); return; }
    const controller=new AbortController();
    const key=JSON.stringify([query,page]);
    setLoading(lastResult.current!==key);
    void (async()=>{
      try {
        const escaped=query.replace(/[\\%_]/g,'\\$&');
        let request=supabase.from('feishu_recruitment_companies').select('company,announcement_count,campus_count,internship_count',{count:'exact'});
        if(escaped) request=request.ilike('company','%'+escaped+'%');
        const result=await request.order('announcement_count',{ascending:false}).order('company').range(page*PER_PAGE,(page+1)*PER_PAGE-1).abortSignal(controller.signal);
        if(controller.signal.aborted) return;
        if(result.error || result.count===null) throw new Error('COMPANY_GROUPS_UNAVAILABLE');
        const pages=Math.ceil(result.count/PER_PAGE);
        if(pages && page>=pages) { setPage(pages-1); return; }
        lastResult.current=key;setRecords((result.data || []) as Group[]);setCount(result.count);setError(false);
      } catch {if(!controller.signal.aborted) {setError(true);if(lastResult.current!==key){setRecords([]);setCount(0);}}}
      finally {if(!controller.signal.aborted)setLoading(false);}
    })();
    return ()=>controller.abort();
  },[query,page,load]);
  useEffect(()=>{
    if(!isSupabaseConfigured) return;
    const controller=new AbortController();
    let version:string|null=null;
    async function check(){
      if(document.visibilityState!=='visible') return;
      const result=await supabase.from('feishu_recruitment_status').select('kind,revision,status,last_success_at').order('kind').abortSignal(controller.signal);
      if(controller.signal.aborted || result.error) return;
      const rows=(result.data || []).filter(r=>r.kind!=='directory' && Number(r.revision)>0);
      const last=rows.map(r=>Date.parse(r.last_success_at)).filter(Number.isFinite);
      const label=last.length ? '最近同步 '+beijingDateTime.format(new Date(Math.max(...last)))+'（北京时间）' : rows.length ? '历史资料 · 飞书导出于 2026-11-04' : '';
      setHealth(label+(rows.some(r=>r.status==='error')?' · 更新暂不可用':''));
      const next=JSON.stringify(rows.map(r=>[r.kind,r.revision]));
      if(version!==null && version!==next)setNewResults(true);
      version=next;
    }
    void check();
    const timer=window.setInterval(()=>void check(),60000);
    window.addEventListener('focus',check);
    return ()=>{controller.abort();clearInterval(timer);window.removeEventListener('focus',check);};
  },[]);
  useLayoutEffect(()=>{
    if(!loading && records.length && restore.current>0 && scroll.current){
      scroll.current.scrollTop=restore.current;restore.current=0;
    }
  },[loading,records]);
  const changePage=(value:number)=>{setPage(value);scroll.current?.scrollTo({top:0});};
  const pages=Math.ceil(count/PER_PAGE);
  return <div className="jobs-scroll scrolly hc-published" key="published" ref={scroll} onClickCapture={event=>{
      if((event.target as Element).closest('a'))window.history.replaceState({...window.history.state,recruitmentDirectory:{search:query,page,top:scroll.current?.scrollTop || 0}},'');
    }}>
    <div className="jobs-searchline"><label className="jobs-search"><Search size={18}/><input type="search" aria-label="搜索招聘公司" placeholder="搜索招聘公司" value={search} onChange={e=>setSearch(e.target.value)}/></label></div>
    {newResults && <div className="jobs-health"><button onClick={()=>{setNewResults(false);setLoad(load+1);}}>有新内容，更新公司目录</button></div>}
    {error && records.length>0 && <div className="jobs-health" role="status">更新暂不可用，正在展示上次结果。<button onClick={()=>setLoad(load+1)}>重试</button></div>}
    {health && <div className="jobs-health" role="status">{health}</div>}
    <div className="jobs-results-head"><div className="jobs-counts"><h3>{query?'匹配公司':'招聘公司'} <span>{loading?'…':count.toLocaleString()}</span></h3><span className="jobs-count-note">校招与实习可重叠，记录总数按公告去重。</span></div></div>
    {loading ? <div className="jobs-empty" aria-busy="true">正在读取公司目录…</div> : (error && !records.length) || !isSupabaseConfigured ? <div className="jobs-empty"><h3>招聘公司目录暂不可用</h3><button onClick={()=>setLoad(load+1)}>重新读取</button><button onClick={onLegacy}>浏览原公司库</button></div> : !records.length ? <div className="jobs-empty"><h3>{query?'没有找到匹配公司':'暂无已同步的招聘公司'}</h3>{query && <button onClick={()=>setSearch('')}>清除搜索</button>}</div> :
      <div className="jobs-results jobs-cards">{records.map(group=>
        <article key={group.company} className="jobs-company-summary jobs-card">
          <header className="jobs-card-name"><CompanyMonogram name={group.company}/><h4>{group.company}</h4></header>
          <p className="jobs-summary-count">{group.announcement_count} 条招聘记录</p>
          <footer className="jobs-card-actions">
            {group.campus_count>0 && <a href={'#/hot-companies/campus/company/'+encodeURIComponent(group.company)}>校招公告 {group.campus_count}<ArrowRight size={14} aria-hidden="true"/></a>}
            {group.internship_count>0 && <a href={'#/hot-companies/internships/company/'+encodeURIComponent(group.company)}>实习记录 {group.internship_count}<ArrowRight size={14} aria-hidden="true"/></a>}
          </footer>
        </article>)}</div>}
    {!loading && pages>1 && <nav className="jobs-pages" aria-label="招聘公司分页"><button disabled={!page} onClick={()=>changePage(page-1)} aria-label="上一页"><ChevronLeft size={16}/>上一页</button>
      <select aria-label="选择公司页" value={page} onChange={e=>changePage(Number(e.target.value))}>{Array.from({length:pages},(_,i)=><option key={i} value={i}>第 {i+1} / {pages} 页</option>)}</select>
      <button disabled={page>=pages-1} aria-label="下一页" onClick={()=>changePage(page+1)}>下一页<ChevronRight size={16}/></button></nav>}
  </div>;
}
