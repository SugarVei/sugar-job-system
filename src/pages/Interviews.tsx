import { useToast } from '../components/Toast';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Application, Interview, InterviewType, NewRecord } from '../types';
import { useCollection } from '../hooks/useCollection';
import { useAppShell } from '../contexts/AppShellContext';
import { useTheme } from '../contexts/ThemeContext';
import Modal from '../components/Modal';
import { Field, TextInput, TextArea, Select, PrimaryButton, GhostButton, FormError } from '../components/Field';
import { IconEye, IconTrash } from '../components/icons';
import { CARD } from '../lib/appHelpers';
import EmptyState from '../components/EmptyState';
import InterviewWeekGrid from '../components/InterviewWeekGrid';
import InterviewCalendarSidebar from '../components/InterviewCalendarSidebar';
import InterviewApplicationDetails from '../components/InterviewApplicationDetails';
import { interviewCompanyKey } from '../lib/interviewApplicationMatch';
import type { DateTime } from 'luxon';
import { interviewDate, interviewInputToISO, interviewTimeInput, moveInterviewToHour } from '../lib/interviewCalendar';
import ExperienceReader from '../components/ExperienceReader';
import '../components/ExperienceReader.css';

const TYPES: InterviewType[] = ['电话', '视频', '现场'];

const EVENT_COLORS = [
  { bg: '#ece8fb', bd: '#cfc6f2', ac: '#5a4fb0', sub: '#8076c4' },
  { bg: '#fbeec2', bd: '#ecd17e', ac: '#7a5a12', sub: '#9a7d2a' },
  { bg: '#dde8fb', bd: '#b3cbf0', ac: '#345b9a', sub: '#5c7fb5' },
  { bg: '#dcebd5', bd: '#b4d9ab', ac: '#2f5d36', sub: '#4a7a51' },
  { bg: '#fbe0d8', bd: '#f3b3a1', ac: '#a23d24', sub: '#bd6047' },
];

const empty: NewRecord<Interview> = {
  company_name: '',
  position_name: '',
  interview_time: '',
  round: '',
  interview_type: '视频',
  notes: '',
};

const startOfWeek = (date: DateTime) => date.startOf('week');
const addDays = (date: DateTime, days: number) => date.plus({ days });
const fmtMD = (date: DateTime) => `${date.month}/${date.day}`;
const sameDay = (a: DateTime, b: DateTime) => a.hasSame(b, 'day');
function parseDateKey(key: string): DateTime | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const date = interviewDate(key);
  return date.isValid ? date : null;
}
const toDateKey = (date: DateTime) => date.toISODate()!;
const toLocalInput = interviewTimeInput;

function moduleFromLocation(): 'calendar' | 'experience' {
  return window.location.hash.split('/')[2] === 'experience' ? 'experience' : 'calendar';
}

function ModuleToggle({ active }: { active: 'calendar' | 'experience' }) {
  return <nav aria-label="面试模块" className="interview-module-tabs">
    {([['calendar', '面试日历'], ['experience', '面试经验分享']] as const).map(([key, label]) =>
      <a key={key} href={`#/interviews/${key}`} aria-current={active === key ? 'page' : undefined}>{label}</a>
    )}
  </nav>;
}

