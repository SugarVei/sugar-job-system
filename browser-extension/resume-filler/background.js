// Background Service Worker
// 统一代理调用 OpenAI 兼容接口或 Sugar 云端 AI 网关，并处理 Sugar 云端同步、搜岗与投递回写。

importScripts(
  "shared/model-storage.js",
  "shared/provider-presets.js",
  "shared/resume-storage.js",
  "shared/sugar-cloud.js"
);

// 初始化：点击扩展图标时打开侧边栏
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
});

chrome.action.onClicked.addListener((tab) => {
  if (!tab?.id) return;
  chrome.sidePanel.open({ tabId: tab.id });
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (sender?.id && sender.id !== chrome.runtime.id) return;
  const action = request?.action;
  if (!action) return;

  if (action === "callAI") {
    const mode = request.mode || "resume_import";
    callAI(request.modelId, request.prompt, mode)
      .then((response) => sendResponse({ success: true, data: response }))
      .catch((error) =>
        sendResponse({ success: false, error: error?.message || String(error) })
      );
    return true;
  }

  if (action.startsWith("sugarCloud:")) {
    handleSugarCloudAction(action, request)
      .then((data) => sendResponse({ success: true, data }))
      .catch((error) =>
        sendResponse({ success: false, error: error?.message || String(error) })
      );
    return true;
  }
});

async function handleSugarCloudAction(action, request) {
  const cloud = globalThis.SugarCloud;
  const resumeStorage = globalThis.ResumeStorage;
  if (!cloud) throw new Error("SugarCloud 模块未加载");

  if (action === "sugarCloud:pair") {
    const conn = await cloud.pairWithCode(request.pairCode, request.origin);
    const context = await syncCloudContextInternal(conn);
    return { connection: conn, context };
  }

  const conn = await cloud.getConnection();
  if (!conn?.device_token) {
    throw new Error("尚未连接 Sugar 云端账号，请先在「简历 · 云同步」一键连接");
  }

  if (action === "sugarCloud:sync") {
    const context = await syncCloudContextInternal(conn);
    return { connection: conn, context };
  }

  if (action === "sugarCloud:pushProfile") {
    const rawProfile = request.profile || (await resumeStorage.loadResumeData()).profile;
    const cloudFormatted = cloud.extensionSchemaToCloudProfile
      ? cloud.extensionSchemaToCloudProfile(rawProfile)
      : rawProfile;
    const result = await cloud.apiFetch(
      conn.origin,
      "/api/extension-profile",
      {
        method: "PUT",
        body: JSON.stringify({
          profile: cloudFormatted,
          sync_scope: request.syncScope || {},
        }),
      },
      conn.device_token
    );
    await cloud.saveConnection({ ...conn, synced_at: new Date().toISOString() });
    return result;
  }

  if (action === "sugarCloud:huntJobs") {
    const localAiOverride = await getOptionalLocalAiOverride();
    const result = await cloud.apiFetch(
      conn.origin,
      "/api/extension-job-hunt",
      {
        method: "POST",
        body: JSON.stringify({
          keywords: request.keywords,
          cities: request.cities,
          route: request.route || "all",
          searchProvider: request.searchProvider || "auto",
          searchApiKey: request.searchApiKey || "",
          resumeSummary: request.resumeSummary || "",
          saveToQueue: request.saveToQueue !== false,
          ...(localAiOverride ? { aiOverride: localAiOverride } : {}),
        }),
      },
      conn.device_token
    );
    // Refresh context cache so queuedJobs updates immediately
    await syncCloudContextInternal(conn).catch(() => null);
    return result;
  }

  if (action === "sugarCloud:recordApplication") {
    const result = await cloud.apiFetch(
      conn.origin,
      "/api/extension-applications",
      {
        method: "POST",
        body: JSON.stringify({
          action: "upsert_application",
          ...(request.payload || {}),
        }),
      },
      conn.device_token
    );
    await syncCloudContextInternal(conn).catch(() => null);
    return result;
  }

  if (action === "sugarCloud:dismissLead") {
    const result = await cloud.apiFetch(
      conn.origin,
      "/api/extension-applications",
      {
        method: "POST",
        body: JSON.stringify({
          action: "dismiss_lead",
          applicationId: request.applicationId,
          hardDelete: Boolean(request.hardDelete),
        }),
      },
      conn.device_token
    );
    await syncCloudContextInternal(conn).catch(() => null);
    return result;
  }

  if (action === "sugarCloud:downloadPdf") {
    const resumeId = String(request.resumeId || "").trim();
    if (!resumeId) throw new Error("请先选择一份云端简历版本");
    const meta = await cloud.apiFetch(
      conn.origin,
      `/api/extension-copilot-context?downloadResumeId=${encodeURIComponent(resumeId)}`,
      { method: "GET" },
      conn.device_token
    );
    if (!meta?.signedUrl) throw new Error("未获取到简历下载签名链接");

    const fileRes = await fetch(meta.signedUrl);
    if (!fileRes.ok) throw new Error(`拉取简历文件失败 (${fileRes.status})`);
    const buffer = await fileRes.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return {
      fileName: meta.fileName || `${meta.resumeName || "resume"}.pdf`,
      mimeType: /\.docx$/i.test(meta.fileName || "")
        ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        : "application/pdf",
      size: bytes.byteLength,
      base64: btoa(binary),
    };
  }

  throw new Error(`未知云端指令：${action}`);
}

