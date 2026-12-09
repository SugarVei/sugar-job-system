import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  KeyRound,
  Link2,
  LoaderCircle,
  MapPin,
  PencilLine,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useAppShell } from '../../contexts/AppShellContext';
import { useAutofillProfile } from '../../hooks/useAutofillProfile';
import { useExtensionDevices } from '../../hooks/useExtensionDevices';
import { resumeAssistantApi } from '../../lib/resumeAssistantApi';
import { overallCompleteness } from '../../lib/resumeAssistantProfile';
import type { AiCredentialStatus } from '../../types/resumeAssistant';
import { PairExtensionDrawer } from './PairExtensionDrawer';
import { ProfileEditor } from './ProfileEditor';

type QueuedJobItem = {
  id: string;
  company_name: string;
  position_name: string;
  city: string | null;
  channel: string | null;
  job_url: string | null;
  match_score: number | null;
  match_summary: string | null;
  notes: string | null;
  updated_at: string;
};

type ConfigPanel = 'devices' | 'ai' | 'profile' | null;
type QueueFilter = 'all' | 'high' | 'referral';

const AI_VENDORS = [
  { id: 'deepseek', label: 'DeepSeek (推荐)', short: 'DeepSeek' },
  { id: 'qwen', label: '通义千问', short: '通义千问' },
  { id: 'kimi', label: 'Kimi 月之暗面', short: 'Kimi' },
  { id: 'openai', label: 'OpenAI', short: 'OpenAI' },
  { id: 'gemini', label: 'Google Gemini', short: 'Gemini' },
  { id: 'zhipu', label: '智谱 GLM', short: '智谱 GLM' },
  { id: 'minimax', label: 'MiniMax', short: 'MiniMax' },
];

const DEFAULT_VISIBLE_LEADS = 6;

function extractReferralCode(notes: string | null): string {
  return (notes ?? '').match(/可用内推码[：:]\s*([^\s\n]+)/)?.[1] ?? '';
}

