import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { useAppShell } from '../contexts/AppShellContext';
import { readRecruitmentStatus } from '../hooks/useRecruitmentFeed';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

interface Group { company:string; announcement_count:number; campus_count:number; internship_count:number }
const PER_PAGE=24;
export default function CompanyDirectoryIndex() {
  const {setHeaderChrome}=useAppShell();
  const [saved]=useState(() => window.history.state?.recruitmentDirectory || {});
  const scroll=useRef<HTMLDivElement>(null), restore=useRef(Number(saved.top) || 0);
  const lastResult=useRef('');
  const [search,setSearch]=useState<string>(saved.search || '');
  const [page,setPage]=useState<number>(saved.page || 0),[count,setCount]=useState(0);
  const [query,setQuery]=useState<string>(saved.search || ''),[records,setRecords]=useState<Group[]>([]);
  const [loading,setLoading]=useState(true),[error,setError]=useState(false);
  const [load,setLoad]=useState(0),[newResults,setNewResults]=useState(false);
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
      try {
        const statuses=await readRecruitmentStatus(controller.signal);
        if(controller.signal.aborted) return;
        const sources=statuses.filter(r=>r.kind==='campus' || r.kind==='internship');
        const next=JSON.stringify(sources.map(r=>[r.kind,r.revision,r.source_export_date || null]));
        if(version!==null && version!==next) { setNewResults(true); return; }
        version=next;
      } catch { /* Retry the revision check on the next poll. */ }
    }
    void check();
    const timer=window.setInterval(()=>void check(),60000);
    window.addEventListener('focus',check);
    return ()=>{controller.abort();clearInterval(timer);window.removeEventListener('focus',check);};
  },[load]);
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
    {newResults && <div className="jobs-health"><button onClick={()=>{setNewResults(false);setLoad(load+1);}}>更新公司目录</button></div>}
    {error && records.length>0 && <div className="jobs-health" role="status">更新失败 · 显示上次结果<button onClick={()=>setLoad(load+1)}>重试</button></div>}
    <div className="jobs-results-head"><div className="jobs-counts"><h3>{query?'匹配公司':'招聘公司'} <span>{loading?'…':count.toLocaleString()}</span></h3></div></div>
    {loading ? <div className="jobs-empty" aria-busy="true">正在读取公司目录…</div> : (error && !records.length) || !isSupabaseConfigured ? <div className="jobs-empty"><h3>招聘公司目录暂不可用</h3><button onClick={()=>setLoad(load+1)}>重新读取</button><a href="#/hot-companies">返回公司核查</a></div> : !records.length ? <div className="jobs-empty"><h3>{query?'没有找到匹配公司':'暂无已同步的招聘公司'}</h3>{query && <button onClick={()=>setSearch('')}>清除搜索</button>}</div> :
      <div className="jobs-results jobs-cards">{records.map(group=>
        <article key={group.company} className="jobs-company-summary jobs-card">
          <header className="jobs-card-head">
            <div className="jobs-card-head-main">
              <h4 className="jobs-summary-title" title={group.company}>{group.company}</h4>
            </div>
            <span className="jobs-status-badge is-neutral">{group.announcement_count} 条</span>
          </header>
          <div className="jobs-card-body">
            <p className="jobs-summary-count">
              {[
                group.campus_count>0 ? `校招公告 ${group.campus_count} 条` : '',
                group.internship_count>0 ? `实习记录 ${group.internship_count} 条` : '',
              ].filter(Boolean).join(' · ') || `${group.announcement_count} 条招聘记录`}
            </p>
          </div>
          <footer className="jobs-row-end jobs-row-end-right">
            <div className="jobs-card-actions">
              {group.campus_count>0 && <a className="jobs-btn-directory" href={'#/hot-companies/campus/company/'+encodeURIComponent(group.company)}><span>校招公告 {group.campus_count}</span><ArrowRight size={13} strokeWidth={1.6} aria-hidden="true"/></a>}
              {group.internship_count>0 && <a className="jobs-btn-directory" href={'#/hot-companies/internships/company/'+encodeURIComponent(group.company)}><span>实习记录 {group.internship_count}</span><ArrowRight size={13} strokeWidth={1.6} aria-hidden="true"/></a>}
            </div>
          </footer>
        </article>)}</div>}
    {!loading && pages>1 && <nav className="jobs-pages" aria-label="招聘公司分页"><button disabled={!page} onClick={()=>changePage(page-1)} aria-label="上一页"><ChevronLeft size={16}/>上一页</button>
      <select aria-label="选择公司页" value={page} onChange={e=>changePage(Number(e.target.value))}>{Array.from({length:pages},(_,i)=><option key={i} value={i}>第 {i+1} / {pages} 页</option>)}</select>
      <button disabled={page>=pages-1} aria-label="下一页" onClick={()=>changePage(page+1)}>下一页<ChevronRight size={16}/></button></nav>}
  </div>;
}