async function syncCloudContextInternal(conn) {
  const cloud = globalThis.SugarCloud;
  const resumeStorage = globalThis.ResumeStorage;
  const context = await cloud.apiFetch(
    conn.origin,
    "/api/extension-copilot-context",
    { method: "GET" },
    conn.device_token
  );

  const cloudProfile = context?.autofillProfile?.profile;
  if (cloudProfile && resumeStorage?.isMeaningfulProfile(cloudProfile)) {
    const local = await resumeStorage.loadResumeData();
    const adaptedCloud = cloud.cloudProfileToExtensionSchema
      ? cloud.cloudProfileToExtensionSchema(cloudProfile)
      : cloudProfile;
    // Preserve sensitive local-only fields that cloud intentionally strips
    const merged = mergePreservingLocalSensitive(local.profile, adaptedCloud);
    await resumeStorage.saveResumeProfile(merged, local.schemaVersion || 4);
  }

  await cloud.saveCachedContext(context);
  await cloud.saveConnection({ ...conn, synced_at: new Date().toISOString() });
  return context;
}

function mergePreservingLocalSensitive(localProfile, cloudProfile) {
  const base = cloudProfile && typeof cloudProfile === "object" ? structuredClone(cloudProfile) : {};
  if (!localProfile || typeof localProfile !== "object") return base;

  const preservePaths = [
    ["personal", "idNumber"],
    ["personal", "passportNumber"],
    ["contactAndLocation", "currentAddressLine1"],
    ["contactAndLocation", "currentAddressLine2"],
    ["identityAndAuthorization", "idNumber"],
    ["identityAndAuthorization", "passportNumber"],
  ];

  for (const [sec, key] of preservePaths) {
    const localVal = localProfile?.[sec]?.[key];
    if (localVal && (!base[sec] || !base[sec][key])) {
      base[sec] = { ...(base[sec] || {}), [key]: localVal };
    }
  }
  return base;
}

async function getOptionalLocalAiOverride() {
  try {
    const modelStorage = globalThis.ResumeModelStorage;
    if (!modelStorage) return null;
    const cfg = await modelStorage.getModelConfig();
    if (cfg?.baseUrl && cfg?.apiKey && cfg?.model) {
      return {
        provider: cfg.provider || cfg.id || "custom",
        baseUrl: cfg.baseUrl,
        apiKey: cfg.apiKey,
        model: cfg.model,
      };
    }
  } catch (_) {
    // ignore
  }
  return null;
}