export function CopilotWorkspace({
  onToast,
  navSlot,
}: {
  onToast: (msg: string) => void;
  navSlot?: ReactNode;
}) {
  const { navigate } = useAppShell();
  const {
    devices,
    pairCode,
    pairExpiresAt,
    localOnly: deviceLocalOnly,
    requestPair,
    revoke,
    refresh: refreshDevices,
    closePair,
  } = useExtensionDevices();
  const {
    profile,
    setProfile,
    saving,
    localOnly: profileLocalOnly,
    save: saveProfile,
  } = useAutofillProfile();

  const [credential, setCredential] = useState<AiCredentialStatus | null>(null);
  const [aiProvider, setAiProvider] = useState('deepseek');
  const [aiKeyInput, setAiKeyInput] = useState('');
  const [savingKey, setSavingKey] = useState(false);

  const [activePanel, setActivePanel] = useState<ConfigPanel>(null);
  const [showAdvancedSearch, setShowAdvancedSearch] = useState(false);

  const [keywords, setKeywords] = useState('');
  const [cities, setCities] = useState('');
  const [route, setRoute] = useState<'all' | 'campus' | 'internship' | 'social'>('all');
  const [searchProvider, setSearchProvider] = useState<'auto' | 'tavily' | 'serper'>('auto');
  const [searchApiKey, setSearchApiKey] = useState('');
  const [hunting, setHunting] = useState(false);
  const [queuedJobs, setQueuedJobs] = useState<QueuedJobItem[]>([]);
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [showAllLeads, setShowAllLeads] = useState(false);
  const [expandedSummaryIds, setExpandedSummaryIds] = useState<Set<string>>(() => new Set());

  const loadCloudState = useCallback(async () => {
    try {
      const [credRes, ctxRes] = await Promise.all([
        resumeAssistantApi.getAiCredentialStatus().catch(() => ({ credential: null })),
        resumeAssistantApi.getCopilotContext().catch(() => null),
      ]);
      setCredential(credRes.credential);
      if (credRes.credential?.provider) {
        setAiProvider(credRes.credential.provider);
      }
      if (ctxRes?.queuedJobs) {
        setQueuedJobs(ctxRes.queuedJobs);
      }
    } catch {
      // Handled gracefully when offline or demo mode
    }
  }, []);

  useEffect(() => {
    void loadCloudState();
  }, [loadCloudState]);

  const togglePanel = (panel: Exclude<ConfigPanel, null>) => {
    setActivePanel((cur) => (cur === panel ? null : panel));
  };

  const toggleSummary = (id: string) => {
    setExpandedSummaryIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSaveAiKey = async () => {
    if (!aiKeyInput.trim()) {
      onToast('请先粘贴对应厂商的 API Key');
      return;
    }
    setSavingKey(true);
    try {
      const res = await resumeAssistantApi.saveAiCredential(aiProvider, aiKeyInput.trim());
      setCredential(res.credential);
      setAiKeyInput('');
      onToast(`云端 ${aiProvider} 密钥已加密保存，浏览器插件将自动共享使用`);
      setActivePanel(null);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '保存密钥失败');
    } finally {
      setSavingKey(false);
    }
  };

  const handleRunHunt = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!keywords.trim()) {
      onToast('请输入目标岗位关键词（如：前端开发、AI Agent）');
      return;
    }
    setHunting(true);
    try {
      const res = await resumeAssistantApi.huntJobs({
        keywords: keywords.trim(),
        cities: cities.trim(),
        route,
        searchProvider,
        searchApiKey: searchApiKey.trim() || undefined,
        saveToQueue: true,
      });
      await loadCloudState();
      const src = res.sources.join(' + ') || 'AI 检索';
      onToast(`通过「${src}」搜寻到 ${res.leads.length} 个匹配岗位，已同步至插件与待投递队列`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : '搜岗执行失败');
    } finally {
      setHunting(false);
    }
  };

  const handleDismissLead = async (id: string) => {
    try {
      await resumeAssistantApi.dismissQueuedLead(id);
      setQueuedJobs((prev) => prev.filter((item) => item.id !== id));
      onToast('已从待投队列移除');
    } catch (err) {
      onToast(err instanceof Error ? err.message : '移除失败');
    }
  };

  const completeness = overallCompleteness(profile);
  const activeVendorShort =
    AI_VENDORS.find((v) => v.id === credential?.provider)?.short ?? credential?.provider;
  const hasCustomSearch = searchProvider !== 'auto' || Boolean(searchApiKey.trim());

  const highMatchCount = useMemo(
    () => queuedJobs.filter((j) => typeof j.match_score === 'number' && j.match_score >= 85).length,
    [queuedJobs],
  );
  const referralCount = useMemo(
    () => queuedJobs.filter((j) => Boolean(extractReferralCode(j.notes))).length,
    [queuedJobs],
  );
  const filteredJobs = useMemo(() => {
    if (queueFilter === 'high') {
      return queuedJobs.filter((j) => typeof j.match_score === 'number' && j.match_score >= 85);
    }
    if (queueFilter === 'referral') {
      return queuedJobs.filter((j) => Boolean(extractReferralCode(j.notes)));
    }
    return queuedJobs;
  }, [queuedJobs, queueFilter]);

  const visibleJobs = showAllLeads ? filteredJobs : filteredJobs.slice(0, DEFAULT_VISIBLE_LEADS);
  const hiddenCount = Math.max(0, filteredJobs.length - visibleJobs.length);

  return (
    <div className="copilot-hub-stack">
      {/* 1. 顶部融合栏：左侧主导航 + 右侧 3 个状态药丸 */}
      <div className="copilot-fusion-bar">
        {navSlot}
        <div className="copilot-status-pills" aria-label="云端与插件配置状态">
          <button
            type="button"
            className={`copilot-pill-btn${activePanel === 'devices' ? ' is-open' : ''}`}
            aria-expanded={activePanel === 'devices'}
            onClick={() => togglePanel('devices')}
          >
            <span className={`copilot-pill-dot${devices.length ? ' is-ok' : ''}`} />
            <span>{devices.length ? `插件 ${devices.length} 台` : '连接插件'}</span>
            <ChevronDown size={13} className="copilot-pill-chevron" />
          </button>

          <button
            type="button"
            className={`copilot-pill-btn${activePanel === 'ai' ? ' is-open' : ''}`}
            aria-expanded={activePanel === 'ai'}
            onClick={() => togglePanel('ai')}
          >
            <span className={`copilot-pill-dot${credential ? ' is-ok' : ''}`} />
            <span>{credential ? activeVendorShort : '配置 AI'}</span>
            <ChevronDown size={13} className="copilot-pill-chevron" />
          </button>

          <button
            type="button"
            className={`copilot-pill-btn is-accent${activePanel === 'profile' ? ' is-open' : ''}`}
            aria-expanded={activePanel === 'profile'}
            onClick={() => togglePanel('profile')}
          >
            <PencilLine size={13} />
            <span>简历 {completeness}%</span>
          </button>
        </div>
      </div>

      {/* 按需展开的互斥设置抽屉 */}
      {activePanel === 'devices' && (
        <section className="surface copilot-drawer-card" aria-label="浏览器插件连接管理">
          <div className="copilot-drawer-head">
            <div className="copilot-drawer-title">
              <h3>浏览器插件云端连接</h3>
              <span className={`badge ${devices.length ? 'success' : 'neutral'}`}>
                {devices.length ? `已连 ${devices.length} 台` : '待连接'}
              </span>
            </div>
            <div className="copilot-drawer-actions">
              <button type="button" className="button primary" onClick={() => void requestPair()}>
                <Link2 size={14} /> 生成 6 位配对码
              </button>
              <button
                type="button"
                className="button outline"
                onClick={() => void refreshDevices()}
                aria-label="刷新设备列表"
              >
                <RefreshCw size={14} /> 刷新
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label="关闭插件面板"
                onClick={() => setActivePanel(null)}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {devices.length > 0 ? (
            <div className="copilot-device-list">
              {devices.map((dev) => (
                <div className="copilot-device-row" key={dev.id}>
                  <span>
                    <strong>{dev.display_name}</strong>
                    {dev.extension_version ? ` · v${dev.extension_version}` : ''}
                  </span>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => void revoke(dev.id).then(() => onToast('已解除该设备绑定'))}
                  >
                    <Trash2 size={14} /> 解绑
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p className="copilot-drawer-hint">
              安装 Sugar Copilot 侧边栏插件后，在插件点击「一键自动连接」或使用 6 位配对码绑定。
            </p>
          )}
        </section>
      )}

      {activePanel === 'ai' && (
        <section className="surface copilot-drawer-card" aria-label="云端 AI 引擎配置">
          <div className="copilot-drawer-head">
            <div className="copilot-drawer-title">
              <h3>云端共享 AI 引擎</h3>
              <span className={`badge ${credential ? 'success' : 'neutral'}`}>
                {credential ? `${credential.provider} · ****${credential.last4}` : '未配置'}
              </span>
            </div>
            <button
              type="button"
              className="icon-button"
              aria-label="关闭 AI 配置面板"
              onClick={() => setActivePanel(null)}
            >
              <X size={16} />
            </button>
          </div>

          <div className="copilot-inline-inputs">
            <select
              className="copilot-control"
              value={aiProvider}
              onChange={(e) => setAiProvider(e.target.value)}
              aria-label="选择 AI 服务商"
            >
              {AI_VENDORS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
            <input
              className="copilot-control"
              type="password"
              placeholder="输入 API Key (sk-...)"
              value={aiKeyInput}
              onChange={(e) => setAiKeyInput(e.target.value)}
            />
            <button
              type="button"
              className="button primary"
              disabled={savingKey}
              onClick={() => void handleSaveAiKey()}
            >
              <KeyRound size={15} /> {savingKey ? '保存中…' : '保存密钥'}
            </button>
          </div>
          <p className="copilot-drawer-hint">
            密钥加密保存在云端，供自动搜岗、简历匹配与插件自动填表共用。
          </p>
        </section>
      )}

      {activePanel === 'profile' && (
        <section className="surface copilot-drawer-card" aria-label="云端标准简历编辑器">
          <div className="copilot-drawer-head">
            <div className="copilot-drawer-title">
              <h3>云端标准简历</h3>
              <span className="badge neutral">完整度 {completeness}%</span>
            </div>
            <button
              type="button"
              className="text-button"
              onClick={() => setActivePanel(null)}
            >
              收起编辑器 <ChevronUp size={15} />
            </button>
          </div>
          <ProfileEditor
            profile={profile}
            setProfile={setProfile}
            onSave={() => {
              void saveProfile().then((ok) => {
                onToast(
                  ok
                    ? '云端标准简历已保存，插件侧边栏可立即同步使用'
                    : '当前为离线草稿模式，已保存在本地',
                );
              });
            }}
            saving={saving}
            localOnly={profileLocalOnly}
            credential={credential}
          />
        </section>
      )}

      {/* 2. Spotlight 一体化命令搜岗条 */}
      <div className="copilot-search-wrap">
        <form className="copilot-command-bar" onSubmit={(e) => void handleRunHunt(e)}>
          <label className="copilot-cmd-field">
            <Search size={15} className="copilot-cmd-icon" />
            <input
              aria-label="目标岗位关键词"
              placeholder="岗位关键词，如：工业工程师、前端开发"
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
            />
          </label>

          <span className="copilot-cmd-divider" aria-hidden="true" />

          <label className="copilot-cmd-field is-city">
            <MapPin size={15} className="copilot-cmd-icon" />
            <input
              aria-label="意向城市"
              placeholder="意向城市，如：深圳、上海"
              value={cities}
              onChange={(e) => setCities(e.target.value)}
            />
          </label>

          <span className="copilot-cmd-divider" aria-hidden="true" />

          <select
            className="copilot-cmd-select"
            aria-label="招聘通道"
            value={route}
            onChange={(e) =>
              setRoute(e.target.value as 'all' | 'campus' | 'internship' | 'social')
            }
          >
            <option value="all">全部通道</option>
            <option value="campus">应届校招</option>
            <option value="internship">实习招聘</option>
            <option value="social">社招直投</option>
          </select>

          <button
            type="button"
            className={`copilot-cmd-gear${showAdvancedSearch ? ' is-open' : ''}${hasCustomSearch ? ' has-dot' : ''}`}
            aria-expanded={showAdvancedSearch}
            aria-label="高级搜索 API 配置"
            title="外部搜索 API（Tavily / Serper）"
            onClick={() => setShowAdvancedSearch((v) => !v)}
          >
            <SlidersHorizontal size={15} />
          </button>

          <button type="submit" className="copilot-cmd-submit" disabled={hunting}>
            {hunting ? <LoaderCircle size={15} className="spin" /> : <Sparkles size={15} />}
            <span>{hunting ? '搜寻中…' : 'AI 搜岗'}</span>
          </button>
        </form>

        {showAdvancedSearch && (
          <div className="surface copilot-advanced-bar">
            <label className="copilot-adv-field">
              <span>外部搜索 API</span>
              <select
                className="copilot-control"
                value={searchProvider}
                onChange={(e) => setSearchProvider(e.target.value as 'auto' | 'tavily' | 'serper')}
              >
                <option value="auto">自动优选 (Tavily / Serper)</option>
                <option value="tavily">Tavily Search API</option>
                <option value="serper">Serper Google API</option>
              </select>
            </label>
            <label className="copilot-adv-field is-key">
              <span>外部搜索 API Key（选填，留空走服务端默认配置）</span>
              <input
                className="copilot-control"
                type="password"
                placeholder="粘贴 tvly-... 或 Serper API Key"
                value={searchApiKey}
                onChange={(e) => setSearchApiKey(e.target.value)}
              />
            </label>
          </div>
        )}
      </div>

      {/* 3. 清爽待投队列面板 */}
      <section className="surface copilot-queue-panel" aria-label="待投递岗位队列">
        <div className="copilot-queue-header">
          <div className="copilot-filter-chips" role="group" aria-label="筛选待投岗位">
            <button
              type="button"
              className={`copilot-filter-chip${queueFilter === 'all' ? ' active' : ''}`}
              aria-pressed={queueFilter === 'all'}
              onClick={() => {
                setQueueFilter('all');
                setShowAllLeads(false);
              }}
            >
              全部待投 ({queuedJobs.length})
            </button>
            <button
              type="button"
              className={`copilot-filter-chip${queueFilter === 'high' ? ' active' : ''}`}
              aria-pressed={queueFilter === 'high'}
              onClick={() => {
                setQueueFilter('high');
                setShowAllLeads(false);
              }}
            >
              高契合 ≥85% ({highMatchCount})
            </button>
            <button
              type="button"
              className={`copilot-filter-chip${queueFilter === 'referral' ? ' active' : ''}`}
              aria-pressed={queueFilter === 'referral'}
              onClick={() => {
                setQueueFilter('referral');
                setShowAllLeads(false);
              }}
            >
              含内推码 ({referralCount})
            </button>
          </div>

          <div className="copilot-queue-actions">
            <button
              type="button"
              className="text-button"
              onClick={() => void loadCloudState()}
            >
              <RefreshCw size={14} /> 刷新
            </button>
            <button
              type="button"
              className="text-button accent-link"
              onClick={() => navigate('applications', { applicationsFilter: '待投递' })}
            >
              全部投递记录 <ArrowUpRight size={14} />
            </button>
          </div>
        </div>

        {visibleJobs.length > 0 ? (
          <>
            <div className="copilot-leads-grid">
              {visibleJobs.map((job) => {
                const referral = extractReferralCode(job.notes);
                const isExpanded = expandedSummaryIds.has(job.id);
                return (
                  <article className="copilot-lead-item" key={job.id}>
                    <div className="copilot-lead-top">
                      <div className="copilot-lead-title-line">
                        <strong>{job.company_name}</strong>
                        <span>
                          {job.position_name}
                          {job.city ? ` · ${job.city}` : ''}
                        </span>
                      </div>
                      {typeof job.match_score === 'number' && (
                        <span className="badge success">{job.match_score}% 契合</span>
                      )}
                    </div>

                    {job.match_summary && (
                      <button
                        type="button"
                        className={`copilot-lead-summary${isExpanded ? ' is-expanded' : ''}`}
                        aria-expanded={isExpanded}
                        onClick={() => toggleSummary(job.id)}
                        title={isExpanded ? '点击收起详情' : '点击展开详情'}
                      >
                        {job.match_summary}
                      </button>
                    )}

                    <div className="copilot-lead-foot">
                      {referral ? (
                        <button
                          type="button"
                          className="badge neutral"
                          onClick={() => {
                            void navigator.clipboard.writeText(referral);
                            onToast(`已复制内推码：${referral}`);
                          }}
                        >
                          <Copy size={12} /> 内推码 {referral}
                        </button>
                      ) : (
                        <span className="badge neutral">{job.channel || '待网申'}</span>
                      )}
                      <div className="copilot-lead-actions">
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => void handleDismissLead(job.id)}
                        >
                          忽略
                        </button>
                        {job.job_url && (
                          <a
                            className="text-button accent-link"
                            href={job.job_url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            去网申 <ArrowUpRight size={14} />
                          </a>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            <div className="copilot-queue-bottom">
              <span>已同步至 Sugar Copilot 侧边栏 · 点击摘要可展开详情</span>
              {filteredJobs.length > DEFAULT_VISIBLE_LEADS && (
                <button
                  type="button"
                  className="copilot-more-btn"
                  onClick={() => setShowAllLeads((v) => !v)}
                >
                  {showAllLeads ? (
                    <>
                      收起部分岗位 <ChevronUp size={14} />
                    </>
                  ) : (
                    <>
                      加载其余 {hiddenCount} 条岗位 <ChevronDown size={14} />
                    </>
                  )}
                </button>
              )}
            </div>
          </>
        ) : queuedJobs.length === 0 ? (
          <div className="info-line">
            <Check size={16} />
            <p>输入关键词开始 AI 搜岗，匹配岗位会自动同步至浏览器插件侧边栏，点开网申页即可一键填表。</p>
          </div>
        ) : (
          <div className="copilot-empty-filter">
            <span>当前筛选条件下暂无匹配岗位</span>
            <button
              type="button"
              className="text-button accent-link"
              onClick={() => setQueueFilter('all')}
            >
              查看全部 ({queuedJobs.length})
            </button>
          </div>
        )}
      </section>

      <PairExtensionDrawer
        code={pairCode}
        expiresAt={pairExpiresAt}
        onClose={() => {
          closePair();
          void refreshDevices();
        }}
        onRefresh={() => void requestPair()}
        localOnly={deviceLocalOnly}
      />
    </div>
  );
}
