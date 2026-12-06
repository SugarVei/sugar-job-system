// Sugar Copilot Side Panel Controller
// 负责：云端一键连接、主题切换、AI 搜岗队列、主观题生成与微调、内推码自动匹配、云端 PDF 拖拽/挂载、投递看板回写。

(function initSugarCopilotPanel() {
  "use strict";

  const themeApi = window.SugarTheme;
  const cloudApi = window.SugarCloud;
  const aiClient = window.ResumeAiClient;
  const bridge = window.__sugarPopupBridge;

  if (!themeApi || !cloudApi || !bridge) {
    console.warn("[SugarCopilot] 依赖模块未就绪");
    return;
  }

  // DOM References
  const headerSyncPill = document.getElementById("headerSyncPill");
  const headerSyncLabel = document.getElementById("headerSyncLabel");
  const taskCapsule = document.getElementById("sugarTaskCapsule");
  const taskTextEl = document.getElementById("sugarTaskText");
  const orbitCanvas = document.getElementById("sugarOrbitCanvas");

  // Hunt Tab
  const queueCountBadge = document.getElementById("queueCountBadge");
  const huntKeywordsInput = document.getElementById("huntKeywordsInput");
  const huntCitiesInput = document.getElementById("huntCitiesInput");
  const huntSearchProvider = document.getElementById("huntSearchProvider");
  const huntSearchApiKey = document.getElementById("huntSearchApiKey");
  const huntRouteChips = document.getElementById("huntRouteChips");
  const runJobHuntBtn = document.getElementById("runJobHuntBtn");
  const runJobHuntBtnText = document.getElementById("runJobHuntBtnText");
  const huntResultHint = document.getElementById("huntResultHint");
  const refreshQueueBtn = document.getElementById("refreshQueueBtn");
  const leadQueueList = document.getElementById("leadQueueList");

  // Fill Tab
  const captchaAlertBanner = document.getElementById("captchaAlertBanner");
  const recheckPageGateBtn = document.getElementById("recheckPageGateBtn");
  const duplicateAlertBanner = document.getElementById("duplicateAlertBanner");
  const duplicateAlertTitle = document.getElementById("duplicateAlertTitle");
  const duplicateAlertDesc = document.getElementById("duplicateAlertDesc");
  const referralMatchBanner = document.getElementById("referralMatchBanner");
  const matchedReferralCodeText = document.getElementById("matchedReferralCodeText");
  const copyReferralBtn = document.getElementById("copyReferralBtn");
  const fillReferralNowBtn = document.getElementById("fillReferralNowBtn");
  const qaCountEl = document.getElementById("qaCount");
  const generateSubjectiveBtn = document.getElementById("generateSubjectiveBtn");
  const subjectiveEmptyHint = document.getElementById("subjectiveEmptyHint");
  const subjectiveQaList = document.getElementById("subjectiveQaList");
  const cloudResumeSelect = document.getElementById("cloudResumeSelect");
  const pdfDropCapsule = document.getElementById("pdfDropCapsule");
  const pdfCapsuleName = document.getElementById("pdfCapsuleName");
  const pdfCapsuleHint = document.getElementById("pdfCapsuleHint");
  const mountPdfToPageBtn = document.getElementById("mountPdfToPageBtn");
  const wbCompanyInput = document.getElementById("wbCompanyInput");
  const wbPositionInput = document.getElementById("wbPositionInput");
  const recordAppliedBtn = document.getElementById("recordAppliedBtn");
  const writebackSavedBadge = document.getElementById("writebackSavedBadge");

  // Cloud & Theme Tab
  const cloudConnBadge = document.getElementById("cloudConnBadge");
  const cloudConnDesc = document.getElementById("cloudConnDesc");
  const autoConnectSugarBtn = document.getElementById("autoConnectSugarBtn");
  const syncCloudNowBtn = document.getElementById("syncCloudNowBtn");
  const sugarOriginInput = document.getElementById("sugarOriginInput");
  const manualPairCodeInput = document.getElementById("manualPairCodeInput");
  const manualPairBtn = document.getElementById("manualPairBtn");
  const pushProfileToCloudBtn = document.getElementById("pushProfileToCloudBtn");
  const themeSwatchRow = document.getElementById("themeSwatchRow");
  const activeThemeLabel = document.getElementById("activeThemeLabel");

  // Runtime State
  let cachedContext = null;
  let activeRoute = "all";
  let currentPageMeta = null;
  let currentMatchedReferral = null;
  let currentTabLead = null;
  let cachedPdfPayload = null;
  let orbitAnimId = null;
  let orbitAngle = 0;

  function sendBg(action, payload = {}) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ action, ...payload }, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }
        if (!response?.success) {
          reject(new Error(response?.error || "执行失败"));
          return;
        }
        resolve(response.data);
      });
    });
  }

  // Canvas 2D Sugar Orbital Micro-Animation
  function startTaskCapsule(label) {
    taskTextEl.textContent = label || "AI Agent 正在工作...";
    taskCapsule.hidden = false;
    if (orbitAnimId || !orbitCanvas) return;
    const ctx = orbitCanvas.getContext("2d");
    const draw = () => {
      const accent = getComputedStyle(document.documentElement).getPropertyValue("--sugar-accent").trim() || "#9E3E56";
      ctx.clearRect(0, 0, 44, 44);
      ctx.strokeStyle = "rgba(158, 62, 86, 0.22)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(22, 22, 14, 0, Math.PI * 2);
      ctx.stroke();

      for (let i = 0; i < 3; i += 1) {
        const angle = orbitAngle + (i * Math.PI * 2) / 3;
        const x = 22 + Math.cos(angle) * 14;
        const y = 22 + Math.sin(angle) * 14;
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.arc(x, y, i === 0 ? 4 : 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
      orbitAngle += 0.065;
      orbitAnimId = requestAnimationFrame(draw);
    };
    draw();
  }

  function stopTaskCapsule() {
    taskCapsule.hidden = true;
    if (orbitAnimId) {
      cancelAnimationFrame(orbitAnimId);
      orbitAnimId = null;
    }
  }

  // Theme Swatches
  async function initThemeSelector() {
    const state = await themeApi.loadThemeState();
    renderThemeSwatches(state.themeKey || "pink");
  }

  function renderThemeSwatches(activeKey) {
    themeSwatchRow.innerHTML = "";
    const presetName = themeApi.PRESETS[activeKey]?.name || (activeKey === "custom" ? "自定义配色" : "暖玫瑰");
    activeThemeLabel.textContent = presetName;

    for (const key of themeApi.ORDER) {
      const preset = themeApi.PRESETS[key];
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `sugar-swatch-btn${key === activeKey ? " active" : ""}`;
      btn.style.background = preset.accent;
      btn.title = preset.name;
      btn.addEventListener("click", async () => {
        await themeApi.saveThemeState(key);
        renderThemeSwatches(key);
      });
      themeSwatchRow.appendChild(btn);
    }
  }

  // Cloud Connection UI
  async function refreshConnectionUi() {
    const conn = await cloudApi.getConnection();
    cachedContext = await cloudApi.getCachedContext();

    if (conn?.device_token) {
      sugarOriginInput.value = conn.origin || cloudApi.DEFAULT_ORIGIN;
      headerSyncPill.classList.add("is-connected");
      const emailPrefix = cachedContext?.user?.email
        ? cachedContext.user.email.split("@")[0].slice(0, 10)
        : "已同步";
      headerSyncLabel.textContent = `Sugar · ${emailPrefix}`;
      cloudConnBadge.className = "sugar-pill-badge success";
      cloudConnBadge.textContent = "已连接";
      const aiTag = cachedContext?.cloudAi?.configured
        ? `云端 AI (${cachedContext.cloudAi.provider}) 已就绪`
        : "云端未配 AI Key（将使用插件本地 Key）";
      cloudConnDesc.textContent = `已绑定 ${conn.origin} · ${aiTag} · 内推码库 ${cachedContext?.referralCodes?.length || 0} 条`;
    } else {
      headerSyncPill.classList.remove("is-connected");
      headerSyncLabel.textContent = "连接云端";
      cloudConnBadge.className = "sugar-pill-badge neutral";
      cloudConnBadge.textContent = "未连接";
    }

    renderCloudResumes();
    renderLeadQueue();
    await inspectActiveTabContext();
  }

  function renderCloudResumes() {
    const list = cachedContext?.resumes || [];
    const prevValue = cloudResumeSelect.value;
    cloudResumeSelect.innerHTML = "";

    if (!list.length) {
      cloudResumeSelect.add(new Option("暂无云端简历", ""));
      pdfCapsuleName.textContent = "连接 Sugar 后可同步云端 PDF 简历";
      pdfCapsuleHint.textContent = "在主站「简历库」上传 PDF 后即可一键挂载到网申上传框";
      return;
    }

    for (const item of list) {
      const label = item.target_position
        ? `${item.resume_name} · ${item.target_position}`
        : item.resume_name;
      cloudResumeSelect.add(new Option(label, item.id));
    }

    if (prevValue && list.some((r) => r.id === prevValue)) {
      cloudResumeSelect.value = prevValue;
    } else {
      cloudResumeSelect.value = list[0].id;
    }
    updateSelectedPdfMeta();
  }

  function updateSelectedPdfMeta() {
    cachedPdfPayload = null;
    const list = cachedContext?.resumes || [];
    const selected = list.find((r) => r.id === cloudResumeSelect.value);
    if (!selected) return;

    if (selected.latest_file?.has_blob) {
      const kb = selected.latest_file.size ? `${Math.round(selected.latest_file.size / 1024)} KB` : "PDF";
      pdfCapsuleName.textContent = selected.latest_file.file_name;
      pdfCapsuleHint.textContent = `${kb} · 点击右侧自动挂载到页面上传框，或拖拽此卡片`;
    } else {
      pdfCapsuleName.textContent = `${selected.resume_name}（尚未上传 PDF 附件）`;
      pdfCapsuleHint.textContent = "请前往 sugarv.mom「简历库」为该简历补充上传 PDF 文件";
    }
  }

  // One-click Auto Connect to Open sugarv.mom Tab
  async function autoConnectFromOpenSugarTab() {
    startTaskCapsule("正在寻找已登录的 Sugar 求职系统标签页...");
    try {
      const allTabs = await chrome.tabs.query({});
      const sugarTab = allTabs.find((t) => {
        if (!t.url) return false;
        try {
          const u = new URL(t.url);
          return (
            cloudApi.KNOWN_SUGAR_ORIGINS.includes(u.origin) ||
            u.hostname.endsWith("sugarv.mom") ||
            u.hostname.includes("sugar-job-system")
          );
        } catch (_) {
          return false;
        }
      });

      if (!sugarTab?.id) {
        const targetOrigin = cloudApi.normalizeOrigin(sugarOriginInput.value);
        await chrome.tabs.create({ url: targetOrigin });
        throw new Error("已为你打开 Sugar 主站，请先在页面登录账号后再点一次「一键自动连接」");
      }

      const [execResult] = await chrome.scripting.executeScript({
        target: { tabId: sugarTab.id },
        func: async () => {
          const origin = window.location.origin;
          const themeKey = document.documentElement.dataset.sugarTheme || localStorage.getItem("sugar_theme") || "pink";
          const customStyle = {};
          const rootStyle = document.documentElement.style;
          for (let i = 0; i < rootStyle.length; i += 1) {
            const prop = rootStyle[i];
            if (prop.startsWith("--sugar-")) {
              customStyle[prop] = rootStyle.getPropertyValue(prop);
            }
          }

          let accessToken = "";
          for (let i = 0; i < localStorage.length; i += 1) {
            const k = localStorage.key(i) || "";
            if (k.startsWith("sb-") && k.endsWith("-auth-token")) {
              try {
                const parsed = JSON.parse(localStorage.getItem(k) || "{}");
                accessToken = parsed?.access_token || parsed?.currentSession?.access_token || "";
                if (accessToken) break;
              } catch (_) {
                // ignore
              }
            }
          }

          if (!accessToken) {
            return { ok: false, error: "检测到 Sugar 标签页尚未登录，请先在网页完成登录" };
          }

          const resp = await fetch(`${origin}/api/extension-pair-request`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${accessToken}`,
            },
          });
          const body = await resp.json().catch(() => ({}));
          if (!resp.ok || !body?.pair_code) {
            return { ok: false, error: body?.error || `获取配对码失败 (${resp.status})` };
          }
          return {
            ok: true,
            origin,
            pairCode: body.pair_code,
            themeKey,
            customTokens: themeKey === "custom" ? customStyle : null,
          };
        },
      });

      const payload = execResult?.result;
      if (!payload?.ok) {
        throw new Error(payload?.error || "自动读取 Sugar 登录态失败");
      }

      await themeApi.saveThemeState(payload.themeKey, payload.customTokens);
      renderThemeSwatches(payload.themeKey);

      startTaskCapsule("正在完成设备绑定与简历库同步...");
      await sendBg("sugarCloud:pair", {
        pairCode: payload.pairCode,
        origin: payload.origin,
      });

      await bridge.reloadResumeProfile();
      await refreshConnectionUi();
      prefillHuntInputsFromProfile();
      bridge.addLog("success", `已成功连接 Sugar 云端 (${payload.origin}) 并同步最新资料与主题！`);
    } catch (error) {
      bridge.addLog("error", `连接提示：${error.message}`);
    } finally {
      stopTaskCapsule();
    }
  }

  // Render Queued Job Leads
  function renderLeadQueue() {
    const queued = cachedContext?.queuedJobs || [];
    if (queued.length > 0) {
      queueCountBadge.textContent = String(queued.length);
      queueCountBadge.hidden = false;
    } else {
      queueCountBadge.hidden = true;
    }

    if (!queued.length) {
      leadQueueList.innerHTML = `
        <div class="empty-state-box">
          队列暂无待投岗位。输入目标岗位与城市后点击上方「AI 搜寻匹配公司与岗位」，系统将自动检索并筛选高契合网申链接。
        </div>
      `;
      return;
    }

    leadQueueList.innerHTML = "";
    for (const item of queued) {
      const score = typeof item.match_score === "number" ? item.match_score : null;
      const badgeClass = score !== null && score >= 85 ? "success" : score !== null && score >= 72 ? "applied" : "neutral";
      const matchedRef = cloudApi.findMatchingReferralCode(item.company_name, cachedContext?.referralCodes);
      const codeFromNotes = (item.notes || "").match(/可用内推码[：:]\s*([^\s\n]+)/)?.[1] || "";
      const referralCode = matchedRef?.referral_code || codeFromNotes;
      const greeting = (item.notes || "").match(/定制自荐语[：:]\s*([^\n]+)/)?.[1] || "";

      const card = document.createElement("article");
      card.className = "lead-card";
      card.innerHTML = `
        <div class="lead-card-top">
          <div>
            <div class="lead-company">${escapeHtml(item.company_name)}</div>
            <div class="lead-role">${escapeHtml(item.position_name)}</div>
          </div>
          ${score !== null ? `<span class="sugar-pill-badge ${badgeClass}">${score}% 契合</span>` : ""}
        </div>
        <div class="lead-meta-row">
          ${item.city ? `<span class="sugar-pill-badge neutral">${escapeHtml(item.city)}</span>` : ""}
          ${item.channel ? `<span class="sugar-pill-badge applied">${escapeHtml(item.channel)}</span>` : ""}
        </div>
        ${item.match_summary ? `<div class="lead-summary">${escapeHtml(item.match_summary)}</div>` : ""}
        ${
          referralCode
            ? `<div class="lead-referral-bar">
                <span>命中内推码：<span class="lead-referral-code">${escapeHtml(referralCode)}</span></span>
                <button type="button" class="btn-text" data-copy-code="${escapeHtml(referralCode)}">复制</button>
              </div>`
            : ""
        }
        <div class="lead-actions">
          ${greeting ? `<button type="button" class="btn btn-outline btn-sm" data-copy-greeting="${escapeHtml(greeting)}">复制自荐语</button>` : ""}
          <button type="button" class="btn btn-outline btn-sm" data-dismiss-id="${escapeHtml(item.id)}">忽略</button>
          <button type="button" class="btn btn-primary btn-sm" style="flex:1;" data-open-lead="${escapeHtml(item.id)}">去网申填表 →</button>
        </div>
      `;
      leadQueueList.appendChild(card);
    }
  }

  // Active Tab Inspection (Duplicate Check + Referral Match + CAPTCHA Gate)
  async function inspectActiveTabContext() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id || !tab.url || !/^https?:\/\//i.test(tab.url)) {
        captchaAlertBanner.hidden = true;
        duplicateAlertBanner.hidden = true;
        referralMatchBanner.hidden = true;
        return;
      }

      // Check if we opened this tab from a queued lead
      const leadMapData = await chrome.storage.local.get(cloudApi.KEYS.activeLeadByTab);
      const tabLeads = leadMapData?.[cloudApi.KEYS.activeLeadByTab] || {};
      currentTabLead = tabLeads[String(tab.id)] || null;

      let pageInfo = null;
      try {
        await bridge.ensureContentScriptInjected(tab.id);
        pageInfo = await bridge.sendTabMessage(tab.id, { action: "copilot:inspectPage" });
      } catch (_) {
        // Fallback to tab title / URL heuristics if page blocks script injection
      }

      currentPageMeta = pageInfo || {
        url: tab.url,
        companyHint: currentTabLead?.company_name || "",
        positionHint: currentTabLead?.position_name || tab.title || "",
        atsChannel: currentTabLead?.channel || "官网网申",
        jdText: currentTabLead?.jd_text || "",
        gateDetected: false,
      };

      const companyName = currentTabLead?.company_name || currentPageMeta.companyHint || "";
      const positionName = currentTabLead?.position_name || currentPageMeta.positionHint || "";

      if (companyName && !wbCompanyInput.value) wbCompanyInput.value = companyName;
      if (positionName && !wbPositionInput.value) wbPositionInput.value = positionName;
      writebackSavedBadge.hidden = true;

      // 1. CAPTCHA Gate Banner
      captchaAlertBanner.hidden = !currentPageMeta.gateDetected;

      // 2. Anti-Duplicate Application Warning
      const duplicates = cloudApi.findDuplicateApplications(
        companyName,
        tab.url,
        cachedContext?.appliedHistory || []
      );
      if (duplicates.length > 0) {
        const latest = duplicates[0];
        duplicateAlertTitle.textContent = `防重投提醒：已有「${latest.company_name}」投递记录`;
        duplicateAlertDesc.textContent = `最近一条为「${latest.position_name}」（状态：${latest.status}${latest.apply_date ? `，日期：${latest.apply_date}` : ""}），请确认该公司是否允许投递多志愿。`;
        duplicateAlertBanner.hidden = false;
      } else {
        duplicateAlertBanner.hidden = true;
      }

      // 3. Referral Code Match Banner
      const refHit = cloudApi.findMatchingReferralCode(companyName, cachedContext?.referralCodes || []);
      if (refHit?.referral_code) {
        currentMatchedReferral = refHit.referral_code;
        matchedReferralCodeText.textContent = refHit.referral_code;
        referralMatchBanner.hidden = false;
      } else {
        currentMatchedReferral = null;
        referralMatchBanner.hidden = true;
      }

      if (currentTabLead?.resume_id && cloudResumeSelect.querySelector(`option[value="${currentTabLead.resume_id}"]`)) {
        cloudResumeSelect.value = currentTabLead.resume_id;
        updateSelectedPdfMeta();
      }
    } catch (error) {
      console.warn("[SugarCopilot] 页面上下文检测异常:", error);
    }
  }

  // Generate & Fill Open-Ended Subjective Questions
  async function runSubjectiveQaGeneration({ includeFilled = false, silentWhenNone = false } = {}) {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;

    await bridge.ensureContentScriptInjected(tab.id);
    const pageMeta = await bridge.sendTabMessage(tab.id, { action: "copilot:inspectPage" });
    if (pageMeta?.gateDetected) {
      captchaAlertBanner.hidden = false;
      bridge.addLog("warning", "检测到人机验证组件，已暂停主观题自动生成，请先手动完成验证。");
      return;
    }

    const scanRes = await bridge.sendTabMessage(tab.id, {
      action: "copilot:scanSubjective",
      includeFilled,
    });
    const questions = scanRes?.questions || [];
    qaCountEl.textContent = String(questions.length);

    if (!questions.length) {
      if (!silentWhenNone) {
        bridge.addLog("info", "当前页面未发现待填写的主观开放问答题");
      }
      return;
    }

    startTaskCapsule(`正在结合 JD 撰写 ${questions.length} 道开放问答题...`);
    generateSubjectiveBtn.disabled = true;

    try {
      const profile = bridge.getResumeProfile();
      const modelId = await bridge.getActiveModelId();
      const promptPayload = {
        jobContext: {
          companyName: wbCompanyInput.value || pageMeta?.companyHint || "",
          positionName: wbPositionInput.value || pageMeta?.positionHint || "",
          jdSnippet: (currentTabLead?.jd_text || pageMeta?.jdText || "").slice(0, 3500),
        },
        resumeSummary: buildSanitizedResumeSummary(profile),
        questions: questions.map((q) => ({
          fieldId: q.fieldId,
          label: q.label,
          placeholder: q.placeholder,
          maxLength: q.maxLength,
        })),
      };

      const aiRaw = await aiClient.callAI(
        modelId,
        JSON.stringify(promptPayload),
        "open_question_answer"
      );
      const parsed = bridge.parseJsonFromAiText(aiRaw);
      const answers = Array.isArray(parsed?.answers) ? parsed.answers : [];

      if (!answers.length) {
        throw new Error("模型未返回有效的主观题草稿");
      }

      const applyRes = await bridge.sendTabMessage(tab.id, {
        action: "copilot:applySubjective",
        answers,
      });

      renderSubjectiveQaCards(tab.id, questions, answers);
      bridge.addLog(
        "success",
        `AI 主观问答已填入 ${applyRes?.filledCount || answers.length} 题，请在「开放问答 AI 定制」卡片核对微调。`
      );
    } catch (error) {
      bridge.addLog("error", `主观题生成失败：${error.message}`);
    } finally {
      generateSubjectiveBtn.disabled = false;
      stopTaskCapsule();
    }
  }

  function renderSubjectiveQaCards(tabId, questions, answers) {
    subjectiveEmptyHint.hidden = true;
    subjectiveQaList.hidden = false;
    subjectiveQaList.innerHTML = "";

    for (const ans of answers) {
      const qMeta = questions.find((q) => q.fieldId === ans.fieldId);
      const title = ans.questionTitle || qMeta?.label || "开放问答题";
      const card = document.createElement("div");
      card.className = "qa-item-card";
      card.innerHTML = `
        <div class="qa-item-head">
          <span>${escapeHtml(title.slice(0, 46))}</span>
          <span class="sugar-pill-badge interview">请审阅</span>
        </div>
        <textarea class="sugar-mini-textarea" data-qa-editor="${escapeHtml(ans.fieldId)}">${escapeHtml(ans.answer || "")}</textarea>
        <div class="action-row" style="gap:6px;">
          <button type="button" class="btn btn-outline btn-sm" data-sync-qa="${escapeHtml(ans.fieldId)}">修改后写回网页</button>
        </div>
      `;

      const syncBtn = card.querySelector("[data-sync-qa]");
      const editor = card.querySelector("[data-qa-editor]");
      syncBtn.addEventListener("click", async () => {
        await bridge.sendTabMessage(tabId, {
          action: "copilot:applySubjective",
          answers: [{ fieldId: ans.fieldId, answer: editor.value }],
        });
        bridge.addLog("success", `已将你修改后的回答更新至网页「${title.slice(0, 18)}」`);
      });

      subjectiveQaList.appendChild(card);
    }
  }

  function buildSanitizedResumeSummary(profile) {
    if (!profile || typeof profile !== "object") return {};
    const copy = structuredClone(profile);
    if (copy.personal) {
      delete copy.personal.phoneNumber;
      delete copy.personal.alternatePhone;
      delete copy.personal.email;
      delete copy.personal.alternateEmail;
      delete copy.personal.idNumber;
      delete copy.personal.passportNumber;
    }
    delete copy.contactAndLocation;
    delete copy.identityAndAuthorization;
    return copy;
  }

  // Post-Fill Automatic Copilot Pass (Referral Code + Open-Ended Subjective Q&A)
  async function afterDeterministicFill(tab) {
    if (!tab?.id) return;
    if (currentMatchedReferral) {
      const refRes = await bridge
        .sendTabMessage(tab.id, {
          action: "copilot:fillReferral",
          referralCode: currentMatchedReferral,
        })
        .catch(() => null);
      if (refRes?.filledCount > 0) {
        bridge.addLog("success", `已自动填入匹配内推码：${currentMatchedReferral}`);
      }
    }
    await runSubjectiveQaGeneration({ includeFilled: false, silentWhenNone: true });
  }

  // Cloud PDF Download & Mount / Drag Support
  async function ensurePdfFetched() {
    const resumeId = cloudResumeSelect.value;
    if (!resumeId) throw new Error("请先连接 Sugar 并选择一份云端简历版本");
    if (cachedPdfPayload?.resumeId === resumeId) return cachedPdfPayload;

    startTaskCapsule("正在从 Sugar 云端安全拉取 PDF 简历附件...");
    try {
      const payload = await sendBg("sugarCloud:downloadPdf", { resumeId });
      cachedPdfPayload = { resumeId, ...payload };
      return cachedPdfPayload;
    } finally {
      stopTaskCapsule();
    }
  }

  function prefillHuntInputsFromProfile() {
    const p = bridge.getResumeProfile?.();
    if (!p) return;
    if (!huntKeywordsInput.value.trim() && p.jobPreferences?.targetRole) {
      huntKeywordsInput.value = p.jobPreferences.targetRole;
    }
    if (!huntCitiesInput.value.trim() && (p.jobPreferences?.preferredLocations || p.jobPreferences?.expectedCity)) {
      huntCitiesInput.value = p.jobPreferences.preferredLocations || p.jobPreferences.expectedCity;
    }
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // Event Bindings
  headerSyncPill.addEventListener("click", () => {
    bridge.switchTab("resume");
  });

  autoConnectSugarBtn.addEventListener("click", autoConnectFromOpenSugarTab);

  syncCloudNowBtn.addEventListener("click", async () => {
    startTaskCapsule("正在同步云端简历库、内推码与待投队列...");
    try {
      await sendBg("sugarCloud:sync");
      await bridge.reloadResumeProfile();
      await refreshConnectionUi();
      bridge.addLog("success", "已与 Sugar 云端完成双向同步");
    } catch (error) {
      bridge.addLog("error", `同步失败：${error.message}`);
    } finally {
      stopTaskCapsule();
    }
  });

  manualPairBtn.addEventListener("click", async () => {
    const pairCode = manualPairCodeInput.value.trim();
    const origin = sugarOriginInput.value.trim();
    startTaskCapsule("正在验证 6 位配对码...");
    try {
      await sendBg("sugarCloud:pair", { pairCode, origin });
      manualPairCodeInput.value = "";
      await bridge.reloadResumeProfile();
      await refreshConnectionUi();
      bridge.addLog("success", "配对连接成功，已同步标准简历与求职队列！");
    } catch (error) {
      bridge.addLog("error", `配对失败：${error.message}`);
    } finally {
      stopTaskCapsule();
    }
  });

  pushProfileToCloudBtn.addEventListener("click", async () => {
    startTaskCapsule("正在将本地标准简历保存至 Sugar 云端...");
    try {
      await sendBg("sugarCloud:pushProfile", { profile: bridge.getResumeProfile() });
      bridge.addLog("success", "本地标准简历已成功上传至 Sugar 云端！");
    } catch (error) {
      bridge.addLog("error", `上传失败：${error.message}`);
    } finally {
      stopTaskCapsule();
    }
  });

  huntRouteChips.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-route]");
    if (!chip) return;
    activeRoute = chip.dataset.route;
    huntRouteChips.querySelectorAll(".sugar-chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.route === activeRoute);
    });
  });

  runJobHuntBtn.addEventListener("click", async () => {
    const keywords = huntKeywordsInput.value.trim();
    const cities = huntCitiesInput.value.trim();
    const searchProvider = huntSearchProvider.value;
    const searchApiKey = huntSearchApiKey.value.trim();

    await cloudApi.saveSearchConfig({ keywords, cities, route: activeRoute, searchProvider, searchApiKey });
    runJobHuntBtn.disabled = true;
    runJobHuntBtnText.textContent = "AI 正在全网搜岗与评分...";
    startTaskCapsule("正在检索外部招聘源与校招库并进行简历匹配评分...");

    try {
      const profile = bridge.getResumeProfile();
      const result = await sendBg("sugarCloud:huntJobs", {
        keywords,
        cities,
        route: activeRoute,
        searchProvider,
        searchApiKey,
        resumeSummary: JSON.stringify(buildSanitizedResumeSummary(profile)).slice(0, 12000),
        saveToQueue: true,
      });

      await refreshConnectionUi();
      const count = result?.leads?.length || 0;
      const srcLabel = (result?.sources || []).join(" + ") || "AI 检索";
      huntResultHint.textContent = `本次通过「${srcLabel}」新增 ${count} 个高匹配岗位至待投队列。`;
      huntResultHint.hidden = false;
      bridge.addLog("success", `搜岗完成：新增 ${count} 个匹配岗位（来源：${srcLabel}）`);
    } catch (error) {
      bridge.addLog("error", `搜岗失败：${error.message}`);
    } finally {
      runJobHuntBtn.disabled = false;
      runJobHuntBtnText.textContent = "AI 搜寻匹配公司与岗位";
      stopTaskCapsule();
    }
  });

  refreshQueueBtn.addEventListener("click", async () => {
    startTaskCapsule("正在刷新待投递队列...");
    try {
      await sendBg("sugarCloud:sync");
      await refreshConnectionUi();
    } catch (error) {
      bridge.addLog("error", `刷新队列失败：${error.message}`);
    } finally {
      stopTaskCapsule();
    }
  });

  leadQueueList.addEventListener("click", async (e) => {
    const copyCodeBtn = e.target.closest("[data-copy-code]");
    if (copyCodeBtn) {
      await navigator.clipboard.writeText(copyCodeBtn.dataset.copyCode);
      bridge.addLog("success", `已复制内推码：${copyCodeBtn.dataset.copyCode}`);
      return;
    }

    const copyGreetBtn = e.target.closest("[data-copy-greeting]");
    if (copyGreetBtn) {
      await navigator.clipboard.writeText(copyGreetBtn.dataset.copyGreeting);
      bridge.addLog("success", "已复制针对该岗位的定制自荐语");
      return;
    }

    const dismissBtn = e.target.closest("[data-dismiss-id]");
    if (dismissBtn) {
      const id = dismissBtn.dataset.dismissId;
      await sendBg("sugarCloud:dismissLead", { applicationId: id, hardDelete: true }).catch((err) =>
        bridge.addLog("error", err.message)
      );
      await refreshConnectionUi();
      return;
    }

    const openBtn = e.target.closest("[data-open-lead]");
    if (openBtn) {
      const id = openBtn.dataset.openLead;
      const item = (cachedContext?.queuedJobs || []).find((q) => q.id === id);
      if (!item) return;

      wbCompanyInput.value = item.company_name || "";
      wbPositionInput.value = item.position_name || "";

      if (item.job_url) {
        const createdTab = await chrome.tabs.create({ url: item.job_url, active: true });
        if (createdTab?.id) {
          const mapData = await chrome.storage.local.get(cloudApi.KEYS.activeLeadByTab);
          const nextMap = { ...(mapData?.[cloudApi.KEYS.activeLeadByTab] || {}), [String(createdTab.id)]: item };
          await chrome.storage.local.set({ [cloudApi.KEYS.activeLeadByTab]: nextMap });
        }
      }
      bridge.switchTab("fill");
      setTimeout(() => inspectActiveTabContext(), 900);
    }
  });

  recheckPageGateBtn.addEventListener("click", inspectActiveTabContext);

  copyReferralBtn.addEventListener("click", async () => {
    if (!currentMatchedReferral) return;
    await navigator.clipboard.writeText(currentMatchedReferral);
    bridge.addLog("success", `已复制内推码：${currentMatchedReferral}`);
  });

  fillReferralNowBtn.addEventListener("click", async () => {
    if (!currentMatchedReferral) return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) return;
    await bridge.ensureContentScriptInjected(tab.id);
    const res = await bridge.sendTabMessage(tab.id, {
      action: "copilot:fillReferral",
      referralCode: currentMatchedReferral,
    });
    if (res?.filledCount > 0) {
      bridge.addLog("success", `成功将内推码 ${currentMatchedReferral} 填入页面输入框`);
    } else {
      await navigator.clipboard.writeText(currentMatchedReferral);
      bridge.addLog("info", `未定位到明确的内推码输入框，已为你自动复制 ${currentMatchedReferral} 到剪贴板`);
    }
  });

  generateSubjectiveBtn.addEventListener("click", () => {
    runSubjectiveQaGeneration({ includeFilled: true, silentWhenNone: false });
  });

  cloudResumeSelect.addEventListener("change", updateSelectedPdfMeta);

  mountPdfToPageBtn.addEventListener("click", async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) throw new Error("未找到活动网页");
      const pdfData = await ensurePdfFetched();
      await bridge.ensureContentScriptInjected(tab.id);
      const res = await bridge.sendTabMessage(tab.id, {
        action: "copilot:mountPdf",
        ...pdfData,
      });
      if (res?.success) {
        bridge.addLog("success", `已将「${pdfData.fileName}」挂载至页面简历上传框，请在页面确认上传结果！`);
      } else {
        throw new Error(res?.message || "挂载未生效");
      }
    } catch (error) {
      bridge.addLog("warning", `简历挂载提示：${error.message}`);
    }
  });

  pdfDropCapsule.addEventListener("dragstart", (e) => {
    if (!cachedPdfPayload?.base64) {
      ensurePdfFetched().catch(() => null);
      return;
    }
    const dataUri = `data:${cachedPdfPayload.mimeType};base64,${cachedPdfPayload.base64}`;
    e.dataTransfer.setData("DownloadURL", `${cachedPdfPayload.mimeType}:${cachedPdfPayload.fileName}:${dataUri}`);
  });

  recordAppliedBtn.addEventListener("click", async () => {
    const companyName = wbCompanyInput.value.trim();
    const positionName = wbPositionInput.value.trim();
    if (!companyName) {
      bridge.addLog("warning", "请先填写投递的公司名称");
      wbCompanyInput.focus();
      return;
    }

    recordAppliedBtn.disabled = true;
    startTaskCapsule("正在同步投递状态至 Sugar 投递看板...");
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      await sendBg("sugarCloud:recordApplication", {
        payload: {
          applicationId: currentTabLead?.id || "",
          companyName,
          positionName: positionName || "网申投递岗位",
          status: "已投递",
          jobUrl: tab?.url || currentTabLead?.job_url || "",
          city: currentTabLead?.city || "",
          channel: currentPageMeta?.atsChannel || currentTabLead?.channel || "插件辅助网申",
          resumeId: cloudResumeSelect.value || "",
          referralCode: currentMatchedReferral || "",
          jdText: currentTabLead?.jd_text || currentPageMeta?.jdText || "",
        },
      });
      writebackSavedBadge.hidden = false;
      await refreshConnectionUi();
      bridge.addLog("success", `已将「${companyName} - ${positionName || "网申岗位"}」记录到 Sugar 投递看板！`);
    } catch (error) {
      bridge.addLog("error", `记录投递失败：${error.message}`);
    } finally {
      recordAppliedBtn.disabled = false;
      stopTaskCapsule();
    }
  });

  if (chrome.tabs?.onActivated) {
    chrome.tabs.onActivated.addListener(() => {
      wbCompanyInput.value = "";
      wbPositionInput.value = "";
      inspectActiveTabContext();
    });
  }

  if (chrome.tabs?.onUpdated) {
    chrome.tabs.onUpdated.addListener((_tabId, changeInfo, tab) => {
      if (changeInfo.status === "complete" && tab?.active) {
        inspectActiveTabContext();
      }
    });
  }

  // Boot
  (async () => {
    const searchCfg = await cloudApi.getSearchConfig();
    huntKeywordsInput.value = searchCfg.keywords || "";
    huntCitiesInput.value = searchCfg.cities || "";
    huntSearchProvider.value = searchCfg.searchProvider || "auto";
    huntSearchApiKey.value = searchCfg.searchApiKey || "";
    activeRoute = searchCfg.route || "all";
    huntRouteChips.querySelectorAll(".sugar-chip").forEach((c) => {
      c.classList.toggle("active", c.dataset.route === activeRoute);
    });

    await initThemeSelector();
    await refreshConnectionUi();
  })();

  window.SugarCopilotPanel = {
    afterDeterministicFill,
    inspectActiveTabContext,
  };
})();
