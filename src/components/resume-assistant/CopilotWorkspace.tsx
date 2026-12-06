import { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Check,
  Copy,
  KeyRound,
  Link2,
  LoaderCircle,
  RefreshCw,
  Sparkles,
  Trash2,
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

const AI_VENDORS = [
  { id: 'deepseek', label: 'DeepSeek (推荐)' },
  { id: 'qwen', label: '通义千问' },
  { id: 'kimi', label: 'Kimi 月之暗面' },
  { id: 'openai', label: 'OpenAI' },
  { id: 'gemini', label: 'Google Gemini' },
  { id: 'zhipu', label: '智谱 GLM' },
  { id: 'minimax', label: 'MiniMax' },
];

export function CopilotWorkspace({ onToast }: { onToast: (msg: string) => void }) {
  const { navigate } = useAppShell();
  const { devices, pairCode, pairExpiresAt, localOnly: deviceLocalOnly, requestPair, revoke, refresh: refreshDevices, closePair } = useExtensionDevices();
  const { profile, setProfile, saving, localOnly: profileLocalOnly, save: saveProfile } = useAutofillProfile();

  const [credential, setCredential] = useState<AiCredentialStatus | null>(null);
  const [aiProvider, setAiProvider] = useState('deepseek');
  const [aiKeyInput, setAiKeyInput] = useState('');
  const [savingKey, setSavingKey] = useState(false);

  const [keywords, setKeywords] = useState('');
  const [cities, setCities] = useState('');
  const [route, setRoute] = useState<'all' | 'campus' | 'internship' | 'social'>('all');
  const [searchProvider, setSearchProvider] = useState<'auto' | 'tavily' | 'serper'>('auto');
  const [searchApiKey, setSearchApiKey] = useState('');
  const [hunting, setHunting] = useState(false);
  const [queuedJobs, setQueuedJobs] = useState<QueuedJobItem[]>([]);
  const [showProfileEditor, setShowProfileEditor] = useState(false);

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
    } catch (err) {
      onToast(err instanceof Error ? err.message : '保存密钥失败');
    } finally {
      setSavingKey(false);
    }
  };

  const handleRunHunt = async () => {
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

  return (
    <div className="copilot-hub-stack">
      {/* 1. 插件配对、云端 AI 密钥与标准资料概览 */}
      <div className="copilot-top-grid">
        <section className="surface copilot-card">
          <div className="copilot-card-head">
            <div>
              <h3>浏览器插件云端连接</h3>
              <p>安装 Sugar Copilot 侧边栏插件后，在插件点击「一键自动连接」或使用 6 位配对码绑定。</p>
            </div>
            <span className={`badge ${devices.length ? 'success' : 'neutral'}`}>
              {devices.length ? `已连 ${devices.length} 台` : '待连接'}
            </span>
          </div>

          {devices.length > 0 && (
            <div className="copilot-device-list">
              {devices.slice(0, 3).map((dev) => (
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
          )}

          <div className="copilot-card-actions">
            <button type="button" className="button primary" onClick={() => void requestPair()}>
              <Link2 size={15} /> 生成 6 位配对码
            </button>
            <button type="button" className="button outline" onClick={() => void refreshDevices()}>
              <RefreshCw size={15} /> 刷新状态
            </button>
          </div>
        </section>

        <section className="surface copilot-card">
          <div className="copilot-card-head">
            <div>
              <h3>云端共享 AI 引擎</h3>
              <p>加密保存在云端，供自动搜岗、简历打分、插件字段映射与主观题定制共用。</p>
            </div>
            <span className={`badge ${credential ? 'success' : 'neutral'}`}>
              {credential ? `${credential.provider} · ****${credential.last4}` : '未配置'}
            </span>
          </div>

          <div className="copilot-inline-inputs">
            <select
              className="copilot-control"
              value={aiProvider}
              onChange={(e) => setAiProvider(e.target.value)}
              aria-label="选择 AI 服务商"
            >
              {AI_VENDORS.map((v) => (
                <option key={v.id} value={v.id}>{v.label}</option>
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
              className="button outline"
              disabled={savingKey}
              onClick={() => void handleSaveAiKey()}
            >
              <KeyRound size={15} /> {savingKey ? '保存中…' : '保存密钥'}
            </button>
          </div>

          <div className="copilot-profile-bar">
            <span>云端标准简历完整度：<strong>{completeness}%</strong></span>
            <button
              type="button"
              className="text-button accent-link"
              onClick={() => setShowProfileEditor((v) => !v)}
            >
              {showProfileEditor ? '收起云端标准简历编辑器' : '展开编辑云端标准简历'}
            </button>
          </div>
        </section>
      </div>

      {showProfileEditor && (
        <section className="surface copilot-card">
          <ProfileEditor
            profile={profile}
            setProfile={setProfile}
            onSave={() => {
              void saveProfile().then((ok) => {
                onToast(ok ? '云端标准简历已保存，插件侧边栏可立即同步使用' : '当前为离线草稿模式，已保存在本地');
              });
            }}
            saving={saving}
            localOnly={profileLocalOnly}
            credential={credential}
          />
        </section>
      )}

      {/* 2. 多源外部搜索 API + 校招库 AI 搜岗工作台 */}
      <section className="surface copilot-card">
        <div className="copilot-card-head">
          <div>
            <h3>AI 自动搜寻匹配公司与网申入口</h3>
            <p>同时检索外部公开招聘源（Tavily / Serper 搜索飞书、Moka、北森、Greenhouse、Lever）与站内实时校招库，自动匹配内推码并推入插件待投队列。</p>
          </div>
          <button
            type="button"
            className="text-button"
            onClick={() => navigate('applications', { applicationsFilter: '待投递' })}
          >
            在投递记录中查看全部 <ArrowUpRight size={15} />
          </button>
        </div>

        <div className="copilot-hunt-grid">
          <label className="copilot-label">
            <span>目标岗位关键词</span>
            <input
              className="copilot-control"
              placeholder="例如：前端开发, AI Agent, 全栈工程师"
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
            />
          </label>
          <label className="copilot-label">
            <span>意向城市</span>
            <input
              className="copilot-control"
              placeholder="上海, 深圳, 杭州, 北京"
              value={cities}
              onChange={(e) => setCities(e.target.value)}
            />
          </label>
          <label className="copilot-label">
            <span>招聘通道</span>
            <select
              className="copilot-control"
              value={route}
              onChange={(e) => setRoute(e.target.value as 'all' | 'campus' | 'internship' | 'social')}
            >
              <option value="all">全部通道</option>
              <option value="campus">应届校招</option>
              <option value="internship">实习招聘</option>
              <option value="social">社招直投</option>
            </select>
          </label>
          <label className="copilot-label">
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
          <label className="copilot-label wide">
            <span>外部搜索 API Key（选填，若服务端已配环境变量可留空）</span>
            <input
              className="copilot-control"
              type="password"
              placeholder="粘贴 tvly-... 或 Serper API Key 以开启全网实时 ATS 深链检索"
              value={searchApiKey}
              onChange={(e) => setSearchApiKey(e.target.value)}
            />
          </label>
        </div>

        <div className="copilot-card-actions">
          <button
            type="button"
            className="button primary"
            disabled={hunting}
            onClick={() => void handleRunHunt()}
          >
            {hunting ? <LoaderCircle size={16} className="spin" /> : <Sparkles size={16} />}
            {hunting ? '正在全网检索与 AI 匹配评分…' : '开始 AI 搜寻并生成待投队列'}
          </button>
          <button type="button" className="button outline" onClick={() => void loadCloudState()}>
            <RefreshCw size={15} /> 刷新待投队列 ({queuedJobs.length})
          </button>
        </div>

        {queuedJobs.length > 0 && (
          <div className="copilot-leads-grid">
            {queuedJobs.slice(0, 12).map((job) => {
              const referral = (job.notes ?? '').match(/可用内推码[：:]\s*([^\s\n]+)/)?.[1] ?? '';
              return (
                <article className="copilot-lead-item" key={job.id}>
                  <div className="copilot-lead-top">
                    <div>
                      <strong>{job.company_name}</strong>
                      <p>{job.position_name}{job.city ? ` · ${job.city}` : ''}</p>
                    </div>
                    {typeof job.match_score === 'number' && (
                      <span className="badge success">{job.match_score}% 契合</span>
                    )}
                  </div>
                  {job.match_summary && <p className="copilot-lead-summary">{job.match_summary}</p>}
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
                    <div style={{ display: 'flex', gap: 8, marginLeft: 'auto' }}>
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
                          打开网申并用插件填表 <ArrowUpRight size={14} />
                        </a>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {queuedJobs.length === 0 && (
          <div className="info-line" style={{ marginTop: 8 }}>
            <Check size={16} />
            <p>搜寻出的岗位会自动同步到浏览器侧边栏插件「寻岗 · 队列」，点开网申页即可一键映射填表、生成主观题并回写投递状态。</p>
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