export default function Interviews() {
  const { items, loading, create, update, remove } = useCollection<Interview>('interviews', {
    column: 'interview_time',
    ascending: true,
  });
  const { items: applications, loading: applicationsLoading, error: applicationsError } = useCollection<Application>('applications');
  const { registerAdd, query, interviewDateFilter, setInterviewDateFilter, setHeaderChrome } = useAppShell();
  const { theme } = useTheme();
  const [weekStart, setWeekStart] = useState(() => startOfWeek(interviewDate()));
  const [selectedCalendarDay, setSelectedCalendarDay] = useState(() => interviewDate().startOf('day'));
  const [calendarMonth, setCalendarMonth] = useState(() => interviewDate().startOf('month'));
  const [activeInterviewTypes, setActiveInterviewTypes] = useState<InterviewType[]>(TYPES);
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedInterviewId, setSelectedInterviewId] = useState<string | null>(null);
  const [linkError, setLinkError] = useState('');
  const [linking, setLinking] = useState(false);
  const [editing, setEditing] = useState<Interview | null>(null);
  const [form, setForm] = useState<NewRecord<Interview>>(empty);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [moving, setMoving] = useState<{ id: string; time: string } | null>(null);
  const [moveFeedback, setMoveFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const moveFeedbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [scrollSig, setScrollSig] = useState(0);
  const [activeModule, setActiveModule] = useState(moduleFromLocation);
  const [desktopCalendar, setDesktopCalendar] = useState(() => window.innerWidth >= 768);
  const companyRef = useRef<HTMLInputElement>(null);
  const selectedInterview = items.find(item => item.id === selectedInterviewId) ?? null;

  useEffect(() => {
    const readModule = () => setActiveModule(moduleFromLocation());
    window.addEventListener('hashchange', readModule);
    return () => window.removeEventListener('hashchange', readModule);
  }, []);

  useEffect(() => {
    registerAdd(() => openCreate());
    return () => registerAdd(null);
  }, [registerAdd]);

  useEffect(() => {
    const updateLayout = () => setDesktopCalendar(window.innerWidth >= 768);
    window.addEventListener('resize', updateLayout);
    return () => window.removeEventListener('resize', updateLayout);
  }, []);

  useEffect(() => () => {
    if (moveFeedbackTimer.current) clearTimeout(moveFeedbackTimer.current);
  }, []);

  useEffect(() => {
    setHeaderChrome({
      title: activeModule === 'experience' ? '面试经验分享' : '面试日历',
      searchPlaceholder: activeModule === 'calendar' ? '搜索公司、岗位…' : null,
      showAdd: activeModule === 'calendar',
      contentScroll: activeModule === 'experience' || !desktopCalendar,
      inlineContent: <ModuleToggle active={activeModule} />,
    });
    return () => setHeaderChrome(null);
  }, [activeModule, desktopCalendar, setHeaderChrome]);

  useEffect(() => {
    if (!interviewDateFilter) return;
    const d = parseDateKey(interviewDateFilter);
    if (d) { setWeekStart(startOfWeek(d)); setSelectedCalendarDay(d); }
  }, [interviewDateFilter]);

  useEffect(() => {
    setCalendarMonth(weekStart.startOf('month'));
  }, [weekStart]);

  const weekDays = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
  const weekEnd = addDays(weekStart, 6);
  const focusDay = interviewDateFilter ? parseDateKey(interviewDateFilter) : null;

  const eventsByDay = useMemo(() => {
    const cols: { ev: Interview; date: DateTime }[][] = Array.from({ length: 7 }, () => []);
    items.forEach((ev) => {
      const interviewTime = moving?.id === ev.id ? moving.time : ev.interview_time;
      if (!interviewTime) return;
      if (query) {
        const q = query.toLowerCase();
        const hit = [ev.company_name, ev.position_name, ev.round, ev.notes]
          .filter(Boolean)
          .some((v) => (v as string).toLowerCase().includes(q));
        if (!hit) return;
      }
      const dt = interviewDate(interviewTime);
      if (!dt.isValid) return;
      if (!activeInterviewTypes.includes(ev.interview_type ?? '视频')) return;
      for (let i = 0; i < 7; i++) {
        if (sameDay(dt, weekDays[i])) cols[i].push({ ev, date: dt });
      }
    });
    return cols;
  }, [items, moving, weekDays, query, activeInterviewTypes]);

  const navigateWeek = (offset: number) => {
    const next = offset === 0 ? startOfWeek(interviewDate()) : addDays(weekStart, offset * 7);
    setWeekStart(next);
    setSelectedCalendarDay(offset === 0 ? interviewDate().startOf('day') : next);
  };

  const selectCalendarDay = (day: DateTime) => {
    setWeekStart(startOfWeek(day));
    setSelectedCalendarDay(day);
  };

  const toggleInterviewType = (type: InterviewType) => {
    setActiveInterviewTypes(current => current.includes(type) ? current.filter(item => item !== type) : [...current, type]);
  };

  const dayList = useMemo(() => {
    if (!focusDay) return null;
    return items
      .filter((ev) => {
        if (!ev.interview_time) return false;
        if (!sameDay(interviewDate(ev.interview_time), focusDay)) return false;
        if (!query) return true;
        const q = query.toLowerCase();
        return [ev.company_name, ev.position_name, ev.round, ev.notes]
          .filter(Boolean)
          .some((v) => (v as string).toLowerCase().includes(q));
      })
      .sort((a, b) => new Date(a.interview_time!).getTime() - new Date(b.interview_time!).getTime());
  }, [items, focusDay, query]);

  const openCreate = (prefill?: DateTime) => {
    setEditing(null);
    const next = { ...empty };
    if (prefill) {
      next.interview_time = prefill.toFormat("yyyy-MM-dd'T'HH:mm");
    }
    setForm(next);
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (ev: Interview) => {
    setSelectedInterviewId(null);
    setEditing(ev);
    setForm({
      company_name: ev.company_name,
      position_name: ev.position_name ?? '',
      interview_time: ev.interview_time ? toLocalInput(ev.interview_time) : '',
      round: ev.round ?? '',
      interview_type: ev.interview_type ?? '视频',
      notes: ev.notes ?? '',
    });
    setFormError('');
    setModalOpen(true);
  };

  const openDetails = (ev: Interview) => {
    setLinkError('');
    setSelectedInterviewId(ev.id);
  };

  const toast = useToast();
  const movingLock = useRef(false);
  const latestInterviews = useRef(items);
  useEffect(() => { latestInterviews.current = items; }, [items]);
  const moveInterview = async (ev: Interview, day: DateTime, hour: number) => {
    if (movingLock.current || !ev.interview_time) return;
    let nextTime: string;
    try {
      nextTime = moveInterviewToHour(ev.interview_time, day, hour);
    } catch (error) {
      setMoveFeedback({ text: error instanceof Error ? error.message : String(error), error: true });
      return;
    }
    if (new Date(nextTime).getTime() === new Date(ev.interview_time).getTime()) return;

    if (moveFeedbackTimer.current) clearTimeout(moveFeedbackTimer.current);
    setMoveFeedback(null);
    movingLock.current = true;
    setMoving({ id: ev.id, time: nextTime });
    try {
      await update(ev.id, { interview_time: nextTime });
      toast.success(`${ev.company_name} · 改期已保存`, { action: { label: '撤销', onClick: async () => {
        const current = latestInterviews.current.find(item => item.id === ev.id);
        if (!current || current.interview_time !== nextTime || movingLock.current) throw new Error('安排已发生变化，请在日历确认后修改');
        movingLock.current = true; setMoving({ id: ev.id, time: ev.interview_time! });
        try { await update(ev.id, { interview_time: ev.interview_time }); toast.info('已恢复原面试时间'); }
        finally { movingLock.current = false; setMoving(null); }
      } } });
      const next = interviewDate(nextTime);
      setMoveFeedback({ text: `已改期至 ${next.month}月${next.day}日 ${toLocalInput(nextTime).slice(11, 16)}`, error: false });
    } catch (error) {
      toast.error('改期保存失败，已恢复原安排');
      setMoveFeedback({ text: `改期失败：${error instanceof Error ? error.message : String(error)}`, error: true });
    } finally {
      movingLock.current = false;
      setMoving(null);
      moveFeedbackTimer.current = setTimeout(() => setMoveFeedback(null), 5000);
    }
  };

  const linkApplication = async (ev: Interview, application: Application) => {
    if (ev.application_id === application.id) return;
    setLinkError('');
    setLinking(true);
    try {
      await update(ev.id, { application_id: application.id });
    } catch (error) {
      setLinkError(`关联失败：${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setLinking(false);
    }
  };

  const save = async () => {
    if (!form.company_name.trim()) {
      setFormError('「公司名称」为必填项，请补全后再保存。');
      setScrollSig((n) => n + 1);
      setTimeout(() => companyRef.current?.focus(), 320);
      return;
    }
    setFormError('');
    setSaving(true);
    try {
      const payload: NewRecord<Interview> = {
        ...form,
        interview_time: form.interview_time ? interviewInputToISO(form.interview_time) : null,
      };
      if (editing?.application_id) {
        const linked = applications.find(application => application.id === editing.application_id);
        const companyChanged = interviewCompanyKey(editing.company_name) !== interviewCompanyKey(form.company_name);
        const roleChanged = form.position_name?.trim() && form.position_name.trim() !== editing.position_name?.trim();
        if (companyChanged || (roleChanged && linked?.position_name !== form.position_name?.trim())) payload.application_id = null;
      }
      if (editing) await update(editing.id, payload);
      else await create(payload);
      setModalOpen(false);
    } catch (e) {
      setFormError('保存失败：' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setSaving(false);
    }
  };

  const del = async (ev: Interview) => {
    if (!confirm(`确定删除「${ev.company_name}」的面试吗？`)) return;
    await remove(ev.id);
  };



  return (
    <div className={activeModule === 'experience' ? 'interview-reader-page' : 'interview-calendar-page flex flex-col gap-[12px] animate-rise'}>
      {activeModule === 'experience' ? <ExperienceReader /> : <>
      {focusDay && (
        <Modal open title="当天面试安排" onClose={() => setInterviewDateFilter(null)}>
        <div style={{ ...CARD, padding: '14px 18px', borderRadius: 18, border: '1px solid #d8e8d2', background: '#f4faf1' }}>
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <div style={{ fontFamily: 'Geist', fontWeight: 700, fontSize: 15 }}>
                {focusDay.month} 月 {focusDay.day} 日面试
              </div>
              <div style={{ fontSize: 12.5, color: '#6b665c', marginTop: 3 }}>
                来自总览日历 · 共 {dayList?.length ?? 0} 场
              </div>
            </div>
            <div className="flex gap-2">
              <GhostButton onClick={() => { openCreate(focusDay.set({ hour: 10, minute: 0 })); setInterviewDateFilter(null); }}>
                当天新增
              </GhostButton>
              <GhostButton onClick={() => setInterviewDateFilter(null)}>清除日期筛选</GhostButton>
            </div>
          </div>
          {dayList && dayList.length > 0 ? (
            <div className="flex flex-col gap-2" style={{ marginTop: 12 }}>
              {dayList.map((ev, idx) => {
                const col = EVENT_COLORS[idx % EVENT_COLORS.length];
                const t = interviewDate(ev.interview_time!);
                return (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => { setInterviewDateFilter(null); openDetails(ev); }}
                    className="btn-press"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      padding: '12px 14px',
                      borderRadius: 14,
                      border: `1px solid ${col.bd}`,
                      background: col.bg,
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, color: col.ac }}>{ev.company_name} · {ev.round || '面试'}</div>
                      <div style={{ fontSize: 12.5, color: col.sub, marginTop: 3 }}>
                        {t.toFormat('HH:mm')}
                        {ev.position_name ? ` · ${ev.position_name}` : ''}
                        {ev.interview_type ? ` · ${ev.interview_type}` : ''}
                      </div>
                    </div>
                    <span style={{ fontSize: 12, fontWeight: 700, color: col.ac }}>查看详情</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div style={{ fontSize: 13, color: 'var(--sugar-ink-tertiary)', marginTop: 10 }}>这天还没有面试安排。</div>
          )}
        </div>
        </Modal>
      )}

      {loading ? (
        <EmptyState text="加载中…" />
      ) : (
        <>
          <div className="interview-board">
            <InterviewCalendarSidebar
              month={calendarMonth}
              weekStart={weekStart}
              selectedDay={selectedCalendarDay}
              interviews={items}
              visibleCount={eventsByDay.flat().length}
              activeTypes={activeInterviewTypes}
              onMonthChange={offset => setCalendarMonth(current => current.plus({ months: offset }).startOf('month'))}
              onSelectDay={selectCalendarDay}
              onToggleType={toggleInterviewType}
              onCreate={() => openCreate()}
            />
            <section className="interview-schedule" aria-label="本周面试日程">
              <div className="interview-schedule-toolbar">
                <div className="interview-schedule-title">
                  <h2>{weekStart.year} 年 {weekStart.month} 月</h2>
                  <span className="interview-schedule-range">{fmtMD(weekStart)} – {fmtMD(weekEnd)}</span>
                </div>
                <div className="interview-schedule-nav">
                  <button type="button" aria-label="上一周" onClick={() => navigateWeek(-1)}>‹</button>
                  <button type="button" onClick={() => navigateWeek(0)}>今天</button>
                  <button type="button" aria-label="下一周" onClick={() => navigateWeek(1)}>›</button>
                </div>
              </div>
              <InterviewWeekGrid days={weekDays} entries={eventsByDay} onCreate={openCreate} onOpen={openDetails} onDay={day => setInterviewDateFilter(toDateKey(day))} onMove={(ev, day, hour) => { void moveInterview(ev, day, hour); }} movingId={moving?.id ?? null} />
              {moveFeedback && <div className={`interview-move-feedback${moveFeedback.error ? ' is-error' : ''}`} role={moveFeedback.error ? 'alert' : 'status'}>{moveFeedback.text}</div>}
            </section>
          </div>

          {/* 移动端列表 */}
          <div className="md:hidden" style={{ ...CARD, padding: 18, borderRadius: 18 }}>
            <div style={{ fontFamily: 'Geist', fontWeight: 700, marginBottom: 12 }}>本周面试 · 北京时间 GMT+8</div>
            {eventsByDay.flat().length === 0 ? (
              <EmptyState text="本周暂无面试，点右上角新增。" actionLabel="新增面试" onAction={() => openCreate()} />
            ) : (
              <div className="flex flex-col gap-2">
                {eventsByDay.flat().map(({ ev, date }, idx) => {
                  const col = EVENT_COLORS[idx % EVENT_COLORS.length];
                  return (
                    <div
                      key={ev.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 10,
                        padding: 12,
                        borderRadius: 13,
                        background: col.bg,
                        border: `1px solid ${col.bd}`,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <button type="button" onClick={() => openDetails(ev)} style={{ display: 'block', border: 0, padding: 0, background: 'transparent', fontWeight: 700, color: col.ac, textAlign: 'left', cursor: 'pointer' }}>{ev.company_name}</button>
                        <div style={{ fontSize: 12, color: col.sub, marginTop: 3 }}>
                          {fmtMD(date)} {date.toFormat('HH:mm')}
                          {ev.position_name ? ` · ${ev.position_name}` : ''}
                        </div>
                      </div>
                      <div className="flex gap-1 flex-none">
                        <button type="button" aria-label="查看详情" className="btn-press" onClick={() => openDetails(ev)} style={iconBtn}>
                          <IconEye size={14} />
                        </button>
                        <button type="button" aria-label="删除" className="btn-press" onClick={() => void del(ev)} style={iconBtn}>
                          <IconTrash size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      <InterviewApplicationDetails
        key={selectedInterviewId ?? 'closed'}
        interview={selectedInterview}
        applications={applications}
        loading={applicationsLoading}
        applicationsError={applicationsError}
        linkError={linkError}
        linking={linking}
        onClose={() => setSelectedInterviewId(null)}
        onEdit={openEdit}
        onLink={linkApplication}
      />

      <Modal
        open={modalOpen}
        title={editing ? '编辑面试' : '新增面试'}
        onClose={() => setModalOpen(false)}
        scrollTopSignal={scrollSig}
        footer={
          <>
            {editing && (
              <GhostButton
                onClick={() => {
                  void del(editing);
                  setModalOpen(false);
                }}
                style={{ marginRight: 'auto', color: '#a23d24' }}
              >
                删除
              </GhostButton>
            )}
            <GhostButton onClick={() => setModalOpen(false)}>取消</GhostButton>
            <PrimaryButton accent={theme.accent} onClick={() => void save()} disabled={saving}>
              {saving ? '保存中...' : '保存'}
            </PrimaryButton>
          </>
        }
      >
        <FormError message={formError} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3">
          <Field label="公司名称 *">
            <TextInput
              ref={companyRef}
              value={form.company_name}
              onChange={(e) => setForm({ ...form, company_name: e.target.value })}
              placeholder="如：美团"
            />
          </Field>
          <Field label="岗位名称">
            <TextInput value={form.position_name ?? ''} onChange={(e) => setForm({ ...form, position_name: e.target.value })} placeholder="如：产品经理" />
          </Field>
          <Field label="面试时间（北京时间 GMT+8）">
            <TextInput type="datetime-local" value={form.interview_time ?? ''} onChange={(e) => setForm({ ...form, interview_time: e.target.value })} />
          </Field>
          <Field label="轮次">
            <TextInput value={form.round ?? ''} onChange={(e) => setForm({ ...form, round: e.target.value })} placeholder="如：一面 / HR面" />
          </Field>
          <Field label="形式">
            <Select value={form.interview_type ?? '视频'} onChange={(e) => setForm({ ...form, interview_type: e.target.value as InterviewType })}>
              {TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="备注">
          <TextArea value={form.notes ?? ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="面试官、会议室、准备事项…" />
        </Field>
      </Modal>
      </>}
    </div>
  );
}

const iconBtn: React.CSSProperties = {
  width: 34,
  height: 34,
  borderRadius: 10,
  border: '1px solid #e4ddcf',
  background: '#fffdf8',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  color: '#6b665c',
};