async function callAI(modelId, prompt, mode) {
  const modelStorage = globalThis.ResumeModelStorage;
  if (!modelStorage) {
    throw new Error("模型配置模块未加载，请重新加载扩展");
  }

  const systemPrompts = {
    resume_import: `你是一个“标准化简历整理助手”。

用户会提供原始简历文本，以及一个固定 JSON 模板。你的任务是把简历内容提取并填入该模板。

要求：
1) 只输出 JSON（不要输出其它文本，不要 Markdown 代码块）
2) 只能使用模板已有字段，不要新增字段
3) 不要编造不存在的信息；没有信息就保留空字符串
4) 若遇到列表槽位，按时间从近到远填写
5) 日期尽量规范化`,

    field_mapping: `你是一个“网页表单字段映射助手”。

你将收到一个 JSON，包含：
- fields：当前页面识别到的表单字段
- fields 中的单个 field 可能额外带有 sectionKey、sectionLabel、sectionEvidence、nearbyLabels，用于表示扫描阶段推断出的区块和邻近标签
- resumeFields：预先定义好的标准简历字段目录（含 path、label、sectionLabel、itemLabel、hasValue、valuePreview 等）

你的任务：
1) 为每个页面 field 选择最合适的 resumePath
2) 只做“字段映射”，不要生成最终填写值
3) 若字段需要简单转换，可返回 transform
4) 若没有合适字段，resumePath 返回空字符串
5) 只输出 JSON（不要输出其它文本，不要 Markdown 代码块）

映射原则：
1) 优先综合 field 的 label、context、options、sectionLabel、sectionEvidence、nearbyLabels、所在区块语义，与 resumeFields 的 label、sectionLabel、itemLabel、path、valuePreview 一起判断
2) 当多个候选语义接近时，优先选择 sectionLabel / itemLabel 更一致、且 hasValue=true 的 resumePath
3) 对同一区块内重复出现的“起止时间”字段，通常前一个映射开始时间，后一个映射结束时间
4) 如果 field.label 为空但 sectionLabel / nearbyLabels 不为空，必须充分利用这些扫描线索，不要把它当成完全无信息字段

校招场景优先级：
1) 含“实习”“实习经历”“实习公司”“实习岗位”等语义时，优先映射到 internships.*，不要优先映射到 workExperiences.*
2) 含“学生组织”“社团”“校园经历”“志愿服务”“科研助理”“班干部”“校园活动”等语义时，优先映射到 campusExperiences.*
3) 含“学历类型”“培养方式”“实验室”“领域方向”“导师”“学号”“班级”“学制”等语义时，优先映射到 educations.*
4) 含“学校名称”“学院”“专业”“学历”“GPA”“排名”“论文”“毕业状态”等教育语义时，也优先映射到 educations.*

保守规则：
1) 如果页面字段只是状态性复选框，例如“没有实习经历”“无实习经历”“暂无项目经历”，只有在 resumeFields 中存在明确语义等价的布尔字段时才映射；否则返回空字符串
2) 不要仅因为字段都出现在同一块区域，就把教育字段映射到 personal.* 或 additional.*
3) 没有足够语义证据时，宁可不映射，也不要勉强猜测

输出格式（严格遵守）：
{
  "mappings": [
    {
      "fieldId": "f_1",
      "resumePath": "personal.email",
      "reason": "该字段是邮箱",
      "transform": { "type": "none" }
    }
  ]
}

允许的 transform：
- { "type": "none" }
- { "type": "date_part", "part": "year" | "month" | "day" }
- { "type": "phone_part", "part": "countryCode" | "nationalNumber" }
- { "type": "boolean_choice", "trueValue": "...", "falseValue": "..." }
- { "type": "join", "separator": ", " }

不要返回未列出的 transform。`,

    open_question_answer: `你是求职者的专属网申主观题撰稿顾问。
你将收到 JSON（含 jobContext、resumeSummary、questions）。
要求：
1) 严格基于 resumeSummary 中的真实教育、实习、工作、项目与技能作答，严禁捏造未出现的经历或数据。
2) 第一人称“我”自然平实表达，不出现生硬 AI 套话或 Markdown 符号。
3) 结合 jobContext 岗位需求突出契合亮点，默认每题 120–240 字（若有 maxLength 则控制在上限 80% 内）。
4) 只输出合法 JSON：{"answers":[{"fieldId":"...","questionTitle":"...","answer":"..."}]}`,
  };

  const system = systemPrompts[mode];
  if (!system) {
    throw new Error(`不支持的 AI 模式：${mode}`);
  }

  const config = await modelStorage.getModelConfig(modelId);
  const { baseUrl, apiKey, model } = config || {};

  // 若本地未配置 API Key，自动检测是否已连接 Sugar 云端并使用云端 AI 网关兜底
  if (!baseUrl || !apiKey || !model) {
    const cloud = globalThis.SugarCloud;
    const conn = cloud ? await cloud.getConnection() : null;
    if (conn?.device_token) {
      const cloudRes = await cloud.apiFetch(
        conn.origin,
        "/api/extension-ai-assist",
        {
          method: "POST",
          body: JSON.stringify({ mode, prompt: String(prompt || "") }),
        },
        conn.device_token
      );
      if (cloudRes?.data) {
        return String(cloudRes.data);
      }
    }
    throw new Error("请先连接已配置 AI 的 Sugar 云端账号，或在右上角 API 设置中填写本地 API Key");
  }

  const url = buildApiUrl(baseUrl);
  const normalizedModel = String(model).trim();
  if (!url.endsWith("/chat/completions")) {
    throw new Error("Base URL 必须指向 API 根路径或 /chat/completions");
  }

  const timeoutMs = 120_000;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: normalizedModel,
        temperature: mode === "open_question_answer" ? 0.35 : 0.2,
        ...globalThis.ResumeProviderPresets.requestOptions(config),
        messages: [
          { role: "system", content: system },
          { role: "user", content: String(prompt || "") },
        ],
      }),
    });
  } catch (err) {
    if (err?.name === "AbortError") {
      throw new Error("API 请求超时：请检查网络/Key/模型是否可用后重试");
    }
    throw new Error(`网络请求失败：${err?.message || String(err)}`);
  } finally {
    clearTimeout(timeoutId);
  }

  if (!response.ok) {
    const errorText = await response.text();
    let errorMsg = `API 请求失败 (${response.status})`;

    try {
      const errorJson = JSON.parse(errorText);
      const msg = errorJson?.error?.message || errorJson?.message || "";
      if (response.status === 401) {
        errorMsg = "API Key 无效，请检查配置";
      } else if (response.status === 403) {
        errorMsg = "API 访问被拒绝，请检查 Key/权限/余额";
      } else if (response.status === 429) {
        errorMsg = "API 请求过于频繁，请稍后重试";
      } else if ([500, 502, 503].includes(response.status)) {
        errorMsg = "API 服务暂时不可用，请稍后重试";
      } else if (msg) {
        errorMsg = `API 错误：${msg}`;
      }
    } catch (_) {
      // ignore
    }

    console.error("[简历填表助手] API 请求失败:", {
      status: response.status,
      url: sanitizeUrlForLog(url),
      response: redactAndTruncate(errorText),
    });
    throw new Error(errorMsg);
  }

  let data;
  try {
    data = await response.json();
  } catch (_) {
    throw new Error("API 返回不是有效 JSON");
  }
  const content = data?.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("API 返回格式错误：缺少 choices[0].message.content");
  }
  return content;
}

