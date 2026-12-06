(function initSugarCloud(root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.SugarCloud = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const KEYS = Object.freeze({
    connection: "sugar_copilot_connection",
    contextCache: "sugar_copilot_context_v1",
    searchConfig: "sugar_copilot_search_cfg",
    activeLeadByTab: "sugar_copilot_tab_leads",
  });

  const DEFAULT_ORIGIN = "https://www.sugarv.mom";
  const KNOWN_SUGAR_ORIGINS = Object.freeze([
    "https://www.sugarv.mom",
    "https://sugarv.mom",
    "https://sugar-job-system.vercel.app",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
  ]);

  function normalizeOrigin(raw) {
    const text = String(raw || "").trim().replace(/\/+$/, "");
    if (!text) return DEFAULT_ORIGIN;
    try {
      const parsed = new URL(text);
      if (parsed.protocol === "https:" || (parsed.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(parsed.hostname))) {
        return parsed.origin;
      }
    } catch (_) {
      // ignore
    }
    return DEFAULT_ORIGIN;
  }

  function normalizeCompanyKey(name) {
    return String(name || "")
      .toLowerCase()
      .replace(/有限责任公司|股份有限公司|有限公司|集团|科技|网络|信息|技术|中国|\s|[()（）\-—_.·、,，]/g, "")
      .trim();
  }

  function findDuplicateApplications(companyHint, pageUrl, appliedHistory) {
    const list = Array.isArray(appliedHistory) ? appliedHistory : [];
    if (!list.length) return [];
    const cleanUrl = String(pageUrl || "").split("#")[0].split("?")[0].toLowerCase();
    const hintKey = normalizeCompanyKey(companyHint);

    return list.filter((item) => {
      if (!item) return false;
      const itemUrl = String(item.job_url || "").split("#")[0].split("?")[0].toLowerCase();
      if (cleanUrl && itemUrl && cleanUrl === itemUrl) return true;
      const itemKey = normalizeCompanyKey(item.company_name);
      if (hintKey && hintKey.length >= 2 && itemKey && itemKey.length >= 2) {
        return itemKey.includes(hintKey) || hintKey.includes(itemKey);
      }
      return false;
    });
  }

  function findMatchingReferralCode(companyHint, referralCodes) {
    const list = Array.isArray(referralCodes) ? referralCodes : [];
    const hintKey = normalizeCompanyKey(companyHint);
    if (!hintKey || hintKey.length < 2 || !list.length) return null;

    const sorted = [...list].sort((a, b) => (a.scope === "private" ? -1 : 1) - (b.scope === "private" ? -1 : 1));
    for (const item of sorted) {
      const key = normalizeCompanyKey(item.company_name);
      if (key && key.length >= 2 && (key === hintKey || key.includes(hintKey) || hintKey.includes(key))) {
        return item;
      }
    }
    return null;
  }

  async function getConnection(storageOverride) {
    const storage = storageOverride || root?.chrome?.storage?.local;
    if (!storage) return null;
    const data = await storage.get(KEYS.connection);
    const conn = data?.[KEYS.connection];
    return conn?.device_token ? conn : null;
  }

  async function saveConnection(conn, storageOverride) {
    const storage = storageOverride || root?.chrome?.storage?.local;
    if (!storage) return;
    if (!conn) {
      await storage.remove(KEYS.connection);
      return;
    }
    await storage.set({ [KEYS.connection]: conn });
  }

  async function getCachedContext(storageOverride) {
    const storage = storageOverride || root?.chrome?.storage?.local;
    if (!storage) return null;
    const data = await storage.get(KEYS.contextCache);
    return data?.[KEYS.contextCache] || null;
  }

  async function saveCachedContext(ctx, storageOverride) {
    const storage = storageOverride || root?.chrome?.storage?.local;
    if (!storage) return;
    await storage.set({
      [KEYS.contextCache]: {
        ...ctx,
        cachedAt: new Date().toISOString(),
      },
    });
  }

  async function getSearchConfig(storageOverride) {
    const storage = storageOverride || root?.chrome?.storage?.local;
    const defaults = {
      keywords: "",
      cities: "",
      route: "all",
      searchProvider: "auto",
      searchApiKey: "",
      selectedResumeId: "",
    };
    if (!storage) return defaults;
    const data = await storage.get(KEYS.searchConfig);
    return { ...defaults, ...(data?.[KEYS.searchConfig] || {}) };
  }

  async function saveSearchConfig(patch, storageOverride) {
    const storage = storageOverride || root?.chrome?.storage?.local;
    const current = await getSearchConfig(storageOverride);
    const next = { ...current, ...(patch || {}) };
    if (storage) {
      await storage.set({ [KEYS.searchConfig]: next });
    }
    return next;
  }

  async function apiFetch(origin, path, options = {}, deviceToken = "") {
    const base = normalizeOrigin(origin);
    const headers = {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    };
    if (deviceToken) {
      headers["X-Device-Token"] = deviceToken;
    }
    const response = await fetch(`${base}${path}`, {
      ...options,
      headers,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(payload?.error || `云端请求失败 (${response.status})`);
    }
    return payload;
  }

  async function pairWithCode(pairCode, origin = DEFAULT_ORIGIN) {
    const cleanCode = String(pairCode || "").trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      throw new Error("请输入 6 位数字配对码");
    }
    const normalizedOrigin = normalizeOrigin(origin);
    const manifestVersion = root?.chrome?.runtime?.getManifest?.()?.version || "1.3.0";
    const isEdge = /Edg\//i.test(root?.navigator?.userAgent || "");
    const result = await apiFetch(normalizedOrigin, "/api/extension-pair-exchange", {
      method: "POST",
      body: JSON.stringify({
        pair_code: cleanCode,
        display_name: isEdge ? "Edge Copilot" : "Chrome Copilot",
        browser: isEdge ? "Edge" : "Chrome",
        platform: root?.navigator?.platform || "Desktop",
        extension_version: manifestVersion,
      }),
    });

    const conn = {
      origin: normalizedOrigin,
      device_token: result.device_token,
      device: result.device,
      paired_at: new Date().toISOString(),
    };
    await saveConnection(conn);
    return conn;
  }

  return Object.freeze({
    KEYS,
    DEFAULT_ORIGIN,
    KNOWN_SUGAR_ORIGINS,
    normalizeOrigin,
    normalizeCompanyKey,
    findDuplicateApplications,
    findMatchingReferralCode,
    getConnection,
    saveConnection,
    getCachedContext,
    saveCachedContext,
    getSearchConfig,
    saveSearchConfig,
    apiFetch,
    pairWithCode,
  });
});
