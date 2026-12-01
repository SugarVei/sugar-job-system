import { useCallback, useEffect, useRef, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { RecruitmentFields, RecruitmentRecord, RecruitmentSection, RecruitmentStatus } from '../lib/recruitmentBrowser';

const PAGE_SIZE = 500;
type Section = Exclude<RecruitmentSection,'directory'>;
function recordsPage(section: Section, ready: string[], offset: number, signal: AbortSignal) {
  let query = supabase.from('feishu_recruitment_records').select('id,kind,fields',offset ? undefined : {count:'exact'})
    .eq('archived',false).in('kind',ready);
  if (section === 'campus') query = query.eq('kind','campus');
  else if (section === 'internships') query = query.or('kind.eq.internship,fields->>batch.ilike.*实习*');
  else query = query.or('kind.eq.directory,fields->>nature.ilike.*国企*,fields->>nature.ilike.*央企*,fields->>nature.ilike.*国有*,fields->>nature.ilike.*中央企业*,fields->>nature.ilike.*事业单位*');
  return query.order('id').range(offset,offset+PAGE_SIZE-1).abortSignal(signal);
}
type Snapshot = { statuses: RecruitmentStatus[]; rows: RecruitmentRecord[]; revision: string };
const empty: Snapshot = { statuses: [], rows: [], revision: '' };
const knownKinds = new Set(['campus','internship','directory']);
const fieldKeys: Array<keyof RecruitmentFields> = ['company','title','roles','city','education','cohort','industry','nature','batch','deadline','updatedDate','sourceUrl','applyUrl','officialUrl','sourceLabel','sourceExportDate','sourceDateLabel','recordType','startDate','daysPerWeek','salary','conversion','sourceNote','checkedDate','linkState'];

function version(statuses: RecruitmentStatus[]) {
  // Failed checks and unchanged successful checks have their own timestamps.
  return JSON.stringify(statuses.filter(s => Number(s.revision)>0).map(s => [s.kind,s.revision,s.source_export_date || null]));
}
export async function readRecruitmentStatus(signal: AbortSignal) {
  // Older databases have the same status table without workbook provenance columns.
  const { data, error } = await supabase.from('feishu_recruitment_status').select('*').order('kind').abortSignal(signal);
  if (error) throw error;
  return (data || []) as RecruitmentStatus[];
}
async function fetchSnapshot(section: Section, statuses: RecruitmentStatus[], signal: AbortSignal): Promise<Snapshot> {
  const rows: RecruitmentRecord[] = [], seen = new Set<string>();
  const ready = statuses.filter(s=>Number(s.revision)>0).map(s=>s.kind);
  if (ready.length) {
    const first = await recordsPage(section,ready,0,signal);
    if (first.error || !first.data || first.count === null) throw new Error('SOURCE_SNAPSHOT_UNAVAILABLE');
    const expected = first.count;
    function add(entries: NonNullable<typeof first.data>) {
      for (const entry of entries) {
        if (!entry.id || seen.has(entry.id) || !knownKinds.has(entry.kind) || !entry.fields) throw new Error('SOURCE_SNAPSHOT_INVALID');
        const fields: RecruitmentFields = {};
        for (const key of fieldKeys) if (typeof entry.fields[key] === 'string') fields[key] = entry.fields[key].trim();
        if (!fields.company && !fields.title) throw new Error('SOURCE_RECORD_INVALID');
        rows.push({id:entry.id,kind:entry.kind,fields});
        seen.add(entry.id);
      }
    }
    add(first.data);
    for (let offset=PAGE_SIZE; offset<expected; offset+=3*PAGE_SIZE) {
      const pages = [offset,offset+PAGE_SIZE,offset+2*PAGE_SIZE].filter(start=>start<expected);
      const results = await Promise.all(pages.map(start=>recordsPage(section,ready,start,signal)));
      for (const result of results) {
        if (result.error || !result.data) throw new Error('SOURCE_PAGINATION_INCOMPLETE');
        add(result.data);
      }
    }
    if (rows.length !== expected) throw new Error('SOURCE_PAGINATION_INCOMPLETE');
    const verified = await readRecruitmentStatus(signal);
    if (version(verified) !== version(statuses)) throw new Error('SOURCE_CHANGED_DURING_READ');
    statuses = verified;
  }
  return { rows, statuses, revision:version(statuses) };
}

export function useRecruitmentFeed(section: Section) {
  const [snapshot,setSnapshot] = useState(empty);
  const [health,setHealth] = useState<RecruitmentStatus[]>([]);
  const [pending,setPending] = useState(false);
  const [loading,setLoading] = useState(true);
  const [error,setError] = useState(false);
  const active = useRef<AbortController | null>(null), revision = useRef<string | null>(null);
  const check = useCallback(async (apply: boolean) => {
    if (active.current) {
      if (!apply) return;
      active.current.abort();
    }
    if (!isSupabaseConfigured) { setLoading(false); return; }
    const controller = new AbortController();
    active.current = controller;
    if (apply) setLoading(true);
    try {
      const statuses = await readRecruitmentStatus(controller.signal);
      if (controller.signal.aborted) return;
      setHealth(statuses);
      const next = version(statuses);
      if (revision.current === null || (apply && revision.current !== next)) {
        let response: Snapshot;
        try {
          response = await fetchSnapshot(section,statuses,controller.signal);
        } catch (failure) {
          if (controller.signal.aborted || !(failure instanceof Error) || !['SOURCE_CHANGED_DURING_READ','SOURCE_PAGINATION_INCOMPLETE','SOURCE_SNAPSHOT_INVALID'].includes(failure.message)) throw failure;
          response = await fetchSnapshot(section,await readRecruitmentStatus(controller.signal),controller.signal);
        }
        if (controller.signal.aborted) return;
        setSnapshot(response);
        setHealth(response.statuses);
        revision.current=response.revision;
        setPending(false);
      } else setPending(revision.current !== next);
      setError(false);
    } catch { if (!controller.signal.aborted) { if (revision.current === null) revision.current='[]'; setError(true); } }
    finally { if (!controller.signal.aborted) { setLoading(false); active.current=null; } }
  },[section]);
  useEffect(() => {
    void check(false);
    const visible = () => { if (document.visibilityState === 'visible') void check(false); };
    const timer = window.setInterval(visible,60000);
    window.addEventListener('online',visible);
    window.addEventListener('focus',visible);
    document.addEventListener('visibilitychange',visible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online',visible);
      window.removeEventListener('focus',visible);
      document.removeEventListener('visibilitychange',visible);
      active.current?.abort();
      active.current=null;
    };
  },[check]);
  return { snapshot, health, pending, loading, error, refresh:() => check(true) };
}