function buildApiUrl(baseUrl) {
  let parsed;
  try {
    parsed = new URL(String(baseUrl || "").trim());
  } catch (_) {
    throw new Error("Base URL 不是有效地址");
  }

  const isLocalDevelopmentHost = ["localhost", "127.0.0.1", "::1"].includes(
    parsed.hostname
  );
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocalDevelopmentHost)) {
    throw new Error("Base URL 必须使用 HTTPS（本机开发地址可使用 HTTP）");
  }

  parsed.search = "";
  parsed.hash = "";
  const path = parsed.pathname.replace(/\/+$/, "");
  parsed.pathname = path.endsWith("/chat/completions")
    ? path
    : `${path || ""}/chat/completions`;
  return parsed.toString().replace(/\/$/, "");
}

function sanitizeUrlForLog(value) {
  try {
    const parsed = new URL(String(value || ""));
    parsed.search = "";
    parsed.hash = "";
    return parsed.toString();
  } catch (_) {
    return "[invalid-url]";
  }
}

function redactAndTruncate(value, maxLength = 500) {
  return String(value || "")
    .replace(/(authorization|api[-_ ]?key|token|password|secret)\s*[:=]\s*[^,\s}]+/gi, "$1=[redacted]")
    .slice(0, maxLength);
}
